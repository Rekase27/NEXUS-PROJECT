// NEXUS Gate 1 proof engine (D-054). Throwaway proof code: not product code,
// never carried into packages/. Plain ES modules with no imports, so the same
// file runs unchanged in Node and in a browser (G1-3).
//
// What it follows: execution spec §5 to §11 (run states, transitions,
// protocol, durability points, side effects R1-R4, recovery), workflow spec
// §4 to §7 (graph, five nodes, templates) and connector spec §8 and §9.
// Where those specs leave something Open, the choice made here is a proof
// assumption, marked "ASSUMPTION" and listed in README.md. It decides nothing.

// ---------------------------------------------------------------- states
export const TRANSITIONS = {
  queued: ['starting', 'cancelled'],
  starting: ['running', 'failed', 'cancelled', 'interrupted'], // interrupted: D-055
  running: ['succeeded', 'on_hold', 'failed', 'cancelled', 'interrupted', 'needs_attention'],
  on_hold: ['recovering', 'awaiting_approval', 'failed', 'cancelled'],
  recovering: ['running', 'on_hold', 'failed', 'needs_attention'],
  awaiting_approval: ['recovering', 'on_hold', 'needs_attention'],
  interrupted: ['awaiting_approval', 'needs_attention'],
  needs_attention: ['on_hold', 'failed'],
  succeeded: [], failed: [], cancelled: [],
};
export const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

export class IllegalTransition extends Error {
  constructor(from, to) { super(`No allowed transition ${from} -> ${to} (execution spec §6.3)`); this.from = from; this.to = to; }
}
// A simulated crash: the engine stops at once and writes nothing more.
export class Crash extends Error { constructor(point) { super(`crash at ${point}`); this.point = point; } }
export class PersistError extends Error { constructor(point) { super(`persistence failed at ${point}`); this.point = point; } }

// ---------------------------------------------------------------- policy
// ASSUMPTION (OQ-4): backoff values, total window and the transient set.
export const POLICY = {
  maxAttempts: 3,               // Approved cap (R3, ESR-2)
  backoffMs: [1000, 2000],      // engine-owned backoff (ESR-2); values Open
  maxRetryWindowMs: 30000,      // Open
  transientStatus: [408, 429, 500, 502, 503, 504],
};

// ---------------------------------------------------------------- helpers
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const deepEqual = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
export async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function nexusError(code, message, extra = {}) {
  return { code, message, category: extra.category || 'internal', retryable: !!extra.retryable, outcome: extra.outcome || 'none', ...(extra.nodeId ? { nodeId: extra.nodeId } : {}), ...(extra.details ? { details: extra.details } : {}) };
}
class NodeError extends Error { constructor(err) { super(err.message); this.err = err; } }

// ---------------------------------------------------------------- templates (workflow spec §7)
const MISSING = Symbol('missing');
function parsePath(expr) {
  const m = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)/.exec(expr);
  if (!m) throw new NodeError(nexusError('REFERENCE_INVALID', `Bad reference "${expr}"`, { category: 'reference' }));
  const parts = [m[1]]; let i = m[0].length; const s = expr.trimEnd();
  while (i < s.length) {
    if (s[i] === '.') { const n = /^\.([a-zA-Z_][a-zA-Z0-9_]*)/.exec(s.slice(i)); if (!n) break; parts.push(n[1]); i += n[0].length; }
    else if (s[i] === '[') { const n = /^\[(\d+)\]|^\["((?:[^"\\]|\\.)*)"\]/.exec(s.slice(i)); if (!n) break; parts.push(n[1] !== undefined ? Number(n[1]) : n[2]); i += n[0].length; }
    else break;
  }
  if (i !== s.length) throw new NodeError(nexusError('REFERENCE_INVALID', `Bad reference "${expr}"`, { category: 'reference' }));
  return parts;
}
function lookup(ctx, expr) {
  const p = parsePath(expr); let v;
  if (p[0] === 'input') { v = ctx.input; p.shift(); }
  else if (p[0] === 'nodes') { const id = p[1]; if (p[2] !== 'output' || !(id in ctx.outputs)) return MISSING; v = ctx.outputs[id]; p.splice(0, 3); }
  else if (p[0] === 'vars') { v = ctx.vars; p.shift(); }
  else if (p[0] === 'workflow') { v = ctx.workflow; p.shift(); }
  else if (p[0] === 'execution') { v = ctx.execution; p.shift(); }
  else throw new NodeError(nexusError('REFERENCE_INVALID', `Unknown root in "${expr}"`, { category: 'reference' }));
  for (const k of p) { if (v === null || typeof v !== 'object' || !(k in v)) return MISSING; v = v[k]; }
  return v;
}
export function evalTemplate(str, ctx, { lenient = false } = {}) {
  if (typeof str !== 'string') return str;
  const whole = /^\{\{([^}]*)\}\}$/.exec(str);
  const miss = (expr) => { if (lenient) return MISSING; throw new NodeError(nexusError('REFERENCE_NOT_FOUND', `Nothing at "${expr.trim()}"`, { category: 'reference' })); };
  if (whole) { const v = lookup(ctx, whole[1]); return v === MISSING ? miss(whole[1]) : clone(v); }
  let out = ''; let i = 0;
  while (i < str.length) {
    if (str.startsWith('\\{{', i)) { out += '{{'; i += 3; continue; }
    if (str.startsWith('{{', i)) {
      const end = str.indexOf('}}', i); if (end < 0) throw new NodeError(nexusError('REFERENCE_INVALID', 'Unclosed {{', { category: 'reference' }));
      const expr = str.slice(i + 2, end); const v = lookup(ctx, expr);
      if (v === MISSING) { const r = miss(expr); if (r === MISSING) return MISSING; }
      out += typeof v === 'string' ? v : JSON.stringify(v); i = end + 2; continue;
    }
    out += str[i++];
  }
  return out;
}
const evalDeep = (v, ctx) => (typeof v === 'string' ? evalTemplate(v, ctx) : Array.isArray(v) ? v.map((x) => evalDeep(x, ctx)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, evalDeep(x, ctx)])) : v);

