// Automated part of proofs G1-2 and G1-8, in Chromium. Proof code only (D-051,
// D-052). Chromium is not Safari: these results don't replace the iPad runs.
//
// Usage: node proofs/g1-pwa/auto.mjs [rounds]
// Uses the Playwright and Chromium already installed on the machine.

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// The machine's preinstalled Playwright (found through require, not added to this folder).
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const playwrightVersion = require('playwright/package.json').version;
const ROUNDS = Number(process.argv[2] ?? 10);
const types = { '.html': 'text/html', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, s) => {
  const f = q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0].slice(1);
  let body;
  try { body = readFileSync(join(here, f)); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const URL_ = `http://127.0.0.1:${server.address().port}/?fast`;
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${JSON.stringify(detail)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latest = async (page, id) => (await page.evaluate(() => window.g1.report())).results.filter((r) => r.id === id).at(-1);
async function ready(page) { await page.waitForFunction(() => window.g1 && document.getElementById('report').value.length > 0); }

// A Chromium we can kill with SIGKILL, keeping its profile between launches.
async function launchKillable(profile) {
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((res, rej) => {
    let buf = '';
    proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
    proc.on('exit', () => rej(new Error('chromium exited')));
  });
  const browser = await chromium.connectOverCDP(ws);
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0] ?? await ctx.newPage();
  return { proc, browser, page };
}
async function kill(k) { k.proc.kill('SIGKILL'); await new Promise((r) => k.proc.once('exit', r)); }

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.goto(URL_); await ready(page);

// 1. Aborted and failed transactions leave nothing.
record('abort', await page.evaluate(() => window.g1.abortTest()), {});

// 2. Reload at a random moment during writes.
{
  const fails = [];
  let confirmed = 0;
  for (let i = 0; i < ROUNDS; i++) {
    await page.evaluate(() => window.g1.writeStream('reload'));
    await sleep(150 + Math.random() * 600);
    await page.reload(); await ready(page);
    const r = await latest(page, 'G1-2 reload');
    confirmed += r.detail.confirmedBatches;
    if (!r.pass) fails.push(r.detail);
  }
  record(`reload during writes x${ROUNDS}`, fails.length === 0, { confirmedBatches: confirmed, fails: fails.slice(0, 3) });
}

// 3. Browser process killed (SIGKILL) during writes, then reopened with the same profile.
{
  const profile = mkdtempSync(join(tmpdir(), 'g1-pwa-'));
  const fails = [];
  let confirmed = 0, rounds = 0;
  const lsCopies = [];
  for (let i = 0; i < ROUNDS; i++) {
    let k = await launchKillable(profile);
    // The harness keeps its own record of acknowledged batches, outside the browser.
    let seen = -1;
    await k.page.exposeFunction('g1ack', (_s, b) => { seen = Math.max(seen, b); });
    await k.page.goto(URL_); await ready(k.page);
    await k.page.evaluate(() => window.g1.writeStream('quit'));
    await sleep(300 + Math.random() * 900);
    const seenAtKill = seen;
    await kill(k);
    k = await launchKillable(profile);
    await k.page.goto(URL_); await ready(k.page);
    // verifyStream already ran on load; run it again with the harness's count if needed.
    let r = await latest(k.page, 'G1-2 force-quit');
    if (r && r.detail.confirmedBatches < seenAtKill + 1) fails.push({ harnessSaw: seenAtKill + 1, pageRecorded: r.detail.confirmedBatches, note: 'acknowledgement record lost' });
    if (r) r.detail.harnessSawBatches = seenAtKill + 1;
    if (r) { rounds++; confirmed += r.detail.confirmedBatches; lsCopies.push(r.detail.localStorageCopy); if (!r.pass) fails.push(r.detail); } else fails.push('no verification recorded');
    await k.browser.close().catch(() => {}); await kill(k).catch(() => {});
  }
  rmSync(profile, { recursive: true, force: true });
  record(`browser killed during writes x${ROUNDS}`, fails.length === 0 && rounds === ROUNDS, { roundsVerified: rounds, confirmedBatches: confirmed, localStorageCopy: lsCopies, fails: fails.slice(0, 3) });
}

// 4. Storage full. The harness asks DevTools to lower the quota to 40 MB; on
//    this Chromium the request had no effect, so the real headless quota is hit.
{
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(URL_).origin, quotaSize: 40 * 1048576 });
  const r = await page.evaluate(() => window.g1.quotaTest(0));
  record('storage full', r.pass && r.detail.refusedWith !== null, r.detail);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(URL_).origin });
}

// 5. Run recovery after a reload mid-run, then resume to the end.
{
  const fails = [];
  for (let i = 0; i < Math.max(3, ROUNDS / 2); i++) {
    await page.evaluate(() => window.g1.startRun());
    await sleep(300 + Math.random() * 1200);
    await page.reload(); await ready(page);
    await page.evaluate(() => window.g1.resumeRun());
    await page.waitForFunction(() => document.getElementById('v6').textContent !== 'Interrupted' && /Pass|Fail/.test(document.getElementById('v6').textContent), null, { timeout: 15000 });
    const r = await latest(page, 'G1-8 run recovery');
    if (!r.pass || r.detail.recoveries.length !== 1 || !r.detail.recoveries[0].consistent) fails.push(r.detail);
  }
  record('run recovery after reload', fails.length === 0, { fails: fails.slice(0, 2) });
}

// 6. Run recovery after the browser process is killed mid-run.
{
  const profile = mkdtempSync(join(tmpdir(), 'g1-pwa-'));
  const fails = [];
  for (let i = 0; i < Math.max(3, ROUNDS / 2); i++) {
    let k = await launchKillable(profile);
    await k.page.goto(URL_); await ready(k.page);
    await k.page.evaluate(() => window.g1.startRun());
    await sleep(300 + Math.random() * 1200);
    await kill(k);
    k = await launchKillable(profile);
    await k.page.goto(URL_); await ready(k.page);
    const interrupted = await k.page.evaluate(() => document.getElementById('v6').textContent);
    await k.page.evaluate(() => window.g1.resumeRun());
    await k.page.waitForFunction(() => /Pass|Fail/.test(document.getElementById('v6').textContent), null, { timeout: 15000 });
    const r = await latest(k.page, 'G1-8 run recovery');
    if (interrupted !== 'Interrupted' || !r.pass || !r.detail.recoveries.every((x) => x.consistent)) fails.push({ interrupted, detail: r?.detail });
    await k.browser.close().catch(() => {}); await kill(k).catch(() => {});
  }
  rmSync(profile, { recursive: true, force: true });
  record('run recovery after browser kill', fails.length === 0, { fails: fails.slice(0, 2) });
}

await browser.close();
server.close();
const out = join(here, 'evidence-chromium-linux.json');
writeFileSync(out, JSON.stringify({ env: { browser: 'Chromium ' + browser.version(), playwright: playwrightVersion, node: process.version, platform: process.platform, rounds: ROUNDS, date: new Date().toISOString() }, results }, null, 2) + '\n');
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed. Evidence: ${out}`);
process.exitCode = failed ? 1 : 0;
