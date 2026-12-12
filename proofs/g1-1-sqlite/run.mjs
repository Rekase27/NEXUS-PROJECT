// Gate 1 proof G1-1 (database spec DB-P1): SQLite through either candidate
// library (driver.mjs). Proof code only: not shipped, not product code (D-051).
//
// Usage: G1_DRIVER=node-sqlite|better-sqlite3 node proofs/g1-1-sqlite/run.mjs [iterations]
// Writes evidence-<driver>-node<major>-<platform>.json next to this file.

import { open, backup, code, version, libVersion, name as driver } from './driver.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { tmpdir, cpus, platform, release, arch } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ITER = Number(process.argv[2] ?? 40);
const BATCH = 10;
const results = [];
const work = mkdtempSync(join(tmpdir(), 'g1-1-'));

function record(id, name, pass, detail) {
  results.push({ id, name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${name}${detail ? '  ' + JSON.stringify(detail) : ''}`);
}

function freshDb(name, sync = 'FULL') {
  const path = join(work, name);
  const db = open(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=${sync};
    CREATE TABLE rows (id INTEGER PRIMARY KEY, batch INTEGER NOT NULL, seq INTEGER NOT NULL,
      worker TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE (worker, batch, seq));`);
  return { path, db };
}

function check(path, acked) {
  const db = open(path);
  const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
  const batches = db.prepare('SELECT worker, batch, COUNT(*) n FROM rows GROUP BY worker, batch').all();
  db.close();
  const present = new Map(batches.map((b) => [`${b.worker}:${b.batch}`, b.n]));
  const missing = [...acked].filter((k) => present.get(k) !== BATCH);
  const partial = batches.filter((b) => b.n !== BATCH).map((b) => `${b.worker}:${b.batch}=${b.n}`);
  return { integrity, missing, partial, batches: batches.length };
}

function runWriters(path, sync, workers, killAfterMs, pauseMs = 0) {
  // The kill delay starts once every writer has acknowledged one commit, or
  // after 3 s if one never does, so slow process start-up isn't mistaken for
  // a writer being starved.
  return new Promise((resolve) => {
    const acked = new Set();
    const started = new Set();
    let done = 0, armed = false;
    const arm = () => {
      if (armed) return;
      armed = true;
      setTimeout(() => procs.forEach((p) => p.kill('SIGKILL')), killAfterMs);
    };
    const safety = setTimeout(arm, 3000);
    const procs = workers.map((w) => {
      const p = spawn(process.execPath, ['--no-warnings', join(here, 'writer.mjs'), path, sync, String(BATCH), w, String(pauseMs)]);
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const l of lines) if (l) { acked.add(l); started.add(l.split(':')[0]); }
        if (started.size === workers.length) { clearTimeout(safety); arm(); }
      });
      p.on('exit', () => { if (++done === procs.length) resolve(acked); });
      return p;
    });
  });
}

// A. Commit and rollback.
{
  const { db } = freshDb('a.db');
  const ins = db.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (?, ?, 'a', 'p')");
  db.exec('BEGIN'); ins.run(1, 0); ins.run(1, 1); db.exec('ROLLBACK');
  const afterRollback = db.prepare('SELECT COUNT(*) n FROM rows').get().n;
  db.exec('BEGIN'); ins.run(2, 0);
  let threw = false;
  try { ins.run(2, 0); } catch { threw = true; }
  db.exec('ROLLBACK');
  const afterConstraint = db.prepare('SELECT COUNT(*) n FROM rows').get().n;
  db.exec('BEGIN'); ins.run(3, 0); ins.run(3, 1); db.exec('COMMIT');
  const afterCommit = db.prepare('SELECT COUNT(*) n FROM rows').get().n;
  db.close();
  record('A', 'commit and rollback', afterRollback === 0 && threw && afterConstraint === 0 && afterCommit === 2,
    { afterRollback, constraintThrew: threw, afterConstraint, afterCommit });
}

