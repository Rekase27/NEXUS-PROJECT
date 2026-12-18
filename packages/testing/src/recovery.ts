/**
 * The interruption matrix (testing standards §5.1; Gate 2 plan §4.5): a
 * crash, and a failed write, at each fault point of a workflow that uses all
 * five node types: it reads (GET), checks a condition, shapes the data, acts
 * (POST) and saves a file, with a branch that is skipped. After each, a new engine starts on the
 * same store and a scripted user settles what NEXUS can't check and approves
 * the recovery plan. The run must end as a clean run does, with the POST made
 * once and the file saved once, and history only ever appended.
 *
 * It runs unchanged in Node and in browsers; the store is the caller's.
 */
import {
  canTransition,
  createEngine,
  RuntimeStop,
  type Engine,
  type FaultPoint,
  type JsonValue,
  type OperationView,
  type RunEvent,
  type RunStore,
  type RunView,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { canonicalize, defaultRegistry } from '@nexus/schema';
import {
  fakeClock,
  folderFiles,
  httpDouble,
  seededIds,
  type FileDouble,
  type HttpDouble,
} from './doubles.js';
import { PROFILE_CAPABILITIES } from './fixtures.js';

const API = 'https://api.example.test';
const POST_KEY = `POST ${API}/orders`;

/**
 * All five first-release node types (Gate 2's exit criterion):
 * start (Manual Trigger) → get (GET, no effect) → check (Condition) →
 * true: shape (Transform/JSON) → post (POST, an effect) → save (Save File);
 * false: skipped (Transform/JSON), which never runs.
 */
export const MATRIX_WORKFLOW: JsonValue = {
  format: 'nexus.workflow',
  schemaVersion: '1.0',
  id: 'wf_01JZ0000000000000000000900',
  version: 1,
  name: 'interruption matrix',
  nodes: [
    {
      id: 'start',
      type: 'core.manual-trigger',
      typeVersion: 1,
      name: 'start',
      config: { sampleInput: { day: '2026-12-08', qty: 3 } },
    },
    {
      id: 'get',
      type: 'core.http-request',
      typeVersion: 1,
      name: 'get',
      config: { method: 'GET', url: `${API}/price`, responseFormat: 'json' },
    },
    {
      id: 'check',
      type: 'core.condition',
      typeVersion: 1,
      name: 'check',
      config: { rules: [{ left: '{{ input.body.price }}', operator: 'greaterThan', right: 0 }] },
    },
    {
      id: 'shape',
      type: 'core.transform-json',
      typeVersion: 1,
      name: 'shape',
      config: {
        operation: 'build',
        template: { day: '{{ nodes.start.output.day }}', total: '{{ input.body.price }}' },
      },
    },
    {
      id: 'skipped',
      type: 'core.transform-json',
      typeVersion: 1,
      name: 'skipped',
      config: { operation: 'build', template: { reason: 'no price' } },
    },
    {
      id: 'post',
      type: 'core.http-request',
      typeVersion: 1,
      name: 'post',
      config: {
        method: 'POST',
        url: `${API}/orders`,
        responseFormat: 'json',
        body: { type: 'json', value: { day: '{{ input.day }}', total: '{{ input.total }}' } },
      },
    },
    {
      id: 'save',
      type: 'core.save-file',
      typeVersion: 1,
      name: 'save',
      config: {
        filename: 'receipt-{{ nodes.start.output.day }}.json',
        content: '{{ input.body }}',
        format: 'json',
      },
    },
  ],
  edges: [
    { id: 'e1', from: { node: 'start', port: 'main' }, to: { node: 'get', port: 'main' } },
    { id: 'e2', from: { node: 'get', port: 'main' }, to: { node: 'check', port: 'main' } },
    { id: 'e3', from: { node: 'check', port: 'true' }, to: { node: 'shape', port: 'main' } },
    { id: 'e4', from: { node: 'check', port: 'false' }, to: { node: 'skipped', port: 'main' } },
    { id: 'e5', from: { node: 'shape', port: 'main' }, to: { node: 'post', port: 'main' } },
    { id: 'e6', from: { node: 'post', port: 'main' }, to: { node: 'save', port: 'main' } },
  ],
};

/** Every node of the matrix workflow that runs. */
export const MATRIX_NODES = ['start', 'get', 'check', 'shape', 'post', 'save'] as const;

/** The matrix's recorded answers. */
export const MATRIX_ROUTES = {
  [`GET ${API}/price`]: [{ status: 200, body: { price: 42 } }],
  [POST_KEY]: [{ status: 201, body: { id: 'ord_1', status: 'accepted' } }],
};

export type FaultMode = 'crash' | 'write-fails';

/** Where a fault strikes: a fault point, at a node (absent for run-created). */
export interface FaultCase {
  readonly point: FaultPoint | 'file-temp-written';
  readonly nodeId?: string;
  readonly mode: FaultMode;
}

/** Every case of the matrix: §5.1's six points, at each node they apply to, by crash and by failed write. */
export function matrixCases(): FaultCase[] {
  const at: [FaultCase['point'], string | undefined][] = [
    ['run-created', undefined],
    ...MATRIX_NODES.map((n): [FaultCase['point'], string] => ['node-started', n]),
    ['op-intent', 'post'],
    ['op-intent', 'save'],
    ['op-dispatched', 'post'],
    ['op-dispatched', 'save'],
    ...MATRIX_NODES.filter((n) => n !== 'start').map((n): [FaultCase['point'], string] => [
      'node-result',
      n,
    ]),
    ...MATRIX_NODES.map((n): [FaultCase['point'], string] => ['next-node', n]),
  ];
  const cases: FaultCase[] = [];
  for (const mode of ['crash', 'write-fails'] as const)
    for (const [point, nodeId] of at) cases.push({ point, mode, ...(nodeId ? { nodeId } : {}) });
  // A crash between writing the temporary file and renaming it (D-078).
  cases.push({ point: 'file-temp-written', nodeId: 'save', mode: 'crash' });
  return cases;
}

export interface MatrixHost {
  readonly name: string;
  /** A new, empty store. */
  open(): Promise<RunStore>;
  /** The same data after a restart (a durable store reopens; memory returns the same store). */
  restart(store: RunStore): Promise<RunStore>;
  close?(store: RunStore): Promise<void>;
}

export interface CaseResult {
  readonly name: string;
  readonly pass: boolean;
  readonly failures: string[];
  readonly finalState: string;
  readonly posts: number;
  readonly attempts: number;
  readonly decisions: string[];
}

interface World {
  readonly http: HttpDouble;
  readonly files: FileDouble;
  readonly clock: ReturnType<typeof fakeClock>;
}

function newWorld(
  onArrive?: () => void | Promise<void>,
  onStage?: (stage: 'temp-written' | 'renamed') => void,
): World {
  const clock = fakeClock();
  return {
    clock,
    http: httpDouble(MATRIX_ROUTES, {
      clock,
      ...(onArrive ? { onArrive: (a) => (a.key === POST_KEY ? onArrive() : undefined) } : {}),
    }),
    files: folderFiles(onStage ? { onStage: (stage) => onStage(stage) } : {}),
  };
}

function engineFor(
  store: RunStore,
  world: World,
  faultHook?: (p: FaultPoint, at: { runId: string; nodeId?: string }) => void,
  ids = seededIds(),
): Engine {
  return createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: PROFILE_CAPABILITIES.worker,
    adapters: { http: world.http, files: world.files },
    clock: world.clock,
    ids,
    ...(faultHook ? { faultHook } : {}),
  });
}

