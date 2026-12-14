// G1-13 part 3 proof checks: priority fallback for new runs. Synthetic runtimes;
// trust from the real G1-6 signed device list. Usage: node run.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from './fallback.mjs';
import * as T from '../g1-6-device-trust/trust.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };
const ENV = 'g1-13-fallback';
const NOW = Date.UTC(2026, 11, 14, 12);

// The trusted device list (G1-6): the iPad, a home server, a Mac and a Windows PC.
const keys = { ipad: await T.softwareKey(), server: await T.softwareKey(), mac: await T.softwareKey(), pc: await T.softwareKey(), stranger: await T.softwareKey() };
const rec = await T.softwareKey();
const g = await T.genesis(keys.ipad, { env: ENV, name: 'iPad', platform: 'iPadOS', recoveryPub: rec.pub, at: 1 });
let prev = await T.entryHash(g); const entries = [g];
for (const [k, name] of [['server', 'Home server'], ['mac', 'Mac'], ['pc', 'Windows PC']]) { const e = await T.addEntry(keys.ipad, prev, { env: ENV, device: keys[k], name, platform: name, at: 2 }); entries.push(e); prev = await T.entryHash(e); }
const listState = async (es) => (await T.computeState(es, { env: ENV })).trusted;
let trusted = await listState(entries);

const base = (k, extra = {}) => ({ id: keys[k].id, name: k, verifiedCapabilities: new Set(['http', 'files']), connectors: { 'core.http-request': [1] }, runPermitted: true, resources: new Set(), lastSeen: NOW - 10_000, status: 'Available', ...extra });
const mk = () => ({
  server: F.runtime(base('server', { resources: new Set(['server:/data']) })),
  mac: F.runtime(base('mac', { resources: new Set(['mac:~/Reports']) })),
  pc: F.runtime(base('pc')),
  stranger: F.runtime(base('stranger')),
});
const WF = { id: 'wf-digest', requires: ['http'], connectors: { 'core.http-request': 1 } };
const ctx = () => ({ trusted, now: NOW });
const prefs = { workspace: [keys.server.id, keys.mac.id], default: [keys.pc.id, keys.mac.id, keys.server.id] };

// 1. Each eligibility step excludes, with its reason, in the approved order.
{
  const R = mk();
  const cases = [
    ['missing verified capability (1)', { ...WF, requires: ['http', 'gpu'] }, R.server, /^1 /],
    ['incompatible connector version (2)', { ...WF, connectors: { 'core.http-request': 2 } }, R.server, /^2 /],
    ['not on the trusted device list (3)', WF, R.stranger, /^3 trust/],
    ['paired but not allowed to run workflows (3, D2)', WF, F.runtime(base('pc', { runPermitted: false })), /^3 permissions/],
    ['needs a folder on another machine (4)', { ...WF, local: ['mac:~/Reports'] }, R.server, /^4 /],
    ['not seen for longer than the freshness limit (5)', WF, F.runtime(base('pc', { lastSeen: NOW - F.FRESH_MS - 1 })), /^5 availability: not seen/],
    ['reports itself Unavailable (5)', WF, F.runtime(base('pc', { status: 'Unavailable' })), /^5 availability: Unavailable/],
  ];
  for (const [label, wf, rt, re] of cases) { const why = F.ineligible(rt, wf, ctx()); record(`excluded: ${label}`, re.test(why ?? ''), why); }
  record('an eligible runtime passes all five steps', F.ineligible(R.server, WF, ctx()) === null);
  const both = F.ineligible(F.runtime(base('stranger', { verifiedCapabilities: new Set() })), WF, ctx());
  record('steps run in the approved order (requirements are checked before trust)', /^1 /.test(both), both);
}

// 2. Eligibility before preference; then workflow > workspace > default.
{
  const R = mk(); const all = Object.values(R);
  record('with no workflow preference, the workspace preference picks', F.choose(WF, all, prefs, ctx()).pick?.id === keys.server.id);
  record('a workflow preference overrides the workspace preference', F.choose({ ...WF, prefer: [keys.mac.id] }, all, prefs, ctx()).pick?.id === keys.mac.id);
  R.server.status = 'Unavailable';
  record('a preferred runtime that is ineligible is skipped, whatever its priority', F.choose(WF, all, prefs, ctx()).pick?.id === keys.mac.id);
  R.mac.lastSeen = NOW - F.FRESH_MS - 1;
  record('...down to the default fallback order', F.choose(WF, all, prefs, ctx()).pick?.id === keys.pc.id);
  const R2 = mk(); const all2 = Object.values(R2);
  const a = F.choose(WF, all2, { default: [keys.pc.id, keys.mac.id] }, ctx()).pick?.id, b = F.choose(WF, all2, { default: [keys.mac.id, keys.pc.id] }, ctx()).pick?.id;
  record('no hard-coded ranking: the default order is the user\'s, and changing it changes the pick', a === keys.pc.id && b === keys.mac.id);
  record('a runtime that is in no preference list is never picked', F.choose(WF, [R2.stranger, R2.pc], { default: [] }, ctx()).pick === null);
}

