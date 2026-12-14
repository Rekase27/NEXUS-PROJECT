// G1-11 backup encryption, browser part (Chromium): backups made in Node open in
// the browser and the other way round, and nothing secret is left in browser
// storage after a restore. Chromium is not Safari: the iPad still needs its own
// run. Usage: node browser.mjs (uses the machine's Playwright)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../g1-6-device-trust/trust.mjs';
import * as B from './backup.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const proofs = path.dirname(here);
const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript' };
const server = createServer((q, s) => {
  const u = q.url.split('?')[0];
  const m = u.match(/^\/(g1-11-backup-crypto|g1-6-device-trust)\/([\w.-]*)$/);
  if (!m) { s.writeHead(404); s.end(); return; }
  let body; try { body = fs.readFileSync(path.join(proofs, m[1], m[2] || 'index.html')); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[path.extname(m[2] || 'index.html')] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const results = []; const observations = {};
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const env = 'env-g1-11c-browser';
const SECRET_TEXT = 'snapshot g1-11c browser ' + 'x'.repeat(100);

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${server.address().port}/g1-11-backup-crypto/`); await page.waitForFunction(() => window.g1_11c);
const P = (fn, ...a) => page.evaluate(([f, args]) => window.g1_11c[f](...args), [fn, a]);

// Devices: a Node device (say a server) and the browser device, on one list.
const nodeDev = await T.softwareKey(); const rec = await T.softwareKey();
const pageDev = await P('makeDevice');
const g = await T.genesis(nodeDev, { env, name: 'Server', platform: 'linux', recoveryPub: rec.pub, at: 1000 });
const a1 = await T.addEntry(nodeDev, await T.entryHash(g), { env, device: pageDev, name: 'Browser', platform: 'web', at: 2000 });
const entries = [g, a1];
const history = await B.deviceHistory(entries, await T.computeState(entries, { env }));
const kit = await B.makeBackupCode();

const fNode = await B.sealBackup(new TextEncoder().encode(SECRET_TEXT), { recipientPub: kit.pub, device: nodeDev, env, at: 3000 });
const inPage = await P('open', fNode, kit.code, entries, env);
record('a backup made in Node opens in the browser with the code', inPage.text === SECRET_TEXT && inPage.label.device === 'Server', inPage.refused);
const fPage = await P('seal', SECRET_TEXT, kit.pub, env, 4000);
const inNode = await B.openBackup(fPage, kit.code, history, { env }).then((r) => new TextDecoder().decode(r.snapshot)).catch((e) => e.code);
record('a backup made in the browser (public key only) opens in Node', inNode === SECRET_TEXT && !JSON.stringify(fPage).includes('g1-11c browser'));

const other = await B.makeBackupCode();
const flip = JSON.parse(JSON.stringify(fNode)); { const b = T.unb64u(flip.ct); b[3] ^= 1; flip.ct = T.b64u(b); }
const out = { wrongCode: (await P('open', fNode, other.code, entries, env)).refused, changedByte: (await P('open', flip, kit.code, entries, env)).refused, unknownDevice: (await P('open', await B.sealBackup(new Uint8Array(8), { recipientPub: kit.pub, device: await T.softwareKey(), env, at: 5000 }), kit.code, entries, env)).refused };
record('the browser refuses a wrong code, a changed byte and an unknown device, with the same reasons as Node', out.wrongCode === 'wrong-code' && out.changedByte === 'damaged' && out.unknownDevice === 'unknown-device', out);

const st = await P('storage');
const dump = JSON.stringify(st);
record('after opening backups, nothing is in browser storage: no localStorage, sessionStorage, IndexedDB, cache or cookie', st.localStorage.length === 0 && st.sessionStorage.length === 0 && (st.indexedDB === 'n/a' || st.indexedDB.length === 0) && st.caches.length === 0 && st.cookies === '' && !dump.includes(kit.code.slice(0, 9)), st);

observations.timing20MB = await P('timing', 20, kit.pub, kit.code, entries, env);
console.log('OBSERVATION  20 MB backup in Chromium:', JSON.stringify(observations.timing20MB));
record('no page errors', errors.length === 0, errors);
const version = browser.version();
await browser.close(); server.close();
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED.` : `All ${results.length} checks passed.`);
fs.writeFileSync(path.join(here, `evidence-chromium-${process.platform}.json`), JSON.stringify({ proof: 'G1-11 backup encryption (D-068), Chromium', recordedAt: new Date().toISOString(), runtime: { node: process.version, browser: version, platform: process.platform }, results, observations }, null, 2) + '\n');
process.exit(failed ? 1 : 0);
