// G1-11 browser part, in Chromium: the export format on IndexedDB (the PWA's
// store), checked against the Node worker. Chromium is not Safari: the iPad
// still needs its own run. Usage: node browser.mjs (uses the machine's Playwright)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './lifecycle.mjs';
import * as P from './pack.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript' };
const server = createServer((q, s) => {
  const f = q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0].slice(1);
  if (!/^[\w.-]+$/.test(f)) { s.writeHead(404); s.end(); return; }
  let body; try { body = fs.readFileSync(path.join(here, f)); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const results = []; const observations = {};
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-11b-'));
const SECRET = 'sk-or-v1-FAKE-g1-11-' + 'q'.repeat(40);
const MARKER = 'MARKER-g1-11-idb-delete-me-41be';
const AT = '2026-12-14T12:00:00Z';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A package from the Node worker.
const src = openStore(path.join(root, 'src'));
await src.saveWorkflow({ id: 'wf-digest', name: 'Daily digest', definition: { nodes: [{ type: 'http', auth: { credentialRef: 'cred:example' } }] }, grants: { hosts: ['api.example.test'] }, credentialRef: 'cred:ai' });
await src.saveWorkflow({ id: 'wf-files', version: 3, name: 'File tidy', definition: { nodes: [{ type: 'file', folder: '~/Reports' }] } });
src.addRun({ id: 'run-1', workflow: 'wf-digest', status: 'done', started: 1, finished: 2, summary: { note: `Bearer ${SECRET}` }, ops: ['ok'] });
src.addRun({ id: 'run-3', workflow: 'wf-files', status: 'running', started: 3, ops: [null] });
const { text } = await src.exportPackage({ createdAt: AT });
const nodeSide = openStore(path.join(root, 'node-import')); const nodePreview = (await nodeSide.previewImport(text)).preview; await nodeSide.importPackage(text);
const nodeRows = { wf: nodeSide.db.prepare('SELECT id, version, hash, enabled, grants, credential_ref AS credentialRef, origin FROM workflows ORDER BY id').all().map((w) => ({ ...w })), runs: nodeSide.db.prepare('SELECT id, status FROM runs ORDER BY id').all().map((r) => ({ ...r })) };
const nodeReexport = (await nodeSide.exportPackage({ createdAt: AT })).text;

const profile = path.join(root, 'profile');
const ctx = await chromium.launchPersistentContext(profile, { headless: true });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.g1_11);
const B = (fn, ...a) => page.evaluate(([f, args]) => window.g1_11[f](...args).catch((e) => ({ refused: e?.code ?? String(e?.message ?? e) })), [fn, a]);

await B('reset');
const bp = await B('preview', text);
record('the browser preview of a Node export matches the Node preview', same(bp, nodePreview), { add: bp.add?.map((x) => x.id), history: bp.history });
await B('importText', text);
const rows = await B('list');
record('imported into IndexedDB: same workflows and checksums as the Node import, switched off, no credentials or permissions', same(rows, nodeRows), rows.wf);
const bText = await B('exportText', AT);
record('exported again from the browser and from Node: the same bytes', bText === nodeReexport, { browser: JSON.parse(bText).integrity.digest.slice(0, 16), node: JSON.parse(nodeReexport).integrity.digest.slice(0, 16) });
const back = openStore(path.join(root, 'back')); await back.importPackage(bText);
record('a browser export imports into the Node worker', back.db.prepare('SELECT COUNT(*) c FROM workflows').get().c === 2);

// All or nothing: abort part-way.
await B('reset'); await B('saveWorkflow', { id: 'keep', name: 'Mine', definition: {} });
const before = await B('list');
const ab = await B('importText', text, { abortAfter: 2 });
const after = await B('list');
record('an import aborted part-way leaves IndexedDB exactly as it was', !!ab.refused && same(before, after), { result: ab.refused });
await B('importText', text);
record('the same import then succeeds', (await B('list')).wf.length === 3);

// Same refusals as Node.
const rehash = async (o) => { const { integrity, ...rest } = o; return JSON.stringify({ ...rest, integrity: { alg: 'SHA-256', digest: await P.hashOf(rest) } }); };
const c = () => JSON.parse(text);
const newer = c(); newer.version = 2; const missing = c(); delete missing.body.workflows[0].name; const sneak = c(); sneak.body.workflows[0].definition.nodes[0].headers = { Authorization: `Bearer ${SECRET}` };
const cases = { 'a changed byte': [text.replace('Daily digest', 'Daily digesT'), 'damaged'], 'a cut-off file': [text.slice(0, 200), 'damaged'], 'not a NEXUS export': ['{"a":1}', 'not-nexus'], 'a newer format': [await rehash(newer), 'newer-version'], 'a missing field': [await rehash(missing), 'malformed'], 'a credential added by hand': [await rehash(sneak), 'contains-secret'] };
const b4 = await B('list'); const out = {};
for (const [k, [t, code]] of Object.entries(cases)) { const r = await B('importText', t); let nodeCode; try { await P.verifyPackage(t); } catch (e) { nodeCode = e.code; } out[k] = r.refused === code && nodeCode === code ? 'refused (same as Node)' : `browser ${r.refused} / node ${nodeCode}`; }
record('bad packages are refused in the browser with the same reasons as Node (6 kinds)', Object.values(out).every((v) => v.startsWith('refused')) && same(b4, await B('list')), out);

// Deletion in IndexedDB: does the text stay in Chromium's files? (observation only)
await B('saveWorkflow', { id: 'wf-del', name: `Private ${MARKER}`, definition: { prompt: MARKER } });
await B('deleteWorkflow', 'wf-del');
const browserVersion = ctx.browser()?.version() ?? 'chromium (persistent context)';
await ctx.close(); server.close();
const scan = (d, acc = []) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) scan(p, acc); else if (f.isFile()) { try { if (fs.readFileSync(p).includes(Buffer.from(MARKER))) acc.push(path.relative(profile, p)); } catch {} } } return acc; };
observations.chromiumIndexedDbAfterDelete = scan(profile);
console.log('OBSERVATION  deleted IndexedDB text still in Chromium profile files:', JSON.stringify(observations.chromiumIndexedDbAfterDelete));
record('no page errors', errors.length === 0, errors);

[src, nodeSide, back].forEach((s) => s.close());
fs.rmSync(root, { recursive: true, force: true });
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED.` : `All ${results.length} checks passed.`);
fs.writeFileSync(path.join(here, `evidence-chromium-${process.platform}.json`), JSON.stringify({ proof: 'G1-11 (browser part: export format on IndexedDB, in Chromium)', recordedAt: new Date().toISOString(), runtime: { node: process.version, browser: browserVersion, platform: process.platform }, results, observations }, null, 2) + '\n');
process.exit(failed ? 1 : 0);
