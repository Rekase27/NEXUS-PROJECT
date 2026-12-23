/**
 * The app's store (database spec §6.1): IndexedDB, meeting the same contract
 * as the worker's SQLite store.
 *
 * - A write counts as saved only when its transaction has completed, with
 *   strict durability asked for (G1-2).
 * - Every write checks the owner generation in its own transaction (D-056).
 * - Records are kept as JSON text, as SQLite keeps them, so both stores
 *   refuse and return exactly the same values.
 */
import {
  DEFAULT_NEARLY_FULL_BYTES,
  DEFAULT_RESERVE_BYTES,
  healthFrom,
  StorageError,
  type AuditEntry,
  type DataStore,
  type DataWrite,
  type ImportedRun,
  type RunStore,
  type StorageHealth,
  type StoredEvent,
  type WorkflowRecord,
} from '../contract.js';

export const DATABASE_NAME = 'nexus';

/** One step up in the database's shape. The browser applies all of it, or none. */
export type Upgrade = (db: IDBDatabase, tx: IDBTransaction) => void;

/** Version n is `UPGRADES[n - 1]`. Append only: a released step never changes. */
export const UPGRADES: readonly Upgrade[] = [
  (db) => {
    db.createObjectStore('owner');
    const runs = db.createObjectStore('runs', { keyPath: 'runId' });
    runs.createIndex('submission', 'submissionId', { unique: true });
    runs.createIndex('created', 'created', { unique: true });
    db.createObjectStore('journal', { keyPath: ['runId', 'seq'] });
    db.createObjectStore('rejected', { autoIncrement: true });
    db.createObjectStore('audit', { keyPath: 'seq', autoIncrement: true });
    db.createObjectStore('settings');
    db.createObjectStore('workflows', { keyPath: ['id', 'version'] });
    db.createObjectStore('importedRuns', { keyPath: 'runId' });
    db.createObjectStore('files', { keyPath: 'opId' });
  },
  // 2: workflows being edited (Gate 3a Phase 3).
  (db) => {
    db.createObjectStore('drafts', { keyPath: 'id' });
  },
];
export const LATEST_SCHEMA = UPGRADES.length;

/** A file a workflow made, kept here until the user has saved it (D-038). */
export interface OfferedFile {
  readonly opId: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly offered: string;
}

/** A workflow being edited. It may be unfinished; only a saved version can run. */
export interface Draft {
  readonly id: string;
  readonly definition: Readonly<Record<string, unknown>>;
  /** When it last changed (ISO time). */
  readonly updated: string;
}

export interface RejectedWrite {
  readonly generation: number;
  readonly current: number;
  readonly what: string;
  readonly at: string;
}

export interface IndexedDbStoreOptions {
  readonly name?: string;
  /** Who is taking ownership, for the owner record. */
  readonly owner: string;
  /**
   * Opens for reading only: ownership isn't taken, and every write is
   * refused. For a second window (Gate 3a plan §4.2).
   */
  readonly readOnly?: boolean;
  readonly nearlyFullBytes?: number;
  readonly reserveBytes?: number;
  /** Replaces the browser's estimate, for tests. */
  readonly freeBytes?: () => number | undefined;
  /** Called when the browser, or a newer NEXUS, closes the store. Open it again to go on. */
  readonly onLost?: () => void;
  /** Test-only: the upgrade steps to use. */
  readonly upgrades?: readonly Upgrade[];
}

export interface IndexedDbStore<E extends StoredEvent = StoredEvent>
  extends RunStore<E>, DataStore<E> {
  readonly readOnly: boolean;
  /** Writes refused because this store was no longer the owner (D-056: they are recorded). */
  rejectedWrites(): Promise<RejectedWrite[]>;
  putDraft(draft: Draft): Promise<void>;
  getDraft(id: string): Promise<Draft | undefined>;
  listDrafts(): Promise<Draft[]>;
  deleteDraft(id: string): Promise<void>;
  putFile(file: OfferedFile): Promise<void>;
  getFile(opId: string): Promise<OfferedFile | undefined>;
  listFiles(): Promise<OfferedFile[]>;
  deleteFile(opId: string): Promise<void>;
}

