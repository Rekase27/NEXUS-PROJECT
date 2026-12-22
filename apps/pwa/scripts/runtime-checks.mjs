// The app's runtime in a real browser (Gate 3a plan §3, Phase 2): the real
// store, engine, network and window lock. The outside service is played by
// Playwright, which counts what really arrives.
import { readFile } from 'node:fs/promises';
import { MATRIX_WORKFLOW } from '@nexus/testing';

const API = 'https://api.example.test';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** A context with its own storage, and a service that answers like the matrix's. */
async function world(browser, url, { onPost, onGet } = {}) {
  const context = await browser.newContext();
  context.setDefaultTimeout(20_000);
  const arrived = [];
  await context.route(`${API}/**`, async (route) => {
    const method = route.request().method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    arrived.push(method);
    if (method === 'POST' && onPost) return onPost(route);
    if (method === 'GET' && onGet && (await onGet(route))) return undefined;
    return route.fulfill({
      status: method === 'POST' ? 201 : 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify(method === 'POST' ? { id: 'ord_1' } : { price: 42 }),
    });
  });
  const open = async (watch) => {
    const page = await context.newPage();
    watch?.(page);
    await page.goto(url);
    await page.waitForFunction(() => window.nexusTest);
    return page;
  };
  return { context, arrived, open, posts: () => arrived.filter((m) => m === 'POST').length };
}

const start = (page) =>
  page.evaluate(async () => {
    window.rt = await window.nexusTest.openAppRuntime();
    return {
      role: window.rt.role,
      generation: window.rt.store.generation,
      found: window.rt.found ?? [],
    };
  });

const run = (page, workflow = MATRIX_WORKFLOW) =>
  page.evaluate(async (wf) => {
    const { engine } = window.rt;
    let runId;
    try {
      ({ runId } = await engine.submit({
        workflow: wf,
        submissionId: window.crypto.randomUUID(),
      }));
      window.runId = runId;
      const v = await engine.execute(runId);
      return { runId, state: v.state, reason: v.reason, error: v.error };
    } catch (error) {
      return { runId, state: 'threw', reason: `${error.message} ${error.cause?.code ?? ''}` };
    }
  }, workflow);

/** Inspects, approves the plan and returns how the run ended. */
const recover = (page, runId) =>
  page.evaluate(async (id) => {
    const { engine } = window.rt;
    const seen = await engine.inspect(id);
    if (seen.state !== 'awaiting_approval') return seen.state;
    return (await engine.approve(id, seen.planId)).state;
  }, runId);

