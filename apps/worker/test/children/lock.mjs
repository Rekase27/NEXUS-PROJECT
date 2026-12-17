// Takes the data folder's lock, reports, holds it, exits. Args: dir holdMs [no-holder|drop-handle]
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { acquireStoreLock } from '@nexus/storage/node';

const [dir, holdMs, mode] = process.argv.slice(2);
try {
  let lock = acquireStoreLock(dir);
  if (mode === 'no-holder') rmSync(join(dir, 'store.lock.holder'), { force: true });
  if (mode === 'drop-handle') {
    lock = undefined; // G1-5 F2: the lock must survive losing every reference
    for (let i = 0; i < 5; i++) globalThis.gc?.();
  }
  process.stdout.write(`owner ${Date.now()}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(holdMs));
  void lock;
  process.exit(0);
} catch (error) {
  process.stdout.write(`refused ${error.code ?? error.message}\n`);
  process.exit(3);
}