/** IDs that don't repeat across restarts: each runtime start has its own prefix. */
function restartIds(n: number) {
  const inner = seededIds();
  return {
    next: (kind: Parameters<ReturnType<typeof seededIds>['next']>[0]) =>
      inner.next(kind).replace('_', `_r${n}_`),
  };
}

/** Wraps a store so the write for a fault point fails once, as a full or broken disk would. */
function failingStore(inner: RunStore, fault: FaultCase, fired: { done: boolean }): RunStore {
  let afterFinish = false;
  const opNodes = new Map<string, string>();
  const matches = (events: readonly RunEvent[]): boolean => {
    for (const e of events) if (e.type === 'op.prepared') opNodes.set(e.opId, e.nodeId);
    if (fault.point === 'next-node' && afterFinish) return true;
    return events.some((e) => {
      switch (fault.point) {
        case 'node-started':
          return e.type === 'node.started' && e.nodeId === fault.nodeId;
        case 'op-intent':
          return e.type === 'op.prepared' && e.nodeId === fault.nodeId;
        case 'op-dispatched':
          return e.type === 'op.dispatched' && opNodes.get(e.opId) === fault.nodeId;
        case 'node-result':
          return e.type === 'node.finished' && e.nodeId === fault.nodeId;
        default:
          return false;
      }
    });
  };
  return {
    ...inner,
    kind: inner.kind,
    generation: inner.generation,
    createRun(runId, submissionId, events) {
      if (!fired.done && fault.point === 'run-created') {
        fired.done = true;
        return Promise.reject(new Error('simulated write failure'));
      }
      return inner.createRun(runId, submissionId, events);
    },
    append(runId, events) {
      if (!fired.done && matches(events)) {
        fired.done = true;
        return Promise.reject(new Error('simulated write failure'));
      }
      if (
        fault.point === 'next-node' &&
        events.some((e) => e.type === 'node.finished' && e.nodeId === fault.nodeId)
      )
        afterFinish = true;
      return inner.append(runId, events);
    },
    read: (runId) => inner.read(runId),
    listRuns: () => inner.listRuns(),
    checkOwner: () => inner.checkOwner(),
    health: () => inner.health(),
    close: () => inner.close(),
  };
}

