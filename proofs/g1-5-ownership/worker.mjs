// A NEXUS proof worker process (G1-5). Modes:
//   contend <dir> <id> <startAtMs>          try to take the store lock at a shared moment
//   run     <dir> <name> [point] [nodeId]   own the store and run the matrix workflow; optionally pause at a point
//   recover <dir> <name>                    own the store, recover whatever is there, finish it
import fs from 'node:fs';
import path from 'node:path';
import { createEngine } from '../g1-engine/engine.mjs';
import { httpDouble, seededIds, fakeClock } from '../g1-engine/doubles.mjs';
import { folderFiles } from '../g1-engine/node-adapters.mjs';
import { driveRecovery } from '../g1-engine/runner.mjs';
import { MATRIX } from '../g1-engine/fixtures.mjs';
import { acquireLock, fencedStore, StaleOwner, LockHeld } from './ownership.mjs';

const [mode, dir, a, b, c] = process.argv.slice(2);
const out = (name, v) => fs.writeFileSync(path.join(dir, name), JSON.stringify(v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (mode === 'contend') {
  const startAt = Number(b); while (Date.now() < startAt) await sleep(1);
  let got = false; try { acquireLock(dir); got = true; } catch (e) { if (!(e instanceof LockHeld)) throw e; }
  out(`contend-${a}.json`, { id: a, got });
  if (got) while (!fs.existsSync(path.join(dir, 'done'))) await sleep(10); // hold it until every worker has tried
  process.exit(0);
}

const lock = acquireLock(dir);
const store = fencedStore(dir, a);
const files = folderFiles(path.join(dir, 'out'));
const worldFile = path.join(dir, 'world.jsonl');
const world = () => (fs.existsSync(worldFile) ? fs.readFileSync(worldFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const http = httpDouble(MATRIX.http, store, { preload: world(), onArrive: (e) => fs.appendFileSync(worldFile, JSON.stringify({ ...e, by: a, gen: store.generation }) + '\n') });
const caps = ['network.fetch', files.capability];

if (mode === 'run') {
  const [point, nodeId] = [b, c];
  const faults = async (p, ctx) => {
    if (point && p === point && (!nodeId || ctx.nodeId === nodeId)) {
      out(`paused-${a}.json`, { point, nodeId, generation: store.generation });
      while (!fs.existsSync(path.join(dir, `resume-${a}`))) await sleep(10);
    }
  };
  const engine = createEngine({ store, http, files, clock: fakeClock(), ids: seededIds(), capabilities: caps, faults });
  try {
    const runId = await engine.submit(MATRIX.workflow, null, a); await engine.execute(runId);
    out(`status-${a}.json`, { finished: true, generation: store.generation });
  } catch (e) {
    if (e instanceof StaleOwner) out(`status-${a}.json`, { stale: true, generation: e.mine, current: e.current });
    else { out(`status-${a}.json`, { error: String(e.stack || e) }); process.exit(1); }
  }
  process.exit(0);
}

if (mode === 'recover') {
  const ids = seededIds(); for (let i = 0; i < 100; i++) { ids.next('att'); ids.next('op'); }
  const engine = createEngine({ store, http, files, clock: fakeClock(), ids, capabilities: caps });
  const found = await engine.startup(); const log = [`startup: ${found.map((x) => x.from).join(',') || 'nothing'}`];
  const runId = (await store.listRuns())[0];
  const p = await driveRecovery(engine, runId, http, log);
  out(`status-${a}.json`, { state: p.state, generation: store.generation, log, attempts: p.attempts.length });
  lock.release(); process.exit(0);
}
