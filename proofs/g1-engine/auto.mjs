// Browser part of G1-3, G1-4 and G1-12 (proof engine, D-054), in Chromium.
// Runs the shared fixtures and fault matrix in the page with an in-memory and
// an IndexedDB journal, compares the result with the Node run, then kills the
// browser process (SIGKILL) at every crash point and recovers after relaunch.
// Chromium is not Safari: the iPad still needs its own device run.
//
// Usage: node run-node.mjs && node auto.mjs   (uses the machine's Playwright)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MATRIX } from './fixtures.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript' };
const server = createServer((q, s) => {
  const f = q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0].slice(1);
  let body; try { body = readFileSync(join(here, f)); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const nodeRuns = readdirSync(here).filter((f) => f.startsWith('evidence-node') && f.endsWith(`-${process.platform}.json`)).sort().map((f) => JSON.parse(readFileSync(join(here, f), 'utf8')));
if (!nodeRuns.length) { console.error('Run node run-node.mjs first.'); process.exit(2); }
const nodeEvidence = nodeRuns[nodeRuns.length - 1];
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail ? '  ' + JSON.stringify(detail) : ''}`); };

// 1. Same fixtures and fault matrix in the browser.
const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(URL_); await page.waitForFunction(() => window.g1engine);
const rep = await page.evaluate(() => window.g1engine.runChecks());
const browserVersion = browser.version();
await browser.close();
record('fixtures, memory journal', rep.memory.checks.fixtures);
record('fixtures, IndexedDB journal', rep.indexeddb.checks.fixtures);
record('fault matrix, memory journal', rep.memory.checks.matrix);
record('fault matrix, IndexedDB journal', rep.indexeddb.checks.matrix);
record('approval bound to the exact plan', rep.memory.checks.staleRefused && rep.indexeddb.checks.staleRefused);
record('crash while starting recovers after approval (D-055)', rep.memory.checks.startingRecovered && rep.indexeddb.checks.startingRecovered);
record('memory and IndexedDB journals identical', rep.memory.digest === rep.indexeddb.digest);
for (const ne of nodeRuns) record(`identical to the Node ${ne.runtime.node} run, recovery path included`, rep.indexeddb.digest === ne.digests['memory+offered'][0] && rep.memory.digest === ne.digests['memory+offered'][0], { browser: rep.indexeddb.digest.slice(0, 16), node: ne.digests['memory+offered'][0].slice(0, 16) });
record('same outcomes as the Node worker with folder Save File', rep.indexeddb.outcome === nodeEvidence.digests['sqlite+folder'][1]);
record('no page errors', errors.length === 0, errors.length ? errors.slice(0, 3) : undefined);

// 2. Browser killed at each crash point, relaunched with the same profile, recovered.
async function launchKillable(profile) {
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((res, rej) => { let buf = ''; proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); }); proc.on('exit', () => rej(new Error('chromium exited'))); });
  const b = await chromium.connectOverCDP(ws); const ctx = b.contexts()[0];
  return { proc, browser: b, page: ctx.pages()[0] ?? await ctx.newPage() };
}
const kill = async (k) => { k.proc.kill('SIGKILL'); await new Promise((r) => k.proc.once('exit', r)); };
const cleanFiles = Object.fromEntries(Object.entries(nodeEvidence.cleanFiles || {}));
const killCases = [];
for (const { n, point, nodes } of MATRIX.points) for (const nodeId of nodes) {
  const label = `P${n} ${point}${nodeId ? ` @${nodeId}` : ''} browser SIGKILL`;
  const profile = mkdtempSync(join(tmpdir(), 'g1-engine-'));
  const world = []; const fails = [];
  let k = await launchKillable(profile);
  let hit; const hitP = new Promise((r) => { hit = r; });
  await k.page.exposeFunction('g1world', (e) => { world.push(e); });
  await k.page.exposeFunction('g1hit', (p) => { hit(p); });
  await k.page.goto(URL_); await k.page.waitForFunction(() => window.g1engine);
  k.page.evaluate(([p, id]) => window.g1engine.startKilled(p, id), [point, nodeId]).catch(() => {});
  const got = await Promise.race([hitP, new Promise((r) => setTimeout(() => r(null), 10000))]);
  if (!got) fails.push('fault point never reached');
  await kill(k);
  k = await launchKillable(profile);
  await k.page.exposeFunction('g1world', (e) => { world.push(e); });
  await k.page.goto(URL_); await k.page.waitForFunction(() => window.g1engine);
  let r = null;
  try { r = await k.page.evaluate((w) => window.g1engine.recover(w), world); } catch (e) { fails.push(`recovery threw: ${String(e).slice(0, 200)}`); }
  await k.browser.close().catch(() => {}); await kill(k).catch(() => {}); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  if (r) {
    if (r.state !== 'succeeded') fails.push(`final ${r.state}`);
    const posts = world.filter((w) => w.key.startsWith('POST')).length; if (posts !== 1) fails.push(`POST arrived ${posts} times`);
    for (const w of world) if (w.opId && w.recorded !== true) fails.push('request without durable record');
    if (JSON.stringify(r.files) !== JSON.stringify(nodeEvidence.cleanFiles)) fails.push(`files ${JSON.stringify(r.files)}`);
    if (new Set(r.attempts).size !== r.attempts.length) fails.push('attempt id reused');
  }
  killCases.push({ label, pass: !fails.length, fails, log: r?.log });
  if (fails.length) console.log('   FAIL', label, fails.join('; '));
}
record(`browser SIGKILL at every crash point (IndexedDB journal)`, killCases.every((c) => c.pass), { passed: `${killCases.filter((c) => c.pass).length}/${killCases.length}` });
server.close();

const evidence = { proof: 'G1-3, G1-4, G1-12 browser part (proof engine, D-054)', recordedAt: new Date().toISOString(), browser: `Chromium ${browserVersion} (headless)`, platform: process.platform, comparedWith: nodeRuns.map((n) => n.runtime), digests: { memory: [rep.memory.digest, rep.memory.outcome], indexeddb: [rep.indexeddb.digest, rep.indexeddb.outcome] }, results, sigkill: killCases };
writeFileSync(join(here, `evidence-chromium-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
const ok = results.every((r) => r.pass);
console.log(ok ? '\nALL PASS' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
