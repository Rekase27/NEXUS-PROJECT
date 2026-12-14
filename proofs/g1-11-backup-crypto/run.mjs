// G1-11 backup encryption checks (Node). Synthetic data and test codes only.
// Usage: node run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as T from '../g1-6-device-trust/trust.mjs';
import * as B from './backup.mjs';
import { openStore } from '../g1-11-data-lifecycle/lifecycle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = []; const observations = {};
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-11c-'));
const env = 'env-g1-11c';
const MARK = 'WORKFLOW-NAME-g1-11c-Quarterly-payroll';
const refused = async (fn) => { try { await fn(); return null; } catch (e) { return e.code ?? e.message; } };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Devices and their signed list (G1-6).
const ipad = await T.softwareKey(), iphone = await T.softwareKey(), oldIpad = await T.softwareKey(), stranger = await T.softwareKey(), newPhone = await T.softwareKey();
const rec1 = await T.softwareKey(); // the device recovery key (D-064 3A), separate from the backup code
const g = await T.genesis(ipad, { env, name: 'iPad', platform: 'ipados', recoveryPub: rec1.pub, at: 1000 });
const a1 = await T.addEntry(ipad, await T.entryHash(g), { env, device: iphone, name: 'iPhone', platform: 'ios', at: 2000 });
const a2 = await T.addEntry(ipad, await T.entryHash(a1), { env, device: oldIpad, name: 'Old iPad', platform: 'ipados', at: 2500 });
let entries = [g, a1, a2];
const historyOf = async (es) => B.deviceHistory(es, await T.computeState(es, { env }));
let history = await historyOf(entries);

// A real store snapshot (G1-11), with a workflow name to look for.
const s = openStore(path.join(root, 'store'));
await s.saveWorkflow({ id: 'wf-pay', name: MARK, definition: { nodes: [{ type: 'ai', prompt: 'summarize' }] } });
s.addRun({ id: 'run-1', workflow: 'wf-pay', status: 'done', started: 1, finished: 2, ops: ['ok'] });
s.addRun({ id: 'run-2', workflow: 'wf-pay', status: 'running', started: 3, ops: [null] });
const snapFile = s.backup(path.join(root, 'snap.db'));
const snapshot = new Uint8Array(fs.readFileSync(snapFile));

// Setup: one backup code; devices keep only its public half.
const kit = await B.makeBackupCode();
const deviceKeeps = { backupPub: kit.pub, backupCode: kit.fingerprint }; // what every device stores
console.log(`backup code: ${kit.code.slice(0, 9)}… (${kit.code.length} characters), fingerprint ${kit.fingerprint}`);

const f1 = await B.sealBackup(snapshot, { recipientPub: deviceKeeps.backupPub, device: iphone, env, at: 5000 });
const text = JSON.stringify(f1);
record('a backup is made with the public half alone (no secret on the device)', !!f1.ct && f1.header.code === kit.fingerprint);
const tries = {}; for (const [k, v] of Object.entries(deviceKeeps)) tries[k] = await refused(() => B.openBackup(f1, String(v), history, { env }));
record('nothing a device stores opens a backup (2A)', Object.values(tries).every((r) => r === 'code-mistyped' || r === 'wrong-code'), tries);
record('without the code nothing is readable: no workflow name in the file, and the label holds only time, device, code and size', !text.includes(MARK) && !Buffer.from(T.unb64u(f1.ct)).includes(Buffer.from(MARK)) && Object.keys(f1.header).sort().join() === 'at,code,device,env,ephPub,format,iv,recipientPub,size,v' && Buffer.from(snapshot).includes(Buffer.from(MARK)));

