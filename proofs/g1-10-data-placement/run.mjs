// G1-10 proof checks: copies made by sync tools and backups never move ownership
// or rerun work; credentials and device-trust material stay off the data folder
// and out of exports. Synthetic data only. Usage: node run.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, deviceStore, importData, syncFolderOf, NotOwner } from './place.mjs';
import * as T from '../g1-6-device-trust/trust.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const GUARD = process.env.G1_10_GUARD !== 'off';
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'g1-10-'));
let n = 0;
const SECRET = 'sk-or-v1-FAKE-g1-10-' + 'x'.repeat(40); // a fake credential, to look for
function setup() {
  const d = path.join(root, `case${++n}`);
  const world = path.join(d, 'world.jsonl'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(world, '');
  const devA = deviceStore(path.join(d, 'deviceA-local')); devA.putCredential('cred:ai', SECRET);
  const devB = deviceStore(path.join(d, 'deviceB-local')); devB.putCredential('cred:ai', SECRET);
  const open = (dir, id, dev) => openStore(dir, { deviceId: id, device: dev, world, guard: GUARD });
  const effects = () => fs.readFileSync(world, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const perRun = () => { const c = {}; for (const e of effects()) c[e.run] = (c[e.run] ?? 0) + 1; return c; };
  return { d, devA, devB, open, effects, perRun, A: 'deviceA-id-0001', B: 'deviceB-id-0002' };
}
const copyDir = (from, to) => fs.cpSync(from, to, { recursive: true, filter: (f) => !f.endsWith('store.lock') });
const refused = (fn) => { try { fn(); return false; } catch (e) { return e instanceof NotOwner; } };

// 1. A sync tool copies the data folder to another device.
{
  const c = setup(); const dirA = path.join(c.d, 'A'), dirB = path.join(c.d, 'B');
  let a = c.open(dirA, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf'); a.dispatch(); a.queue('r2', 'wf'); a.queue('r3', 'wf'); a.dispatch({ stopAfter: 'intent' }); a.close();
  copyDir(dirA, dirB);
  a = c.open(dirA, c.A, c.devA);
  const b = c.open(dirB, c.B, c.devB);
  record('a copy on another device is recognized as foreign', b.state === 'foreign', b.state);
  record('a foreign copy runs nothing and accepts no new work until adopted', refused(() => b.dispatch()) && refused(() => b.queue('x', 'wf')));
  a.dispatch(); // the original carries on: r3 is still pending there
  b.adopt();
  const runsB = b.runs(); b.dispatch();
  record('after the user adopts the copy, every unfinished run waits for review: none runs again', ['r2', 'r3'].every((r) => runsB[r] === 'needs_attention') && runsB.r1 === 'done', runsB);
  record('each side effect happened once across both devices', Object.values(c.perRun()).every((x) => x === 1) && c.perRun().r1 === 1 && c.perRun().r3 === 1, c.perRun());
  a.close(); b.close();
}

// 2. A backup is restored on the same device.
for (const [label, stop] of [['taken while a run was in flight', 'intent'], ['taken while a run was still waiting', 'queued']]) {
  const c = setup(); const dir = path.join(c.d, 'A'), bak = path.join(c.d, 'backup');
  let a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf');
  if (stop === 'intent') a.dispatch({ stopAfter: 'intent' });
  a.close(); copyDir(dir, bak);                          // the backup
  a = c.open(dir, c.A, c.devA); if (stop === 'intent') a.db.prepare("UPDATE runs SET status = 'pending' WHERE id = 'r1'").run(); // the user approved resuming r1
  a.dispatch(); a.close();                               // r1 finished after the backup
  fs.rmSync(dir, { recursive: true }); copyDir(bak, dir); // restore
  a = c.open(dir, c.A, c.devA);
  record(`a restored backup (${label}) is recognized as older than this device has seen`, a.state === 'rolledBack', a.state);
  record(`...it runs nothing until adopted`, refused(() => a.dispatch()));
  a.adopt(); a.dispatch();
  record(`...and after adoption the run waits for review; its side effect happened once`, a.runs().r1 === 'needs_attention' && c.perRun().r1 === 1, { runs: a.runs(), effects: c.perRun() });
  a.close();
}

// 2b. A backup copied while the app is running (live copy), then more work in the same session.
{
  const c = setup(); const dir = path.join(c.d, 'A'), bak = path.join(c.d, 'backup');
  const a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf');
  copyDir(dir, bak);                                    // a backup tool copies the open store
  a.dispatch(); a.close();                              // r1 runs after the copy, in the same session
  fs.rmSync(dir, { recursive: true }); copyDir(bak, dir);
  const r = c.open(dir, c.A, c.devA);
  record('a live copy restored after more work in the same session is recognized as rolled back', r.state === 'rolledBack' && refused(() => r.dispatch()) && c.perRun().r1 === 1, r.state);
  r.close();
}

// 3. A sync tool brings back an older copy of only the database file (no WAL).
{
  const c = setup(); const dir = path.join(c.d, 'A');
  let a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.close();
  const oldDb = fs.readFileSync(path.join(dir, 'nexus.db'));
  a = c.open(dir, c.A, c.devA); a.queue('r1', 'wf'); a.dispatch(); a.close();
  for (const f of ['nexus.db-wal', 'nexus.db-shm']) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, 'nexus.db'), oldDb);
  a = c.open(dir, c.A, c.devA);
  record('an older database file brought back by a sync tool is recognized as rolled back', a.state === 'rolledBack', a.state);
  a.close();
}

// 4. The device's own record is lost (reinstall), the data folder kept.
{
  const c = setup(); const dir = path.join(c.d, 'A');
  let a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf'); a.close();
  fs.rmSync(path.join(c.d, 'deviceA-local', 'highwater.json'));
  a = c.open(dir, c.A, c.devA);
  record('a store whose device record was lost is treated as unverified and runs nothing until adopted', a.state === 'unverified' && refused(() => a.dispatch()), a.state);
  a.adopt(); record('...after adoption its waiting run is reviewed, not run', a.runs().r1 === 'needs_attention' && c.effects().length === 0);
  a.close();
}

// 5. Normal restarts are unaffected.
{
  const c = setup(); const dir = path.join(c.d, 'A');
  let a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf'); a.close();
  a = c.open(dir, c.A, c.devA);
  record('a normal restart on the same device is "ok" and runs waiting work', a.state === 'ok' && (a.dispatch(), a.runs().r1 === 'done'), a.state);
  a.queue('r2', 'wf'); a.dispatch({ stopAfter: 'intent' }); a.close();
  a = c.open(dir, c.A, c.devA);
  record('...and a run interrupted by a restart waits for approval as usual (execution spec §11)', a.state === 'ok' && a.runs().r2 === 'awaiting_approval', a.runs());
  a.close();
}

// 6. Credentials never reach the data folder; exports carry nothing that authorizes or runs.
{
  const c = setup(); const dir = path.join(c.d, 'A');
  let a = c.open(dir, c.A, c.devA); a.addWorkflow('wf', 'Daily digest', 'cred:ai'); a.queue('r1', 'wf'); a.dispatch();
  record('the run used the credential (looked up on the device)', c.effects()[0]?.authorized === true);
  a.queue('r2', 'wf'); a.dispatch({ stopAfter: 'intent' });
  const exp = a.exportData(); a.close();
  const bytes = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f)).toString('latin1')).join('');
  record('no credential anywhere in the data folder (database, WAL, lock)', !bytes.includes(SECRET) && !bytes.includes('sk-or-v1'));
  const text = JSON.stringify(exp);
  record('the export has no credential, credential reference, device ID or ownership', !text.includes(SECRET) && !text.includes('cred:ai') && !text.includes(c.A) && !/gen|owner|store_id|seq/.test(Object.keys(exp).join() + JSON.stringify(exp.workflows[0])), exp);
  const imp = c.open(path.join(c.d, 'imported'), c.B, c.devB); importData(imp, exp); imp.dispatch();
  record('importing an export taken mid-run runs nothing, and the workflow needs its credential again', c.effects().length === 1 && imp.runs().r2 === 'imported_history' && imp.db.prepare('SELECT credential_ref FROM workflows').get().credential_ref === null, imp.runs());
  imp.close();
}

