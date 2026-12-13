// Child process for the G1-13 proof. Usage: node worker.mjs <mode> <dir> [args]
import fs from 'node:fs';
import path from 'node:path';
import { openStore, occurrencesBetween, StaleScheduler } from './sched.mjs';
import { LockHeld } from '../g1-5-ownership/ownership.mjs';

const [mode, dir, ...rest] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (f, v) => fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
const SUPPORTS = { A: { 'core.http-request': [1] }, B: { 'core.http-request': [1, 2] }, C: { 'core.http-request': [2] } };
const version = process.env.NEXUS_VERSION || 'A';

// Kills this process at a named point, as a crash or an update stopping the worker would.
const killAt = process.env.FAULT;
const fault = (p) => { if (p === killAt) { fs.writeFileSync(path.join(dir, 'killing'), p); process.kill(process.pid, 'SIGKILL'); } };

if (mode === 'occ') {
  // Same schedule computed under whatever TZ this process was started with.
  const s = { id: 's', tz: 'America/New_York', at: '02:30' };
  process.stdout.write(JSON.stringify(occurrencesBetween(s, Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1))));
} else if (mode === 'tick') {
  const now = Number(rest[0]);
  try {
    const st = openStore(dir, { version, supports: SUPPORTS[version], fault });
    st.recover(now); st.tick(now); st.dispatch(now);
    out(`tick-${rest[1] ?? 'x'}.json`, { ok: true, gen: st.gen }); st.close();
  } catch (e) { out(`tick-${rest[1] ?? 'x'}.json`, { ok: false, error: e instanceof LockHeld ? 'lock-held' : e.message }); }
} else if (mode === 'stale') {
  // Owns the store and is paused mid-tick (after recording an occurrence, before
  // its request), as a stalled process would be; then carries on after losing it.
  const nap = new Int32Array(new SharedArrayBuffer(4));
  const pause = (p) => { if (p === 'after-occurrence') { out('stale-ready.json', {}); while (!fs.existsSync(path.join(dir, 'resume'))) Atomics.wait(nap, 0, 0, 10); } };
  const st = openStore(dir, { version, supports: SUPPORTS[version], fault: pause });
  try { st.tick(Number(rest[0])); st.dispatch(Number(rest[0])); out('stale-result.json', { stopped: false }); }
  catch (e) { out('stale-result.json', { stopped: e instanceof StaleScheduler, error: e.message }); }
  process.exit(0);
}
