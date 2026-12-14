// G1-11 candidate export format, shared by every runtime (Node and the browser).
// Proof code only; it approves no format, field, number or design
// (database spec §11.1, OQ-D8, OQ-D10). Uses Web Crypto only, so the same file
// runs in Node and in a browser engine.
//
// Candidate rules (Proposed):
// 1. A package is JSON: { format, version, createdAt, categories, body, integrity }.
//    integrity.digest is SHA-256 over the canonical JSON of everything else.
//    It finds damage (a cut-off download, a changed byte), not a deliberate
//    edit: anyone can recompute it. Proving who made a package needs a
//    signature (G1-6 device keys); that is Open.
// 2. A reader refuses a package whose version is newer than it supports, and
//    says to update. It never guesses.
// 3. A package never carries credentials, credential references, permissions
//    granted on a device, device-trust material, ownership or runnable work.
//    Export strips them; import refuses a package that still has any.
// 4. Import shows a preview first. New workflows are added; the same ID and
//    version with the same content is skipped; anything else with the same ID
//    is a conflict, reported and never overwritten. History comes in as
//    history only. Imported workflows arrive switched off, with no
//    credentials and no permissions, until the user sets them up.
export const FORMAT = 'nexus-export';
export const SUPPORTED_VERSION = 1;
export const MAX_BYTES = 50 * 1024 * 1024; // ASSUMPTION
export const FINAL = ['done', 'failed', 'cancelled'];

// Keys whose values must never leave the device, and value shapes that look
// like a secret. ASSUMPTION: a starting list, not a complete one. Guessing by
// name is a stand-in: the real list must come from the node manifests, which
// say which fields are secret (connector spec). See finding F3.
const STRIP_KEYS = /^(credentialRef|credential_ref|credential|apiKey|api_key|token|accessToken|refreshToken|password|secret|privateKey|private_key|pairingSecret|recoveryKey|deviceKey|grants|permissions|ownerDevice|owner_device|generation)$/i;
const SECRET_VALUE = /sk-(or-v1|ant|proj)-[A-Za-z0-9_-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./;

export function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const hashOf = (v) => sha256(canonical(v));

// Remove everything device-bound from a value; report what was removed.
export function strip(v, removed = [], at = '') {
  if (Array.isArray(v)) return v.map((x, i) => strip(x, removed, `${at}[${i}]`));
  if (v && typeof v === 'object') {
    if (typeof v.kty === 'string' && 'd' in v) { removed.push(at || 'key'); return null; } // a private JWK
    const out = {};
    for (const [k, x] of Object.entries(v)) { if (STRIP_KEYS.test(k)) { removed.push(`${at}.${k}`); continue; } out[k] = strip(x, removed, `${at}.${k}`); }
    return out;
  }
  if (typeof v === 'string' && SECRET_VALUE.test(v)) { removed.push(at); return '[removed]'; }
  return v;
}
// Anything device-bound left in a value? (Used on import, after stripping on export.)
export function findForbidden(v, at = '', hits = []) {
  if (Array.isArray(v)) v.forEach((x, i) => findForbidden(x, `${at}[${i}]`, hits));
  else if (v && typeof v === 'object') {
    if (typeof v.kty === 'string' && 'd' in v) hits.push(at || 'key');
    for (const [k, x] of Object.entries(v)) { if (STRIP_KEYS.test(k)) hits.push(`${at}.${k}`); findForbidden(x, `${at}.${k}`, hits); }
  } else if (typeof v === 'string' && SECRET_VALUE.test(v)) hits.push(at);
  return hits;
}

// body: { workflows: [{ id, version, name, definition }], history: [{ id, workflow, status, startedAt, finishedAt, summary }] }
export async function makePackage(body, { categories = ['workflows', 'history'], createdAt = new Date().toISOString() } = {}) {
  const removed = [];
  const clean = {
    workflows: (body.workflows ?? []).map((w) => ({ id: w.id, version: w.version, name: w.name, definition: strip(w.definition, removed, `workflow ${w.id}`) })),
    history: (body.history ?? []).map((r) => ({ id: r.id, workflow: r.workflow, status: FINAL.includes(r.status) ? r.status : 'not finished when exported', startedAt: r.startedAt ?? null, finishedAt: FINAL.includes(r.status) ? r.finishedAt ?? null : null, summary: strip(r.summary ?? null, removed, `run ${r.id}`) })),
  };
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); // same order on every runtime
  clean.workflows.sort(byId); clean.history.sort(byId);
  const pkg = { format: FORMAT, version: SUPPORTED_VERSION, createdAt, categories, body: clean };
  pkg.integrity = { alg: 'SHA-256', digest: await hashOf(pkg) };
  return { pkg, text: JSON.stringify(pkg), removed };
}

