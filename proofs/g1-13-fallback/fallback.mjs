// G1-13 part 3 candidate: priority fallback for NEW runs across several runtimes
// (architecture §15.2; Handover Section E; D-047). Proof code only. It selects no
// coordinator, lease, transport, message format or number: the coordinator
// mechanism is Gate 4 design (Open). Trust comes from the real G1-6 device list.
//
// Approved rules tested:
// - Eligibility always comes before preference, in this order: (1) workflow
//   requirements, (2) capability and connector compatibility, (3) trust and
//   permissions, (4) locality, (5) fresh availability. An ineligible runtime is
//   skipped whatever its priority.
// - Then preference: workflow-specific, then the workspace's, then the default
//   fallback order the user configured. No hard-coded ranking.
// - If none qualifies, the run is queued under an expiry policy and the user is told.
// - Fallback never moves an active run. Losing or revoking a runtime pauses its
//   run for reconciliation; it is not reassigned.
// - Every assignment binds workspace, Run ID, attempt, workflow version, runtime,
//   coordinator authority, required capabilities and authorization.
//
// ASSUMPTIONS: a runtime is fresh if seen in the last 2 minutes; the queue expires
// after 1 hour; preference lists are joined in order (workflow, workspace, default)
// rather than a workflow list being exclusive; one shared assignment ledger with
// generation fencing (the D-056 pattern) stands in for the Gate 4 coordinator.
export const FRESH_MS = 2 * 60_000;
export const QUEUE_EXPIRY_MS = 60 * 60_000;
const AVAILABLE = new Set(['Available', 'Limited']);

// The five eligibility steps, in order. Returns the first reason it fails, or null.
export function ineligible(rt, wf, { trusted, now }) {
  for (const c of wf.requires ?? []) if (!rt.verifiedCapabilities.has(c)) return `1 requirements: lacks verified capability ${c}`;
  for (const [con, v] of Object.entries(wf.connectors ?? {})) if (!(rt.connectors[con] ?? []).includes(v)) return `2 compatibility: no ${con} v${v}`;
  if (!trusted.has(rt.id)) return '3 trust: not on the trusted device list';
  if (!rt.runPermitted) return '3 permissions: paired, but not allowed to run workflows';
  for (const res of wf.local ?? []) if (!rt.resources.has(res)) return `4 locality: ${res} is not on this runtime`;
  if (now - rt.lastSeen > FRESH_MS) return '5 availability: not seen recently';
  if (!AVAILABLE.has(rt.status)) return `5 availability: ${rt.status}`;
  return null;
}

// Preference order (after eligibility): workflow list, then workspace list, then default.
export function preferenceOrder(wf, prefs) {
  const out = [];
  for (const id of [...(wf.prefer ?? []), ...(prefs.workspace ?? []), ...(prefs.default ?? [])]) if (!out.includes(id)) out.push(id);
  return out;
}
export function choose(wf, runtimes, prefs, ctx) {
  const reasons = {};
  for (const rt of runtimes) { const r = ineligible(rt, wf, ctx); if (r) reasons[rt.id] = r; }
  const eligible = runtimes.filter((rt) => !reasons[rt.id]);
  const order = preferenceOrder(wf, prefs);
  const pick = order.map((id) => eligible.find((rt) => rt.id === id)).find(Boolean) ?? null;
  return { pick, reasons, eligible: eligible.map((r) => r.id) };
}

// The assignment ledger: one record per run, written only by the current
// coordinator (generation fencing). Stands in for the Gate 4 mechanism.
export function ledger() {
  let gen = 0; const runs = new Map(); const refused = [];
  return {
    takeAuthority() { return ++gen; },
    get gen() { return gen; },
    write(g, fn) { if (g !== gen) { refused.push({ g, current: gen }); throw new Error(`stale coordinator ${g}, current ${gen}`); } return fn(runs); },
    runs, refused,
  };
}

// A runtime: re-checks what it is asked to do, remembers the newest coordinator
// generation it has seen, and runs each run once.
export function runtime(base) {
  const rt = { ...base, highestGen: 0, owned: new Map(), executed: [] };
  rt.offer = (a) => {
    if (a.coordinatorGen < rt.highestGen) return { ok: false, why: 'older coordinator' };
    rt.highestGen = a.coordinatorGen;
    if (a.runtime !== rt.id) return { ok: false, why: 'not addressed to this runtime' };
    for (const c of a.capabilities) if (!rt.verifiedCapabilities.has(c)) return { ok: false, why: `capability ${c} no longer available` };
    const key = `${a.run}#${a.attempt}`;
    if (rt.owned.has(key)) return { ok: true, duplicate: true }; // a repeated offer: acknowledged, not run again
    rt.owned.set(key, a); rt.executed.push(key);
    return { ok: true };
  };
  return rt;
}

// The coordinator: assigns new runs. Never moves an assigned run.
export function coordinator({ L, workspace, notify }) {
  const gen = L.takeAuthority();
  const c = {
    gen,
    request(run, wf, version, now) { L.write(gen, (runs) => { if (!runs.has(run)) runs.set(run, { run, wf, version, status: 'queued', queuedAt: now, attempt: 1, tried: [] }); }); },
    tick(runtimes, prefs, now, ctx) {
      for (const r of [...L.runs.values()].filter((x) => x.status === 'queued')) {
        if (now - r.queuedAt > QUEUE_EXPIRY_MS) { L.write(gen, () => { r.status = 'expired'; }); notify({ run: r.run, event: 'expired', after: QUEUE_EXPIRY_MS }); continue; }
        // Offer to the best eligible runtime; if it rejects, fall back to the next at once.
        // Each pass starts afresh, so a runtime that rejected earlier can be offered again later.
        r.tried = [];
        for (;;) {
          const pool = runtimes.filter((rt) => !r.tried.includes(rt.id));
          const { pick, reasons } = choose(r.wf, pool, prefs, { ...ctx, now });
          if (!pick) { if (!r.notified) { notify({ run: r.run, event: 'queued: no eligible runtime', reasons }); r.notified = true; } break; }
          const a = { workspace, run: r.run, attempt: r.attempt, workflowVersion: r.version, runtime: pick.id, coordinatorGen: gen, capabilities: r.wf.requires ?? [], authorization: `run:${r.wf.id}` };
          L.write(gen, () => { r.status = 'offered'; r.assignment = a; });
          const ack = pick.offer(a);
          if (ack.ok) { L.write(gen, () => { r.status = 'assigned'; r.owner = pick.id; }); break; }
          L.write(gen, () => { r.status = 'queued'; r.tried.push(pick.id); r.lastRejection = ack.why; });
        }
      }
    },
    // A runtime is lost or revoked: its active runs are paused for reconciliation, never reassigned.
    runtimeLost(id, why) { for (const r of L.runs.values()) if (r.owner === id && r.status === 'assigned') L.write(gen, () => { r.status = 'needs_attention'; r.note = `${why}; not moved to another runtime`; }); },
  };
  return c;
}
