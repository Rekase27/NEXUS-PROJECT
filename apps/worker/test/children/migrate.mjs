// Opens a store and blocks at a migration stage so the parent can kill it
// (SIGKILL) mid-migration. Args: dataDir stage
import process from 'node:process';
import { openSqliteStore } from '@nexus/storage/node';

const [dir, stage] = process.argv.slice(2);
openSqliteStore({
  dir,
  owner: 'migrating child',
  migrationHook(at) {
    if (at !== stage) return;
    process.stdout.write(`READY ${stage}\n`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000);
    process.exit(9); // not killed: the test failed
  },
});
process.stdout.write('DONE\n');
