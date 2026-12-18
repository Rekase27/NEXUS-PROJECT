/**
 * Schema migrations for the SQLite store (database spec §8, Approved rules):
 * an explicit version; a safety copy before an existing store is changed;
 * all steps in one transaction, checked before it commits, so a failed or
 * interrupted migration leaves the store at its old version; forward only; a
 * store from a newer NEXUS is refused.
 */
import { closeSync, existsSync, openSync, fsyncSync } from 'node:fs';
import { openDatabase, type Database } from './driver.js';

export interface Migration {
  readonly version: number;
  readonly description: string;
  readonly sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: 'runs, journal, owner and refused writes (Phase 4)',
    sql: `
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), generation INTEGER NOT NULL, name TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (run_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS journal (run_id TEXT NOT NULL REFERENCES runs (run_id), seq INTEGER NOT NULL, gen INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (run_id, seq));
      CREATE TABLE IF NOT EXISTS rejected (generation INTEGER NOT NULL, current INTEGER NOT NULL, what TEXT NOT NULL, at TEXT NOT NULL);
    `,
  },
  {
    version: 2,
    description: 'audit, settings, saved workflows and imported history (Phase 5)',
    sql: `
      CREATE TABLE audit (seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE workflows (id TEXT NOT NULL, version INTEGER NOT NULL, hash TEXT NOT NULL, definition TEXT NOT NULL, enabled INTEGER NOT NULL, source TEXT NOT NULL, added TEXT NOT NULL, PRIMARY KEY (id, version));
      CREATE TABLE imported_runs (run_id TEXT PRIMARY KEY, package TEXT NOT NULL, events TEXT NOT NULL, imported TEXT NOT NULL);
    `,
  },
];

export const LATEST_SCHEMA = MIGRATIONS.length;

/** The store's schema version: 0 for an empty file. */
export function schemaVersion(db: Database): number {
  const hasMeta = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get();
  if (!hasMeta) return 0;
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as
    { value: string } | undefined;
  return row ? Number(row.value) : 1;
}

export type MigrationStage = 'copied' | 'applied';

export interface MigrationResult {
  readonly from: number;
  readonly to: number;
  /** The copy made before an existing store was changed; it is kept (database spec §8). */
  readonly safetyCopy?: string;
}

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Brings the store to `target`. `check` runs inside the migration's
 * transaction and must return the same value before and after; it guards the
 * data the migration must not change.
 */
export function migrate(
  db: Database,
  file: string,
  target: number,
  check: () => string,
  hook?: (stage: MigrationStage) => void,
): MigrationResult {
  const from = schemaVersion(db);
  if (from >= target) return { from, to: from };
  let safetyCopy: string | undefined;
  if (from > 0) {
    // A full, consistent copy of the store as it is now, made before any change.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    safetyCopy = `${file}.pre-v${target}-${stamp}`;
    if (existsSync(safetyCopy)) throw new Error(`${safetyCopy} already exists.`);
    db.exec(`VACUUM INTO ${sqlString(safetyCopy)}`);
    // 'r+': Windows refuses to flush a file opened read-only (EPERM).
    const fd = openSync(safetyCopy, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    const copy = openDatabase(safetyCopy, { readonly: true, fileMustExist: true });
    try {
      const ok = copy.pragma('integrity_check', { simple: true });
      if (ok !== 'ok')
        throw new Error(`The safety copy failed its integrity check: ${String(ok)}.`);
    } finally {
      copy.close();
    }
    hook?.('copied');
  }
  const before = from > 0 ? check() : undefined;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const m of MIGRATIONS) if (m.version > from && m.version <= target) db.exec(m.sql);
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    ).run(String(target));
    hook?.('applied');
    // Verified before it commits: on any failure the store stays at its old version.
    const ok = db.pragma('quick_check', { simple: true });
    if (ok !== 'ok') throw new Error(`The migrated store failed its check: ${String(ok)}.`);
    if (before !== undefined && check() !== before)
      throw new Error('The migration changed run history; it was undone.');
    db.exec('COMMIT');
  } catch (error) {
    if (db.inTransaction) db.exec('ROLLBACK');
    throw error;
  }
  return { from, to: target, ...(safetyCopy ? { safetyCopy } : {}) };
}
