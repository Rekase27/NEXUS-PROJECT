/**
 * Gate 2's exit criteria on the real worker (implementation plan §5): a
 * workflow using all five nodes runs end to end on the Node runtime, with
 * SQLite, a real output folder and real HTTP to a local server; it leaves a
 * complete and truthful history; a run that can't continue safely is never
 * resumed silently; an interrupted import leaves nothing behind.
 */
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuntimeStop, type FaultPoint, type RunEvent } from '@nexus/engine';
import { openDatabase } from '../../../packages/storage/src/node/driver.js';
import { checkJournal, MATRIX_NODES, MATRIX_WORKFLOW } from '@nexus/testing';
import { addressAllowed } from '../src/http.js';
import { folderOutput } from '../src/files.js';
import { openRuntime, WORKER_CAPABILITIES, type Runtime } from '../src/runtime.js';

const here = dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), 'nexus-gate2-'));
  dirs.push(d);
  return d;
};
const opened: Runtime[] = [];

let server: Server;
let port = 0;
const received: { method: string; url: string; body: string }[] = [];
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      received.push({ method: req.method ?? '', url: req.url ?? '', body });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && req.url === '/price') res.end('{"price":42}');
      else if (req.method === 'POST' && req.url === '/orders') {
        res.statusCode = 201;
        res.end('{"id":"ord_1","status":"accepted"}');
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  for (const r of opened.splice(0)) await r.close().catch(() => undefined);
  await new Promise<void>((r) => server.close(() => r()));
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** The matrix workflow, pointed at the local server. */
const workflow = () =>
  JSON.parse(
    JSON.stringify(MATRIX_WORKFLOW).replaceAll(
      'https://api.example.test',
      `http://api.example.test:${port}`,
    ),
  ) as Record<string, unknown>;

/**
 * A worker whose only exception to the network protections is the test
 * server: its name resolves to 127.0.0.1, which counts as public here.
 */
async function worker(
  dataDir: string,
  outDir: string,
  extra: {
    capabilities?: readonly string[];
    faultHook?: (p: FaultPoint, at: { nodeId?: string }) => void;
  } = {},
) {
  const r = await openRuntime({
    dataDir,
    adapters: { files: folderOutput(outDir) },
    network: {
      resolve: () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]),
      allow: (a, p) => a === '127.0.0.1' || addressAllowed(a, p),
    },
    ...extra,
  });
  opened.push(r);
  return r;
}
const close = async (r: Runtime) => {
  opened.splice(opened.indexOf(r), 1);
  await r.close();
};

describe('Gate 2: all five nodes, end to end on the worker', () => {
  it('runs, saves the file, sends the POST once, and keeps a complete and truthful history', async () => {
    const base = fresh();
    const dataDir = join(base, 'data');
    const outDir = join(base, 'out');
    mkdirSync(outDir, { recursive: true });
    received.length = 0;
    const r = await worker(dataDir, outDir);
    const { runId } = await r.engine.submit({ workflow: workflow(), submissionId: 'sub_gate2' });
    const view = await r.engine.execute(runId);
    expect(view.state).toBe('succeeded');

    // What happened in the world.
    expect(received.map((x) => `${x.method} ${x.url}`)).toEqual(['GET /price', 'POST /orders']);
    expect(JSON.parse(received[1]!.body)).toEqual({ day: '2026-12-08', total: 42 });
    expect(readdirSync(outDir)).toEqual(['receipt-2026-12-08.json']);
    expect(JSON.parse(readFileSync(join(outDir, 'receipt-2026-12-08.json'), 'utf8'))).toEqual({
      id: 'ord_1',
      status: 'accepted',
    });

    // Every node is accounted for, and the history says what happened.
    const types = Object.fromEntries(
      (MATRIX_WORKFLOW as { nodes: { id: string; type: string }[] }).nodes.map((n) => [
        n.id,
        n.type,
      ]),
    );
    expect(new Set(Object.values(types))).toEqual(
      new Set([
        'core.manual-trigger',
        'core.http-request',
        'core.condition',
        'core.transform-json',
        'core.save-file',
      ]),
    );
    for (const id of MATRIX_NODES) expect(view.nodes[id]?.state, id).toBe('succeeded');
    expect(view.nodes['check']?.port).toBe('true');
    expect(view.nodes['skipped']?.state).toBe('skipped');
    expect(view.nodes['shape']?.output).toEqual({ day: '2026-12-08', total: 42 });
    expect(Object.values(view.ops).map((o) => [o.kind, o.state])).toEqual([
      ['http', 'succeeded'],
      ['file', 'succeeded'],
    ]);
    const events = (await r.store.read(runId)) as RunEvent[];
    const failures: string[] = [];
    checkJournal(events, failures);
    expect(failures).toEqual([]);
    // Each effect was recorded before it happened, and settled after.
    const order = events.map((e) => e.type);
    expect(order.indexOf('op.dispatched')).toBeLessThan(order.indexOf('op.outcome'));
    for (const id of MATRIX_NODES) {
      const started = events.findIndex((e) => e.type === 'node.started' && e.nodeId === id);
      const finished = events.findIndex((e) => e.type === 'node.finished' && e.nodeId === id);
      expect(started, id).toBeGreaterThanOrEqual(0);
      expect(finished, id).toBeGreaterThan(started);
    }
    expect(events.some((e) => e.type === 'node.started' && e.nodeId === 'skipped')).toBe(false);

    // The same history after a restart.
    await close(r);
    const again = await worker(dataDir, outDir);
    expect(again.found).toEqual([]);
    expect(await again.engine.load(runId)).toEqual(view);
  });
});

