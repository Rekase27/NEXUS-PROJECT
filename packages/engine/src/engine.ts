/**
 * The workflow engine: one node at a time, in one runtime (Gate 2 Phases 3 and 4).
 *
 * Follows execution spec §5 to §12, with D-075 (OQ-4, OQ-6, OQ-9) and D-078
 * (OQ-7, OQ-10): runs are checkpointed in the store, and an interrupted run
 * continues only through inspection, reconciliation and the user's approval.
 */
import type { StorageHealth } from '@nexus/storage';
import {
  canonicalize,
  definitionHash,
  isPlainObject,
  isSecretHeaderName,
  MISSING,
  ReferenceNotFoundError,
  resolveConfig,
  resolveSideEffects,
  ruleApplies,
  sha256Hex,
  validateWorkflow,
  type NodeManifest,
  type NodeRegistry,
  type RegisteredNode,
  type SchemaNode,
} from '@nexus/schema';
import { errorOutput, internalError, nexusError } from './errors.js';
import { createRedactor, REDACTED, type Redactor } from './redact.js';
import { project, type OperationView, type RunEvent, type RunView } from './journal.js';
import { checkPolicy, DEFAULT_RETRY_POLICY, type RetryPolicy } from './policy.js';
import { canTransition, IllegalTransitionError, type RunState } from './states.js';
import type { RunStore } from './store.js';
import type {
  AbortReason,
  Adapters,
  Clock,
  FileIntent,
  FileVerification,
  IdSource,
  JsonValue,
  Logger,
  NexusError,
  NodeContext,
  NodeImplementation,
  NodeResult,
  OperationHandle,
} from './types.js';

/** Workflow spec §10: any value passed between nodes, as JSON. */
export const MAX_VALUE_BYTES = 10 * 1024 * 1024;
/** Workflow spec §3.3. */
export const DEFAULT_WORKFLOW_TIMEOUT_MS = 600_000;

export interface EngineOptions {
  readonly store: RunStore;
  readonly registry: NodeRegistry;
  readonly implementations: readonly NodeImplementation[];
  /** This runtime's capabilities (connector spec §5). */
  readonly capabilities: readonly string[];
  readonly adapters: Omit<Adapters, 'clock'>;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly policy?: RetryPolicy;
  /**
   * How long a node may take to stop after its signal fires, before the engine
   * stops waiting (execution spec §12.1 "a bounded shutdown decision").
   * ASSUMPTION: 5 seconds; the value is Open.
   */
  readonly stopGraceMs?: number;
  /**
   * Test-only: called at the fault points of testing standards §5.1. A hook
   * that throws `RuntimeStop` stops the engine there, as a crash would.
   */
  readonly faultHook?: (
    point: FaultPoint,
    at: { runId: string; nodeId?: string },
  ) => void | Promise<void>;
  /** Check storage health before a run starts and before each node (OQ-10, D-073). Default true. */
  readonly checkStorage?: boolean;
  /**
   * Asked before each node. A reason pauses the run there, at a safe point; it
   * continues through recovery. For a host that may stop at any moment, such as
   * the app when the user leaves it (Gate 3a plan §4.2).
   */
  readonly pauseReason?: () => string | undefined;
  /** Registered secrets and the header names that are never stored (security spec §11.3). */
  readonly redactor?: Redactor;
  /** Where node logs go. Values under secret-looking keys are redacted first. */
  readonly logSink?: (entry: {
    level: 'info' | 'warn';
    nodeId: string;
    message: string;
    data?: unknown;
  }) => void;
}

export interface SubmitRequest {
  readonly workflow: unknown;
  /** The run's input. Absent: the trigger's sampleInput is used. */
  readonly input?: JsonValue;
  /** One per press of Run, kept across reloads (D-075, OQ-9). */
  readonly submissionId: string;
}

/**
 * Testing standards §5.1. `op-dispatched` is raised by the test adapters, when
 * a request arrives. `before-send` (G1-5) falls between the dispatch record and
 * the last ownership check.
 */
export type FaultPoint =
  | 'run-created'
  | 'node-started'
  | 'op-intent'
  | 'before-send'
  | 'op-dispatched'
  | 'node-result'
  | 'next-node';

/** What a recovery would do (OQ-7). Approval binds to `planId` (T5). */
export interface RecoveryPlan {
  readonly definitionHash: string;
  /** Nodes whose results are kept: they never run again. */
  readonly completed: readonly string[];
  /** Nodes that started and left no effect: they run again from the start. */
  readonly rerun: readonly string[];
  /** Nodes that haven't started. */
  readonly notStarted: readonly string[];
  readonly operations: readonly {
    readonly opId: string;
    readonly nodeId: string;
    readonly state: string;
  }[];
  readonly attempts: number;
}

export type InspectResult =
  | { readonly state: 'awaiting_approval'; readonly planId: string; readonly plan: RecoveryPlan }
  | {
      /** `on_hold` when a paused run can't continue as it is: the run stays paused. */
      readonly state: 'needs_attention' | 'on_hold';
      readonly reason: string;
      readonly uncertain: readonly string[];
    };

export type Resolution =
  /** The user confirms the effect happened. `output` is the node's result, checked against its output schema. */
  | {
      readonly opId: string;
      readonly decision: 'applied';
      readonly output: JsonValue;
      /** The node's output port; default `main`. */
      readonly port?: string;
      readonly note?: string;
    }
  /** The user confirms it didn't happen: the node runs again in the recovery. */
  | { readonly opId: string; readonly decision: 'not_applied'; readonly note?: string }
  /** The user closes the run as failed. */
  | { readonly decision: 'fail_run'; readonly note?: string };

export interface Engine {
  /** Steps 1 and 2: accept and persist the run (`queued`). A repeated submission ID returns the existing run. */
  submit(request: SubmitRequest): Promise<{ runId: string; duplicate: boolean }>;
  /** Steps 3 to 11: runs a queued run until it stops. Throws `StorageLowError` if storage is low (OQ-10). */
  execute(runId: string): Promise<RunView>;
  /**
   * Requests cancellation (execution spec §12.1): of a queued or running run,
   * or of a paused one the user doesn't want to continue (§6.3).
   */
  cancel(runId: string): Promise<void>;
  load(runId: string): Promise<RunView>;
  /**
   * Execution spec §11.1: on startup, before anything else. Every run that was
   * `starting`, `running` or `recovering` stopped without a known outcome: it
   * becomes `interrupted`. Returns those runs and the queued ones.
   */
  startup(): Promise<{ runId: string; from: string }[]>;
  /** §11.2 steps 1 to 4: inspect, reconcile and verify; then propose a plan, or stop for the user. */
  inspect(runId: string): Promise<InspectResult>;
  /** §11.2 steps 5 to 7: the user approves that exact plan; the run continues in a new attempt. */
  approve(runId: string, planId: string): Promise<RunView>;
  /** §10.5 step 5 and §6.2: the user settles an uncertain operation, or closes the run. */
  resolve(runId: string, resolution: Resolution): Promise<RunView>;
}

