// G1-10 candidate: keep ownership, credentials and device-trust material from
// travelling with copies of the data (sync tools, backups, exports). Proof code
// only; it selects no data location, backup or sync design (database spec §11,
// OQ-D3, OQ-D10). Builds on the approved ownership mechanism (D-056) and the
// device identity of G1-6 (D-064).
//
// Candidate rules (Proposed):
// 1. The store records which device owns it (its G1-6 device ID) beside the D-056
//    generation, plus a change counter that advances with every journal write.
// 2. Each device keeps a "high-water mark" per store OUTSIDE the data folder, in
//    device-local storage (ASSUMPTION: the OS keychain or an app-private folder;
//    a plain folder here). It is the highest (generation, change counter) it has
//    seen for that store.
// 3. On opening a store, the worker classifies it:
//    - ok:        owned by this device and not older than the high-water mark;
//    - foreign:   owned by another device (a copy made by a sync tool, a
//                 migration, a backup restored elsewhere);
//    - rolledBack: owned by this device but older than the high-water mark
//                 (a restored backup, or a sync tool bringing back an old copy);
//    - unverified: owned by this device but no high-water mark exists (the
//                 device-local storage was lost, e.g. a reinstall).
//    Only "ok" runs anything. The others are read-only until the user adopts the
//    store, and adopting stops every unfinished run, pending ones included, for
//    review (needs attention): nothing that may already have run elsewhere, or
//    later, runs again by itself.
// 4. Credentials live only in device-local storage. The store holds references.
// 5. Exports carry workflows and finished history only: never credentials,
//    device-trust material, ownership, or runnable unfinished work.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { acquireLock } from '../g1-5-ownership/ownership.mjs';

export class NotOwner extends Error { constructor(state) { super(`store is ${state}: read-only until the user adopts it`); this.state = state; } }
const FINAL = new Set(['done', 'failed', 'cancelled']);

// Device-local storage (stands in for the keychain / app-private folder).
export function deviceStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = (n) => path.join(dir, n);
  const read = (n) => { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { return {}; } };
  const write = (n, v) => { const t = f(n) + '.tmp'; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f(n)); };
  return {
    highWater: (storeId) => read('highwater.json')[storeId] ?? null,
    setHighWater: (storeId, hw) => { const all = read('highwater.json'); all[storeId] = hw; write('highwater.json', all); },
    credential: (ref) => read('credentials.json')[ref] ?? null,
    putCredential: (ref, value) => { const all = read('credentials.json'); all[ref] = value; write('credentials.json', all); },
  };
}
const older = (a, b) => a.gen < b.gen || (a.gen === b.gen && a.seq < b.seq); // is a older than b?

