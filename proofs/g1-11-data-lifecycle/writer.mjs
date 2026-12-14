// G1-11 helper processes. Usage:
//   node writer.mjs write <db> <stopFile>          keep committing numbered rows until stopFile exists
//   node writer.mjs import <dir> <pkgFile> <dieAfter>  import a package, ending abruptly after N rows
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from './lifecycle.mjs';
const [mode, a, b, c] = process.argv.slice(2);
if (mode === 'write') {
  const db = new DatabaseSync(a);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS counter (n INTEGER PRIMARY KEY); CREATE TABLE IF NOT EXISTS counter_max (id INTEGER PRIMARY KEY CHECK (id = 1), n INTEGER); INSERT OR IGNORE INTO counter_max VALUES (1, 0);');
  fs.writeFileSync(b + '.started', '');
  let n = 0;
  while (!fs.existsSync(b)) { n++; db.exec('BEGIN IMMEDIATE'); db.prepare('INSERT INTO counter VALUES (?)').run(n); db.prepare('UPDATE counter_max SET n = ?').run(n); db.exec('COMMIT'); }
  db.close(); fs.writeFileSync(b + '.count', String(n));
} else if (mode === 'import') {
  const s = openStore(a);
  await s.importPackage(fs.readFileSync(b, 'utf8'), { dieAfter: Number(c) });
  s.close();
}
