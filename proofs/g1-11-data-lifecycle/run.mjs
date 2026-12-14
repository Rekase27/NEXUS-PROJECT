// G1-11 proof checks (Node worker): export and import, retention, deletion,
// backup and restore preview. Synthetic data and fake credentials only.
// Usage: node run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openStore, residue, checkSnapshot } from './lifecycle.mjs';
import * as P from './pack.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = []; const observations = {};
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-11-'));
let n = 0; const fresh = (opts) => openStore(path.join(root, `s${++n}`), opts);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = path.join(here, 'writer.mjs');
const NOW = Date.UTC(2026, 11, 14, 12); const DAY = 86400000;
const SECRET = 'sk-or-v1-FAKE-g1-11-' + 'q'.repeat(40);
const MARKER = 'MARKER-g1-11-delete-me-7f3a9c';
const snapshotRows = (s) => ({ wf: s.db.prepare('SELECT id, version, hash, enabled, grants, credential_ref, origin FROM workflows ORDER BY id').all(), runs: s.db.prepare('SELECT id, status FROM runs ORDER BY id').all() });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const refusedWith = async (fn) => { try { await fn(); return null; } catch (e) { return e.code ?? e.message; } };

async function seed(s) {
  await s.saveWorkflow({ id: 'wf-digest', name: 'Daily digest', definition: { nodes: [{ type: 'http', url: 'https://api.example.test/items', auth: { credentialRef: 'cred:example' } }, { type: 'ai', prompt: 'Summarize' }] }, grants: { hosts: ['api.example.test'] }, credentialRef: 'cred:ai' });
  await s.saveWorkflow({ id: 'wf-files', version: 3, name: 'File tidy', definition: { nodes: [{ type: 'file', folder: '~/Reports', mode: 'write' }] }, grants: { folders: ['~/Reports'] } });
  s.addRun({ id: 'run-1', workflow: 'wf-digest', status: 'done', started: NOW - 40 * DAY, finished: NOW - 40 * DAY + 5000, summary: { items: 3, note: `request used header Bearer ${SECRET}` }, ops: ['ok'] });
  s.addRun({ id: 'run-2', workflow: 'wf-digest', status: 'failed', started: NOW - 2 * DAY, finished: NOW - 2 * DAY + 5000, ops: ['failed'] });
  s.addRun({ id: 'run-3', workflow: 'wf-files', status: 'running', started: NOW - 1000, ops: [null] });
}

