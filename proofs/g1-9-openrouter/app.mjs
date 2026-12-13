// Page for the REAL OpenRouter test (proof G1-9; D-059, D-060). Proof code only.
// The page never sees the key: it talks to the credential worker, which does.
const $ = (id) => document.getElementById(id);
const log = [];
const report = () => `NEXUS G1-9 real OpenRouter test\nMode: ${$('mode').textContent}\nBrowser: ${navigator.userAgent}\n\n${log.join('\n')}`;
const note = (line) => { log.push(`${new Date().toISOString()} ${line}`); $('report').value = report(); };
const verdict = (id, cls, text) => { $(id).className = `verdict ${cls}`; $(id).textContent = text; };
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('mode').textContent = standalone ? 'Home-screen app' : 'Browser tab';
$('ua').textContent = navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 80);

const worker = new Worker('cred-worker.mjs', { type: 'module' });
let seq = 0; const waiting = new Map();
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
const call = (op, args = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); worker.postMessage({ id, op, ...args }); });
const refresh = async () => { const s = await call('status'); $('signed').textContent = s.signedIn ? 'yes' : 'no'; return s; };

let authorizeUrl = null;
let prepared = 0;
const prepare = async () => { prepared++; authorizeUrl = (await call('prepare', { limit: 1, expiration: '1-hour' })).authorizeUrl; $('signin').disabled = false; };
let popup = null;
let used = new Set();
async function receive(data, via) {
  if (!data || data.type !== 'g1-9-or') return;
  if (data.code && used.has(data.code)) return; // the same code can arrive by two ways
  if (data.code) used.add(data.code);
  if (data.error || !data.code) { note(`sign-in did not return a code (${data.error || 'no code'}) via ${via}`); $('o1').textContent = 'OpenRouter did not return a sign-in code.'; verdict('v1', 'bad', 'Failed'); await prepare(); return; }
  const r = await call('exchange', { code: data.code, state: data.state });
  note(`code received via ${via}; state returned: ${!!data.state}; exchange ${r.ok ? 'succeeded' : 'failed'}${r.ok ? `; response fields: ${r.responseFields.join(', ')}` : `: ${r.error}`}; browser call to OpenRouter ${r.cors === false ? 'BLOCKED' : 'allowed'}`);
  $('o1').textContent = r.ok ? `Signed in (code came back by ${via}).` : `Sign-in failed: ${r.error}`;
  verdict('v1', r.ok ? 'ok' : 'bad', r.ok ? 'Signed in' : 'Failed');
  await refresh();
  if (!r.ok) await prepare();
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'g1-9-or') return;
  // iOS can replace the sign-in window's handle after it passes through
  // openrouter.ai, so the sender may not match the window we opened. The
  // worker's state check, and PKCE, are what protect the exchange.
  receive(e.data, e.source === popup ? 'window message' : 'window message (sender changed)');
});
new BroadcastChannel('g1-9-or').onmessage = (e) => receive(e.data, 'broadcast');
$('usecode').onclick = async () => {
  const code = $('code').value.trim();
  if (!code) return;
  $('code').value = '';
  await receive({ type: 'g1-9-or', code, state: null }, 'pasted code');
};
document.addEventListener('visibilitychange', () => note(`app ${document.visibilityState}`));
$('signin').onclick = () => {
  popup = window.open(authorizeUrl, '_blank');
  note(popup ? 'OpenRouter sign-in window opened' : 'sign-in window was blocked');
  if (!popup) { $('o1').textContent = 'The sign-in window was blocked.'; verdict('v1', 'bad', 'Blocked'); }
};

// Every place this page can read. OpenRouter keys start with "sk-or-".
const KEY = /sk-or-[A-Za-z0-9_-]{8,}/;
async function scan() {
  const found = [];
  const look = (where, text) => { if (KEY.test(String(text))) found.push(where); };
  for (let i = 0; i < localStorage.length; i++) look('localStorage', localStorage.getItem(localStorage.key(i)));
  for (let i = 0; i < sessionStorage.length; i++) look('sessionStorage', sessionStorage.getItem(sessionStorage.key(i)));
  look('cookies', document.cookie);
  look('page HTML', document.documentElement.outerHTML);
  look('address and history', location.href + JSON.stringify(history.state));
  look('loaded addresses', performance.getEntries().map((e) => e.name).join(' '));
  for (const k of Object.keys(window)) { try { look(`window.${k}`, JSON.stringify(window[k])); } catch {} }
  for (const name of await caches.keys()) { const c = await caches.open(name); for (const req of await c.keys()) look(`Cache ${name}`, req.url + await (await c.match(req)).text()); }
  const dbs = indexedDB.databases ? await indexedDB.databases() : [];
  for (const { name } of dbs) {
    const db = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    for (const store of db.objectStoreNames) { const all = await new Promise((res) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); }); look(`IndexedDB ${name}/${store}`, JSON.stringify(all)); }
    db.close();
  }
  return found;
}
const line = (pass, text) => `${pass ? 'PASS' : 'FAIL'}  ${text}`;