type DraftRow = Omit<Draft, 'definition'> & { readonly definition: string };
const toDraft = (row: DraftRow): Draft => ({
  ...row,
  definition: JSON.parse(row.definition) as Draft['definition'],
});

const nameOf = (error: unknown) => (error as { name?: string } | null)?.name ?? '';

/** iOS can drop an app's database connection while it is in the background. */
const isLost = (error: unknown) =>
  nameOf(error) === 'InvalidStateError' ||
  (nameOf(error) === 'UnknownError' &&
    /connection|server lost/i.test((error as { message?: string }).message ?? ''));

/**
 * Safari reported a full store as `UnknownError` while its quota said there
 * was plenty of room (G1-2), so that counts as possibly full.
 */
function translate(error: unknown, what: string): StorageError {
  if (error instanceof StorageError) return error;
  const name = nameOf(error);
  if (isLost(error))
    return new StorageError('IO', `The browser closed the store: ${what} wasn’t saved.`, error);
  if (name === 'QuotaExceededError')
    return new StorageError('STORAGE_FULL', `Storage is full: ${what} couldn’t be saved.`, error);
  if (name === 'UnknownError')
    return new StorageError(
      'STORAGE_FULL',
      `${what} couldn’t be saved. Storage may be full.`,
      error,
    );
  return new StorageError(
    'IO',
    `${what} couldn’t be saved: ${String((error as Error | null)?.message ?? error)}`,
    error,
  );
}

const result = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The request failed.'));
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException('The write was undone.', 'AbortError'));
  });

function connect(name: string, upgrades: readonly Upgrade[]): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, upgrades.length);
    let failure: unknown;
    request.onupgradeneeded = (event) => {
      const tx = request.transaction as IDBTransaction;
      try {
        for (const upgrade of upgrades.slice(event.oldVersion)) upgrade(request.result, tx);
      } catch (error) {
        failure = error;
        tx.abort(); // The browser puts back the version that was there.
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      const error = failure ?? request.error;
      reject(
        new StorageError(
          'IO',
          nameOf(error) === 'VersionError'
            ? 'This data was written by a newer NEXUS. Close NEXUS and open it again to update. Nothing was changed.'
            : `NEXUS couldn’t open its data; it was left as it was: ${String((error as Error | null)?.message ?? error)}`,
          error,
        ),
      );
    };
  });
}

/**
 * Opens (or creates) the store and takes ownership: the owner generation goes
 * up by one, durably. Hold the window lock first; the generation is what stops
 * a stale window if that lock is ever lost (D-056).
 */
