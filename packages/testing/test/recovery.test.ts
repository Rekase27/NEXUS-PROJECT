import { describe, expect, it } from 'vitest';
import {
  createEngine,
  createMemoryStore,
  RuntimeStop,
  StorageLowError,
  type FaultPoint,
  type RunStore,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import {
  fakeClock,
  folderFiles,
  httpDouble,
  MATRIX_WORKFLOW,
  matrixCases,
  PROFILE_CAPABILITIES,
  runFaultMatrix,
  runStorageConformance,
  seededIds,
} from '../src/index.js';

describe('the memory store', () => {
  it('passes the storage conformance suite', async () => {
    const checks = await runStorageConformance({
      name: 'memory',
      open: async () => createMemoryStore(),
    });
    expect(checks.filter((c) => !c.pass)).toEqual([]);
    expect(checks.length).toBeGreaterThanOrEqual(8);
  });
});

describe('the interruption matrix, on the memory store', () => {
  it('recovers from a crash and from a failed write at every fault point', async () => {
    const results = await runFaultMatrix({
      name: 'memory',
      open: async () => createMemoryStore(),
      restart: async (store) => store,
    });
    expect(results).toHaveLength(matrixCases().length);
    expect(
      results.filter((r) => !r.pass).map((r) => `${r.name}: ${r.failures.join('; ')}`),
    ).toEqual([]);
  });
});

const API = 'https://api.example.test';
const routes = {
  [`GET ${API}/price`]: [{ status: 200, body: { price: 42 } }],
  [`POST ${API}/orders`]: [{ status: 201, body: { id: 'ord_1' } }],
};

function setup(store: RunStore, crashAt?: { point: FaultPoint; nodeId?: string }[], prefix = 'a') {
  const clock = fakeClock();
  const http = httpDouble(routes, { clock });
  const files = folderFiles();
  const left = [...(crashAt ?? [])];
  const inner = seededIds();
  const engine = createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: PROFILE_CAPABILITIES.worker,
    adapters: { http, files },
    clock,
    ids: { next: (k) => inner.next(k).replace('_', `_${prefix}_`) },
    faultHook: (point, at) => {
      const i = left.findIndex((c) => c.point === point && (!c.nodeId || c.nodeId === at.nodeId));
      if (i >= 0) {
        left.splice(i, 1);
        throw new RuntimeStop(point);
      }
    },
  });
  return { engine, http, files };
}

describe('recovery (OQ-7, D-078)', () => {
  it('refuses a stale plan: approval binds to the exact plan (T5)', async () => {
    const store = createMemoryStore();
    const a = setup(store, [{ point: 'node-started', nodeId: 'get' }]);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    await expect(a.engine.execute(runId)).rejects.toBeInstanceOf(RuntimeStop);
    // Restart 1: a plan, approved, and the recovery is interrupted too.
    const b = setup(store, [{ point: 'node-started', nodeId: 'post' }], 'b');
    expect(await b.engine.startup()).toEqual([{ runId, from: 'running' }]);
    const first = await b.engine.inspect(runId);
    if (first.state !== 'awaiting_approval') throw new Error(first.state);
    expect(first.plan.rerun).toEqual(['get']);
    await expect(b.engine.approve(runId, first.planId)).rejects.toBeInstanceOf(RuntimeStop);
    // Restart 2: a new plan. The old one changes nothing.
    const c = setup(store, [], 'c');
    await c.engine.startup();
    const second = await c.engine.inspect(runId);
    if (second.state !== 'awaiting_approval') throw new Error(second.state);
    expect(second.planId).not.toBe(first.planId);
    const before = (await store.read(runId)).length;
    const refused = await c.engine.approve(runId, first.planId);
    expect(refused.state).toBe('on_hold');
    const after = await store.read(runId);
    expect(after.slice(before).map((e) => e.type)).toEqual(['run.state']);
    // Inspected again, the current plan goes through.
    const third = await c.engine.inspect(runId);
    if (third.state !== 'awaiting_approval') throw new Error(third.state);
    const done = await c.engine.approve(runId, third.planId);
    expect(done.state).toBe('succeeded');
    expect(done.attempts).toHaveLength(3);
    expect(new Set(done.attempts.map((x) => x.attemptId)).size).toBe(3);
  });

  it('a crash during a recovery leaves the run on hold, never rerunning on its own', async () => {
    const store = createMemoryStore();
    const a = setup(store, [{ point: 'node-started', nodeId: 'get' }]);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    await expect(a.engine.execute(runId)).rejects.toBeInstanceOf(RuntimeStop);
    const b = setup(store, [], 'b');
    await b.engine.startup();
    const plan = await b.engine.inspect(runId);
    if (plan.state !== 'awaiting_approval') throw new Error(plan.state);
    // Simulate a stop right after `recovering` was recorded.
    await store.append(runId, [
      { type: 'recovery.decision', decision: 'approve', planId: plan.planId, by: 'user', at: 1 },
    ]);
    await store.append(runId, [
      { type: 'run.state', from: 'awaiting_approval', to: 'recovering', at: 2 },
    ]);
    const c = setup(store, [], 'c');
    expect(await c.engine.startup()).toEqual([{ runId, from: 'recovering' }]);
    expect((await c.engine.load(runId)).state).toBe('on_hold');
  });

  it('a run stopped while starting is interrupted and recovers (D-055)', async () => {
    const store = createMemoryStore();
    const a = setup(store);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    await store.append(runId, [
      { type: 'run.state', from: 'queued', to: 'starting', at: 1 },
      { type: 'attempt.started', attemptId: 'attempt_lost', at: 1 },
    ]);
    const b = setup(store, [], 'b');
    expect(await b.engine.startup()).toEqual([{ runId, from: 'starting' }]);
    const plan = await b.engine.inspect(runId);
    if (plan.state !== 'awaiting_approval') throw new Error(plan.state);
    expect(plan.plan.completed).toEqual([]);
    const done = await b.engine.approve(runId, plan.planId);
    expect(done.state).toBe('succeeded');
    expect(done.attempts).toHaveLength(2);
  });

  it('the user can close an uncertain run as failed', async () => {
    const store = createMemoryStore();
    const a = setup(store, [{ point: 'node-result', nodeId: 'post' }]);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    await expect(a.engine.execute(runId)).rejects.toBeInstanceOf(RuntimeStop);
    const b = setup(store, [], 'b');
    await b.engine.startup();
    const result = await b.engine.inspect(runId);
    expect(result.state).toBe('needs_attention');
    if (result.state === 'awaiting_approval') throw new Error('unexpected');
    expect(result.uncertain).toHaveLength(1);
    await expect(b.engine.approve(runId, 'anything')).rejects.toThrow(/awaiting approval/);
    const closed = await b.engine.resolve(runId, {
      decision: 'fail_run',
      note: 'I’ll check by hand',
    });
    expect(closed.state).toBe('failed');
    expect(closed.decisions.map((d) => d.decision)).toEqual(['fail_run']);
  });

  it('refuses a result that doesn’t fit the step', async () => {
    const store = createMemoryStore();
    const a = setup(store, [{ point: 'node-result', nodeId: 'post' }]);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    await expect(a.engine.execute(runId)).rejects.toBeInstanceOf(RuntimeStop);
    const b = setup(store, [], 'b');
    await b.engine.startup();
    const r = await b.engine.inspect(runId);
    if (r.state === 'awaiting_approval') throw new Error('unexpected');
    await expect(
      b.engine.resolve(runId, {
        opId: r.uncertain[0]!,
        decision: 'applied',
        output: 'not an object',
      }),
    ).rejects.toThrow(/doesn’t fit/);
    expect((await b.engine.load(runId)).state).toBe('needs_attention');
  });
});

