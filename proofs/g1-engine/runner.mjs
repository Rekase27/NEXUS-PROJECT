// One runner for every runtime (testing standards §4.2): the same fixtures and
// the same fault matrix, against whatever store and file adapter the runtime
// supplies. Returns a normalized summary, so runtimes can be compared exactly.
import { createEngine, Crash, PersistError, IllegalTransition, sha256 } from './engine.mjs';
import { httpDouble, seededIds, fakeClock, faultAt } from './doubles.mjs';
import { FIXTURES, MATRIX } from './fixtures.mjs';

const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const stripDelivery = (o) => (o && typeof o === 'object' && 'delivery' in o ? { ...o, delivery: '(runtime)' } : o);

async function filesOf(env, files, p) { return files.list ? files.list(p) : {}; }

function summarize(p, world, fileHashes, clock) {
  const nodes = {};
  for (const [id, n] of Object.entries(p.nodes)) nodes[id] = { state: n.state, port: n.port ?? null, attempts: n.attempts || 0, output: stripDelivery(n.output), error: n.error?.code ?? null };
  const ops = Object.values(p.ops).map((o) => ({ nodeId: o.nodeId, kind: o.kind, state: o.state }));
  const requests = {}; for (const w of world) requests[w.key] = (requests[w.key] || 0) + 1;
  return { state: p.state, handledErrors: p.handledErrors, nodes, ops, requests, files: fileHashes, attempts: p.attempts.length };
}

// ---------------------------------------------------------------- G1-3 fixtures
export async function runFixtures(env) {
  const results = [];
  for (const fx of FIXTURES) {
    const store = await env.makeStore(`fx-${fx.name.slice(0, 3)}`); const files = await env.makeFiles(`fx-${fx.name.slice(0, 3)}`);
    const http = httpDouble(fx.http || {}, store); const clock = fakeClock(); const ids = seededIds();
    const engine = createEngine({ store, http, files, clock, ids, capabilities: ['network.fetch', files.capability] });
    const backoffs = [];
    const runId = await engine.submit(fx.workflow, fx.input, `sub-${fx.name.slice(0, 3)}`);
    await engine.execute(runId);
    const events = await store.read(runId);
    for (const e of events) if (e.type === 'node.retry') backoffs.push(e.backoffMs);
    const p = await engine.load(runId);
    const summary = summarize(p, http.world, await filesOf(env, files, p), clock);
    const fails = check(fx, p, summary, http.world, backoffs, events);
    results.push({ name: fx.name, pass: fails.length === 0, fails, summary });
  }
  return results;
}

