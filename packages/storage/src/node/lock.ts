/**
 * The worker's process lock (D-056 part 1): an exclusive SQLite transaction
 * on a small lock file, held for the life of the process. The operating
 * system releases it when the process ends, however it ends.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { StorageError } from '../contract.js';
import { openDatabase, type Database } from './driver.js';

export const LOCK_FILE = 'store.lock';

export interface StoreLock {
  readonly dir: string;
  release(): void;
}

/**
 * Held locks live here for the life of the process. G1-5 finding F2: a lock
 * whose handle nothing refers to can be closed by garbage collection, which
 * silently releases it.
 */
const HELD = new Set<{ db: Database }>();

const holderFile = (dir: string) => join(dir, `${LOCK_FILE}.holder`);

/** Whether the holder file names a live process. A hint only: the lock alone decides ownership. */
function liveHolder(dir: string): boolean {
  let pid: number;
  try {
    pid = Number(readFileSync(holderFile(dir), 'utf8').trim());
  } catch {
    return false;
  }
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code === 'EPERM';
  }
}

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export interface LockOptions {
  /** Retry window for a simultaneous start (G1-5 F1). ASSUMPTION: 300 ms. */
  readonly windowMs?: number;
  /** Keep trying while no live holder is known, up to this. ASSUMPTION: 10 s. */
  readonly capMs?: number;
}

/** Takes the store lock, or throws `StorageError` `BUSY` if another live worker holds it. */
export function acquireStoreLock(dir: string, options: LockOptions = {}): StoreLock {
  const windowMs = options.windowMs ?? 300;
  const capMs = options.capMs ?? 10_000;
  const start = Date.now();
  for (;;) {
    const db = openDatabase(join(dir, LOCK_FILE), { timeout: 0 });
    try {
      db.pragma('locking_mode = EXCLUSIVE');
      db.exec('BEGIN EXCLUSIVE');
      db.exec('CREATE TABLE IF NOT EXISTS held (x)');
      try {
        writeFileSync(holderFile(dir), String(process.pid));
      } catch {
        // The hint is optional.
      }
      const entry = { db };
      HELD.add(entry);
      let released = false;
      return {
        dir,
        release() {
          if (released) return;
          released = true;
          HELD.delete(entry);
          try {
            if (readFileSync(holderFile(dir), 'utf8').trim() === String(process.pid))
              rmSync(holderFile(dir), { force: true });
          } catch {
            // Already gone.
          }
          try {
            db.exec('ROLLBACK');
          } catch {
            // Nothing to roll back.
          }
          db.close();
        },
      };
    } catch (error) {
      db.close();
      if (!/locked|busy/i.test(String((error as Error).message)))
        throw new StorageError(
          'IO',
          `The store lock couldn’t be taken: ${String((error as Error).message)}`,
          error,
        );
      const waited = Date.now() - start;
      if (waited >= windowMs && (liveHolder(dir) || waited >= capMs)) {
        throw new StorageError('BUSY', 'Another NEXUS worker is using this data folder.');
      }
      pause(5 + Math.floor(Math.random() * 25));
    }
  }
}