export interface ScriptedUser {
  /** Whether an uncertain action really happened, as the user would check with the service. */
  happened(op: OperationView): boolean;
  /** The step's result, as the user would read it from the service. */
  outputFor(nodeId: string): JsonValue;
}

/**
 * The scripted user: settles uncertain actions the way the user would, after
 * checking the service, and approves each recovery plan. Problems go to `failures`.
 */
export async function settleRun(
  engine: Engine,
  runId: string,
  user: ScriptedUser,
  failures: string[],
): Promise<RunView> {
  for (let round = 0; round < 12; round++) {
    const view = await engine.load(runId);
    switch (view.state) {
      case 'succeeded':
      case 'failed':
      case 'cancelled':
        return view;
      case 'queued':
        await engine.execute(runId);
        break;
      case 'interrupted':
      case 'on_hold':
      case 'awaiting_approval': {
        const result = await engine.inspect(runId);
        if (result.state === 'awaiting_approval') await engine.approve(runId, result.planId);
        else if (result.state === 'on_hold') {
          failures.push(`a paused run couldn’t continue: ${result.reason}`);
          return engine.load(runId);
        }
        break;
      }
      case 'needs_attention': {
        const uncertain = Object.values(view.ops).filter((o) => o.state === 'uncertain');
        if (uncertain.length === 0) {
          failures.push(`needs attention with nothing to settle: ${view.reason ?? ''}`);
          return view;
        }
        for (const op of uncertain) {
          if (user.happened(op)) {
            const output = user.outputFor(op.nodeId);
            await engine.resolve(runId, {
              opId: op.opId,
              decision: 'applied',
              output,
              note: 'checked with the service',
            });
          } else {
            await engine.resolve(runId, {
              opId: op.opId,
              decision: 'not_applied',
              note: 'not on the service',
            });
          }
        }
        break;
      }
      default:
        failures.push(`unexpected state ${view.state}`);
        return view;
    }
  }
  failures.push('the run didn’t finish within 12 rounds');
  return engine.load(runId);
}

