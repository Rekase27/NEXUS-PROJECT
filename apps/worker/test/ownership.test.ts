/**
 * G1-5 on product code (Gate 2 plan, Phase 4): one owner per data folder
 * (D-056), checked against the worker with real processes and SQLite.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createMemoryStore,
  PersistenceError,
  type FaultPoint,
  type JsonValue,
} from '@nexus/engine';
import {
  checkJournal,
  cleanRun,
  httpDouble,
  MATRIX_ROUTES,
  MATRIX_NODES,
  MATRIX_WORKFLOW,
  settleRun,
} from '@nexus/testing';
import { folderOutput } from '../src/files.js';
import { openRuntime } from '../src/runtime.js';

const here = dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];
const fresh = (prefix = 'nexus-own-') => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

interface Child {
  readonly lines: string[];
  readonly exit: Promise<number | null>;
  kill(): void;
  waitFor(prefix: string, ms?: number): Promise<string>;
}

function child(script: string, args: string[], nodeArgs: string[] = []): Child {
  const proc = spawn(process.execPath, [...nodeArgs, join(here, 'children', script), ...args], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines: string[] = [];
  const waiters: (() => void)[] = [];
  let buffer = '';
  proc.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    const parts = buffer.split('\n');
    buffer = parts.pop() ?? '';
    lines.push(...parts);
    for (const w of waiters.splice(0)) w();
  });
  const exit = new Promise<number | null>((resolve) => proc.on('exit', (code) => resolve(code)));
  return {
    lines,
    exit,
    kill: () => proc.kill('SIGKILL'),
    async waitFor(prefix, ms = 15_000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const line = lines.find((l) => l.startsWith(prefix));
        if (line) return line;
        if (Date.now() > deadline)
          throw new Error(`no "${prefix}" from ${script}: ${lines.join(' | ')}`);
        await Promise.race([
          new Promise<void>((r) => waiters.push(r)),
          exit,
          new Promise((r) => setTimeout(r, 50)),
        ]);
      }
    },
  };
}

describe('one owner per data folder (G1-5, D-056)', () => {
  for (const n of [2, 4]) {
    it(`${n} workers started at the same moment: exactly one owner, every round`, async () => {
      for (let round = 0; round < 8; round++) {
        const dir = fresh();
        const workers = Array.from({ length: n }, () => child('lock.mjs', [dir, '600']));
        await Promise.all(workers.map((w) => w.exit));
        const owners = workers.filter((w) => w.lines.some((l) => l.startsWith('owner'))).length;
        expect(owners, `round ${round}: ${workers.map((w) => w.lines.join(',')).join(' / ')}`).toBe(
          1,
        );
      }
    }, 60_000);
  }

  it('a paused owner keeps the folder: a second worker is refused', async () => {
    const dir = fresh();
    const a = child('lock.mjs', [dir, '4000']);
    await a.waitFor('owner');
    const b = child('lock.mjs', [dir, '0']);
    expect(await b.exit).toBe(3);
    expect(b.lines[0]).toBe('refused BUSY');
    a.kill();
    await a.exit;
  }, 20_000);

  it('busy past the window with no live holder: the new worker keeps trying, and gets it once free (F1)', async () => {
    const dir = fresh();
    const a = child('lock.mjs', [dir, '1500', 'no-holder']);
    await a.waitFor('owner');
    const b = child('lock.mjs', [dir, '0']);
    const [, aExit] = await Promise.all([b.waitFor('owner'), a.exit]);
    expect(aExit).toBe(0);
    expect(b.lines[0]).toMatch(/^owner/);
  }, 20_000);

  it('a lock whose handle is dropped stays held (F2)', async () => {
    const dir = fresh();
    const a = child('lock.mjs', [dir, '3000', 'drop-handle'], ['--expose-gc']);
    await a.waitFor('owner');
    const b = child('lock.mjs', [dir, '0']);
    expect(await b.exit).toBe(3);
    a.kill();
    await a.exit;
  }, 20_000);

  it('a worker refused at startup leaves the owner’s data alone', async () => {
    const dir = fresh();
    const a = await openRuntime({ dataDir: dir });
    await expect(
      openRuntime({ dataDir: dir, lock: { windowMs: 50, capMs: 200 } }),
    ).rejects.toMatchObject({ code: 'BUSY' });
    expect(a.generation).toBe(1);
    await a.close();
    const b = await openRuntime({ dataDir: dir });
    expect(b.generation).toBe(2);
    await b.close();
  });
});

async function cleanOutputs(): Promise<Record<string, JsonValue>> {
  const { view } = await cleanRun({
    name: 'memory',
    open: async () => createMemoryStore(),
    restart: async (s) => s,
  });
  return Object.fromEntries(
    Object.entries(view.nodes).map(([id, n]) => [id, n.output as JsonValue]),
  );
}

/** Every crash point of the matrix, on all five node types, plus G1-5's four, each with a real SIGKILL. */
const KILL_POINTS = [
  'run-created:',
  'node-started:start',
  'node-started:get',
  'get-in-flight',
  'node-result:get',
  'next-node:get',
  'node-started:check',
  'node-result:check',
  'next-node:check',
  'node-started:shape',
  'node-result:shape',
  'next-node:shape',
  'node-started:post',
  'op-intent:post',
  'before-send:post',
  'post-in-flight',
  'node-result:post',
  'next-node:post',
  'node-started:save',
  'op-intent:save',
  'before-send:save',
  'file-temp',
  'file-renamed',
  'node-result:save',
  'next-node:save',
  'next-node:start',
];

