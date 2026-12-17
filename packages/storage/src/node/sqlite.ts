/**
 * The SQLite store for the Node worker (database spec §6; D-057), with the
 * owner generation and fenced writes of D-056.
 *
 * Settings (database spec §6.2 leaves them Open; G1-1 tested these):
 * WAL journal, synchronous=FULL (Proposed by G1-1), busy timeout 5 s.
 */
import { createHash } from 'node:crypto';
import { existsSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_NEARLY_FULL_BYTES,
  DEFAULT_RESERVE_BYTES,
  healthFrom,
  StorageError,
  type RunStore,
  type StorageHealth,
  type StoredEvent,
} from '../contract.js';
import { openDatabase, sqliteCode, type Database } from './driver.js';

export const STORE_FILE = 'nexus.db';
/** The journal's schema version (database spec §10: migrations come with the first change). */
export const SCHEMA_VERSION = 1;

export interface SqliteStoreOptions {
  /** The data folder. */
  readonly dir: string;
  /** Who is taking ownership, for the owner record and reports. */
  readonly owner: string;
  readonly nearlyFullBytes?: number;
  readonly reserveBytes?: number;
  /** Replaces the measured free space, for tests. */
  readonly freeBytes?: () => number | undefined;
}

export interface SqliteStore<E extends StoredEvent = StoredEvent> extends RunStore<E> {
  readonly file: string;
  /** Writes refused because this store was no longer the owner (D-056: they are recorded). */
  rejectedWrites(): Promise<{ generation: number; current: number; what: string; at: string }[]>;
  /**
   * Copies the store to another folder and checks the copy (D-073: the
   * local-folder destination). The copy is the same data, with the same
   * protection as the live store; nothing is deleted here.
   */
  copyTo(targetDir: string): Promise<StoreCopy>;
}

export interface StoreCopy {
  readonly file: string;
  readonly runs: number;
  readonly events: number;
  /** sha256 over every journal row, in order: equal in the source and the copy. */
  readonly digest: string;
}

function translate(error: unknown, what: string): StorageError {
  if (error instanceof StorageError) return error;
  const code = sqliteCode(error);
  if (code === 'SQLITE_FULL')
    return new StorageError('STORAGE_FULL', `Storage is full: ${what} couldn’t be saved.`, error);
  if (code === 'SQLITE_BUSY' || code.startsWith('SQLITE_LOCKED'))
    return new StorageError('BUSY', `The store is busy: ${what} couldn’t be saved.`, error);
  return new StorageError(
    'IO',
    `${what} couldn’t be saved: ${String((error as Error)?.message ?? error)}`,
    error,
  );
}