// ---------------------------------------------------------------- nodes (workflow spec §6, connector spec §6.4)
function httpSideEffects(config) { const m = (config.method || 'GET').toUpperCase(); return m === 'GET' || m === 'HEAD' ? 'none' : 'external'; }
export const NODE_TYPES = {
  'core.manual-trigger': { trigger: true, sideEffects: () => 'none', ports: ['main'] },
  'core.http-request': { sideEffects: httpSideEffects, ports: ['main', 'error'], requires: ['network.fetch'] },
  'core.condition': { sideEffects: () => 'none', ports: ['true', 'false', 'error'] },
  'core.transform-json': { sideEffects: () => 'none', ports: ['main', 'error'] },
  'core.save-file': { sideEffects: () => 'local', ports: ['main', 'error'], requiresAny: ['files.write.folder', 'files.offer.download'] },
};

function typeOf(v) { return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v; }
function compare(op, l, r) {
  const mm = () => { throw new NodeError(nexusError('TYPE_MISMATCH', `Can't apply ${op} to ${typeOf(l)} and ${typeOf(r)}`, { category: 'data' })); };
  if (op === 'exists') return l !== MISSING;
  if (op === 'notExists') return l === MISSING;
  if (l === MISSING || r === MISSING) return false;
  switch (op) {
    case 'equals': return deepEqual(l, r);
    case 'notEquals': return !deepEqual(l, r);
    case 'greaterThan': case 'greaterOrEqual': case 'lessThan': case 'lessOrEqual': {
      if (!((typeof l === 'number' && typeof r === 'number') || (typeof l === 'string' && typeof r === 'string'))) mm();
      return op === 'greaterThan' ? l > r : op === 'greaterOrEqual' ? l >= r : op === 'lessThan' ? l < r : l <= r;
    }
    case 'contains': case 'notContains': {
      let has; if (typeof l === 'string' && typeof r === 'string') has = l.includes(r); else if (Array.isArray(l)) has = l.some((x) => deepEqual(x, r)); else mm();
      return op === 'contains' ? has : !has;
    }
    case 'startsWith': case 'endsWith': if (typeof l !== 'string' || typeof r !== 'string') mm(); return op === 'startsWith' ? l.startsWith(r) : l.endsWith(r);
    case 'isEmpty': case 'isNotEmpty': { const e = l === null || l === '' || (Array.isArray(l) && !l.length) || (typeOf(l) === 'object' && !Object.keys(l).length); return op === 'isEmpty' ? e : !e; }
    case 'isTrue': return l === true;
    case 'isFalse': return l === false;
    default: throw new NodeError(nexusError('CONFIG_INVALID', `Unknown operator ${op}`, { category: 'validation' }));
  }
}
function runCondition(config, ctx) {
  const results = (config.rules || []).map((rule) => {
    const l = typeof rule.left === 'string' ? evalTemplate(rule.left, ctx, { lenient: true }) : rule.left;
    const r = typeof rule.right === 'string' ? evalTemplate(rule.right, ctx, { lenient: true }) : rule.right;
    return compare(rule.operator, l, r);
  });
  const ok = (config.match || 'all') === 'any' ? results.some(Boolean) : results.every(Boolean);
  return { port: ok ? 'true' : 'false', output: clone(ctx.input) };
}
function runTransform(config, ctx) {
  if (config.operation === 'build') return { port: 'main', output: evalDeep(config.template, ctx) };
  const src = evalTemplate(config.source, ctx);
  if (config.operation === 'parse') {
    if (typeof src !== 'string') throw new NodeError(nexusError('TYPE_MISMATCH', 'parse needs text', { category: 'data' }));
    try { return { port: 'main', output: JSON.parse(src) }; } catch { throw new NodeError(nexusError('INVALID_JSON', 'Not JSON', { category: 'data' })); }
  }
  if (config.operation === 'stringify') return { port: 'main', output: JSON.stringify(src, null, config.pretty ? 2 : 0) };
  throw new NodeError(nexusError('CONFIG_INVALID', `Unknown operation ${config.operation}`, { category: 'validation' }));
}
function fileContent(config, ctx) {
  const filename = evalTemplate(config.filename, ctx);
  if (typeof filename !== 'string' || !filename.length || filename.length > 200 || /[\\/\u0000-\u001f]/.test(filename) || filename.startsWith('.'))
    throw new NodeError(nexusError('TYPE_MISMATCH', 'Bad file name', { category: 'file' }));
  const content = evalDeep(config.content, ctx); const format = config.format || 'text';
  let text;
  if (format === 'json') text = JSON.stringify(content);
  else if (format === 'text') { if (typeof content !== 'string') throw new NodeError(nexusError('TYPE_MISMATCH', 'text format needs a string', { category: 'file' })); text = content; }
  else throw new NodeError(nexusError('CONFIG_INVALID', 'proof engine supports text and json only', { category: 'validation' }));
  return { filename, text, mimeType: config.mimeType || (filename.endsWith('.json') ? 'application/json' : 'text/plain') };
}

