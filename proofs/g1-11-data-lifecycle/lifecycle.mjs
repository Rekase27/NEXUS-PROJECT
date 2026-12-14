// G1-11 candidate: retention, deletion, export, import, and backup with a
// restore preview, for the Node worker's SQLite store. Proof code only.
// Backup ENCRYPTION and key recovery are Open (database spec §11.2, OQ-D10)
// and are not tested here: the snapshots below are plain files in a test folder.
//
// Candidate rules (Proposed):
// 1. Retention is per category (history with its operation records,
//    diagnostics, AI memories), each "keep for N days" or "keep forever".
//    Cleanup never removes a run that is unfinished or whose side effect is
//    uncertain, and it says which it kept and why (EX-13).
// 2. Deletion removes the data from the store's files, not just from view:
//    SQLite's secure_delete overwrites freed space, and the write-ahead log is
//    checkpointed and truncated. ASSUMPTION: both, always. It never claims to
//    reach exports, backups or other copies, and says so.
// 3. A workflow with unfinished runs can't be deleted until they finish or
//    are cancelled.
// 4. Export and import use pack.mjs. Import is one transaction: all or nothing.
// 5. Backup takes a consistent snapshot with VACUUM INTO, never a file copy,
//    and writes its SHA-256 beside it (SQLite's integrity check alone missed
//    damaged bytes in this proof: finding F4). Restore checks both, shows a preview, keeps the current store as a
//    safety copy, and stops every unfinished run in the snapshot for review:
//    nothing restored runs again by itself (as in G1-10).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as P from './pack.mjs';

const SCHEMA_VERSION = 1;
const DAY = 86400000;
export const CATEGORIES = ['history', 'diagnostics', 'memories'];

