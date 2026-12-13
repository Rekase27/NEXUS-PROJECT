// Node entry for G1-3, G1-4 and G1-12. Runs the shared runner with an
// in-memory journal and with a SQLite journal plus a real output folder, then
// repeats every crash point with a real SIGKILL of a child process.
//   node run-node.mjs            all checks, writes evidence-node-<platform>.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runAll, driveRecovery, cleanMatrixRun } from './runner.mjs';
import { memoryStore, offeredFiles, httpDouble, seededIds, fakeClock } from './doubles.mjs';
import { createEngine } from './engine.mjs';
import { sqliteStore, folderFiles } from './node-adapters.mjs';
import { MATRIX } from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-g1-engine-'));
// Windows refuses to delete open database files: close every store before removing a folder.
const opened = [];
const openSqlite = (file) => { const s = sqliteStore(file); opened.push(s); return s; };
const removeDir = (dir) => { for (const s of opened.splice(0)) { try { s.close(); } catch {} } try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} };

// ---- child process: run until killed at a fault point, or recover after a kill
const [mode, dir, point, nodeId] = process.argv.slice(2);
if (mode === '--child' || mode === '--recover') {
  const store = sqliteStore(path.join(dir, 'journal.db')); const files = folderFiles(path.join(dir, 'out'));
  const worldFile = path.join(dir, 'world.jsonl');
  const preload = fs.existsSync(worldFile) ? fs.readFileSync(worldFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const http = httpDouble(MATRIX.http, store, { preload, onArrive: (e) => fs.appendFileSync(worldFile, JSON.stringify(e) + '\n') });
  // IDs continue from what is already stored, so a restarted process never reuses one.
  const ids = seededIds(); const base = mode === '--recover' ? 100 : 0; for (let i = 0; i < base; i++) { ids.next('att'); ids.next('op'); }
  const caps = ['network.fetch', files.capability];
  if (mode === '--child') {
    const faults = async (p, ctx) => { if (p === point && (nodeId === '-' || ctx.nodeId === nodeId)) { fs.writeFileSync(path.join(dir, 'killing'), p); process.kill(process.pid, 'SIGKILL'); } };
    const engine = createEngine({ store, http, files, clock: fakeClock(), ids, capabilities: caps, faults });
    const runId = await engine.submit(MATRIX.workflow, null, 'kill'); await engine.execute(runId);
    process.exit(3); // the kill never came
  } else {
    const engine = createEngine({ store, http, files, clock: fakeClock(), ids, capabilities: caps });
    const found = await engine.startup(); const log = [`startup: ${found.map((x) => x.from).join(',') || 'nothing'}`];
    const runId = (await store.listRuns())[0];
    const p = await driveRecovery(engine, runId, http, log);
    const out = { state: p.state, attempts: p.attempts.map((a) => a.attemptId), log, world: http.world, files: await files.list(), outputs: Object.fromEntries(Object.entries(p.nodes).map(([k, n]) => [k, n.output])) };
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out));
    process.exit(0);
  }
}

async function killTests(clean) {
  const cases = [];
  for (const { n, point: pt, nodes } of MATRIX.points) for (const nid of nodes) {
    const dir = tmpRoot(); const label = `P${n} ${pt}${nid ? ` @${nid}` : ''} SIGKILL`;
    const a = spawnSync(process.execPath, ['--no-warnings', path.join(here, 'run-node.mjs'), '--child', dir, pt, nid || '-'], { encoding: 'utf8' });
    const fails = [];
    // Windows reports a killed process as exit code 1 with no signal; the marker shows the kill was at the fault point.
    const killed = a.signal === 'SIGKILL' || (process.platform === 'win32' && fs.existsSync(path.join(dir, 'killing')) && a.status === 1);
    if (!killed) fails.push(`child was not killed (exit ${a.status}, signal ${a.signal}) ${a.stderr.slice(0, 300)}`);
    const b = spawnSync(process.execPath, ['--no-warnings', path.join(here, 'run-node.mjs'), '--recover', dir], { encoding: 'utf8' });
    if (b.status !== 0) { fails.push(`recovery process failed: ${b.stderr.slice(0, 400)}`); cases.push({ label, pass: false, fails }); continue; }
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
    if (r.state !== 'succeeded') fails.push(`final ${r.state}`);
    const posts = r.world.filter((w) => w.key.startsWith('POST')).length; if (posts !== 1) fails.push(`POST arrived ${posts} times`);
    for (const w of r.world) if (w.opId && w.recorded !== true) fails.push('request without durable record');
    if (JSON.stringify(r.files) !== JSON.stringify(clean.files)) fails.push(`files ${JSON.stringify(r.files)}`);
    for (const id of ['notify', 'save']) { const o = r.outputs[id]; const c = clean.nodes[id].output; if (JSON.stringify({ ...o, delivery: 0 }) !== JSON.stringify({ ...c, delivery: 0 })) fails.push(`output ${id} differs`); }
    if (new Set(r.attempts).size !== r.attempts.length) fails.push('attempt id reused');
    cases.push({ label, pass: !fails.length, fails, log: r.log });
    removeDir(dir);
  }
  return cases;
}

