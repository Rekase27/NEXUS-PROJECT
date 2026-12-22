/**
 * @nexus/storage: the storage-adapter contract and the in-memory adapter
 * (platform-neutral). The SQLite adapter and the process lock are Node-only,
 * at `@nexus/storage/node`; the app's IndexedDB adapter is browser-only, at
 * `@nexus/storage/browser`.
 */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/storage',
  phase: 5,
  purpose: 'Storage-adapter contract, adapters, migrations and the export package',
  platformNeutral: false,
};

export {
  DEFAULT_NEARLY_FULL_BYTES,
  DEFAULT_RESERVE_BYTES,
  healthFrom,
  StorageError,
} from './contract.js';
export type {
  AuditEntry,
  DataStore,
  DataWrite,
  ImportedRun,
  Maybe,
  RunStore,
  StorageErrorCode,
  StorageHealth,
  StoredEvent,
  WorkflowRecord,
} from './contract.js';
export { createMemoryStore } from './memory.js';
export type { MemoryStoreOptions } from './memory.js';
export {
  buildPackage,
  EXCLUDED_FROM_EXPORT,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  findSecret,
  MAX_PACKAGE_BYTES,
  readPackage,
} from './package.js';
export type {
  ExportContent,
  ExportManifest,
  ExportPart,
  ExportRun,
  ExportWorkflow,
  PackageRefusal,
  ReadPackageResult,
} from './package.js';