const o1 = await B.openBackup(f1, kit.code, history, { env });
record('the right code opens it: the same bytes come back', sha(o1.snapshot) === sha(snapshot) && o1.label.device === 'iPhone' && o1.label.warning === null);
record('the code is forgiving about case, spaces and look-alike letters', sha((await B.openBackup(f1, kit.code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o'), history, { env })).snapshot) === sha(snapshot));

const other = await B.makeBackupCode();
const wrong = await refused(() => B.openBackup(f1, other.code, history, { env }));
const typo = kit.code.slice(0, 5) + (kit.code[5] === 'A' ? 'B' : 'A') + kit.code.slice(6);
const mistyped = await refused(() => B.openBackup(f1, typo, history, { env }));
record('another code is refused and names the code needed; a typo is caught as a typo', wrong === 'wrong-code' && mistyped === 'code-mistyped', { wrong, mistyped });

// Changed, cut off, relabelled, forged, unsigned.
const mut = (fn) => { const c = JSON.parse(text); fn(c); return c; };
const flipCt = mut((c) => { const b = T.unb64u(c.ct); b[100] ^= 1; c.ct = T.b64u(b); });
const cut = mut((c) => { c.ct = c.ct.slice(0, c.ct.length / 2); });
const relabel = mut((c) => { c.header.at = 9000; });
const resized = mut((c) => { c.header.size = 1; });
const forged = await B.sealBackup(new TextEncoder().encode('planted'), { recipientPub: kit.pub, device: stranger, env, at: 6000 });
const impostor = mut((c) => { c.header.device = ipad.id; });
const unsigned = mut((c) => { delete c.sig; });
const otherEnv = await B.sealBackup(snapshot, { recipientPub: kit.pub, device: iphone, env: 'someone-else', at: 6000 });
const newer = mut((c) => { c.header.v = 2; });
const cases = { 'a changed byte': [flipCt, 'damaged'], 'cut off': [cut, 'damaged'], 'time changed on the label': [relabel, 'damaged'], 'size changed on the label': [resized, 'damaged'], 'made by a device not on the list': [forged, 'unknown-device'], 'claims another device made it': [impostor, 'damaged'], 'no signature': [unsigned, 'damaged'], 'another NEXUS environment': [otherEnv, 'other-environment'], 'a newer format': [newer, 'newer-version'] };
const out = {};
for (const [k, [f, want]] of Object.entries(cases)) { const got = await refused(() => B.openBackup(f, kit.code, history, { env })); out[k] = got === want ? 'refused' : `got ${got}, wanted ${want}`; }
record('bad backups are refused, even with the right code (9 kinds)', Object.values(out).every((v) => v === 'refused'), out);

// Choosing a restore point: the newest good one.
const f2 = await B.sealBackup(snapshot, { recipientPub: kit.pub, device: ipad, env, at: 7000 });
const f3bad = (() => { const c = JSON.parse(JSON.stringify(f2)); c.header.at = 8000; return c; })();
const rp = await B.restorePoints([f1, f2, f3bad, forged], history, { env });
record('restore offers the newest backup that checks out, and says why others were skipped', rp.newest?.label.at === 7000 && rp.usable.length === 2 && rp.skipped.length === 2, { newest: rp.newest?.label.at, skipped: rp.skipped });

// A device removed later; a time after its removal.
const rm = await T.removeEntry(ipad, await T.entryHash(a2), { env, target: iphone.id, at: 10000 });
const fAfter = await B.sealBackup(snapshot, { recipientPub: kit.pub, device: iphone, env, at: 11000 });
history = await historyOf([g, a1, a2, rm]);
const oldStill = await B.openBackup(f1, kit.code, history, { env });
const afterRm = await refused(() => B.openBackup(fAfter, kit.code, history, { env }));
record('a backup from a device removed later still opens, with a warning; one dated after the removal is refused', !!oldStill.label.warning && afterRm === 'bad-time', { warning: oldStill.label.warning, after: afterRm });

// Losing every device: recover with the device recovery code (D-064); the backup code is untouched (3A).
const rec2 = await T.softwareKey();
const rcv = await T.recoverEntry(rec1, await T.entryHash(rm), { env, device: newPhone, name: 'New iPhone', platform: 'ios', remove: [ipad.id, oldIpad.id], newRecoveryPub: rec2.pub, at: 20000 });
entries = [g, a1, a2, rm, rcv];
const st = await T.computeState(entries, { env });
history = await B.deviceHistory(entries, st);
const afterLoss = await B.openBackup(f2, kit.code, history, { env });
record('after every device is lost and recovered with the device code, old backups open with the unchanged backup code', st.trusted.has(newPhone.id) && !st.trusted.has(ipad.id) && sha(afterLoss.snapshot) === sha(snapshot) && !!afterLoss.label.warning);

// A new backup code: new backups need it, old ones need the old one; the list says which.
const kit2 = await B.makeBackupCode();
const f4 = await B.sealBackup(snapshot, { recipientPub: kit2.pub, device: newPhone, env, at: 21000 });
const r1 = await refused(() => B.openBackup(f4, kit.code, history, { env })), r2 = await refused(() => B.openBackup(f2, kit2.code, history, { env }));
const pts = await B.restorePoints([f2, f4], history, { env });
record('after a new backup code: each backup needs the code it was made for, and the list says which', r1 === 'wrong-code' && r2 === 'wrong-code' && pts.usable.map((u) => u.code).join() === `${kit2.fingerprint},${kit.fingerprint}`, pts.usable.map((u) => ({ at: u.at, code: u.code })));

// Restore through the G1-11 path: preview, safety copy, review of unfinished runs.
const dec = path.join(root, 'decrypted.db'); fs.writeFileSync(dec, afterLoss.snapshot); fs.writeFileSync(dec + '.sha256', sha(afterLoss.snapshot));
await s.saveWorkflow({ id: 'wf-later', name: 'made after the backup', definition: {} });
const pv = s.previewRestore(dec); s.restore(dec);
const runs = Object.fromEntries(s.db.prepare('SELECT id, status FROM runs').all().map((r) => [r.id, r.status]));
record('the opened backup restores through the G1-11 path: preview first, then unfinished runs wait for review', pv.workflows.lost.includes('wf-later') && runs['run-2'] === 'needs_attention' && runs['run-1'] === 'done', { preview: pv.workflows, runs });
s.close();

// Timing (observation): a 20 MB snapshot.
const big = new Uint8Array(20 * 1024 * 1024); for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
let t = performance.now(); const fb = await B.sealBackup(big, { recipientPub: kit2.pub, device: newPhone, env, at: 22000 }); const sealMs = Math.round(performance.now() - t);
t = performance.now(); const ob = await B.openBackup(fb, kit2.code, history, { env }); const openMs = Math.round(performance.now() - t);
observations.timing20MB = { sealMs, openMs, same: sha(ob.snapshot) === sha(big) };
console.log('OBSERVATION  20 MB backup:', JSON.stringify(observations.timing20MB));

fs.rmSync(root, { recursive: true, force: true });
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED.` : `All ${results.length} checks passed.`);
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify({ proof: 'G1-11 backup encryption (D-068: 1A, 2A, 3A), Node', recordedAt: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}` }, results, observations }, null, 2) + '\n');
process.exit(failed ? 1 : 0);
