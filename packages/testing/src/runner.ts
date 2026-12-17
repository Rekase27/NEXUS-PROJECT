/**
 * Runs the run fixtures against the real engine and nodes, in whichever
 * runtime loads it (Node or a browser), and checks the invariants on every
 * run (testing standards §4.2, §5.1; R1 to R4).
 */
import {
  canTransition,
  createEngine,
  createMemoryStore,
  TERMINAL_STATES,
  type Engine,
  type JsonValue,
  type RunEvent,
  type RunStore,
  type RunView,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { canonicalize, defaultRegistry, sha256Hex } from '@nexus/schema';
import {
  fakeClock,
  folderFiles,
  httpDouble,
  offeredFiles,
  seededIds,
  type Arrival,
} from './doubles.js';
import {
  FIXTURES,
  PROFILE_CAPABILITIES,
  type Expectation,
  type Profile,
  type RunFixture,
} from './fixtures.js';

/** What a run did, without times or messages: the same in every runtime. */
export interface Observed {
  readonly state: string;
  readonly handledErrors: boolean;
  readonly errorCode?: string;
  readonly nodes: Record<string, string>;
  readonly errors: Record<string, string>;
  readonly attempts: Record<string, number>;
  readonly operations: string[];
  readonly requests: Record<string, number>;
  readonly backoffMs: number[];
  readonly files: string[];
  readonly validation: string[];
  readonly duplicate: boolean;
}

export interface FixtureResult {
  readonly name: string;
  readonly profile: Profile;
  readonly pass: boolean;
  readonly failures: string[];
  readonly observed: Observed;
}

export interface ConformanceSummary {
  readonly runtime: string;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  /** sha256 of every observed result, canonical: equal digests mean equal behaviour. */
  readonly digest: string;
  readonly results: FixtureResult[];
}

const EXTERNAL = /^(POST|PUT|PATCH|DELETE) /;

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Expected objects match when every expected key matches; everything else must be equal. */
function matches(expected: unknown, actual: unknown): boolean {
  if (isPlain(expected))
    return (
      isPlain(actual) &&
      Object.entries(expected).every(([k, v]) => k in actual && matches(v, actual[k]))
    );
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((v, i) => matches(v, actual[i]))
    );
  return Object.is(expected, actual);
}

function expectationFor(fixture: RunFixture, profile: Profile): Expectation {
  const e = fixture.expect;
  return 'run' in e
    ? (e as Expectation)
    : ((e as Partial<Record<Profile, Expectation>>)[profile] as Expectation);
}

/** Invariants every run must keep, whatever the fixture says. */
function checkInvariants(events: RunEvent[], unrecorded: Arrival[]): string[] {
  const failures: string[] = [];
  // R1: an external request never reaches its destination without a durable "may have been sent" record.
  for (const a of unrecorded) failures.push(`R1: ${a.key} arrived with no durable dispatch record`);
  // §6.3: every state change is legal and follows the one before.
  let state = 'queued';
  for (const ev of events) {
    if (ev.type !== 'run.state') continue;
    if (ev.from !== state) failures.push(`state change from ${ev.from}, but the run was ${state}`);
    if (!canTransition(ev.from, ev.to)) failures.push(`illegal state change ${ev.from} → ${ev.to}`);
    state = ev.to;
  }
  // `needs_attention` waits for the user (§6.1); every other stop is terminal.
  if (!(TERMINAL_STATES as ReadonlySet<string>).has(state) && state !== 'needs_attention')
    failures.push(`the run stopped in ${state}, which isn't a stop state`);
  // R2: once an operation is uncertain, its node never runs again.
  const uncertain = new Map<string, number>();
  const opNode = new Map<string, string>();
  events.forEach((ev, i) => {
    if (ev.type === 'op.prepared') opNode.set(ev.opId, ev.nodeId);
    if (ev.type === 'op.outcome' && ev.outcome === 'uncertain')
      uncertain.set(opNode.get(ev.opId) ?? '', i);
    if (ev.type === 'node.started' && uncertain.has(ev.nodeId))
      failures.push(`R2: ${ev.nodeId} ran again after an uncertain outcome`);
  });
  return failures;
}

function observe(
  view: RunView,
  events: RunEvent[],
  world: Arrival[],
  slept: number[],
  files: string[],
  duplicate: boolean,
): Observed {
  const nodes: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const attempts: Record<string, number> = {};
  for (const [id, n] of Object.entries(view.nodes)) {
    nodes[id] = n.port && n.state !== 'skipped' ? `${n.state}:${n.port}` : n.state;
    if (n.error && n.state !== 'succeeded') errors[id] = n.error.code;
    if (n.attempts) attempts[id] = n.attempts;
  }
  const requests: Record<string, number> = {};
  for (const a of world) requests[a.key] = (requests[a.key] ?? 0) + 1;
  const operations = events
    .filter((e): e is Extract<RunEvent, { type: 'op.outcome' }> => e.type === 'op.outcome')
    .map((e) => e.outcome);
  return {
    state: view.state,
    handledErrors: view.handledErrors,
    ...(view.error ? { errorCode: view.error.code } : {}),
    nodes,
    errors,
    attempts,
    operations,
    requests,
    backoffMs: [...slept],
    files: [...files].sort(),
    validation: [...new Set((view.problems ?? []).map((p) => p.code))].sort(),
    duplicate,
  };
}