function check(fx, p, s, world, backoffs, events) {
  const f = []; const e = fx.expect;
  if (e.run?.state && s.state !== e.run.state) f.push(`run state ${s.state}, expected ${e.run.state}`);
  if (e.run && 'handledErrors' in e.run && s.handledErrors !== e.run.handledErrors) f.push(`handledErrors ${s.handledErrors}`);
  for (const [id, want] of Object.entries(e.nodes || {})) {
    const [st, port] = want.split(':'); const n = s.nodes[id];
    if (!n || n.state !== st || (port && n.port !== port)) f.push(`node ${id}: ${n ? `${n.state}:${n.port}` : 'absent'}, expected ${want}`);
  }
  if (e.nodes && Object.keys(e.nodes).length === 0 && Object.keys(s.nodes).length) f.push('nodes ran after a validation failure');
  for (const [id, want] of Object.entries(e.outputs || {})) if (!same(s.nodes[id]?.output, want)) f.push(`output ${id}: ${JSON.stringify(s.nodes[id]?.output)}`);
  for (const [id, code] of Object.entries(e.errors || {})) if (s.nodes[id]?.error !== code) f.push(`error ${id}: ${s.nodes[id]?.error}, expected ${code}`);
  for (const [id, n] of Object.entries(e.attempts || {})) if (s.nodes[id]?.attempts !== n) f.push(`attempts ${id}: ${s.nodes[id]?.attempts}, expected ${n}`);
  for (const n of Object.values(s.nodes)) if (n.attempts > 3) f.push('more than 3 attempts (R3)');
  if (e.operations && !same(s.ops.map((o) => o.state), e.operations)) f.push(`operations ${JSON.stringify(s.ops.map((o) => o.state))}`);
  for (const [k, n] of Object.entries(e.requests || {})) if ((s.requests[k] || 0) !== n) f.push(`requests ${k}: ${s.requests[k] || 0}, expected ${n}`);
  if (e.files && !same(Object.keys(s.files).sort(), [...e.files].sort())) f.push(`files ${Object.keys(s.files)}`);
  if (e.backoffMs && !same(backoffs, e.backoffMs)) f.push(`backoff ${backoffs}`);
  if (e.validation) { const ev = events.find((x) => x.type === 'run.state' && x.to === 'failed'); const codes = (ev?.errors || []).map((x) => x.code); for (const c of e.validation) if (!codes.includes(c)) f.push(`validation code ${c} missing`); }
  for (const pair of e.sameOutputs ? [e.sameOutputs] : []) if (!same(s.nodes[pair[0]]?.output, s.nodes[pair[1]]?.output)) f.push(`outputs ${pair} differ`);
  // Every external request had a durable dispatched record before it arrived.
  for (const w of world) if (w.opId && w.recorded !== true) f.push(`request ${w.key} arrived without a durable record`);
  // execution.id is the Run ID in every attempt (ESR-3).
  if (p.run && p.attempts.length && new Set(p.attempts.map((a) => a.attemptId)).size !== p.attempts.length) f.push('attempt id reused');
  return f;
}

// ---------------------------------------------------------------- G1-4 / G1-12 fault matrix
// An automated "user" drives recovery: approves each plan it is shown, and
// resolves an uncertain operation from what the destination actually received.
export async function driveRecovery(engine, runId, http, log) {
  for (let guard = 0; guard < 20; guard++) {
    const p = await engine.load(runId);
    if (['succeeded', 'failed', 'cancelled'].includes(p.state)) return p;
    if (p.state === 'queued') { log.push('execute queued run'); await engine.execute(runId); continue; }
    if (p.state === 'interrupted' || p.state === 'on_hold') { const r = await engine.inspect(runId); log.push(`inspect -> ${r.state}`); continue; }
    if (p.state === 'awaiting_approval') { const plan = p.plans[p.plans.length - 1]; log.push(`approve ${plan.planId} rerun=${plan.rerun.join(',') || '-'}`); await engine.approve(runId, plan.planId); continue; }
    if (p.state === 'needs_attention') {
      const op = Object.values(p.ops).find((o) => o.state === 'uncertain' || o.state === 'dispatched');
      const arrived = http.world.find((w) => w.opId === op.opId);
      if (arrived) { const r = MATRIX.http[arrived.key][0]; log.push(`user: ${op.opId} applied (destination has it)`); await engine.resolve(runId, { opId: op.opId, decision: 'applied', evidence: { checked: 'destination record', output: { status: r.status, statusText: r.statusText || '', headers: {}, body: r.body } } }); }
      else { log.push(`user: ${op.opId} not applied`); await engine.resolve(runId, { opId: op.opId, decision: 'not_applied', evidence: { checked: 'destination record' } }); }
      continue;
    }
    throw new Error(`stuck in ${p.state}`);
  }
  throw new Error('recovery did not finish');
}

export async function cleanMatrixRun(env) {
  const store = await env.makeStore('matrix-clean'); const files = await env.makeFiles('matrix-clean');
  const http = httpDouble(MATRIX.http, store); const engine = createEngine({ store, http, files, clock: fakeClock(), ids: seededIds(), capabilities: ['network.fetch', files.capability] });
  const runId = await engine.submit(MATRIX.workflow, null, 'clean'); await engine.execute(runId);
  const p = await engine.load(runId);
  return summarize(p, http.world, await filesOf(env, files, p));
}

