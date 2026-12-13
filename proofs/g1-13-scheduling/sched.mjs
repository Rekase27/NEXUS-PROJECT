// G1-13 candidate scheduler for the Node worker. Proof code only; it selects
// no scheduler, schedule syntax, storage or number (workflow spec §13.1).
//
// Candidate rules under test (workflow spec §13.1 approved direction):
// - A schedule carries an explicit IANA time zone. Occurrences are computed in
//   that zone, never the device's, and each has a stable identity:
//   "<schedule>@<local date>T<local time>[<zone>]".
// - An occurrence is persisted before its run request is created. Two
//   independent layers stop a second request: the occurrence's own status
//   ("due" then "requested", in the same transaction as the request), and a
//   UNIQUE key on the request's occurrence.
// - The scheduler's cursor never moves backwards. Together with the stable
//   identity, a clock that jumps back creates nothing new; either one alone is
//   enough (mutation check, mutate.py).
// - Missed occurrences are skipped and recorded by default. Catch-up, when
//   enabled, is bounded and coalesced.
// - A new run queues behind a running run of the same workflow.
// - One owner per store, with fencing (D-056, reused from G1-5). A run
//   interrupted by a crash or an update is never restarted automatically.
// ASSUMPTIONS (marked where used): schedule syntax (daily at HH:MM), DST rules,
// the 60 s lateness grace, catch-up numbers.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { acquireLock } from '../g1-5-ownership/ownership.mjs';

export const GRACE_MS = 60_000; // ASSUMPTION: an occurrence more than 60 s late counts as missed.
const DAY = 86_400_000;

// ---- Time-zone arithmetic with the platform's IANA database (Intl), no dependency.
const fmts = new Map();
function parts(utc, tz) {
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); fmts.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(new Date(utc)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, H: p.hour, M: p.minute };
}
const offset = (utc, tz) => { const p = parts(utc, tz); return Date.UTC(p.y, p.m - 1, p.d, p.H, p.M) - Math.floor(utc / 60000) * 60000; };
const same = (p, y, m, d, H, M) => p.y === y && p.m === m && p.d === d && p.H === H && p.M === M;

