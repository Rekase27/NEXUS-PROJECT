// G1-13 part 4 proof checks: the first device has an error mid-run; the next
// device diagnoses and continues only when safe (D-069). Usage: node run.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as K from './takeover.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
const record = (id, pass, detail) => { results.push({ id, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`); };

// A run with three steps: two calls to services that take an idempotency key
// and can be looked up, and one email, which can be neither.
const STEPS = [
  { id: 'fetch', needs: 'http', kind: 'checkable' },
  { id: 'save', needs: 'http', kind: 'checkable' },
  { id: 'email', needs: 'mail', kind: 'unverifiable' },
];
const CHECKABLE_ONLY = [
  { id: 'fetch', needs: 'http', kind: 'checkable' },
  { id: 'save', needs: 'http', kind: 'checkable' },
  { id: 'post', needs: 'http', kind: 'checkable' },
];
// The user's order (D-069): the home server first, then the Mac, then the PC.
const setup = (steps = STEPS, macCaps = ['http', 'mail']) => {
  const L = K.ledger(); const W = K.world();
  const server = K.device({ id: 'server', caps: ['http', 'mail'] });
  const mac = K.device({ id: 'mac', caps: macCaps });
  const pc = K.device({ id: 'pc', caps: ['http', 'mail'] });
  L.create('run-1', steps, 'server');
  return { L, W, server, mac, pc, order: [server, mac, pc] };
};
const status = (L) => L.get('run-1').status;
const owner = (L) => L.get('run-1').owner;
let gate; const hold = () => { let open; gate = new Promise((r) => { open = r; }); return open; };

// 1. Nothing moves while the first device is healthy.
{
  const { L, W, server, mac } = setup();
  const d = K.diagnose(L, W, 'run-1', mac, server);
  record('first device healthy: nothing moves, the first device keeps the run', d.decision === 'not-needed' && owner(L) === 'server' && L.get('run-1').gen === 1, d.decision);
}

// 2. The next device in the user's order, and eligibility before anything else.
{
  const { L, W, server, mac, pc, order } = setup(STEPS, ['http']); // the Mac cannot send mail
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterSend', silent: false } });
  const d = K.diagnose(L, W, 'run-1', mac, server);
  record('a device that cannot do a remaining step does not take the run', d.decision === 'not-eligible' && owner(L) === 'server', d.why);
  record('the next eligible device in the user\'s order is chosen (the PC, after the Mac)', K.nextDevice(order, 'server', 'run-1', L)?.id === 'pc');
  pc.trusted = false;
  record('a device no longer trusted is never chosen', K.nextDevice(order, 'server', 'run-1', L) === null);
  mac.caps.add('mail'); pc.trusted = true;
  record('with the Mac and the PC both able, the Mac is chosen (first, then others, in the user\'s order)', K.nextDevice(order, 'server', 'run-1', L)?.id === 'mac');
}

// 3. The first device reports an error and that it stopped: safe, so continue.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterIntent', silent: false } });
  const d = K.diagnose(L, W, 'run-1', mac, server);
  record('error reported, runner stopped: the diagnosis says continue', d.decision === 'continue', d.report.map((x) => `${x.step}: ${x.detail}`));
  record('the diagnosis runs the five steps in order', JSON.stringify(d.report.map((x) => x.step[0])) === JSON.stringify(['1', '2', '3', '4', '5']));
  const done = await mac.execute(L, W, 'run-1', d.gen);
  record('the second device finishes the run from the checkpoint', done.done && status(L) === 'done' && owner(L) === 'mac');
  record('a step done before the error is not repeated (not even sent again)', W.tries('run-1#fetch') === 1, { sends: W.tries('run-1#fetch') });
  record('a step recorded as started but never sent is sent once', W.count('run-1#save') === 1 && W.count('run-1#email') === 1);
}

// 4. An uncertain step that DID happen is recorded as done and not resent.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterSend', silent: false } });
  const d = K.diagnose(L, W, 'run-1', mac, server);
  await mac.execute(L, W, 'run-1', d.gen);
  record('an uncertain step is checked with the service: it had happened, so it is recorded, not resent', d.decision === 'continue' && W.count('run-1#save') === 1 && status(L) === 'done', d.report.find((x) => x.step.startsWith('5'))?.detail);
}

// 5. An uncertain step that cannot be checked: pause and ask, resend nothing.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'email', at: 'afterSend', silent: false } });
  const d = K.diagnose(L, W, 'run-1', mac, server);
  record('an email that may or may not have gone out: pause and ask the user', d.decision === 'pause' && status(L) === 'needs_attention' && /ask the user/.test(d.why), d.why);
  record('...and the email is not sent a second time', W.count('run-1#email') === 1);
}

// 6. The first device does not answer: it may still be running.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'fetch', at: 'afterSend' } }); // silent
  const d = K.diagnose(L, W, 'run-1', mac, server);
  record('no answer, and an email still to send: pause (the first device may still be running)', d.decision === 'pause' && status(L) === 'needs_attention', d.why);
}

// 7. Fencing: once the second device owns the run, the first can't record.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterIntent', silent: false } });
  const d = K.diagnose(L, W, 'run-1', mac, server);
  let stale = false; try { L.write('run-1', 1, (x) => { x.progress.save = { intent: true, outcome: 'done', by: 'server' }; }); } catch (e) { stale = e.code === 'stale'; }
  record('the first device\'s late write is refused (generation fencing, D-056 pattern)', stale && L.refused.length === 1 && d.gen === 2, L.refused[0]);
}

// 8. A race: the first device is cut off mid-step, not stopped. Every step
//    goes to a service that ignores a repeat key, so continuing is safe.
{
  const { L, W, server, mac } = setup(CHECKABLE_ONLY);
  const open = hold();
  const first = server.execute(L, W, 'run-1', 1, { pauseBeforeSend: { step: 'save', wait: gate } });
  await Promise.resolve();
  server.reachable = false; server.healthy = false; // cut off
  const d = K.diagnose(L, W, 'run-1', mac, server);
  const done = await mac.execute(L, W, 'run-1', d.gen);
  server.reachable = true; open(); const late = await first;
  record('cut off mid-step, every step deduplicated by key: continue', d.decision === 'continue' && done.done, d.report.map((x) => x.detail));
  record('...the first device\'s late send has no second effect', W.count('run-1#save') === 1, { save: W.count('run-1#save') });
  record('...and the first device then stops on its fenced write', late.stopped === 'stale' && server.refusedAt.includes('save') && owner(L) === 'mac' && status(L) === 'done');
}

// 9. The same race with an email: the second device must not send it.
{
  const steps = [STEPS[0], { id: 'email', needs: 'http', kind: 'unverifiable' }];
  const { L, W, server, mac } = setup(steps);
  const open = hold();
  const first = server.execute(L, W, 'run-1', 1, { pauseBeforeSend: { step: 'email', wait: gate } });
  await Promise.resolve(); await Promise.resolve();
  server.reachable = false; server.healthy = false;
  const d = K.diagnose(L, W, 'run-1', mac, server);
  if (d.decision === 'continue') await mac.execute(L, W, 'run-1', d.gen);
  server.reachable = true; open(); await first;
  record('cut off before an email: pause, because the first device may still send it', d.decision === 'pause' && status(L) === 'needs_attention', d.why);
  record('...and the email goes out at most once', W.count('run-1#email') <= 1, { email: W.count('run-1#email') });
}

// 10. Two devices diagnose at once: one owner.
{
  const { L, W, server, mac, pc } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterIntent', silent: false } });
  let pcGen;
  const d = K.diagnose(L, W, 'run-1', mac, server, { beforeTakeover: () => { pcGen = L.takeOwnership('run-1', 1, 'pc'); } });
  record('two devices race to take over: exactly one gets the run', d.decision === 'lost-race' && pcGen === 2 && owner(L) === 'pc', d.decision);
}

// 11. Ownership can't be established: pause.
{
  const { L, W, server, mac } = setup();
  await server.execute(L, W, 'run-1', 1, { crash: { step: 'save', at: 'afterIntent', silent: false } });
  L.reachable = false;
  const d = K.diagnose(L, W, 'run-1', mac, server);
  L.reachable = true;
  record('the record of who owns the run is unreachable: pause, nothing runs', d.decision === 'pause' && owner(L) === 'server' && W.count('run-1#save') === 0, d.why);
  let d2; try { d2 = K.diagnose(L, W, 'run-1', mac, server, { beforeTakeover: () => { L.reachable = false; } }); } catch (e) { d2 = { decision: 'error', why: e.message }; }
  L.reachable = true;
  record('...also when it becomes unreachable at the moment of taking over', d2.decision === 'pause' && owner(L) === 'server' && L.get('run-1').gen === 1, d2.why);
}

// 12. Fenced between steps: the first device sends nothing new.
{
  const steps = [STEPS[0], { id: 'email', needs: 'http', kind: 'unverifiable' }];
  const { L, W, server, mac } = setup(steps);
  const open = hold();
  const first = server.execute(L, W, 'run-1', 1, { pauseAfterIntent: { step: 'email', wait: gate } });
  for (let i = 0; i < 4; i++) await Promise.resolve();
  server.reachable = false; server.healthy = false;
  const d = K.diagnose(L, W, 'run-1', mac, server);
  server.reachable = true; open(); const late = await first;
  record('fenced before it sends: the first device checks ownership right before sending, and sends nothing', d.gen === 2 && late.stopped === 'stale' && W.tries('run-1#email') === 0, { decision: d.decision, emailSends: W.tries('run-1#email') });
}

const evidence = { proof: 'G1-13 part 4: the first device fails mid-run; the next diagnoses, then continues or pauses', date: new Date().toISOString(), runtime: { node: process.version, platform: process.platform, arch: process.arch }, assumptions: { ledger: 'one fenced assignment ledger stands in for the Gate 4 coordinator', keys: 'every side effect carries run#step; checkable services deduplicate by it' }, results, pass: results.every((r) => r.pass) };
fs.writeFileSync(path.join(here, `evidence-node${process.versions.node.split('.')[0]}-${process.platform}.json`), JSON.stringify(evidence, null, 2) + '\n');
console.log(evidence.pass ? `\nAll ${results.length} checks passed.` : '\nSome checks FAILED.');
process.exit(evidence.pass ? 0 : 1);
