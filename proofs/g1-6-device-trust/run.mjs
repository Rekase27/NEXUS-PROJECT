// G1-6 proof checks (Node part): the signed device list, pairing, recovery and
// passkey-signature verification, with synthetic devices and keys only.
// Usage: node run.mjs   (writes evidence-node<major>-<platform>.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from './trust.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const ENV = 'nexus-env-test-1';
const H = 3600_000;
let clock = Date.UTC(2026, 11, 14, 9);
const at = () => (clock += 1000);
const st = (entries) => T.computeState(entries, { env: ENV });
const ids = (s) => [...s.trusted.keys()].sort();
const why = async (s, e) => s.rejected.get(await T.entryHash(e));

// A software stand-in for a passkey, so the WebAuthn verification path is tested
// in Node too. The real passkey runs on the iPad and iPhone (index.html).
async function fakePasskey({ rpId = 'nexus.example', origin = 'https://nexus.example', uv = true } = {}) {
  const k = await T.softwareKey();
  const signer = T.webauthnSigner({ id: k.id, pub: k.pub, rpId, origin, getAssertion: async (challenge) => {
    const cdj = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: T.b64u(challenge), origin, crossOrigin: false }));
    const ad = new Uint8Array(37); ad.set(await T.sha256(rpId), 0); ad[32] = 0x01 | (uv ? 0x04 : 0) | 0x08 | 0x10; // UP, UV, backup-eligible, backed up
    const cdh = await T.sha256(cdj); const data = new Uint8Array(ad.length + 32); data.set(ad); data.set(cdh, ad.length);
    const raw = T.unb64u((await k.sign(data)).sig);
    return { authenticatorData: ad, clientDataJSON: cdj, signature: T.rawToDer(raw) };
  } });
  return signer;
}

// ---------- Setup: the first device and the recovery code ----------
const ipad = await fakePasskey(); const recovery = await T.softwareKey();
const g = await T.genesis(ipad, { env: ENV, name: 'iPad', platform: 'iPadOS', recoveryPub: recovery.pub, at: at() });
let s = await st([g]);
record('setup: the first device is trusted, and the list names a recovery key', s.trusted.size === 1 && s.trusted.has(ipad.id) && s.recovery === recovery.pub);
let exported = false; try { await globalThis.crypto.subtle.exportKey('pkcs8', recovery.privateKey); exported = true; } catch {}
record('a device private key is created non-extractable: it cannot be read out', !exported);