export async function runMatrix(env) {
  const clean = await cleanMatrixRun(env);
  const cases = [];
  for (const { n, point, nodes } of MATRIX.points) for (const nodeId of nodes) for (const mode of ['crash', 'persist']) {
    if (mode === 'persist' && point === 'next-node') continue; // the write after point 6 is point 2 of the next node
    const label = `P${n} ${point}${nodeId ? ` @${nodeId}` : ''} ${mode}`;
    const key = `m-${n}-${nodeId || 'run'}-${mode}`;
    const store = await env.makeStore(key); const files = await env.makeFiles(key);
    const http = httpDouble(MATRIX.http, store); const ids = seededIds(); const clock = fakeClock();
    const caps = ['network.fetch', files.capability];
    const fails = []; const log = [];
    let runId = null; let stoppedBy = null;
    const e1 = createEngine({ store, http, files, clock, ids, capabilities: caps, faults: faultAt(point, mode, { nodeId }) });
    try { runId = await e1.submit(MATRIX.workflow, null, 'm'); await e1.execute(runId); stoppedBy = 'none'; }
    catch (err) { if (err instanceof Crash) stoppedBy = 'crash'; else if (err instanceof PersistError) stoppedBy = 'persist'; else throw err; }
    if (stoppedBy === 'none') fails.push('fault never fired');
    // Persistence failure: nothing dispatched without a record, and no node reported failed because of it (execution spec §7).
    for (const w of http.world) if (w.opId && w.recorded !== true) fails.push(`request ${w.key} arrived without a durable record`);
    const runs = await store.listRuns();
    if (point === 'run-created') {
      if (mode === 'persist') { if (runs.length) fails.push('a run exists after its creation failed'); if (http.world.length) fails.push('dispatched after failed creation'); cases.push({ label, pass: !fails.length, fails, log: ['submit refused; nothing ran'] }); continue; }
    }
    runId = runId || runs[0];
    const before = await store.read(runId);
    if (before.some((e) => e.type === 'node.finished' && e.state === 'failed')) fails.push('persistence or crash reported as a node failure');
    // Restart: a new engine over the same durable store (the "process" is gone).
    const e2 = createEngine({ store, http, files, clock, ids, capabilities: caps });
    const found = await e2.startup(); log.push(`startup: ${found.map((x) => `${x.from}${x.stuck ? ' (stuck)' : ''}`).join(',') || 'nothing'}`);
    let p;
    try { p = await driveRecovery(e2, runId, http, log); } catch (err) { fails.push(String(err.message)); p = await e2.load(runId); }
    const after = await store.read(runId);
    // Append-only: the history before the restart is still there, unchanged (T5).
    if (JSON.stringify(after.slice(0, before.length)) !== JSON.stringify(before)) fails.push('history before the restart was rewritten');
    // Resuming always needed approval of the exact plan (EX-01, T5).
    for (let i = 0; i < after.length; i++) if (after[i].type === 'run.state' && after[i].to === 'recovering') {
      const appr = after.slice(0, i).reverse().find((e) => e.type === 'decision' && e.decision === 'approve');
      if (!appr || appr.planId !== after[i].planId) fails.push('recovery without approval of that plan');
    }
    const s = summarize(p, http.world, await filesOf(env, files, p));
    if (s.state !== 'succeeded') fails.push(`final state ${s.state}`);
    if ((s.requests['POST https://api.example.test/notify'] || 0) !== 1) fails.push(`POST arrived ${s.requests['POST https://api.example.test/notify'] || 0} times`);
    if (!same(s.files, clean.files)) fails.push(`files differ from a clean run: ${JSON.stringify(s.files)}`);
    for (const id of ['start', 'fetch', 'notify', 'save']) if (!same(s.nodes[id]?.output, clean.nodes[id]?.output)) fails.push(`output of ${id} differs from a clean run`);
    for (const w of http.world) if (w.opId && w.recorded !== true) fails.push(`request ${w.key} arrived without a durable record`);
    const attemptIds = p.attempts.map((a) => a.attemptId);
    if (new Set(attemptIds).size !== attemptIds.length) fails.push('attempt id reused');
    if (stoppedBy === 'crash' || stoppedBy === 'persist') if (point !== 'run-created' && attemptIds.length < 2 && found.some((x) => x.from !== 'queued')) fails.push('recovery did not start a new attempt');
    cases.push({ label, pass: !fails.length, fails, log, attempts: attemptIds.length, ops: s.ops.map((o) => `${o.nodeId}:${o.state}`) });
  }
  return { clean, cases };
}