function compare(expect: Expectation, seen: Observed): string[] {
  const f: string[] = [];
  const check = (label: string, expected: unknown, actual: unknown) => {
    if (expected !== undefined && !matches(expected, actual))
      f.push(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  };
  check('run state', expect.run.state, seen.state);
  check('handled errors', expect.run.handledErrors, seen.handledErrors);
  check('run error', expect.run.errorCode, seen.errorCode);
  if (expect.nodes && Object.keys(expect.nodes).length === 0)
    check('nodes', {}, Object.keys(seen.nodes).length ? seen.nodes : {});
  else
    for (const [id, s] of Object.entries(expect.nodes ?? {}))
      check(`node ${id}`, s, seen.nodes[id] ?? 'not run');
  for (const [id, c] of Object.entries(expect.errors ?? {}))
    check(`error ${id}`, c, seen.errors[id]);
  for (const [id, n] of Object.entries(expect.attempts ?? {}))
    check(`attempts ${id}`, n, seen.attempts[id] ?? 0);
  if (expect.requests) {
    if (Object.keys(expect.requests).length === 0) check('requests', {}, seen.requests);
    for (const [k, n] of Object.entries(expect.requests))
      check(`requests ${k}`, n, seen.requests[k] ?? 0);
  }
  check('backoff', expect.backoffMs, seen.backoffMs);
  check('operations', expect.operations, seen.operations);
  check('files', expect.files ? [...expect.files].sort() : undefined, seen.files);
  if (expect.validation)
    for (const code of expect.validation)
      if (!seen.validation.includes(code))
        f.push(`validation: expected ${code}, got ${seen.validation.join(', ') || 'none'}`);
  check('duplicate', expect.duplicate, seen.duplicate);
  return f;
}

export async function runFixture(fixture: RunFixture, profile: Profile): Promise<FixtureResult> {
  const store: RunStore = createMemoryStore();
  const clock = fakeClock();
  const files = profile === 'worker' ? folderFiles(fixture.files) : offeredFiles(fixture.files);
  const box: { engine?: Engine } = {};
  let runId = '';
  const unrecorded: Arrival[] = [];
  const http = httpDouble(fixture.http ?? {}, {
    clock,
    async onArrive(arrival) {
      if (EXTERNAL.test(arrival.key)) {
        const view = await box.engine?.load(runId);
        if (!view || !Object.values(view.ops).some((op) => op.state === 'dispatched'))
          unrecorded.push(arrival);
      }
      if (fixture.action === 'cancel-on-arrival') await box.engine?.cancel(runId);
    },
  });
  const engine = createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: PROFILE_CAPABILITIES[profile],
    adapters: { http, files },
    clock,
    ids: seededIds(),
  });
  box.engine = engine;
  const preexisting = new Set(files.files.keys());
  const request = {
    workflow: fixture.workflow,
    submissionId: `sub_${profile}`,
    ...(fixture.input === undefined ? {} : { input: fixture.input as JsonValue }),
  };
  const first = await engine.submit(request);
  runId = first.runId;
  let duplicate = false;
  if (fixture.action === 'submit-twice') {
    const second = await engine.submit(request);
    duplicate = second.duplicate && second.runId === first.runId;
  }
  if (fixture.action === 'cancel-before-start') await engine.cancel(runId);
  else await engine.execute(runId);
  const view = await engine.load(runId);
  const events = await store.read(runId);
  const saved = [...files.files.keys()].filter((k) => !preexisting.has(k));
  const observed = observe(view, events, http.world, clock.slept, saved, duplicate);
  const failures = [
    ...compare(expectationFor(fixture, profile), observed),
    ...checkInvariants(events, unrecorded),
  ];
  const expected = expectationFor(fixture, profile);
  const outputs = expected.outputs ?? {};
  for (const [id, value] of Object.entries(outputs)) {
    if (!matches(value, view.nodes[id]?.output))
      failures.push(
        `output ${id}: expected ${JSON.stringify(value)}, got ${JSON.stringify(view.nodes[id]?.output)}`,
      );
  }
  const same = expected.sameOutputs;
  if (same && same.length > 1) {
    const [a, ...rest] = same.map((id) => canonicalize(view.nodes[id]?.output ?? null));
    if (rest.some((r) => r !== a)) failures.push(`outputs of ${same.join(', ')} differ`);
  }
  return { name: fixture.name, profile, pass: failures.length === 0, failures, observed };
}

export async function runConformance(
  runtime: string,
  fixtures: readonly RunFixture[] = FIXTURES,
): Promise<ConformanceSummary> {
  const results: FixtureResult[] = [];
  for (const fixture of fixtures) {
    for (const profile of fixture.profiles ?? (['worker', 'pwa'] as const))
      results.push(await runFixture(fixture, profile));
  }
  const digest = `sha256:${await sha256Hex(canonicalize(results.map((r) => ({ name: r.name, profile: r.profile, observed: r.observed })) as unknown as JsonValue))}`;
  const passed = results.filter((r) => r.pass).length;
  return {
    runtime,
    total: results.length,
    passed,
    failed: results.length - passed,
    digest,
    results,
  };
}
