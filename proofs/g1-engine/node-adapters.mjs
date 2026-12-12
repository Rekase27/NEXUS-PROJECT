// Node-only adapters: a SQLite journal (node:sqlite, allowed in proofs by
// D-051) and the worker's Save File into an output folder.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './engine.mjs';

export function sqliteStore(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS journal (run TEXT NOT NULL, seq INTEGER NOT NULL, ev TEXT NOT NULL, PRIMARY KEY (run, seq));');
  const max = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM journal WHERE run = ?');
  const ins = db.prepare('INSERT INTO journal (run, seq, ev) VALUES (?, ?, ?)');
  const sel = db.prepare('SELECT ev FROM journal WHERE run = ? ORDER BY seq');
  const runs = db.prepare('SELECT run FROM journal GROUP BY run ORDER BY MIN(rowid)');
  return {
    kind: 'sqlite', db,
    async append(run, events) {
      db.exec('BEGIN IMMEDIATE');
      try { let s = max.get(run).m; for (const e of events) ins.run(run, ++s, JSON.stringify(e)); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async read(run) { return sel.all(run).map((r) => JSON.parse(r.ev)); },
    async listRuns() { return runs.all().map((r) => r.run); },
    close() { db.close(); },
  };
}

// Write to a temporary name, then rename, so a file is either complete or absent.
// ASSUMPTION: the mechanism is Open (execution spec §10.6); write-then-rename is the example it gives.
export function folderFiles(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return {
    capability: 'files.write.folder',
    async chooseName(name, ifExists) {
      if (!fs.existsSync(path.join(dir, name)) || ifExists === 'overwrite') return name;
      if (ifExists === 'fail') throw Object.assign(new Error('FILE_EXISTS'), { code: 'FILE_EXISTS' });
      const ext = path.extname(name); const base = name.slice(0, name.length - ext.length);
      for (let i = 2; ; i++) { const n = `${base} (${i})${ext}`; if (!fs.existsSync(path.join(dir, n))) return n; }
    },
    async save({ filename, text, opId, onSent }) {
      const tmp = path.join(dir, `.nexus-tmp-${opId}`);
      const fd = fs.openSync(tmp, 'w'); fs.writeSync(fd, text); fs.fsyncSync(fd); fs.closeSync(fd);
      fs.renameSync(tmp, path.join(dir, filename));
      await onSent();
      return { delivery: 'folder' };
    },
    async verify(intent, p) {
      const op = Object.values(p.ops).find((o) => o.intent === intent || (o.intent && o.intent.filename === intent.filename && o.intent.hash === intent.hash));
      const tmp = op ? path.join(dir, `.nexus-tmp-${op.opId}`) : null;
      if (tmp && fs.existsSync(tmp)) fs.rmSync(tmp);
      const f = path.join(dir, intent.filename);
      if (!fs.existsSync(f)) return { outcome: 'not_dispatched', evidence: { source: 'folder', reason: 'file absent' } };
      const h = await sha256(fs.readFileSync(f, 'utf8'));
      if (h === intent.hash) return { outcome: 'succeeded', evidence: { source: 'folder', hash: h, output: { filename: intent.filename, bytes: intent.bytes, mimeType: intent.mimeType, delivery: 'folder' } } };
      return { outcome: 'uncertain', evidence: { source: 'folder', reason: 'a different file has that name' } };
    },
    async list() { const out = {}; for (const n of fs.readdirSync(dir).filter((x) => !x.startsWith('.')).sort()) out[n] = await sha256(fs.readFileSync(path.join(dir, n), 'utf8')); return out; },
  };
}