/** Storage is low: no new work starts (OQ-10, D-073). The run stays queued. */
export class StorageLowError extends Error {
  override readonly name = 'StorageLowError';
  constructor(readonly health: StorageHealth) {
    super(`No new work starts: ${health.reason ?? 'storage is low'}`);
  }
}

/** Test-only: thrown by a fault hook to stop the engine where it is, as a crash would. */
export class RuntimeStop extends Error {
  override readonly name = 'RuntimeStop';
}

export class EngineConfigError extends Error {
  override readonly name = 'EngineConfigError';
}

/** A store write failed: dispatch stops, and nothing is reported as a node failure (execution spec §7). */
export class PersistenceError extends Error {
  override readonly name = 'PersistenceError';
  constructor(
    message: string,
    override readonly cause: unknown,
  ) {
    super(message);
  }
}

interface WorkflowNode {
  readonly id: string;
  readonly type: string;
  readonly typeVersion: number;
  readonly name: string;
  readonly config: Record<string, unknown>;
  readonly settings?: {
    readonly timeoutMs?: number;
    readonly retry?: { readonly maxAttempts: number };
  };
}

interface WorkflowEdge {
  readonly id: string;
  readonly from: { readonly node: string; readonly port: string };
  readonly to: { readonly node: string; readonly port: string };
}

interface Workflow {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly variables?: Record<string, JsonValue>;
  readonly settings?: { readonly timeoutMs?: number };
  readonly nodes: readonly WorkflowNode[];
  readonly edges: readonly WorkflowEdge[];
}

interface ActiveRun {
  controller?: AbortController;
}

const encoder = new TextEncoder();
const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;

const SAFE_STATES_FOR_NEXT: ReadonlySet<string> = new Set(['succeeded', 'failed']);

