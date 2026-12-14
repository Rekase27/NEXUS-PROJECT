// G1-11 browser store: the same export format (pack.mjs) on IndexedDB, as the
// PWA would use it. Proof code only. Import is one readwrite transaction, so it
// is all or nothing; abortAfter (test hook) aborts it part-way.
import * as P from './pack.mjs';
const NAME = 'nexus-g1-11';
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('workflows', { keyPath: 'id' }); r.result.createObjectStore('runs', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error || new Error('aborted')); t.onabort = () => rej(t.error || new Error('aborted')); });
const all = async (db, s) => { const t = db.transaction(s); const r = t.objectStore(s).getAll(); await done(t); return r.result; };

export async function reset() { await new Promise((res) => { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); }); }
export async function list() { const db = await open(); const out = { wf: (await all(db, 'workflows')).map((w) => ({ id: w.id, version: w.version, hash: w.hash, enabled: w.enabled, grants: w.grants ?? null, credentialRef: w.credentialRef ?? null, origin: w.origin })).sort((a, b) => a.id.localeCompare(b.id)), runs: (await all(db, 'runs')).map((r) => ({ id: r.id, status: r.status })).sort((a, b) => a.id.localeCompare(b.id)) }; db.close(); return out; }
async function existing(db) { return { workflows: new Map((await all(db, 'workflows')).map((w) => [w.id, { version: w.version, hash: w.hash }])), runs: new Set((await all(db, 'runs')).map((r) => r.id)) }; }

export async function saveWorkflow(w) {
  const db = await open(); const t = db.transaction('workflows', 'readwrite', { durability: 'strict' });
  const hash = await P.hashOf({ id: w.id, version: w.version ?? 1, name: w.name, definition: P.strip(w.definition) });
  t.objectStore('workflows').put({ ...w, version: w.version ?? 1, hash, enabled: 1, origin: 'local' }); await done(t); db.close();
}
export async function preview(text) { const pkg = await P.verifyPackage(text); const db = await open(); const p = await P.previewImport(pkg, await existing(db)); db.close(); return p; }
export async function importText(text, { abortAfter = 0 } = {}) {
  const pkg = await P.verifyPackage(text); const db = await open();
  const ex = await existing(db); const p = await P.previewImport(pkg, ex); const add = new Map(p.add.map((a) => [a.id, a]));
  const t = db.transaction(['workflows', 'runs'], 'readwrite', { durability: 'strict' }); const fin = done(t);
  let n = 0; const step = () => { if (abortAfter && ++n >= abortAfter) t.abort(); };
  try {
    for (const w of pkg.body.workflows) if (add.has(w.id)) { t.objectStore('workflows').put({ id: w.id, version: w.version, name: w.name, definition: w.definition, hash: add.get(w.id).hash, enabled: 0, origin: 'imported' }); step(); }
    for (const r of pkg.body.history) if (!ex.runs.has(r.id)) { t.objectStore('runs').put({ ...r, status: P.FINAL.includes(r.status) ? r.status : 'imported_history', note: 'imported' }); step(); }
  } catch (e) { /* put after abort throws; the abort is what we wait for */ }
  try { await fin; } finally { db.close(); }
  return p;
}
export async function exportText(createdAt) {
  const db = await open(); const wf = await all(db, 'workflows'); const runs = await all(db, 'runs'); db.close();
  return (await P.makePackage({ workflows: wf.map((w) => ({ id: w.id, version: w.version, name: w.name, definition: w.definition })), history: runs.map((r) => ({ id: r.id, workflow: r.workflow, status: r.status, startedAt: r.startedAt, finishedAt: r.finishedAt, summary: r.summary })) }, { createdAt })).text;
}
export async function deleteWorkflow(id) { const db = await open(); const t = db.transaction('workflows', 'readwrite', { durability: 'strict' }); t.objectStore('workflows').delete(id); await done(t); db.close(); }
