/**
 * The storage-adapter contract (database spec §4; execution spec §8). Every
 * store, in memory, SQLite or IndexedDB, keeps each run as an append-only
 * journal and meets this contract; the conformance suite in `@nexus/testing`
 * checks it.
 */

/** A journal event: any JSON object with a `type`. The engine defines the events. */
export interface StoredEvent {
  readonly type: string;
}

export interface RunStore<E extends StoredEvent = StoredEvent> {
  /** What the store is, for reports: `memory`, `sqlite`, … */
  readonly kind: string;
  /** The owner generation this store writes under (D-056); 0 where there is no fencing. */
  readonly generation: number;
  /**
   * Creates a run, atomically, unless a run already exists for this
   * submission ID (EX-14, D-075 OQ-9). Then it returns that run instead.
   */
  createRun(
    runId: string,
    submissionId: string,
    events: readonly E[],
  ): Promise<{ runId: string; created: boolean }>;
  /** Appends events atomically, all or none, after checking ownership in the same transaction. */
  append(runId: string, events: readonly E[]): Promise<void>;
  read(runId: string): Promise<E[]>;
  /** Run IDs in creation order. */
  listRuns(): Promise<string[]>;
  /** Throws `StorageError` with code `STALE_OWNER` if this store no longer owns its data (D-056). */
  checkOwner(): Promise<void>;
  /** Free space and whether new work may start (OQ-10). */
  health(): Promise<StorageHealth>;
  close(): Promise<void>;
}

export type StorageErrorCode =
  /** The disk or quota is full. */
  | 'STORAGE_FULL'
  /** Another owner took over this store (D-056). */
  | 'STALE_OWNER'
  /** The store is held by another process. */
  | 'BUSY'
  /** Anything else: read-only file, I/O error, corruption. */
  | 'IO';

/** A store failure, with a reason the user can act on (database spec §4 item 9). */
export class StorageError extends Error {
  override readonly name = 'StorageError';
  constructor(
    readonly code: StorageErrorCode,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
  }
}

/**
 * Storage health (OQ-10, D-073). `ok` false means: start no new work, and
 * pause running work at the next node.
 */
export interface StorageHealth {
  readonly ok: boolean;
  /** Free bytes where the data lives; undefined where it can't be measured. */
  readonly freeBytes?: number;
  /** Below this, NEXUS stops starting work. */
  readonly nearlyFullBytes: number;
  /** Kept free for the records needed to settle active or uncertain operations. */
  readonly reserveBytes: number;
  readonly reason?: string;
}

/**
 * ASSUMPTION (OQ-10; D-073 leaves the numbers Open, to be measured): stop
 * starting work below 256 MiB free, keeping 64 MiB for records. A journal
 * event is well under 64 KiB, except node outputs, which are at most 10 MiB.
 */
export const DEFAULT_NEARLY_FULL_BYTES = 256 * 1024 * 1024;
export const DEFAULT_RESERVE_BYTES = 64 * 1024 * 1024;

export function healthFrom(
  freeBytes: number | undefined,
  nearlyFullBytes = DEFAULT_NEARLY_FULL_BYTES,
  reserveBytes = DEFAULT_RESERVE_BYTES,
): StorageHealth {
  if (freeBytes === undefined)
    return {
      ok: true,
      nearlyFullBytes,
      reserveBytes,
      reason: 'Free space can’t be measured here.',
    };
  const ok = freeBytes >= nearlyFullBytes;
  return {
    ok,
    freeBytes,
    nearlyFullBytes,
    reserveBytes,
    ...(ok
      ? {}
      : { reason: freeBytes < reserveBytes ? 'Storage is full.' : 'Storage is nearly full.' }),
  };
}

// ------------------------------------------------------------ the data lifecycle (database spec §10)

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

/** One change to the user's data. A list of them is stored as one unit: all, or none. */
export type DataWrite =
  | { readonly op: 'setSetting'; readonly key: string; readonly value: string }
  | { readonly op: 'audit'; readonly type: string; readonly detail: Record<string, unknown> }
  | { readonly op: 'putWorkflow'; readonly record: WorkflowRecord }
  | {
      readonly op: 'setWorkflowEnabled';
      readonly id: string;
      readonly version: number;
      readonly enabled: boolean;
    }
  | { readonly op: 'deleteWorkflow'; readonly id: string; readonly version: number }
  | { readonly op: 'putImportedRun'; readonly run: ImportedRun }
  | { readonly op: 'deleteImportedRun'; readonly runId: string }
  | { readonly op: 'deleteRun'; readonly runId: string };

/** SQLite answers at once, IndexedDB later; the lifecycle rules (`@nexus/data`) work with both. */
export type Maybe<T> = T | Promise<T>;

/** What the data-lifecycle rules need from a store, besides the runs. */
export interface DataStore<E extends StoredEvent = StoredEvent> extends Pick<
  RunStore<E>,
  'read' | 'listRuns'
> {
  getSetting(key: string): Maybe<string | undefined>;
  auditLog(): Maybe<AuditEntry[]>;
  listWorkflows(): Maybe<WorkflowRecord[]>;
  listImportedRuns(): Maybe<ImportedRun[]>;
  /** Stores every change, or none, after checking ownership in the same transaction. */
  write(what: string, changes: readonly DataWrite[]): Maybe<void>;
  /** Deletes refused-write records older than `before` (ISO time). Returns how many. */
  deleteDiagnostics(before: string): Maybe<number>;
  /** Copies and traces that deleting here doesn't reach (database spec §10: say so). */
  notReached(what: 'run' | 'workflow'): Maybe<string[]>;
}
