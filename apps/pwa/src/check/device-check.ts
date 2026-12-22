/**
 * The device check: the same tests CI runs, on this device's own browser and
 * storage, with made-up data in a separate database. It never touches the
 * user's data and sends nothing anywhere.
 */
import type { RunEvent, RunStore } from '@nexus/engine';
import { StorageError } from '@nexus/storage';
import { openIndexedDbStore, UPGRADES } from '@nexus/storage/browser';
import { runFaultMatrix, runStorageConformance } from '@nexus/testing';

const PREFIX = 'nexus-check';
/** Stays between checks, to see whether the device keeps data over days (D-071). */
const KEPT = `${PREFIX}-kept`;

export interface CheckResult {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface DeviceReport {
  readonly at: string;
  readonly browser: string;
  readonly installed: boolean;
  readonly persistent: boolean;
  readonly results: readonly CheckResult[];
}

const remove = (name: string) =>
  new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });

export async function runDeviceCheck(options: {
  installed: boolean;
  onStep?: (name: string) => void;
}): Promise<DeviceReport> {
  const results: CheckResult[] = [];
  const names = new Map<RunStore, string>();
  let count = 0;
  const open = async (): Promise<RunStore> => {
    const name = `${PREFIX}-${Date.now()}-${count++}`;
    const store = await openIndexedDbStore<RunEvent>({ name, owner: 'check' });
    names.set(store, name);
    return store;
  };
  const reopen = async (store: RunStore): Promise<RunStore> => {
    const name = names.get(store) as string;
    await store.close();
    const next = await openIndexedDbStore<RunEvent>({ name, owner: 'check again' });
    names.set(next, name);
    return next;
  };
  const check = async (name: string, body: () => Promise<[pass: boolean, detail: string]>) => {
    options.onStep?.(name);
    try {
      const [pass, detail] = await body();
      results.push({ name, pass, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: String(error) });
    }
  };

  await check('Data kept from an earlier check', async () => {
    const store = await openIndexedDbStore<RunEvent>({ name: KEPT, owner: 'check' });
    const first = await store.getSetting('first');
    if (!first)
      await store.write('the first check', [
        { op: 'setSetting', key: 'first', value: new Date().toISOString() },
      ]);
    await store.close();
    return first
      ? [true, `Still here from ${first}`]
      : [true, 'First check here. Come back in 2 to 3 days to see whether it is kept.'];
  });

  await check('Saving and reading', async () => {
    const r = await runStorageConformance({ name: 'indexeddb', open, reopen });
    const bad = r.filter((c) => !c.pass).map((c) => `${c.name}: ${c.detail ?? ''}`);
    return [bad.length === 0, bad.join('; ') || `${r.length} of ${r.length}`];
  });

  await check('Interrupted runs', async () => {
    const r = await runFaultMatrix({
      name: 'indexeddb',
      open,
      restart: reopen,
      close: (s) => s.close(),
    });
    const bad = r.filter((c) => !c.pass).map((c) => `${c.name}: ${c.failures.join(', ')}`);
    return [bad.length === 0, bad.join('; ') || `${r.length} of ${r.length}`];
  });

  await check('Only one owner can save', async () => {
    const name = `${PREFIX}-${Date.now()}-owner`;
    const first = await openIndexedDbStore<RunEvent>({ name, owner: 'first' });
    await first.write('before', [{ op: 'setSetting', key: 'by', value: 'first' }]);
    const second = await openIndexedDbStore<RunEvent>({ name, owner: 'second' });
    let code = 'accepted';
    try {
      await first.write('after', [{ op: 'setSetting', key: 'by', value: 'stale' }]);
    } catch (error) {
      code = error instanceof StorageError ? error.code : String(error);
    }
    const by = await second.getSetting('by');
    const recorded = (await second.rejectedWrites()).length;
    await first.close();
    await second.close();
    await remove(name);
    return [
      code === 'STALE_OWNER' && by === 'first' && recorded === 1,
      code === 'STALE_OWNER' ? 'the older window was refused' : code,
    ];
  });

  await check('A failed upgrade loses nothing', async () => {
    const name = `${PREFIX}-${Date.now()}-upgrade`;
    const old = await openIndexedDbStore<RunEvent>({ name, owner: 'old' });
    await old.write('before', [{ op: 'setSetting', key: 'kept', value: 'yes' }]);
    await old.close();
    let refused = false;
    try {
      const upgrades = [
        ...UPGRADES,
        (db: IDBDatabase) => {
          db.deleteObjectStore('settings');
          throw new Error('interrupted');
        },
      ];
      await openIndexedDbStore({ name, owner: 'new', upgrades });
    } catch {
      refused = true;
    }
    const again = await openIndexedDbStore<RunEvent>({ name, owner: 'old' });
    const kept = await again.getSetting('kept');
    await again.close();
    await remove(name);
    return [refused && kept === 'yes', kept === 'yes' ? 'the data is as it was' : 'data was lost'];
  });

  for (const name of new Set(names.values())) await remove(name);
  return {
    at: new Date().toISOString(),
    browser: navigator.userAgent,
    installed: options.installed,
    persistent: (await navigator.storage.persisted?.()) ?? false,
    results,
  };
}

export const reportText = (r: DeviceReport): string =>
  [
    `NEXUS device check, version ${__APP_VERSION__}`,
    r.at,
    r.browser,
    `On the Home Screen: ${r.installed ? 'yes' : 'no'}`,
    `Storage marked persistent: ${r.persistent ? 'yes' : 'no'}`,
    ...r.results.map((x) => `${x.pass ? 'PASS' : 'FAIL'} ${x.name}: ${x.detail}`),
  ].join('\n');
