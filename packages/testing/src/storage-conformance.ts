/**
 * The storage-adapter conformance suite (database spec §4; testing standards
 * §4.4). Every store, in memory, SQLite or IndexedDB, must pass it. It runs
 * unchanged in Node and in browsers.
 */
import { StorageError, type RunStore, type StoredEvent } from '@nexus/storage';

export interface StoreFactory {
  readonly name: string;
  /** A new, empty store. */
  open(): Promise<RunStore>;
  /**
   * Closes the store and opens the same data again, as a restart would.
   * Absent where the store keeps nothing (then durability isn't checked).
   */
  reopen?(store: RunStore): Promise<RunStore>;
}

export interface StorageCheck {
  readonly name: string;
  readonly pass: boolean;
  readonly detail?: string;
}

type Ev = StoredEvent & { readonly n?: number; readonly bad?: unknown };

const ev = (type: string, n?: number): Ev => ({ type, ...(n === undefined ? {} : { n }) });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function runStorageConformance(factory: StoreFactory): Promise<StorageCheck[]> {
  const checks: StorageCheck[] = [];
  const check = async (name: string, body: () => Promise<string | undefined>) => {
    try {
      const problem = await body();
      checks.push(problem ? { name, pass: false, detail: problem } : { name, pass: true });
    } catch (error) {
      checks.push({ name, pass: false, detail: `threw: ${String(error)}` });
    }
  };

  await check('creates a run and reads its events back in order', async () => {
    const store = await factory.open();
    const r = await store.createRun('run_a', 'sub_a', [ev('run.created')]);
    await store.append('run_a', [ev('x', 1), ev('x', 2)]);
    await store.append('run_a', [ev('x', 3)]);
    const events = await store.read('run_a');
    await store.close();
    if (!r.created || r.runId !== 'run_a') return `createRun said ${JSON.stringify(r)}`;
    if (!same(events, [ev('run.created'), ev('x', 1), ev('x', 2), ev('x', 3)]))
      return `read ${JSON.stringify(events)}`;
    return undefined;
  });

  await check(
    'a repeated submission ID returns the existing run and writes nothing (EX-14)',
    async () => {
      const store = await factory.open();
      await store.createRun('run_a', 'sub_same', [ev('run.created', 1)]);
      const again = await store.createRun('run_b', 'sub_same', [ev('run.created', 2)]);
      const runs = await store.listRuns();
      const events = await store.read('run_a');
      const other = await store.read('run_b');
      await store.close();
      if (again.created || again.runId !== 'run_a')
        return `second createRun said ${JSON.stringify(again)}`;
      if (!same(runs, ['run_a'])) return `runs: ${JSON.stringify(runs)}`;
      if (events.length !== 1 || other.length !== 0) return 'the second submission wrote events';
      return undefined;
    },
  );

  await check('an append is all or none', async () => {
    const store = await factory.open();
    await store.createRun('run_a', 'sub_a', [ev('run.created')]);
    let refused = false;
    try {
      // A BigInt can't be stored as JSON: the whole append must be refused.
      await store.append('run_a', [ev('x', 1), { type: 'x', bad: BigInt(1) } as Ev]);
    } catch {
      refused = true;
    }
    const events = await store.read('run_a');
    await store.close();
    if (!refused) return 'an event that can’t be stored was accepted';
    if (events.length !== 1) return `a refused append left ${events.length - 1} event(s)`;
    return undefined;
  });

  await check('appending to a run that doesn’t exist is refused with a StorageError', async () => {
    const store = await factory.open();
    let error: unknown;
    try {
      await store.append('run_missing', [ev('x')]);
    } catch (e) {
      error = e;
    }
    await store.close();
    return error instanceof StorageError ? undefined : `got ${String(error)}`;
  });

  await check('lists runs in creation order', async () => {
    const store = await factory.open();
    for (const id of ['run_c', 'run_a', 'run_b'])
      await store.createRun(id, `sub_${id}`, [ev('run.created')]);
    const runs = await store.listRuns();
    await store.close();
    return same(runs, ['run_c', 'run_a', 'run_b']) ? undefined : `runs: ${JSON.stringify(runs)}`;
  });

  await check('what read returns can’t change what is stored', async () => {
    const store = await factory.open();
    await store.createRun('run_a', 'sub_a', [ev('run.created', 1)]);
    const first = (await store.read('run_a')) as { n?: number }[];
    if (first[0]) first[0].n = 99;
    const second = await store.read('run_a');
    await store.close();
    return same(second, [ev('run.created', 1)]) ? undefined : 'a caller changed the stored journal';
  });

  await check('reports its health', async () => {
    const store = await factory.open();
    const h = await store.health();
    await store.close();
    if (typeof h.ok !== 'boolean') return 'health().ok is not a boolean';
    if (!(h.reserveBytes > 0 && h.nearlyFullBytes >= h.reserveBytes))
      return `thresholds ${JSON.stringify(h)}`;
    return undefined;
  });

  await check('a store that owns its data passes the owner check', async () => {
    const store = await factory.open();
    await store.checkOwner();
    await store.close();
    return undefined;
  });

  if (factory.reopen) {
    const reopen = factory.reopen;
    await check('keeps every run and event across a restart', async () => {
      const store = await factory.open();
      await store.createRun('run_a', 'sub_a', [ev('run.created')]);
      await store.append('run_a', [ev('x', 1)]);
      await store.createRun('run_b', 'sub_b', [ev('run.created')]);
      const again = await reopen(store);
      const runs = await again.listRuns();
      const events = await again.read('run_a');
      const dup = await again.createRun('run_z', 'sub_a', [ev('run.created')]);
      await again.close();
      if (!same(runs, ['run_a', 'run_b'])) return `runs after restart: ${JSON.stringify(runs)}`;
      if (!same(events, [ev('run.created'), ev('x', 1)]))
        return `events after restart: ${JSON.stringify(events)}`;
      if (dup.created) return 'the submission ID was forgotten across the restart';
      return undefined;
    });
  }
  return checks;
}