/** The matrix's user: checks the HTTP double and the folder for what happened; reads results off a clean run. */
export function matrixUser(
  world: { http: HttpDouble; files: FileDouble },
  clean: RunView,
): ScriptedUser {
  return {
    happened: (op) =>
      op.kind === 'http'
        ? world.http.world.some((a) => a.key === POST_KEY)
        : world.files.files.size > 0,
    outputFor(nodeId) {
      const output = clean.nodes[nodeId]?.output;
      if (output === undefined) throw new Error(`No clean output for ${nodeId}.`);
      return output;
    },
  };
}

/** Invariants over the whole journal. */
export function checkJournal(events: RunEvent[], failures: string[]): void {
  let state = 'queued';
  let latestPlan: string | undefined;
  let approved: string | undefined;
  const opNode = new Map<string, string>();
  const uncertainNodes = new Set<string>();
  for (const e of events) {
    if (e.type === 'run.state') {
      if (e.from !== state) failures.push(`state change from ${e.from}, but the run was ${state}`);
      if (!canTransition(e.from, e.to)) failures.push(`illegal state change ${e.from} → ${e.to}`);
      if (e.to === 'recovering' && (approved === undefined || approved !== latestPlan))
        failures.push('recovering without approval of the latest plan (T5)');
      if (e.to === 'recovering') approved = undefined;
      state = e.to;
    }
    if (e.type === 'recovery.plan') latestPlan = e.planId;
    if (e.type === 'recovery.decision' && e.decision === 'approve') approved = e.planId;
    if (e.type === 'op.prepared') opNode.set(e.opId, e.nodeId);
    if (e.type === 'op.outcome' && e.outcome === 'uncertain')
      uncertainNodes.add(opNode.get(e.opId) ?? '');
    // R2: a node with an uncertain outcome runs again only after the user says it didn't happen.
    if (e.type === 'recovery.decision' && e.decision === 'not_applied' && e.opId)
      uncertainNodes.delete(opNode.get(e.opId) ?? '');
    if (e.type === 'node.started' && uncertainNodes.has(e.nodeId))
      failures.push(`R2: ${e.nodeId} ran again after an uncertain outcome`);
  }
}

const caseName = (c: FaultCase) => `${c.mode} at ${c.point}${c.nodeId ? ` (${c.nodeId})` : ''}`;

export async function cleanRun(
  host: MatrixHost,
): Promise<{ view: RunView; files: string[]; posts: number }> {
  const store = await host.open();
  const world = newWorld();
  const engine = engineFor(store, world);
  const { runId } = await engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 'sub_clean' });
  const view = await engine.execute(runId);
  await host.close?.(store);
  return {
    view,
    files: [...world.files.files.keys()],
    posts: world.http.world.filter((a) => a.key === POST_KEY).length,
  };
}

