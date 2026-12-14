// Automated run of the passkey page in Chromium, with a virtual passkey device
// (Chrome DevTools WebAuthn emulation). It checks the page's logic, not Apple's
// passkeys: the real result comes from the iPad and iPhone. Usage: node smoke.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, s) => {
  const f = path.join(here, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(here) || !fs.existsSync(f)) { s.writeHead(404).end(); return; }
  s.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${server.address().port}/`;

const results = [];
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail ? '  ' + JSON.stringify(detail) : ''}`); };
const browser = await chromium.launch();
async function device({ verified = true } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: verified, automaticPresenceSimulation: true } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  return { ctx, page, errors };
}
const text = (page, id) => page.locator(`#${id}`).textContent();

try {
  const ipad = await device();
  await ipad.page.click('#create'); await ipad.page.waitForFunction(() => document.getElementById('v1').textContent !== 'Not run');
  record('1. the page creates a passkey and keeps only its ID and public key', (await text(ipad.page, 'v1')) === 'Created', await text(ipad.page, 'o1'));
  await ipad.page.click('#sign'); await ipad.page.waitForFunction(() => document.getElementById('v2').textContent !== 'Not run');
  record('2. the passkey signs a device-list entry; it verifies, and a changed copy is refused', (await text(ipad.page, 'v2')) === 'Pass', await text(ipad.page, 'o2'));
  await ipad.page.click('#reopen'); await ipad.page.waitForFunction(() => document.getElementById('v3').textContent !== 'Not run');
  record('3. before the app is closed, the reopen check asks to close it first', (await text(ipad.page, 'v3')) === 'Close first');
  const reopened = ipad.page; await reopened.evaluate(() => sessionStorage.clear()); await reopened.reload(); // closing the app ends its session
  await reopened.click('#reopen'); await reopened.waitForFunction(() => !['Not run'].includes(document.getElementById('v3').textContent));
  record('3. after reopening: signs again, and browser storage holds only an ID and a public key', (await text(reopened, 'v3')) === 'Pass', await text(reopened, 'o3'));
  const stored = await reopened.evaluate(() => localStorage.getItem('g1-6-passkey'));
  record('nothing private in browser storage: no private-key fields', !/"(d|priv|privateKey|secret)"/.test(stored), Object.keys(JSON.parse(stored)));
  await reopened.click('#synced'); await reopened.waitForFunction(() => document.getElementById('v4').textContent !== 'Not run');
  record('4. on the same device, the sync check reports it is the same device', (await text(reopened, 'v4')) === 'Same device');
  const iphone = await device();
  await iphone.page.click('#synced'); await iphone.page.waitForFunction(() => document.getElementById('v4').textContent !== 'Not run');
  record('4. on another device with no synced passkey: "Not synced"', (await text(iphone.page, 'v4')) === 'Not synced');
  const report = await reopened.locator('#report').inputValue();
  const pub = JSON.parse(stored).pub;
  record('the report contains no key, only a short ID', !report.includes(pub) && !report.includes(JSON.parse(stored).credId));
  const noFace = await device({ verified: false });
  await noFace.page.click('#create'); await noFace.page.waitForFunction(() => document.getElementById('v1').textContent !== 'Not run');
  record('without Face ID or a passcode, no passkey is created', (await text(noFace.page, 'v1')) === 'Failed', await text(noFace.page, 'o1'));
  record('no script errors on the page', [ipad, iphone, noFace].every((d) => d.errors.length === 0), [ipad, iphone, noFace].flatMap((d) => d.errors));
} finally { await browser.close(); server.close(); }
const pass = results.every((r) => r.pass);
console.log(pass ? `\nAll ${results.length} page checks passed.` : '\nSome page checks FAILED.');
process.exit(pass ? 0 : 1);