// B. Process kill during a stream of writes: every acknowledged commit survives,
//    no batch is partial, integrity holds. Run for synchronous=FULL and NORMAL.
for (const sync of ['FULL', 'NORMAL']) {
  let failures = [];
  let totalAcked = 0;
  for (let i = 0; i < ITER; i++) {
    const { path, db } = freshDb(`b-${sync}-${i}.db`, sync); db.close();
    const acked = await runWriters(path, sync, ['w'], 30 + Math.floor(Math.random() * 400));
    totalAcked += acked.size;
    const r = check(path, acked);
    if (r.integrity !== 'ok' || r.missing.length || r.partial.length) failures.push({ i, ...r, missing: r.missing.slice(0, 5) });
  }
  record(`B-${sync}`, `kill -9 during writes, synchronous=${sync}, ${ITER} runs`, failures.length === 0,
    { totalAckedBatches: totalAcked, failures: failures.slice(0, 3) });
}

// C. Two writer processes on one database, killed together. Durability and
//    atomicity must hold in every run. C1 uses tight write loops and only
//    measures fairness; C2 pauses 1 ms between commits and also requires
//    both writers to make progress.
for (const [id, pauseMs] of [['C1', 0], ['C2', 1]]) {
  let failures = [];
  let totalAcked = 0, starvedRuns = 0;
  const runs = Math.max(10, ITER / 2);
  for (let i = 0; i < runs; i++) {
    const { path, db } = freshDb(`${id}-${i}.db`); db.close();
    const acked = await runWriters(path, 'FULL', ['p', 'q'], 100 + Math.floor(Math.random() * 400), pauseMs);
    totalAcked += acked.size;
    const r = check(path, acked);
    const bothWrote = [...acked].some((k) => k.startsWith('p:')) && [...acked].some((k) => k.startsWith('q:'));
    if (!bothWrote) starvedRuns++;
    const durabilityFail = r.integrity !== 'ok' || r.missing.length || r.partial.length;
    if (durabilityFail || (pauseMs > 0 && !bothWrote)) failures.push({ i, ...r, bothWrote });
  }
  record(id, `two writer processes killed together, ${pauseMs} ms pause between commits, ${runs} runs`, failures.length === 0,
    { totalAckedBatches: totalAcked, runsWhereOneWriterStarved: starvedRuns, failures: failures.slice(0, 3) });
}

// D. Conditional claim: four processes race to claim 500 records; each record gets exactly one owner.
{
  const path = join(work, 'd.db');
  const db = open(path);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE runs (id INTEGER PRIMARY KEY, owner TEXT);');
  const ins = db.prepare('INSERT INTO runs (id, owner) VALUES (?, NULL)');
  db.exec('BEGIN'); for (let i = 0; i < 500; i++) ins.run(i); db.exec('COMMIT');
  const startAt = String(Date.now() + 1500);
  const wins = await Promise.all(['o1', 'o2', 'o3', 'o4'].map((me) => new Promise((res) => {
    const p = spawn(process.execPath, ['--no-warnings', join(here, 'claim.mjs'), path, me, '500', startAt]);
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.on('exit', () => res(Number(out)));
  })));
  const unowned = db.prepare('SELECT COUNT(*) n FROM runs WHERE owner IS NULL').get().n;
  db.close();
  const total = wins.reduce((a, b) => a + b, 0);
  const contended = wins.filter((w) => w > 0).length > 1;
  record('D', 'conditional claim by 4 processes over 500 records, shared start, random order', total === 500 && unowned === 0 && contended, { wins, total, unowned, contended });
}