const t0 = Date.now();
const mem = await runAll({ name: `node ${process.version}`, storeKind: 'memory', filesKind: 'offered', makeStore: async () => memoryStore(), makeFiles: async () => offeredFiles() });
const root = tmpRoot();
const sqlo = await runAll({ name: `node ${process.version}`, storeKind: 'sqlite', filesKind: 'offered', makeStore: async (k) => openSqlite(path.join(root, `${k}-o.db`)), makeFiles: async () => offeredFiles() });
const sql = await runAll({ name: `node ${process.version}`, storeKind: 'sqlite', filesKind: 'folder', makeStore: async (k) => openSqlite(path.join(root, `${k}.db`)), makeFiles: async (k) => folderFiles(path.join(root, k)) });
const cleanFolder = await cleanMatrixRun({ makeStore: async (k) => openSqlite(path.join(root, `${k}-2.db`)), makeFiles: async (k) => folderFiles(path.join(root, `${k}-2`)) });
const kills = await killTests(cleanFolder);
removeDir(root);

const show = (r) => {
  console.log(`\n== ${r.runtime} / ${r.store} journal / ${r.files} files: digest ${r.digest.slice(0, 16)}, outcome ${r.outcomeDigest.slice(0, 16)}`);
  for (const f of r.fixtures) console.log(`${f.pass ? 'PASS' : 'FAIL'}  ${f.name}${f.fails.length ? '  ' + f.fails.join('; ') : ''}`);
  const m = r.matrix.cases; console.log(`${m.every((c) => c.pass) ? 'PASS' : 'FAIL'}  fault matrix: ${m.filter((c) => c.pass).length}/${m.length} cases`);
  for (const c of m) if (!c.pass) console.log('   FAIL', c.label, c.fails.join('; '));
  console.log(`${r.checks.staleRefused ? 'PASS' : 'FAIL'}  approval bound to the exact plan`);
  console.log(`${r.checks.startingRecovered ? 'PASS' : 'FAIL'}  crash while starting: interrupted, then recovered after approval (D-055)`);
};
show(mem); show(sqlo); show(sql);
console.log(`\n${kills.every((c) => c.pass) ? 'PASS' : 'FAIL'}  real SIGKILL at every crash point: ${kills.filter((c) => c.pass).length}/${kills.length}`);
for (const c of kills) if (!c.pass) console.log('   FAIL', c.label, c.fails.join('; '));
const sameDigest = mem.digest === sqlo.digest && mem.outcomeDigest === sql.outcomeDigest;
console.log(`${mem.digest === sqlo.digest ? 'PASS' : 'FAIL'}  memory and SQLite journals: identical results, recovery path included`);
console.log(`${mem.outcomeDigest === sql.outcomeDigest ? 'PASS' : 'FAIL'}  folder and offered Save File: identical outcomes (recovery path differs where expected; see README)`);

const evidence = {
  proof: 'G1-3, G1-4, G1-12 (proof engine, D-054)', recordedAt: new Date().toISOString(), seconds: (Date.now() - t0) / 1000,
  runtime: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}` },
  digests: { 'memory+offered': [mem.digest, mem.outcomeDigest], 'sqlite+offered': [sqlo.digest, sqlo.outcomeDigest], 'sqlite+folder': [sql.digest, sql.outcomeDigest] }, identical: sameDigest,
  checks: { memory: mem.checks, sqliteOffered: sqlo.checks, sqliteFolder: sql.checks, sigkill: kills.every((c) => c.pass) },
  counts: { fixtures: mem.fixtures.length, matrixCases: mem.matrix.cases.length, sigkillCases: kills.length },
  cleanFiles: cleanFolder.files, starting: mem.starting, stale: mem.stale,
  fixtures: mem.fixtures.map((f) => ({ name: f.name, pass: f.pass, sqlitePass: sql.fixtures.find((x) => x.name === f.name).pass })),
  matrix: mem.matrix.cases.map((c) => ({ label: c.label, pass: c.pass, sqlitePass: sql.matrix.cases.find((x) => x.label === c.label).pass, log: c.log })),
  sigkill: kills.map((c) => ({ label: c.label, pass: c.pass, fails: c.fails, log: c.log })),
};
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
const ok = Object.values(mem.checks).every(Boolean) && Object.values(sqlo.checks).every(Boolean) && Object.values(sql.checks).every(Boolean) && kills.every((c) => c.pass) && sameDigest;
console.log(`\n${ok ? 'ALL PASS' : 'SOME CHECKS FAILED'} (${evidence.seconds}s)`);
process.exit(ok ? 0 : 1);
