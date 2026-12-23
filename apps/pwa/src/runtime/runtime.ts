/**
 * The app's runtime: one window that runs NEXUS, the IndexedDB store and the
 * engine, with recovery when the app reopens (execution spec §11.1).
 */
import { asPromises, dataRules, type AsPromises } from '@nexus/data';
import {
  createEngine,
  createRedactor,
  type Clock,
  type Engine,
  type HttpAdapter,
  type RunEvent,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import { DATABASE_NAME, openIndexedDbStore, type IndexedDbStore } from '@nexus/storage/browser';
import { APP_CAPABILITIES } from './capabilities.js';
import { offeredFiles } from './files.js';
import { browserHttp } from './http.js';
import { Changes, RunControl } from './run-control.js';
import { tryLock, whenUnlocked } from './window-lock.js';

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

export type Data = AsPromises<ReturnType<typeof dataRules>>;

/** The window that runs NEXUS. */
export interface OwnerRuntime {
  readonly role: 'owner';
  readonly store: IndexedDbStore<RunEvent>;
  readonly engine: Engine;
  readonly data: Data;
  readonly runs: RunControl;
  /** Runs that needed the user when this window opened: interrupted, paused or waiting. */
  readonly found: readonly { runId: string; from: string }[];
  /** Whether the browser agreed not to clear this data when the device runs low (C-112). */
  readonly persistent: boolean;
  close(): Promise<void>;
}

/** Any other window: it can look, and change nothing (Gate 3a plan §4.2). */
export interface ReaderRuntime {
  readonly role: 'reader';
  readonly store: IndexedDbStore<RunEvent>;
  /** Resolves when the other window has closed or let go. */
  whenFree(): Promise<void>;
  close(): Promise<void>;
}

export type AppRuntime = OwnerRuntime | ReaderRuntime;

export interface AppRuntimeOptions {
  readonly name?: string;
  /** Called when the browser closes the store underneath: open the runtime again. */
  readonly onLost?: () => void;
  /** Test seams. */
  readonly http?: HttpAdapter;
  readonly clock?: Clock;
  readonly freeBytes?: () => number | undefined;
}

/**
 * iOS can stop the app at any moment once the user leaves it. A step already
 * under way may finish; the next one waits for the user to come back.
 */
const pauseReason = () =>
  document.visibilityState === 'hidden'
    ? 'you left NEXUS, and it can’t keep running in the background here.'
    : undefined;

export async function openAppRuntime(options: AppRuntimeOptions = {}): Promise<AppRuntime> {
  const name = options.name ?? DATABASE_NAME;
  const lockName = `${name}.owner`;
  const lock = await tryLock(lockName);
  const settings = {
    name,
    ...(options.onLost ? { onLost: options.onLost } : {}),
    ...(options.freeBytes ? { freeBytes: options.freeBytes } : {}),
  };
  if (!lock) {
    const store = await openIndexedDbStore<RunEvent>({ ...settings, owner: '', readOnly: true });
    const stop = new AbortController();
    return {
      role: 'reader',
      store,
      whenFree: () => whenUnlocked(lockName, stop.signal),
      async close() {
        stop.abort();
        await store.close();
      },
    };
  }
  let store: IndexedDbStore<RunEvent> | undefined;
  try {
    store = await openIndexedDbStore<RunEvent>({ ...settings, owner: 'app window' });
    const opened = store;
    const redactor = createRedactor();
    const changed = new Changes();
    const engine = createEngine({
      store: changed.watch(opened),
      redactor,
      registry: defaultRegistry(),
      implementations: coreNodes,
      capabilities: APP_CAPABILITIES,
      adapters: { http: options.http ?? browserHttp(), files: offeredFiles(store) },
      clock: options.clock ?? systemClock,
      ids: { next: (kind) => `${kind}_${crypto.randomUUID()}` },
      pauseReason,
    });
    const data = asPromises(
      dataRules({ store, engine, redactor, ids: () => `pkg_${crypto.randomUUID()}` }),
    );
    const found = await engine.startup();
    // The user's retention settings, if any (D-073). The default deletes nothing.
    await data.applyRetention();
    const persistent = await navigator.storage.persist().catch(() => false);
    return {
      role: 'owner',
      store,
      engine,
      data,
      found,
      runs: new RunControl(engine, data, changed),
      persistent,
      async close() {
        await opened.close();
        lock.release();
      },
    };
  } catch (error) {
    await store?.close();
    lock.release();
    throw error;
  }
}
