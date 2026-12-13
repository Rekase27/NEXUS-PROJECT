// Smoke test for the real OpenRouter test page, in Chromium, with OpenRouter's
// responses imitated by Playwright. It checks the page's own logic before the
// owner runs it for real; it proves nothing about OpenRouter itself.
// Usage: node smoke.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json' };
const server = createServer((q, s) => {
  const f = normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^[/\\]+/, '') || 'index.html';
  if (f.includes('..')) { s.writeHead(400); s.end(); return; }
  let body; try { body = readFileSync(join(here, f)); } catch { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'text/plain' }); s.end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const FAKE_KEY = 'sk-or-v1-' + 'f'.repeat(64);
let revoked = false; let challenge = null; let sawLimit = null; let sawExpiration = null;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.route('https://openrouter.ai/**', async (route) => {
  const req = route.request(); const u = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (status, obj) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  if (u.pathname === '/auth') {
    challenge = u.searchParams.get('code_challenge'); sawLimit = u.searchParams.get('limit'); sawExpiration = u.searchParams.get('expiration');
    const cb = new URL(u.searchParams.get('callback_url')); cb.search = new URLSearchParams({ code: 'test-code', state: u.searchParams.get('state') });
    return route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: `<button id="ok" onclick="location.href='${cb.href}'">Authorize</button>` });
  }
  if (u.pathname === '/api/v1/auth/keys') {
    const b = JSON.parse(req.postData()); const { createHash } = await import('node:crypto');
    const d = createHash('sha256').update(b.code_verifier).digest('base64url');
    return d === challenge ? json(200, { key: FAKE_KEY, user_id: 'user_x' }) : json(403, { error: 'bad verifier' });
  }
  const ok = req.headers().authorization === `Bearer ${FAKE_KEY}` && !revoked;
  if (u.pathname === '/api/v1/key') return ok ? json(200, { data: { label: 'sk-or-v1-fff...fff', limit: 1, limit_remaining: 1, expires_at: '2026-12-13T17:00:00Z', usage: 0, is_free_tier: false } }) : json(401, { error: { message: 'User not found.' } });
  if (u.pathname === '/api/v1/models') return json(200, { data: [{ id: 'big/model', pricing: { prompt: '0.00001', completion: '0.00003' } }, { id: 'small/model:free', pricing: { prompt: '0', completion: '0' } }] });
  if (u.pathname === '/api/v1/chat/completions') return ok ? json(200, { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 12, completion_tokens: 1, cost: 0 } }) : json(401, { error: 'no' });
  return json(404, {});
});
const results = []; const record = (id, pass, d) => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${d ? '  ' + JSON.stringify(d) : ''}`); };
const errors = [];
const app = await ctx.newPage(); app.on('pageerror', (e) => errors.push(String(e))); app.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await app.goto(BASE); await app.waitForFunction(() => !document.getElementById('signin').disabled);
const [popup] = await Promise.all([app.waitForEvent('popup'), app.click('#signin')]);
await popup.click('#ok');
await app.waitForFunction(() => /Signed in|failed/.test(document.getElementById('o1').textContent));
record('sign-in completes', (await app.textContent('#v1')) === 'Signed in', await app.textContent('#o1'));
record('asks for a US$1 limit and a 1-hour expiry', sawLimit === '1' && sawExpiration === '1-hour', { sawLimit, sawExpiration });
await app.click('#checks'); await app.waitForFunction(() => /Pass|Fail/.test(document.getElementById('v2').textContent));
record('checks pass', (await app.textContent('#v2')) === 'Pass', await app.textContent('#o2'));
revoked = true;
await app.click('#revoked'); await app.waitForFunction(() => /Pass|Fail|Still/.test(document.getElementById('v3').textContent));
record('a revoked key is refused and the app signs out', (await app.textContent('#v3')) === 'Pass', await app.textContent('#o3'));
await app.reload(); await app.waitForFunction(() => !document.getElementById('signin').disabled);
await app.click('#reopen'); await app.waitForFunction(() => /Pass|Fail/.test(document.getElementById('v4').textContent));
record('after reload: signed out, no key', (await app.textContent('#v4')) === 'Pass', await app.textContent('#o4'));
// Fallback: the sign-in window loses its link to the app; the code is pasted.
const [p2] = await Promise.all([app.waitForEvent('popup'), app.click('#signin')]);
await p2.addInitScript(() => { Object.defineProperty(window, 'opener', { value: null }); window.BroadcastChannel = class { postMessage() {} }; });
await p2.click('#ok'); await p2.waitForSelector('button');
const shown = await p2.textContent('p.out');
await app.fill('#code', shown); await app.click('#usecode');
await app.waitForFunction(() => /pasted code/.test(document.getElementById('o1').textContent));
record('fallback: the code shown in the sign-in window can be pasted into the app', (await app.textContent('#v1')) === 'Signed in', await app.textContent('#o1'));
const rep = await app.inputValue('#report');
record('the report never contains the key', !rep.includes('sk-or-v1-ff'));
record('no page errors or CSP violations', errors.length === 0, errors.slice(0, 3));
await browser.close(); server.close();
console.log(results.every(Boolean) ? '\nSmoke test passed.' : '\nSmoke test FAILED.'); process.exit(results.every(Boolean) ? 0 : 1);