function openDb(file, { secureDelete = true } = {}) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=${secureDelete ? 'ON' : 'OFF'};
    CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, version INTEGER, name TEXT, def TEXT, hash TEXT, enabled INTEGER, grants TEXT, credential_ref TEXT, origin TEXT);
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workflow TEXT, status TEXT, started INTEGER, finished INTEGER, summary TEXT, note TEXT);
    CREATE TABLE IF NOT EXISTS operations (run TEXT, n INTEGER, outcome TEXT, PRIMARY KEY (run, n));
    CREATE TABLE IF NOT EXISTS diagnostics (id INTEGER PRIMARY KEY, at INTEGER, text TEXT);
    CREATE TABLE IF NOT EXISTS memories (id INTEGER PRIMARY KEY, at INTEGER, text TEXT);
    CREATE TABLE IF NOT EXISTS retention (category TEXT PRIMARY KEY, keep_days INTEGER);`);
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v === 0) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  else if (v > SCHEMA_VERSION) { db.close(); throw new Error(`store made by a newer NEXUS (schema ${v})`); }
  return db;
}
const tx = (db, fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } };
const exportForm = (w) => ({ id: w.id, version: w.version, name: w.name, definition: P.strip(JSON.parse(w.def)) });
const UNSETTLED = "status NOT IN ('done','failed','cancelled') OR EXISTS (SELECT 1 FROM operations o WHERE o.run = runs.id AND (o.outcome IS NULL OR o.outcome = 'uncertain'))";

export function openStore(dir, opts = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'nexus.db');
  let db = openDb(file, opts);
  const flush = () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const api = {
    dir, file, get db() { return db; },
    async saveWorkflow({ id, version = 1, name, definition, grants = null, credentialRef = null, enabled = 1 }) {
      const w = { id, version, name, def: JSON.stringify(definition) };
      const hash = await P.hashOf(exportForm(w));
      tx(db, () => db.prepare('INSERT OR REPLACE INTO workflows VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, version, name, w.def, hash, enabled, grants && JSON.stringify(grants), credentialRef, 'local'));
    },
    addRun({ id, workflow, status, started, finished = null, summary = null, ops = [] }) {
      tx(db, () => { db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?, NULL)').run(id, workflow, status, started, finished, summary && JSON.stringify(summary)); ops.forEach((o, i) => db.prepare('INSERT INTO operations VALUES (?, ?, ?)').run(id, i, o)); });
    },
    addDiagnostic(at, text) { db.prepare('INSERT INTO diagnostics (at, text) VALUES (?, ?)').run(at, text); },
    addMemory(at, text) { db.prepare('INSERT INTO memories (at, text) VALUES (?, ?)').run(at, text); },
    setRetention(category, keepDays) { if (!CATEGORIES.includes(category)) throw new Error('unknown category'); db.prepare('INSERT OR REPLACE INTO retention VALUES (?, ?)').run(category, keepDays); },

    // Rule 1. keepDays null (or no setting) = keep forever.
    cleanup(now) {
      const days = Object.fromEntries(db.prepare('SELECT * FROM retention').all().map((r) => [r.category, r.keep_days]));
      const out = { deleted: {}, kept: [] };
      tx(db, () => {
        if (days.history != null) {
          const cut = now - days.history * DAY;
          for (const r of db.prepare(`SELECT id, status FROM runs WHERE COALESCE(finished, started) < ? AND (${UNSETTLED})`).all(cut))
            out.kept.push({ run: r.id, why: ['done', 'failed', 'cancelled'].includes(r.status) ? 'a side effect of this run is still uncertain: it must be checked first' : 'this run has not finished' });
          const old = db.prepare(`SELECT id FROM runs WHERE COALESCE(finished, started) < ? AND NOT (${UNSETTLED})`).all(cut).map((r) => r.id);
          for (const id of old) { db.prepare('DELETE FROM operations WHERE run = ?').run(id); db.prepare('DELETE FROM runs WHERE id = ?').run(id); }
          out.deleted.history = old.length;
        }
        for (const c of ['diagnostics', 'memories']) if (days[c] != null) out.deleted[c] = Number(db.prepare(`DELETE FROM ${c} WHERE at < ?`).run(now - days[c] * DAY).changes);
      });
      flush();
      return out;
    },

    // Rules 2 and 3.
    deleteWorkflow(id, { withHistory = false } = {}) {
      const open = db.prepare(`SELECT id FROM runs WHERE workflow = ? AND (${UNSETTLED})`).all(id).map((r) => r.id);
      if (open.length) return { deleted: false, why: 'it has runs that are unfinished or need checking', runs: open };
      tx(db, () => {
        db.prepare('DELETE FROM workflows WHERE id = ?').run(id);
        if (withHistory) for (const r of db.prepare('SELECT id FROM runs WHERE workflow = ?').all(id)) { db.prepare('DELETE FROM operations WHERE run = ?').run(r.id); db.prepare('DELETE FROM runs WHERE id = ?').run(r.id); }
      });
      flush();
      return { deleted: true, from: 'this device\'s store', notReached: ['exports you saved', 'backups', 'copies made by sync tools', 'data already sent to AI providers or connectors'] };
    },

    // Rule 4.
    async exportPackage(opts) {
      const workflows = db.prepare('SELECT * FROM workflows').all().map((w) => ({ id: w.id, version: w.version, name: w.name, definition: JSON.parse(w.def) }));
      const history = db.prepare('SELECT * FROM runs').all().map((r) => ({ id: r.id, workflow: r.workflow, status: r.status, startedAt: r.started, finishedAt: r.finished, summary: r.summary && JSON.parse(r.summary) }));
      return P.makePackage({ workflows, history }, opts);
    },
    existing() {
      return { workflows: new Map(db.prepare('SELECT id, version, hash FROM workflows').all().map((w) => [w.id, { version: w.version, hash: w.hash }])), runs: new Set(db.prepare('SELECT id FROM runs').all().map((r) => r.id)) };
    },
    async previewImport(text) { const pkg = await P.verifyPackage(text); return { pkg, preview: await P.previewImport(pkg, api.existing()) }; },
    // dieAfter: test hook, ends the process abruptly after that many rows.
    async importPackage(text, { dieAfter = Number(process.env.G1_11_DIE_AFTER || 0) } = {}) {
      const { pkg, preview } = await api.previewImport(text);
      const add = new Map(preview.add.map((a) => [a.id, a]));
      let n = 0; const step = () => { if (dieAfter && ++n >= dieAfter) process.reallyExit(9); };
      const had = api.existing().runs;
      tx(db, () => {
        for (const w of pkg.body.workflows) if (add.has(w.id)) { db.prepare('INSERT INTO workflows VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, ?)').run(w.id, w.version, w.name, JSON.stringify(w.definition), add.get(w.id).hash, 'imported'); step(); }
        for (const r of pkg.body.history) if (!had.has(r.id)) { db.prepare('INSERT OR IGNORE INTO runs VALUES (?, ?, ?, ?, ?, ?, ?)').run(r.id, r.workflow, P.FINAL.includes(r.status) ? r.status : 'imported_history', r.startedAt, r.finishedAt, r.summary && JSON.stringify(r.summary), 'imported'); step(); }
      });
      return preview;
    },

    // Rule 5.
    backup(to) { fs.rmSync(to, { force: true }); db.prepare('VACUUM INTO ?').run(to); fs.writeFileSync(to + '.sha256', fileHash(to)); return to; },
    previewRestore(from) {
      const s = checkSnapshot(from);
      const cur = { wf: new Map(db.prepare('SELECT id, version FROM workflows').all().map((w) => [w.id, w.version])), runs: new Set(db.prepare('SELECT id FROM runs').all().map((r) => r.id)) };
      const snapWf = new Map(s.workflows.map((w) => [w.id, w.version]));
      return {
        workflows: { comeBack: [...snapWf.keys()].filter((k) => !cur.wf.has(k)), lost: [...cur.wf.keys()].filter((k) => !snapWf.has(k)), olderVersion: [...snapWf].filter(([k, v]) => cur.wf.has(k) && cur.wf.get(k) !== v).map(([k]) => k) },
        runsLost: [...cur.runs].filter((r) => !s.runs.some((x) => x.id === r)).length,
        stoppedForReview: s.runs.filter((r) => !P.FINAL.includes(r.status)).map((r) => r.id),
        notRestored: ['credentials (sign in again on this device)', 'device trust and pairing', 'run ownership'],
      };
    },
    restore(from) {
      checkSnapshot(from);
      const safety = file + '.before-restore';
      db.close(); for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.rmSync(safety, { force: true }); fs.renameSync(file, safety);
      const tmp = file + '.restoring'; fs.copyFileSync(from, tmp); const fd = fs.openSync(tmp, 'r+'); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(tmp, file);
      db = openDb(file, opts);
      tx(db, () => { for (const r of db.prepare("SELECT id FROM runs WHERE status NOT IN ('done','failed','cancelled')").all()) db.prepare("UPDATE runs SET status = 'needs_attention', note = 'restored from a backup: it may have run since' WHERE id = ?").run(r.id); });
      return { safetyCopy: safety };
    },
    close() { db.close(); },
  };
  return api;
}

const fileHash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// sqliteOnly: skip the checksum (to show what SQLite's own check catches).
export function checkSnapshot(from, { sqliteOnly = false } = {}) {
  if (!sqliteOnly) {
    let want; try { want = fs.readFileSync(from + '.sha256', 'utf8').trim(); } catch { throw new Error('backup has no checksum: not made by NEXUS, or incomplete'); }
    if (fileHash(from) !== want) throw new Error('backup is damaged: the content does not match its checksum');
  }
  let s;
  try { s = new DatabaseSync(from, { readOnly: true }); } catch (e) { throw new Error(`not a readable backup: ${e.message}`); }
  try {
    let ok;
    try { ok = s.prepare('PRAGMA integrity_check').get().integrity_check; } catch (e) { ok = e.message; }
    if (ok !== 'ok') throw new Error(`backup is damaged: ${ok}`);
    const v = s.prepare('PRAGMA user_version').get().user_version;
    if (v > SCHEMA_VERSION) throw new Error(`backup made by a newer NEXUS (schema ${v})`);
    return { workflows: s.prepare('SELECT id, version FROM workflows').all(), runs: s.prepare('SELECT id, status FROM runs').all() };
  } finally { s.close(); }
}

// Does any of the store's files still hold these bytes? (Deletion check.)
export function residue(dir, marker) {
  const hits = [];
  for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isFile() && fs.readFileSync(p).includes(Buffer.from(marker))) hits.push(f); }
  return hits;
}
