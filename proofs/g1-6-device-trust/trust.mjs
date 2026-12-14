// G1-6 candidate: the shared, signed device list (D-064 1A), the pairing exchange
// (2A), the recovery code (3A) and passkey signatures (4A). Proof code only. It
// selects no protocol, algorithm, transport or number (security spec §7.3, OQ-S2).
// Runs unchanged in Node (>= 22) and in a browser: Web Crypto only, no dependency.
//
// ASSUMPTIONS (marked where used): ECDSA P-256 with SHA-256 everywhere (a passkey
// on Apple platforms uses it); canonical JSON with sorted keys; a 5-minute
// pairing code; a 24-hour staleness limit; 4 words from a 64-word list.
const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const PAIRING_TTL_MS = 5 * 60_000; // ASSUMPTION (Open)
export const MAX_STALE_MS = 24 * 3600_000; // ASSUMPTION (Open)
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };

// ---------- encoding ----------
export const b64u = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export const canon = (v) => JSON.stringify(sortDeep(v));
const sortDeep = (v) => Array.isArray(v) ? v.map(sortDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, sortDeep(v[k])])) : v;
export const sha256 = async (bytes) => new Uint8Array(await subtle.digest('SHA-256', typeof bytes === 'string' ? enc.encode(bytes) : bytes));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const randomB64u = (n = 16) => b64u(globalThis.crypto.getRandomValues(new Uint8Array(n)));

// ECDSA signatures: Web Crypto uses raw r||s; WebAuthn uses DER.
export function derToRaw(der) {
  let i = 2; const out = [];
  for (let k = 0; k < 2; k++) {
    if (der[i] !== 0x02) throw new Error('bad DER');
    const len = der[i + 1]; let v = der.slice(i + 2, i + 2 + len); i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const p = new Uint8Array(32); p.set(v, 32 - v.length); out.push(p);
  }
  return cat(out[0], out[1]);
}
export function rawToDer(raw) {
  const int = (v) => { let i = 0; while (i < 31 && v[i] === 0) i++; v = v.slice(i); if (v[0] & 0x80) v = cat(new Uint8Array([0]), v); return cat(new Uint8Array([0x02, v.length]), v); };
  const r = int(raw.slice(0, 32)), s = int(raw.slice(32));
  return cat(new Uint8Array([0x30, r.length + s.length]), r, s);
}

// ---------- keys ----------
export const deviceId = async (pub) => b64u(await sha256(unb64u(pub))).slice(0, 22);
const importPub = (pub) => subtle.importKey('raw', unb64u(pub), ALG, true, ['verify']);

// A software device key (Node runtimes, and the browser's own tests). The private
// key is created non-extractable: nothing can read it out.
export async function softwareKey() {
  const kp = await subtle.generateKey(ALG, false, ['sign', 'verify']);
  const pub = b64u(await subtle.exportKey('raw', kp.publicKey));
  const id = await deviceId(pub);
  return { id, pub, kind: 'es256', privateKey: kp.privateKey, sign: async (bytes) => ({ kind: 'es256', sig: b64u(await subtle.sign(SIG, kp.privateKey, bytes)) }) };
}

// A signer backed by a WebAuthn assertion (a passkey). getAssertion(challenge)
// must return { authenticatorData, clientDataJSON, signature } as ArrayBuffers.
export function webauthnSigner({ id, pub, rpId, origin, getAssertion }) {
  return { id, pub, kind: 'webauthn', rpId, origin, sign: async (bytes) => {
    const a = await getAssertion(await sha256(bytes));
    return { kind: 'webauthn', authenticatorData: b64u(a.authenticatorData), clientDataJSON: b64u(a.clientDataJSON), signature: b64u(a.signature) };
  } };
}

// Verify a signature made by a device record { pub, kind, rpId, origin }.
export async function verifySig(rec, bytes, s) {
  try {
    if (!s || s.kind !== rec.kind) return false;
    const key = await importPub(rec.pub);
    if (s.kind === 'es256') return await subtle.verify(SIG, key, unb64u(s.sig), bytes);
    if (s.kind === 'webauthn') {
      const ad = unb64u(s.authenticatorData), cdj = unb64u(s.clientDataJSON);
      const cd = JSON.parse(dec.decode(cdj));
      if (cd.type !== 'webauthn.get' || cd.challenge !== b64u(await sha256(bytes)) || cd.origin !== rec.origin) return false;
      if (!eq(ad.slice(0, 32), await sha256(rec.rpId))) return false;
      const flags = ad[32];
      if (!(flags & 0x01) || !(flags & 0x04)) return false; // user present and user verified (Face ID)
      return await subtle.verify(SIG, key, derToRaw(unb64u(s.signature)), cat(ad, await sha256(cdj)));
    }
  } catch { return false; }
  return false;
}

