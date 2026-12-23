import { describe, expect, it } from 'vitest';
import {
  canTransition,
  checkPolicy,
  createEngine,
  createMemoryStore,
  DEFAULT_RETRY_POLICY,
  EngineConfigError,
  httpStatusOutcome,
  isTransientStatus,
  parseRetryAfter,
  PersistenceError,
  project,
  RUN_STATES,
  TERMINAL_STATES,
  type RunEvent,
  type RunStore,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import { fakeClock, folderFiles, httpDouble, seededIds } from '@nexus/testing';

const workflow = (nodes: unknown[], edges: unknown[] = []) => ({
  format: 'nexus.workflow',
  schemaVersion: '1.0',
  id: 'wf_01JZ0000000000000000000000',
  version: 1,
  name: 'test',
  nodes,
  edges,
});
const start = {
  id: 'start',
  type: 'core.manual-trigger',
  typeVersion: 1,
  name: 'Start',
  config: { sampleInput: { a: 1 } },
};
const build = (template: unknown) => ({
  id: 'build',
  type: 'core.transform-json',
  typeVersion: 1,
  name: 'Build',
  config: { operation: 'build', template },
});
const edge = {
  id: 'e1',
  from: { node: 'start', port: 'main' },
  to: { node: 'build', port: 'main' },
};

function engineWith(
  store: RunStore = createMemoryStore(),
  extra: Partial<Parameters<typeof createEngine>[0]> = {},
) {
  return createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: ['network.outbound', 'files.write.folder'],
    adapters: { http: httpDouble({}), files: folderFiles() },
    clock: fakeClock(),
    ids: seededIds(),
    ...extra,
  });
}

describe('run states (§6.1, §6.3)', () => {
  it('has the eleven states of D-046', () => {
    expect(RUN_STATES).toHaveLength(11);
  });
  it('lets nothing leave a terminal state', () => {
    for (const t of TERMINAL_STATES)
      for (const s of RUN_STATES) expect(canTransition(t, s)).toBe(false);
  });
  it('never goes straight from needs_attention to succeeded', () => {
    expect(canTransition('needs_attention', 'succeeded')).toBe(false);
  });
});