export function openStore(dataDir, { deviceId, device, guard = true, world }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const lock = acquireLock(dataDir);
  const db = new DatabaseSync(path.join(dataDir, 'nexus.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), store_id TEXT, owner_device TEXT, gen INTEGER, seq INTEGER);
    CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, name TEXT, credential_ref TEXT);
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workflow TEXT, status TEXT, note TEXT, seq INTEGER);
    CREATE TABLE IF NOT EXISTS operations (run TEXT PRIMARY KEY, intent_seq INTEGER, outcome TEXT);`);
  let m = db.prepare('SELECT * FROM meta').get();
  if (!m) { db.prepare('INSERT INTO meta VALUES (1, ?, ?, 0, 0)').run(crypto.randomUUID(), deviceId); m = db.prepare('SELECT * FROM meta').get(); device.setHighWater(m.store_id, { gen: 0, seq: 0 }); }
  const hw = device.highWater(m.store_id);
  let state = 'ok';
  if (guard) {
    if (m.owner_device !== deviceId) state = 'foreign';
    else if (!hw) state = 'unverified';
    else if (older({ gen: m.gen, seq: m.seq }, hw)) state = 'rolledBack';
  }
  const bump = () => { db.prepare('UPDATE meta SET seq = seq + 1').run(); const x = db.prepare('SELECT gen, seq FROM meta').get(); return x; };
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); const x = bump(); db.exec('COMMIT'); device.setHighWater(m.store_id, { gen: x.gen, seq: x.seq }); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } };
  const takeOwnership = () => { db.exec('BEGIN IMMEDIATE'); db.prepare('UPDATE meta SET owner_device = ?, gen = gen + 1').run(deviceId); const x = bump(); db.exec('COMMIT'); device.setHighWater(m.store_id, { gen: x.gen, seq: x.seq }); };
  const reviewAll = (why) => tx(() => { for (const r of db.prepare('SELECT id, status FROM runs').all()) if (!FINAL.has(r.status)) db.prepare("UPDATE runs SET status = 'needs_attention', note = ? WHERE id = ?").run(why, r.id); });
  const need = () => { if (state !== 'ok') throw new NotOwner(state); };

  if (state === 'ok') {
    takeOwnership();
    // Normal startup recovery (execution spec §11): a run left running is interrupted and waits for approval.
    tx(() => { for (const r of db.prepare("SELECT id FROM runs WHERE status = 'running'").all()) db.prepare("UPDATE runs SET status = 'awaiting_approval', note = 'interrupted' WHERE id = ?").run(r.id); });
  }

  const api = {
    get state() { return state; }, storeId: m.store_id, db,
    addWorkflow(id, name, credentialRef) { need(); tx(() => db.prepare('INSERT INTO workflows VALUES (?, ?, ?)').run(id, name, credentialRef)); },
    queue(runId, workflow) { need(); tx(() => db.prepare("INSERT INTO runs VALUES (?, ?, 'pending', NULL, 0)").run(runId, workflow)); },
    // Run pending work. stopAfter: 'intent' leaves a run mid-flight (to take a copy then).
    dispatch({ stopAfter } = {}) {
      need();
      for (const r of db.prepare("SELECT * FROM runs WHERE status = 'pending' ORDER BY id").all()) {
        const wf = db.prepare('SELECT * FROM workflows WHERE id = ?').get(r.workflow);
        const secret = device.credential(wf.credential_ref); // looked up on this device only
        tx(() => { db.prepare("UPDATE runs SET status = 'running' WHERE id = ?").run(r.id); db.prepare('INSERT OR REPLACE INTO operations VALUES (?, ?, NULL)').run(r.id, db.prepare('SELECT seq FROM meta').get().seq); });
        if (stopAfter === 'intent') return;
        fs.appendFileSync(world, JSON.stringify({ run: r.id, device: deviceId, authorized: !!secret }) + '\n'); // the side effect
        tx(() => { db.prepare("UPDATE operations SET outcome = 'ok' WHERE run = ?").run(r.id); db.prepare("UPDATE runs SET status = 'done' WHERE id = ?").run(r.id); });
      }
    },
    // The user adopts a foreign, rolled-back or unverified store: it becomes this
    // device's, and every unfinished run stops for review.
    adopt() {
      if (state === 'ok') return;
      const why = { foreign: `copied from another device (${m.owner_device.slice(0, 8)}…): it may have run there`, rolledBack: 'restored from an older copy: it may have run since', unverified: "this device's record of the store was lost: it may have run since" }[state];
      takeOwnership(); state = 'ok'; reviewAll(why);
    },
    runs: () => Object.fromEntries(db.prepare('SELECT id, status FROM runs').all().map((r) => [r.id, r.status])),
    // Export (database spec §11.1): workflows and finished history; nothing that
    // authorizes, identifies a device, or can run.
    exportData() {
      return {
        format: 'nexus-export', version: 1,
        workflows: db.prepare('SELECT id, name FROM workflows').all().map((w) => ({ ...w, needsCredential: true })),
        history: db.prepare('SELECT id, workflow, status FROM runs').all().map((r) => FINAL.has(r.status) ? r : { ...r, status: 'not finished when exported' }),
      };
    },
    close() { db.close(); lock.release(); },
  };
  return api;
}

// Import into a new store: workflows come in without credentials; history comes
// in as history only. Nothing is runnable or owned by the import (§11.1).
export function importData(store, data) {
  store.db.exec('BEGIN');
  for (const w of data.workflows) store.db.prepare('INSERT OR IGNORE INTO workflows VALUES (?, ?, NULL)').run(w.id, w.name);
  for (const r of data.history) store.db.prepare('INSERT OR IGNORE INTO runs VALUES (?, ?, ?, ?, 0)').run(r.id, r.workflow, FINAL.has(r.status) ? r.status : 'imported_history', 'imported');
  store.db.exec('COMMIT');
}

// Is a data folder inside a folder that a sync tool replicates? ASSUMPTION: a
// list of the usual locations; the real path is resolved first, so a link
// doesn't hide one.
export function syncFolderOf(p, { home, platform = process.platform }) {
  // Resolve links in the longest part of the path that exists (the data folder
  // may not exist yet; on macOS even the temp folder sits behind /var -> /private/var).
  const resolve = (x) => { let head = path.resolve(x), tail = ''; for (;;) { try { return path.join(fs.realpathSync(head), tail); } catch { const up = path.dirname(head); if (up === head) return path.resolve(x); tail = path.join(path.basename(head), tail); head = up; } } };
  const real = resolve(p), h = resolve(home);
  const norm = (x) => { const f = x.replace(/\\/g, '/'); return platform === 'win32' ? f.toLowerCase() : f; }; // the host may write paths with backslashes
  const r = norm(real), H = norm(h);
  const rules = [
    ['iCloud Drive', `${H}/Library/Mobile Documents/`], ['iCloud Drive', `${H}/iCloudDrive/`.toLowerCase()],
    ['a File Provider cloud folder (OneDrive, Dropbox, Google Drive, Box)', `${H}/Library/CloudStorage/`],
    ['Dropbox', `${H}/Dropbox/`], ['Google Drive', `${H}/Google Drive/`], ['Box', `${H}/Box/`],
  ];
  for (const [name, prefix] of rules) if ((r + '/').startsWith(norm(prefix))) return name;
  if (new RegExp(`^${H.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/onedrive( - [^/]+)?/`, 'i').test(r + '/')) return 'OneDrive';
  return null;
}