// ---------- the signed device list (1A) ----------
// An entry: { body: { v, env, type, prev, at, signer, subject?, target?, remove?, recovery? }, sig }.
// type: genesis (the first device, self-signed, names the first recovery key),
//       add, remove, recover (signed by the recovery key: adds one device, may
//       remove lost ones, and replaces the recovery key).
export const entryHash = async (e) => b64u(await sha256(canon(e)));
const bodyBytes = (body) => enc.encode(canon(body));
const record = (d, extra) => ({ id: d.id, pub: d.pub, kind: d.kind, ...(d.kind === 'webauthn' ? { rpId: d.rpId, origin: d.origin } : {}), ...extra });
export const MEMBER_SCOPE = 'member'; // Pairing grants membership only; running workflows is a separate permission (D2).

export async function makeEntry(signer, body) {
  const b = { v: 1, ...body, signer: body.type === 'recover' ? 'recovery' : signer.id };
  return { body: b, sig: await signer.sign(bodyBytes(b)) };
}
export const genesis = (first, { env, name, platform, recoveryPub, at }) =>
  makeEntry(first, { type: 'genesis', env, prev: null, at, subject: record(first, { name, platform, scope: MEMBER_SCOPE }), recovery: recoveryPub });
export const addEntry = (signer, prev, { env, device, name, platform, scope = MEMBER_SCOPE, at }) =>
  makeEntry(signer, { type: 'add', env, prev, at, subject: record(device, { name, platform, scope }) });
export const removeEntry = (signer, prev, { env, target, at }) => makeEntry(signer, { type: 'remove', env, prev, at, target });
export const recoverEntry = (recoveryKey, prev, { env, device, name, platform, remove = [], newRecoveryPub, at }) =>
  makeEntry(recoveryKey, { type: 'recover', env, prev, at, subject: record(device, { name, platform, scope: MEMBER_SCOPE }), remove, recovery: newRecoveryPub });