// E. Busy: a second connection gets a clear busy error while the first holds the write lock.
{
  const { path, db } = freshDb('e.db');
  const other = open(path);
  other.exec('PRAGMA busy_timeout=200');
  db.exec('BEGIN IMMEDIATE');
  db.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (1, 0, 'e', 'p')").run();
  let busyError = null;
  try { other.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (2, 0, 'e', 'p')").run(); }
  catch (e) { busyError = { code: code(e), message: e.message }; }
  db.exec('COMMIT');
  other.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (2, 0, 'e', 'p')").run();
  const n = other.prepare('SELECT COUNT(*) n FROM rows').get().n;
  other.close(); db.close();
  record('E', 'busy error while another connection holds the write lock', busyError?.code === 'BUSY' && n === 2, { busyError, rowsAfter: n });
}

// F. Storage full (simulated with max_page_count): the failing transaction rolls back,
//    earlier commits stay, integrity holds, and writing resumes once space is freed.
{
  const { path, db } = freshDb('f.db');
  const ins = db.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (?, ?, 'f', ?)");
  const big = 'y'.repeat(2000);
  db.exec('PRAGMA max_page_count=200');
  let committed = 0, fullError = null;
  for (let b = 0; b < 10000; b++) {
    try {
      db.exec('BEGIN'); for (let s = 0; s < BATCH; s++) ins.run(b, s, big); db.exec('COMMIT'); committed++;
    } catch (e) {
      fullError = { code: code(e), message: e.message };
      try { db.exec('ROLLBACK'); } catch {}
      break;
    }
  }
  const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
  const batches = db.prepare('SELECT COUNT(DISTINCT batch) n FROM rows').get().n;
  const partial = db.prepare('SELECT COUNT(*) n FROM (SELECT batch FROM rows GROUP BY batch HAVING COUNT(*) <> ?)').get(BATCH).n;
  db.exec('DELETE FROM rows WHERE batch < 5');
  let resumed = true;
  try { db.exec('BEGIN'); for (let s = 0; s < BATCH; s++) ins.run(99999, s, 'small'); db.exec('COMMIT'); } catch { resumed = false; }
  db.close();
  record('F', 'storage full (simulated): rollback, earlier data intact, resume after freeing space',
    fullError?.code === 'FULL' && integrity === 'ok' && batches === committed && partial === 0 && resumed,
    { committedBatches: committed, fullError, integrity, batchesFound: batches, partial, resumed });
}

// F2. Real disk full on a small tmpfs, if this machine allows mounting one.
{
  const mnt = join(work, 'tiny');
  let mounted = false;
  try {
    execFileSync('mkdir', ['-p', mnt]);
    execFileSync('mount', ['-t', 'tmpfs', '-o', 'size=1m', 'tmpfs', mnt], { stdio: 'ignore' });
    mounted = true;
  } catch { /* not permitted here */ }
  if (!mounted) {
    record('F2', 'real disk full on a 1 MB tmpfs', null, { notRun: 'mounting a tmpfs is not permitted in this environment' });
  } else {
    const path = join(mnt, 'f2.db');
    const db = open(path);
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE rows (id INTEGER PRIMARY KEY, batch INTEGER, seq INTEGER, payload TEXT);`);
    const ins = db.prepare('INSERT INTO rows (batch, seq, payload) VALUES (?, ?, ?)');
    const big = 'z'.repeat(2000);
    let committed = 0, fullError = null;
    for (let b = 0; b < 100000; b++) {
      try { db.exec('BEGIN'); for (let s = 0; s < BATCH; s++) ins.run(b, s, big); db.exec('COMMIT'); committed++; }
      catch (e) { fullError = { code: code(e), message: e.message }; try { try { db.exec('ROLLBACK'); } catch {} } catch {} break; }
    }
    db.close();
    let integrity = null, batches = null, partial = null, reopenError = null;
    try {
      const r = open(path);
      integrity = r.prepare('PRAGMA integrity_check').get().integrity_check;
      batches = r.prepare('SELECT COUNT(DISTINCT batch) n FROM rows').get().n;
      partial = r.prepare('SELECT COUNT(*) n FROM (SELECT batch FROM rows GROUP BY batch HAVING COUNT(*) <> ?)').get(BATCH).n;
      r.close();
    } catch (e) { reopenError = e.message; }
    try { execFileSync('umount', [mnt]); } catch {}
    record('F2', 'real disk full on a 1 MB tmpfs', fullError !== null && integrity === 'ok' && batches === committed && partial === 0,
      { committedBatches: committed, fullError, integrity, batchesFound: batches, partial, reopenError });
  }
}

// G. Online backup while another process writes, then restore from the copy.
{
  const { path, db } = freshDb('g.db'); db.close();
  const writerDone = runWriters(path, 'FULL', ['g'], 600);
  await new Promise((r) => setTimeout(r, 200));
  const src = open(path);
  const copy = join(work, 'g-backup.db');
  const pages = await backup(src, copy);
  src.close();
  await writerDone;
  const b = check(copy, new Set());
  const restored = join(work, 'g-restored.db');
  copyFileSync(copy, restored);
  const r = check(restored, new Set());
  const v = join(work, 'g-vacuum.db');
  const s2 = open(path); s2.exec(`VACUUM INTO '${v}'`); s2.close();
  const vc = check(v, new Set());
  record('G', 'online backup during writes; restore; VACUUM INTO',
    b.integrity === 'ok' && b.partial.length === 0 && b.batches > 0 && r.integrity === 'ok' && r.batches === b.batches && vc.integrity === 'ok' && vc.partial.length === 0,
    { backupPages: pages, backupBatches: b.batches, restoredBatches: r.batches, vacuumBatches: vc.batches, partial: b.partial.length + vc.partial.length });
}

// H. Measurements only (no targets yet, testing standards OQ-T4): commit cost
//    per transaction for each synchronous level, a bulk transaction, and a WAL
//    checkpoint that must empty the WAL without being blocked. (A TRUNCATE
//    checkpoint reports log 0 because it resets the WAL first, so the check
//    uses the WAL file size.)
{
  const timings = {};
  for (const sync of ['FULL', 'NORMAL']) {
    const { db } = freshDb(`h-${sync}.db`, sync);
    const ins = db.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (?, 0, 'h', 'p')");
    let t = performance.now();
    for (let i = 0; i < 1000; i++) { db.exec('BEGIN'); ins.run(i); db.exec('COMMIT'); }
    timings[`commitMs_${sync}`] = +((performance.now() - t) / 1000).toFixed(3);
    db.close();
  }
  const { path: hPath, db } = freshDb('h-bulk.db');
  db.exec('PRAGMA wal_autocheckpoint=0');
  const ins = db.prepare("INSERT INTO rows (batch, seq, worker, payload) VALUES (?, ?, 'h', ?)");
  const big = 'b'.repeat(200);
  let t = performance.now();
  db.exec('BEGIN'); for (let i = 0; i < 10000; i++) ins.run(i, 0, big); db.exec('COMMIT');
  timings.bulk10kRowsMs = +(performance.now() - t).toFixed(1);
  timings.walBytesBefore = statSync(hPath + '-wal').size;
  t = performance.now();
  const cp = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  timings.checkpointMs = +(performance.now() - t).toFixed(1);
  timings.walBytesAfter = statSync(hPath + '-wal').size;
  db.close();
  record('H', 'measurements: commit cost, bulk insert, WAL checkpoint (no targets set)', cp.busy === 0 && timings.walBytesBefore > 0 && timings.walBytesAfter === 0, { ...timings, checkpoint: cp });
}

// Environment and output.
const probe = open(':memory:');
const env = {
  node: process.version,
  driver, driverVersion: libVersion(), sqlite: version(probe),
  platform: platform(), osRelease: release(), arch: arch(), cpus: cpus().length,
  fs: (() => { try { return execFileSync('stat', ['-f', '-c', '%T', tmpdir()]).toString().trim(); } catch { return 'unknown'; } })(),
  iterations: ITER, batchSize: BATCH, date: new Date().toISOString(),
};
probe.close();
const out = join(here, `evidence-${driver}-node${process.versions.node.split('.')[0]}-${platform()}.json`);
writeFileSync(out, JSON.stringify({ env, results }, null, 2) + '\n');
rmSync(work, { recursive: true, force: true });
const failed = results.filter((r) => r.pass === false);
console.log(`\n${driver} ${env.node} SQLite ${env.sqlite} ${env.platform}: ${results.filter((r) => r.pass).length} passed, ${failed.length} failed, ${results.filter((r) => r.pass === null).length} not run. Evidence: ${out}`);
process.exitCode = failed.length ? 1 : 0;