// ---------- Export and import ----------
{
  const a = fresh(); await seed(a);
  const before = snapshotRows(a);
  const { text, removed } = await a.exportPackage({ createdAt: '2026-12-14T12:00:00Z' });
  fs.writeFileSync(path.join(root, 'export.json'), text);
  record('export leaves out credentials, credential references and device permissions', !text.includes(SECRET) && !text.includes('cred:') && !text.includes('api.example.test"]') && !/grants|credentialRef/.test(text), { removed });
  record('export changes nothing in the source store', same(before, snapshotRows(a)));
  const pkg = JSON.parse(text);
  record('an unfinished run is exported as history only', pkg.body.history.find((r) => r.id === 'run-3').status === 'not finished when exported');

  const b = fresh();
  const { preview } = await b.previewImport(text);
  record('import shows a preview first, listing what is not included', preview.add.length === 2 && preview.history.add === 3 && preview.history.unfinished === 1 && preview.notIncluded.includes('credentials') && snapshotRows(b).wf.length === 0, { add: preview.add.map((x) => x.id), history: preview.history });
  await b.importPackage(text);
  const got = snapshotRows(b);
  const srcHash = Object.fromEntries(before.wf.map((w) => [w.id, w.hash]));
  record('import into an empty store: the same workflows (same checksums)', got.wf.length === 2 && got.wf.every((w) => w.hash === srcHash[w.id]));
  record('imported workflows arrive switched off, with no credentials and no permissions', got.wf.every((w) => w.enabled === 0 && w.grants === null && w.credential_ref === null && w.origin === 'imported'));
  record('imported history is not runnable work', got.runs.find((r) => r.id === 'run-3').status === 'imported_history');

  const again = await b.importPackage(text); const after = snapshotRows(b);
  record('importing the same package again changes nothing', again.add.length === 0 && again.skip.length === 2 && same(got, after));

  const c = fresh();
  await c.saveWorkflow({ id: 'wf-digest', version: 2, name: 'Daily digest (mine)', definition: { nodes: [] } });
  await c.saveWorkflow({ id: 'wf-files', version: 3, name: 'File tidy', definition: { nodes: [{ type: 'file', folder: '~/Other' }] } });
  const cBefore = snapshotRows(c);
  const cp = await c.importPackage(text);
  record('same ID with another version or other content is a conflict, reported and never overwritten', cp.conflicts.length === 2 && cp.conflicts.find((x) => x.id === 'wf-files').sameVersionDifferentContent && same(cBefore.wf, snapshotRows(c).wf), cp.conflicts);

  // Damaged, foreign, newer, malformed and secret-carrying packages.
  const rehash = async (obj) => { const { integrity, ...rest } = obj; return JSON.stringify({ ...rest, integrity: { alg: 'SHA-256', digest: await P.hashOf(rest) } }); };
  const clone = () => JSON.parse(text);
  const flip = text.replace('Daily digest', 'Daily digesT');
  const newer = clone(); newer.version = 2;
  const missing = clone(); delete missing.body.workflows[0].name;
  const dupe = clone(); dupe.body.workflows.push(dupe.body.workflows[0]);
  const sneak = clone(); sneak.body.workflows[0].definition.nodes[0].headers = { Authorization: `Bearer ${SECRET}` };
  const sneakRef = clone(); sneakRef.body.workflows[0].definition.nodes[0].credentialRef = 'cred:example';
  const jwk = clone(); jwk.body.history[0].summary = { key: { kty: 'EC', crv: 'P-256', x: 'aa', y: 'bb', d: 'cc' } };
  const cases = {
    'a changed byte': [flip, 'damaged'], 'a cut-off file': [text.slice(0, text.length / 2), 'damaged'], 'not a NEXUS export': ['{"hello":1}', 'not-nexus'],
    'a newer format': [await rehash(newer), 'newer-version'], 'a missing field': [await rehash(missing), 'malformed'], 'a duplicated workflow': [await rehash(dupe), 'malformed'],
    'a credential added by hand': [await rehash(sneak), 'contains-secret'], 'a credential reference added by hand': [await rehash(sneakRef), 'contains-secret'], 'a private key added by hand': [await rehash(jwk), 'contains-secret'],
    'too large': ['x'.repeat(P.MAX_BYTES + 1), 'too-large'],
  };
  const d = fresh(); await d.saveWorkflow({ id: 'keep', name: 'Mine', definition: {} }); const dBefore = snapshotRows(d);
  const out = {};
  for (const [k, [t, code]] of Object.entries(cases)) out[k] = (await refusedWith(() => d.importPackage(t))) === code ? 'refused' : 'NOT REFUSED AS ' + code;
  record('bad packages are refused before anything is written (10 kinds)', Object.values(out).every((v) => v === 'refused') && same(dBefore, snapshotRows(d)), out);

  // Interrupted import: the process ends abruptly part-way through.
  const eDir = path.join(root, 'interrupted'); const e0 = openStore(eDir); await e0.saveWorkflow({ id: 'keep', name: 'Mine', definition: {} }); const eBefore = snapshotRows(e0); e0.close();
  const r = spawnSync(process.execPath, ['--no-warnings', W, 'import', eDir, path.join(root, 'export.json'), '3']);
  const e1 = openStore(eDir); const eAfter = snapshotRows(e1);
  const integ = e1.db.prepare('PRAGMA integrity_check').get().integrity_check;
  record('an import cut off part-way leaves the store exactly as it was', r.status !== 0 && same(eBefore, eAfter) && integ === 'ok', { exit: r.status, integrity: integ });
  await e1.importPackage(text);
  record('the same import then succeeds', snapshotRows(e1).wf.length === 3);
  e1.close();
  [a, b, c, d].forEach((s) => s.close());
}