// ---------------------------------------------------------------- validation (workflow spec §9, reduced)
export function validate(wf, capabilities) {
  const errors = []; const ids = new Set(); const byId = {};
  for (const n of wf.nodes || []) {
    if (ids.has(n.id)) errors.push({ code: 'DUPLICATE_ID', path: `/nodes/${n.id}` }); ids.add(n.id); byId[n.id] = n;
    const t = NODE_TYPES[n.type];
    if (!t) { errors.push({ code: 'UNKNOWN_NODE_TYPE', path: `/nodes/${n.id}/type` }); continue; }
    if (n.typeVersion !== 1) errors.push({ code: 'UNSUPPORTED_TYPE_VERSION', path: `/nodes/${n.id}/typeVersion` });
    const req = t.requires || []; for (const c of req) if (!capabilities.includes(c)) errors.push({ code: 'CAPABILITY_MISSING', path: `/nodes/${n.id}`, details: { capability: c } });
    if (t.requiresAny && !t.requiresAny.some((c) => capabilities.includes(c))) errors.push({ code: 'CAPABILITY_MISSING', path: `/nodes/${n.id}`, details: { anyOf: t.requiresAny } });
  }
  const triggers = (wf.nodes || []).filter((n) => NODE_TYPES[n.type]?.trigger);
  if (triggers.length === 0) errors.push({ code: 'TRIGGER_MISSING', path: '/nodes' });
  if (triggers.length > 1) errors.push({ code: 'TRIGGER_MULTIPLE', path: '/nodes' });
  const inputs = new Set();
  for (const e of wf.edges || []) {
    const f = byId[e.from?.node]; const t = byId[e.to?.node];
    if (!f || !t) { errors.push({ code: 'EDGE_INVALID', path: `/edges/${e.id}` }); continue; }
    if (!NODE_TYPES[f.type]?.ports.includes(e.from.port) || e.to.port !== 'main' || NODE_TYPES[t.type]?.trigger) errors.push({ code: 'UNKNOWN_PORT', path: `/edges/${e.id}` });
    if (inputs.has(t.id)) errors.push({ code: 'INPUT_MULTIPLE_EDGES', path: `/edges/${e.id}` }); inputs.add(t.id);
  }
  if (triggers.length === 1) {
    const seen = new Set([triggers[0].id]); const stack = [triggers[0].id];
    while (stack.length) { const id = stack.pop(); for (const e of wf.edges || []) if (e.from.node === id) { if (seen.has(e.to.node)) { errors.push({ code: 'CYCLE', path: `/edges/${e.id}` }); continue; } seen.add(e.to.node); stack.push(e.to.node); } }
    for (const n of wf.nodes || []) if (!seen.has(n.id)) errors.push({ code: 'UNREACHABLE_NODE', path: `/nodes/${n.id}` });
  }
  return errors;
}

