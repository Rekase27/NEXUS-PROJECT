/**
 * The run store is the storage-adapter contract (`@nexus/storage`), holding
 * the engine's journal events.
 */
import {
  createMemoryStore as createStorageMemoryStore,
  type MemoryStoreOptions,
  type RunStore as StorageRunStore,
} from '@nexus/storage';
import type { RunEvent } from './journal.js';

export type RunStore = StorageRunStore<RunEvent>;

/** An in-memory run store, for tests and short-lived hosts. */
export function createMemoryStore(options: MemoryStoreOptions = {}): RunStore {
  return createStorageMemoryStore<RunEvent>(options);
}