// 3. Nothing qualifies: queued, the user is told why, then assigned or expired.
{
  const R = mk(); const L = F.ledger(); const notes = []; const C = F.coordinator({ L, workspace: 'ws1', notify: (n) => notes.push(n) });
  for (const rt of Object.values(R)) rt.status = 'Unavailable';
  C.request('run-1', WF, 'v3', NOW); C.request('run-2', WF, 'v3', NOW);
  C.tick(Object.values(R), prefs, NOW, ctx());
  record('no eligible runtime: the run is queued and the user is told why, per runtime', L.runs.get('run-1').status === 'queued' && notes.some((n) => n.run === 'run-1' && Object.keys(n.reasons).length === 4), notes[0]);
  R.pc.status = 'Available';
  C.tick(Object.values(R), { default: [keys.pc.id] }, NOW + 60_000, ctx());
  record('when one becomes eligible, the queued run is assigned to it', L.runs.get('run-1').owner === keys.pc.id && R.pc.executed.length === 2);
  const L2 = F.ledger(); const n2 = []; const C2 = F.coordinator({ L: L2, workspace: 'ws1', notify: (n) => n2.push(n) });
  const R2 = mk(); for (const rt of Object.values(R2)) rt.status = 'Unavailable';
  C2.request('run-3', WF, 'v3', NOW); C2.tick(Object.values(R2), prefs, NOW, ctx());
  for (const rt of Object.values(R2)) rt.status = 'Available';
  C2.tick(Object.values(R2), prefs, NOW + F.QUEUE_EXPIRY_MS + 1, { ...ctx(), now: NOW + F.QUEUE_EXPIRY_MS + 1 });
  record('a queued run expires after the limit (ASSUMPTION: 1 h), the user is told, and it never runs', L2.runs.get('run-3').status === 'expired' && n2.some((n) => n.event === 'expired') && Object.values(R2).every((r) => r.executed.length === 0));
}

// 4. Assignments: binding, re-checked by the runtime, one owner per run.
{
  const R = mk(); const L = F.ledger(); const C = F.coordinator({ L, workspace: 'ws1', notify: () => {} });
  R.server.verifiedCapabilities.delete('http'); // the runtime lost a capability since it last reported
  const stale = { ...R.server, verifiedCapabilities: new Set(['http', 'files']) }; // the coordinator's view is older
  const view = [Object.assign(stale, { offer: R.server.offer }), R.mac, R.pc];
  C.request('run-4', WF, 'v7', NOW); C.tick(view, prefs, NOW, ctx());
  const r = L.runs.get('run-4');
  record('the runtime re-checks an offer and rejects it; the coordinator falls back to the next', r.owner === keys.mac.id && r.tried.includes(keys.server.id) && /capability http/.test(r.lastRejection), { owner: r.owner === keys.mac.id ? 'mac' : r.owner, rejection: r.lastRejection });
  // The same run, turned down by the only runtime, is offered again once that runtime can do it.
  const solo = F.runtime(base('pc')); solo.verifiedCapabilities.delete('http');
  const soloView = [Object.assign({ ...solo, verifiedCapabilities: new Set(['http', 'files']) }, { offer: solo.offer })];
  const L2 = F.ledger(); const C2 = F.coordinator({ L: L2, workspace: 'ws1', notify: () => {} });
  C2.request('run-4b', WF, 'v7', NOW); C2.tick(soloView, { default: [keys.pc.id] }, NOW, ctx());
  const first = L2.runs.get('run-4b').status;
  solo.verifiedCapabilities.add('http'); C2.tick(soloView, { default: [keys.pc.id] }, NOW + 60_000, ctx());
  record('a run turned down by a runtime is offered to it again on a later pass, once it can do it', first === 'queued' && L2.runs.get('run-4b').owner === keys.pc.id, { first, then: L2.runs.get('run-4b').status });
  const a = r.assignment;
  record('the assignment binds workspace, run, attempt, workflow version, runtime, coordinator authority, capabilities and authorization', ['workspace', 'run', 'attempt', 'workflowVersion', 'runtime', 'coordinatorGen', 'capabilities', 'authorization'].every((k) => a[k] !== undefined) && a.workflowVersion === 'v7');
  const again = R.mac.offer(a);
  record('the same offer delivered twice (a lost acknowledgement) is acknowledged, not run again', again.ok && again.duplicate && R.mac.executed.filter((k) => k.startsWith('run-4#')).length === 1);
  C.request('run-4', WF, 'v7', NOW); C.tick(view, prefs, NOW, ctx());
  record('a run request raised again for an assigned run creates no second assignment', [...Object.values(R)].reduce((n, x) => n + x.executed.filter((k) => k.startsWith('run-4#')).length, 0) === 1);
}

