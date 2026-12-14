// G1-11 backup encryption candidate, for the owner's choices 1A, 2A and 3A
// (D-068; options paper NEXUS-BACKUP-ENCRYPTION-OPTIONS.md). Proof code only:
// it selects no algorithm, format or number (OQ-D10, OQ-S8). Web Crypto only,
// so the same file runs in Node and in a browser.
//
// Candidate (Proposed; ASSUMPTION where marked):
// - 1A. The backup key pair is ECDH P-256. Devices keep only the public half
//   (the "closing" key). Each backup gets a fresh AES-256-GCM key, made from an
//   ephemeral ECDH exchange with the public key and HKDF-SHA-256 (the shape of
//   HPKE). ASSUMPTION: these algorithms; P-256 matches the passkeys (D-064 4A).
// - 2A. The private half exists only as the backup code the user saves. It is
//   held in memory for a restore and then dropped. No device stores it.
// - 3A. The backup code is separate from the device recovery code (G1-6), so a
//   device recovery doesn't touch it.
// - Each backup is signed by the device that made it (its G1-6 key). Restore
//   refuses unknown signers, changed files, and backups that claim a time
//   after their device was removed. Backups from a device removed later are
//   accepted with a warning: after losing every device, all old backups are
//   from removed devices.
// - The outside label holds only what restore needs to choose: format, time,
//   device, which code, size. Everything else is inside the encryption.
import * as T from '../g1-6-device-trust/trust.mjs';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
export const FORMAT = 'nexus-backup', VERSION = 1;
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

export class Refused extends Error { constructor(code, detail) { super(`${code}${detail ? ': ' + detail : ''}`); this.code = code; this.detail = detail; } }

// ---------- the backup code ----------
// ASSUMPTION: Crockford base32 of the 32-byte private scalar plus a 2-byte
// checksum: 55 characters, shown in groups of 4. Words are an Open alternative.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function toB32(bytes) { let bits = 0, v = 0, out = ''; for (const b of bytes) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; }
function fromB32(s) { const out = []; let bits = 0, v = 0; for (const ch of s) { const i = B32.indexOf(ch); if (i < 0) return null; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); }
const normalize = (code) => code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
export const fingerprint = async (pub) => toB32(await T.sha256(T.unb64u(pub))).slice(0, 8);

// Made once, at setup. Returns the code to show the user, and the public half
// that every device keeps.
export async function makeBackupCode() {
  const kp = await subtle.generateKey(ECDH, true, ['deriveBits']);
  const jwk = await subtle.exportKey('jwk', kp.privateKey);
  const d = T.unb64u(jwk.d);
  const sum = (await T.sha256(cat(enc.encode('nexus-backup-code|'), d))).slice(0, 2);
  const code = toB32(cat(d, sum)).match(/.{1,4}/g).join('-');
  const pub = T.b64u(await subtle.exportKey('raw', kp.publicKey));
  return { code, pub, fingerprint: await fingerprint(pub) };
}
async function parseCode(code) {
  const raw = fromB32(normalize(code));
  if (!raw || raw.length !== 34) throw new Refused('code-mistyped', 'not the right length or has characters a code never has');
  const d = raw.slice(0, 32), sum = raw.slice(32);
  const want = (await T.sha256(cat(enc.encode('nexus-backup-code|'), d))).slice(0, 2);
  if (sum[0] !== want[0] || sum[1] !== want[1]) throw new Refused('code-mistyped', 'a character is wrong');
  return d;
}

// ---------- making a backup (1A: needs only the public key) ----------
async function aeadKey(shared, ephPub, recipientPub) {
  const ikm = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: cat(T.unb64u(ephPub), T.unb64u(recipientPub)), info: enc.encode('nexus-backup-v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const signedBytes = async (header, ct) => cat(enc.encode(T.canon(header) + '|'), await T.sha256(ct));

export async function sealBackup(snapshot, { recipientPub, device, env, at }) {
  const eph = await subtle.generateKey(ECDH, false, ['deriveBits']); // the ephemeral private key is never exported or kept
  const ephPub = T.b64u(await subtle.exportKey('raw', eph.publicKey));
  const rpub = await subtle.importKey('raw', T.unb64u(recipientPub), ECDH, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: rpub }, eph.privateKey, 256));
  const key = await aeadKey(shared, ephPub, recipientPub);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const header = { format: FORMAT, v: VERSION, env, at, device: device.id, code: await fingerprint(recipientPub), recipientPub, ephPub, iv: T.b64u(iv), size: snapshot.length };
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(T.canon(header)) }, key, snapshot));
  const sig = await device.sign(await signedBytes(header, ct));
  return { header, sig, ct: T.b64u(ct) };
}