// ---------------------------------------------------------------- projection: current state from the append-only journal (execution spec §8.2)
export function project(events) {
  const p = { run: null, state: null, attempts: [], nodes: {}, ops: {}, outputs: {}, decisions: [], plans: [], files: {}, handledErrors: false };
  for (const ev of events) {
    switch (ev.type) {
      case 'run.created': p.run = { runId: ev.runId, workflow: ev.workflow, input: ev.input, submissionId: ev.submissionId }; p.state = 'queued'; break;
      case 'run.state': p.state = ev.to; if (ev.handledErrors) p.handledErrors = true; break;
      case 'attempt.started': p.attempts.push({ attemptId: ev.attemptId, reason: ev.reason }); break;
      case 'node.started': { const n = (p.nodes[ev.nodeId] ||= { state: 'pending', attempts: 0 }); n.state = 'running'; n.attempts += 1; n.lastAttemptId = ev.attemptId; break; }
      case 'node.finished': { const n = p.nodes[ev.nodeId]; n.state = ev.state; n.port = ev.port; n.output = ev.output; n.error = ev.error; if (ev.port) p.outputs[ev.nodeId] = ev.output; break; }
      case 'node.retry': { const n = p.nodes[ev.nodeId]; n.state = 'pending'; n.lastError = ev.error; break; }
      case 'node.skipped': p.nodes[ev.nodeId] = { ...(p.nodes[ev.nodeId] || { attempts: 0 }), state: 'skipped' }; break;
      case 'op.prepared': p.ops[ev.opId] = { opId: ev.opId, nodeId: ev.nodeId, kind: ev.kind, state: 'prepared', intent: ev.intent }; break;
      case 'op.dispatched': p.ops[ev.opId].state = 'dispatched'; break;
      case 'op.outcome': Object.assign(p.ops[ev.opId], { state: ev.outcome, evidence: ev.evidence }); break;
      case 'file.offered': p.files[ev.filename] = { text: ev.text, mimeType: ev.mimeType }; break;
      case 'decision': p.decisions.push(ev); break;
      case 'plan.proposed': p.plans.push(ev.plan); break;
      default: break;
    }
  }
  return p;
}

