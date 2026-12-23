/**
 * Gate 2 Phase 5 on the worker: migrations, redaction, deletion, retention,
 * the audit history, and export and import with review (security spec §15
 * items 1, 8, 9 and 11; database spec §8, §10, §11; G1-11 on product code).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { RunEvent } from '@nexus/engine';
import { canonicalize, definitionHash } from '@nexus/schema';
import { buildPackage, readPackage, StorageError } from '@nexus/storage';
import { openDatabase } from '../../../packages/storage/src/node/driver.js';
import { openSqliteStore, schemaVersion, SCHEMA_VERSION } from '@nexus/storage/node';
import { fakeClock, httpDouble, seededIds, type HttpStep } from '@nexus/testing';
import { main } from '../src/main.js';
import { openRuntime, randomIds, type Runtime } from '../src/runtime.js';

const here = dirname(fileURLToPath(import.meta.url));
const dirs: string[] = [];
const fresh = (prefix = 'nexus-data-') => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};
const open: Runtime[] = [];
afterAll(async () => {
  for (const r of open.splice(0)) await r.close().catch(() => undefined);
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const DAY = 24 * 60 * 60 * 1000;
const API = 'https://api.example.test';

const wf = (id: string, nodes: unknown[], edges: [string, string][], name = id) => ({
  format: 'nexus.workflow',
  schemaVersion: '1.0',
  id,
  version: 1,
  name,
  nodes: [
    {
      id: 'start',
      type: 'core.manual-trigger',
      typeVersion: 1,
      name: 'start',
      config: { sampleInput: { note: 'sample', url: `${API}/b` } },
    },
    ...nodes,
  ],
  edges: edges.map(([from, to], i) => ({
    id: `e${i}`,
    from: { node: from, port: 'main' },
    to: { node: to, port: 'main' },
  })),
});
const node = (id: string, type: string, config: Record<string, unknown>) => ({
  id,
  type,
  typeVersion: 1,
  name: id,
  config,
});

/** Copies its input into its output: what the run saw is in the journal. */
const ECHO = wf(
  'wf_01JZ0000000000000000000961',
  [
    node('echo', 'core.transform-json', {
      operation: 'build',
      template: { note: '{{ nodes.start.output.note }}' },
    }),
  ],
  [['start', 'echo']],
  'echo',
);
const GET_SESSION = wf(
  'wf_01JZ0000000000000000000962',
  [
    node('get', 'core.http-request', {
      method: 'GET',
      url: `${API}/session`,
      responseFormat: 'json',
    }),
  ],
  [['start', 'get']],
);
const POST_ORDER = wf(
  'wf_01JZ0000000000000000000963',
  [
    node('post', 'core.http-request', {
      method: 'POST',
      url: `${API}/orders`,
      body: { type: 'json', value: { n: 1 } },
    }),
  ],
  [['start', 'post']],
);
const TEMPLATED_HOST = wf(
  'wf_01JZ0000000000000000000964',
  [
    node('get', 'core.http-request', { method: 'GET', url: `${API}/a` }),
    node('dyn', 'core.http-request', { method: 'GET', url: '{{ nodes.start.output.url }}' }),
    node('save', 'core.save-file', { filename: 'out.json', content: 'x' }),
  ],
  [
    ['start', 'get'],
    ['get', 'dyn'],
    ['dyn', 'save'],
  ],
  'templated',
);

const ROUTES: Record<string, HttpStep[]> = {
  [`GET ${API}/session`]: [
    {
      status: 200,
      headers: { 'content-type': 'application/json', 'set-cookie': 'sid=COOKIE-zq81' },
      body: { authorization: 'Bearer BODY-zq81', note: 'a REGSECRET-zq81 b', ok: true },
    },
  ],
  [`POST ${API}/orders`]: [{ fail: 'after-send' }],
};

async function runtime(dataDir = fresh(), extra: Partial<Parameters<typeof openRuntime>[0]> = {}) {
  const clock = fakeClock();
  const r = await openRuntime({
    dataDir,
    clock,
    ids: seededIds(),
    adapters: { http: httpDouble(ROUTES) },
    ...extra,
  });
  open.push(r);
  return { r, clock, dataDir };
}
const close = async (r: Runtime) => {
  open.splice(open.indexOf(r), 1);
  await r.close();
};