// ---------- checking and opening ----------
// When was each device trusted? From the device list's valid entries.
export function deviceHistory(entries, state) {
  const byHash = new Map(); const out = new Map();
  return (async () => {
    for (const e of entries) byHash.set(await T.entryHash(e), e);
    for (const h of state.valid) {
      const b = byHash.get(h).body;
      if (b.subject && !out.has(b.subject.id)) out.set(b.subject.id, { rec: b.subject, addedAt: b.at, removedAt: null });
      for (const t of [b.target, ...(b.remove ?? [])].filter(Boolean)) if (out.has(t) && (b.type === 'remove' || b.type === 'recover')) out.get(t).removedAt = Math.min(out.get(t).removedAt ?? Infinity, b.at);
    }
    return out;
  })();
}

// Check everything that can be checked without the code: who made it, and
// that nothing was changed. Returns a label for the restore list.
export async function checkBackup(file, history, { env }) {
  const h = file?.header;
  if (!h || h.format !== FORMAT) throw new Refused('not-a-backup');
  if (!Number.isInteger(h.v) || h.v > VERSION) throw new Refused('newer-version', 'made by a newer NEXUS; update to open it');
  if (h.env !== env) throw new Refused('other-environment');
  let ct; try { ct = T.unb64u(file.ct); } catch { throw new Refused('damaged'); }
  const who = history.get(h.device);
  if (!who) throw new Refused('unknown-device', 'not made by a device on your trusted list');
  if (!(await T.verifySig(who.rec, await signedBytes(h, ct), file.sig))) throw new Refused('damaged', 'the backup was changed, cut off or not signed by its device');
  if (h.at < who.addedAt) throw new Refused('bad-time', 'dated before its device was trusted');
  if (who.removedAt !== null && h.at >= who.removedAt) throw new Refused('bad-time', 'dated after its device was removed');
  return { at: h.at, device: who.rec.name ?? h.device, code: h.code, size: h.size, warning: who.removedAt !== null ? `made by ${who.rec.name ?? 'a device'} you have since removed` : null };
}

// Open with the backup code. The code's key lives in this call only.
export async function openBackup(file, code, history, { env }) {
  const label = await checkBackup(file, history, { env });
  const d = await parseCode(code);
  const h = file.header;
  const r = T.unb64u(h.recipientPub);
  let priv;
  try { priv = await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: T.b64u(d), x: T.b64u(r.slice(1, 33)), y: T.b64u(r.slice(33, 65)), ext: false }, ECDH, false, ['deriveBits']); }
  catch { throw new Refused('wrong-code', `this backup needs the code ending ${h.code}`); }
  // The private key must match the public key named in the label.
  const check = await subtle.generateKey(ECDH, false, ['deriveBits']);
  const a = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', r, ECDH, false, []) }, check.privateKey, 256));
  let b; try { b = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: check.publicKey }, priv, 256)); } catch { b = null; }
  if (!b || hex(a) !== hex(b)) throw new Refused('wrong-code', `this backup needs the code ending ${h.code}`);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', T.unb64u(h.ephPub), ECDH, false, []) }, priv, 256));
  const key = await aeadKey(shared, h.ephPub, h.recipientPub);
  try { return { label, snapshot: new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: T.unb64u(h.iv), additionalData: enc.encode(T.canon(h)) }, key, T.unb64u(file.ct))) }; }
  catch { throw new Refused('damaged', 'did not decrypt'); }
}

// Choose a restore point: the newest backup that checks out; say why others were skipped.
export async function restorePoints(files, history, { env }) {
  const ok = [], skipped = [];
  for (const f of files) { try { ok.push({ file: f, label: await checkBackup(f, history, { env }) }); } catch (e) { skipped.push({ at: f?.header?.at, why: e.code }); } }
  ok.sort((x, y) => y.label.at - x.label.at);
  return { newest: ok[0] ?? null, usable: ok.map((x) => x.label), skipped };
}
