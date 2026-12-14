// G1-5 candidate mechanism for the Node worker (EX-07 C: a process-level
// lock plus fencing). Proof code only; it selects nothing.
//
// 1. Process lock: a SQLite file held in an EXCLUSIVE transaction for the
//    life of the process. The operating system releases it when the process
//    dies, however it dies. No extra dependency.
// 2. Owner generation: on acquiring the lock, the worker increments a durable
//    generation in the store, in the same database as the run journal.
// 3. Fencing: every journal write checks the generation in the same
//    transaction. A worker whose generation is no longer current can't write.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { PersistError } from '../g1-engine/engine.mjs';

export class StaleOwner extends PersistError {
  constructor(mine, current) { super('stale-owner'); this.message = `stale owner: generation ${mine}, current ${current}`; this.mine = mine; this.current = current; }
}
// Locks are kept here for the life of the process. If nothing referred to the
// lock's database handle, garbage collection could close it and silently
// release the lock (seen on Node 24 in this proof).
const HELD = new Set();

export class LockHeld extends Error { constructor() { super('another worker holds the store lock'); } }

// Two workers starting at the same instant can both lose the escalation to an
// exclusive lock, so a refusal is retried with random waits for a short window
// before the worker reports the store as taken. ASSUMPTION: 300 ms window.
//
// Startup retry (added after a Windows CI round where 4 workers all gave up and
// nobody owned the store): the holder writes its process ID next to the lock.
// Once the window has passed, a refused worker reports the store as taken only
// if that file names a process that is still running. Otherwise nobody is
// confirmed to hold it, so it keeps retrying, up to a hard cap.
// ASSUMPTION: 10 s cap. The file is a hint for this decision only: the SQLite
// lock alone still decides who owns the store, so it can't create a second owner.
const HARD_CAP_MS = 10000;
const holderFile = (dir, name) => path.join(dir, `${name}.holder`);
function liveHolder(dir, name) {
  let pid;
  try { pid = Number(fs.readFileSync(holderFile(dir, name), 'utf8').trim()); } catch { return false; }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true; // this process holds it (release removes the file)
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function acquireLock(dir, windowMs = 300, name = process.env.G1_LOCK_NAME || 'store.lock') {
  const start = Date.now();
  for (;;) {
    const db = new DatabaseSync(path.join(dir, name));
    db.exec('PRAGMA busy_timeout = 0; PRAGMA locking_mode = EXCLUSIVE;');
    try {
      db.exec('BEGIN EXCLUSIVE'); db.exec('CREATE TABLE IF NOT EXISTS held (x)');
      try { fs.writeFileSync(holderFile(dir, name), String(process.pid)); } catch {}
      const h = { db, release() { HELD.delete(h); try { if (fs.readFileSync(holderFile(dir, name), 'utf8').trim() === String(process.pid)) fs.rmSync(holderFile(dir, name), { force: true }); } catch {} try { db.exec('ROLLBACK'); } catch {} db.close(); } };
      HELD.add(h); return h;
    } catch (e) {
      db.close();
      if (!/locked|busy/i.test(String(e.message))) throw e;
      const waited = Date.now() - start;
      if (waited >= windowMs && (liveHolder(dir, name) || waited >= HARD_CAP_MS)) throw new LockHeld();
      const wait = 5 + Math.floor(Math.random() * 25); const t = Date.now() + wait; while (Date.now() < t) { /* short synchronous back-off */ }
    }
  }
}

// The run journal with fencing. Same interface as the other journals
// (append, read, listRuns), plus checkOwner() for the engine to call right
// before dispatching a side effect.
export function fencedStore(dir, ownerName) {
  const db = new DatabaseSync(path.join(dir, 'journal.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), generation INTEGER NOT NULL, name TEXT, at TEXT);
    CREATE TABLE IF NOT EXISTS journal (run TEXT NOT NULL, seq INTEGER NOT NULL, gen INTEGER NOT NULL, ev TEXT NOT NULL, PRIMARY KEY (run, seq));
    CREATE TABLE IF NOT EXISTS rejected (gen INTEGER, current INTEGER, what TEXT, at TEXT);`);
  // Take ownership: next generation, durably.
  db.exec('BEGIN IMMEDIATE');
  const cur = db.prepare('SELECT generation FROM owner WHERE id = 1').get();
  const gen = (cur ? cur.generation : 0) + 1;
  db.prepare('INSERT INTO owner (id, generation, name, at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET generation = excluded.generation, name = excluded.name, at = excluded.at').run(gen, ownerName, new Date().toISOString());
  db.exec('COMMIT');
  const current = db.prepare('SELECT generation FROM owner WHERE id = 1');
  const max = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM journal WHERE run = ?');
  const ins = db.prepare('INSERT INTO journal (run, seq, gen, ev) VALUES (?, ?, ?, ?)');
  const rej = db.prepare('INSERT INTO rejected (gen, current, what, at) VALUES (?, ?, ?, ?)');
  const sel = db.prepare('SELECT ev FROM journal WHERE run = ? ORDER BY seq');
  const runs = db.prepare('SELECT run FROM journal GROUP BY run ORDER BY MIN(rowid)');
  function fence(what) {
    const c = current.get().generation;
    if (c !== gen) { db.exec('ROLLBACK'); db.exec('BEGIN IMMEDIATE'); rej.run(gen, c, what, new Date().toISOString()); db.exec('COMMIT'); throw new StaleOwner(gen, c); }
  }
  return {
    kind: 'sqlite-fenced', generation: gen, db,
    async append(run, events) {
      db.exec('BEGIN IMMEDIATE');
      try { fence(events.map((e) => e.type).join(',')); let s = max.get(run).m; for (const e of events) ins.run(run, ++s, gen, JSON.stringify(e)); db.exec('COMMIT'); }
      catch (e) { if (!(e instanceof StaleOwner)) { try { db.exec('ROLLBACK'); } catch {} } throw e; }
    },
    async checkOwner() { db.exec('BEGIN IMMEDIATE'); try { fence('check before dispatch'); db.exec('COMMIT'); } catch (e) { if (!(e instanceof StaleOwner)) { try { db.exec('ROLLBACK'); } catch {} } throw e; } },
    async read(run) { return sel.all(run).map((r) => JSON.parse(r.ev)); },
    async listRuns() { return runs.all().map((r) => r.run); },
    close() { db.close(); },
  };
}
