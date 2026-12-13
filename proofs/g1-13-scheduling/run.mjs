// G1-13 proof: duplicate-safe scheduling and recovery after an update
// interruption, on the Node worker. Usage: node run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStore, occurrencesBetween, localToUtc, GRACE_MS } from './sched.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const W = path.join(here, 'worker.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-g1-13-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H = 3_600_000, DAY = 24 * H;
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const child = (args, env = {}) => spawnSync(process.execPath, ['--no-warnings', W, ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
const readJ = (dir, f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const iso = (t) => new Date(t).toISOString();
const rows = (st, sql, ...a) => st.db.prepare(sql).all(...a);
function counts(dir) {
  const st = openStore(dir);
  const reqs = rows(st, 'SELECT occurrence_id, COUNT(*) n FROM requests GROUP BY occurrence_id');
  const world = st.world(); const perOcc = {};
  for (const w of world) perOcc[w.occurrence] = (perOcc[w.occurrence] ?? 0) + 1;
  const status = Object.fromEntries(rows(st, 'SELECT status, COUNT(*) n FROM requests GROUP BY status').map((r) => [r.status, r.n]));
  const occ = Object.fromEntries(rows(st, 'SELECT status, COUNT(*) n FROM occurrences GROUP BY status').map((r) => [r.status, r.n]));
  st.close();
  return { requests: reqs.length, maxRequestsPerOccurrence: Math.max(0, ...reqs.map((r) => r.n)), sideEffects: world.length, maxSideEffectsPerOccurrence: Math.max(0, ...Object.values(perOcc)), status, occ };
}
const NY = { id: 'daily', workflow: 'wf-1', tz: 'America/New_York', at: '09:00' };
const T0 = Date.UTC(2026, 11, 1, 0, 0); // 1 Dec 2026, 00:00 UTC
const at9 = (day) => localToUtc(2026, 12, day, 9, 0, 'America/New_York').utc;

// A. Time zones and daylight saving.
const zones = ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Asia/Jakarta', 'Pacific/Chatham', 'America/Santiago'];
for (const tz of zones) for (const at of ['01:30', '02:30']) {
  const o = occurrencesBetween({ id: 's', tz, at }, Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1));
  const days = new Set(o.map((x) => x.local.slice(0, 10)));
  const inc = o.every((x, i) => i === 0 || x.utc > o[i - 1].utc);
  const special = o.filter((x) => x.kind !== 'normal').map((x) => `${x.local} ${x.kind}`);
  record(`${tz} daily at ${at}: one occurrence on each of 365 local days, in order`, o.length === 365 && days.size === 365 && new Set(o.map((x) => x.id)).size === 365 && inc, special.length ? special : undefined);
}
const skip = localToUtc(2026, 3, 8, 2, 30, 'America/New_York'), rep = localToUtc(2026, 11, 1, 1, 30, 'America/New_York');
record('New York 02:30 on 8 March 2026 (skipped) runs at 03:30 local', iso(skip.utc) === '2026-03-08T07:30:00.000Z', iso(skip.utc));
record('New York 01:30 on 1 November 2026 (happens twice) runs once, at the first', iso(rep.utc) === '2026-11-01T05:30:00.000Z', iso(rep.utc));

// B. The device's time zone never changes what a schedule means.
const digests = ['UTC', 'Asia/Jakarta', 'America/Los_Angeles', 'Pacific/Kiritimati'].map((tz) => [tz, crypto.createHash('sha256').update(child(['occ', here], { TZ: tz }).stdout).digest('hex').slice(0, 16)]);
record('same occurrences whatever the device time zone', new Set(digests.map((d) => d[1])).size === 1, Object.fromEntries(digests));

// C. Normal running: hourly ticks for 10 days.
{
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: T0 });
  for (let t = T0; t <= T0 + 10 * DAY; t += H) { st.tick(t); st.dispatch(t); }
  st.close(); const c = counts(dir);
  record('10 days of hourly ticks: 10 runs, one per occurrence', c.requests === 10 && c.sideEffects === 10 && c.maxRequestsPerOccurrence === 1 && c.maxSideEffectsPerOccurrence === 1, c);
}

// D. The clock goes back.
{
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: T0 });
  const t = at9(3) + 10_000; st.tick(t); st.dispatch(t);
  st.close(); const before = counts(dir); const st2 = openStore(dir);
  for (const back of [t, t - 3 * H, t - DAY, t - 1000]) { st2.tick(back); st2.dispatch(back); }
  const cursor = rows(st2, 'SELECT cursor_utc FROM schedules')[0].cursor_utc;
  st2.close(); const c = counts(dir);
  record('clock set back by up to a day: nothing new, nothing runs twice', JSON.stringify(c) === JSON.stringify(before) && c.maxSideEffectsPerOccurrence === 1, c);
  record('clock set back: the schedule cursor never moves back', cursor === t, { cursor: iso(cursor), latest: iso(t) });
}

// E. Downtime: the clock jumps forward 3 days.
for (const [label, catchup, want] of [['default: missed occurrences are skipped and recorded', {}, { requests: 1, missed: 3 }], ['catch-up on (at most 1, within 2 days): one coalesced run', { catchupMax: 1, catchupAgeMs: 2 * DAY }, { requests: 2, missed: 2 }]]) {
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: T0, ...catchup });
  st.tick(at9(1) + 1000); st.dispatch(at9(1) + 1000);
  const back = at9(5) + 30_000; st.tick(back); st.dispatch(back);
  st.close(); const c = counts(dir);
  record(`3 days offline, ${label}`, c.requests === want.requests + 1 && (c.occ.missed ?? 0) === want.missed && c.maxSideEffectsPerOccurrence === 1, c);
}