export async function checkRuntime({ browser, name, url, check, watch }) {
  await check('the store suite and all interruption cases on IndexedDB', async () => {
    const w = await world(browser, url);
    const page = await w.open(watch);
    const report = await page.evaluate(() => window.nexusTest.runDeviceCheck({ installed: false }));
    await w.context.close();
    const detail = Object.fromEntries(report.results.map((r) => [r.name, r.detail]));
    const problems = report.results.filter((r) => !r.pass).map((r) => `${r.name}: ${r.detail}`);
    if (detail['Interrupted runs'] !== '45 of 45') problems.push(detail['Interrupted runs']);
    if (detail['Saving and reading'] !== '9 of 9') problems.push(detail['Saving and reading']);
    return problems;
  });

  await check('all five steps run, and the file waits for the user’s tap', async () => {
    const w = await world(browser, url);
    const page = await w.open(watch);
    await start(page);
    const ended = await run(page);
    const problems = [];
    if (ended.state !== 'succeeded') problems.push(JSON.stringify(ended));
    if (w.arrived.join() !== 'GET,POST') problems.push(`arrived: ${w.arrived.join()}`);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(async () => window.nexusTest.download((await window.rt.store.listFiles())[0])),
    ]);
    const text = await readFile(await file.path(), 'utf8');
    if (file.suggestedFilename() !== 'receipt-2026-12-08.json' || text !== '{"id":"ord_1"}')
      problems.push(`${file.suggestedFilename()}: ${text}`);
    await w.context.close();
    return problems;
  });

  await check('a POST that may have arrived is uncertain, and never sent again', async () => {
    const w = await world(browser, url, { onPost: (route) => route.abort('connectionreset') });
    const page = await w.open(); // The browser reports the lost connection in its console.
    await start(page);
    const ended = await run(page);
    // Reopening, and every way to go on, leaves it waiting for the user's answer.
    await page.reload();
    await page.waitForFunction(() => window.nexusTest);
    await start(page);
    const after = await page.evaluate(async (id) => {
      const { engine } = window.rt;
      const tries = [() => engine.inspect(id), () => engine.execute(id)];
      const out = [];
      for (const t of tries)
        out.push(
          await t().then(
            (v) => v.state,
            () => 'refused',
          ),
        );
      return [...out, (await engine.load(id)).state].join();
    }, ended.runId);
    const posts = w.posts();
    await w.context.close();
    return ended.state === 'needs_attention' &&
      after === 'refused,refused,needs_attention' &&
      posts === 1
      ? []
      : [`${JSON.stringify(ended)}, then ${after}; ${posts} POSTs`];
  });

  await check('closed in the middle of a POST: recovered, and sent once', async () => {
    const w = await world(browser, url, { onPost: () => undefined }); // Never answers.
    const first = await w.open(watch);
    await start(first);
    const arrived = w.context.waitForEvent('request', (r) => r.method() === 'POST');
    void run(first).catch(() => undefined);
    await arrived;
    const runId = await first.evaluate(() => window.runId);
    await first.close();
    const page = await w.open(watch);
    const { found } = await start(page);
    const problems = [];
    if (found[0]?.runId !== runId) problems.push(`found ${JSON.stringify(found)}`);
    if ((await recover(page, runId)) !== 'needs_attention') problems.push('it wasn’t uncertain');
    const ended = await page.evaluate(async (id) => {
      const { engine, data } = window.rt;
      const op = Object.values((await engine.load(id)).ops).find((o) => o.state === 'uncertain');
      await data.resolve(id, {
        opId: op.opId,
        decision: 'applied',
        output: { status: 201, statusText: '', headers: {}, body: { id: 'ord_1' } },
      });
      const seen = await engine.inspect(id);
      return seen.planId ? (await engine.approve(id, seen.planId)).state : seen.state;
    }, runId);
    if (ended !== 'succeeded') problems.push(`ended ${ended}`);
    if (w.posts() !== 1) problems.push(`${w.posts()} POSTs`);
    await w.context.close();
    return problems;
  });

  await check('leaving the app pauses before the next step', async () => {
    const hide = (hidden) => (page) =>
      page.evaluate((h) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => (h ? 'hidden' : 'visible'),
        });
      }, hidden);
    let page;
    const w = await world(browser, url, { onGet: () => hide(true)(page) });
    page = await w.open(watch);
    await start(page);
    const paused = await run(page);
    const problems = [];
    if (paused.state !== 'on_hold' || !/you left NEXUS/.test(paused.reason ?? '') || w.posts())
      problems.push(`${JSON.stringify(paused)}, ${w.posts()} POSTs`);
    await hide(false)(page);
    const ended = await recover(page, paused.runId);
    if (ended !== 'succeeded' || w.arrived.join() !== 'GET,POST')
      problems.push(`${ended}: ${w.arrived.join()}`);
    await w.context.close();
    return problems;
  });

  await check('two windows: one owner, the other can’t write', async () => {
    const w = await world(browser, url);
    const [a, b] = [await w.open(watch), await w.open(watch)];
    const one = await start(a);
    const two = await start(b);
    if (two.role !== 'reader') {
      await w.context.close();
      return [`the second window is also ${two.role}`];
    }
    const refused = await b.evaluate(async () => {
      try {
        await window.rt.store.write('x', [{ op: 'setSetting', key: 'a', value: 'b' }]);
        return 'accepted';
      } catch (error) {
        return error.code;
      }
    });
    const free = b.evaluate(() => window.rt.whenFree());
    await a.close();
    await free;
    const next = await start(b);
    await w.context.close();
    const seen = [one.role, two.role, refused, next.role, next.generation - one.generation].join();
    return seen === 'owner,reader,BUSY,owner,1' ? [] : [seen];
  });

  await check('a window that lost ownership sends nothing', async () => {
    let page;
    const takeOver = () =>
      page.evaluate(async () => {
        await window.nexusTest.openIndexedDbStore({ owner: 'without the lock' });
      });
    const w = await world(browser, url, { onGet: () => takeOver() });
    page = await w.open(watch);
    await start(page);
    const ended = await run(page);
    await w.context.close();
    return ended.state === 'threw' && /STALE_OWNER/.test(ended.reason) && w.posts() === 0
      ? []
      : [`${JSON.stringify(ended)}, ${w.posts()} POSTs`];
  });

  await check('export, import with review, and deleting', async () => {
    const w = await world(browser, url);
    const page = await w.open(watch);
    await start(page);
    const seen = await page.evaluate(async (wf) => {
      const out = [];
      const { data, store } = window.rt;
      const saved = await data.saveWorkflow(wf);
      const view = await data.runWorkflow(saved.id, saved.version, 'sub_1');
      out.push(view.state);
      const { text } = await data.exportData();
      const other = await window.nexusTest.openAppRuntime({ name: 'nexus-other' });
      const added = await other.data.applyImport(text);
      out.push(`${added.workflowsAdded}+${added.runsAdded}`);
      out.push(
        await other.data.runWorkflow(saved.id, saved.version, 'sub_2').then(
          () => 'ran',
          (e) => e.name,
        ),
      );
      out.push((await other.data.auditLog()).map((e) => e.type).join(' '));
      const files = (await store.listFiles()).length;
      const gone = await data.deleteRun(view.runId);
      out.push(gone.deleted, files, (await store.listFiles()).length);
      out.push((await store.read(view.runId)).length);
      return out;
    }, MATRIX_WORKFLOW);
    await w.context.close();
    const expected =
      'succeeded,1+1,WorkflowNotConfirmedError,data.imported workflow.run-refused,true,1,0,0';
    return seen.join() === expected ? [] : [seen.join()];
  });

  await check('a response that is too big is dropped while it arrives', async () => {
    const w = await world(browser, url, {
      onGet: async (route) => {
        await route.fulfill({ status: 200, headers: CORS, body: 'x'.repeat(10 * 1024 * 1024 + 1) });
        return true;
      },
    });
    const page = await w.open(watch);
    const seen = await page.evaluate(async (api) => {
      const { signal } = new window.AbortController();
      const r = await window.nexusTest
        .browserHttp()
        .send({ method: 'GET', url: `${api}/big`, headers: {} }, signal);
      return `${r.kind} ${r.sent} ${r.reason}`;
    }, API);
    await start(page);
    const ended = await run(page);
    await w.context.close();
    return seen === 'failed maybe too-large' && ended.state === 'failed'
      ? []
      : [seen, JSON.stringify(ended)];
  });

  await check('an address that isn’t https is refused before it leaves', async () => {
    const w = await world(browser, url);
    const page = await w.open(watch);
    const seen = await page.evaluate(async () => {
      const { signal } = new window.AbortController();
      const r = await window.nexusTest
        .browserHttp()
        .send({ method: 'GET', url: 'http://api.example.test/', headers: {} }, signal);
      return `${r.kind} ${r.sent} ${r.reason}`;
    });
    await w.context.close();
    return seen === 'failed false blocked-or-unreachable' ? [] : [seen];
  });

  // Only Chromium lets a test shrink the storage. Safari's own limit was measured in G1-2.
  if (name === 'chromium')
    await check('full storage: said so, nothing lost, and no new run starts', async () => {
      const w = await world(browser, url);
      const page = await w.open(watch);
      const cdp = await w.context.newCDPSession(page);
      const quota = (quotaSize) =>
        cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize });
      await quota(300_000); // Before opening: Chromium remembers the room left.
      await start(page);
      const full = await page.evaluate(async () => {
        try {
          await window.rt.store.write('big', [
            { op: 'setSetting', key: 'big', value: 'x'.repeat(2_000_000) },
          ]);
          return 'accepted';
        } catch (error) {
          await window.rt.store.write('small', [{ op: 'setSetting', key: 'small', value: 'x' }]);
          return error.code;
        }
      });
      const refused = await run(page);
      await quota(undefined);
      await page.waitForFunction(async () => (await window.rt.store.health()).ok);
      const ended = await run(page);
      await w.context.close();
      return full === 'STORAGE_FULL' &&
        /No new work starts/.test(refused.reason) &&
        ended.state === 'succeeded'
        ? []
        : [`${full}; ${JSON.stringify(refused)}; ${JSON.stringify(ended)}`];
    });
}
