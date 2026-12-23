/**
 * Running workflows in the real app (Gate 3a plan §3, Phase 4): from the
 * screens only, with an outside service played by Playwright, which counts
 * what really arrives.
 */
/* global window, document */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MATRIX_WORKFLOW } from '@nexus/testing';
import { buildFive, byKeyboard, byTouch } from './editor-checks.mjs';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const json = (status, body) => ({
  status,
  headers: CORS,
  contentType: 'application/json',
  body: JSON.stringify(body),
});
/** A page that tries everything. It must only ever be shown as text. */
const HOSTILE =
  '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script><a href="javascript:alert(1)">Continue the run</a>';

/** Puts a workflow in the app as a draft, as if it had been built there. */
const seed = (page, workflow) =>
  page.evaluate(
    (wf) =>
      new Promise((resolve, reject) => {
        const open = window.indexedDB.open('nexus');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('drafts', 'readwrite');
          tx.objectStore('drafts').put({
            id: wf.id,
            updated: new Date().toISOString(),
            definition: JSON.stringify(wf),
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    workflow,
  );

/** Adds one event to the newest run behind the app's back. */
const tamper = (page, event) =>
  page.evaluate(
    (added) =>
      new Promise((resolve) => {
        const open = window.indexedDB.open('nexus');
        open.onsuccess = () => {
          const tx = open.result.transaction('journal', 'readwrite');
          const store = tx.objectStore('journal');
          store.getAll().onsuccess = (e) => {
            const last = e.target.result.at(-1);
            store.add({ ...last, seq: last.seq + 1, event: JSON.stringify(added) });
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    event,
  );

const setHidden = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (h ? 'hidden' : 'visible'),
    });
  }, hidden);

export async function checkRuns({
  browser,
  name,
  url,
  check,
  watch,
  audit,
  SCREENS,
  useWideFont,
  shots,
}) {
  const button = (page, label) => page.getByRole('button', { name: label, exact: true });
  const save = (page, what) =>
    shots
      ? page.screenshot({ fullPage: true, path: join(shots, `${name}-run-${what}.png`) })
      : undefined;
  const look = async (page, what, problems) => {
    problems.push(...(await page.evaluate(audit)).problems.map((p) => `${what}: ${p}`));
    await save(page, what);
  };
  const mark = (page, text) => page.locator('.kept .badge').filter({ hasText: text });
  const ended = (page, text) => mark(page, text).waitFor();

  /** A new device with the app open, and a service that answers like the matrix's. */
  const world = async ({ screen = 'iphone', onGet, onPost, quiet, ...options } = {}) => {
    const context = await browser.newContext({
      viewport: SCREENS[screen],
      deviceScaleFactor: 2,
      // In WebKit, Playwright can't play the service on a page that a service
      // worker controls. Chromium runs these checks with the worker on.
      serviceWorkers: name === 'webkit' ? 'block' : 'allow',
      ...options,
    });
    context.setDefaultTimeout(8000);
    const arrived = [];
    await context.route('https://*.test/**', async (route) => {
      const method = route.request().method();
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      arrived.push(method);
      if (method === 'POST' && onPost) return onPost(route, arrived);
      if (method === 'GET' && onGet) return onGet(route, arrived);
      return route.fulfill(
        method === 'POST' ? json(201, { id: 'ord_1' }) : json(200, { price: 42 }),
      );
    });
    const open = async (hash = '') => {
      const page = await context.newPage();
      if (!quiet) watch(page); // A lost connection is reported in the console.
      await page.goto(`${url}${hash}`);
      return page;
    };
    return { context, arrived, open, posts: () => arrived.filter((m) => m === 'POST').length };
  };

  /** Opens the app with the matrix workflow saved, on its page. */
  const withMatrix = async (w, workflow = MATRIX_WORKFLOW) => {
    const page = await w.open('#/workspace');
    await page.getByText('No workflows yet').waitFor();
    await seed(page, workflow);
    await page.goto(`${url}#/workspace/${workflow.id}`);
    await button(page, 'Save version').click();
    await page.getByText('Version 1 is saved.').waitFor();
    return page;
  };
  const runIt = async (page) => {
    await button(page, 'Run').click();
    await button(page, 'Agree and run').click();
    await page.waitForURL(/#\/executions\/run_/);
  };
  const addSample = async (page) => {
    await button(page, 'Start from the sample').click();
    await button(page, 'Save version').click();
    await page.getByText('Version 1 is saved.').waitFor();
  };

  for (const [screen, by] of [
    ['iphone', 'touch'],
    ['iphone-small', 'touch'],
    ['ipad-landscape', 'touch'],
    ['ipad-landscape', 'keyboard'],
  ])
    await check(`all five steps built, run and read, by ${by} alone, on ${screen}`, async () => {
      const w = await world({
        screen,
        hasTouch: by === 'touch',
        onGet: (route) => route.fulfill(json(200, [HOSTILE])),
      });
      const page = await w.open('#/workspace');
      await page.getByText('No workflows yet').waitFor();
      const hand = by === 'touch' ? byTouch() : byKeyboard(page, name);
      const problems = [];
      const see = (what) => look(page, `${screen}-${by}-${what}`, problems);
      await buildFive(page, hand);
      await hand.press(button(page, 'Run'));
      await page.getByText('Contacts prices.test').waitFor();
      await see('review');
      if (w.arrived.length) problems.push('something was sent before the user agreed');
      const [url1] = [page.url()];
      await hand.press(button(page, 'Agree and run'));
      await page.waitForURL((u) => u.href !== url1);
      await ended(page, 'Finished');
      await see('finished');
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        hand.press(button(page, 'Save file')),
      ]);
      const text = await readFile(await file.path(), 'utf8');
      if (JSON.stringify(JSON.parse(text)) !== JSON.stringify({ prices: [HOSTILE] }))
        problems.push(`the file holds ${text}`);

      // The server's answer is only text, in both views, and the choice is shared.
      const step = page.locator('[data-step]').filter({ hasText: 'HTTP Request' });
      await hand.press(step);
      await page.getByText('window.hacked=1').first().waitFor();
      await see('step');
      if (
        await page.evaluate(() => window.hacked || document.querySelector('main img, main script'))
      )
        problems.push('the server’s answer was not only text');
      const wide = page.viewportSize().width >= 1000;
      if (wide) {
        await page.getByText('Diagram', { exact: true }).click();
        const chosen = page.locator('.diagram-box[aria-current=true]');
        if (!/HTTP Request/.test(await chosen.innerText())) problems.push('the choice was lost');
        await see('diagram');
        await hand.press(page.locator('.diagram-box').filter({ hasText: 'Save File' }));
        await page.getByRole('heading', { level: 2, name: 'Save File' }).waitFor();
        await page.getByText('Steps', { exact: true }).click();
        if (!/Save File/.test(await page.locator('.step[aria-current=true]').innerText()))
          problems.push('the diagram’s choice didn’t reach the steps');
      } else await hand.press(button(page, 'Close'));

      // Again, without being asked again, and both are in the history.
      const before = page.url();
      await hand.press(button(page, 'Run again'));
      await page.waitForURL((u) => u.href !== before);
      await ended(page, 'Finished');
      await page.goto(`${url}#/executions`);
      await page.getByRole('list', { name: 'Runs' }).getByRole('listitem').nth(1).waitFor();
      await see('history');
      if (w.arrived.join() !== 'GET,GET') problems.push(`arrived: ${w.arrived.join()}`);
      await w.context.close();
      return problems;
    });

  await check('a second tap on Run makes one run', async () => {
    const w = await world();
    const page = await w.open('#/workspace');
    await addSample(page);
    await button(page, 'Run').click();
    await button(page, 'Agree and run').evaluate((el) => {
      el.click();
      el.click();
    });
    await ended(page, 'Finished');
    await page.goto(`${url}#/executions`);
    const list = page.getByRole('list', { name: 'Runs' }).getByRole('listitem');
    await list.first().waitFor();
    const count = await list.count();
    await w.context.close();
    return count === 1 ? [] : [`${count} runs`];
  });

  await check('a version that does something new asks again, and says what', async () => {
    const w = await world({ screen: 'ipad-landscape' });
    const only = { ...MATRIX_WORKFLOW, nodes: MATRIX_WORKFLOW.nodes.slice(0, 2) };
    const page = await withMatrix(w, { ...only, edges: MATRIX_WORKFLOW.edges.slice(0, 1) });
    const problems = [];
    await runIt(page);
    await ended(page, 'Finished');
    await page.getByRole('link', { name: 'Open the workflow' }).click();
    await page.locator('[data-step=get]').click();
    await page.getByLabel('What to do', { exact: true }).selectOption('POST');
    await page.getByText('Changed since version 1').waitFor();
    if (!(await button(page, 'Run version 1').isVisible()))
      problems.push('no way to run version 1');
    await button(page, 'Save version').click();
    await page.getByText('Version 2 is saved.').waitFor();
    await button(page, 'Run').click();
    await page.getByRole('dialog', { name: 'This version does something new' }).waitFor();
    const lines = await page.locator('.review li').allInnerTexts();
    const fresh = lines.filter((l) => /New$/.test(l));
    if (fresh.length !== 1 || !/sends to api\.example\.test/.test(fresh[0]))
      problems.push(JSON.stringify(lines));
    await look(page, 'something-new', problems);
    await button(page, 'Cancel').click();
    if (w.posts()) problems.push('it was sent without agreement');
    await w.context.close();
    return problems;
  });

  await check('leaving during a run pauses it, and it continues with approval', async () => {
    let page;
    const w = await world({
      onGet: async (route) => {
        await setHidden(page, true);
        await route.fulfill(json(200, { price: 42 }));
      },
    });
    page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await page.getByText('you left NEXUS').waitFor();
    await look(page, 'paused', problems);
    if (w.posts()) problems.push('it went on in the background');
    await setHidden(page, false);
    await button(page, 'Check the run').click();
    await page.getByText('Already done, and not repeated: “start”, “get”').waitFor();
    await look(page, 'plan', problems);
    await button(page, 'Continue the run').click();
    await ended(page, 'Finished');
    if (w.arrived.join() !== 'GET,POST') problems.push(`arrived: ${w.arrived.join()}`);
    await w.context.close();
    return problems;
  });

  for (const how of ['reload', 'force-quit'])
    await check(`${how} during a run: found again, told truthfully, and continued`, async () => {
      const w = await world({
        onGet: (route, arrived) =>
          arrived.length > 1 ? route.fulfill(json(200, { price: 42 })) : undefined, // Never answers.
        quiet: true,
      });
      let page = await withMatrix(w);
      const problems = [];
      const arrives = w.context.waitForEvent('request', (r) => r.url().includes('.test/price'));
      await runIt(page);
      await arrives;
      await page.getByText('Keep NEXUS open while it runs').waitFor();
      if (how === 'reload') {
        await look(page, 'running', problems);
        await page.reload();
      } else {
        await page.close();
        page = await w.open();
        await page.getByText('A run is waiting for you').waitFor();
        await look(page, 'home', problems);
        await page.getByRole('link', { name: 'See what happened' }).click();
      }
      await page.getByText('NEXUS stopped during this run').waitFor();
      if (!(await page.locator('[data-step=get]').innerText()).includes('Interrupted'))
        problems.push('the step isn’t marked as interrupted');
      await look(page, `after-${how}`, problems);
      if (w.arrived.length !== 1) problems.push('something ran without approval');
      await button(page, 'Check the run').click();
      await page.getByText('Starts over, because it had no effect: “get”').waitFor();
      await button(page, 'Continue the run').click();
      await ended(page, 'Finished');
      if (w.arrived.join() !== 'GET,GET,POST') problems.push(`arrived: ${w.arrived.join()}`);
      await w.context.close();
      return problems;
    });

  await check('a request cut by the page leaving isn’t blamed on the service', async () => {
    let cut;
    const w = await world({ onGet: (route) => void (cut = () => route.abort()), quiet: true });
    const page = await withMatrix(w);
    const problems = [];
    const arrives = w.context.waitForEvent('request', (r) => r.url().includes('.test/price'));
    await runIt(page);
    await arrives;
    while (!cut) await page.waitForTimeout(20);
    // As WebKit does on a reload: the request goes first, then the page.
    await page.evaluate(() => window.dispatchEvent(new window.Event('beforeunload')));
    await cut();
    await page.waitForTimeout(500);
    if (!(await mark(page, 'Running').count())) problems.push('it counted as failed at once');
    // The page stays after all: then the failure counts.
    await ended(page, 'Failed');
    await w.context.close();
    return problems;
  });

  await check('a POST that may have arrived asks; “it happened” never sends it again', async () => {
    const w = await world({ onPost: (r) => r.abort('connectionreset'), quiet: true });
    const page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await page.getByText('Did “post” happen?').waitFor();
    await page.getByText('POST to https://api.example.test/orders').waitFor();
    await look(page, 'uncertain', problems);
    await page.reload(); // The question waits.
    await button(page, 'It happened').click();
    await page.getByLabel('Status').fill('abc');
    await button(page, 'Record this').click();
    await page.getByText('The status is a number').waitFor();
    await page.getByLabel('Status').fill('201');
    await page.getByLabel('Answer (optional)').fill('{"id":"ord_7"}');
    await look(page, 'answer', problems);
    await button(page, 'Record this').click();
    await button(page, 'Continue the run').click();
    await ended(page, 'Finished');
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Save file').click(),
    ]);
    const text = await readFile(await file.path(), 'utf8');
    if (text !== '{"id":"ord_7"}') problems.push(`the file holds ${text}`);
    if (w.posts() !== 1) problems.push(`${w.posts()} POSTs`);
    await w.context.close();
    return problems;
  });

  await check('“it didn’t happen” sends it again only after a warning and approval', async () => {
    const w = await world({
      onPost: (r, arrived) =>
        arrived.filter((m) => m === 'POST').length === 1
          ? r.abort('connectionreset')
          : r.fulfill(json(201, { id: 'ord_2' })),
      quiet: true,
    });
    const page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await button(page, 'It didn’t happen').click();
    const sure = page.getByRole('dialog', { name: 'Are you sure it didn’t happen?' });
    await sure.getByText('it will have happened twice').waitFor();
    await look(page, 'again', problems);
    await sure.getByRole('button', { name: 'It didn’t happen' }).click();
    await page.getByText('Starts over, because it had no effect: “post”').waitFor();
    if (w.posts() !== 1) problems.push('sent before approval');
    await button(page, 'Continue the run').click();
    await ended(page, 'Finished');
    if (w.posts() !== 2) problems.push(`${w.posts()} POSTs`);
    await w.context.close();
    return problems;
  });

  await check('a plan that changed after it was shown is refused', async () => {
    let page;
    const w = await world({
      onGet: async (route) => {
        await setHidden(page, true);
        await route.fulfill(json(200, { price: 42 }));
      },
    });
    page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await button(page, 'Check the run').click();
    await button(page, 'Continue the run').waitFor();
    await setHidden(page, false);
    await tamper(page, { type: 'attempt.started', attemptId: 'attempt_other', at: Date.now() });
    await button(page, 'Continue the run').click();
    await page.getByText('The plan you approved is out of date. Nothing ran').waitFor();
    if (w.posts()) problems.push('it ran anyway');
    await button(page, 'Check the run').click();
    await button(page, 'Continue the run').click();
    await ended(page, 'Finished');
    await w.context.close();
    return problems;
  });

  await check('cancelling: at once, during a POST, and while paused', async () => {
    const problems = [];
    const never = () => undefined;
    let w = await world({ onGet: never, quiet: true });
    let page = await withMatrix(w);
    await runIt(page);
    await button(page, 'Cancel run').click();
    await ended(page, 'Cancelled');
    await look(page, 'cancelled', problems);
    await w.context.close();

    // The POST is out: it can't be called back, so the user is asked.
    w = await world({ onPost: never, quiet: true });
    page = await withMatrix(w);
    const arrives = w.context.waitForEvent('request', (r) => r.method() === 'POST');
    await runIt(page);
    await arrives;
    await button(page, 'Cancel run').click();
    await page.getByText('Did “post” happen?').waitFor();
    await button(page, 'It didn’t happen').click();
    await page.getByText('Nothing is sent again.').waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'It didn’t happen' }).click();
    await ended(page, 'Cancelled');
    if (w.posts() !== 1) problems.push(`${w.posts()} POSTs`);
    await w.context.close();

    w = await world({
      onGet: async (route) => {
        await setHidden(page, true);
        await route.fulfill(json(200, { price: 42 }));
      },
    });
    page = await withMatrix(w);
    await runIt(page);
    await button(page, 'Check the run').click();
    await button(page, 'Don’t continue').click();
    await ended(page, 'Cancelled');
    if (w.posts()) problems.push('it ran after cancelling');
    await w.context.close();
    return problems;
  });

  await check('a failed step says what went wrong, in plain words', async () => {
    const w = await world({
      onGet: (route) => route.fulfill(json(404, { message: HOSTILE })),
      quiet: true,
      screen: 'ipad-landscape',
    });
    const page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await page.getByText('“get” failed').waitFor();
    await page.getByText(/The server answered 404/).waitFor();
    await page.locator('[data-step=get]').click();
    await page.getByText('Technical details').click();
    await look(page, 'failed', problems);
    if (!(await page.locator('[data-step=save]').innerText()).includes('Didn’t run'))
      problems.push('a later step doesn’t say it didn’t run');
    // The focus goes back at once: a frame later, it would pull back a quick Tab.
    const back = await button(page, 'Close details').evaluate((el) => {
      el.click();
      return document.activeElement?.getAttribute('data-step');
    });
    if (back !== 'get') problems.push(`after closing, the focus is on ${back}`);
    await w.context.close();
    return problems;
  });

  await check('a host that blocks browser requests: the message explains it', async () => {
    const w = await world({
      // Playwright allows every site unless the answer says otherwise.
      onGet: (route) =>
        route.fulfill({
          ...json(200, {}),
          headers: { 'access-control-allow-origin': 'https://own.test' },
        }),
      quiet: true,
    });
    const page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await page
      .getByText('the service doesn’t accept requests from apps like this one')
      .first()
      .waitFor({ timeout: 40_000 });
    await look(page, 'blocked-host', problems);
    if (w.posts()) problems.push('it went on');
    await w.context.close();
    return problems;
  });

  await check('a device that refuses to store: the run stops, says so, and recovers', async () => {
    let page;
    const w = await world({
      onGet: async (route) => {
        await page.evaluate(() => {
          if (window.failed !== undefined) return;
          window.failed = false;
          const { add } = window.IDBObjectStore.prototype;
          window.IDBObjectStore.prototype.add = function (...args) {
            if (this.name === 'journal' && !window.failed) {
              window.failed = true;
              throw new window.DOMException('Full', 'QuotaExceededError');
            }
            return add.apply(this, args);
          };
        });
        await route.fulfill(json(200, { price: 42 }));
      },
    });
    page = await withMatrix(w);
    const problems = [];
    await runIt(page);
    await page.getByText('NEXUS stopped during this run').waitFor();
    if (w.posts()) problems.push('it went on without a record');
    await look(page, 'not-stored', problems);
    await button(page, 'Check the run').click();
    await button(page, 'Continue the run').click();
    await ended(page, 'Finished');
    if (w.arrived.join() !== 'GET,GET,POST') problems.push(`arrived: ${w.arrived.join()}`);
    await w.context.close();
    return problems;
  });

  await check('a second window follows a run but can’t act on it', async () => {
    let answer;
    const held = new Promise((resolve) => (answer = resolve));
    const w = await world({
      onGet: async (route) => {
        await held;
        await route.fulfill(json(200, { price: 42 }));
      },
    });
    const page = await withMatrix(w);
    await runIt(page);
    const second = await w.open(`#${page.url().split('#')[1]}`);
    await second.getByText('This window can only look').waitFor();
    await ended(second, 'Running');
    const problems = [];
    for (const label of ['Cancel run', 'Check the run', 'Run again'])
      if (await button(second, label).count()) problems.push(`the second window has ${label}`);
    answer();
    await ended(second, 'Finished');
    await w.context.close();
    return problems;
  });

  await check('run pages with text at twice the size fit an iPhone', async () => {
    const w = await world({ onPost: (r) => r.abort('connectionreset'), quiet: true });
    const page = await withMatrix(w);
    const problems = [];
    const big = async (what) => {
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.evaluate(useWideFont);
      await look(page, `big-${what}`, problems);
    };
    await big('workflow');
    await button(page, 'Run').click();
    await big('review');
    await button(page, 'Agree and run').click();
    await page.getByText('Did “post” happen?').waitFor();
    await big('uncertain');
    await page.locator('[data-step=get]').click();
    await big('step');
    await button(page, 'Close').click();
    await page.getByText('Diagram', { exact: true }).click();
    await big('diagram');
    await page.goto(`${url}#/executions`);
    await page.getByRole('heading', { name: 'Waiting for you' }).waitFor();
    await big('history');
    await w.context.close();
    return problems;
  });
}