export class ImportRefused extends Error { constructor(code, detail) { super(`${code}${detail ? ': ' + detail : ''}`); this.code = code; this.detail = detail; } }
const isStr = (x) => typeof x === 'string' && x.length > 0;

// Check a package before anything is shown or written. Returns the parsed package.
export async function verifyPackage(text) {
  if (typeof text !== 'string') throw new ImportRefused('not-a-file');
  if (text.length > MAX_BYTES) throw new ImportRefused('too-large', `${text.length} bytes`);
  let pkg; try { pkg = JSON.parse(text); } catch { throw new ImportRefused('damaged', 'not readable as JSON (cut off or not a NEXUS export)'); }
  if (!pkg || pkg.format !== FORMAT) throw new ImportRefused('not-nexus');
  if (!Number.isInteger(pkg.version) || pkg.version < 1) throw new ImportRefused('malformed', 'version');
  if (pkg.version > SUPPORTED_VERSION) throw new ImportRefused('newer-version', `made by a newer NEXUS (format ${pkg.version}); update to import it`);
  if (!pkg.integrity || pkg.integrity.alg !== 'SHA-256' || !isStr(pkg.integrity.digest)) throw new ImportRefused('malformed', 'integrity');
  const { integrity, ...rest } = pkg;
  if ((await hashOf(rest)) !== integrity.digest) throw new ImportRefused('damaged', 'the content does not match its checksum');
  const b = pkg.body;
  if (!b || !Array.isArray(b.workflows) || !Array.isArray(b.history)) throw new ImportRefused('malformed', 'body');
  for (const w of b.workflows) if (!isStr(w.id) || !Number.isInteger(w.version) || !isStr(w.name) || typeof w.definition !== 'object') throw new ImportRefused('malformed', `workflow ${w?.id}`);
  for (const r of b.history) if (!isStr(r.id) || !isStr(r.workflow) || !isStr(r.status)) throw new ImportRefused('malformed', `run ${r?.id}`);
  const ids = b.workflows.map((w) => w.id); if (new Set(ids).size !== ids.length) throw new ImportRefused('malformed', 'a workflow ID appears twice');
  const hits = findForbidden(b);
  if (hits.length) throw new ImportRefused('contains-secret', `${hits.length} field(s), e.g. ${hits[0]}`);
  return pkg;
}

// existing: { workflows: Map(id -> { version, hash }), runs: Set(id) }
export async function previewImport(pkg, existing) {
  const p = { add: [], skip: [], conflicts: [], history: { add: 0, skip: 0, unfinished: 0 }, notIncluded: ['credentials', 'credential references', 'permissions granted on a device', 'device trust and pairing', 'run ownership', 'runnable work'] };
  for (const w of pkg.body.workflows) {
    const mine = existing.workflows.get(w.id); const h = await hashOf(w);
    if (!mine) p.add.push({ id: w.id, version: w.version, name: w.name, hash: h });
    else if (mine.version === w.version && mine.hash === h) p.skip.push(w.id);
    else p.conflicts.push({ id: w.id, yours: mine.version, theirs: w.version, sameVersionDifferentContent: mine.version === w.version });
  }
  for (const r of pkg.body.history) {
    if (existing.runs.has(r.id)) p.history.skip++; else p.history.add++;
    if (!FINAL.includes(r.status)) p.history.unfinished++;
  }
  return p;
}