// A crash while the run is "starting": it becomes interrupted and recovers after approval (D-055).
export async function startingCrash(env) {
  const store = await env.makeStore('starting'); const files = await env.makeFiles('starting');
  const http = httpDouble(MATRIX.http, store); const ids = seededIds(); const clock = fakeClock();
  const e1 = createEngine({ store, http, files, clock, ids, capabilities: ['network.fetch', files.capability], faults: faultAt('claimed', 'crash') });
  const runId = await e1.submit(MATRIX.workflow, null, 's');
  try { await e1.execute(runId); } catch (err) { if (!(err instanceof Crash)) throw err; }
  const e2 = createEngine({ store, http, files, clock, ids, capabilities: ['network.fetch', files.capability] });
  const found = await e2.startup();
  const log = []; const p = await driveRecovery(e2, runId, http, log);
  const approvedFirst = log.some((l) => l.startsWith('approve'));
  return { state: p.state, startupFound: found, log, approvedFirst, attempts: p.attempts.length, posts: http.world.filter((w) => w.key.startsWith('POST')).length };
}

// Approval binds to the exact plan: an approval for a different plan is refused (T5).
export async function stalePlan(env) {
  const store = await env.makeStore('stale'); const files = await env.makeFiles('stale');
  const http = httpDouble(MATRIX.http, store); const ids = seededIds(); const clock = fakeClock(); const caps = ['network.fetch', files.capability];
  const e1 = createEngine({ store, http, files, clock, ids, capabilities: caps, faults: faultAt('node-result', 'crash', { nodeId: 'fetch' }) });
  const runId = await e1.submit(MATRIX.workflow, null, 'st'); try { await e1.execute(runId); } catch (err) { if (!(err instanceof Crash)) throw err; }
  const e2 = createEngine({ store, http, files, clock, ids, capabilities: caps }); await e2.startup();
  const { plan } = await e2.inspect(runId);
  const r = await e2.approve(runId, 'not-' + plan.planId);
  const p = await e2.load(runId);
  return { refused: !!r.refused, state: p.state, dispatchedAfterRefusal: http.world.filter((w) => w.key.startsWith('POST')).length };
}

export async function runAll(env) {
  const fixtures = await runFixtures(env);
  const matrix = await runMatrix(env);
  const starting = await startingCrash(env);
  const stale = await stalePlan(env);
  const checks = {
    fixtures: fixtures.every((r) => r.pass),
    matrix: matrix.cases.every((c) => c.pass),
    staleRefused: stale.refused && stale.state === 'on_hold' && stale.dispatchedAfterRefusal === 0,
    startingRecovered: starting.state === 'succeeded' && starting.approvedFirst && starting.attempts === 2 && starting.posts === 1,
  };
  // The comparable part: what must be identical in every runtime.
  const comparable = sortKeys({ fixtures: fixtures.map((r) => ({ name: r.name, summary: r.summary })), matrix: matrix.cases.map((c) => ({ label: c.label, pass: c.pass, log: c.log, ops: c.ops })), starting, stale });
  const digest = await sha256(JSON.stringify(comparable));
  // Logical outcome only: final states, outputs, files and pass/fail, without the recovery path.
  // The path may differ between Save File capabilities (folder vs offered), which is expected.
  const outcome = sortKeys({ fixtures: fixtures.map((r) => ({ name: r.name, summary: r.summary })), matrix: matrix.cases.map((c) => ({ label: c.label, pass: c.pass })), starting, stale });
  const outcomeDigest = await sha256(JSON.stringify(outcome));
  return { runtime: env.name, store: env.storeKind, files: env.filesKind, checks, digest, outcomeDigest, fixtures, matrix, starting, stale };
}