// ---------------------------------------------------------------- the engine
export function createEngine({ store, http, files, clock, ids, capabilities, faults = null, policy = POLICY }) {
  const hit = async (point, ctx) => { if (faults) await faults(point, ctx); };

  // Every durability point is one atomic append (execution spec §8.1).
  async function persist(runId, point, events, ctx = {}) {
    if (faults && faults.failWrite && faults.failWrite(point, ctx)) throw new PersistError(point);
    await store.append(runId, events);
  }
  async function load(runId) { return project(await store.read(runId)); }
  async function setState(runId, to, extra = {}, point = 'state') {
    const p = await load(runId); if (!TRANSITIONS[p.state]?.includes(to)) throw new IllegalTransition(p.state, to);
    await persist(runId, point, [{ type: 'run.state', from: p.state, to, ...extra }]);
  }

  // 1-2. Accept and persist the run before any node can run.
  async function submit(workflow, input, submissionId) {
    const runId = ids.next('run');
    await persist(runId, 'run-created', [{ type: 'run.created', runId, workflow: clone(workflow), input: clone(input), submissionId }]);
    await hit('run-created', { runId });
    return runId;
  }

  // 3-11. Claim, validate, schedule.
  async function execute(runId, { reason = 'start' } = {}) {
    let p = await load(runId);
    const attemptId = ids.next('att');
    if (p.state === 'queued') {
      // ASSUMPTION (OQ: ownership mechanism Open): a single in-process engine owns the store.
      await persist(runId, 'claim', [{ type: 'run.state', from: 'queued', to: 'starting' }, { type: 'attempt.started', attemptId, reason }]);
      await hit('claimed', { runId });
      const errs = validate(p.run.workflow, capabilities);
      if (errs.length) { await setState(runId, 'failed', { errors: errs }); return load(runId); }
      await setState(runId, 'running', { attemptId }, 'initial-checkpoint');
    } else if (p.state === 'recovering') {
      await persist(runId, 'claim', [{ type: 'attempt.started', attemptId, reason }]);
      // Validate again: the run may have been interrupted before validation finished (D-055).
      const errs = validate(p.run.workflow, capabilities);
      if (errs.length) { await setState(runId, 'failed', { errors: errs }); return load(runId); }
      await setState(runId, 'running', { attemptId });
    } else throw new Error(`execute() needs queued or recovering, got ${p.state}`);
    return schedule(runId, attemptId);
  }

  function frontier(wf, p) {
    // Ready nodes: the input edge comes from a node that emitted on that port. Nodes array order breaks ties (workflow spec §5.4).
    const ready = [];
    for (const n of wf.nodes) {
      const st = p.nodes[n.id]?.state;
      if (st === 'succeeded' || st === 'failed' || st === 'skipped' || st === 'needs_attention') continue;
      if (NODE_TYPES[n.type]?.trigger) { ready.push({ node: n }); continue; }
      const e = wf.edges.find((x) => x.to.node === n.id); if (!e) continue;
      const up = p.nodes[e.from.node];
      if (up && (up.state === 'succeeded' || up.state === 'failed') && up.port === e.from.port) ready.push({ node: n, input: p.outputs[e.from.node] });
    }
    return ready;
  }
  function toSkip(wf, p) {
    const skip = [];
    for (const n of wf.nodes) {
      if (p.nodes[n.id]) continue;
      const e = wf.edges.find((x) => x.to.node === n.id); if (!e) continue;
      const up = p.nodes[e.from.node];
      if (up && (up.state === 'skipped' || ((up.state === 'succeeded' || up.state === 'failed') && up.port !== e.from.port))) skip.push(n.id);
    }
    return skip;
  }

  async function schedule(runId, attemptId) {
    for (;;) {
      let p = await load(runId); const wf = p.run.workflow;
      const skips = toSkip(wf, p);
      if (skips.length) { await persist(runId, 'branch', skips.map((nodeId) => ({ type: 'node.skipped', nodeId }))); continue; }
      const ready = frontier(wf, p);
      if (!ready.length) {
        const unresolved = Object.values(p.ops).some((o) => o.state === 'uncertain' || o.state === 'prepared' || o.state === 'dispatched');
        if (unresolved) { await setState(runId, 'needs_attention', { reason: 'unresolved operation' }); return load(runId); }
        const failedHandled = Object.values(p.nodes).some((n) => n.state === 'failed');
        await setState(runId, 'succeeded', failedHandled ? { handledErrors: true } : {}, 'final');
        return load(runId);
      }
      const { node, input } = ready[0];
      const res = await runNode(runId, attemptId, p, node, input);
      if (res === 'stop') return load(runId);
    }
  }

  async function runNode(runId, attemptId, p, node, input) {
    const wf = p.run.workflow; const type = NODE_TYPES[node.type];
    const maxAttempts = Math.min(node.settings?.retry?.maxAttempts || 1, policy.maxAttempts); // ASSUMPTION (OQ-5): cap, don't reject
    const firstTry = clock.now();
    for (;;) {
      const prev = (await load(runId)).nodes[node.id]?.attempts || 0;
      // 6. Before each node: persist readiness and attempt.
      await persist(runId, 'node-started', [{ type: 'node.started', nodeId: node.id, attemptId, nodeAttempt: prev + 1 }], { nodeId: node.id });
      await hit('node-started', { runId, nodeId: node.id });
      const pNow = await load(runId);
      const ctx = { input: type.trigger ? (pNow.run.input ?? node.config.sampleInput ?? {}) : input, outputs: pNow.outputs, vars: wf.variables || {}, workflow: { id: wf.id, name: wf.name, version: wf.version }, execution: { id: runId, attemptId, startedAt: new Date(clock.start).toISOString() } };
      let result;
      try {
        result = await invoke(runId, node, ctx, type);
      } catch (e) {
        if (e instanceof Crash || e instanceof PersistError) throw e;
        if (e && e.stop) return 'stop';
        const err = e instanceof NodeError ? { ...e.err, nodeId: node.id } : nexusError('INTERNAL', String(e && e.message), { nodeId: node.id });
        const attemptsSoFar = prev + 1;
        if (e.retryEligible && attemptsSoFar < maxAttempts) {
          const delay = policy.backoffMs[Math.min(attemptsSoFar - 1, policy.backoffMs.length - 1)];
          if (clock.now() + delay - firstTry <= policy.maxRetryWindowMs) {
            await persist(runId, 'retry', [{ type: 'node.retry', nodeId: node.id, error: err, backoffMs: delay }]);
            await clock.sleep(delay);
            continue;
          }
        }
        // EX-03 B: error route only after the last attempt fails; no error edge -> run fails.
        const hasErrorEdge = wf.edges.some((x) => x.from.node === node.id && x.from.port === 'error');
        await persist(runId, 'node-result', [{ type: 'node.finished', nodeId: node.id, state: 'failed', port: hasErrorEdge ? 'error' : null, output: hasErrorEdge ? { error: err, input: clone(input) } : undefined, error: err }]);
        await hit('node-result', { runId, nodeId: node.id });
        if (!hasErrorEdge) { await setState(runId, 'failed', { error: err }, 'final'); return 'stop'; }
        await hit('next-node', { runId, nodeId: node.id });
        return 'next';
      }
      await hit('next-node', { runId, nodeId: node.id });
      return 'next';
    }

    async function invoke(runId, node, ctx, type) {
      if (type.trigger) return finish({ port: 'main', output: ctx.input });
      if (node.type === 'core.condition') return finish(runCondition(node.config, ctx));
      if (node.type === 'core.transform-json') return finish(runTransform(node.config, ctx));
      if (node.type === 'core.http-request') return doHttp(runId, node, ctx);
      if (node.type === 'core.save-file') return doFile(runId, node, ctx);
      throw new NodeError(nexusError('UNKNOWN_NODE_TYPE', node.type, { category: 'validation' }));
    }
    async function finish({ port, output }, extra = [], opId = null) {
      const evs = [...extra, { type: 'node.finished', nodeId: node.id, state: 'succeeded', port, output }];
      if (opId) evs.unshift({ type: 'op.outcome', opId, outcome: 'succeeded', evidence: { source: 'response' } });
      await persist(runId, 'node-result', evs, { nodeId: node.id });
      await hit('node-result', { runId, nodeId: node.id });
    }
  }

  async function doHttp(runId, node, ctx) {
    const c = node.config; const method = (c.method || 'GET').toUpperCase();
    const req = { method, url: evalTemplate(c.url, ctx), headers: evalDeep(c.headers || {}, ctx), body: c.body && c.body.type === 'json' ? evalDeep(c.body.value, ctx) : undefined };
    const effects = httpSideEffects(c);
    let opId = null;
    if (effects !== 'none') {
      // 7. No intent, no dispatch.
      opId = ids.next('op');
      await persist(runId, 'op-intent', [{ type: 'op.prepared', opId, nodeId: node.id, kind: 'http', intent: { method, url: req.url } }], { nodeId: node.id });
      await hit('op-intent', { runId, nodeId: node.id, opId });
      await persist(runId, 'op-dispatched', [{ type: 'op.dispatched', opId }], { nodeId: node.id });
      // G1-5: confirm this engine still owns the store right before the effect leaves it.
      await hit('before-send', { runId, nodeId: node.id, opId });
      if (store.checkOwner) await store.checkOwner();
    }
    let res;
    try {
      res = await http.request(req, { runId, opId, onSent: () => hit('op-dispatched', { runId, nodeId: node.id, opId }) });
    } catch (e) {
      if (e instanceof Crash || e instanceof PersistError) throw e;
      const sent = e.phase !== 'before-send';
      if (!opId) {
        // Side-effect-free (GET/HEAD). ASSUMPTION (R2 evidence for GET Open): sideEffects "none" counts as evidence for a transient retry.
        const err = new NodeError(nexusError(e.timeout ? 'TIMEOUT' : 'NETWORK_ERROR', e.message || 'network', { category: e.timeout ? 'timeout' : 'network', retryable: true, outcome: 'none' }));
        err.retryEligible = true; throw err;
      }
      if (!sent) {
        // Proven not dispatched (R1): allowed to retry under the bounded policy.
        await persist(runId, 'op-outcome', [{ type: 'op.outcome', opId, outcome: 'not_dispatched', evidence: { source: 'adapter', phase: 'before-send' } }]);
        const err = new NodeError(nexusError('NETWORK_ERROR', e.message || 'network', { category: 'network', retryable: true, outcome: 'none' }));
        err.retryEligible = true; throw err;
      }
      // Dispatched, outcome unknown (R1): uncertain, never retried (R2). Reconcile (R4).
      await persist(runId, 'op-outcome', [{ type: 'op.outcome', opId, outcome: 'uncertain', evidence: { source: 'adapter', phase: 'after-send', timeout: !!e.timeout } }]);
      await persist(runId, 'node-result', [{ type: 'node.finished', nodeId: node.id, state: 'needs_attention', port: null, error: nexusError(e.timeout ? 'TIMEOUT' : 'NETWORK_ERROR', 'outcome unknown', { outcome: 'uncertain', nodeId: node.id }) }]);
      // HTTP Request v1 has no destination lookup, so reconciliation can't establish the outcome automatically.
      await setState(runId, 'needs_attention', { reason: 'uncertain operation', opId });
      throw Object.assign(new Error('stop'), { stop: true });
    }
    const output = { status: res.status, statusText: res.statusText || '', headers: res.headers || {}, body: res.body };
    if (res.status >= 400 && c.failOnHttpError !== false) {
      const transient = policy.transientStatus.includes(res.status);
      if (opId) {
        // ASSUMPTION (OQ-6): a received error status is a known failure for the operation.
        await persist(runId, 'op-outcome', [{ type: 'op.outcome', opId, outcome: 'failed_known', evidence: { source: 'response', status: res.status } }]);
      }
      const err = new NodeError(nexusError('HTTP_STATUS', `The server answered ${res.status}.`, { category: 'http', retryable: transient, outcome: 'none', details: { status: res.status } }));
      err.retryEligible = transient && !opId; // dispatched and non-idempotent: never (R2)
      throw err;
    }
    return finishNode(runId, node, { port: 'main', output }, opId);
  }

  async function doFile(runId, node, ctx) {
    const { filename: wanted, text, mimeType } = fileContent(node.config, ctx);
    const hash = await sha256(text);
    const opId = ids.next('op');
    const filename = await files.chooseName(wanted, node.config.ifExists || 'rename');
    await persist(runId, 'op-intent', [{ type: 'op.prepared', opId, nodeId: node.id, kind: 'file', intent: { filename, hash, mimeType, bytes: new TextEncoder().encode(text).length } }], { nodeId: node.id });
    await hit('op-intent', { runId, nodeId: node.id, opId });
    await persist(runId, 'op-dispatched', [{ type: 'op.dispatched', opId }], { nodeId: node.id });
    await hit('before-send', { runId, nodeId: node.id, opId });
    if (store.checkOwner) await store.checkOwner();
    const r = await files.save({ filename, text, mimeType, opId, runId, onSent: () => hit('op-dispatched', { runId, nodeId: node.id, opId }) });
    const output = { filename, bytes: new TextEncoder().encode(text).length, mimeType, delivery: r.delivery };
    return finishNode(runId, node, { port: 'main', output }, opId, r.events || []);
  }

  async function finishNode(runId, node, { port, output }, opId, extra = []) {
    const evs = [...extra];
    if (opId) evs.push({ type: 'op.outcome', opId, outcome: 'succeeded', evidence: { source: 'response' } });
    evs.push({ type: 'node.finished', nodeId: node.id, state: 'succeeded', port, output });
    await persist(runId, 'node-result', evs, { nodeId: node.id });
    await hit('node-result', { runId, nodeId: node.id });
  }

  // ------------------------------------------------------------ recovery (execution spec §11)
  // On startup, inspect persisted runs before doing anything else.
  async function startup() {
    const found = [];
    for (const runId of await store.listRuns()) {
      const p = await load(runId);
      if (p.state === 'running' || p.state === 'recovering' || p.state === 'starting') { await setState(runId, 'interrupted', { reason: 'runtime stopped before a known outcome' }); found.push({ runId, from: p.state }); }
      else if (p.state === 'queued') found.push({ runId, from: 'queued' });
    }
    return found;
  }

  async function reconcile(runId, p) {
    const results = [];
    for (const op of Object.values(p.ops)) {
      if (op.state === 'succeeded' || op.state === 'failed_known' || op.state === 'not_dispatched') continue;
      if (op.state === 'prepared') { results.push({ opId: op.opId, outcome: 'not_dispatched', evidence: { source: 'journal', reason: 'no dispatched record' } }); continue; }
      // dispatched or uncertain
      if (op.kind === 'file' && files.verify) {
        const v = await files.verify(op.intent, p);
        results.push({ opId: op.opId, ...v });
      } else results.push({ opId: op.opId, outcome: 'uncertain', evidence: { source: 'none', reason: 'HTTP Request v1 has no destination lookup' } });
    }
    return results;
  }

  function planFor(p) {
    const done = Object.entries(p.nodes).filter(([, n]) => n.state === 'succeeded' || n.state === 'failed' || n.state === 'skipped').map(([id]) => id).sort();
    const redo = Object.entries(p.nodes).filter(([, n]) => n.state === 'running' || n.state === 'pending').map(([id]) => id).sort();
    const ops = Object.values(p.ops).map((o) => ({ opId: o.opId, state: o.state })).sort((a, b) => (a.opId < b.opId ? -1 : 1));
    return { completed: done, rerun: redo, ops, attempts: p.attempts.length };
  }

  async function inspect(runId) {
    let p = await load(runId);
    if (p.state !== 'interrupted' && p.state !== 'on_hold') throw new Error(`inspect needs interrupted or on_hold, got ${p.state}`);
    const rec = await reconcile(runId, p);
    if (rec.length) await persist(runId, 'reconcile', rec.map((r) => ({ type: 'op.outcome', opId: r.opId, outcome: r.outcome, evidence: r.evidence })));
    p = await load(runId);
    if (Object.values(p.ops).some((o) => o.state === 'uncertain')) {
      if (p.state === 'interrupted') await setState(runId, 'needs_attention', { reason: 'uncertain operation after interruption' });
      else { await setState(runId, 'awaiting_approval'); await setState(runId, 'needs_attention', { reason: 'uncertain operation' }); }
      return { state: 'needs_attention', plan: null };
    }
    // A node whose operation is known not dispatched or a known failure runs again; one confirmed done keeps its result.
    const evs = [];
    for (const op of Object.values(p.ops)) {
      const n = p.nodes[op.nodeId];
      if (op.state === 'succeeded' && n && n.state === 'running') evs.push({ type: 'node.finished', nodeId: op.nodeId, state: 'succeeded', port: 'main', output: op.evidence?.output ?? null, reconciled: true });
    }
    if (evs.length) await persist(runId, 'reconcile', evs);
    p = await load(runId);
    const plan = { ...planFor(p) }; plan.planId = (await sha256(JSON.stringify(sortKeys(plan)))).slice(0, 16);
    await persist(runId, 'plan', [{ type: 'plan.proposed', plan }]);
    await setState(runId, 'awaiting_approval', { planId: plan.planId });
    return { state: 'awaiting_approval', plan };
  }

  // A user decision on a needs_attention run (§6.2: only through an auditable user decision).
  async function resolve(runId, { opId, decision, evidence, by = 'user' }) {
    const p = await load(runId); if (p.state !== 'needs_attention') throw new Error(`resolve needs needs_attention, got ${p.state}`);
    const evs = [{ type: 'decision', opId, decision, evidence, by }];
    if (decision === 'fail_run') { await persist(runId, 'decision', evs); await setState(runId, 'failed', { reason: 'user closed the run' }); return load(runId); }
    const op = p.ops[opId];
    if (decision === 'applied') { evs.push({ type: 'op.outcome', opId, outcome: 'succeeded', evidence: { source: 'user', ...evidence } }); evs.push({ type: 'node.finished', nodeId: op.nodeId, state: 'succeeded', port: 'main', output: evidence.output ?? null, reconciled: true }); }
    else if (decision === 'not_applied') { evs.push({ type: 'op.outcome', opId, outcome: 'failed_known', evidence: { source: 'user', ...evidence } }); evs.push({ type: 'node.retry', nodeId: op.nodeId, error: { code: 'RECONCILED_NOT_APPLIED' } }); }
    await persist(runId, 'decision', evs);
    await setState(runId, 'on_hold', { reason: 'user resolved the operation' });
    return load(runId);
  }

  // Approval binds to the exact plan (T5): a stale plan is refused.
  async function approve(runId, planId) {
    const p = await load(runId); if (p.state !== 'awaiting_approval') throw new Error(`approve needs awaiting_approval, got ${p.state}`);
    const current = { ...planFor(p) }; const id = (await sha256(JSON.stringify(sortKeys(current)))).slice(0, 16);
    if (id !== planId) { await setState(runId, 'on_hold', { reason: 'plan changed; approve again' }); return { refused: true }; }
    await persist(runId, 'decision', [{ type: 'decision', decision: 'approve', planId, by: 'user' }]);
    await setState(runId, 'recovering', { planId });
    return execute(runId, { reason: 'recovery' });
  }

  return { submit, execute, startup, inspect, resolve, approve, load, store };
}