// ---------- Pairing (2A) ----------
const used = new Set();
const server = await T.softwareKey();
{
  const offer = await T.pairingOffer(server, { env: ENV, name: 'Home server', platform: 'Linux', now: clock });
  const scan = await T.scanOffer(offer, ipad, { env: ENV, now: clock + 1000, used });
  const ans = await T.answerHello(server, offer, scan.hello);
  const proofOk = await T.checkProof(offer, scan.hello, ans.proof);
  record('pairing: both screens show the same 4 words, and the new device proves it holds its key', scan.ok && proofOk && scan.words.join(' ') === ans.words.join(' '), { words: scan.words.join(' ') });
  const add = await T.addEntry(ipad, await T.entryHash(g), { env: ENV, device: server, name: offer.name, platform: offer.platform, at: at() });
  s = await st([g, add]);
  record('after the user confirms, the trusted device signs it onto the list', s.trusted.has(server.id) && s.trusted.size === 2);
  record('pairing grants membership only: no permission to run workflows', s.trusted.get(server.id).scope === T.MEMBER_SCOPE);
  globalThis.__base = [g, add];
}
{
  // Someone in the middle swaps the trusted device's key on the way to the new device.
  const nd = await T.softwareKey(); const mitm = await T.softwareKey();
  const offer = await T.pairingOffer(nd, { env: ENV, name: 'Mac', platform: 'macOS', now: clock });
  const scan = await T.scanOffer(offer, ipad, { env: ENV, now: clock, used });
  const ans = await T.answerHello(nd, offer, { ...scan.hello, pub: mitm.pub });
  record('a swapped connection shows different words on the two screens', scan.words.join(' ') !== ans.words.join(' '), { trusted: scan.words.join(' '), newDevice: ans.words.join(' ') });
  // An attacker who saw the QR code answers instead of the real new device.
  const evil = await T.softwareKey(); const forged = await T.answerHello(evil, offer, scan.hello);
  record('an answer from a device that does not hold the key in the QR code is refused', !(await T.checkProof(offer, scan.hello, forged.proof)));
  const again = await T.scanOffer(offer, ipad, { env: ENV, now: clock, used });
  record('a pairing code works once', !again.ok && again.why === 'code already used');
  const old = await T.pairingOffer(nd, { env: ENV, name: 'Mac', platform: 'macOS', now: clock });
  const late = await T.scanOffer(old, ipad, { env: ENV, now: clock + T.PAIRING_TTL_MS + 1, used });
  record('a pairing code expires (ASSUMPTION: 5 minutes)', !late.ok && late.why === 'code expired');
  const other = await T.pairingOffer(nd, { env: 'someone-else', name: 'Mac', platform: 'macOS', now: clock });
  const wrong = await T.scanOffer(other, ipad, { env: ENV, now: clock, used });
  record('a code made for another NEXUS environment is refused', !wrong.ok);
}
const [G, ADD_SERVER] = globalThis.__base;
const hG = await T.entryHash(G), hS = await T.entryHash(ADD_SERVER);

// ---------- The list: refusals ----------
{
  const stranger = await T.softwareKey(); const x = await T.softwareKey();
  const e = await T.addEntry(stranger, hS, { env: ENV, device: x, name: 'x', platform: 'x', at: at() });
  const s1 = await st([G, ADD_SERVER, e]);
  record('an entry signed by an unknown device is refused', !s1.trusted.has(x.id) && (await why(s1, e)) === 'signer not trusted here', await why(s1, e));
  const good = await T.addEntry(ipad, hS, { env: ENV, device: x, name: 'x', platform: 'x', at: at() });
  const tampered = { ...good, body: { ...good.body, subject: { ...good.body.subject, name: 'Renamed' } } };
  const s2 = await st([G, ADD_SERVER, tampered]);
  record('a changed entry is refused (bad signature)', !s2.trusted.has(x.id) && (await why(s2, tampered)) === 'bad signature');
  const s3 = await st([G, ADD_SERVER, ADD_SERVER, G, ADD_SERVER]);
  record('receiving the same entries again changes nothing', ids(s3).join() === ids(await st([G, ADD_SERVER])).join() && s3.rejected.size === 0);
  const wide = await T.makeEntry(ipad, { type: 'add', env: ENV, prev: hS, at: at(), subject: { id: x.id, pub: x.pub, kind: 'es256', name: 'x', platform: 'x', scope: 'run-workflows' } });
  const s4 = await st([G, ADD_SERVER, wide]);
  record('an entry that tries to grant more than membership is refused', !s4.trusted.has(x.id), await why(s4, wide));
  const otherEnv = await T.addEntry(ipad, hS, { env: 'someone-else', device: x, name: 'x', platform: 'x', at: at() });
  const s5 = await st([G, ADD_SERVER, otherEnv]);
  record('an entry for another environment is refused', !s5.trusted.has(x.id) && (await why(s5, otherEnv)) === 'other environment');
  const orphan = await T.addEntry(ipad, 'missing-entry', { env: ENV, device: x, name: 'x', platform: 'x', at: at() });
  const s6 = await st([G, ADD_SERVER, orphan]);
  record('an entry whose earlier entry is unknown is refused', !s6.trusted.has(x.id));
}