describe('a run that can’t continue safely is never resumed silently (database spec §12.8; execution spec §16.5)', () => {
  /** Stops the worker right after `get` succeeded, as a crash would. */
  async function crashedAfterGet() {
    const base = fresh();
    const dataDir = join(base, 'data');
    const outDir = join(base, 'out');
    mkdirSync(outDir, { recursive: true });
    const r = await worker(dataDir, outDir, {
      faultHook: (p, at) => {
        if (p === 'next-node' && at.nodeId === 'get') throw new RuntimeStop('crash');
      },
    });
    const { runId } = await r.engine.submit({ workflow: workflow(), submissionId: 'sub_x' });
    await expect(r.engine.execute(runId)).rejects.toThrow();
    await close(r);
    return { dataDir, outDir, runId };
  }

  it('the capability the run needs is gone after the restart: the user decides, nothing is sent', async () => {
    const { dataDir, outDir, runId } = await crashedAfterGet();
    received.length = 0;
    const r = await worker(dataDir, outDir, {
      capabilities: WORKER_CAPABILITIES.filter((c) => c !== 'network.outbound'),
    });
    const result = await r.engine.inspect(runId);
    expect(result).toMatchObject({ state: 'needs_attention' });
    expect('reason' in result && result.reason).toMatch(/no longer passes validation/);
    expect(received).toEqual([]);
    expect(readdirSync(outDir)).toEqual([]);
  });

  it('the stored workflow was changed on disk: it no longer matches its hash, so it doesn’t continue', async () => {
    const { dataDir, outDir, runId } = await crashedAfterGet();
    const db = openDatabase(join(dataDir, 'nexus.db'));
    const row = db.prepare('SELECT event FROM journal WHERE run_id = ? AND seq = 1').get(runId) as {
      event: string;
    };
    db.prepare('UPDATE journal SET event = ? WHERE run_id = ? AND seq = 1').run(
      row.event.replace('"greaterThan"', '"lessThan"'),
      runId,
    );
    db.close();
    received.length = 0;
    const r = await worker(dataDir, outDir);
    const result = await r.engine.inspect(runId);
    expect(result).toMatchObject({ state: 'needs_attention' });
    expect('reason' in result && result.reason).toMatch(/no longer matches its definition hash/);
    expect(received).toEqual([]);
  });

  it('a recovery plan can’t be approved once the runtime has changed under it', async () => {
    const { dataDir, outDir, runId } = await crashedAfterGet();
    const a = await worker(dataDir, outDir);
    const plan = await a.engine.inspect(runId);
    if (plan.state !== 'awaiting_approval') throw new Error(plan.state);
    await close(a);
    received.length = 0;
    const b = await worker(dataDir, outDir, {
      capabilities: WORKER_CAPABILITIES.filter((c) => c !== 'files.write.folder'),
    });
    const view = await b.engine.approve(runId, plan.planId);
    expect(view.state).toBe('on_hold');
    expect(received).toEqual([]);
  });
});

describe('import and export keep data safe (database spec §12.9)', () => {
  it('an import killed mid-way leaves nothing behind, and can be run again', async () => {
    const source = await worker(fresh(), fresh());
    for (const n of [1, 2, 3])
      await source.engine.execute(
        (await source.engine.submit({ workflow: workflow(), submissionId: `sub_${n}` })).runId,
      );
    const before = await Promise.all(
      (await source.store.listRuns()).map((id) => source.store.read(id)),
    );
    const { text } = await source.data.exportData();
    // Export preserves the source: its history is unchanged.
    expect(
      await Promise.all((await source.store.listRuns()).map((id) => source.store.read(id))),
    ).toEqual(before);
    const file = join(fresh(), 'package.json');
    writeFileSync(file, text);

    const dataDir = join(fresh(), 'data');
    mkdirSync(dataDir);
    const proc = spawn(process.execPath, [join(here, 'children', 'import.mjs'), dataDir, file], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise<void>((resolve, reject) => {
      let out = '';
      proc.stdout.on('data', (b: Buffer) => {
        out += b.toString();
        if (out.includes('READY')) resolve();
      });
      proc.on('exit', () => reject(new Error(`child exited: ${out}`)));
    });
    proc.kill('SIGKILL');
    await new Promise((r) => proc.on('exit', r));

    const target = await worker(dataDir, fresh());
    expect(target.store.listImportedRuns()).toEqual([]);
    expect(target.data.workflows()).toEqual([]);
    expect(target.data.auditLog().filter((e) => e.type === 'data.imported')).toEqual([]);
    const result = await target.data.applyImport(text);
    expect(result).toMatchObject({ ok: true, runsAdded: 3 });
  }, 30_000);
});
