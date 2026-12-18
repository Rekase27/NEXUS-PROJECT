import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RunEvent, RunStore } from '@nexus/engine';
import { DEFAULT_NEARLY_FULL_BYTES, DEFAULT_RESERVE_BYTES } from '@nexus/storage';
import { openSqliteStore, type SqliteStore } from '@nexus/storage/node';
import { matrixCases, runFaultMatrix, runStorageConformance } from '@nexus/testing';
import { copyToFolder, DESTINATIONS, storagePrompt } from '../src/storage.js';

const dirs: string[] = [];
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), 'nexus-store-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const where = new Map<RunStore, string>();
const open = (dir = fresh()) => {
  const store = openSqliteStore<RunEvent>({ dir, owner: 'test' });
  where.set(store, dir);
  return store;
};
const reopen = async (store: RunStore) => {
  const dir = where.get(store)!;
  await store.close();
  return open(dir);
};

describe('the SQLite store', () => {
  it('passes the storage conformance suite, across restarts', async () => {
    const at = new Map<unknown, string>();
    const plain = (dir = fresh()) => {
      const store = openSqliteStore({ dir, owner: 'test' });
      at.set(store, dir);
      return store;
    };
    const checks = await runStorageConformance({
      name: 'sqlite',
      open: async () => plain(),
      reopen: async (store) => {
        await store.close();
        return plain(at.get(store));
      },
    });
    expect(checks.filter((c) => !c.pass)).toEqual([]);
    expect(checks.map((c) => c.name)).toContain('keeps every run and event across a restart');
  });

  it('takes a new owner generation each time it is opened', async () => {
    const dir = fresh();
    const a = open(dir);
    expect(a.generation).toBe(1);
    await a.close();
    const b = open(dir);
    expect(b.generation).toBe(2);
    await b.close();
  });
});

describe('the interruption matrix, on SQLite (testing standards §5.1)', () => {
  it('recovers from a crash and a failed write at every fault point, across a reopen', async () => {
    const results = await runFaultMatrix({
      name: 'sqlite',
      open: async () => open(),
      restart: async (s) => reopen(s),
      close: (s) => s.close(),
    });
    expect(results).toHaveLength(matrixCases().length);
    expect(
      results.filter((r) => !r.pass).map((r) => `${r.name}: ${r.failures.join('; ')}`),
    ).toEqual([]);
  }, 60_000);
});

describe('storage full (OQ-10, D-073)', () => {
  it('is healthy with room, and asks the user to move data when nearly full', async () => {
    let free = 10 * 1024 * 1024 * 1024;
    const store = openSqliteStore({ dir: fresh(), owner: 't', freeBytes: () => free });
    expect((await store.health()).ok).toBe(true);
    expect(storagePrompt(await store.health())).toBeUndefined();
    free = DEFAULT_NEARLY_FULL_BYTES - 1;
    const low = await store.health();
    expect(low.ok).toBe(false);
    expect(storagePrompt(low)?.title).toBe('Storage is nearly full');
    free = DEFAULT_RESERVE_BYTES - 1;
    const prompt = storagePrompt(await store.health())!;
    expect(prompt.title).toBe('Storage is full');
    expect(prompt.body).toMatch(/Nothing was deleted/);
    expect(prompt.destinations.map((d) => [d.id, d.available])).toEqual([
      ['local-folder', true],
      ['icloud-drive', false],
      ['google', false],
      ['own-server', false],
    ]);
    expect(DESTINATIONS).toBe(prompt.destinations);
    await store.close();
  });

  it('copies the data to another folder, checks the copy, and deletes nothing', async () => {
    const store: SqliteStore = openSqliteStore({ dir: fresh(), owner: 't' });
    await store.createRun('run_1', 'sub_1', [{ type: 'run.created' }]);
    await store.append('run_1', [{ type: 'x' }, { type: 'y' }]);
    const target = join(fresh(), 'backup');
    const copy = await copyToFolder(store, target);
    expect(copy).toMatchObject({ runs: 1, events: 3 });
    expect(copy.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await store.read('run_1')).toHaveLength(3);
    // The copy opens as a store with the same journal.
    const copied = openSqliteStore({ dir: target, owner: 'check' });
    expect(await copied.read('run_1')).toEqual(await store.read('run_1'));
    await copied.close();
    // An existing copy is never overwritten.
    await expect(copyToFolder(store, target)).rejects.toThrow(/won’t overwrite/);
    await store.close();
  });
});