export function createEngine(options: EngineOptions): Engine {
  const { store, registry, clock, ids } = options;
  const checkStorage = options.checkStorage ?? true;
  const fault = async (point: FaultPoint, at: { runId: string; nodeId?: string }) => {
    await options.faultHook?.(point, at);
  };
  const policy = checkPolicy(options.policy ?? DEFAULT_RETRY_POLICY);
  const stopGraceMs = options.stopGraceMs ?? 5000;
  const capabilities = new Set(options.capabilities);
  const adapters: Adapters = { ...options.adapters, clock };

  // Connector spec §10: every node type has exactly one implementation, and
  // the engine never starts with a node type quietly missing.
  const implementations = new Map<string, NodeImplementation>();
  for (const impl of options.implementations) {
    const key = `${impl.type}@${impl.typeVersion}`;
    if (implementations.has(key)) throw new EngineConfigError(`${key} has two implementations.`);
    if (!registry.get(impl.type, impl.typeVersion))
      throw new EngineConfigError(`${key} has no registered manifest.`);
    implementations.set(key, impl);
  }
  for (const node of registry.list()) {
    const key = `${node.manifest.type}@${node.manifest.typeVersion}`;
    if (!implementations.has(key))
      throw new EngineConfigError(`${key} is registered but has no implementation.`);
  }

  const active = new Map<string, ActiveRun>();

  const redactor = options.redactor ?? createRedactor();

  async function persist(runId: string, events: RunEvent[]): Promise<void> {
    try {
      // Security spec §11.3: outputs, errors and operation records are stored
      // redacted. Downstream nodes read the stored value, so they see the same.
      await store.append(
        runId,
        events.map((e) => redactor.redact(e)),
      );
    } catch (error) {
      throw new PersistenceError(
        `The run store refused a write for ${runId}; execution stopped.`,
        error,
      );
    }
  }

  async function load(runId: string): Promise<RunView> {
    const events = await store.read(runId);
    if (events.length === 0) throw new Error(`No run ${runId}.`);
    return project(events);
  }

  async function setState(
    runId: string,
    to: RunState,
    extra: Partial<Extract<RunEvent, { type: 'run.state' }>> = {},
  ): Promise<void> {
    const view = await load(runId);
    if (!canTransition(view.state, to)) throw new IllegalTransitionError(view.state, to);
    await persist(runId, [{ type: 'run.state', from: view.state, to, at: clock.now(), ...extra }]);
  }

  async function submit(request: SubmitRequest): Promise<{ runId: string; duplicate: boolean }> {
    if (!request.submissionId) throw new Error('A submission ID is required (EX-14).');
    const workflow = JSON.parse(JSON.stringify(request.workflow ?? null)) as JsonValue;
    let hash = 'unavailable';
    if (isPlainObject(workflow)) {
      try {
        hash = await definitionHash(workflow);
      } catch {
        // Not canonicalizable: validation will refuse it at `starting`.
      }
    }
    const runId = ids.next('run');
    const created: RunEvent = {
      type: 'run.created',
      runId,
      submissionId: request.submissionId,
      workflow,
      definitionHash: hash,
      at: clock.now(),
      ...(request.input === undefined ? {} : { input: request.input }),
    };
    let result;
    try {
      result = await store.createRun(runId, request.submissionId, [created]);
    } catch (error) {
      throw new PersistenceError('The run store refused the new run; nothing ran.', error);
    }
    if (result.created) await fault('run-created', { runId: result.runId });
    return { runId: result.runId, duplicate: !result.created };
  }

  async function cancel(runId: string): Promise<void> {
    const view = await load(runId);
    if (view.state === 'queued') {
      await persist(runId, [{ type: 'run.cancel_requested', at: clock.now() }]);
      await setState(runId, 'cancelled', { reason: 'Cancelled before it started.' });
      return;
    }
    const run = active.get(runId);
    if (!run && (view.state === 'awaiting_approval' || view.state === 'on_hold')) {
      // §6.3: declining a plan parks the run; a parked run may be cancelled, if
      // every effect is known (§12.1 step 5).
      await store.checkOwner();
      if (Object.values(view.ops).some(unresolved))
        throw new Error(`Run ${runId} has an unresolved operation; inspect it first.`);
      if (view.state === 'awaiting_approval')
        await setState(runId, 'on_hold', { reason: 'The user chose not to continue.' });
      if (!view.cancelRequested)
        await persist(runId, [{ type: 'run.cancel_requested', at: clock.now() }]);
      await setState(runId, 'cancelled', { reason: 'Cancelled by the user while it was paused.' });
      return;
    }
    if (!run) throw new Error(`Run ${runId} isn't running in this engine (state ${view.state}).`);
    if (!view.cancelRequested)
      await persist(runId, [{ type: 'run.cancel_requested', at: clock.now() }]);
    const reason: AbortReason = { code: 'CANCELLED' };
    run.controller?.abort(reason);
  }

  async function execute(runId: string): Promise<RunView> {
    if (active.has(runId)) throw new Error(`Run ${runId} is already running.`);
    const view = await load(runId);
    if (view.state !== 'queued')
      throw new Error(`execute() needs a queued run; ${runId} is ${view.state}.`);
    // OQ-10: no new work starts while storage is low. Nothing is written.
    if (checkStorage) {
      const health = await store.health();
      if (!health.ok) throw new StorageLowError(health);
    }
    const run: ActiveRun = {};
    active.set(runId, run);
    try {
      // 3. Claim: a new Execution Attempt.
      const attemptId = ids.next('attempt');
      const startedAt = clock.now();
      await persist(runId, [
        { type: 'run.state', from: 'queued', to: 'starting', at: startedAt },
        { type: 'attempt.started', attemptId, at: startedAt },
      ]);
      // 4. Validate against this runtime's capabilities.
      const result = validateWorkflow(view.workflow, registry, { capabilities: [...capabilities] });
      if (!result.valid) {
        await setState(runId, 'failed', {
          reason: 'The workflow failed validation; no node ran.',
          problems: result.problems,
        });
        return load(runId);
      }
      if ((await load(runId)).cancelRequested) {
        await setState(runId, 'cancelled', { reason: 'Cancelled before any node ran.' });
        return load(runId);
      }
      await setState(runId, 'running');
      await schedule(runId, attemptId, startedAt, run);
      return load(runId);
    } finally {
      active.delete(runId);
    }
  }

  // ------------------------------------------------------------ scheduling (§7 steps 5 to 11)

  function inputEdge(wf: Workflow, nodeId: string): WorkflowEdge | undefined {
    return wf.edges.find((e) => e.to.node === nodeId);
  }

  function toSkip(wf: Workflow, view: RunView): string[] {
    const skip: string[] = [];
    for (const n of wf.nodes) {
      if (view.nodes[n.id]) continue;
      const edge = inputEdge(wf, n.id);
      if (!edge) continue;
      const up = view.nodes[edge.from.node];
      if (!up) continue;
      if (
        up.state === 'skipped' ||
        (SAFE_STATES_FOR_NEXT.has(up.state) && up.port !== edge.from.port)
      )
        skip.push(n.id);
    }
    return skip;
  }

  function nextReady(
    wf: Workflow,
    view: RunView,
  ): { node: WorkflowNode; input: JsonValue | undefined } | undefined {
    // Workflow spec §5.4: ties broken by the order of `nodes`.
    for (const n of wf.nodes) {
      const state = view.nodes[n.id]?.state;
      if (state !== undefined && state !== 'pending') continue;
      const edge = inputEdge(wf, n.id);
      if (!edge) return { node: n, input: undefined }; // the trigger
      const up = view.nodes[edge.from.node];
      if (up && SAFE_STATES_FOR_NEXT.has(up.state) && up.port === edge.from.port)
        return { node: n, input: up.output };
    }
    return undefined;
  }

  async function schedule(
    runId: string,
    attemptId: string,
    startedAt: number,
    run: ActiveRun,
  ): Promise<void> {
    for (;;) {
      const view = await load(runId);
      const wf = view.workflow as unknown as Workflow;
      if (view.cancelRequested) {
        await finishCancelled(runId, view);
        return;
      }
      // 10. Persist branch decisions before dependent nodes are scheduled.
      const skips = toSkip(wf, view);
      if (skips.length > 0) {
        await persist(
          runId,
          skips.map((nodeId) => ({ type: 'node.skipped' as const, nodeId })),
        );
        continue;
      }
      const ready = nextReady(wf, view);
      if (!ready) {
        // 11. Finalize.
        if (Object.values(view.ops).some(unresolved)) {
          await setState(runId, 'needs_attention', {
            reason: 'An operation outcome is unresolved.',
          });
          return;
        }
        const handled = Object.values(view.nodes).some((n) => n.state === 'failed');
        await setState(runId, 'succeeded', handled ? { handledErrors: true } : {});
        return;
      }
      const timeoutMs = wf.settings?.timeoutMs ?? DEFAULT_WORKFLOW_TIMEOUT_MS;
      const remaining = startedAt + timeoutMs - clock.now();
      if (remaining <= 0) {
        await setState(runId, 'failed', {
          reason: 'The run reached its time limit.',
          error: nexusError(
            'TIMEOUT',
            `The run went past its ${timeoutMs} ms time limit.`,
            'timeout',
            {
              hint: 'Raise the workflow time limit, or make the workflow do less.',
            },
          ),
        });
        return;
      }
      // OQ-10 (D-073): while storage is low, no further node starts. The run
      // pauses at this node boundary and continues through recovery.
      if (checkStorage) {
        const health = await store.health();
        if (!health.ok) {
          await persist(runId, [
            { type: 'storage.low', health: health as unknown as JsonValue, at: clock.now() },
          ]);
          await setState(runId, 'on_hold', {
            reason: `Paused before "${ready.node.name}": ${health.reason ?? 'storage is low'} Free some space or move your data, then continue.`,
          });
          return;
        }
      }
      const pause = options.pauseReason?.();
      if (pause !== undefined) {
        await setState(runId, 'on_hold', {
          reason: `Paused before "${ready.node.name}": ${pause}`,
        });
        return;
      }
      const outcome = await runNode(
        runId,
        attemptId,
        startedAt,
        wf,
        ready.node,
        ready.input,
        remaining,
        run,
      );
      if (outcome === 'stop') return;
      await fault('next-node', { runId, nodeId: ready.node.id });
    }
  }

  async function finishCancelled(runId: string, view: RunView): Promise<void> {
    if (Object.values(view.ops).some(unresolved)) {
      await setState(runId, 'needs_attention', {
        reason: 'Cancellation was requested, but an operation outcome is unresolved.',
      });
      return;
    }
    await setState(runId, 'cancelled', { reason: 'Cancelled by the user.' });
  }

  function unresolved(op: OperationView): boolean {
    return op.state === 'prepared' || op.state === 'dispatched' || op.state === 'uncertain';
  }

  // ------------------------------------------------------------ one node

  function scopeFor(
    runId: string,
    attemptId: string,
    startedAt: number,
    wf: Workflow,
    view: RunView,
    input: JsonValue | undefined,
  ) {
    const outputs: Record<string, unknown> = {};
    for (const [id, n] of Object.entries(view.nodes)) {
      if (n.output !== undefined && SAFE_STATES_FOR_NEXT.has(n.state)) outputs[id] = n.output;
    }
    return {
      ...(input === undefined ? {} : { input }),
      nodes: outputs,
      vars: wf.variables ?? {},
      workflow: { id: wf.id, name: wf.name, version: wf.version },
      execution: { id: runId, attemptId, startedAt: new Date(startedAt).toISOString() },
    };
  }

  function matchCapabilities(anyOf: readonly (readonly string[])[]): readonly string[] | undefined {
    return anyOf.find((set) => set.every((c) => capabilities.has(c)));
  }

  /** EX-12 point 2: right before the node starts, with its resolved config. */
  function checkNodeCapabilities(
    manifest: NodeManifest,
    config: unknown,
  ): { matched: readonly string[] } | { error: NexusError } {
    const matched = matchCapabilities(manifest.requires.anyOf);
    if (!matched) {
      return {
        error: nexusError(
          'CAPABILITY_MISSING',
          `This runtime can't run ${manifest.displayName}.`,
          'capability',
          {
            hint: 'Run the workflow on a runtime that has what this node needs.',
            details: { needsAnyOf: manifest.requires.anyOf.map((s) => [...s]) },
          },
        ),
      };
    }
    for (const rule of manifest.requiresWhen ?? []) {
      if (ruleApplies(rule.when, config) === true && !matchCapabilities(rule.anyOf)) {
        return {
          error: nexusError('CAPABILITY_MISSING', rule.message, 'capability', {
            hint: 'Change the setting, or run the workflow on a runtime that supports it.',
            details: { needsAnyOf: rule.anyOf.map((s) => [...s]) },
          }),
        };
      }
    }
    return { matched };
  }

  function prepareConfig(
    registered: RegisteredNode,
    node: WorkflowNode,
    scope: ReturnType<typeof scopeFor>,
  ): { config: Record<string, unknown> } | { error: NexusError } {
    let config: unknown;
    try {
      config = resolveConfig(node.config, registered.manifest.configSchema as SchemaNode, scope);
    } catch (error) {
      if (error instanceof ReferenceNotFoundError) {
        return {
          error: nexusError('REFERENCE_NOT_FOUND', error.message, 'reference', {
            hint: 'Check that the earlier step produced this value, or use Condition to test for it first.',
            details: { reference: error.reference, missing: error.missing },
          }),
        };
      }
      throw error;
    }
    // Workflow spec §7.2 rule 4: the resolved config is checked again.
    const check = JSON.parse(
      JSON.stringify(config, (_k, v: unknown) => (v === MISSING ? null : v)),
    ) as unknown;
    if (!registered.validateConfig(check)) {
      const first = registered.validateConfig.errors?.[0];
      return {
        error: nexusError(
          'CONFIG_INVALID',
          `After its references were filled in, a setting isn't valid: ${first?.instancePath || '/'} ${first?.message ?? ''}.`.replace(
            ' .',
            '.',
          ),
          'validation',
          {
            hint: 'Check what the references in this node produce.',
            details: { path: first?.instancePath ?? '' },
          },
        ),
      };
    }
    return { config: config as Record<string, unknown> };
  }

  function makeLogger(nodeId: string): Logger {
    const redact = (data?: Record<string, unknown>): unknown =>
      data &&
      JSON.parse(
        JSON.stringify(redactor.redact(data), (k, v: unknown) =>
          k && isSecretHeaderName(k) ? REDACTED : v,
        ),
      );
    const write = (level: 'info' | 'warn', message: string, data?: Record<string, unknown>) =>
      options.logSink?.({ level, nodeId, message, ...(data ? { data: redact(data) } : {}) });
    return { info: (m, d) => write('info', m, d), warn: (m, d) => write('warn', m, d) };
  }

  async function runNode(
    runId: string,
    attemptId: string,
    startedAt: number,
    wf: Workflow,
    node: WorkflowNode,
    input: JsonValue | undefined,
    remainingMs: number,
    run: ActiveRun,
  ): Promise<'next' | 'stop'> {
    const registered = registry.get(node.type, node.typeVersion);
    const impl = implementations.get(`${node.type}@${node.typeVersion}`);
    if (!registered || !impl) throw new Error(`Validated node ${node.id} has no implementation.`); // validation prevents this
    const manifest = registered.manifest;
    const maxAttempts = Math.min(node.settings?.retry?.maxAttempts ?? 1, policy.maxAttempts);
    const firstStart = clock.now();
    const hasErrorEdge = wf.edges.some((e) => e.from.node === node.id && e.from.port === 'error');

    for (let attempt = 1; ; attempt++) {
      // 6. Persist the node's start before anything else.
      await persist(runId, [
        { type: 'node.started', nodeId: node.id, attemptId, nodeAttempt: attempt, at: clock.now() },
      ]);
      await fault('node-started', { runId, nodeId: node.id });
      const view = await load(runId);
      const scope = scopeFor(runId, attemptId, startedAt, wf, view, input);
      const nodeInput: JsonValue =
        manifest.category === 'trigger' ? (view.input ?? null) : (input ?? null);

      const { result, opIds, stopped } = await invoke(
        runId,
        attemptId,
        wf,
        node,
        registered,
        impl,
        scope,
        nodeInput,
        remainingMs,
        run,
      );
      await fault('node-result', { runId, nodeId: node.id });
      const after = await load(runId);
      const myOps = opIds
        .map((id) => after.ops[id])
        .filter((o): o is OperationView => o !== undefined);

      if ('port' in result) {
        // 9. Check the output, then persist the result and operation outcomes together.
        const failure = checkOutput(registered, result.port, result.value);
        if (!failure) {
          await persist(runId, [
            ...myOps
              .filter(unresolved)
              .map((op) => opOutcome(op.opId, 'succeeded', { source: 'node-result' })),
            {
              type: 'node.finished',
              nodeId: node.id,
              state: 'succeeded',
              port: result.port,
              output: result.value,
              classification: manifest.outputClassification,
              at: clock.now(),
            },
          ]);
          return 'next';
        }
        return fail(failure, myOps, false);
      }

      const error: NexusError = { ...result.error, nodeId: node.id };
      // D-075 (OQ-6): what each open operation's outcome is.
      const outcomes = myOps.filter(unresolved).map((op) =>
        opOutcome(op.opId, operationOutcome(op, error, result.sent), {
          source: 'node-result',
          code: error.code,
        }),
      );
      const uncertain =
        error.outcome === 'uncertain' ||
        outcomes.some((o) => o.outcome === 'uncertain') ||
        stopped === 'abandoned-after-dispatch';
      if (uncertain) {
        // R2 and R4: never retried; HTTP Request v1 has no status lookup, so the user decides.
        await persist(runId, [
          ...outcomes,
          {
            type: 'node.finished',
            nodeId: node.id,
            state: 'needs_attention',
            port: null,
            error: { ...error, outcome: 'uncertain' },
            at: clock.now(),
          },
        ]);
        await setState(runId, 'needs_attention', {
          reason:
            'An action may or may not have happened, and NEXUS can’t check which. You decide what happens next.',
          error: { ...error, outcome: 'uncertain' },
        });
        return 'stop';
      }
      if (outcomes.length) await persist(runId, outcomes);

      const cancelled = (await load(runId)).cancelRequested;
      if (cancelled) {
        await persist(runId, [
          {
            type: 'node.finished',
            nodeId: node.id,
            state: 'cancelled',
            port: null,
            error,
            at: clock.now(),
          },
        ]);
        await finishCancelled(runId, await load(runId));
        return 'stop';
      }

      // R2 and R3: retry only an explicitly temporary failure, and only when
      // nothing happened outside: proven not sent, or the node is side-effect-free.
      const sideEffects = resolveSideEffects(manifest, node.config);
      const provenNotSent =
        myOps.length > 0 && outcomes.every((o) => o.outcome === 'not_dispatched');
      const safe = sideEffects === 'none' || provenNotSent;
      if (attempt < maxAttempts && error.retryable && error.outcome === 'none' && safe) {
        const retryAfter =
          typeof error.details?.['retryAfterMs'] === 'number'
            ? error.details['retryAfterMs']
            : undefined;
        const wait =
          retryAfter ?? policy.backoffMs[Math.min(attempt - 1, policy.backoffMs.length - 1)] ?? 0;
        const fitsWindow = clock.now() + wait - firstStart <= policy.maxRetryWindowMs;
        const fitsRun =
          clock.now() + wait < startedAt + (wf.settings?.timeoutMs ?? DEFAULT_WORKFLOW_TIMEOUT_MS);
        if (fitsWindow && fitsRun) {
          await persist(runId, [{ type: 'node.retry', nodeId: node.id, error, waitMs: wait }]);
          await clock.sleep(wait);
          if ((await load(runId)).cancelRequested) {
            await persist(runId, [
              {
                type: 'node.finished',
                nodeId: node.id,
                state: 'cancelled',
                port: null,
                error,
                at: clock.now(),
              },
            ]);
            await finishCancelled(runId, await load(runId));
            return 'stop';
          }
          remainingMs =
            startedAt + (wf.settings?.timeoutMs ?? DEFAULT_WORKFLOW_TIMEOUT_MS) - clock.now();
          continue;
        }
      }
      return fail(error, [], true);
    }

    // EX-03 B: the error route only after the last attempt; without one, the run fails.
    async function fail(
      error: NexusError,
      openOps: OperationView[],
      outcomesDone: boolean,
    ): Promise<'next' | 'stop'> {
      const err: NexusError = { ...error, nodeId: node.id };
      const opEvents = outcomesDone
        ? []
        : openOps.filter(unresolved).map((op) =>
            opOutcome(op.opId, 'succeeded', {
              source: 'node-result',
              note: 'output check failed after the effect',
            }),
          );
      if (hasErrorEdge) {
        const value = errorOutput(err, input ?? null);
        await persist(runId, [
          ...opEvents,
          {
            type: 'node.finished',
            nodeId: node.id,
            state: 'failed',
            port: 'error',
            output: value,
            error: err,
            classification: manifest.outputClassification,
            at: clock.now(),
          },
        ]);
        return 'next';
      }
      await persist(runId, [
        ...opEvents,
        {
          type: 'node.finished',
          nodeId: node.id,
          state: 'failed',
          port: null,
          error: err,
          at: clock.now(),
        },
      ]);
      await setState(runId, 'failed', { reason: `"${node.name}" failed.`, error: err });
      return 'stop';
    }
  }

  function opOutcome(
    opId: string,
    outcome: Extract<RunEvent, { type: 'op.outcome' }>['outcome'],
    evidence: JsonValue,
  ): Extract<RunEvent, { type: 'op.outcome' }> {
    return { type: 'op.outcome', opId, outcome, evidence, at: clock.now() };
  }

  /** D-075 (OQ-6): an operation's outcome from the node's error. */
  function operationOutcome(
    op: OperationView,
    error: NexusError,
    sent: boolean | undefined,
  ): Extract<RunEvent, { type: 'op.outcome' }>['outcome'] {
    if (!op.dispatched || sent === false) {
      return error.code === 'CANCELLED' && !op.dispatched
        ? 'cancelled_before_dispatch'
        : 'not_dispatched';
    }
    if (error.outcome === 'applied') return 'succeeded';
    if (error.outcome === 'uncertain') return 'uncertain';
    return 'failed_known';
  }

  function checkOutput(
    registered: RegisteredNode,
    port: string,
    value: JsonValue,
  ): NexusError | undefined {
    const validate = registered.validateOutput[port];
    if (!registered.manifest.ports.outputs.includes(port) || port === 'error' || !validate) {
      return internalError(
        ids.next('error'),
        `The node answered on port "${port}", which it doesn't have.`,
      );
    }
    if (!validate(value)) {
      return internalError(
        ids.next('error'),
        'The node’s output doesn’t match its declared shape.',
      );
    }
    let size: number;
    try {
      size = jsonBytes(value);
    } catch {
      return internalError(ids.next('error'), 'The node’s output isn’t JSON.');
    }
    if (size > MAX_VALUE_BYTES) {
      return nexusError(
        'VALUE_TOO_LARGE',
        `The output is ${size} bytes; the limit is ${MAX_VALUE_BYTES}.`,
        'data',
        {
          hint: 'Make the value smaller, for example by picking only the fields you need.',
          details: { bytes: size, max: MAX_VALUE_BYTES },
        },
      );
    }
    return undefined;
  }

  async function invoke(
    runId: string,
    attemptId: string,
    wf: Workflow,
    node: WorkflowNode,
    registered: RegisteredNode,
    impl: NodeImplementation,
    scope: ReturnType<typeof scopeFor>,
    input: JsonValue,
    remainingMs: number,
    run: ActiveRun,
  ): Promise<{ result: NodeResult; opIds: string[]; stopped?: 'abandoned-after-dispatch' }> {
    const opIds: string[] = [];
    let anyDispatched = false;
    const prepared = prepareConfig(registered, node, scope);
    if ('error' in prepared) return { result: prepared, opIds };
    const caps = checkNodeCapabilities(registered.manifest, prepared.config);
    if ('error' in caps) return { result: caps, opIds };

    const controller = new AbortController();
    run.controller = controller;
    const timeoutMs = Math.min(
      node.settings?.timeoutMs ?? registered.manifest.timeouts?.defaultMs ?? remainingMs,
      remainingMs,
    );
    const ctx: NodeContext = {
      executionId: runId,
      attemptId,
      nodeId: node.id,
      matchedCapabilities: caps.matched,
      signal: controller.signal,
      adapters,
      log: makeLogger(node.id),
      recordOperation: async (intent): Promise<OperationHandle> => {
        // 7. No intent, no dispatch. EX-12 point 3: capability checked again here.
        if (!matchCapabilities(registered.manifest.requires.anyOf))
          throw new Error('Capability lost before the side effect.');
        const opId = ids.next('op');
        await persist(runId, [
          {
            type: 'op.prepared',
            opId,
            nodeId: node.id,
            kind: intent.kind,
            intent: intent.summary,
            at: clock.now(),
          },
        ]);
        opIds.push(opId);
        await fault('op-intent', { runId, nodeId: node.id });
        let dispatched = false;
        return {
          opId,
          dispatching: async () => {
            if (dispatched) return;
            dispatched = true;
            anyDispatched = true;
            await persist(runId, [{ type: 'op.dispatched', opId, at: clock.now() }]);
            await fault('before-send', { runId, nodeId: node.id });
            // D-056 part 4: the owner is checked again right before the effect
            // leaves the runtime. A stale owner sends nothing.
            try {
              await store.checkOwner();
            } catch (error) {
              throw new PersistenceError(
                'This runtime no longer owns its data; nothing was sent.',
                error,
              );
            }
          },
        };
      },
    };

    if ((await load(runId)).cancelRequested) {
      return { result: { error: cancelledError() }, opIds };
    }

    let persistenceFailure: unknown;
    const execution = impl
      .execute(ctx, input, prepared.config)
      .catch((error: unknown): NodeResult => {
        // A failed write, or (in tests) a crash: stop here; nothing more is recorded.
        if (error instanceof PersistenceError || error instanceof RuntimeStop) {
          persistenceFailure = error;
          return { error: cancelledError() };
        }
        const errorId = ids.next('error');
        options.logSink?.({
          level: 'warn',
          nodeId: node.id,
          message: `Node threw (error ${errorId})`,
          data: { error: String(error) },
        });
        // A throw after the dispatch boundary leaves the effect unknown (R1).
        const internal = internalError(errorId, 'Something went wrong inside NEXUS.');
        return { error: anyDispatched ? { ...internal, outcome: 'uncertain' } : internal };
      });

    const timer = clock.timer(timeoutMs);
    type Race = { kind: 'done'; result: NodeResult } | { kind: 'timeout' } | { kind: 'cancel' };
    const onCancel = new Promise<Race>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve({ kind: 'cancel' }), {
        once: true,
      });
    });
    let race = await Promise.race<Race>([
      execution.then((result) => ({ kind: 'done' as const, result })),
      timer.promise.then(() => ({ kind: 'timeout' as const })),
      onCancel,
    ]);
    timer.cancel();
    if (race.kind === 'timeout') {
      const reason: AbortReason = { code: 'TIMEOUT' };
      controller.abort(reason);
    }
    if (race.kind !== 'done') {
      // Give the node a bounded time to stop and say what it knows (§12.1, §12.2).
      const grace = clock.timer(stopGraceMs);
      race = await Promise.race<Race>([
        execution.then((result) => ({ kind: 'done' as const, result })),
        grace.promise.then(() => ({ kind: 'timeout' as const })),
      ]);
      grace.cancel();
    }
    if (run.controller === controller) delete run.controller;
    if (persistenceFailure) throw persistenceFailure;
    if (race.kind === 'done') {
      const result = race.result;
      if ('error' in result && controller.signal.aborted) {
        // A node that stopped because of the signal reports it with the right code.
        const code = (controller.signal.reason as AbortReason | undefined)?.code;
        if (
          code === 'TIMEOUT' &&
          result.error.code !== 'TIMEOUT' &&
          result.error.outcome === 'none'
        ) {
          return {
            result: { ...result, error: timeoutError(timeoutMs, result.error.outcome) },
            opIds,
          };
        }
      }
      return { result, opIds };
    }
    // The node didn't stop: the engine stops waiting. If an effect may have
    // started, its outcome is uncertain.
    const view = await load(runId);
    const started = opIds.some((id) => view.ops[id]?.dispatched);
    const code = (controller.signal.reason as AbortReason | undefined)?.code ?? 'TIMEOUT';
    const error =
      code === 'CANCELLED'
        ? cancelledError(started ? 'uncertain' : 'none')
        : timeoutError(timeoutMs, started ? 'uncertain' : 'none');
    return started
      ? { result: { error }, opIds, stopped: 'abandoned-after-dispatch' }
      : { result: { error, sent: false }, opIds };
  }

  // ------------------------------------------------------------ recovery (§10.5, §11; OQ-7, D-078)

  type OutcomeEvent = Extract<RunEvent, { type: 'op.outcome' }>;
  type FinishedEvent = Extract<RunEvent, { type: 'node.finished' }>;

  /**
   * §11.2 steps 1 and 2: settles each operation that has no final outcome.
   * Proven never sent: not_dispatched. A file write: checked by name and
   * content. Anything else that may have been sent: uncertain (R4).
   */
  async function reconcile(view: RunView): Promise<{
    events: (OutcomeEvent | FinishedEvent)[];
    findings: JsonValue[];
    uncertain: string[];
  }> {
    const wf = view.workflow as unknown as Workflow;
    const events: (OutcomeEvent | FinishedEvent)[] = [];
    const findings: JsonValue[] = [];
    const uncertain: string[] = [];
    for (const op of Object.values(view.ops)) {
      if (op.state === 'uncertain') {
        uncertain.push(op.opId);
        continue;
      }
      if (op.state !== 'prepared' && op.state !== 'dispatched') continue;
      if (!op.dispatched) {
        const evidence = {
          source: 'recovery',
          reason: 'An intent was recorded but no dispatch: it never left NEXUS.',
        };
        events.push(opOutcome(op.opId, 'not_dispatched', evidence));
        findings.push({ opId: op.opId, outcome: 'not_dispatched' });
        continue;
      }
      let verification: FileVerification | undefined;
      if (op.kind === 'file' && options.adapters.files?.verify && isPlainObject(op.intent)) {
        try {
          verification = await options.adapters.files.verify({
            ...(op.intent as unknown as Omit<FileIntent, 'opId'>),
            opId: op.opId,
          });
        } catch (error) {
          verification = {
            outcome: 'unknown',
            evidence: { reason: `The check failed: ${String(error)}` },
          };
        }
      }
      if (verification?.outcome === 'not_applied') {
        events.push(
          opOutcome(op.opId, 'failed_known', { source: 'recovery', ...verification.evidence }),
        );
        findings.push({ opId: op.opId, outcome: 'failed_known' });
        continue;
      }
      if (verification?.outcome === 'applied') {
        // The effect happened. If its node's result wasn't stored, the node
        // rebuilds it from the verified effect, or the user decides.
        const node = wf.nodes.find((n) => n.id === op.nodeId);
        const nodeState = view.nodes[op.nodeId]?.state;
        const evidence = {
          source: 'recovery',
          filename: verification.filename,
          ...verification.evidence,
        };
        if (node && nodeState === 'running') {
          const registered = registry.get(node.type, node.typeVersion);
          const impl = implementations.get(`${node.type}@${node.typeVersion}`);
          const rebuilt = impl?.recoverOutput?.(op.intent, verification);
          const failure =
            rebuilt && registered && checkOutput(registered, rebuilt.port, rebuilt.value);
          if (rebuilt && registered && !failure) {
            events.push(opOutcome(op.opId, 'succeeded', evidence), {
              type: 'node.finished',
              nodeId: node.id,
              state: 'succeeded',
              port: rebuilt.port,
              output: rebuilt.value,
              classification: registered.manifest.outputClassification,
              at: clock.now(),
            });
            findings.push({
              opId: op.opId,
              outcome: 'succeeded',
              nodeId: node.id,
              result: 'rebuilt',
            });
            continue;
          }
          events.push(
            opOutcome(op.opId, 'uncertain', {
              ...evidence,
              reason: 'The file is there, but the step’s result can’t be rebuilt from it.',
            }),
          );
          uncertain.push(op.opId);
          findings.push({ opId: op.opId, outcome: 'uncertain', verified: 'applied' });
          continue;
        }
        events.push(opOutcome(op.opId, 'succeeded', evidence));
        findings.push({ opId: op.opId, outcome: 'succeeded' });
        continue;
      }
      const evidence =
        verification === undefined
          ? {
              source: 'recovery',
              reason:
                op.kind === 'http'
                  ? 'The request may have reached the service, and HTTP Request v1 has no way to check.'
                  : 'The write may have happened, and this runtime can’t check.',
            }
          : { source: 'recovery', ...verification.evidence };
      events.push(opOutcome(op.opId, 'uncertain', evidence));
      uncertain.push(op.opId);
      findings.push({ opId: op.opId, outcome: 'uncertain' });
    }
    return { events, findings, uncertain };
  }

  /** OQ-7 compatibility: the run can continue from its last safe checkpoint only if nothing it depends on changed. */
  async function incompatibility(view: RunView): Promise<string | undefined> {
    if (!isPlainObject(view.workflow)) return 'The stored workflow is not an object.';
    let hash: string;
    try {
      hash = await definitionHash(view.workflow);
    } catch {
      return 'The stored workflow can’t be read back the same way.';
    }
    if (hash !== view.definitionHash)
      return 'The stored workflow no longer matches its definition hash.';
    const result = validateWorkflow(view.workflow, registry, { capabilities: [...capabilities] });
    if (!result.valid) return 'The workflow no longer passes validation on this runtime.';
    for (const [id, n] of Object.entries(view.nodes)) {
      if (SAFE_STATES_FOR_NEXT.has(n.state) && n.port !== null && n.output === undefined)
        return `The stored result of "${id}" is missing.`;
    }
    return undefined;
  }

  function planFor(view: RunView): RecoveryPlan {
    const wf = view.workflow as unknown as Workflow;
    const completed: string[] = [];
    const rerun: string[] = [];
    const notStarted: string[] = [];
    for (const n of wf.nodes) {
      const node = view.nodes[n.id];
      if (!node || (node.state === 'pending' && node.attempts === 0)) notStarted.push(n.id);
      else if (
        node.state === 'skipped' ||
        (SAFE_STATES_FOR_NEXT.has(node.state) && node.port !== null)
      )
        completed.push(n.id);
      else rerun.push(n.id);
    }
    return {
      definitionHash: view.definitionHash,
      completed,
      rerun,
      notStarted,
      operations: Object.values(view.ops).map((op) => ({
        opId: op.opId,
        nodeId: op.nodeId,
        state: op.state,
      })),
      attempts: view.attempts.length,
    };
  }

  const planIdOf = (plan: RecoveryPlan): Promise<string> => sha256Hex(canonicalize(plan));

  async function startup(): Promise<{ runId: string; from: string }[]> {
    await store.checkOwner();
    const found: { runId: string; from: string }[] = [];
    for (const runId of await store.listRuns()) {
      if (active.has(runId)) continue;
      const view = await load(runId);
      if (view.state === 'starting' || view.state === 'running') {
        await setState(runId, 'interrupted', {
          reason: 'NEXUS stopped while this run was active. Nothing has been repeated.',
        });
      } else if (view.state === 'recovering') {
        // §6.3 has no recovering -> interrupted: settle what can be settled now.
        const { events, findings, uncertain } = await reconcile(view);
        await persist(runId, [
          {
            type: 'recovery.inspected',
            attemptId: view.attempts.at(-1)?.attemptId ?? null,
            findings,
            at: clock.now(),
          },
          ...events,
        ]);
        await setState(
          runId,
          uncertain.length ? 'needs_attention' : 'on_hold',
          uncertain.length
            ? {
                reason:
                  'NEXUS stopped during a recovery, and an action may or may not have happened.',
              }
            : { reason: 'NEXUS stopped during a recovery. Inspect the run again to continue.' },
        );
      } else if (TERMINAL_RUN_STATES.has(view.state)) {
        continue;
      }
      found.push({ runId, from: view.state });
    }
    return found;
  }

  async function inspect(runId: string): Promise<InspectResult> {
    if (active.has(runId)) throw new Error(`Run ${runId} is running in this engine.`);
    await store.checkOwner();
    let view = await load(runId);
    if (!['interrupted', 'on_hold', 'awaiting_approval'].includes(view.state))
      throw new Error(`inspect() needs an interrupted or paused run; ${runId} is ${view.state}.`);
    const { events, findings, uncertain } = await reconcile(view);
    await persist(runId, [
      {
        type: 'recovery.inspected',
        attemptId: view.attempts.at(-1)?.attemptId ?? null,
        findings,
        at: clock.now(),
      },
      ...events,
    ]);
    view = await load(runId);
    const problem = uncertain.length
      ? 'An action may or may not have happened, and NEXUS can’t check which. You decide what happens next.'
      : await incompatibility(view);
    if (problem) {
      if (view.state === 'on_hold') return { state: 'on_hold', reason: problem, uncertain };
      await setState(runId, 'needs_attention', { reason: problem });
      return { state: 'needs_attention', reason: problem, uncertain };
    }
    const plan = planFor(view);
    const planId = await planIdOf(plan);
    if (view.state === 'awaiting_approval') {
      if (view.plan?.planId === planId) return { state: 'awaiting_approval', planId, plan };
      await setState(runId, 'on_hold', { reason: 'The situation changed; a new plan follows.' });
    }
    await persist(runId, [
      { type: 'recovery.plan', planId, plan: plan as unknown as JsonValue, at: clock.now() },
    ]);
    await setState(runId, 'awaiting_approval', {
      reason: 'NEXUS can continue this run. Check the plan, then approve it.',
    });
    return { state: 'awaiting_approval', planId, plan };
  }

  async function approve(runId: string, planId: string): Promise<RunView> {
    if (active.has(runId)) throw new Error(`Run ${runId} is already running.`);
    const view = await load(runId);
    if (view.state !== 'awaiting_approval')
      throw new Error(`approve() needs a run awaiting approval; ${runId} is ${view.state}.`);
    // T5: approval binds to the exact plan. Anything else changes nothing.
    const current = await planIdOf(planFor(view));
    if (view.plan?.planId !== planId || current !== planId || (await incompatibility(view))) {
      await setState(runId, 'on_hold', {
        reason: 'The plan you approved is out of date. Nothing ran; inspect the run again.',
      });
      return load(runId);
    }
    await store.checkOwner();
    const plan = planFor(view);
    const run: ActiveRun = {};
    active.set(runId, run);
    try {
      await persist(runId, [
        { type: 'recovery.decision', decision: 'approve', planId, by: 'user', at: clock.now() },
      ]);
      await setState(runId, 'recovering');
      // ESR-3: same Run ID, a new Execution Attempt. ASSUMPTION: the run's
      // time limit counts from the start of this attempt.
      const attemptId = ids.next('attempt');
      const startedAt = clock.now();
      await persist(runId, [
        { type: 'attempt.started', attemptId, at: startedAt },
        ...plan.rerun.map((nodeId) => ({
          type: 'node.reset' as const,
          nodeId,
          reason: 'It had no effect before the interruption; it runs again.',
          at: startedAt,
        })),
      ]);
      if (checkStorage) {
        const health = await store.health();
        if (!health.ok) {
          await persist(runId, [
            { type: 'storage.low', health: health as unknown as JsonValue, at: clock.now() },
          ]);
          await setState(runId, 'on_hold', {
            reason: `Not continued: ${health.reason ?? 'storage is low'} Free some space or move your data, then continue.`,
          });
          return load(runId);
        }
      }
      await setState(runId, 'running');
      await schedule(runId, attemptId, startedAt, run);
      return load(runId);
    } finally {
      active.delete(runId);
    }
  }

  async function resolve(runId: string, resolution: Resolution): Promise<RunView> {
    const view = await load(runId);
    if (view.state !== 'needs_attention')
      throw new Error(`resolve() needs a run that needs attention; ${runId} is ${view.state}.`);
    const at = clock.now();
    const note = resolution.note === undefined ? {} : { note: resolution.note };
    if (resolution.decision === 'fail_run') {
      await persist(runId, [
        { type: 'recovery.decision', decision: 'fail_run', by: 'user', ...note, at },
      ]);
      await setState(runId, 'failed', { reason: 'Closed by the user after an interruption.' });
      return load(runId);
    }
    const op = view.ops[resolution.opId];
    if (!op || op.state !== 'uncertain')
      throw new Error(`Operation ${resolution.opId} isn’t waiting for a decision.`);
    const decision: RunEvent = {
      type: 'recovery.decision',
      decision: resolution.decision,
      opId: op.opId,
      by: 'user',
      ...note,
      at,
    };
    if (resolution.decision === 'applied') {
      const wf = view.workflow as unknown as Workflow;
      const node = wf.nodes.find((n) => n.id === op.nodeId);
      const registered = node && registry.get(node.type, node.typeVersion);
      if (!node || !registered)
        throw new Error(`Operation ${op.opId} has no node in this workflow.`);
      const port = resolution.port ?? 'main';
      const failure = checkOutput(registered, port, resolution.output);
      if (failure) throw new Error(`That result doesn’t fit the step: ${failure.message}`);
      await persist(runId, [
        decision,
        opOutcome(op.opId, 'succeeded', { source: 'user', ...note }),
        {
          type: 'node.finished',
          nodeId: node.id,
          state: 'succeeded',
          port,
          output: resolution.output,
          classification: registered.manifest.outputClassification,
          at,
        },
      ]);
    } else {
      await persist(runId, [
        decision,
        opOutcome(op.opId, 'failed_known', { source: 'user', ...note }),
      ]);
    }
    const after = await load(runId);
    if (!Object.values(after.ops).some((o) => o.state === 'uncertain')) {
      await setState(runId, 'on_hold', {
        reason: 'Every action is settled. Inspect the run to continue it.',
      });
    }
    return load(runId);
  }

  return { submit, execute, cancel, load, startup, inspect, approve, resolve };
}

const TERMINAL_RUN_STATES: ReadonlySet<string> = new Set(['succeeded', 'failed', 'cancelled']);

function cancelledError(outcome: 'none' | 'uncertain' = 'none'): NexusError {
  return nexusError('CANCELLED', 'The run was cancelled.', 'cancelled', { outcome });
}

function timeoutError(ms: number, outcome: 'none' | 'uncertain'): NexusError {
  return nexusError(
    'TIMEOUT',
    `The step didn't finish within its ${ms} ms time limit.`,
    'timeout',
    {
      hint: 'Raise the node’s time limit, or check whether the service is slow or down.',
      retryable: outcome === 'none',
      outcome,
      details: { timeoutMs: ms },
    },
  );
}
