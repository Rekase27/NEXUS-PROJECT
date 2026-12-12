// IndexedDB journal for the browser (the PWA's store). Each append is one
// readwrite transaction with strict durability where supported, and resolves
// only on the transaction's complete event (database spec §6.1, Proposed).
export async function idbStore(name) {
  const db = await new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('journal', { keyPath: ['run', 'seq'] });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = (mode) => db.transaction('journal', mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
  const done = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted')); });
  const range = (run) => IDBKeyRange.bound([run, 0], [run, Infinity]);
  return {
    kind: 'indexeddb',
    async append(run, events) {
      const t = tx('readwrite'); const s = t.objectStore('journal'); const fin = done(t);
      const cur = s.openCursor(range(run), 'prev');
      cur.onsuccess = () => { let seq = cur.result ? cur.result.value.seq : 0; for (const ev of events) s.add({ run, seq: ++seq, ev: JSON.parse(JSON.stringify(ev)) }); };
      await fin;
    },
    async read(run) {
      const t = tx('readonly'); const r = t.objectStore('journal').getAll(range(run));
      await done(t); return r.result.map((x) => x.ev);
    },
    async listRuns() {
      const t = tx('readonly'); const r = t.objectStore('journal').getAllKeys();
      await done(t); return [...new Set(r.result.map((k) => k[0]))];
    },
    close() { db.close(); },
  };
}
export async function deleteAll(prefix) {
  const dbs = indexedDB.databases ? await indexedDB.databases() : [];
  await Promise.all(dbs.filter((d) => d.name.startsWith(prefix)).map((d) => new Promise((res) => { const r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = () => res(); })));
}