async function run(r: Runtime, workflow: unknown, input: unknown, submissionId: string) {
  const { runId } = await r.engine.submit({ workflow, input: input as never, submissionId });
  return r.engine.execute(runId);
}

/** Every byte the data folder's database files hold. */
const storeBytes = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.startsWith('nexus.db') && !f.includes('.pre-v'))
    .map((f) => readFileSync(join(dir, f)).toString('latin1'))
    .join('');

// ------------------------------------------------------------ migrations

describe('migrations (database spec §8)', () => {
  it('upgrades an older store: a checked safety copy first, history unchanged', async () => {
    const dir = fresh();
    const old = openSqliteStore<RunEvent>({ dir, owner: 'v1', upTo: 1 });
    await old.createRun('run_a', 'sub_a', [{ type: 'run.created' } as unknown as RunEvent]);
    const before = old.migration;
    await old.close();
    expect(before).toEqual({ from: 0, to: 1 });

    const store = openSqliteStore<RunEvent>({ dir, owner: 'v2' });
    expect(store.migration).toMatchObject({ from: 1, to: SCHEMA_VERSION });
    const copy = store.migration.safetyCopy!;
    expect(existsSync(copy)).toBe(true);
    const c = openDatabase(copy, { readonly: true, fileMustExist: true });
    expect(schemaVersion(c)).toBe(1);
    expect((c.prepare('SELECT COUNT(*) AS n FROM journal').get() as { n: number }).n).toBe(1);
    c.close();
    expect(await store.read('run_a')).toHaveLength(1);
    expect(store.auditLog()).toEqual([]);
    await store.close();
    // Opening again changes nothing and makes no second copy.
    const again = openSqliteStore({ dir, owner: 'v2' });
    expect(again.migration).toEqual({ from: SCHEMA_VERSION, to: SCHEMA_VERSION });
    await again.close();
    expect(readdirSync(dir).filter((f) => f.includes('.pre-v'))).toHaveLength(1);
  });

  it('a migration that fails stays at the old version, with nothing lost', async () => {
    const dir = fresh();
    const old = openSqliteStore<RunEvent>({ dir, owner: 'v1', upTo: 1 });
    await old.createRun('run_a', 'sub_a', [{ type: 'run.created' } as unknown as RunEvent]);
    await old.close();
    expect(() =>
      openSqliteStore({
        dir,
        owner: 'v2',
        migrationHook: (stage) => {
          if (stage === 'applied') throw new Error('disk trouble');
        },
      }),
    ).toThrow(/left as it was: disk trouble/);
    const db = openDatabase(join(dir, 'nexus.db'), { readonly: true, fileMustExist: true });
    expect(schemaVersion(db)).toBe(1);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'audit'").get()).toBeUndefined();
    db.close();
    const store = openSqliteStore<RunEvent>({ dir, owner: 'v2' });
    expect(store.migration.to).toBe(SCHEMA_VERSION);
    expect(await store.read('run_a')).toHaveLength(1);
    await store.close();
  });

  for (const stage of ['copied', 'applied'] as const)
    it(`a worker killed during a migration (${stage}) leaves the old version, and the next start upgrades`, async () => {
      const dir = fresh();
      const old = openSqliteStore<RunEvent>({ dir, owner: 'v1', upTo: 1 });
      await old.createRun('run_a', 'sub_a', [{ type: 'run.created' } as unknown as RunEvent]);
      await old.close();
      const proc = spawn(process.execPath, [join(here, 'children', 'migrate.mjs'), dir, stage], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      await new Promise<void>((resolve, reject) => {
        let out = '';
        proc.stdout.on('data', (b: Buffer) => {
          out += b.toString();
          if (out.includes(`READY ${stage}`)) resolve();
        });
        proc.on('exit', () => reject(new Error(`child exited: ${out}`)));
      });
      proc.kill('SIGKILL');
      await new Promise((r) => proc.on('exit', r));
      const db = openDatabase(join(dir, 'nexus.db'), { readonly: true, fileMustExist: true });
      expect(schemaVersion(db)).toBe(1);
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      db.close();
      const store = openSqliteStore<RunEvent>({ dir, owner: 'after' });
      expect(store.migration).toMatchObject({ from: 1, to: SCHEMA_VERSION });
      expect(await store.read('run_a')).toHaveLength(1);
      await store.close();
    });

  it('refuses a store from a newer NEXUS and leaves it untouched', async () => {
    const dir = fresh();
    const s = openSqliteStore({ dir, owner: 'now' });
    await s.close();
    const db = openDatabase(join(dir, 'nexus.db'));
    db.prepare("UPDATE meta SET value = '99' WHERE key = 'schema'").run();
    db.close();
    const bytes = readFileSync(join(dir, 'nexus.db'));
    expect(() => openSqliteStore({ dir, owner: 'old' })).toThrow(StorageError);
    expect(() => openSqliteStore({ dir, owner: 'old' })).toThrow(/newer NEXUS \(schema 99\)/);
    expect(readFileSync(join(dir, 'nexus.db')).equals(bytes)).toBe(true);
  });
});

// ------------------------------------------------------------ redaction

describe('redaction (security spec §11.3, §15 item 1)', () => {
  it('header values and registered secrets never reach the store', async () => {
    const { r, dataDir } = await runtime();
    r.redactor.register('REGSECRET-zq81');
    const view = await run(r, GET_SESSION, {}, 'sub_redact');
    expect(view.state).toBe('succeeded');
    const out = view.nodes['get']?.output as {
      headers: Record<string, string>;
      body: Record<string, unknown>;
    };
    expect(out.headers['set-cookie']).toBe('[redacted]');
    expect(out.headers['content-type']).toBe('application/json');
    expect(out.body).toEqual({ authorization: '[redacted]', note: 'a [redacted] b', ok: true });
    await close(r);
    const bytes = storeBytes(dataDir);
    for (const secret of ['COOKIE-zq81', 'BODY-zq81', 'REGSECRET-zq81'])
      expect(bytes.includes(secret), secret).toBe(false);
  });

  it('refuses to register a secret too short to redact safely', async () => {
    const { r } = await runtime();
    expect(() => r.redactor.register('abc')).toThrow(/shorter than 4/);
  });
});

// ------------------------------------------------------------ deletion and retention

describe('deletion (database spec §10; G1-11)', () => {
  it('leaves no trace of a deleted run in the store’s files, and says what it can’t reach', async () => {
    const { r, dataDir } = await runtime();
    const view = await run(r, ECHO, { note: 'MARKER-zq81-delete-me' }, 'sub_del');
    expect(view.state).toBe('succeeded');
    await run(r, ECHO, { note: 'keep this one' }, 'sub_keep');
    expect(storeBytes(dataDir).includes('MARKER-zq81-delete-me')).toBe(true);
    const result = await r.data.deleteRun(view.runId);
    expect(result.deleted).toBe(true);
    expect(result.notReached.join(' ')).toMatch(/copies made earlier/);
    expect(result.notReached.join(' ')).toMatch(/output folder/);
    expect(result.notReached.join(' ')).toMatch(/SSD/);
    expect(storeBytes(dataDir).includes('MARKER-zq81-delete-me')).toBe(false);
    expect(await r.store.listRuns()).toHaveLength(1);
    await close(r);
    expect(storeBytes(dataDir).includes('MARKER-zq81-delete-me')).toBe(false);
    expect(storeBytes(dataDir).includes('keep this one')).toBe(true);
  });

  it('refuses to delete a run that isn’t finished', async () => {
    const { r } = await runtime();
    const view = await run(r, POST_ORDER, {}, 'sub_uncertain');
    expect(view.state).toBe('needs_attention');
    const result = await r.data.deleteRun(view.runId);
    expect(result).toMatchObject({ deleted: false });
    expect(result.refused).toMatch(/needs_attention: unfinished runs are always kept/);
    expect(await r.store.listRuns()).toContain(view.runId);
  });
});

describe('retention (D-073: keep everything unless the user chooses)', () => {
  it('keeps everything by default, at startup and when applied', async () => {
    const { r, dataDir } = await runtime();
    await run(r, ECHO, { note: 'old' }, 'sub_old');
    expect(r.data.retention()).toEqual({
      history: 'forever',
      diagnostics: 'forever',
      workflows: 'forever',
      outputs: 'forever',
      'ai-memories': 'forever',
    });
    expect(await r.data.applyRetention(Date.now() + 10_000 * DAY)).toEqual({
      deletedRuns: [],
      keptRuns: [],
      deletedDiagnostics: 0,
    });
    await close(r);
    const { r: again } = await runtime(dataDir);
    expect(await again.store.listRuns()).toHaveLength(1);
  });

  it('asks for a copy before shortening, then deletes only expired, settled runs', async () => {
    const { r, clock } = await runtime();
    const done = await run(r, ECHO, { note: 'old' }, 'sub_old');
    const open = await run(r, POST_ORDER, {}, 'sub_open');
    const closed = await run(r, POST_ORDER, {}, 'sub_closed');
    await r.data.resolve(closed.runId, { decision: 'fail_run' });
    await clock.sleep(40 * DAY);
    const recent = await run(r, ECHO, { note: 'new' }, 'sub_new');

    expect(r.data.setRetention('history', { days: 30 })).toMatchObject({
      ok: false,
      needsCopy: true,
    });
    expect(r.data.retention().history).toBe('forever');
    expect(r.data.setRetention('workflows', { days: 30 }, { copyMade: true })).toMatchObject({
      ok: false,
      needsCopy: false,
    });
    expect(r.data.setRetention('history', { days: 0 }, { copyMade: true }).ok).toBe(false);
    expect(r.data.setRetention('history', { days: 30 }, { copyMade: true })).toEqual({ ok: true });
    // Longer needs no copy.
    expect(r.data.setRetention('history', { days: 60 })).toEqual({ ok: true });
    expect(r.data.setRetention('history', { days: 30 }, { copyMade: true })).toEqual({ ok: true });

    const result = await r.data.applyRetention(clock.now());
    expect(result.deletedRuns).toEqual([done.runId]);
    expect(result.keptRuns.map((k) => k.runId).sort()).toEqual([closed.runId, open.runId].sort());
    expect(result.keptRuns.find((k) => k.runId === open.runId)?.reason).toMatch(/unfinished/);
    expect(result.keptRuns.find((k) => k.runId === closed.runId)?.reason).toMatch(/uncertain/);
    expect((await r.store.listRuns()).sort()).toEqual(
      [closed.runId, open.runId, recent.runId].sort(),
    );
    // The user may still delete the closed run by choice.
    expect((await r.data.deleteRun(closed.runId)).deleted).toBe(true);
    const types = r.data.auditLog().map((e) => e.type);
    expect(types.filter((t) => t === 'retention.changed')).toHaveLength(3);
  });
});

describe('reminding the user to export (Gate 3a plan §4.2)', () => {
  it('after the first workflow, then after 7 days with something new; "not now" waits 7 days', async () => {
    const { r } = await runtime();
    const now = Date.now();
    expect(r.data.exportStatus(now)).toEqual({ unexported: 0, due: false });
    await r.data.saveWorkflow(ECHO);
    expect(r.data.exportStatus(now)).toEqual({ unexported: 1, due: true });
    r.data.remindLater(now);
    expect(r.data.exportStatus(now + 6 * DAY).due).toBe(false);
    expect(r.data.exportStatus(now + 8 * DAY).due).toBe(true);

    await r.data.exportData();
    expect(r.data.exportStatus(now + 90 * DAY)).toMatchObject({ unexported: 0, due: false });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await r.data.saveWorkflow({ ...ECHO, version: 2 });
    const added = Date.now();
    expect(r.data.exportStatus(added + 6 * DAY)).toMatchObject({ unexported: 1, due: false });
    expect(r.data.exportStatus(added + 8 * DAY)).toMatchObject({ unexported: 1, due: true });
  });

  it('what came from a package needs no reminder', async () => {
    const { r } = await runtime();
    await r.data.saveWorkflow(ECHO);
    const { text } = await r.data.exportData();
    const { r: other } = await runtime();
    expect(await other.data.applyImport(text)).toMatchObject({ ok: true, workflowsAdded: 1 });
    expect(other.data.exportStatus(Date.now() + 90 * DAY)).toEqual({ unexported: 0, due: false });
  });
});

describe('imported history', () => {
  it('can be deleted, by the user or by age since the import, and left out of a package', async () => {
    const { r } = await runtime();
    const a = await run(r, ECHO, { note: 'a' }, 'sub_a');
    const b = await run(r, POST_ORDER, {}, 'sub_b'); // Unfinished: only read elsewhere.
    const { text } = await r.data.exportData();
    const { r: other } = await runtime();
    await other.data.applyImport(text);
    expect(other.store.listImportedRuns()).toHaveLength(2);
    expect((await other.data.deleteRun(a.runId)).deleted).toBe(true);
    expect(other.store.listImportedRuns().map((x) => x.runId)).toEqual([b.runId]);

    const imported = Date.parse(other.store.listImportedRuns()[0]?.imported ?? '');
    expect(await other.data.previewRetention(30, imported + 29 * DAY)).toEqual({
      runs: 0,
      kept: 0,
    });
    expect(await other.data.previewRetention(30, imported + 31 * DAY)).toEqual({
      runs: 1,
      kept: 0,
    });
    const without = await readPackage((await other.data.exportData({ runs: false })).text);
    expect(without.ok && without.content.runs).toEqual([]);
    other.data.setRetention('history', { days: 30 }, { copyMade: true });
    expect((await other.data.applyRetention(imported + 31 * DAY)).deletedRuns).toEqual([b.runId]);
    expect(other.store.listImportedRuns()).toEqual([]);
  });
});

// ------------------------------------------------------------ network and settings

describe('network settings and blocked requests (security spec §8.2, §12)', () => {
  it('a blocked request is refused, audited, and the private-network setting is audited', async () => {
    const { r } = await runtime(fresh(), {
      adapters: {},
      network: { resolve: () => Promise.resolve([{ address: '10.1.2.3', family: 4 }]) },
    });
    const view = await run(r, GET_SESSION, {}, 'sub_ssrf');
    expect(view.state).toBe('failed');
    expect(view.nodes['get']?.error).toMatchObject({ code: 'HOST_NOT_ALLOWED', outcome: 'none' });
    expect(r.data.settings.privateNetwork()).toBe(false);
    r.data.settings.setPrivateNetwork(true);
    expect(r.data.settings.privateNetwork()).toBe(true);
    r.data.settings.setDebugLogging(true);
    const log = r.data.auditLog();
    expect(log.find((e) => e.type === 'network.blocked')?.detail).toEqual({
      host: 'api.example.test',
      address: '10.1.2.3',
      addressClass: 'private',
      reason: 'address',
      redirect: 0,
    });
    expect(log.filter((e) => e.type === 'setting.changed').map((e) => e.detail)).toEqual([
      { setting: 'network.privateNetwork', from: false, to: true },
      { setting: 'logging.debug', from: false, to: true },
    ]);
  });
});

// ------------------------------------------------------------ export and import

async function exported() {
  const { r } = await runtime();
  await r.data.saveWorkflow(ECHO);
  await r.data.saveWorkflow(TEMPLATED_HOST);
  await r.data.runWorkflow(ECHO.id, 1, 'sub_e1');
  await run(r, GET_SESSION, {}, 'sub_s1');
  const { text, manifest } = await r.data.exportData({
    packageId: 'pkg_test',
    now: Date.UTC(2026, 11, 18),
  });
  return { r, text, manifest };
}

const tamper = (
  text: string,
  edit: (doc: { manifest: Record<string, unknown>; parts: Record<string, string> }) => void,
) => {
  const doc = JSON.parse(text) as {
    manifest: Record<string, unknown>;
    parts: Record<string, string>;
  };
  edit(doc);
  return JSON.stringify(doc);
};

/** Re-signs a part's checksum after editing it, as an attacker could. */
async function withPart(text: string, name: string, value: unknown) {
  const doc = JSON.parse(text) as {
    manifest: { parts: { name: string; sha256: string; bytes: number }[] };
    parts: Record<string, string>;
  };
  const body = canonicalize(value);
  doc.parts[name] = body;
  const part = doc.manifest.parts.find((p) => p.name === name)!;
  part.bytes = new TextEncoder().encode(body).length;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  part.sha256 = `sha256:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  return JSON.stringify(doc);
}

describe('export (D-073 format; database spec §11.1)', () => {
  it('writes a versioned, checksummed package without secrets', async () => {
    const { r, text, manifest } = await exported();
    expect(manifest).toMatchObject({
      format: 'nexus-export',
      formatVersion: '1.0',
      packageId: 'pkg_test',
      createdAt: '2026-12-18T00:00:00.000Z',
    });
    expect(manifest.parts.map((p) => p.name)).toEqual(['workflows', 'runs']);
    expect(manifest.excludes).toContain('credentials and secrets');
    for (const s of ['COOKIE-zq81', 'BODY-zq81']) expect(text.includes(s)).toBe(false);
    const read = await readPackage(text);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.content.workflows.map((w) => w.id)).toEqual([ECHO.id, TEMPLATED_HOST.id]);
    expect(read.content.runs).toHaveLength(2);
    expect(r.data.auditLog().at(-1)).toMatchObject({
      type: 'data.exported',
      detail: { packageId: 'pkg_test', workflows: 2, runs: 2 },
    });
  });

  it('the same content gives the same package', async () => {
    const content = {
      workflows: [],
      runs: [{ runId: 'run_x', events: [{ type: 'run.created' }] }],
    };
    const meta = { packageId: 'p', createdAt: 'now' };
    expect(await buildPackage(content, meta)).toBe(await buildPackage(content, meta));
    await expect(
      buildPackage({ workflows: [], runs: [{ runId: 'r', events: [{ cookie: 'x=1' }] }] }, meta),
    ).rejects.toThrow(/Refusing to export: a cookie value/);
  });
});

describe('the review before a run (connector spec §11)', () => {
  const calls = (version: number, method: string, url: string) => ({
    ...ECHO,
    id: 'wf_01JEXAMPLE0000000000000REV',
    version,
    nodes: [
      { id: 'start', type: 'core.manual-trigger', typeVersion: 1, name: 'Start', config: {} },
      {
        id: 'call',
        type: 'core.http-request',
        typeVersion: 1,
        name: 'Call',
        config: { method, url },
      },
    ],
    edges: [{ id: 'e', from: { node: 'start', port: 'main' }, to: { node: 'call', port: 'main' } }],
  });

  it('is needed first, and again only for something the user hasn’t agreed to', async () => {
    const { r } = await runtime(fresh(), { ids: randomIds });
    const versions = [
      calls(1, 'GET', 'https://a.example.test/x'),
      calls(2, 'GET', 'https://a.example.test/other'),
      calls(3, 'POST', 'https://a.example.test/x'),
      calls(4, 'GET', 'https://b.example.test/x'),
      calls(5, 'GET', '{{ nodes.start.output.url }}'),
    ];
    for (const wf of versions) await r.data.saveWorkflow(wf);
    const seen = [];
    for (const { id, version } of versions) {
      const { first, needed, added } = r.data.reviewRun(id, version);
      seen.push([first, needed, added]);
      r.data.confirmFirstRun(id, version);
      expect(r.data.reviewRun(id, version).needed).toBe(false);
    }
    expect(seen).toEqual([
      [true, true, ['host:a.example.test', 'permission:network.send']],
      [false, false, []],
      [false, true, ['effect:core.http-request:external:a.example.test']],
      [false, true, ['host:b.example.test']],
      [false, true, ['host:*']],
    ]);
  });
});

describe('import with review (security spec §10.3, §15 item 9; G1-11)', () => {
  it('previews hosts, permissions and effects; imports switched off; runs only after confirmation', async () => {
    const { text } = await exported();
    const { r: b } = await runtime(fresh(), { ids: randomIds });
    const preview = await b.data.previewImport(text);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const templated = preview.workflows.find((w) => w.id === TEMPLATED_HOST.id)!;
    expect(templated.status).toBe('new');
    expect(templated.review).toEqual({
      nodes: 4,
      hosts: ['api.example.test'],
      hostsDecidedAtRunTime: ['dyn'],
      permissions: ['files.write', 'network.send'],
      effects: [{ nodeId: 'save', type: 'core.save-file', effect: 'local' }],
      credentials: [],
      unknownNodes: [],
    });
    expect(preview.notes.join(' ')).toMatch(/switched off until you confirm/);
    expect(await b.store.listRuns()).toEqual([]); // preview imports nothing
    expect(b.data.workflows()).toEqual([]);

    const result = await b.data.applyImport(text);
    expect(result).toEqual({
      ok: true,
      workflowsAdded: 2,
      runsAdded: 2,
      skipped: 0,
      conflicts: [],
    });
    expect(b.data.workflows().every((w) => !w.enabled && w.source === 'import:pkg_test')).toBe(
      true,
    );
    // History is for reading only: the engine never sees it.
    expect(await b.store.listRuns()).toEqual([]);
    expect(b.store.listImportedRuns()).toHaveLength(2);
    expect((await b.engine.startup()).length).toBe(0);

    await expect(b.data.runWorkflow(ECHO.id, 1, 'sub_b1')).rejects.toThrow(/hasn’t been confirmed/);
    b.data.confirmFirstRun(ECHO.id, 1);
    expect((await b.data.runWorkflow(ECHO.id, 1, 'sub_b2')).state).toBe('succeeded');

    // Again: everything is already here.
    expect(await b.data.applyImport(text)).toEqual({
      ok: true,
      workflowsAdded: 0,
      runsAdded: 0,
      skipped: 4,
      conflicts: [],
    });
    const types = b.data.auditLog().map((e) => e.type);
    expect(types).toEqual([
      'data.imported',
      'workflow.run-refused',
      'workflow.first-run-confirmed',
      'data.imported',
    ]);
  });

  it('skips the same workflow and reports one that differs under the same ID and version', async () => {
    const { text } = await exported();
    const { r: b } = await runtime(fresh(), { ids: randomIds });
    const changed = { ...ECHO, name: 'echo, changed here', description: 'local edit' };
    await b.data.saveWorkflow(changed);
    const result = await b.data.applyImport(text);
    expect(result).toMatchObject({
      ok: true,
      workflowsAdded: 1,
      conflicts: [`workflow ${ECHO.id} version 1`],
    });
    expect(b.data.workflows().find((w) => w.id === ECHO.id)?.hash).toBe(
      await definitionHash(changed),
    );
  });

  it('refuses damaged, foreign, newer, oversized, secret-bearing and malformed packages, changing nothing', async () => {
    const { text } = await exported();
    const { r: b, dataDir } = await runtime(fresh(), { ids: randomIds });
    const before = storeBytes(dataDir).length;
    const evilWorkflow = { ...ECHO, nodes: [...ECHO.nodes, node('x', 'core.does-not-exist', {})] };
    const cases: [string, string | Promise<string>, string][] = [
      [
        'damaged',
        tamper(text, (d) => (d.parts['runs'] = d.parts['runs']!.replace('run_', 'rux_'))),
        'damaged',
      ],
      ['not JSON', 'hello', 'not-an-export'],
      ['another format', JSON.stringify({ manifest: { format: 'zip' } }), 'not-an-export'],
      ['newer major', tamper(text, (d) => (d.manifest['formatVersion'] = '2.0')), 'newer'],
      ['no version', tamper(text, (d) => (d.manifest['formatVersion'] = 'one')), 'malformed'],
      ['extra part', tamper(text, (d) => (d.parts['extra'] = '[]')), 'malformed'],
      ['missing part', tamper(text, (d) => delete d.parts['runs']), 'malformed'],
      [
        'a cookie, re-checksummed',
        withPart(text, 'runs', [
          { runId: 'run_evil', events: [{ type: 'run.created', headers: { Cookie: 'sid=1' } }] },
        ]),
        'contains-secret',
      ],
      [
        'an unknown node type',
        definitionHash(evilWorkflow).then((hash) =>
          withPart(text, 'workflows', [
            { id: ECHO.id, version: 1, hash, definition: evilWorkflow },
          ]),
        ),
        'malformed',
      ],
      [
        'a hash that doesn’t match',
        withPart(text, 'workflows', [
          { id: ECHO.id, version: 1, hash: 'sha256:00', definition: ECHO },
        ]),
        'malformed',
      ],
      [
        'history that isn’t a run',
        withPart(text, 'runs', [{ runId: 'run_evil', events: [{ type: 'node.started' }] }]),
        'malformed',
      ],
      ['workflows not a list', withPart(text, 'workflows', { a: 1 }), 'malformed'],
    ];
    for (const [name, pkg, reason] of cases) {
      const result = await b.data.applyImport(await pkg);
      expect(result, name).toMatchObject({ ok: false, reason });
    }
    expect(await readPackage(text, { maxBytes: 100 })).toMatchObject({
      ok: false,
      reason: 'too-large',
    });
    expect(b.data.workflows()).toEqual([]);
    expect(b.store.listImportedRuns()).toEqual([]);
    expect(b.data.auditLog().map((e) => e.detail['reason'])).toEqual(cases.map((c) => c[2]));
    expect(storeBytes(dataDir).length).toBeGreaterThanOrEqual(before);
  });

  it('a newer minor version imports, with a warning', async () => {
    const { text } = await exported();
    const { r: b } = await runtime(fresh(), { ids: randomIds });
    const newer = tamper(text, (d) => (d.manifest['formatVersion'] = '1.7'));
    const preview = await b.data.previewImport(newer);
    expect(preview.ok && preview.warnings[0]).toMatch(/1\.7, newer than this NEXUS \(1\.0\)/);
  });
});

// ------------------------------------------------------------ audit

describe('the audit history (security spec §12, §15 item 11)', () => {
  it('records every event the worker has, without secrets', async () => {
    const { r, text } = await exported();
    const dataDir = dirname(r.store.file);
    r.data.settings.setPrivateNetwork(true);
    r.data.settings.setPrivateNetwork(false);
    const uncertain = await run(r, POST_ORDER, {}, 'sub_u');
    const op = Object.values(uncertain.ops)[0]!;
    await r.data.resolve(uncertain.runId, {
      opId: op.opId,
      decision: 'not_applied',
      note: 'Bearer NOTE-zq81',
    });
    await r.data.applyImport(text);
    r.data.setRetention('diagnostics', { days: 7 }, { copyMade: true });
    const del = await r.data.deleteRun((await r.store.listRuns())[0]!);
    expect(del.deleted).toBe(true);
    r.data.deleteWorkflow(ECHO.id, 1);
    await close(r);
    const lines: string[] = [];
    expect(await main(['copy', '--data', dataDir, '--to', fresh()], (l) => lines.push(l))).toBe(0);
    const audit: string[] = [];
    expect(await main(['audit', '--data', dataDir], (l) => audit.push(l))).toBe(0);
    const all = audit.join('\n');
    for (const type of [
      'data.exported',
      'setting.changed',
      'operation.resolved',
      'data.imported',
      'retention.changed',
      'data.deleted',
      'data.copied',
    ])
      expect(all, type).toContain(` ${type} `);
    for (const secret of ['zq81', 'Bearer']) expect(all.includes(secret), secret).toBe(false);
  });
});

describe('the command line (Phase 5 commands)', () => {
  it('exports, previews and imports, shows retention and deletes', async () => {
    const { r } = await exported();
    const dataDir = dirname(r.store.file);
    const runId = (await r.store.listRuns())[0]!;
    await close(r);
    const out: string[] = [];
    const say = (l: string) => out.push(l);
    const file = join(fresh(), 'nexus-export.json');
    expect(await main(['export', '--data', dataDir, '--to', file], say)).toBe(0);
    expect(out.at(-1)).toMatch(/format 1\.0/);
    const other = fresh();
    expect(await main(['import', '--data', other, '--from', file], say)).toBe(0);
    expect(out).toContain('Nothing was imported. Run again with --apply to import.');
    expect(out.join('\n')).toMatch(/hosts: api\.example\.test; decided at run time in dyn/);
    expect(await main(['import', '--data', other, '--from', file, '--apply'], say)).toBe(0);
    expect(out.at(-1)).toMatch(
      /Imported 2 workflows \(switched off until you confirm\) and 2 runs/,
    );
    expect(await main(['retention', '--data', dataDir], say)).toBe(0);
    expect(out).toContain('history: kept until you delete it');
    expect(
      await main(['retention', '--data', dataDir, '--set', 'history', '--days', '5'], say),
    ).toBe(1);
    expect(out.at(-1)).toMatch(/Make a copy first/);
    expect(await main(['delete', '--data', dataDir, '--run', runId], say)).toBe(0);
    expect(out.join('\n')).toMatch(/Not reached by this deletion/);
    expect(await main(['nonsense', '--data', dataDir], say)).toBe(2);
  });
});