// ---------- Retention ----------
{
  const s = fresh();
  await s.saveWorkflow({ id: 'wf', name: 'W', definition: {} });
  s.addRun({ id: 'old-done', workflow: 'wf', status: 'done', started: NOW - 60 * DAY, finished: NOW - 60 * DAY, ops: ['ok'] });
  s.addRun({ id: 'old-failed', workflow: 'wf', status: 'failed', started: NOW - 45 * DAY, finished: NOW - 45 * DAY, ops: ['failed'] });
  s.addRun({ id: 'old-running', workflow: 'wf', status: 'awaiting_approval', started: NOW - 50 * DAY, ops: [null] });
  s.addRun({ id: 'old-uncertain', workflow: 'wf', status: 'failed', started: NOW - 50 * DAY, finished: NOW - 50 * DAY, ops: ['ok', 'uncertain'] });
  s.addRun({ id: 'old-no-outcome', workflow: 'wf', status: 'done', started: NOW - 50 * DAY, finished: NOW - 50 * DAY, ops: [null] });
  s.addRun({ id: 'new-done', workflow: 'wf', status: 'done', started: NOW - DAY, finished: NOW - DAY, ops: ['ok'] });
  s.addDiagnostic(NOW - 10 * DAY, 'old diagnostic'); s.addDiagnostic(NOW - DAY, 'new diagnostic');
  s.addMemory(NOW - 400 * DAY, 'old memory');
  const runs = () => s.db.prepare('SELECT id FROM runs ORDER BY id').all().map((r) => r.id);

  const r0 = s.cleanup(NOW);
  record('with no retention set, nothing is deleted (keep forever)', runs().length === 6 && Object.keys(r0.deleted).length === 0);
  s.setRetention('history', 30);
  const r1 = s.cleanup(NOW);
  const left = runs();
  record('history older than its period is deleted, with its operation records', !left.includes('old-done') && !left.includes('old-failed') && left.includes('new-done') && s.db.prepare("SELECT COUNT(*) c FROM operations WHERE run IN ('old-done','old-failed')").get().c === 0, r1.deleted);
  record('an unfinished run, or one with an uncertain or unknown side effect, is kept, and the user is told why', ['old-running', 'old-uncertain', 'old-no-outcome'].every((id) => left.includes(id) && r1.kept.some((k) => k.run === id && k.why)), r1.kept);
  s.setRetention('diagnostics', 7);
  const r2 = s.cleanup(NOW);
  record('each category has its own setting: diagnostics went, AI memories stayed', r2.deleted.diagnostics === 1 && s.db.prepare('SELECT COUNT(*) c FROM memories').get().c === 1 && s.db.prepare('SELECT COUNT(*) c FROM diagnostics').get().c === 1);
  s.close();
}

// ---------- Deletion ----------
{
  const s = fresh();
  await s.saveWorkflow({ id: 'wf-del', name: `Private ${MARKER}`, definition: { nodes: [{ type: 'ai', prompt: `about ${MARKER}` }] } });
  s.addRun({ id: 'r-active', workflow: 'wf-del', status: 'running', started: NOW, ops: [null] });
  for (let i = 0; i < 50; i++) await s.saveWorkflow({ id: `filler-${i}`, name: 'filler', definition: { pad: 'p'.repeat(200) } });
  const { text } = await s.exportPackage();
  const refused = s.deleteWorkflow('wf-del');
  record('a workflow with unfinished runs is not deleted, and the user is told why', !refused.deleted && refused.runs.includes('r-active'), refused);
  s.db.prepare("UPDATE runs SET status = 'cancelled', finished = ? WHERE id = 'r-active'").run(NOW); s.db.prepare("UPDATE operations SET outcome = 'not sent' WHERE run = 'r-active'").run();
  const before = residue(s.dir, MARKER);
  const res = s.deleteWorkflow('wf-del');
  const after = residue(s.dir, MARKER);
  record('deleted data is gone from every file of the store (database and write-ahead log)', res.deleted && before.length > 0 && after.length === 0, { before, after });
  record('the deletion says what it did not reach, and an earlier export still has the data', res.notReached.includes('exports you saved') && res.notReached.includes('backups') && text.includes(MARKER));
  s.close();

  // Why rule 2 is needed: the same deletion without secure_delete.
  const u = fresh({ secureDelete: false });
  await u.saveWorkflow({ id: 'wf-del', name: `Private ${MARKER}`, definition: {} });
  for (let i = 0; i < 50; i++) await u.saveWorkflow({ id: `filler-${i}`, name: 'filler', definition: { pad: 'p'.repeat(200) } });
  u.deleteWorkflow('wf-del');
  observations.withoutSecureDelete = residue(u.dir, MARKER);
  record('without secure_delete, the "deleted" text is still in the file (why rule 2 is needed)', observations.withoutSecureDelete.length > 0, observations.withoutSecureDelete);
  u.close();
}