describe('storage low (OQ-10, D-073)', () => {
  it('starts nothing while storage is low, and writes nothing', async () => {
    let free = 10 * 1024 * 1024;
    const store = createMemoryStore({ freeBytes: () => free });
    const a = setup(store);
    const { runId } = await a.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    const before = await store.read(runId);
    await expect(a.engine.execute(runId)).rejects.toBeInstanceOf(StorageLowError);
    expect(await store.read(runId)).toEqual(before);
    expect((await a.engine.load(runId)).state).toBe('queued');
    free = 1024 * 1024 * 1024;
    expect((await a.engine.execute(runId)).state).toBe('succeeded');
  });

  it('pauses before the next node when storage gets low, and continues once there is room', async () => {
    let free = 1024 * 1024 * 1024;
    const store = createMemoryStore({ freeBytes: () => free });
    const clock = fakeClock();
    const http = httpDouble(routes, {
      clock,
      onArrive: (arrival) => {
        if (arrival.key.startsWith('GET')) free = 100 * 1024 * 1024;
      },
    });
    const files = folderFiles();
    const engine = createEngine({
      store,
      registry: defaultRegistry(),
      implementations: coreNodes,
      capabilities: PROFILE_CAPABILITIES.worker,
      adapters: { http, files },
      clock,
      ids: seededIds(),
    });
    const { runId } = await engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
    const paused = await engine.execute(runId);
    expect(paused.state).toBe('on_hold');
    expect(paused.nodes['get']?.state).toBe('succeeded');
    expect(paused.nodes['post']).toBeUndefined();
    expect(http.world).toHaveLength(1);
    expect((await store.read(runId)).some((e) => e.type === 'storage.low')).toBe(true);
    // Still low: the plan can be approved, but nothing starts.
    const plan = await engine.inspect(runId);
    if (plan.state !== 'awaiting_approval') throw new Error(plan.state);
    expect((await engine.approve(runId, plan.planId)).state).toBe('on_hold');
    free = 1024 * 1024 * 1024;
    const again = await engine.inspect(runId);
    if (again.state !== 'awaiting_approval') throw new Error(again.state);
    const done = await engine.approve(runId, again.planId);
    expect(done.state).toBe('succeeded');
    expect(http.world.filter((a) => a.key.startsWith('POST'))).toHaveLength(1);
    expect([...files.files.keys()]).toEqual(['receipt-2026-12-08.json']);
  });
});
