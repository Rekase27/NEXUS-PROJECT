// G1-5 proof: one owner per store, and a stale owner can't change anything.
// Node worker only (EX-07 C). Usage: node run.mjs [rounds]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { acquireLock } from './ownership.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROUNDS = Number(process.argv[2] ?? 20);
const W = path.join(here, 'worker.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-g1-5-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const start = (...args) => spawn(process.execPath, ['--no-warnings', W, ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
const startEnv = (env, ...args) => spawn(process.execPath, ['--no-warnings', W, ...args], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } });
const exited = (p) => new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : p.once('exit', r)));
const readJ = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
async function waitFile(dir, f, ms = 10000) { const t = Date.now(); while (!fs.existsSync(path.join(dir, f))) { if (Date.now() - t > ms) throw new Error(`timeout waiting for ${f}`); await sleep(10); } }
const world = (dir) => { const f = path.join(dir, 'world.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []; };
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${JSON.stringify(detail)}`); };

// 1. Contention: several workers start at the same moment; exactly one gets the store.
for (const n of [2, 4]) {
  const counts = []; let bad = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const dir = tmp(); const at = Date.now() + 300;
    const ps = Array.from({ length: n }, (_, k) => start('contend', dir, String(k), String(at)));
    for (let k = 0; k < n; k++) await waitFile(dir, `contend-${k}.json`);
    fs.writeFileSync(path.join(dir, 'done'), '');
    await Promise.all(ps.map(exited));
    const got = Array.from({ length: n }, (_, k) => readJ(dir, `contend-${k}.json`).got).filter(Boolean).length;
    counts.push(got); if (got !== 1) bad++;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  record(`${n} workers start together x${ROUNDS}: exactly one owns the store`, bad === 0, { ownersPerRound: [...new Set(counts)] });
}

// 1b. Startup retry: the store is busy for longer than the 300 ms window, but
// the holder file names a process that has exited, so nobody is confirmed to
// hold it. A starting worker must keep trying and get the store once it is free,
// instead of giving up (the Windows CI round with no owner).
{
  const dir = tmp();
  const dead = spawnSync(process.execPath, ['-e', '0']).pid;
  const held = acquireLock(dir);
  fs.writeFileSync(path.join(dir, 'store.lock.holder'), String(dead));
  const p = start('contend', dir, '0', String(Date.now()));
  await sleep(1000); held.release();
  await waitFile(dir, 'contend-0.json');
  const got = readJ(dir, 'contend-0.json').got;
  fs.writeFileSync(path.join(dir, 'done'), ''); await exited(p);
  // And with a live holder it still gives up: the paused-owner checks below.
  record('busy store with no live holder: a starting worker keeps trying and gets it', got === true, { got, busyForMs: 1000 });
  fs.rmSync(dir, { recursive: true, force: true });
}

// 2. A paused owner keeps the store: nobody else can take it.
{
  const dir = tmp();
  const A = start('run', dir, 'A', 'node-started', 'notify'); await waitFile(dir, 'paused-A.json');
  const B = start('contend', dir, 'B', String(Date.now())); await exited(B);
  const refused = !readJ(dir, 'contend-B.json').got;
  A.kill('SIGKILL'); await exited(A);
  record('a paused owner keeps the store; a second worker is refused', refused, {});
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. Owner killed: the operating system releases the lock; the next worker takes over with a new generation and recovers.
{
  const fails = [];
  for (const [pt, nid] of [['node-started', 'fetch'], ['before-send', 'notify'], ['op-dispatched', 'notify'], ['before-send', 'save']]) {
    const dir = tmp();
    const A = start('run', dir, 'A', pt, nid); await waitFile(dir, 'paused-A.json');
    A.kill('SIGKILL'); await exited(A);
    const B = start('recover', dir, 'B'); await exited(B);
    const s = readJ(dir, 'status-B.json');
    const posts = world(dir).filter((w) => w.key.startsWith('POST')).length;
    if (s.state !== 'succeeded' || s.generation !== 2 || posts !== 1) fails.push({ pt, nid, state: s.state, gen: s.generation, posts });
    fs.rmSync(dir, { recursive: true, force: true });
  }
  record('owner killed at 4 points: lock released, next worker (generation 2) recovers, POST arrives once', fails.length === 0, { fails });
}

// 4. Stale owner. The lock is lost while the old owner is still alive (here
//    the lock file is deleted, as a user or a sync tool might). A second worker
//    takes the store. The old one then resumes and must not change anything.
const cases = [
  { name: 'paused after starting the GET, before saving its result', pt: 'node-started', nid: 'fetch' },
  { name: 'paused before recording the POST intent', pt: 'node-started', nid: 'notify' },
  { name: 'paused after recording "dispatched", before sending the POST', pt: 'before-send', nid: 'notify' },
  { name: 'paused with the POST in flight (it reached the server)', pt: 'op-dispatched', nid: 'notify' },
  { name: 'paused before writing the file', pt: 'before-send', nid: 'save' },
  { name: 'paused after the file was written, before saving the result', pt: 'op-dispatched', nid: 'save' },
];
const staleCases = [];
for (const c of cases) {
  const dir = tmp(); const fails = [];
  const A = start('run', dir, 'A', c.pt, c.nid); let aErr = ''; A.stderr.on('data', (d) => { aErr += d; });
  await waitFile(dir, 'paused-A.json');
  // Lose the lock: delete the file (POSIX). Windows refuses to delete a held
  // file, so there the new worker reaches the store through a different lock
  // path instead, as a copied folder or a second path to it would.
  let how = 'lock file deleted';
  try { for (const f of ['store.lock', 'store.lock-journal']) fs.rmSync(path.join(dir, f), { force: true }); }
  catch (e) { how = `lock file could not be deleted (${e.code}); second lock path used`; }
  const B = how === 'lock file deleted' ? start('recover', dir, 'B') : startEnv({ G1_LOCK_NAME: 'store-other-path.lock' }, 'recover', dir, 'B'); let bErr = ''; B.stderr.on('data', (d) => { bErr += d; }); await exited(B);
  if (!fs.existsSync(path.join(dir, 'status-B.json'))) { fails.push(`B failed: ${bErr.slice(0, 300)}`); }
  const sB = fs.existsSync(path.join(dir, 'status-B.json')) ? readJ(dir, 'status-B.json') : {};
  const postsBeforeResume = world(dir).filter((w) => w.key.startsWith('POST')).length;
  const filesBefore = fs.existsSync(path.join(dir, 'out')) ? fs.readdirSync(path.join(dir, 'out')).filter((f) => !f.startsWith('.')) : [];
  fs.writeFileSync(path.join(dir, 'resume-A'), '');
  await exited(A);
  const sA = fs.existsSync(path.join(dir, 'status-A.json')) ? readJ(dir, 'status-A.json') : { missing: aErr.slice(0, 300) };
  const w = world(dir); const posts = w.filter((x) => x.key.startsWith('POST'));
  const filesAfter = fs.existsSync(path.join(dir, 'out')) ? fs.readdirSync(path.join(dir, 'out')).filter((f) => !f.startsWith('.')) : [];
  const db = new DatabaseSync(path.join(dir, 'journal.db'), { readOnly: true });
  const rows = db.prepare('SELECT gen, seq FROM journal ORDER BY run, seq').all();
  const firstGen2 = rows.findIndex((r) => r.gen === 2);
  const gen1AfterTakeover = firstGen2 >= 0 ? rows.slice(firstGen2).filter((r) => r.gen === 1).length : -1;
  const rejected = db.prepare('SELECT what FROM rejected').all().map((r) => r.what);
  db.close();
  if (sB.state !== 'succeeded') fails.push(`new owner ended ${sB.state}`);
  if (sB.generation !== 2) fails.push(`new owner generation ${sB.generation}`);
  if (!sA.stale) fails.push(`old owner was not stopped: ${JSON.stringify(sA)}`);
  if (gen1AfterTakeover !== 0) fails.push(`${gen1AfterTakeover} old-generation writes after the takeover`);
  if (posts.length !== 1) fails.push(`POST arrived ${posts.length} times`);
  if (posts.length > postsBeforeResume) fails.push('old owner sent after the takeover');
  if (JSON.stringify(filesAfter) !== JSON.stringify(filesBefore)) fails.push('old owner wrote a file after the takeover');
  if (filesAfter.length !== 1) fails.push(`files: ${filesAfter}`);
  staleCases.push({ case: c.name, lockLost: how, pass: fails.length === 0, fails, newOwner: sB.log, oldOwnerRejectedAt: rejected });
  console.log(`${fails.length ? 'FAIL' : 'PASS'}  stale owner ${c.name}  ${fails.join('; ')}${fails.length ? '' : `  [rejected: ${rejected.join(' | ')}]`}`);
  fs.rmSync(dir, { recursive: true, force: true });
}
record('stale owner: every write and every dispatch after the takeover rejected (6 cases)', staleCases.every((c) => c.pass), { passed: `${staleCases.filter((c) => c.pass).length}/${staleCases.length}` });

const evidence = { proof: 'G1-5 (Node worker: process lock plus fencing, EX-07 C)', recordedAt: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}` }, rounds: ROUNDS, results, staleCases };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
const ok = results.every((r) => r.pass);
console.log(ok ? '\nALL PASS' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
