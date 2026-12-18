// Imports a package and is killed part-way through the import's transaction.
// Args: dataDir packageFile
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { openRuntime } from '../../dist/main.js';

const [dataDir, file] = process.argv.slice(2);
const runtime = await openRuntime({ dataDir });
const put = runtime.store.putImportedRun;
let n = 0;
runtime.store.putImportedRun = (run) => {
  put(run);
  if (++n === 2) {
    // Two runs written inside the open transaction; nothing committed yet.
    process.stdout.write('READY\n');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000);
    process.exit(9); // not killed: the test failed
  }
};
await runtime.data.applyImport(readFileSync(file, 'utf8'));
process.stdout.write('DONE\n');
