/** The in-memory store: for tests and for the engine before a durable store exists. */
import {
  healthFrom,
  StorageError,
  type RunStore,
  type StorageHealth,
  type StoredEvent,
} from './contract.js';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export interface MemoryStoreOptions {
  /** Pretend free space, to test storage-full behaviour. */
  readonly freeBytes?: () => number | undefined;
}

export function createMemoryStore<E extends StoredEvent = StoredEvent>(
  options: MemoryStoreOptions = {},
): RunStore<E> {
  const runs = new Map<string, E[]>();
  const bySubmission = new Map<string, string>();
  let closed = false;
  const open = () => {
    if (closed) throw new StorageError('IO', 'The store is closed.');
  };
  return {
    kind: 'memory',
    generation: 0,
    createRun(runId, submissionId, events) {
      open();
      const existing = bySubmission.get(submissionId);
      if (existing !== undefined) return Promise.resolve({ runId: existing, created: false });
      if (runs.has(runId))
        return Promise.reject(new StorageError('IO', `Run ${runId} already exists.`));
      bySubmission.set(submissionId, runId);
      runs.set(runId, copy([...events]));
      return Promise.resolve({ runId, created: true });
    },
    append(runId, events) {
      open();
      const journal = runs.get(runId);
      if (!journal) return Promise.reject(new StorageError('IO', `No run ${runId}.`));
      journal.push(...copy([...events]));
      return Promise.resolve();
    },
    read(runId) {
      open();
      return Promise.resolve(copy(runs.get(runId) ?? []));
    },
    listRuns() {
      open();
      return Promise.resolve([...runs.keys()]);
    },
    checkOwner() {
      return Promise.resolve();
    },
    health(): Promise<StorageHealth> {
      return Promise.resolve(healthFrom(options.freeBytes?.()));
    },
    close() {
      closed = true;
      return Promise.resolve();
    },
  };
}
