/**
 * The worker runtime: one owner per data folder (D-056), the SQLite store
 * (D-057) and the engine, with recovery on startup (execution spec §11.1).
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import {
  createEngine,
  type Adapters,
  type Clock,
  type Engine,
  type EngineOptions,
  type IdSource,
  type RunEvent,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import {
  acquireStoreLock,
  openSqliteStore,
  type LockOptions,
  type SqliteStore,
  type StoreLock,
} from '@nexus/storage/node';

/** What the worker can do (connector spec §5). Outbound HTTP comes with Phase 5's network protections. */
export const WORKER_CAPABILITIES = ['network.outbound', 'files.write.folder'] as const;

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timer(ms) {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const promise = new Promise<void>((resolve) => {
      handle = setTimeout(resolve, ms);
    });
    return { promise, cancel: () => clearTimeout(handle) };
  },
};

/** Proposed (the ID format is Open, execution spec §5): a kind prefix and a random UUID. */
export const randomIds: IdSource = { next: (kind) => `${kind}_${randomUUID()}` };

export interface RuntimeOptions {
  /** The data folder: the store and its lock. */
  readonly dataDir: string;
  /** Who is taking ownership, for the owner record. */
  readonly owner?: string;
  readonly adapters?: Omit<Adapters, 'clock'>;
  readonly capabilities?: readonly string[];
  readonly clock?: Clock;
  readonly ids?: IdSource;
  readonly lock?: LockOptions;
  /** Test-only, passed to the store and the engine. */
  readonly freeBytes?: () => number | undefined;
  readonly faultHook?: EngineOptions['faultHook'];
  /** Test-only: open without the process lock, to test fencing when the lock is lost (G1-5). */
  readonly withoutLock?: boolean;
}

export interface Runtime {
  readonly store: SqliteStore<RunEvent>;
  readonly engine: Engine;
  readonly generation: number;
  /** Runs that need the user after startup: interrupted, paused or waiting. */
  readonly found: { runId: string; from: string }[];
  close(): Promise<void>;
}

/**
 * Takes the data folder's lock, opens the store (a new owner generation) and
 * runs startup recovery. Throws `StorageError` `BUSY` if another live worker
 * holds the folder.
 */
export async function openRuntime(options: RuntimeOptions): Promise<Runtime> {
  mkdirSync(options.dataDir, { recursive: true });
  const lock: StoreLock | undefined = options.withoutLock
    ? undefined
    : acquireStoreLock(options.dataDir, options.lock);
  let store: SqliteStore<RunEvent>;
  try {
    store = openSqliteStore<RunEvent>({
      dir: options.dataDir,
      owner: options.owner ?? `worker pid ${process.pid}`,
      ...(options.freeBytes ? { freeBytes: options.freeBytes } : {}),
    });
  } catch (error) {
    lock?.release();
    throw error;
  }
  const engine = createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: options.capabilities ?? WORKER_CAPABILITIES,
    adapters: options.adapters ?? {},
    clock: options.clock ?? systemClock,
    ids: options.ids ?? randomIds,
    ...(options.faultHook ? { faultHook: options.faultHook } : {}),
  });
  let found: { runId: string; from: string }[];
  try {
    found = await engine.startup();
  } catch (error) {
    await store.close();
    lock?.release();
    throw error;
  }
  return {
    store,
    engine,
    generation: store.generation,
    found,
    async close() {
      await store.close();
      lock?.release();
    },
  };
}