// ---------- Removal, and requests from other devices ----------
const iphone = await fakePasskey();
const ADD_PHONE = await T.addEntry(ipad, hS, { env: ENV, device: iphone, name: 'iPhone', platform: 'iOS', at: at() });
const hP = await T.entryHash(ADD_PHONE);
{
  const REM = await T.removeEntry(ipad, hP, { env: ENV, target: server.id, at: at() });
  const s1 = await st([G, ADD_SERVER, ADD_PHONE, REM]);
  const req = await T.signRequest(server, { op: 'assign-run', run: 'r1' });
  const before = await T.acceptRequest(await st([G, ADD_SERVER, ADD_PHONE]), req, { lastConfirmedAt: clock, now: clock + 1000 });
  const after = await T.acceptRequest(s1, req, { lastConfirmedAt: clock, now: clock + 1000 });
  record('a removed device: its requests were accepted before, and are refused once the removal arrives', before.ok && !after.ok && after.why === 'not a trusted device');
  const stale = await T.acceptRequest(await st([G, ADD_SERVER, ADD_PHONE]), await T.signRequest(iphone, { op: 'status' }), { lastConfirmedAt: clock - T.MAX_STALE_MS - 1, now: clock });
  record('a device whose list is stale refuses requests from other devices (ASSUMPTION: 24 h)', !stale.ok && /stale/.test(stale.why), stale.why);
  // The removed server, still running, signs on an old branch.
  const y = await T.softwareKey();
  const sneaky = await T.addEntry(server, hP, { env: ENV, device: y, name: 'y', platform: 'y', at: at() });
  const s2 = await st([G, ADD_SERVER, ADD_PHONE, REM, sneaky]);
  record('a removed device adding devices on an old branch: dropped when the lists merge', !s2.trusted.has(y.id) && (await why(s2, sneaky)) === 'signer was removed on another branch', await why(s2, sneaky));
  const z = await T.softwareKey();
  const chained = await T.addEntry(y, await T.entryHash(sneaky), { env: ENV, device: z, name: 'z', platform: 'z', at: at() });
  const s3 = await st([G, ADD_SERVER, ADD_PHONE, REM, sneaky, chained]);
  record('...and so is everything signed by the devices it added', !s3.trusted.has(z.id), await why(s3, chained));
  record('the AI sees device names and status only: no keys', !JSON.stringify(T.statusForAI(s1)).match(new RegExp([ipad.pub, iphone.pub, server.pub, recovery.pub].join('|'))), T.statusForAI(s1));
}

// ---------- Forks (lists changed on two devices while apart) ----------
{
  const mac = await T.softwareKey();
  const addMac = await T.addEntry(ipad, hP, { env: ENV, device: mac, name: 'Mac', platform: 'macOS', at: at() });
  const remServer = await T.removeEntry(iphone, hP, { env: ENV, target: server.id, at: at() });
  const s1 = await st([G, ADD_SERVER, ADD_PHONE, addMac, remServer]);
  record('fork: an addition on one device and a removal on another both apply', s1.trusted.has(mac.id) && !s1.trusted.has(server.id) && s1.heads.length === 2);
  const s1b = await st([remServer, addMac, ADD_PHONE, G, ADD_SERVER].reverse());
  record('the result is the same in whatever order entries arrive', ids(s1).join() === ids(s1b).join());
}

// ---------- A compromised device ----------
{
  const REM_PHONE = await T.removeEntry(server, hS, { env: ENV, target: ipad.id, at: at() });
  const s1 = await st([G, ADD_SERVER, REM_PHONE]);
  record('a device cannot remove the last other device without the recovery code', s1.trusted.has(ipad.id) && (await why(s1, REM_PHONE)) === 'removing the last other device needs the recovery code');
  const r1 = await T.removeEntry(server, hP, { env: ENV, target: ipad.id, at: at() });
  const r2 = await T.removeEntry(server, hP, { env: ENV, target: iphone.id, at: at() });
  const s2 = await st([G, ADD_SERVER, ADD_PHONE, r1, r2]);
  record('...nor by removing them one per branch', s2.trusted.has(ipad.id) && s2.trusted.has(iphone.id), ids(s2).length);
}

