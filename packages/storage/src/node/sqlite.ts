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
import {
  LATEST_SCHEMA,
  migrate,
  schemaVersion,
  type MigrationResult,
  type MigrationStage,
} from './migrations.js';

export const STORE_FILE = 'nexus.db';
/** The store's schema version (database spec §8; migrations in ./migrations.ts). */
export const SCHEMA_VERSION = LATEST_SCHEMA;

export interface SqliteStoreOptions {
  /** The data folder. */
  readonly dir: string;
  /** Who is taking ownership, for the owner record and reports. */
  readonly owner: string;
  readonly nearlyFullBytes?: number;
  readonly reserveBytes?: number;
  /** Replaces the measured free space, for tests. */
  readonly freeBytes?: () => number | undefined;
  /** Test-only: migrate no further than this version, to make an older store. */
  readonly upTo?: number;
  /** Test-only: called at each migration stage (the interrupted-migration test). */
  readonly migrationHook?: (stage: MigrationStage) => void;
}

/** One audit event (security spec §12). Never holds a secret: details are redacted by the caller. */
export interface AuditEntry {
  readonly seq: number;
  readonly at: string;
  readonly type: string;
  readonly detail: Record<string, unknown>;
}

/** A saved workflow definition (database spec §10 "workflow definitions"). */
export interface WorkflowRecord {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly definition: unknown;
  /** Imported workflows start switched off until the user confirms the first run (security spec §10.3). */
  readonly enabled: boolean;
  /** Where it came from, e.g. `import:<package id>`. */
  readonly source: string;
  readonly added: string;
}

