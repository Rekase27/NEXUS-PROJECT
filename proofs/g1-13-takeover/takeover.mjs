// G1-13 part 4 candidate: when the preferred device has an error mid-run, the
// next device in the user's order diagnoses whether continuing there is safe,
// and continues or pauses (D-069; Handover, execution ownership and recovery,
// decisions 1 to 5, 10 December 2026). Proof code only: moving an active run
// is a staged capability (Gate 4), and this selects no protocol, transport,
// coordinator design or number. In-process simulation; no network.
//
// The diagnosis, in order (Proposed):
//   1. Reachability: is the first device really gone? A timeout is not proof
//      that it stopped. If it answers and is healthy, nothing moves. If it
//      answers that it had an error and its runner stopped, it is proven
//      stopped. If it does not answer, it may still be executing (Handover):
//      the fence in step 3 stops it recording, but cannot recall a send it
//      already started, so continuing is safe only when every step still to
//      do or check goes to a service that ignores a second send with the same
//      key. Otherwise: pause and ask.
//   2. Eligibility: can this device do every remaining step (capabilities,
//      locality, trust, run permission)? If not, nothing moves.
//   3. Authority: take ownership with a fenced generation (the D-056 pattern,
//      compare-and-set). From then on the first device can't record or send
//      anything for this run. If ownership can't be established, pause.
//   4. Checkpoint: read the last verified progress. Done steps are not repeated.
//   5. Uncertain operations: a step recorded as started but without an
//      outcome is checked with the service, by its idempotency key, where the
//      service allows it. Happened: recorded as done. Didn't happen: safe to
//      do. Can't tell: pause and ask the user; nothing is resent.
//   Continue only when all five are safe.
//
// ASSUMPTIONS: one assignment ledger stands in for the Gate 4 coordinator (as
// in g1-13-fallback); every side effect carries the key run#step, and services
// that can be checked also deduplicate by that key.

export class Stale extends Error { constructor(g, cur) { super(`stale owner: generation ${g}, current ${cur}`); this.code = 'stale'; } }
export class Crash extends Error { constructor(at) { super(`crashed ${at}`); this.code = 'crash'; } }

// The outside world. kind: 'checkable' (lookup and dedupe by key, as with an
// idempotency key), 'unverifiable' (an email: no lookup, no dedupe).
export function world() {
  const log = []; const seen = new Map(); const attempts = [];
  return {
    log, attempts,
    send(op) {
      attempts.push(op.key);
      if (op.kind === 'checkable' && seen.has(op.key)) return { ok: true, deduplicated: true };
      seen.set(op.key, op); log.push(op.key); return { ok: true };
    },
    lookup(op) { if (op.kind === 'unverifiable') return 'unknown'; return seen.has(op.key) ? 'happened' : 'not-happened'; },
    count: (key) => log.filter((k) => k === key).length, // effects
    tries: (key) => attempts.filter((k) => k === key).length, // sends, deduplicated or not
  };
}

// The ledger: run records, written only by the run's current owner generation.
export function ledger() {
  const runs = new Map(); const refused = []; let reachable = true;
  const L = {
    refused,
    set reachable(v) { reachable = v; },
    create(run, steps, owner) { runs.set(run, { run, steps, owner, gen: 1, status: 'running', progress: {}, notes: [] }); return 1; },
    get(run) { if (!reachable) throw new Error('ledger unreachable'); return runs.get(run); },
    write(run, gen, fn) {
      if (!reachable) throw new Error('ledger unreachable');
      const r = runs.get(run);
      if (r.gen !== gen) { refused.push({ run, gen, current: r.gen }); throw new Stale(gen, r.gen); }
      return fn(r);
    },
    // Compare-and-set: only one device can move ownership from a given generation.
    takeOwnership(run, expectedGen, by) {
      if (!reachable) throw new Error('ledger unreachable');
      const r = runs.get(run);
      if (r.gen !== expectedGen) return null;
      r.gen += 1; r.owner = by; r.notes.push(`owner ${by} at generation ${r.gen}`); return r.gen;
    },
  };
  return L;
}

// A device that runs steps. hooks: crash { step, at: 'afterIntent' | 'afterSend' },
// pauseBeforeSend { step, wait: Promise } (to make a race).
export function device({ id, caps, resources = [], trusted = true, runPermitted = true, healthy = true }) {
  const d = { id, caps: new Set(caps), resources: new Set(resources), trusted, runPermitted, healthy, reachable: true, stopped: false, refusedAt: [] };
  d.ping = () => (d.reachable ? { healthy: d.healthy, stopped: d.stopped } : null);
  d.canDo = (step) => d.caps.has(step.needs) && (!step.local || d.resources.has(step.local)) && d.trusted && d.runPermitted;
  d.execute = async (L, W, run, gen, hooks = {}) => {
    const r = L.get(run);
    for (const s of r.steps) {
      const p = r.progress[s.id];
      if (p?.outcome) continue; // done steps are never repeated
      const op = { key: `${run}#${s.id}`, kind: s.kind, by: id };
      try {
        L.write(run, gen, (x) => { x.progress[s.id] = { intent: true, outcome: null, by: id }; });
        if (hooks.crash?.step === s.id && hooks.crash.at === 'afterIntent') throw new Crash('after recording the intent');
        if (hooks.pauseAfterIntent?.step === s.id) await hooks.pauseAfterIntent.wait;
        L.write(run, gen, () => {}); // check ownership right before sending (G1-5)
        if (hooks.pauseBeforeSend?.step === s.id) await hooks.pauseBeforeSend.wait;
        W.send(op);
        if (hooks.crash?.step === s.id && hooks.crash.at === 'afterSend') throw new Crash('after sending, before recording the outcome');
        L.write(run, gen, (x) => { x.progress[s.id].outcome = 'done'; });
      } catch (e) {
        if (e.code === 'stale') { d.refusedAt.push(s.id); return { stopped: 'stale' }; }
        if (e.code === 'crash') { d.healthy = false; d.stopped = true; if (hooks.crash.silent !== false) d.reachable = false; return { stopped: 'crashed' }; }
        throw e;
      }
    }
    L.write(run, gen, (x) => { x.status = 'done'; });
    return { done: true };
  };
  return d;
}