// ---------- Backup and restore ----------
{
  // A snapshot taken while another process keeps writing is consistent.
  const s = fresh(); await seed(s);
  const stop = path.join(root, 'stop-writer');
  const w = spawn(process.execPath, ['--no-warnings', W, 'write', s.file, stop], { stdio: 'ignore' });
  while (!fs.existsSync(stop + '.started')) await sleep(10);
  await sleep(100);
  const snaps = [];
  for (let i = 0; i < 5; i++) {
    const to = path.join(root, `snap-${i}.db`); s.backup(to);
    try {
      const db = new DatabaseSync(to, { readOnly: true });
      try { const ok = db.prepare('PRAGMA integrity_check').get().integrity_check; const c = db.prepare('SELECT COUNT(*) c, MAX(n) m FROM counter').get(); const mx = db.prepare('SELECT n FROM counter_max').get().n; snaps.push({ ok, rows: c.c, max: c.m, recorded: mx }); } finally { db.close(); }
    } catch (e) { snaps.push({ ok: e.message, rows: 0 }); }
    await sleep(50);
  }
  fs.writeFileSync(stop, ''); await new Promise((r) => w.once('exit', r));
  record('5 backups taken while another process writes: each is whole and self-consistent', snaps.every((x) => x.ok === 'ok' && x.rows === x.max && x.max === x.recorded && x.rows > 0) && snaps[4].rows > snaps[0].rows, snaps.map((x) => x.rows));

  // A plain copy of the database file is not a backup in WAL mode.
  const t = path.join(root, 'walcopy'); fs.mkdirSync(t);
  const db = new DatabaseSync(path.join(t, 'nexus.db')); db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE x (n)');
  for (let i = 0; i < 100; i++) db.prepare('INSERT INTO x VALUES (?)').run(i);
  fs.copyFileSync(path.join(t, 'nexus.db'), path.join(t, 'copy.db'));
  let copied; try { const cdb = new DatabaseSync(path.join(t, 'copy.db')); try { copied = cdb.prepare('SELECT COUNT(*) c FROM x').get().c; } catch { copied = 'no table'; } cdb.close(); } catch (e) { copied = e.message; }
  db.close();
  observations.plainFileCopy = { committed: 100, inCopy: copied };
  record('a plain copy of the database file misses committed changes (why backups use VACUUM INTO)', copied !== 100, observations.plainFileCopy);

  // Restore: preview, refusal of a bad backup, review of unfinished runs, safety copy.
  const r = fresh(); await seed(r);
  const bk = r.backup(path.join(root, 'restore-src.db'));
  await r.saveWorkflow({ id: 'wf-new', name: 'Made after the backup', definition: {} });
  r.addRun({ id: 'run-4', workflow: 'wf-new', status: 'done', started: NOW, finished: NOW, ops: ['ok'] });
  r.db.prepare("UPDATE runs SET status = 'done', finished = ? WHERE id = 'run-3'").run(NOW); r.db.prepare("UPDATE operations SET outcome = 'ok' WHERE run = 'run-3'").run();
  const pv = r.previewRestore(bk);
  record('restore preview: what comes back, what is lost, what stops for review, and what is not restored', same(pv.workflows.lost, ['wf-new']) && pv.runsLost === 1 && same(pv.stoppedForReview, ['run-3']) && pv.notRestored.length === 3, pv);

  const bad = path.join(root, 'damaged.db'); const buf = fs.readFileSync(bk); for (let i = 4096 + 100; i < 4096 + 600; i++) buf[i] ^= 0xff; fs.writeFileSync(bad, buf); fs.copyFileSync(bk + '.sha256', bad + '.sha256');
  let sqliteSaid; try { checkSnapshot(bad, { sqliteOnly: true }); sqliteSaid = 'accepted'; } catch (e) { sqliteSaid = e.message; }
  observations.damagedBackupSqliteCheckOnly = sqliteSaid;
  const newerDb = path.join(root, 'newer.db'); fs.copyFileSync(bk, newerDb); { const x = new DatabaseSync(newerDb); x.exec('PRAGMA user_version = 99'); x.close(); } fs.writeFileSync(newerDb + '.sha256', (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(newerDb)).digest('hex'));
  const rBefore = snapshotRows(r);
  const e1 = await refusedWith(() => r.restore(bad)); const e2 = await refusedWith(() => r.restore(newerDb));
  record('a damaged backup, or one from a newer NEXUS, is refused and the store is unchanged', /damaged|not a readable/.test(String(e1)) && /newer/.test(String(e2)) && same(rBefore, snapshotRows(r)), { damaged: e1, newer: e2, sqliteCheckAlone: sqliteSaid });

  const { safetyCopy } = r.restore(bk);
  const st = Object.fromEntries(r.db.prepare('SELECT id, status FROM runs').all().map((x) => [x.id, x.status]));
  record('after a restore, a run that was unfinished in the backup waits for review; nothing reruns by itself', st['run-3'] === 'needs_attention' && st['run-1'] === 'done' && !('run-4' in st), st);
  let sc = null; try { sc = checkSnapshot(safetyCopy, { sqliteOnly: true }); } catch (e) { sc = { error: e.message }; }
  record('the store as it was before the restore is kept as a safety copy', sc.workflows?.some((w) => w.id === 'wf-new') && sc.runs.length === 4, sc.error);
  s.close(); r.close();
}

fs.rmSync(root, { recursive: true, force: true });
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED.` : `All ${results.length} checks passed.`);
const evidence = { proof: 'G1-11 (Node worker: export and import, retention, deletion, backup and restore preview)', recordedAt: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}` }, results, observations };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
process.exit(failed ? 1 : 0);
