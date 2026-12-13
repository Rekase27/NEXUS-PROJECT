// Credential worker for the REAL OpenRouter test (proof G1-9; D-059, D-060).
// Proof code only. It holds the user's OpenRouter key in memory, sends it only
// to openrouter.ai, and never returns it to the page. Nothing is stored.
const OR = 'https://openrouter.ai';
let key = null;
let pending = null;

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const KEYISH = /sk-or-[A-Za-z0-9_-]{8,}/g;
const redact = (s) => { let t = String(s); if (key) t = t.split(key).join('[redacted]'); return t.replace(KEYISH, '[redacted]'); };

// A fetch that tells a browser refusal (CORS or network) apart from an HTTP answer.
async function call(path, init = {}) {
  try {
    const res = await fetch(OR + path, init);
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = text; }
    return { reached: true, status: res.status, ok: res.ok, body };
  } catch (e) { return { reached: false, error: `blocked by the browser or the network (${redact(e.message)})` }; }
}
const auth = () => ({ authorization: `Bearer ${key}` });

async function prepare({ limit, expiration }) {
  const verifier = random(32);
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  pending = { verifier, state: random(16) };
  const q = new URLSearchParams({ callback_url: new URL('callback.html', self.location.href).href, code_challenge: challenge, code_challenge_method: 'S256', limit: String(limit), expiration, key_label: 'NEXUS G1-9 test', state: pending.state });
  return { authorizeUrl: `${OR}/auth?${q}` };
}

async function exchange({ code, state }) {
  if (!pending) return { ok: false, error: 'no sign-in in progress' };
  if (state && state !== pending.state) return { ok: false, error: 'state does not match' };
  const stateReturned = !!state;
  const { verifier } = pending;
  pending = null;
  const r = await call('/api/v1/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
  if (!r.reached) return { ok: false, cors: false, error: r.error };
  if (!r.ok || !r.body?.key) return { ok: false, cors: true, status: r.status, error: redact(JSON.stringify(r.body)).slice(0, 200) };
  key = r.body.key;
  return { ok: true, cors: true, stateReturned, responseFields: Object.keys(r.body).sort() };
}

async function keyInfo() {
  if (!key) return { ok: false, error: 'signed out' };
  const r = await call('/api/v1/key', { headers: auth() });
  if (!r.reached) return { ok: false, cors: false, error: r.error };
  if (r.status === 401 || r.status === 403) { key = null; return { ok: false, refused: true, status: r.status, error: 'OpenRouter no longer accepts this key; signed out' }; }
  const d = r.body?.data ?? {};
  // Only these fields leave the worker: no label (it shows part of the key), no user id.
  return { ok: r.ok, status: r.status, limit: d.limit ?? null, limitRemaining: d.limit_remaining ?? null, expiresAt: d.expires_at ?? null, usage: d.usage ?? null, isFreeTier: d.is_free_tier ?? null };
}

async function models() {
  let r = await call('/api/v1/models');
  const authNeeded = r.reached && r.status === 401;
  if (authNeeded && key) r = await call('/api/v1/models', { headers: auth() });
  if (!r.reached) return { ok: false, cors: false, error: r.error };
  const list = Array.isArray(r.body?.data) ? r.body.data : [];
  const price = (m) => Number(m.pricing?.prompt ?? Infinity) * 30 + Number(m.pricing?.completion ?? Infinity) * 16;
  const text = list.filter((m) => !m.architecture?.output_modalities || m.architecture.output_modalities.includes('text'));
  const free = text.filter((m) => m.id.endsWith(':free') && price(m) === 0);
  const pick = free[0] ?? [...text].sort((a, b) => price(a) - price(b))[0];
  if (!pick) return { ok: false, error: 'no model found', count: list.length };
  return { ok: true, cors: true, authNeeded, count: list.length, model: pick.id, free: price(pick) === 0, estimatedCostUsd: price(pick) };
}

async function ask({ model, prompt }) {
  if (!key) return { ok: false, error: 'signed out' };
  const r = await call('/api/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', ...auth() }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: 16 }) });
  if (!r.reached) return { ok: false, cors: false, error: r.error };
  if (r.status === 401 || r.status === 403) { key = null; return { ok: false, refused: true, status: r.status, error: 'OpenRouter no longer accepts this key; signed out' }; }
  // A 200 with a choice is a working call. Some models spend a small token cap
  // on reasoning and return no text; that's still a successful call.
  const msg = r.body?.choices?.[0]?.message;
  const content = typeof msg?.content === 'string' && msg.content.trim() ? redact(msg.content).slice(0, 120) : null;
  const reply = content ?? (msg ? `(no text: the ${r.body?.usage?.completion_tokens ?? 16} tokens went to ${msg.reasoning ? 'reasoning' : 'nothing visible'})` : null);
  return { ok: r.ok && !!msg, cors: true, status: r.status, reply, usage: r.body?.usage ?? null, error: r.ok && msg ? undefined : redact(JSON.stringify(r.body)).slice(0, 200) };
}

self.onmessage = async ({ data: m }) => {
  let r;
  try {
    if (m.op === 'prepare') r = await prepare(m);
    else if (m.op === 'exchange') r = await exchange(m);
    else if (m.op === 'keyInfo') r = await keyInfo();
    else if (m.op === 'models') r = await models();
    else if (m.op === 'ask') r = await ask(m);
    else if (m.op === 'status') r = { signedIn: !!key };
    else if (m.op === 'forget') { key = null; r = { ok: true }; }
    else r = { ok: false, error: 'unknown operation' };
  } catch (e) { r = { ok: false, error: redact(e.message || e) }; }
  self.postMessage({ id: m.id, ...r });
};
