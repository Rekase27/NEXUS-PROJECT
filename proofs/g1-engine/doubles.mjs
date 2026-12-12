// Test doubles shared by both runtimes (testing standards §5.2, §6). No imports.
import { Crash, sha256 } from './engine.mjs';

// An append-only journal in memory. Each append is atomic. Durable stores
// (SQLite in Node, IndexedDB in the browser) implement the same three methods.
export function memoryStore() {
  const runs = new Map();
  return {
    kind: 'memory',
    async append(runId, events) { const j = runs.get(runId) || []; runs.set(runId, j.concat(JSON.parse(JSON.stringify(events)))); },
    async read(runId) { return JSON.parse(JSON.stringify(runs.get(runId) || [])); },
    async listRuns() { return [...runs.keys()]; },
  };
}

export function seededIds() { const n = {}; return { next(prefix) { n[prefix] = (n[prefix] || 0) + 1; return `${prefix}_${String(n[prefix]).padStart(4, '0')}`; } }; }
export function fakeClock(start = Date.UTC(2026, 11, 12, 9, 0, 0)) { let t = start; return { start, now: () => t, async sleep(ms) { t += ms; }, slept: [] }; }

// HTTP double: recorded responses keyed by "METHOD URL", served in order; the
// last one repeats. A response may instead be a failure:
//   { fail: "before-send" }  nothing left the runtime
//   { fail: "after-send" }   the request may have arrived; no response
//   { fail: "timeout" }      the request arrived; no answer in time
// The "world" log records every request that reached the destination and
// whether a durable dispatched record existed when it arrived.
export function httpDouble(routes, store, { preload = [], onArrive = null } = {}) {
  const served = {}; const world = [...preload];
  return {
    world,
    async request(req, { runId, opId, onSent }) {
      const key = `${req.method} ${req.url}`;
      const list = routes[key]; if (!list) throw Object.assign(new Error(`no route for ${key}`), { phase: 'before-send' });
      const i = served[key] || 0; served[key] = i + 1; const r = list[Math.min(i, list.length - 1)];
      if (r.fail === 'before-send') throw Object.assign(new Error('connection refused'), { phase: 'before-send' });
      // The request reaches the destination: check the durable record exists first (testing standards §5.1 pass condition).
      let recorded = null;
      if (opId) { const evs = await store.read(runId); recorded = evs.some((e) => e.type === 'op.dispatched' && e.opId === opId); }
      const entry = { key, opId, recorded, body: req.body }; world.push(entry); if (onArrive) onArrive(entry);
      await onSent();
      if (r.fail === 'after-send') throw Object.assign(new Error('connection reset'), { phase: 'after-send' });
      if (r.fail === 'timeout') throw Object.assign(new Error('timed out'), { phase: 'after-send', timeout: true });
      return { status: r.status, statusText: r.statusText || '', headers: r.headers || {}, body: r.body };
    },
  };
}

// The PWA's Save File: the file is kept with the execution and offered
// (ESR-6). Keeping it is part of the node's result write, so it is atomic.
export function offeredFiles() {
  return {
    capability: 'files.offer.download',
    async chooseName(name) { return name; },
    async save({ filename, text, mimeType, onSent }) { await onSent(); return { delivery: 'offered', events: [{ type: 'file.offered', filename, text, mimeType }] }; },
    async verify(intent, p) {
      const f = p.files[intent.filename];
      if (f && (await sha256(f.text)) === intent.hash) return { outcome: 'succeeded', evidence: { source: 'journal', output: { filename: intent.filename, bytes: intent.bytes, mimeType: intent.mimeType, delivery: 'offered' } } };
      return { outcome: 'not_dispatched', evidence: { source: 'journal', reason: 'file not kept with the run' } };
    },
    async list(p) { const out = {}; for (const [k, v] of Object.entries(p.files)) out[k] = await sha256(v.text); return out; },
  };
}

// Fault controller (testing standards §5.1). mode "crash": throw Crash right
// after the named point; mode "persist": make the write at that point fail.
export function faultAt(point, mode, { nth = 1, nodeId = null } = {}) {
  let seen = 0; let wseen = 0;
  const match = (p, ctx) => p === point && (!nodeId || ctx.nodeId === nodeId);
  const f = async (p, ctx) => { if (mode === 'crash' && match(p, ctx) && ++seen === nth) throw new Crash(p); };
  f.failWrite = (p, ctx) => mode === 'persist' && match(p, ctx) && ++wseen === nth;
  return f;
}
