// G1-6 passkey test page (D-064, choice 4A). Proof code only; synthetic data.
// Browser storage holds only the passkey's ID and PUBLIC key: Apple keeps the
// private key. The device-list code is the same trust.mjs the Node checks use.
import * as T from './trust.mjs';

const $ = (id) => document.getElementById(id);
const log = [];
const report = () => `NEXUS G1-6 passkey test\nMode: ${$('mode').textContent}\nBrowser: ${navigator.userAgent}\n\n${log.join('\n')}`;
const note = (line) => { log.push(`${new Date().toISOString()} ${line}`); $('report').value = report(); };
const verdict = (id, cls, text) => { $(id).className = `verdict ${cls}`; $(id).textContent = text; };
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('mode').textContent = standalone ? 'Home-screen app' : 'Browser tab';
$('ua').textContent = navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 80);
$('notstandalone').hidden = standalone;
const supported = !!(window.PublicKeyCredential && navigator.credentials?.create);
$('supported').textContent = supported ? 'yes' : 'no';

const KEY = 'g1-6-passkey'; // public information only: { credId, pub, rpId, origin, created }
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const show = () => { const r = load(); $('have').textContent = r ? `yes (ID ${r.credId.slice(0, 8)}…)` : 'no'; };
const createdThisSession = () => sessionStorage.getItem('g1-6-created') === '1';
show();
note(`page opened; ${standalone ? 'home-screen app' : 'browser tab'}; passkeys ${supported ? 'supported' : 'NOT supported'}; stored test passkey: ${load() ? 'yes' : 'no'}`);

const flags = (ad) => { const f = new Uint8Array(ad)[32]; return { userPresent: !!(f & 1), faceIdOrPasscode: !!(f & 4), syncable: !!(f & 8), synced: !!(f & 16) }; };
const errText = (e) => `${e?.name || 'Error'}: ${e?.message || e}`;

// 1. Create the test passkey.
$('create').onclick = async () => {
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      rp: { id: location.hostname, name: 'NEXUS G1-6 test' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'NEXUS G1-6 test', displayName: 'NEXUS G1-6 test' },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256 (P-256)
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      attestation: 'none', timeout: 120_000,
    } });
    if (!cred.response.getPublicKey) throw new Error('this browser does not give the public key (getPublicKey missing)');
    const spki = cred.response.getPublicKey();
    const key = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
    const pub = T.b64u(await crypto.subtle.exportKey('raw', key));
    const f = cred.response.getAuthenticatorData ? flags(cred.response.getAuthenticatorData()) : null;
    localStorage.setItem(KEY, JSON.stringify({ credId: T.b64u(cred.rawId), pub, rpId: location.hostname, origin: location.origin, created: Date.now() }));
    sessionStorage.setItem('g1-6-created', '1');
    show();
    note(`1 PASS passkey created; ID ${T.b64u(cred.rawId).slice(0, 8)}…; algorithm ES256; attachment ${cred.authenticatorAttachment ?? 'not reported'}; flags ${f ? JSON.stringify(f) : 'not reported'}`);
    $('o1').textContent = `Created. ID ${T.b64u(cred.rawId).slice(0, 8)}…${f ? `\nSaved to a synced keychain: ${f.synced ? 'yes' : 'no'} (can sync: ${f.syncable ? 'yes' : 'no'})` : ''}`;
    verdict('v1', 'ok', 'Created');
  } catch (e) { note(`1 FAIL ${errText(e)}`); $('o1').textContent = `Not created: ${errText(e)}`; verdict('v1', 'bad', 'Failed'); }
};

