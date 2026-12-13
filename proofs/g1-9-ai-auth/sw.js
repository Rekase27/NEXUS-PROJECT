// FAKE AI provider for proof G1-9 (EX-16). Proof code only, not product code.
// It runs as a service worker on the page's own origin, so the proof needs no
// server, no network and no real account, and runs the same on an iPad.
// It imitates the documented shape of a browser sign-in with PKCE that issues
// a user-owned key with an optional spending limit and expiry (OpenRouter's
// published flow), and a chat endpoint that accepts that key as a bearer token.
// Every key it issues is fake and worthless outside this page.
//
// State: issued codes and keys are signed (HMAC) so they can be checked without
// storing them; only "used code" and "revoked key" lists live in memory.
// Nothing here writes to any browser storage.
const SECRET = new TextEncoder().encode('g1-9 fake provider signing secret (not a real secret)');
const API = new URL('fake-provider/api/', self.registration.scope).pathname;
const DEST = new URL('fake-destination/', self.registration.scope).pathname;
const usedCodes = new Set();
const revoked = new Set();
const destinationLog = [];
const CODE_TTL_MS = 10 * 60 * 1000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hmacKey = crypto.subtle.importKey('raw', SECRET, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function sign(obj) {
  const body = b64u(new TextEncoder().encode(JSON.stringify(obj)));
  const sig = b64u(await crypto.subtle.sign('HMAC', await hmacKey, new TextEncoder().encode(body)));
  return `${body}.${sig}`;
}
async function open(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey, fromB64u(sig), new TextEncoder().encode(body));
  return ok ? JSON.parse(new TextDecoder().decode(fromB64u(body))) : null;
}
const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const EXPIRY = { '1-hour': 3600e3, '1-day': 86400e3, '7-days': 7 * 86400e3, never: null, expired: -1 };

async function provider(req, path) {
  // Called by the fake consent page after the user taps Allow.
  if (path === 'code' && req.method === 'POST') {
    const q = await req.json();
    if (q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge || '')) return json(400, { error: 'bad challenge' });
    const issuedAt = Date.now() - (q.testAgeMs || 0); // testAgeMs: test-only knob to issue an already-old code
    const code = await sign({ t: 'code', n: b64u(crypto.getRandomValues(new Uint8Array(12))), ch: q.code_challenge, at: issuedAt, limit: q.limit ?? null, expiry: q.expiry ?? 'never' });
    return json(200, { code: `c_${code}` });
  }
  // Code exchange, as in the documented flow: { code, code_verifier, code_challenge_method }.
  if (path === 'auth/keys' && req.method === 'POST') {
    const q = await req.json();
    const c = await open(String(q.code || '').replace(/^c_/, ''));
    if (!c || c.t !== 'code') return json(400, { error: 'invalid code' });
    if (Date.now() - c.at > CODE_TTL_MS) return json(400, { error: 'code expired' });
    const digest = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(q.code_verifier || ''))));
    // ASSUMPTION (fake provider): the verifier is checked first, and a wrong one does not use up the code.
    if (digest !== c.ch) return json(403, { error: 'code_verifier does not match' });
    if (usedCodes.has(c.n)) return json(400, { error: 'code already used' });
    usedCodes.add(c.n);
    const ttl = EXPIRY[c.expiry] ?? null;
    const exp = ttl === null ? null : Date.now() + ttl;
    const key = `fk_${await sign({ t: 'key', n: c.n, exp, limit: c.limit })}`;
    return json(200, { key, expires_at: exp, limit: c.limit });
  }
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  const k = bearer.startsWith('fk_') ? await open(bearer.slice(3)) : null;
  const keyOk = k && k.t === 'key' && !revoked.has(k.n);
  if (path === 'chat' && req.method === 'POST') {
    if (!k || k.t !== 'key') return json(401, { error: 'invalid key' });
    if (revoked.has(k.n)) return json(401, { error: 'key revoked' });
    if (k.exp !== null && Date.now() > k.exp) return json(401, { error: 'key expired' });
    const q = await req.json();
    // Imitates a provider that echoes the credential in an error message.
    if (q.prompt === '__echo_key__') return json(400, { error: `bad request for key ${bearer}` });
    return json(200, { reply: `fake model reply to ${String(q.prompt).length} characters` });
  }
  if (path === 'key' && req.method === 'DELETE') {
    if (!keyOk) return json(401, { error: 'invalid key' });
    revoked.add(k.n);
    return json(200, { revoked: true });
  }
  return json(404, { error: 'unknown endpoint' });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith(API)) { e.respondWith(provider(e.request, url.pathname.slice(API.length))); return; }
  // A stand-in for any other destination a workflow might call. It records
  // every header it receives, so the proof can check no key was sent there.
  if (url.pathname.startsWith(DEST)) {
    if (url.pathname.endsWith('/log')) { e.respondWith(json(200, destinationLog)); return; }
    destinationLog.push({ path: url.pathname, headers: [...e.request.headers] });
    e.respondWith(json(200, { ok: true }));
  }
});