// 7. The shared device list (G1-6) carries only public material.
{
  const dev = await T.softwareKey(), rec = await T.softwareKey(), other = await T.softwareKey();
  const g = await T.genesis(dev, { env: 'e', name: 'iPad', platform: 'iPadOS', recoveryPub: rec.pub, at: 1 });
  const offer = await T.pairingOffer(other, { env: 'e', name: 'Server', platform: 'Linux', now: 1 });
  const add = await T.addEntry(dev, await T.entryHash(g), { env: 'e', device: other, name: 'Server', platform: 'Linux', at: 2 });
  const listText = JSON.stringify([g, add]);
  record('the device list that every device shares holds no private key and no pairing secret', !listText.includes(offer.secret) && !/"(d|privateKey|secret)"/.test(listText));
}

// 8. Data folders inside a sync tool's folder are spotted, even through a link.
{
  const home = path.join(root, 'home'); fs.mkdirSync(home, { recursive: true });
  const cases = [
    [`${home}/Library/Mobile Documents/com~apple~CloudDocs/NEXUS`, 'darwin', 'iCloud Drive'],
    [`${home}/Library/CloudStorage/OneDrive-Personal/NEXUS`, 'darwin', 'a File Provider cloud folder (OneDrive, Dropbox, Google Drive, Box)'],
    [`${home}/Dropbox/NEXUS`, 'linux', 'Dropbox'],
    [`${home}/OneDrive - Contoso/NEXUS`, 'win32', 'OneDrive'],
    [`${home}/OneDrive/NEXUS`, 'win32', 'OneDrive'],
    [`${home}/Library/Application Support/NEXUS`, 'darwin', null],
    [`${home}/.local/share/nexus`, 'linux', null],
  ];
  const got = cases.map(([p, platform]) => syncFolderOf(p, { home, platform }));
  record('a data folder inside iCloud Drive, OneDrive, Dropbox or a cloud folder is spotted; ordinary app folders are not', got.every((g, i) => g === cases[i][2]), got);
  const real = path.join(home, 'Dropbox', 'NEXUS'); fs.mkdirSync(real, { recursive: true });
  const link = path.join(home, 'nexus-data');
  let linked = true; try { fs.symlinkSync(real, link, 'junction'); } catch { linked = false; }
  if (linked) record('...also when the data folder is reached through a link', syncFolderOf(link, { home }) === 'Dropbox');
}

fs.rmSync(root, { recursive: true, force: true });
const evidence = { proof: 'G1-10 data placement (Node worker)', date: new Date().toISOString(), guard: GUARD, runtime: { node: process.version, platform: process.platform, arch: process.arch }, results, pass: results.every((r) => r.pass) };
if (GUARD) fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