// Sign a genesis entry for a test device list with the passkey, then check it.
async function signAndCheck(step, out, v) {
  const r = load();
  if (!r) { $(out).textContent = 'No test passkey stored on this device. Do step 1 first.'; verdict(v, 'warn', 'Do step 1'); note(`${step} SKIP no stored passkey`); return null; }
  let last = null;
  const signer = T.webauthnSigner({ id: await T.deviceId(r.pub), pub: r.pub, rpId: r.rpId, origin: r.origin, getAssertion: async (challenge) => {
    const a = await navigator.credentials.get({ publicKey: { challenge, rpId: r.rpId, allowCredentials: [{ type: 'public-key', id: T.unb64u(r.credId) }], userVerification: 'required', timeout: 120_000 } });
    last = flags(a.response.authenticatorData);
    return { authenticatorData: a.response.authenticatorData, clientDataJSON: a.response.clientDataJSON, signature: a.response.signature };
  } });
  try {
    const recovery = await T.softwareKey(); // held in memory only, for this test
    const env = 'g1-6-passkey-test';
    const g = await T.genesis(signer, { env, name: 'This device', platform: /iPad/.test(navigator.userAgent) ? 'iPadOS' : /iPhone/.test(navigator.userAgent) ? 'iOS' : 'other', recoveryPub: recovery.pub, at: Date.now() });
    const s = await T.computeState([g], { env });
    const changed = { ...g, body: { ...g.body, at: g.body.at + 1 } };
    const s2 = await T.computeState([changed], { env });
    const ok = s.trusted.has(signer.id) && s2.trusted.size === 0 && last?.faceIdOrPasscode;
    note(`${step} ${ok ? 'PASS' : 'FAIL'} entry signed with the passkey; verified: ${s.trusted.has(signer.id)}; changed copy refused: ${s2.trusted.size === 0}; Face ID or passcode used: ${last?.faceIdOrPasscode}; synced keychain: ${last?.synced}`);
    $(out).textContent = `Signature checked: ${s.trusted.has(signer.id) ? 'valid' : 'INVALID'}\nA changed copy is refused: ${s2.trusted.size === 0 ? 'yes' : 'NO'}\nFace ID or passcode was used: ${last?.faceIdOrPasscode ? 'yes' : 'NO'}`;
    verdict(v, ok ? 'ok' : 'bad', ok ? 'Pass' : 'Failed');
    return ok;
  } catch (e) { note(`${step} FAIL ${errText(e)}`); $(out).textContent = `Failed: ${errText(e)}`; verdict(v, 'bad', 'Failed'); return null; }
}

// 2. Sign a device-list entry.
$('sign').onclick = () => signAndCheck('2', 'o2', 'v2');

// 3. After closing and reopening: sign again, and list what browser storage holds.
$('reopen').onclick = async () => {
  if (createdThisSession()) { $('o3').textContent = 'The app has not been closed since the passkey was created. Close it completely, reopen it, then tap this again.'; verdict('v3', 'warn', 'Close first'); note('3 WAIT app not closed since creation'); return; }
  const ok = await signAndCheck('3', 'o3', 'v3');
  const items = Object.keys(localStorage).map((k) => `${k}: fields ${Object.keys(JSON.parse(localStorage.getItem(k) ?? '{}') ?? {}).join(', ')}`);
  let dbs = 'not listed by this browser';
  try { if (indexedDB.databases) dbs = (await indexedDB.databases()).map((d) => d.name).join(', ') || 'none'; } catch {}
  const r = load();
  const onlyPublic = !!r && Object.keys(r).sort().join() === 'created,credId,origin,pub,rpId';
  note(`3 storage: localStorage [${items.join('; ')}]; IndexedDB [${dbs}]; only ID and public key stored: ${onlyPublic}`);
  $('o3').textContent += `\nBrowser storage: ${items.join('; ') || 'empty'}\nIndexedDB: ${dbs}\nOnly an ID and a public key stored: ${onlyPublic ? 'yes' : 'NO'}`;
  if (ok !== null) verdict('v3', ok && onlyPublic ? 'ok' : 'bad', ok && onlyPublic ? 'Pass' : 'Failed');
};

// 4. On the other device: does iOS offer a passkey that was created elsewhere?
$('synced').onclick = async () => {
  try {
    const a = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, userVerification: 'required', timeout: 120_000 } });
    const id = T.b64u(a.rawId).slice(0, 8); const mine = load();
    const f = flags(a.response.authenticatorData);
    const here = mine && mine.credId.startsWith(id);
    note(`4 a passkey was offered and used: ID ${id}…; created on this device: ${here ? 'yes' : 'no'}; synced keychain: ${f.synced}`);
    $('o4').textContent = `A passkey was offered: ID ${id}…\n${here ? 'It is the one created on THIS device; run this on the other device instead.' : 'It was not created on this device: Apple synced it here. Compare the ID with the other device\'s report.'}`;
    verdict('v4', here ? 'warn' : 'ok', here ? 'Same device' : 'Synced');
  } catch (e) {
    note(`4 no passkey offered or cancelled (${errText(e)})`);
    $('o4').textContent = `No passkey was used (${e?.name}). If iOS offered none, Apple did not sync it to this device.`;
    verdict('v4', 'ok', 'Not synced');
  }
};

$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('report').value); $('copymsg').textContent = 'Report copied.'; } catch { $('report').select(); $('copymsg').textContent = 'Select all and copy.'; } };
$('forget').onclick = () => { localStorage.removeItem(KEY); sessionStorage.removeItem('g1-6-created'); show(); note('forgot the stored ID and public key on this device'); };