// The instant a local wall-clock time names in a zone.
// ASSUMPTION (DST, Open): a local time skipped by a spring-forward change runs at
// the same distance after the change (02:30 becomes 03:30); a local time that
// happens twice in an autumn change runs once, at its first instant.
export function localToUtc(y, m, d, H, M, tz) {
  const guess = Date.UTC(y, m - 1, d, H, M);
  const cands = new Set([guess - offset(guess - DAY, tz), guess - offset(guess + DAY, tz), guess - offset(guess, tz)]);
  const valid = [...cands].filter((t) => same(parts(t, tz), y, m, d, H, M)).sort((a, b) => a - b);
  if (valid.length === 0) return { utc: guess - offset(guess - DAY, tz), kind: 'skipped-local-time-shifted' };
  const twice = new Set([guess - offset(guess - DAY, tz), guess - offset(guess + DAY, tz)].filter((t) => same(parts(t, tz), y, m, d, H, M)));
  return { utc: valid[0], kind: twice.size > 1 ? 'repeated-local-time-first' : 'normal' };
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
// ASSUMPTION (syntax, Open): a schedule is "daily at HH:MM" in its zone.
export function occurrencesBetween(s, fromExcl, toIncl) {
  const out = [];
  const start = parts(fromExcl - 2 * DAY, s.tz);
  const [H, M] = s.at.split(':').map(Number);
  for (let i = 0; ; i++) {
    const day = new Date(Date.UTC(start.y, start.m - 1, start.d + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate();
    const { utc, kind } = localToUtc(y, m, d, H, M, s.tz);
    if (utc > toIncl + 2 * DAY) break;
    if (utc > fromExcl && utc <= toIncl) out.push({ id: `${s.id}@${y}-${pad(m)}-${pad(d)}T${s.at}[${s.tz}]`, schedule: s.id, local: `${y}-${pad(m)}-${pad(d)}T${s.at}`, utc, kind });
  }
  return out;
}

// ---- Store, owner generation and fencing (the D-056 pattern).
export class StaleScheduler extends Error {}
export function openStore(dir, { version = 'A', supports = { 'core.http-request': [1] }, fault = () => {} } = {}) {
  const lock = acquireLock(dir);
  const db = new DatabaseSync(path.join(dir, 'sched.db'));
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS owner (k INTEGER PRIMARY KEY CHECK (k = 1), gen INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS schedules (id TEXT PRIMARY KEY, workflow TEXT, tz TEXT, at TEXT, catchup_max INTEGER, catchup_age_ms INTEGER, cursor_utc INTEGER, pinned TEXT);
    CREATE TABLE IF NOT EXISTS occurrences (id TEXT PRIMARY KEY, schedule_id TEXT, local TEXT, utc INTEGER, kind TEXT, status TEXT, gen INTEGER, recorded_at INTEGER);
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, occurrence_id TEXT UNIQUE NOT NULL, workflow TEXT, status TEXT, pinned TEXT, gen INTEGER, created_at INTEGER, started_at INTEGER, finished_at INTEGER, note TEXT);
    CREATE TABLE IF NOT EXISTS rejected (what TEXT, gen INTEGER, current INTEGER);`);
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO owner (k, gen) VALUES (1, 1) ON CONFLICT (k) DO UPDATE SET gen = gen + 1').run();
  const gen = db.prepare('SELECT gen FROM owner').get().gen;
  db.exec('COMMIT');
  const world = path.join(dir, 'world.jsonl');

  // Every write runs in a transaction that first checks this worker still owns the store.
  function fenced(what, fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const cur = db.prepare('SELECT gen FROM owner').get().gen;
      if (cur !== gen) { db.prepare('INSERT INTO rejected VALUES (?, ?, ?)').run(what, gen, cur); db.exec('COMMIT'); throw new StaleScheduler(`stale scheduler ${gen}, current ${cur}`); }
      const r = fn(); db.exec('COMMIT'); return r;
    } catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e; }
  }

  const api = {
    gen, version, db,
    addSchedule(s) { fenced('add-schedule', () => db.prepare('INSERT OR REPLACE INTO schedules VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(s.id, s.workflow, s.tz, s.at, s.catchupMax ?? 0, s.catchupAgeMs ?? 0, s.fromUtc, JSON.stringify(s.pinned ?? { engine: version, types: { 'core.http-request': 1 } }))); },

    // Startup: finish what a crash left half done, and stop interrupted runs.
    recover(now) {
      // Occurrences decided "due" whose request wasn't created yet: create it now.
      for (const o of db.prepare("SELECT * FROM occurrences WHERE status = 'due'").all()) api._request(o, now);
      // Runs that were running under an older owner are interrupted: never restarted automatically (§11).
      for (const r of db.prepare("SELECT * FROM requests WHERE status = 'running' AND gen < ?").all(gen)) {
        const pinned = JSON.parse(r.pinned);
        const ok = Object.entries(pinned.types).every(([t, v]) => (supports[t] ?? []).includes(v));
        fenced('interrupt', () => db.prepare('UPDATE requests SET status = ?, note = ? WHERE id = ?').run(ok ? 'awaiting_approval' : 'needs_attention', ok ? `interrupted under engine ${pinned.engine}; this engine ${version} can resume it after approval` : `interrupted under engine ${pinned.engine}; engine ${version} can't run its pinned node versions ${JSON.stringify(pinned.types)}`, r.id));
      }
    },

    _request(o, now) {
      const s = db.prepare('SELECT * FROM schedules WHERE id = ?').get(o.schedule_id);
      fenced('request', () => {
        db.prepare("INSERT OR IGNORE INTO requests (id, occurrence_id, workflow, status, pinned, gen, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)").run(`req:${o.id}`, o.id, s.workflow, s.pinned, gen, now);
        db.prepare("UPDATE occurrences SET status = 'requested' WHERE id = ?").run(o.id);
      });
      fault('after-request');
    },

    // Raise run requests for every occurrence up to now.
    tick(now) {
      for (const s of db.prepare('SELECT * FROM schedules').all()) {
        const occs = occurrencesBetween(s, s.cursor_utc, now);
        const late = occs.filter((o) => now - o.utc > GRACE_MS);
        // ASSUMPTION (catch-up, Open): off by default; when on, at most catchup_max of the
        // most recent missed occurrences within catchup_age_ms run, coalesced; the rest stay missed.
        const caught = new Set(s.catchup_max > 0 ? late.filter((o) => now - o.utc <= s.catchup_age_ms).slice(-s.catchup_max).map((o) => o.id) : []);
        for (const o of occs) {
          const status = now - o.utc > GRACE_MS && !caught.has(o.id) ? 'missed' : 'due';
          // 1. Persist the occurrence and the decision about it (stable identity, idempotent).
          fenced('occurrence', () => db.prepare('INSERT OR IGNORE INTO occurrences VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(o.id, s.id, o.local, o.utc, o.kind + (caught.has(o.id) ? ', caught-up' : ''), status, gen, now));
          fault('after-occurrence');
          // 2. Then the run request, for an occurrence still marked due.
          const row = db.prepare('SELECT * FROM occurrences WHERE id = ?').get(o.id);
          if (row.status === 'due') api._request(row, now);
        }
        // 3. The cursor only moves forward.
        if (now > s.cursor_utc) fenced('cursor', () => db.prepare('UPDATE schedules SET cursor_utc = ? WHERE id = ? AND cursor_utc < ?').run(now, s.id, now));
      }
    },

    // Start pending runs in occurrence order; one running run per workflow (overlap: queue).
    dispatch(now, { finish = true } = {}) {
      const started = [];
      for (const r of db.prepare("SELECT r.* FROM requests r JOIN occurrences o ON o.id = r.occurrence_id WHERE r.status = 'pending' ORDER BY o.utc").all()) {
        const busy = db.prepare("SELECT 1 FROM requests WHERE workflow = ? AND status IN ('running', 'awaiting_approval', 'needs_attention')").get(r.workflow);
        if (busy) continue;
        fenced('start', () => db.prepare("UPDATE requests SET status = 'running', started_at = ?, gen = ? WHERE id = ?").run(now, gen, r.id));
        fault('after-start');
        fenced('side-effect', () => fs.appendFileSync(world, JSON.stringify({ occurrence: r.occurrence_id, gen, version }) + '\n'));
        fault('after-side-effect');
        if (finish) fenced('finish', () => db.prepare("UPDATE requests SET status = 'done', finished_at = ? WHERE id = ?").run(now, r.id));
        started.push(r.occurrence_id);
      }
      return started;
    },

    approve(id, now) { fenced('approve', () => db.prepare("UPDATE requests SET status = 'done', finished_at = ?, note = note || '; resumed after approval and finished' WHERE id = ? AND status = 'awaiting_approval'").run(now, id)); },
    world: () => (fs.existsSync(world) ? fs.readFileSync(world, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []),
    close() { db.close(); lock.release(); },
  };
  return api;
}