// F. Crash (SIGKILL) at every point, then restart: on time, or after the grace.
for (const point of ['after-occurrence', 'after-request', 'after-start', 'after-side-effect']) for (const later of [10_000, 2 * H]) {
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: at9(2) - 1000 }); st.close();
  const t = at9(2) + 1000;
  const k = child(['tick', dir, String(t), 'crash'], { FAULT: point });
  const killed = fs.existsSync(path.join(dir, 'killing')) && (k.signal === 'SIGKILL' || (process.platform === 'win32' && k.status === 1));
  child(['tick', dir, String(t + later), 'restart']);
  const c = counts(dir);
  const interrupted = point === 'after-start' || point === 'after-side-effect';
  const ok = killed && c.requests === 1 && c.maxRequestsPerOccurrence === 1 && c.maxSideEffectsPerOccurrence <= 1
    && (interrupted ? c.status.awaiting_approval === 1 && c.sideEffects === (point === 'after-side-effect' ? 1 : 0) : c.status.done === 1 && c.sideEffects === 1);
  record(`killed ${point}, restarted ${later >= H ? '2 h later' : '10 s later'}: one request; ${interrupted ? 'interrupted run waits for approval, never rerun' : 'runs once'}`, ok, c);
}

// G. Overlap: a new occurrence queues behind a running run of the same workflow.
{
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: T0 });
  st.tick(at9(1) + 1000); st.dispatch(at9(1) + 1000, { finish: false });
  st.tick(at9(2) + 1000); const started = st.dispatch(at9(2) + 1000);
  const queued = rows(st, "SELECT COUNT(*) n FROM requests WHERE status = 'pending'")[0].n;
  st.db.prepare("UPDATE requests SET status = 'done' WHERE status = 'running'").run();
  const after = st.dispatch(at9(2) + 5000); st.close();
  record('a new run queues behind the running one, then starts', started.length === 0 && queued === 1 && after.length === 1);
}

// H. Two schedulers: one owner; a stale one is stopped (D-056 pattern).
{
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: at9(2) - 1000 }); st.close();
  const t = at9(2) + 1000;
  const a = spawn(process.execPath, ['--no-warnings', W, 'stale', dir, String(t)], { stdio: 'ignore' });
  while (!fs.existsSync(path.join(dir, 'stale-ready.json'))) await sleep(10);
  const b = child(['tick', dir, String(t), 'second']);
  record('a second scheduler is refused while the first owns the store', readJ(dir, 'tick-second.json').error === 'lock-held');
  // The lock is lost (deleted on Linux and macOS; a second path to the store on Windows), a new owner takes over...
  let env = {};
  if (process.platform === 'win32') env = { G1_LOCK_NAME: 'store-other-path.lock' }; else fs.rmSync(path.join(dir, 'store.lock'));
  child(['tick', dir, String(t), 'takeover'], env);
  // ...then the old owner wakes up and tries to work.
  fs.writeFileSync(path.join(dir, 'resume'), '');
  await new Promise((r) => a.once('exit', r));
  const s = readJ(dir, 'stale-result.json'); const c = counts(dir);
  record('the old scheduler is stopped at its first write after the takeover; nothing runs twice', s.stopped === true && c.requests === 1 && c.sideEffects === 1, { stale: s, ...c });
}

// I. Update interruption: the worker is stopped mid-run for an update.
for (const [next, want] of [['B', 'awaiting_approval'], ['C', 'needs_attention']]) {
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: at9(2) - 1000 }); st.close();
  const t = at9(2) + 1000;
  child(['tick', dir, String(t), 'old'], { FAULT: 'after-side-effect', NEXUS_VERSION: 'A' });
  child(['tick', dir, String(t + 5 * 60_000), 'new'], { NEXUS_VERSION: next });
  const s2 = openStore(dir); const r = rows(s2, 'SELECT id, status, note FROM requests')[0];
  if (want === 'awaiting_approval') s2.approve(r.id, t + 10 * 60_000);
  const fin = rows(s2, 'SELECT status FROM requests')[0].status; s2.close();
  const c = counts(dir);
  record(next === 'B' ? 'update to an engine that supports the pinned node versions: the run waits for approval, then finishes without repeating its side effect' : "update to an engine that can't run the pinned node versions: the run needs attention, with the reason",
    r.status === want && (want === 'awaiting_approval' ? fin === 'done' : fin === 'needs_attention') && c.sideEffects === 1, { status: r.status, note: r.note });
}

// J. A run request repeated for the same occurrence (a retry after a lost reply,
// or a second path to the same occurrence) creates no second request.
{
  const dir = tmp(); const st = openStore(dir); st.addSchedule({ ...NY, fromUtc: at9(2) - 1000 });
  const t = at9(2) + 1000; st.tick(t);
  const occ = rows(st, 'SELECT * FROM occurrences')[0];
  st._request(occ, t + 1000); st._request({ ...occ, status: 'due' }, t + 2000); st.dispatch(t + 3000);
  st.close(); const c = counts(dir);
  record('a run request repeated for the same occurrence is ignored; runs once', c.requests === 1 && c.maxRequestsPerOccurrence === 1 && c.sideEffects === 1, c);
}

const evidence = { proof: 'G1-13 (duplicate-safe scheduling; update interruption), Node worker', date: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch, icu: process.versions.icu, tzdata: process.versions.tz }, graceMs: GRACE_MS, results, pass: results.every((r) => r.pass) };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
