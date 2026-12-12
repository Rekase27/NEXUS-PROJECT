// One interface over the two candidate libraries, so the same checks run on
// both. Proof code only (D-051). Choose with G1_DRIVER=node-sqlite|better-sqlite3.
import { createRequire } from 'node:module';

export const name = process.env.G1_DRIVER ?? 'node-sqlite';
const require = createRequire(import.meta.url);

let impl;
if (name === 'better-sqlite3') {
  const Database = require('better-sqlite3');
  impl = {
    open: (path) => new Database(path),
    backup: (db, dest) => db.backup(dest).then((r) => r.totalPages),
    code: (e) => ({ SQLITE_BUSY: 'BUSY', SQLITE_FULL: 'FULL' })[e?.code] ?? e?.code,
    version: (db) => db.prepare('select sqlite_version() v').get().v,
    libVersion: () => require('better-sqlite3/package.json').version,
  };
} else if (name === 'node-sqlite') {
  const { DatabaseSync, backup } = require('node:sqlite');
  impl = {
    open: (path) => new DatabaseSync(path),
    backup: (db, dest) => backup(db, dest),
    code: (e) => ({ 5: 'BUSY', 13: 'FULL' })[e?.errcode] ?? e?.errcode,
    version: (db) => db.prepare('select sqlite_version() v').get().v,
    libVersion: () => 'built in',
  };
} else throw new Error(`unknown G1_DRIVER ${name}`);

export const { open, backup, code, version, libVersion } = impl;