export async function runFaultCase(
  host: MatrixHost,
  fault: FaultCase,
  clean: RunView,
): Promise<CaseResult> {
  const failures: string[] = [];
  const fired = { done: false };
  const stop = () => {
    if (fired.done) return;
    fired.done = true;
    throw new RuntimeStop(`crash: ${caseName(fault)}`);
  };
  const base = await host.open();
  const current = { store: base };
  // R1: the POST never reaches the service without a durable "dispatched" record.
  const onPost = async () => {
    let recorded = false;
    for (const id of await current.store.listRuns()) {
      const events = await current.store.read(id);
      const posts = new Set(
        events
          .filter((e) => e.type === 'op.prepared' && e.nodeId === 'post')
          .map((e) => (e as { opId: string }).opId),
      );
      const settled = new Set(
        events.filter((e) => e.type === 'op.outcome').map((e) => (e as { opId: string }).opId),
      );
      if (
        events.some((e) => e.type === 'op.dispatched' && posts.has(e.opId) && !settled.has(e.opId))
      )
        recorded = true;
    }
    if (!recorded) failures.push('R1: the POST arrived with no open durable dispatch record');
    if (fault.mode === 'crash' && fault.point === 'op-dispatched' && fault.nodeId === 'post')
      stop();
  };
  const world = newWorld(
    onPost,
    fault.mode === 'crash' && fault.nodeId === 'save'
      ? (stage) => {
          if (
            (fault.point === 'op-dispatched' && stage === 'renamed') ||
            (fault.point === 'file-temp-written' && stage === 'temp-written')
          )
            stop();
        }
      : undefined,
  );
  const first = fault.mode === 'write-fails' ? failingStore(base, fault, fired) : base;
  const hook =
    fault.mode === 'crash'
      ? (point: FaultPoint, at: { runId: string; nodeId?: string }) => {
          if (point === fault.point && (fault.nodeId === undefined || at.nodeId === fault.nodeId))
            stop();
        }
      : undefined;
  const engine1 = engineFor(first, world, hook, restartIds(1));
  const request = { workflow: MATRIX_WORKFLOW, submissionId: 'sub_matrix' };
  let runId: string | undefined;
  let stopped = false;
  try {
    runId = (await engine1.submit(request)).runId;
    await engine1.execute(runId);
  } catch {
    stopped = true;
  }
  if (!fired.done || !stopped) failures.push('the fault never struck');
  const before = runId ? await base.read(runId) : [];

  // The restart: a new engine on the same data.
  const store = await host.restart(base);
  current.store = store;
  const engine2 = engineFor(store, world, undefined, restartIds(2));
  await engine2.startup();
  if (!runId) runId = (await engine2.submit(request)).runId; // nothing was stored: the user presses Run again
  const view = await settleRun(engine2, runId, matrixUser(world, clean), failures);
  const events = await store.read(runId);
  await host.close?.(store);

  if (view.state !== 'succeeded') failures.push(`ended ${view.state}: ${view.reason ?? ''}`);
  const posts = world.http.world.filter((a) => a.key === POST_KEY).length;
  if (posts !== 1) failures.push(`the POST arrived ${posts} times`);
  const files = [...world.files.files.keys()];
  if (files.length !== 1 || files[0] !== 'receipt-2026-12-08.json')
    failures.push(`files: ${JSON.stringify(files)}`);
  if (world.files.temp.size)
    failures.push(`temporary files left: ${[...world.files.temp.keys()].join(', ')}`);
  for (const id of MATRIX_NODES)
    if (
      canonicalize(view.nodes[id]?.output ?? null) !== canonicalize(clean.nodes[id]?.output ?? null)
    )
      failures.push(`output of ${id} differs from a clean run`);
  if (JSON.stringify(events.slice(0, before.length)) !== JSON.stringify(before))
    failures.push('history was rewritten');
  checkJournal(events, failures);
  if (view.nodes['skipped']?.state !== 'skipped') failures.push('the false branch wasn’t skipped');
  // Execution spec §7: a failed write is never reported as a node failure.
  if (events.some((e) => e.type === 'node.finished' && e.state === 'failed'))
    failures.push('a node was reported failed');
  if (fault.point !== 'run-created' && view.attempts.length < 2)
    failures.push('no new attempt after the interruption');

  return {
    name: caseName(fault),
    pass: failures.length === 0,
    failures,
    finalState: view.state,
    posts,
    attempts: view.attempts.length,
    decisions: view.decisions.map((d) => d.decision),
  };
}

export async function runFaultMatrix(
  host: MatrixHost,
  cases = matrixCases(),
): Promise<CaseResult[]> {
  const clean = await cleanRun(host);
  const results: CaseResult[] = [];
  for (const c of cases) results.push(await runFaultCase(host, c, clean.view));
  return results;
}
