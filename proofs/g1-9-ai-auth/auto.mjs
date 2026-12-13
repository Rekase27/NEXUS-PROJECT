// Automated part of proof G1-9 (EX-16) in Chromium, with the fake provider.
// Chromium is not Safari: the sign-in window hand-off must still be run in
// the home-screen app on the owner's iPad and iPhone (see README).
//
// Usage: node auto.mjs   (uses the Playwright and Chromium already installed)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, s) => {
  let f = normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^[/\\]+/, '') || 'index.html';
  if (f.includes('..')) { s.writeHead(400); s.end(); return; }
  let body; try { body = readFileSync(join(here, f)); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const record = (id, pass, detail) => { results.push({ id, pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const browser = await chromium.launch();
const ctx = await browser.newContext();
const errors = [];
const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); await p.goto(url); return p; };
const app = await open(BASE);
await app.waitForFunction(() => window.g19);

const checks = async () => app.evaluate(() => window.g19.runChecks());
const allPass = (r) => r.checks.every((c) => c.pass);
async function signInByWindow() {
  await app.evaluate(() => { document.getElementById('v1').textContent = 'Not run'; });
  const [popup] = await Promise.all([app.waitForEvent('popup'), app.click('#signin')]);
  await popup.waitForSelector('#allow');
  await Promise.all([popup.waitForEvent('close'), popup.click('#allow')]);
  await app.waitForFunction(() => !/Not run/.test(document.getElementById('v1').textContent));
  return app.textContent('#v1');
}

// 1. Before sign-in.
let r = await app.evaluate(() => window.g19.scanEverywhere());
record('no key anywhere before sign-in', r.found.length === 0, r.found);

// 2. Sign in through a separate window; the code comes back by window message.
record('sign-in through a separate window', (await signInByWindow()) === 'Signed in');
r = await checks();
record('code handed back by window message', r.handoff === 'window message', r.handoff);
for (const c of r.checks) record(`signed in: ${c.name}`, c.pass, c.detail);

// 3. A message that claims to carry a code but isn't from the sign-in window.
await app.evaluate(() => window.postMessage({ type: 'g1-9-auth', code: 'c_x', state: 'y' }, location.origin));
await app.waitForTimeout(200);
record('a code message from another window is ignored', (await app.evaluate(() => window.g19.log())).some((l) => l.includes('ignored a code message')));

// 3b. A code returned with the wrong state is refused before any exchange.
await app.evaluate(() => window.g19.prepare());
const wrong = await app.evaluate(() => window.g19.call('exchange', { code: 'c_any', state: 'not-the-state' }));
record('a code returned with the wrong state is refused', !wrong.ok && /state/.test(wrong.error), wrong.error);
await app.evaluate(() => window.g19.prepare());

// 4. Reload: the key is gone and nothing remains to find.
await app.reload(); await app.waitForFunction(() => window.g19);
r = await checks();
record('after reload: signed out', r.signedIn === false);
record('after reload: no key anywhere', allPass(r), r.checks.at(-1).detail);

// 5. Sign out revokes the key at the provider.
await signInByWindow();
await app.evaluate(() => { document.getElementById('o1').textContent = ''; });
await app.click('#signout');
await app.waitForFunction(() => /Signed out/.test(document.getElementById('o1').textContent));
await app.waitForTimeout(100);
record('sign-out revokes the key at the provider', /revoked/.test(await app.textContent('#o1')));

// 6. Fallback without a sign-in window: the code arrives by broadcast, which
//    another same-origin site can also hear. PKCE makes the code useless to it.
const sibling = await open(BASE + 'sibling.html');
const url = await app.evaluate(() => window.g19.authorizeUrl());
const lone = await open(url);
await lone.click('#allow');
await app.waitForFunction(() => /broadcast/.test(document.getElementById('o1').textContent), null, { timeout: 5000 }).catch(() => {});
await sibling.waitForFunction(() => window.siblingResult.heard > 0 && window.siblingResult.exchanged + window.siblingResult.refused.length > 0, null, { timeout: 5000 }).catch(() => {});
const sib = await sibling.evaluate(() => window.siblingResult);
record('fallback: code arrives by broadcast and sign-in completes', /Signed in \(code came back by broadcast/.test(await app.textContent('#o1')));
record('fallback: another same-origin site hears the code', sib.heard === 1, sib);
record('fallback: it cannot turn the code into a key (no verifier)', sib.exchanged === 0 && sib.refused.length === 1 && /verifier/.test(sib.refused[0]), sib);
const signOut = async () => { await app.evaluate(() => { document.getElementById('o1').textContent = ''; }); await app.click('#signout'); await app.waitForFunction(() => /Signed out/.test(document.getElementById('o1').textContent)); await app.waitForFunction(() => !document.getElementById('signin').disabled); await app.waitForTimeout(100); };
await signOut(); await lone.close(); await sibling.close();

// 7. A code older than its 10-minute life is refused.
await app.evaluate(() => window.g19.prepare({ testAgeMs: 11 * 60 * 1000 }));
record('an expired code is refused', (await signInByWindow()) === 'Failed', await app.textContent('#o1'));

// 8. A key the provider no longer accepts is dropped, and the user is asked to sign in again.
await app.evaluate(() => window.g19.prepare({ expiry: 'expired' }));
await signInByWindow();
const ask = await app.evaluate(() => window.g19.call('ask', { prompt: 'hi' }));
const st = await app.evaluate(() => window.g19.call('status'));
record('an expired key is dropped and sign-in is asked for again', ask.status === 401 && st.signedIn === false, ask.error);

record('no page errors', errors.length === 0, errors.slice(0, 3));
const evidence = { proof: 'G1-9 (EX-16), fake provider, automated part', date: new Date().toISOString(), runtime: { browser: `Chromium ${browser.version()}`, node: process.version, platform: process.platform }, results, pass: results.every((x) => x.pass) };
await browser.close(); server.close();
writeFileSync(join(here, `evidence-chromium-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