/** Run history brought in by an import: for reading only, never run (G1-11). */
export interface ImportedRun {
  readonly runId: string;
  readonly packageId: string;
  readonly events: readonly unknown[];
  readonly imported: string;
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
  /** The schema migration done when this store was opened, if any. */
  readonly migration: MigrationResult;
  audit(type: string, detail: Record<string, unknown>): AuditEntry;
  auditLog(): AuditEntry[];
  getSetting(key: string): string | undefined;
  setSetting(key: string, value: string): void;
  /**
   * Deletes a run's records for good (database spec §10): its journal rows
   * and run row, with SQLite's secure_delete on, then a checkpoint that
   * empties the write-ahead log. The caller decides whether the run may go.
   */
  deleteRun(runId: string): void;
  /** Deletes refused-write records older than `before` (ISO time): diagnostics. Returns how many. */
  deleteDiagnostics(before: string): number;
  putWorkflow(record: WorkflowRecord): void;
  listWorkflows(): WorkflowRecord[];
  setWorkflowEnabled(id: string, version: number, enabled: boolean): void;
  deleteWorkflow(id: string, version: number): void;
  putImportedRun(run: ImportedRun): void;
  listImportedRuns(): ImportedRun[];
  /** Runs `body` as one fenced transaction: all of it is stored, or none (import, G1-11). */
  atomically<T>(what: string, body: () => T): T;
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
    // Deleted content is overwritten, not just unlinked (G1-11).
    db.pragma('secure_delete = ON');
  } catch (error) {
    throw translate(error, 'the store');
  }
  const found = schemaVersion(db);
  if (found > SCHEMA_VERSION) {
    db.close();
    throw new StorageError(
      'IO',
      `This store was written by a newer NEXUS (schema ${found}); this version reads up to ${SCHEMA_VERSION}. Nothing was changed.`,
    );
  }
  let migration: MigrationResult;
  try {
    migration = migrate(
      db,
      file,
      options.upTo ?? SCHEMA_VERSION,
      () => journalDigest(db).digest,
      options.migrationHook,
    );
  } catch (error) {
    db.close();
    throw new StorageError(
      'IO',
      `The store couldn’t be upgraded and was left as it was: ${(error as Error).message}`,
      error,
    );
  }
  let generation: number;
  try {
    db.exec('BEGIN IMMEDIATE');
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
  /** Moves the write-ahead log into the database and empties it, so deleted rows don't linger there (G1-11). */
  const checkpoint = () => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (error) {
      throw translate(error, 'the checkpoint after deleting');
    }
  };

  /** Runs `body` in one write transaction, after checking the generation inside it. */
  function fenced<T>(what: string, body: () => T): T {
    if (closed) throw new StorageError('IO', 'The store is closed.');
    // Inside atomically(): already fenced, one transaction.
    if (db.inTransaction) return body();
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
    migration,
    audit(type, detail) {
      const at = new Date().toISOString();
      const seq = fenced(`audit ${type}`, () =>
        Number(
          db
            .prepare('INSERT INTO audit (at, type, detail) VALUES (?, ?, ?)')
            .run(at, type, JSON.stringify(detail)).lastInsertRowid,
        ),
      );
      return { seq, at, type, detail };
    },
    auditLog() {
      return (
        db.prepare('SELECT seq, at, type, detail FROM audit ORDER BY seq').all() as {
          seq: number;
          at: string;
          type: string;
          detail: string;
        }[]
      ).map((r) => ({ ...r, detail: JSON.parse(r.detail) as Record<string, unknown> }));
    },
    getSetting(key) {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
        { value: string } | undefined;
      return row?.value;
    },
    setSetting(key, value) {
      fenced(`setting ${key}`, () =>
        db
          .prepare(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
          )
          .run(key, value),
      );
    },
    deleteRun(runId) {
      fenced(`deleting ${runId}`, () => {
        db.prepare('DELETE FROM journal WHERE run_id = ?').run(runId);
        db.prepare('DELETE FROM runs WHERE run_id = ?').run(runId);
      });
      checkpoint();
    },
    deleteDiagnostics(before) {
      const n = fenced('deleting diagnostics', () =>
        Number(db.prepare('DELETE FROM rejected WHERE at < ?').run(before).changes),
      );
      if (n > 0) checkpoint();
      return n;
    },
    putWorkflow(r) {
      fenced(`saving workflow ${r.id}`, () =>
        db
          .prepare(
            'INSERT INTO workflows (id, version, hash, definition, enabled, source, added) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .run(
            r.id,
            r.version,
            r.hash,
            JSON.stringify(r.definition),
            r.enabled ? 1 : 0,
            r.source,
            r.added,
          ),
      );
    },
    listWorkflows() {
      return (
        db
          .prepare(
            'SELECT id, version, hash, definition, enabled, source, added FROM workflows ORDER BY id, version',
          )
          .all() as {
          id: string;
          version: number;
          hash: string;
          definition: string;
          enabled: number;
          source: string;
          added: string;
        }[]
      ).map((r) => ({
        ...r,
        definition: JSON.parse(r.definition) as unknown,
        enabled: r.enabled === 1,
      }));
    },
    setWorkflowEnabled(id, version, enabled) {
      fenced(`workflow ${id}`, () => {
        const changed = db
          .prepare('UPDATE workflows SET enabled = ? WHERE id = ? AND version = ?')
          .run(enabled ? 1 : 0, id, version).changes;
        if (changed === 0) throw new StorageError('IO', `No workflow ${id} version ${version}.`);
      });
    },
    deleteWorkflow(id, version) {
      fenced(`deleting workflow ${id}`, () =>
        db.prepare('DELETE FROM workflows WHERE id = ? AND version = ?').run(id, version),
      );
      checkpoint();
    },
    putImportedRun(r) {
      fenced(`importing ${r.runId}`, () =>
        db
          .prepare(
            'INSERT INTO imported_runs (run_id, package, events, imported) VALUES (?, ?, ?, ?)',
          )
          .run(r.runId, r.packageId, JSON.stringify(r.events), r.imported),
      );
    },
    listImportedRuns() {
      return (
        db
          .prepare('SELECT run_id, package, events, imported FROM imported_runs ORDER BY run_id')
          .all() as { run_id: string; package: string; events: string; imported: string }[]
      ).map((r) => ({
        runId: r.run_id,
        packageId: r.package,
        events: JSON.parse(r.events) as unknown[],
        imported: r.imported,
      }));
    },
    atomically(what, body) {
      return fenced(what, body);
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