// Work out who is trusted from any set of entries (received in any order, possibly
// forked, possibly with duplicates). Returns the state and every rejection with its reason.
export async function computeState(entries, { env }) {
  const all = new Map();
  for (const e of entries) all.set(await entryHash(e), e); // a replayed entry is the same entry
  const rejected = new Map();
  const reject = (h, why) => { if (!rejected.has(h)) rejected.set(h, why); };
  for (const [h, e] of all) if (e.body?.env !== env) reject(h, 'other environment');
  const geneses = [...all].filter(([h, e]) => !rejected.has(h) && e.body.type === 'genesis');
  if (geneses.length !== 1) { for (const [h] of geneses) reject(h, 'more than one genesis'); return { trusted: new Map(), rejected, heads: [] }; }
  const chainOf = (h) => { const c = []; let cur = h; const seen = new Set(); while (cur && all.has(cur) && !seen.has(cur)) { seen.add(cur); c.unshift(cur); cur = all.get(cur).body.prev; } return cur ? null : c; };
  const isAncestor = (a, b) => { const c = chainOf(b); return !!c && c.includes(a) && a !== b; };
  const excluded = new Set(); // dropped by the fork rules; recomputed to a fixpoint

  for (let round = 0; round < 50; round++) {
    // 1. Validate each entry against the state along its own chain.
    const valid = new Map(); const why = new Map();
    for (const [h, e] of all) {
      if (rejected.has(h)) continue;
      const chain = chainOf(h);
      if (!chain || all.get(chain[0]).body.type !== 'genesis') { why.set(h, 'unknown or missing earlier entry'); continue; }
      let trusted = new Map(), recovery = null, ok = true;
      for (const ch of chain) {
        const x = all.get(ch), b = x.body;
        if (rejected.has(ch) || excluded.has(ch) || why.has(ch)) { ok = false; break; }
        let r = null;
        if (b.type === 'genesis') {
          if (b.prev !== null || b.signer !== b.subject.id || b.subject.id !== await deviceId(b.subject.pub) || !b.recovery) r = 'malformed genesis';
          else if (!(await verifySig(b.subject, bodyBytes(b), x.sig))) r = 'bad signature';
          if (!r) { trusted = new Map([[b.subject.id, b.subject]]); recovery = b.recovery; }
        } else if (b.type === 'add' || b.type === 'remove') {
          const signer = trusted.get(b.signer);
          if (!signer) r = 'signer not trusted here';
          else if (!(await verifySig(signer, bodyBytes(b), x.sig))) r = 'bad signature';
          else if (b.type === 'add') {
            if (b.subject.scope !== MEMBER_SCOPE) r = 'pairing may not grant more than membership';
            else if (b.subject.id !== await deviceId(b.subject.pub)) r = 'device id does not match its key';
            else if (trusted.has(b.subject.id)) r = 'already trusted';
            else { trusted = new Map(trusted); trusted.set(b.subject.id, b.subject); }
          } else {
            if (!trusted.has(b.target)) r = 'target not trusted here';
            else if (b.target !== b.signer && [...trusted.keys()].filter((k) => k !== b.target).every((k) => k === b.signer)) r = 'removing the last other device needs the recovery code';
            else { trusted = new Map(trusted); trusted.delete(b.target); }
          }
        } else if (b.type === 'recover') {
          if (!recovery || !b.recovery || b.recovery === recovery) r = 'recovery must name a new recovery key';
          else if (!(await verifySig({ pub: recovery, kind: 'es256' }, bodyBytes(b), x.sig))) r = 'not signed by the current recovery key';
          else if (b.subject.id !== await deviceId(b.subject.pub) || b.subject.scope !== MEMBER_SCOPE) r = 'malformed recovery device';
          else { trusted = new Map(trusted); for (const t of b.remove ?? []) trusted.delete(t); trusted.set(b.subject.id, b.subject); recovery = b.recovery; }
        } else r = 'unknown entry type';
        if (r) { if (ch === h) why.set(h, r); ok = false; break; }
      }
      if (ok) valid.set(h, all.get(h)); else if (!why.has(h)) why.set(h, 'depends on a rejected or dropped entry');
    }
    // 2. Fork rules (Proposed, options paper §3.1).
    const removes = [...valid].filter(([, e]) => e.body.type === 'remove' || e.body.type === 'recover');
    const removedBy = (id) => removes.filter(([, e]) => e.body.target === id || (e.body.remove ?? []).includes(id));
    let changed = false;
    const drop = (h, reason) => { if (!excluded.has(h)) { excluded.add(h); why.set(h, reason); rejected.set(h, reason); changed = true; } };
    // a. An addition signed by a device removed on another branch is dropped.
    for (const [h, e] of valid) if (e.body.type === 'add' && removedBy(e.body.signer).some(([rh]) => !isAncestor(h, rh))) drop(h, 'signer was removed on another branch');
    // b. A recovery key used twice (on different branches): both uses are dropped and flagged.
    const byKey = new Map();
    for (const [h, e] of valid) if (e.body.type === 'recover') { const k = canon(chainRecovery(all, chainOf(h))); byKey.set(k, [...(byKey.get(k) ?? []), h]); }
    for (const hs of byKey.values()) if (hs.length > 1) for (const h of hs) drop(h, 'recovery code used twice');
    // c. Removals on separate branches may not leave one device as the only survivor.
    if (!changed) {
      const st = finalState(valid, excluded);
      if (st.size === 1) { const [only] = st.keys(); for (const [h, e] of removes) if (e.body.type === 'remove' && e.body.signer === only) drop(h, 'removals on separate branches would leave one device alone; needs the recovery code'); }
    }
    if (!changed) {
      for (const [h, r] of why) if (!valid.has(h)) reject(h, r);
      const trusted = finalState(valid, excluded);
      const heads = [...valid.keys()].filter((h) => ![...valid.values()].some((e) => e.body.prev === h));
      const recs = [...valid.keys()].filter((h) => all.get(h).body.type === 'recover').sort((x, y) => chainOf(y).length - chainOf(x).length);
      const recovery = recs.length ? all.get(recs[0]).body.recovery : all.get(geneses[0][0]).body.recovery;
      return { trusted, rejected, heads, recovery, valid: [...valid.keys()] };
    }
  }
  throw new Error('device list did not settle');
}
function chainRecovery(all, chain) { let r = null; for (const h of chain.slice(0, -1)) { const b = all.get(h).body; if (b.recovery) r = b.recovery; } return r; }
function finalState(valid, excluded) {
  const t = new Map(); const removed = new Set();
  for (const [h, e] of valid) {
    if (excluded.has(h)) continue;
    const b = e.body;
    if (b.type === 'genesis' || b.type === 'add' || b.type === 'recover') t.set(b.subject.id, b.subject);
    if (b.type === 'remove') removed.add(b.target);
    for (const x of b.remove ?? []) removed.add(x);
  }
  for (const r of removed) t.delete(r);
  return t;
}