export async function openIndexedDbStore<E extends StoredEvent = StoredEvent>(
  options: IndexedDbStoreOptions,
): Promise<IndexedDbStore<E>> {
  const readOnly = options.readOnly ?? false;
  const db = await connect(options.name ?? DATABASE_NAME, options.upgrades ?? UPGRADES);
  let closed = false;
  let generation = 0;
  /**
   * Set by a write that failed for lack of room. Only the test write in
   * `health` clears it: a small write can still fit when the next won't.
   */
  let full = false;
  const shut = () => {
    closed = true;
    db.close();
  };
  const lost = () => {
    if (closed) return;
    shut();
    options.onLost?.();
  };
  // A newer version in another window needs this one out of the way.
  db.onversionchange = lost;
  db.onclose = lost;

  const isOpen = () => {
    if (closed) throw new StorageError('IO', 'The store is closed.');
  };

  async function readFrom<T>(
    stores: string | string[],
    body: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    isOpen();
    try {
      return await body(db.transaction(stores, 'readonly'));
    } catch (error) {
      if (error instanceof StorageError) throw error;
      if (isLost(error)) lost();
      throw new StorageError('IO', `NEXUS couldn’t read its data: ${String(error)}`, error);
    }
  }

  /** One durable write transaction. Resolves only once the browser says it is complete. */
  async function transact<T>(
    what: string,
    stores: readonly string[],
    body: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    isOpen();
    let tx: IDBTransaction | undefined;
    let done: Promise<void> | undefined;
    try {
      tx = db.transaction([...stores], 'readwrite', { durability: 'strict' });
      done = finished(tx);
      done.catch(() => undefined); // Handled below; `body` may fail first.
      const value = await body(tx);
      await done;
      return value;
    } catch (error) {
      try {
        tx?.abort();
      } catch {
        // Already finished or undone.
      }
      await done?.catch(() => undefined);
      // When a request fails with the transaction, the transaction knows why.
      const why = nameOf(error) === 'AbortError' && tx?.error ? tx.error : error;
      const translated = translate(why, what);
      if (translated.code === 'STORAGE_FULL') full = true;
      if (isLost(why)) lost();
      throw translated;
    }
  }

  /** A write transaction that first checks this window still owns the data (D-056). */
  async function fenced<T>(
    what: string,
    stores: readonly string[],
    body: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    if (readOnly)
      throw new StorageError('BUSY', 'NEXUS is open in another window; this one only reads.');
    let current = generation;
    try {
      return await transact(what, ['owner', ...stores], async (tx) => {
        const owner = (await result(tx.objectStore('owner').get(1))) as { generation: number };
        current = owner.generation;
        if (current !== generation)
          throw new StorageError(
            'STALE_OWNER',
            `Another NEXUS window took over this data (generation ${current}; this one is ${generation}). This window stops.`,
          );
        return body(tx);
      });
    } catch (error) {
      if (error instanceof StorageError && error.code === 'STALE_OWNER') {
        // The refusal itself is recorded (D-056). It must not hide the refusal.
        const row: RejectedWrite = { generation, current, what, at: new Date().toISOString() };
        await transact('a refused write', ['rejected'], (tx) =>
          result(tx.objectStore('rejected').add(row)),
        ).catch(() => undefined);
      }
      throw error;
    }
  }

  const journalOf = (runId: string) => IDBKeyRange.bound([runId, 0], [runId, Infinity]);

  async function appendRows(tx: IDBTransaction, runId: string, texts: readonly string[]) {
    const journal = tx.objectStore('journal');
    const last = await result(journal.openKeyCursor(journalOf(runId), 'prev'));
    let seq = last ? (last.key as [string, number])[1] : 0;
    for (const event of texts) void journal.add({ runId, seq: ++seq, gen: generation, event });
  }

  async function apply(tx: IDBTransaction, change: DataWrite): Promise<void> {
    switch (change.op) {
      case 'setSetting':
        tx.objectStore('settings').put(change.value, change.key);
        return;
      case 'audit':
        tx.objectStore('audit').add({
          at: new Date().toISOString(),
          type: change.type,
          detail: JSON.stringify(change.detail),
        });
        return;
      case 'putWorkflow':
        tx.objectStore('workflows').add({
          ...change.record,
          definition: JSON.stringify(change.record.definition),
        });
        return;
      case 'setWorkflowEnabled': {
        const store = tx.objectStore('workflows');
        const row = (await result(store.get([change.id, change.version]))) as object | undefined;
        if (!row)
          throw new StorageError('IO', `No workflow ${change.id} version ${change.version}.`);
        store.put({ ...row, enabled: change.enabled });
        return;
      }
      case 'deleteWorkflow':
        tx.objectStore('workflows').delete([change.id, change.version]);
        return;
      case 'putImportedRun':
        tx.objectStore('importedRuns').add({
          ...change.run,
          events: JSON.stringify(change.run.events),
        });
        return;
      case 'deleteImportedRun':
        tx.objectStore('importedRuns').delete(change.runId);
        return;
      case 'deleteRun': {
        // Files the run made that are still waiting here go with it.
        const rows = (await result(tx.objectStore('journal').getAll(journalOf(change.runId)))) as {
          event: string;
        }[];
        for (const row of rows) {
          const event = JSON.parse(row.event) as { type: string; opId?: string };
          if (event.type === 'op.prepared' && event.opId)
            tx.objectStore('files').delete(event.opId);
        }
        tx.objectStore('journal').delete(journalOf(change.runId));
        tx.objectStore('runs').delete(change.runId);
        return;
      }
    }
  }

  try {
    if (readOnly) {
      const owner = (await readFrom('owner', (tx) => result(tx.objectStore('owner').get(1)))) as
        { generation: number } | undefined;
      generation = owner?.generation ?? 0;
    } else {
      generation = await transact('taking ownership', ['owner'], async (tx) => {
        const store = tx.objectStore('owner');
        const current = (await result(store.get(1))) as { generation: number } | undefined;
        const next = (current?.generation ?? 0) + 1;
        store.put({ generation: next, name: options.owner, at: new Date().toISOString() }, 1);
        return next;
      });
    }
  } catch (error) {
    shut();
    throw error;
  }

  return {
    kind: 'indexeddb',
    generation,
    readOnly,
    async createRun(runId, submissionId, events) {
      const texts = events.map((e) => JSON.stringify(e));
      return fenced('a new run', ['runs', 'journal'], async (tx) => {
        const runs = tx.objectStore('runs');
        const existing = (await result(runs.index('submission').get(submissionId))) as
          { runId: string } | undefined;
        if (existing) return { runId: existing.runId, created: false };
        const last = await result(runs.index('created').openKeyCursor(null, 'prev'));
        void runs.add({ runId, submissionId, created: last ? (last.key as number) + 1 : 1 });
        await appendRows(tx, runId, texts);
        return { runId, created: true };
      });
    },
    async append(runId, events) {
      const what = events.map((e) => e.type).join(', ');
      let texts: string[];
      try {
        texts = events.map((e) => JSON.stringify(e));
      } catch (error) {
        throw translate(error, what);
      }
      await fenced(what, ['runs', 'journal'], async (tx) => {
        if ((await result(tx.objectStore('runs').getKey(runId))) === undefined)
          throw new StorageError('IO', `No run ${runId}.`);
        await appendRows(tx, runId, texts);
      });
    },
    read: (runId) =>
      readFrom('journal', async (tx) => {
        const rows = (await result(tx.objectStore('journal').getAll(journalOf(runId)))) as {
          event: string;
        }[];
        return rows.map((r) => JSON.parse(r.event) as E);
      }),
    listRuns: () =>
      readFrom('runs', async (tx) => {
        const rows = (await result(tx.objectStore('runs').index('created').getAll())) as {
          runId: string;
        }[];
        return rows.map((r) => r.runId);
      }),
    async checkOwner() {
      await fenced('check before dispatch', [], () => Promise.resolve());
    },
    async health(): Promise<StorageHealth> {
      let free: number | undefined;
      try {
        if (options.freeBytes) free = options.freeBytes();
        else {
          const { quota, usage } = await navigator.storage.estimate();
          free = quota === undefined || usage === undefined ? undefined : quota - usage;
        }
      } catch {
        free = undefined;
      }
      const nearlyFull = options.nearlyFullBytes ?? DEFAULT_NEARLY_FULL_BYTES;
      const reserve = options.reserveBytes ?? DEFAULT_RESERVE_BYTES;
      const health = healthFrom(free, nearlyFull, reserve);
      if (!health.ok || !full || readOnly) return health;
      // The estimate says there is room, but the last write failed for lack of
      // it (Gate 3a plan F4). Believe a real write, not the estimate.
      try {
        await fenced('a test of the free space', ['settings'], async (tx) => {
          const store = tx.objectStore('settings');
          await result(store.put('x'.repeat(256 * 1024), 'storage.probe'));
          store.delete('storage.probe');
        });
        full = false;
        return health;
      } catch {
        // No free space reported: the browser's figure is known to be wrong here.
        return {
          ok: false,
          nearlyFullBytes: nearlyFull,
          reserveBytes: reserve,
          reason: 'Storage is full.',
        };
      }
    },
    rejectedWrites: () =>
      readFrom(
        'rejected',
        (tx) => result(tx.objectStore('rejected').getAll()) as Promise<RejectedWrite[]>,
      ),
    getSetting: (key) =>
      readFrom(
        'settings',
        (tx) => result(tx.objectStore('settings').get(key)) as Promise<string | undefined>,
      ),
    auditLog: () =>
      readFrom('audit', async (tx) => {
        const rows = (await result(tx.objectStore('audit').getAll())) as (Omit<
          AuditEntry,
          'detail'
        > & { detail: string })[];
        return rows.map((r) => ({
          ...r,
          detail: JSON.parse(r.detail) as Record<string, unknown>,
        }));
      }),
    listWorkflows: () =>
      readFrom('workflows', async (tx) => {
        const rows = (await result(tx.objectStore('workflows').getAll())) as (Omit<
          WorkflowRecord,
          'definition'
        > & { definition: string })[];
        return rows.map((r) => ({ ...r, definition: JSON.parse(r.definition) as unknown }));
      }),
    listImportedRuns: () =>
      readFrom('importedRuns', async (tx) => {
        const rows = (await result(tx.objectStore('importedRuns').getAll())) as (Omit<
          ImportedRun,
          'events'
        > & { events: string })[];
        return rows.map((r) => ({ ...r, events: JSON.parse(r.events) as unknown[] }));
      }),
    async write(what, changes) {
      await fenced(
        what,
        ['runs', 'journal', 'audit', 'settings', 'workflows', 'importedRuns', 'files'],
        async (tx) => {
          for (const change of changes) await apply(tx, change);
        },
      );
    },
    deleteDiagnostics: (before) =>
      fenced('deleting diagnostics', ['rejected'], async (tx) => {
        const store = tx.objectStore('rejected');
        const keys = await result(store.getAllKeys());
        const rows = (await result(store.getAll())) as RejectedWrite[];
        const old = keys.filter((_key, i) => (rows[i]?.at ?? '') < before);
        for (const key of old) store.delete(key);
        return old.length;
      }),
    notReached: (what) => [
      'copies made earlier: export packages',
      ...(what === 'run' ? ['files from the run that you saved: they are yours'] : []),
      'copies kept outside NEXUS: device backups',
      'traces the browser or the device may keep for a while; NEXUS can’t reach those',
    ],
    async putDraft(draft) {
      const row = { ...draft, definition: JSON.stringify(draft.definition) };
      await fenced('a change to a workflow', ['drafts'], (tx) =>
        result(tx.objectStore('drafts').put(row)),
      );
    },
    getDraft: (id) =>
      readFrom('drafts', async (tx) => {
        const row = (await result(tx.objectStore('drafts').get(id))) as DraftRow | undefined;
        return row && toDraft(row);
      }),
    listDrafts: () =>
      readFrom('drafts', async (tx) =>
        ((await result(tx.objectStore('drafts').getAll())) as DraftRow[]).map(toDraft),
      ),
    async deleteDraft(id) {
      await fenced('deleting a draft', ['drafts'], (tx) =>
        result(tx.objectStore('drafts').delete(id)),
      );
    },
    async putFile(file) {
      await fenced(`offering ${file.filename}`, ['files'], (tx) =>
        result(tx.objectStore('files').put(file)),
      );
    },
    getFile: (opId) =>
      readFrom(
        'files',
        (tx) => result(tx.objectStore('files').get(opId)) as Promise<OfferedFile | undefined>,
      ),
    listFiles: () =>
      readFrom('files', (tx) => result(tx.objectStore('files').getAll()) as Promise<OfferedFile[]>),
    async deleteFile(opId) {
      await fenced('removing a saved file', ['files'], (tx) =>
        result(tx.objectStore('files').delete(opId)),
      );
    },
    close() {
      if (!closed) shut();
      return Promise.resolve();
    },
  };
}