// The diagnosis, run by the next device in the user's order.
export function diagnose(L, W, run, me, first, { verify = true, inFlightGuard = true, beforeTakeover } = {}) {
  const report = []; const say = (step, ok, detail) => report.push({ step, ok, detail });
  const pause = (why) => { try { L.write(run, L.get(run).gen, (x) => { x.status = 'needs_attention'; x.notes.push(why); }); } catch {} return { decision: 'pause', why, report }; };
  // 1. Reachability.
  const pong = first.ping();
  if (pong?.healthy) { say('1 reachability', false, 'the first device answers and is healthy: nothing moves'); return { decision: 'not-needed', report }; }
  const mayStillRun = !pong || !pong.stopped;
  say('1 reachability', true, pong ? `the first device reports an error${pong.stopped ? ' and that its runner stopped' : ''}` : 'the first device does not answer: it may still be executing');
  // 2. Eligibility for every remaining step.
  let r; try { r = L.get(run); } catch { say('3 authority', false, 'the ledger is unreachable'); return { decision: 'pause', why: 'ownership cannot be established: the ledger is unreachable', report }; }
  const seenGen = r.gen; // the generation this diagnosis is based on
  const remaining = r.steps.filter((s) => !r.progress[s.id]?.outcome);
  const cannot = remaining.filter((s) => !me.canDo(s)).map((s) => s.id);
  if (cannot.length) { say('2 eligibility', false, `cannot do ${cannot.join(', ')}`); return { decision: 'not-eligible', why: `this device cannot do ${cannot.join(', ')}`, report }; }
  say('2 eligibility', true, `can do ${remaining.map((s) => s.id).join(', ') || 'nothing left'}`);
  // 3. Authority: fence the first device out.
  if (beforeTakeover) beforeTakeover();
  let gen; try { gen = L.takeOwnership(run, seenGen, me.id); } catch { return pause('ownership cannot be established: the ledger is unreachable'); }
  if (!gen) { say('3 authority', false, 'another device took ownership first'); return { decision: 'lost-race', report }; }
  say('3 authority', true, `owner at generation ${gen}; the first device is fenced out`);
  // 4. Checkpoint.
  const done = r.steps.filter((s) => r.progress[s.id]?.outcome).map((s) => s.id);
  say('4 checkpoint', true, `done: ${done.join(', ') || 'none'}`);
  // A device that may still be executing can't be stopped from sending.
  if (mayStillRun && inFlightGuard) {
    const risky = r.steps.filter((s) => !r.progress[s.id]?.outcome && s.kind !== 'checkable').map((s) => s.id);
    if (risky.length) { say('1 reachability', false, `the first device may still send ${risky.join(', ')}, which the service would not deduplicate`); return { ...pause(`ask the user: the first device may still be running and could still send ${risky.join(', ')}`), gen }; }
  }
  // 5. Uncertain operations.
  const unresolved = [];
  for (const s of r.steps) {
    const p = r.progress[s.id];
    if (!p || p.outcome || !p.intent) continue;
    const op = { key: `${run}#${s.id}`, kind: s.kind };
    const seen = verify ? W.lookup(op) : 'not-happened';
    if (seen === 'happened') { L.write(run, gen, (x) => { x.progress[s.id].outcome = 'done'; x.notes.push(`${s.id}: confirmed with the service`); }); say('5 uncertain', true, `${s.id} had happened: recorded as done`); }
    else if (seen === 'not-happened') { L.write(run, gen, (x) => { delete x.progress[s.id]; x.notes.push(`${s.id}: confirmed not sent`); }); say('5 uncertain', true, `${s.id} had not happened: safe to do`); }
    else unresolved.push(s.id);
  }
  if (unresolved.length) { say('5 uncertain', false, `cannot tell whether ${unresolved.join(', ')} happened`); return { ...pause(`ask the user: ${unresolved.join(', ')} may or may not have happened`), gen }; }
  return { decision: 'continue', gen, report };
}

// The user's order: the first eligible device after the failed one diagnoses.
export function nextDevice(order, failedId, run, L) {
  const r = L.get(run);
  const rest = order.filter((d) => d.id !== failedId && d.trusted && d.runPermitted);
  return rest.find((d) => r.steps.filter((s) => !r.progress[s.id]?.outcome).every((s) => d.canDo(s))) ?? null;
}
