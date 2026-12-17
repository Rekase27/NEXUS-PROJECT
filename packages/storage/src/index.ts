/**
 * @nexus/storage: the storage-adapter contract and the in-memory adapter
 * (platform-neutral). The SQLite adapter and the process lock are Node-only,
 * at `@nexus/storage/node`.
 */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/storage',
  phase: 4,
  purpose: 'Storage-adapter contract and adapters',
  platformNeutral: false,
};

export {
  DEFAULT_NEARLY_FULL_BYTES,
  DEFAULT_RESERVE_BYTES,
  healthFrom,
  StorageError,
} from './contract.js';
export type { RunStore, StorageErrorCode, StorageHealth, StoredEvent } from './contract.js';
export { createMemoryStore } from './memory.js';
export type { MemoryStoreOptions } from './memory.js';