describe('the worker killed mid-run (SIGKILL), at every crash point (G1-4, G1-5)', () => {
  for (const point of KILL_POINTS) {
    it(`killed at ${point}: the next worker takes generation 2, recovers with approval and finishes; the POST arrives once`, async () => {
      const base = fresh('nexus-kill-');
      const dataDir = join(base, 'data');
      const outDir = join(base, 'out');
      const arrivals = join(base, 'arrivals.txt');
      mkdirSync(outDir, { recursive: true });
      const a = child('run.mjs', [dataDir, outDir, arrivals, point]);
      await a.waitFor('READY');
      a.kill();
      await a.exit;

      const before = existsSync(arrivals)
        ? readFileSync(arrivals, 'utf8').split('\n').filter(Boolean)
        : [];
      const http = httpDouble(MATRIX_ROUTES);
      const b = await openRuntime({ dataDir, adapters: { http, files: folderOutput(outDir) } });
      expect(b.generation).toBe(2);
      expect(b.found).toHaveLength(1);
      const [{ runId, from }] = b.found as [{ runId: string; from: string }];
      expect(from).toBe(point === 'run-created:' ? 'queued' : 'running');
      const outputs = await cleanOutputs();
      const posts = () =>
        [...before, ...http.world.map((x) => x.key)].filter((k) => k.startsWith('POST')).length;
      const failures: string[] = [];
      const view = await settleRun(
        b.engine,
        runId,
        { happened: () => posts() > 0, outputFor: (id) => outputs[id]! },
        failures,
      );
      checkJournal(await b.store.read(runId), failures);
      await b.close();
      expect(failures).toEqual([]);
      expect(view.state).toBe('succeeded');
      expect(posts()).toBe(1);
      expect(readdirSync(outDir)).toEqual(['receipt-2026-12-08.json']);
      for (const id of MATRIX_NODES) expect(view.nodes[id]?.output).toEqual(outputs[id]);
      expect(view.nodes['skipped']?.state).toBe('skipped');
      expect(view.attempts).toHaveLength(point === 'run-created:' ? 1 : 2);
    }, 30_000);
  }
});

describe('a stale owner is stopped at its next write or dispatch (G1-5, D-056)', () => {
  const cases: {
    name: string;
    at: FaultPoint | 'get-arrived' | 'post-arrived' | 'file-renamed';
    node?: string;
  }[] = [
    { name: 'paused after starting the GET, before saving its result', at: 'get-arrived' },
    { name: 'paused before recording the POST intent', at: 'node-started', node: 'post' },
    {
      name: 'paused after recording "dispatched", before sending the POST',
      at: 'before-send',
      node: 'post',
    },
    { name: 'paused with the POST in flight (it reached the server)', at: 'post-arrived' },
    { name: 'paused before writing the file', at: 'before-send', node: 'save' },
    { name: 'paused after the file was written, before saving the result', at: 'file-renamed' },
  ];
  for (const c of cases) {
    it(
      c.name,
      async () => {
        const base = fresh('nexus-stale-');
        const dataDir = join(base, 'data');
        const outDir = join(base, 'out');
        mkdirSync(outDir, { recursive: true });
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        let paused = false;
        const pause = () => {
          if (paused) return undefined;
          paused = true;
          return gate;
        };
        const http = httpDouble(MATRIX_ROUTES, {
          onArrive: (a) => {
            if (c.at === 'get-arrived' && a.key.startsWith('GET')) return pause();
            if (c.at === 'post-arrived' && a.key.startsWith('POST')) return pause();
            return undefined;
          },
        });
        const files = folderOutput(outDir, {
          onStage: (stage) =>
            c.at === 'file-renamed' && stage === 'renamed' ? pause() : undefined,
        });
        // Windows refuses to delete a lock file that is held open, so there the
        // old owner runs without the lock: the fence, not the lock, is under test.
        const lockCanBeDeleted = process.platform !== 'win32';
        const old = await openRuntime({
          dataDir,
          adapters: { http, files },
          faultHook: (p, at) => (p === c.at && at.nodeId === c.node ? pause() : undefined),
          withoutLock: !lockCanBeDeleted,
        });
        const { runId } = await old.engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 's' });
        const oldRun = old.engine.execute(runId);
        for (let i = 0; i < 200 && !paused; i++) await new Promise((r) => setTimeout(r, 10));
        expect(paused).toBe(true);

        // The lock is lost while the old owner is paused: a new owner takes over.
        if (lockCanBeDeleted) rmSync(join(dataDir, 'store.lock'), { force: true });
        rmSync(join(dataDir, 'store.lock.holder'), { force: true });
        const now = await openRuntime({ dataDir, adapters: { http, files } });
        expect(now.generation).toBe(2);
        const outputs = await cleanOutputs();
        const posts = () => http.world.filter((a) => a.key.startsWith('POST')).length;
        const failures: string[] = [];
        const done = await settleRun(
          now.engine,
          runId,
          { happened: () => posts() > 0, outputFor: (id) => outputs[id]! },
          failures,
        );
        expect(failures).toEqual([]);
        expect(done.state).toBe('succeeded');
        const settled = await now.store.read(runId);

        // The old owner resumes, and is stopped.
        release();
        await expect(oldRun).rejects.toBeInstanceOf(PersistenceError);
        expect(await now.store.read(runId)).toEqual(settled);
        expect(
          (await now.store.rejectedWrites()).some((r) => r.generation === 1 && r.current === 2),
        ).toBe(true);
        expect(posts()).toBe(1);
        expect(readdirSync(outDir)).toEqual(['receipt-2026-12-08.json']);
        await now.close();
        await old.close();
      },
      20_000,
    );
  }
});