function journalDigest(db: Database): { runs: number; events: number; digest: string } {
  const hash = createHash('sha256');
  let events = 0;
  for (const row of db
    .prepare('SELECT run_id, seq, gen, event FROM journal ORDER BY run_id, seq')
    .all() as { run_id: string; seq: number; gen: number; event: string }[]) {
    hash.update(`${row.run_id}\u0000${row.seq}\u0000${row.gen}\u0000${row.event}\n`);
    events++;
  }
  const runs = (db.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number }).n;
  return { runs, events, digest: `sha256:${hash.digest('hex')}` };
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK (id = 1), generation INTEGER NOT NULL, name TEXT NOT NULL, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS runs (run_id TEXT PRIMARY KEY, submission_id TEXT NOT NULL UNIQUE, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS journal (run_id TEXT NOT NULL REFERENCES runs (run_id), seq INTEGER NOT NULL, gen INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY (run_id, seq));
  CREATE TABLE IF NOT EXISTS rejected (generation INTEGER NOT NULL, current INTEGER NOT NULL, what TEXT NOT NULL, at TEXT NOT NULL);
`;

/**
 * Opens (or creates) the store in `dir` and takes ownership: the owner
 * generation goes up by one, durably. Hold the process lock first
 * (`acquireStoreLock`); the generation is what stops a stale owner if that
 * lock is ever lost (D-056).
 */
export function openSqliteStore<E extends StoredEvent = StoredEvent>(
  options: SqliteStoreOptions,
): SqliteStore<E> {
  const file = join(options.dir, STORE_FILE);
  let db: Database;
  try {
    db = openDatabase(file, { timeout: 5000 });
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    db.pragma('foreign_keys = ON');
    db.exec(SCHEMA);
  } catch (error) {
    throw translate(error, 'the store');
  }
  const version = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as
    { value: string } | undefined;
  if (version && Number(version.value) > SCHEMA_VERSION) {
    db.close();
    throw new StorageError(
      'IO',
      `This store was written by a newer NEXUS (schema ${version.value}); this version reads ${SCHEMA_VERSION}.`,
    );
  }
  let generation: number;
  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', ?)").run(
      String(SCHEMA_VERSION),
    );
    const current = db.prepare('SELECT generation FROM owner WHERE id = 1').get() as
      { generation: number } | undefined;
    generation = (current?.generation ?? 0) + 1;
    db.prepare(
      'INSERT INTO owner (id, generation, name, at) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET generation = excluded.generation, name = excluded.name, at = excluded.at',
    ).run(generation, options.owner, new Date().toISOString());
    db.exec('COMMIT');
  } catch (error) {
    if (db.inTransaction) db.exec('ROLLBACK');
    db.close();
    throw translate(error, 'taking ownership');
  }

  const currentGen = db.prepare('SELECT generation FROM owner WHERE id = 1');
  const lastSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM journal WHERE run_id = ?');
  const insert = db.prepare('INSERT INTO journal (run_id, seq, gen, event) VALUES (?, ?, ?, ?)');
  const reject = db.prepare(
    'INSERT INTO rejected (generation, current, what, at) VALUES (?, ?, ?, ?)',
  );
  const runBySubmission = db.prepare('SELECT run_id FROM runs WHERE submission_id = ?');
  const runExists = db.prepare('SELECT 1 FROM runs WHERE run_id = ?');
  const insertRun = db.prepare(
    'INSERT INTO runs (run_id, submission_id, created) VALUES (?, ?, (SELECT COALESCE(MAX(created), 0) + 1 FROM runs))',
  );
  const select = db.prepare('SELECT event FROM journal WHERE run_id = ? ORDER BY seq');
  const list = db.prepare('SELECT run_id FROM runs ORDER BY created');
  let closed = false;

  /** Runs `body` in one write transaction, after checking the generation inside it. */
  function fenced<T>(what: string, body: () => T): T {
    if (closed) throw new StorageError('IO', 'The store is closed.');
    try {
      db.exec('BEGIN IMMEDIATE');
      const current = (currentGen.get() as { generation: number }).generation;
      if (current !== generation) {
        db.exec('ROLLBACK');
        // The refusal itself is recorded (D-056).
        db.exec('BEGIN IMMEDIATE');
        reject.run(generation, current, what, new Date().toISOString());
        db.exec('COMMIT');
        throw new StorageError(
          'STALE_OWNER',
          `Another NEXUS worker took over this data (generation ${current}; this one is ${generation}). This worker stops.`,
        );
      }
      const result = body();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.inTransaction) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // The transaction is already gone.
        }
      }
      throw translate(error, what);
    }
  }

  const appendRows = (runId: string, events: readonly E[]) => {
    let seq = (lastSeq.get(runId) as { m: number }).m;
    for (const event of events) insert.run(runId, ++seq, generation, JSON.stringify(event));
  };

  const store: SqliteStore<E> = {
    kind: 'sqlite',
    generation,
    file,
    createRun(runId, submissionId, events) {
      try {
        return Promise.resolve(
          fenced('a new run', () => {
            const existing = runBySubmission.get(submissionId) as { run_id: string } | undefined;
            if (existing) return { runId: existing.run_id, created: false };
            insertRun.run(runId, submissionId);
            appendRows(runId, events);
            return { runId, created: true };
          }),
        );
      } catch (error) {
        return Promise.reject(error as Error);
      }
    },
    append(runId, events) {
      try {
        fenced(events.map((e) => e.type).join(', '), () => {
          if (!runExists.get(runId)) throw new StorageError('IO', `No run ${runId}.`);
          appendRows(runId, events);
        });
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error as Error);
      }
    },
    read(runId) {
      try {
        return Promise.resolve(
          (select.all(runId) as { event: string }[]).map((r) => JSON.parse(r.event) as E),
        );
      } catch (error) {
        return Promise.reject(translate(error, 'reading the run'));
      }
    },
    listRuns() {
      return Promise.resolve((list.all() as { run_id: string }[]).map((r) => r.run_id));
    },
    checkOwner() {
      try {
        fenced('check before dispatch', () => undefined);
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error as Error);
      }
    },
    health(): Promise<StorageHealth> {
      let free: number | undefined;
      try {
        if (options.freeBytes) free = options.freeBytes();
        else {
          const s = statfsSync(options.dir);
          free = Number(s.bavail) * Number(s.bsize);
        }
      } catch {
        free = undefined;
      }
      return Promise.resolve(
        healthFrom(
          free,
          options.nearlyFullBytes ?? DEFAULT_NEARLY_FULL_BYTES,
          options.reserveBytes ?? DEFAULT_RESERVE_BYTES,
        ),
      );
    },
    rejectedWrites() {
      const rows = db
        .prepare('SELECT generation, current, what, at FROM rejected ORDER BY rowid')
        .all() as { generation: number; current: number; what: string; at: string }[];
      return Promise.resolve(rows);
    },
    async copyTo(targetDir) {
      const target = join(targetDir, STORE_FILE);
      if (existsSync(target))
        throw new StorageError('IO', `${target} already exists; NEXUS won’t overwrite it.`);
      const before = journalDigest(db);
      try {
        await db.backup(target);
      } catch (error) {
        throw translate(error, 'the copy');
      }
      const copy = openDatabase(target, { readonly: true, fileMustExist: true });
      try {
        const integrity = copy.pragma('integrity_check', { simple: true });
        if (integrity !== 'ok')
          throw new StorageError(
            'IO',
            `The copy failed its integrity check: ${String(integrity)}.`,
          );
        const after = journalDigest(copy);
        if (after.digest !== before.digest || after.runs !== before.runs)
          throw new StorageError('IO', 'The copy doesn’t match the store.');
        return { file: target, ...after };
      } finally {
        copy.close();
      }
    },
    close() {
      if (!closed) {
        closed = true;
        db.close();
      }
      return Promise.resolve();
    },
  };
  return store;
}
