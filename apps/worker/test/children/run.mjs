// Runs the matrix workflow in a real worker until a point, then blocks so the
// parent can kill it (SIGKILL). Args: dataDir outDir arrivalsFile point
// Points: get-in-flight, post-in-flight, file-temp, file-renamed, or <fault point>:<node>.
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { httpDouble, MATRIX_ROUTES, MATRIX_WORKFLOW } from '@nexus/testing';
import { folderOutput, openRuntime } from '../../dist/main.js';

const [dataDir, outDir, arrivals, point] = process.argv.slice(2);
const block = () => {
  process.stdout.write(`READY ${point}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000);
  process.exit(9); // not killed: the test failed
};
const http = httpDouble(MATRIX_ROUTES, {
  onArrive(a) {
    appendFileSync(arrivals, `${a.key}\n`);
    if (point === 'get-in-flight' && a.key.startsWith('GET')) block();
    if (point === 'post-in-flight' && a.key.startsWith('POST')) block();
  },
});
const files = folderOutput(outDir, {
  onStage(stage) {
    if (
      (point === 'file-temp' && stage === 'temp-written') ||
      (point === 'file-renamed' && stage === 'renamed')
    )
      block();
  },
});
const runtime = await openRuntime({
  dataDir,
  adapters: { http, files },
  faultHook(p, at) {
    if (`${p}:${at.nodeId ?? ''}` === point) block();
  },
});
const { runId } = await runtime.engine.submit({
  workflow: MATRIX_WORKFLOW,
  submissionId: 'sub_kill',
});
await runtime.engine.execute(runId);
process.stdout.write('FINISHED\n');
