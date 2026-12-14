// G1-9 desktop and server checks: an AI-provider key in the platform's secure
// storage, used by workflow code without being seen. Fake keys and a local fake
// provider only. Usage: node run.mjs (picks the backend for this platform)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keyStore, broker, commandLog } from './keystore.mjs';
import { openStore } from '../g1-11-data-lifecycle/lifecycle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = []; const observations = {};
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-9d-'));
const deviceDir = path.join(root, 'device-local'), dataDir = path.join(root, 'data');
const fake = () => 'sk-or-v1-FAKE-g1-9d-' + crypto.randomBytes(24).toString('hex');
const KEY1 = fake(), KEY2 = fake();
const contains = (file, s) => { try { return fs.readFileSync(file).includes(Buffer.from(s)); } catch { return false; } };
const walk = (d, acc = []) => { if (!fs.existsSync(d)) return acc; for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p, acc); else acc.push(p); } return acc; };
const holds = (files, s) => files.filter((f) => contains(f, s)).map((f) => path.relative(root, f));

// The fake provider accepts only the current key, and on /echo returns an error
// that repeats the key it was sent (as a careless API might).
let accept = KEY1;
const server = http.createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => {
  const got = (q.headers.authorization || '').replace(/^Bearer /, '');
  if (q.url === '/echo') { s.writeHead(401); s.end(`invalid key: ${got}`); return; }
  if (got !== accept) { s.writeHead(401); s.end('invalid key'); return; }
  s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ reply: 'ok', youSent: JSON.parse(b || '{}') }));
}); }).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}`;

fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
const logFile = path.join(dataDir, 'logs', 'worker.log');
const log = (m) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${m}\n`);
const store = keyStore({ deviceDir });
const b = broker(store, { account: 'openrouter', log });
observations.backend = store.kind;
console.log(`backend: ${store.kind}`);

// Sign in, then use the key from a node.
b.signIn(KEY1);
record('sign-in stores the key in the platform storage, outside the data folder', store.get('openrouter') === KEY1 && store.files().every((f) => !f.startsWith(dataDir)), { backend: store.kind });
const node = b.nodeView;
const r1 = await node.call(`${URL_}/chat`, { prompt: 'hello' });
record('a node\'s request reaches the provider with the key added', r1.ok && JSON.parse(r1.body).reply === 'ok', { status: r1.status });
const leakTries = { keys: Object.keys(node), json: JSON.stringify(node), status: JSON.stringify(node.status()), source: node.call.toString() + node.status.toString(), env: JSON.stringify(process.env), response: JSON.stringify(r1) };
record('a node gets only call and status, and none of them shows the key', Object.keys(node).join() === 'call,status' && Object.values(leakTries).every((v) => !String(v).includes(KEY1)));
const r2 = await node.call(`${URL_}/echo`, {});
record('a provider error that repeats the key is cleaned before the node or the log sees it', !r2.ok && r2.body.includes('[key removed]') && !r2.body.includes(KEY1) && !contains(logFile, KEY1), { body: r2.body });

// Nowhere ordinary: command lines, environment, data folder, logs, export, backup.
const inArgs = commandLog.filter((c) => c.args.some((a) => a.includes(KEY1)) || Object.values(c.env).some((v) => String(v).includes(KEY1)));
record('the key is in no command line and no environment variable of the commands run', inArgs.length === 0, { commands: commandLog.length });
const s = openStore(dataDir); await s.saveWorkflow({ id: 'wf-ai', name: 'Summarize', definition: { nodes: [{ type: 'ai', provider: 'openrouter', prompt: 'Summarize' }] } });
const { text } = await s.exportPackage(); fs.writeFileSync(path.join(root, 'export.json'), text);
s.backup(path.join(root, 'backup.db')); s.close();
const ordinary = [...walk(dataDir), path.join(root, 'export.json'), path.join(root, 'backup.db')];
record('the key is not in the data folder, the logs, an export or a backup', holds(ordinary, KEY1).length === 0, { checked: ordinary.length });

// At rest in the platform storage.
const stored = store.files();
if (process.platform === 'linux') {
  const f = stored.find((x) => x.endsWith('.key')); const mode = (fs.statSync(f).mode & 0o777).toString(8), dmode = (fs.statSync(path.dirname(f)).mode & 0o777).toString(8);
  record('Linux: the key file is owner-only (0600) in an owner-only folder (0700)', mode === '600' && dmode === '700', { file: mode, folder: dmode });
  const asOther = process.getuid() === 0 ? spawnSync('runuser', ['-u', 'nobody', '--', 'cat', f]) : spawnSync('sudo', ['-n', '-u', 'nobody', 'cat', f]);
  record('Linux: another user account cannot read it', asOther.status !== 0 && !String(asOther.stdout).includes(KEY1), { exit: asOther.status, err: String(asOther.stderr).trim().slice(0, 80) });
  observations.atRest = 'plain text in the file: protected by file permissions only (finding F2)';
} else {
  record(`${store.kind}: the stored form does not hold the key in plain text`, stored.length > 0 && holds(stored, KEY1).length === 0 && holds(stored, Buffer.from(KEY1).toString('base64')).length === 0, { files: stored.map((x) => path.basename(x)) });
  if (process.platform === 'win32') {
    const wrong = store.get('openrouter', 'another-app');
    record('Windows: without the app\'s extra secret the blob does not open', wrong === null);
  }
}

// Rotation and sign-out.
b.signIn(KEY2); accept = KEY2;
const r3 = await node.call(`${URL_}/chat`, {});
record('replacing the key: the new one is used and the old one is gone', r3.ok && store.get('openrouter') === KEY2 && holds([...store.files(), ...walk(dataDir)], KEY1).length === 0, { ok: r3.ok });
b.signOut();
const r4 = await node.call(`${URL_}/chat`, {});
record('sign-out deletes the key: status says signed out and calls are refused', store.get('openrouter') === null && node.status().signedIn === false && !r4.ok && r4.error === 'not signed in');
record('after sign-out no file in the platform storage or the data folder holds either key', holds([...store.files(), ...walk(dataDir)], KEY2).length === 0 && holds([...store.files(), ...walk(dataDir)], KEY1).length === 0);
record('the log records sign-in, calls and sign-out, and holds neither key', contains(logFile, 'signed in') && contains(logFile, 'signed out') && !contains(logFile, KEY1) && !contains(logFile, KEY2));

observations.sameUserAccess = 'Every read in this proof is a separate process run by the same OS user (the security tool, PowerShell, or a file read), and it gets the key: the boundary is the OS user account (finding F1).';
server.close();
fs.rmSync(root, { recursive: true, force: true });
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED.` : `All ${results.length} checks passed.`);
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify({ proof: 'G1-9 desktop and server key storage (Node worker)', recordedAt: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}` }, results, observations }, null, 2) + '\n');
process.exit(failed ? 1 : 0);