// 5. Fallback never moves an active run.
{
  const R = mk(); const L = F.ledger(); const C = F.coordinator({ L, workspace: 'ws1', notify: () => {} });
  C.request('run-5', WF, 'v1', NOW); C.tick(Object.values(R), prefs, NOW, ctx());
  R.server.status = 'Unavailable'; R.server.lastSeen = NOW - F.FRESH_MS - 1;
  C.runtimeLost(keys.server.id, 'runtime unreachable');
  C.request('run-6', WF, 'v1', NOW + 1000); C.tick(Object.values(R), prefs, NOW + 1000, ctx());
  const r5 = L.runs.get('run-5'), r6 = L.runs.get('run-6');
  record('the preferred runtime goes offline mid-run: its run is paused for reconciliation, not moved', r5.owner === keys.server.id && r5.status === 'needs_attention' && R.mac.executed.every((k) => !k.startsWith('run-5')), r5.note);
  record('...while a new run falls back to the next eligible runtime', r6.owner === keys.mac.id);
}

// 6. Revocation through the real device list.
{
  const R = mk(); const L = F.ledger(); const C = F.coordinator({ L, workspace: 'ws1', notify: () => {} });
  C.request('run-7', WF, 'v1', NOW); C.tick(Object.values(R), prefs, NOW, ctx());
  const rem = await T.removeEntry(keys.ipad, prev, { env: ENV, target: keys.server.id, at: 3 });
  const before = trusted; trusted = await listState([...entries, rem]);
  C.runtimeLost(keys.server.id, 'runtime revoked');
  C.request('run-8', WF, 'v1', NOW + 1000); C.tick(Object.values(R), prefs, NOW + 1000, ctx());
  record('a revoked runtime gets no new runs (it fails the trust step)', L.runs.get('run-8').owner === keys.mac.id && /^3 trust/.test(F.ineligible(R.server, WF, ctx())));
  record('...and its active run is paused for reconciliation, not moved', L.runs.get('run-7').status === 'needs_attention' && L.runs.get('run-7').owner === keys.server.id);
  trusted = before;
}

// 7. A stale coordinator.
{
  const R = mk(); const L = F.ledger(); const notes = [];
  const old = F.coordinator({ L, workspace: 'ws1', notify: (n) => notes.push(n) });
  old.request('run-9', WF, 'v1', NOW);
  const cur = F.coordinator({ L, workspace: 'ws1', notify: (n) => notes.push(n) }); // authority moves on
  cur.tick(Object.values(R), prefs, NOW, ctx());
  let refused = false; try { old.request('run-10', WF, 'v1', NOW); } catch { refused = true; }
  let refused2 = false; try { old.tick(Object.values(R), prefs, NOW, ctx()); } catch { refused2 = true; }
  record('the old coordinator\'s writes to the assignment ledger are refused', refused && L.refused.length >= 1 && !L.runs.has('run-10'), L.refused[0]);
  const forged = { workspace: 'ws1', run: 'run-9', attempt: 1, workflowVersion: 'v1', runtime: keys.mac.id, coordinatorGen: old.gen, capabilities: ['http'], authorization: 'run:wf-digest' };
  const owner = L.runs.get('run-9').owner; const ownerRt = Object.values(R).find((r) => r.id === owner);
  const viaOwner = ownerRt.offer({ ...forged, runtime: owner });
  record('a runtime that has heard from the new coordinator refuses the old one\'s offers', !viaOwner.ok && viaOwner.why === 'older coordinator');
  const total = Object.values(R).reduce((n, x) => n + x.executed.filter((k) => k.startsWith('run-9')).length, 0);
  record('run-9 ran exactly once', total === 1, { total });
  const fresh = F.runtime(base('pc')); const sneaked = fresh.offer({ ...forged, runtime: fresh.id });
  record('FINDING: a runtime that has NOT heard from the new coordinator accepts an old offer delivered directly; only the ledger stops it', sneaked.ok === true, 'the ledger is the protection; see finding F2');
}

const evidence = { proof: 'G1-13 part 3: priority fallback (new runs)', date: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch }, assumptions: { freshMs: F.FRESH_MS, queueExpiryMs: F.QUEUE_EXPIRY_MS, preferenceLists: 'joined: workflow, workspace, default' }, results, pass: results.every((r) => r.pass) };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