// ---------- Recovery (3A) ----------
{
  const newIpad = await fakePasskey(); const recovery2 = await T.softwareKey();
  const rec = await T.recoverEntry(recovery, hP, { env: ENV, device: newIpad, name: 'New iPad', platform: 'iPadOS', remove: [ipad.id, iphone.id, server.id], newRecoveryPub: recovery2.pub, at: at() });
  const s1 = await st([G, ADD_SERVER, ADD_PHONE, rec]);
  record('every device lost: the recovery code adds exactly one new device and removes the lost ones', ids(s1).join() === [newIpad.id].join() && s1.recovery === recovery2.pub);
  const x = await T.softwareKey(); const recovery3 = await T.softwareKey();
  const reuse = await T.recoverEntry(recovery, await T.entryHash(rec), { env: ENV, device: x, name: 'x', platform: 'x', newRecoveryPub: recovery3.pub, at: at() });
  const s2 = await st([G, ADD_SERVER, ADD_PHONE, rec, reuse]);
  record('the old recovery code stops working once it has been used', !s2.trusted.has(x.id) && (await why(s2, reuse)) === 'not signed by the current recovery key');
  const fork = await T.recoverEntry(recovery, hP, { env: ENV, device: x, name: 'x', platform: 'x', newRecoveryPub: recovery3.pub, at: at() });
  const s3 = await st([G, ADD_SERVER, ADD_PHONE, rec, fork]);
  record('a recovery code used twice (on two branches): both uses are refused and flagged', !s3.trusted.has(x.id) && !s3.trusted.has(newIpad.id) && (await why(s3, fork)) === 'recovery code used twice');
  const s4 = await st([G, ADD_SERVER, ADD_PHONE, rec]);
  const req = await T.signRequest(newIpad, { op: 'status' });
  record('the recovered device works, and the new recovery key replaces the old one', (await T.acceptRequest(s4, req, { lastConfirmedAt: clock, now: clock })).ok && s4.recovery !== recovery.pub);
}

// ---------- Passkey signatures (4A), verified in software ----------
{
  const body = { op: 'status' };
  const req = await T.signRequest(iphone, body);
  const s1 = await st([G, ADD_SERVER, ADD_PHONE]);
  record('a passkey (WebAuthn) signature verifies against the list', (await T.acceptRequest(s1, req, { lastConfirmedAt: clock, now: clock })).ok);
  const forOther = { ...req, body: { op: 'assign-run', run: 'r9' } };
  record('a passkey signature for one request cannot be reused for another', !(await T.acceptRequest(s1, forOther, { lastConfirmedAt: clock, now: clock })).ok);
  const noUV = await fakePasskey({ uv: false });
  const r2 = T.verifySig({ pub: noUV.pub, kind: 'webauthn', rpId: noUV.rpId, origin: noUV.origin }, new TextEncoder().encode(T.canon(body)), (await T.signRequest(noUV, body)).sig);
  record('a passkey signature made without Face ID (user verification) is refused', !(await r2));
  const otherSite = await fakePasskey({ rpId: 'evil.example', origin: 'https://evil.example' });
  const sig = (await T.signRequest(otherSite, body)).sig;
  const r3 = await T.verifySig({ pub: otherSite.pub, kind: 'webauthn', rpId: 'nexus.example', origin: 'https://nexus.example' }, new TextEncoder().encode(T.canon(body)), sig);
  record('a passkey signature made for another website is refused', !r3);
}

const evidence = { proof: 'G1-6 device trust (Node part)', date: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch }, assumptions: { pairingTtlMs: T.PAIRING_TTL_MS, maxStaleMs: T.MAX_STALE_MS, words: 4, wordList: T.WORDS.length }, results, pass: results.every((r) => r.pass) };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