$('checks').onclick = async () => {
  if (!(await refresh()).signedIn) { $('o2').textContent = 'Sign in first.'; return; }
  $('checks').disabled = true; $('o2').textContent = 'Running…';
  const out = [];
  const k = await call('keyInfo');
  out.push(line(k.ok, `key settings read from the browser: limit ${k.limit === null ? 'none' : 'US$' + k.limit}, expires ${k.expiresAt ?? 'never'}${k.ok ? '' : ' — ' + k.error}`));
  out.push(line(k.ok && k.limit !== null && k.limit <= 1, 'the US$1 spending limit was applied'));
  out.push(line(k.ok && !!k.expiresAt, 'an expiry was applied'));
  const m = await call('models');
  out.push(line(m.ok, `model list read from the browser (${m.count ?? 0} models${m.authNeeded ? ', needed the key' : ''}); chose ${m.model ?? '—'}${m.free ? ' (free)' : m.ok ? ` (about US$${m.estimatedCostUsd.toFixed(6)})` : ''}${m.ok ? '' : ' — ' + m.error}`));
  if (m.ok) {
    const a = await call('ask', { model: m.model, prompt: 'Reply with the single word: ok' });
    out.push(line(a.ok, `one prompt sent from the browser (HTTP ${a.status ?? '—'}): ${a.ok ? `reply "${a.reply}"` : a.error}${a.usage ? `; tokens ${a.usage.prompt_tokens ?? '?'} in, ${a.usage.completion_tokens ?? '?'} out${a.usage.cost !== undefined ? `, cost US$${a.usage.cost}` : ''}` : ''}`));
  }
  const found = await scan();
  out.push(line(found.length === 0, `no key in any storage, the page, its address or history${found.length ? ': ' + found.join(', ') : ''}`));
  const pass = out.every((l) => l.startsWith('PASS'));
  verdict('v2', pass ? 'ok' : 'bad', pass ? 'Pass' : 'Fail');
  $('o2').textContent = out.join('\n');
  note(`checks (signed in):\n  ${out.join('\n  ')}`);
  $('checks').disabled = false;
};

$('revoked').onclick = async () => {
  if (!(await refresh()).signedIn) { $('o3').textContent = 'Not signed in: sign in, revoke the key on openrouter.ai, then tap this.'; return; }
  const k = await call('keyInfo');
  const refused = k.refused === true;
  const s = await refresh();
  const pass = refused && !s.signedIn;
  verdict('v3', pass ? 'ok' : 'bad', pass ? 'Pass' : (k.ok ? 'Still accepted' : 'Fail'));
  $('o3').textContent = pass ? 'OpenRouter refused the revoked key, and the app signed out.' : k.ok ? 'OpenRouter still accepts the key. Revoke it on openrouter.ai and try again (it may take a minute).' : `Unexpected: ${k.error}`;
  note(`revoked-key check: ${pass ? 'PASS, refused with HTTP ' + k.status + ' and signed out' : k.ok ? 'key still accepted' : 'FAIL ' + k.error}`);
};

$('reopen').onclick = async () => {
  const s = await refresh();
  const found = await scan();
  const pass = !s.signedIn && found.length === 0;
  verdict('v4', pass ? 'ok' : 'bad', pass ? 'Pass' : 'Fail');
  $('o4').textContent = [line(!s.signedIn, 'signed out after reopening'), line(found.length === 0, 'no key anywhere')].join('\n');
  note(`after reopening: signed in ${s.signedIn}; key found in ${found.length ? found.join(', ') : 'nothing'}`);
};

$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('report').value); $('copymsg').textContent = 'Report copied.'; } catch { $('report').select(); $('copymsg').textContent = 'Select all and copy.'; } };
await prepare();
await refresh();
note('page ready (a new sign-in can only finish in the same opening of the app that started it)');