// A request from another device: accepted only from a trusted device, with a
// valid signature, while this device's list is fresh (fail closed when stale).
export async function acceptRequest(state, { from, body, sig }, { lastConfirmedAt, now }) {
  if (now - lastConfirmedAt > MAX_STALE_MS) return { ok: false, why: 'device list is stale; refresh it from another device first' };
  const rec = state.trusted.get(from);
  if (!rec) return { ok: false, why: 'not a trusted device' };
  if (!(await verifySig(rec, enc.encode(canon(body)), sig))) return { ok: false, why: 'bad signature' };
  return { ok: true };
}
export const signRequest = async (dev, body) => ({ from: dev.id, body, sig: await dev.sign(enc.encode(canon(body))) });

// What the AI may see about devices (D5): names and status only.
export const statusForAI = (state) => [...state.trusted.values()].map((d) => ({ name: d.name, platform: d.platform, status: 'trusted' }));

// ---------- pairing (2A) ----------
// ASSUMPTION: 64 short, distinct words; 4 of them (24 bits) are compared on both screens.
export const WORDS = 'apple bear cloud drum eagle fern grape harbor iron jade kite lemon maple nest ocean pearl quilt river stone tiger umbrella violet whale yarn zebra anchor bridge candle dolphin ember forest garden honey island jungle kettle lantern meadow needle orchid pepper rocket silver tulip valley willow amber basket cactus desert falcon glacier hammer igloo jacket koala ladder marble north olive piano rabbit saddle'.split(' ');
export async function words(secret, pubNew, pubTrusted) {
  const h = await sha256(cat(enc.encode('nexus-g1-6-words|'), unb64u(secret), unb64u(pubNew), unb64u(pubTrusted)));
  return [0, 1, 2, 3].map((i) => WORDS[h[i] & 63]);
}
// The new device: shows this as a QR code (or, for a device with no screen, as a code to type).
export async function pairingOffer(dev, { env, name, platform, now }) {
  return { v: 1, env, pub: dev.pub, kind: dev.kind, rpId: dev.rpId, origin: dev.origin, name, platform, scope: MEMBER_SCOPE, secret: randomB64u(16), exp: now + PAIRING_TTL_MS };
}
// The trusted device, after scanning: checks the code and sends a hello.
export async function scanOffer(offer, trusted, { env, now, used }) {
  if (offer.env !== env) return { ok: false, why: 'code is for another environment' };
  if (now > offer.exp) return { ok: false, why: 'code expired' };
  if (used.has(offer.secret)) return { ok: false, why: 'code already used' };
  used.add(offer.secret);
  const nonce = randomB64u(16);
  return { ok: true, hello: { pub: trusted.pub, nonce }, words: await words(offer.secret, offer.pub, trusted.pub) };
}
// The new device: proves it holds its key, and shows the words from its side.
export async function answerHello(dev, offer, hello) {
  const proof = await dev.sign(enc.encode(canon({ purpose: 'nexus-g1-6-pairing', env: offer.env, secret: offer.secret, nonce: hello.nonce, trusted: hello.pub })));
  return { proof, words: await words(offer.secret, dev.pub, hello.pub) };
}
// The trusted device: checks the proof; the user then compares the words and confirms.
export async function checkProof(offer, hello, proof) {
  const id = await deviceId(offer.pub);
  return verifySig({ id, pub: offer.pub, kind: offer.kind, rpId: offer.rpId, origin: offer.origin }, enc.encode(canon({ purpose: 'nexus-g1-6-pairing', env: offer.env, secret: offer.secret, nonce: hello.nonce, trusted: hello.pub })), proof);
}
