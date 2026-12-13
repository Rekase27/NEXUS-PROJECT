// Credential holder candidate for proof G1-9 (EX-16). Proof code only.
// A dedicated worker that runs the PKCE sign-in, keeps the provider key in its
// own memory and attaches it only to the provider's chat endpoint. The page,
// AI context and workflow nodes can ask it to send a prompt; they can never
// read the key. Nothing is written to browser storage, so the key is gone when
// the page closes or reloads.
// ASSUMPTION: this isolation pattern is a candidate under study, not a decision.
const API = new URL('fake-provider/api/', self.location.href).href;
let key = null;
let keyInfo = null;
let pending = null;

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const redact = (s) => (key ? String(s).split(key).join('[redacted]') : String(s));

async function prepare({ limit, expiry, testAgeMs }) {
  const verifier = random(32);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  pending = { verifier, state: random(16) };
  const u = new URL('fake-provider/authorize.html', self.location.href);
  u.search = new URLSearchParams({ callback_url: new URL('callback.html', self.location.href).href, code_challenge: challenge, code_challenge_method: 'S256', state: pending.state, ...(limit ? { limit } : {}), ...(expiry ? { expiry } : {}), ...(testAgeMs ? { testAgeMs } : {}) });
  return { authorizeUrl: u.href };
}

async function exchange({ code, state }) {
  if (!pending) return { ok: false, error: 'no sign-in in progress' };
  if (state !== pending.state) return { ok: false, error: 'state does not match' };
  const { verifier } = pending;
  pending = null;
  const res = await fetch(`${API}auth/keys`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
  const j = await res.json();
  if (!res.ok) return { ok: false, error: j.error };
  key = j.key;
  keyInfo = { expiresAt: j.expires_at, limit: j.limit };
  return { ok: true, signedIn: true, ...keyInfo };
}

async function ask({ prompt }) {
  if (!key) return { ok: false, error: 'signed out' };
  // The destination is fixed here; callers can't choose where the key goes.
  const res = await fetch(`${API}chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ prompt }) });
  const body = redact(await res.text());
  if (res.status === 401) { key = null; keyInfo = null; return { ok: false, status: 401, error: 'provider refused the key; sign in again', body }; }
  return { ok: res.ok, status: res.status, body };
}

async function signOut() {
  if (!key) return { ok: true, revoked: false };
  const res = await fetch(`${API}key`, { method: 'DELETE', headers: { authorization: `Bearer ${key}` } });
  key = null; keyInfo = null;
  return { ok: true, revoked: res.ok };
}

self.onmessage = async ({ data: m }) => {
  let r;
  try {
    if (m.op === 'prepare') r = await prepare(m);
    else if (m.op === 'exchange') r = await exchange(m);
    else if (m.op === 'ask') r = await ask(m);
    else if (m.op === 'status') r = { signedIn: !!key, ...(keyInfo || {}) };
    else if (m.op === 'signout') r = await signOut();
    else r = { ok: false, error: 'unknown operation' };
  } catch (e) { r = { ok: false, error: redact(e) }; }
  self.postMessage({ id: m.id, ...r });
};