describe('retry policy (D-075, OQ-4)', () => {
  it('is 3 attempts, 1 s then 2 s, within 30 s', () => {
    expect(DEFAULT_RETRY_POLICY).toEqual({
      maxAttempts: 3,
      backoffMs: [1000, 2000],
      maxRetryWindowMs: 30000,
    });
  });
  it('refuses a policy looser than R3', () => {
    expect(() => checkPolicy({ ...DEFAULT_RETRY_POLICY, maxAttempts: 4 })).toThrow(/R3/);
    expect(() => checkPolicy({ ...DEFAULT_RETRY_POLICY, maxAttempts: 0 })).toThrow();
    expect(() => checkPolicy({ ...DEFAULT_RETRY_POLICY, backoffMs: [-1] })).toThrow();
  });
  it('counts 408, 429, 500, 502, 503 and 504 as temporary', () => {
    expect([400, 401, 404, 408, 429, 500, 501, 502, 503, 504].filter(isTransientStatus)).toEqual([
      408, 429, 500, 502, 503, 504,
    ]);
  });
  it('classifies HTTP error statuses (OQ-6)', () => {
    expect(httpStatusOutcome(503, true)).toBe('none');
    expect(httpStatusOutcome(404, false)).toBe('none');
    expect(httpStatusOutcome(503, false)).toBe('uncertain');
    expect(httpStatusOutcome(429, false)).toBe('uncertain');
    expect(httpStatusOutcome(408, false)).toBe('uncertain');
  });
  it('reads Retry-After as seconds or a date', () => {
    const now = Date.UTC(2026, 11, 12, 9, 0, 0);
    expect(parseRetryAfter('3', now)).toBe(3000);
    expect(parseRetryAfter('Sat, 12 Dec 2026 09:00:05 GMT', now)).toBe(5000);
    expect(parseRetryAfter('Sat, 12 Dec 2026 08:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('soon', now)).toBeUndefined();
    expect(parseRetryAfter(undefined, now)).toBeUndefined();
  });
});

describe('registration (connector spec §10)', () => {
  it('refuses two implementations of one type', () => {
    expect(() => engineWith(undefined, { implementations: [...coreNodes, coreNodes[0]!] })).toThrow(
      EngineConfigError,
    );
  });
  it('refuses a registered type with no implementation', () => {
    expect(() => engineWith(undefined, { implementations: coreNodes.slice(1) })).toThrow(
      /no implementation/,
    );
  });
  it('refuses an implementation with no manifest', () => {
    const ghost = {
      type: 'core.ghost',
      typeVersion: 1,
      execute: () => Promise.resolve({ port: 'main', value: null }),
    };
    expect(() => engineWith(undefined, { implementations: [...coreNodes, ghost] })).toThrow(
      /no registered manifest/,
    );
  });
});

describe('the engine', () => {
  it('runs a workflow and keeps the journal append-only', async () => {
    const store = createMemoryStore();
    const engine = engineWith(store);
    const { runId } = await engine.submit({
      workflow: workflow([start, build({ v: '{{ input.a }}' })], [edge]),
      submissionId: 's1',
    });
    const before = await store.read(runId);
    const view = await engine.execute(runId);
    expect(view.state).toBe('succeeded');
    expect(view.nodes['build']?.output).toEqual({ v: 1 });
    const after = await store.read(runId);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(project(after)).toEqual(view);
    expect(view.definitionHash).toMatch(/^sha256:/);
    expect(view.attempts).toHaveLength(1);
  });

  it('dedupes by submission ID (OQ-9)', async () => {
    const engine = engineWith();
    const a = await engine.submit({ workflow: workflow([start]), submissionId: 'same' });
    const b = await engine.submit({ workflow: workflow([start]), submissionId: 'same' });
    expect(b).toEqual({ runId: a.runId, duplicate: true });
    const c = await engine.submit({ workflow: workflow([start]), submissionId: 'other' });
    expect(c.runId).not.toBe(a.runId);
  });

  it('needs a submission ID', async () => {
    await expect(
      engineWith().submit({ workflow: workflow([start]), submissionId: '' }),
    ).rejects.toThrow(/submission ID/);
  });

  it('runs only a queued run, once', async () => {
    const engine = engineWith();
    const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
    await engine.execute(runId);
    await expect(engine.execute(runId)).rejects.toThrow(/queued/);
  });

  it('refuses a workflow the runtime can’t run, before any node (EX-12 point 1)', async () => {
    const engine = engineWith(undefined, { capabilities: [] });
    const http = {
      id: 'build',
      type: 'core.http-request',
      typeVersion: 1,
      name: 'Call',
      config: { url: 'https://api.example.test/' },
    };
    const { runId } = await engine.submit({
      workflow: workflow([start, http], [edge]),
      submissionId: 's',
    });
    const view = await engine.execute(runId);
    expect(view.state).toBe('failed');
    expect(view.problems?.map((p) => p.code)).toContain('CAPABILITY_MISSING');
    expect(Object.keys(view.nodes)).toEqual([]);
  });

  it('refuses a resolved config that no longer fits its schema', async () => {
    const engine = engineWith();
    const http = {
      id: 'build',
      type: 'core.http-request',
      typeVersion: 1,
      name: 'Call',
      config: { method: '{{ input.a }}', url: 'https://api.example.test/' },
    };
    const { runId } = await engine.submit({
      workflow: workflow([start, http], [edge]),
      submissionId: 's',
    });
    const view = await engine.execute(runId);
    // A method can't be a template; validation stops it first.
    expect(view.state).toBe('failed');
  });

  it('stops, without blaming a node, when the store refuses a write', async () => {
    const inner = createMemoryStore();
    let fail = false;
    const store: RunStore = {
      ...inner,
      createRun: (...a) => inner.createRun(...a),
      append: (id, ev: readonly RunEvent[]) =>
        fail && ev.some((e) => e.type === 'node.started')
          ? Promise.reject(new Error('disk full'))
          : inner.append(id, ev),
    };
    const engine = engineWith(store);
    const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
    fail = true;
    await expect(engine.execute(runId)).rejects.toBeInstanceOf(PersistenceError);
    const view = await engine.load(runId);
    expect(view.state).toBe('running');
    expect(Object.values(view.nodes).some((n) => n.state === 'failed')).toBe(false);
  });

  it('redacts secret-looking keys in node logs', async () => {
    const lines: unknown[] = [];
    const logger = {
      type: 'core.manual-trigger',
      typeVersion: 1,
      execute: (ctx: { log: { info: (m: string, d?: Record<string, unknown>) => void } }) => {
        ctx.log.info('hello', { authorization: 'Bearer abc', day: 'mon' });
        return Promise.resolve({ port: 'main', value: {} });
      },
    };
    const engine = engineWith(undefined, {
      implementations: [logger as never, ...coreNodes.slice(1)],
      logSink: (e) => lines.push(e),
    });
    const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
    await engine.execute(runId);
    expect(lines).toEqual([
      {
        level: 'info',
        nodeId: 'start',
        message: 'hello',
        data: { authorization: '[redacted]', day: 'mon' },
      },
    ]);
  });

  it('cancels a queued run without running it', async () => {
    const engine = engineWith();
    const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
    await engine.cancel(runId);
    expect((await engine.load(runId)).state).toBe('cancelled');
    await expect(engine.cancel(runId)).rejects.toThrow(/isn't running/);
  });

  it('cancels a paused run, whether or not a plan is waiting (§6.3)', async () => {
    for (const inspected of [false, true]) {
      let leaving = true;
      const engine = engineWith(undefined, { pauseReason: () => (leaving ? 'away' : undefined) });
      const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
      expect((await engine.execute(runId)).state).toBe('on_hold');
      leaving = false;
      if (inspected) expect((await engine.inspect(runId)).state).toBe('awaiting_approval');
      await engine.cancel(runId);
      const view = await engine.load(runId);
      expect([view.state, view.cancelRequested, view.nodes]).toEqual(['cancelled', true, {}]);
    }
  });

  it('turns a node that answers on a port it lacks into INTERNAL', async () => {
    const bad = {
      type: 'core.manual-trigger',
      typeVersion: 1,
      execute: () => Promise.resolve({ port: 'nope', value: 1 }),
    };
    const engine = engineWith(undefined, { implementations: [bad, ...coreNodes.slice(1)] });
    const { runId } = await engine.submit({ workflow: workflow([start]), submissionId: 's' });
    const view = await engine.execute(runId);
    expect(view.state).toBe('failed');
    expect(view.error?.code).toBe('INTERNAL');
    expect(view.error?.message).toMatch(/error error_0001/);
  });

  it('refuses an output that doesn’t match its schema', async () => {
    const bad = {
      type: 'core.save-file',
      typeVersion: 1,
      execute: () => Promise.resolve({ port: 'main', value: { filename: 1 } }),
    };
    const engine = engineWith(undefined, {
      implementations: [...coreNodes.filter((n) => n.type !== 'core.save-file'), bad],
    });
    const save = {
      id: 'build',
      type: 'core.save-file',
      typeVersion: 1,
      name: 'Save',
      config: { filename: 'a.txt', content: 'x' },
    };
    const { runId } = await engine.submit({
      workflow: workflow([start, save], [edge]),
      submissionId: 's',
    });
    const view = await engine.execute(runId);
    expect(view.error?.code).toBe('INTERNAL');
  });

  describe('guards that no built-in node reaches', () => {
    const call = {
      id: 'build',
      type: 'core.http-request',
      typeVersion: 1,
      name: 'Call',
      config: { method: 'POST', url: 'https://api.example.test/' },
      settings: { retry: { maxAttempts: 3 } },
    };
    const replaceHttp = (impl: (typeof coreNodes)[number]) => [
      ...coreNodes.filter((n) => n.type !== 'core.http-request'),
      impl,
    ];

    it('never retries after an effect was applied, even if the node calls it retryable', async () => {
      let calls = 0;
      const node = {
        type: 'core.http-request',
        typeVersion: 1,
        execute: async (ctx: Parameters<(typeof coreNodes)[number]['execute']>[0]) => {
          calls++;
          const op = await ctx.recordOperation({ kind: 'http', summary: {} });
          await op.dispatching();
          return {
            error: {
              code: 'X',
              message: 'x',
              category: 'network' as const,
              retryable: true,
              outcome: 'applied' as const,
            },
          };
        },
      };
      const engine = engineWith(undefined, { implementations: replaceHttp(node) });
      const { runId } = await engine.submit({
        workflow: workflow([start, call], [edge]),
        submissionId: 's',
      });
      const view = await engine.execute(runId);
      expect(calls).toBe(1);
      expect(view.state).toBe('failed');
      expect(Object.values(view.ops).map((o) => o.state)).toEqual(['succeeded']);
    });

    it('never retries a sent request that isn’t proven unsent (R2)', async () => {
      let calls = 0;
      const node = {
        type: 'core.http-request',
        typeVersion: 1,
        execute: async (ctx: Parameters<(typeof coreNodes)[number]['execute']>[0]) => {
          calls++;
          const op = await ctx.recordOperation({ kind: 'http', summary: {} });
          await op.dispatching();
          return {
            error: {
              code: 'X',
              message: 'x',
              category: 'network' as const,
              retryable: true,
              outcome: 'none' as const,
            },
          };
        },
      };
      const engine = engineWith(undefined, { implementations: replaceHttp(node) });
      const { runId } = await engine.submit({
        workflow: workflow([start, call], [edge]),
        submissionId: 's',
      });
      const view = await engine.execute(runId);
      expect(calls).toBe(1);
      expect(Object.values(view.ops).map((o) => o.state)).toEqual(['failed_known']);
    });

    it('applies a stricter policy than the workflow asks for', async () => {
      let calls = 0;
      const node = {
        type: 'core.http-request',
        typeVersion: 1,
        execute: () => {
          calls++;
          return Promise.resolve({
            error: {
              code: 'X',
              message: 'x',
              category: 'network' as const,
              retryable: true,
              outcome: 'none' as const,
            },
            sent: false,
          });
        },
      };
      const engine = engineWith(undefined, {
        implementations: replaceHttp(node),
        policy: { maxAttempts: 2, backoffMs: [10], maxRetryWindowMs: 1000 },
      });
      // A GET: side-effect-free, so retrying is safe.
      const get = { ...call, config: { url: 'https://api.example.test/' } };
      const { runId } = await engine.submit({
        workflow: workflow([start, get], [edge]),
        submissionId: 's',
      });
      await engine.execute(runId);
      expect(calls).toBe(2);
    });

    it('fires the node’s signal with TIMEOUT at its time limit, not after the grace period', async () => {
      const clock = fakeClock();
      let reason: unknown;
      const http = {
        send: (
          _req: unknown,
          signal: { addEventListener: (t: 'abort', f: () => void) => void; reason: unknown },
        ) =>
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reason = signal.reason;
              reject(new Error('stopped'));
            });
            setTimeout(() => clock.fireNextTimer(), 0);
          }),
      };
      const get = {
        ...call,
        config: { url: 'https://api.example.test/' },
        settings: { timeoutMs: 2000 },
      };
      const engine = engineWith(undefined, {
        clock,
        adapters: { http: http as never, files: folderFiles() },
      });
      const { runId } = await engine.submit({
        workflow: workflow([start, get], [edge]),
        submissionId: 's',
      });
      const view = await engine.execute(runId);
      expect(reason).toEqual({ code: 'TIMEOUT' });
      expect(clock.now() - clock.start).toBe(2000);
      expect(view.state).toBe('failed');
    });
  });
});

describe('a host that may stop at any moment (Gate 3a plan §4.2)', () => {
  it('pauses before the next node, and continues after approval', async () => {
    let away = true;
    const engine = engineWith(createMemoryStore(), {
      pauseReason: () => (away ? 'you left.' : undefined),
    });
    const { runId } = await engine.submit({
      workflow: workflow([start, build({ b: 1 })], [edge]),
      submissionId: 's1',
    });
    const paused = await engine.execute(runId);
    expect(paused).toMatchObject({ state: 'on_hold', reason: 'Paused before "Start": you left.' });
    expect(Object.values(paused.nodes).filter((n) => n.state !== 'pending')).toEqual([]);
    away = false;
    const plan = await engine.inspect(runId);
    if (plan.state !== 'awaiting_approval') throw new Error(plan.state);
    expect((await engine.approve(runId, plan.planId)).state).toBe('succeeded');
  });
});
