/** @nexus/storage/browser: the app's IndexedDB store (browser only). */
export { DATABASE_NAME, LATEST_SCHEMA, openIndexedDbStore, UPGRADES } from './indexeddb.js';
export type {
  Draft,
  IndexedDbStore,
  IndexedDbStoreOptions,
  OfferedFile,
  RejectedWrite,
  Upgrade,
} from './indexeddb.js';
