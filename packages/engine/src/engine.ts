/**
 * The workflow engine: one node at a time, in one runtime (Gate 2 Phase 3).
 *
 * Follows execution spec §5 to §7, §10 and §12, with D-075 (OQ-4, OQ-6,
 * OQ-9). Durable stores, interruption and recovery are Phase 4: here the
 * engine runs a queued run to a stop and never resumes one.
 */
import {
  definitionHash,
  isPlainObject,
  isSecretHeaderName,
  MISSING,
  ReferenceNotFoundError,
  resolveConfig,
  resolveSideEffects,
  ruleApplies,
  validateWorkflow,
  type NodeManifest,
  type NodeRegistry,
  type RegisteredNode,
  type SchemaNode,
} from '@nexus/schema';
import { errorOutput, internalError, nexusError } from './errors.js';
import { project, type OperationView, type RunEvent, type RunView } from './journal.js';
import { checkPolicy, DEFAULT_RETRY_POLICY, type RetryPolicy } from './policy.js';
import { canTransition, IllegalTransitionError, type RunState } from './states.js';
import type { RunStore } from './store.js';
import type {
  AbortReason,
  Adapters,
  Clock,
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

export interface Engine {
  /** Steps 1 and 2: accept and persist the run (`queued`). A repeated submission ID returns the existing run. */
  submit(request: SubmitRequest): Promise<{ runId: string; duplicate: boolean }>;
  /** Steps 3 to 11: runs a queued run until it stops. */
  execute(runId: string): Promise<RunView>;
  /** Requests cancellation (execution spec §12.1). */
  cancel(runId: string): Promise<void>;
  load(runId: string): Promise<RunView>;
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

  async function persist(runId: string, events: RunEvent[]): Promise<void> {
    try {
      await store.append(runId, events);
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
        JSON.stringify(data, (k, v: unknown) => (k && isSecretHeaderName(k) ? '[redacted]' : v)),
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
        let dispatched = false;
        return {
          opId,
          dispatching: async () => {
            if (dispatched) return;
            dispatched = true;
            anyDispatched = true;
            await persist(runId, [{ type: 'op.dispatched', opId, at: clock.now() }]);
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
        if (error instanceof PersistenceError) {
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

  return { submit, execute, cancel, load };
}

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
