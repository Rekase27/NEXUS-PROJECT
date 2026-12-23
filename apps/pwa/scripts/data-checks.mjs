/**
 * Looking after the data in the real app (Gate 3a plan §3, Phase 5): first
 * use, the dashboard, export, import, how long runs are kept, and deleting.
 */
/* global window, document, localStorage, sessionStorage */
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const DAY = 24 * 60 * 60 * 1000;

/** Every record in the app's store, by name. */
const everything = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = window.indexedDB.open('nexus');
        open.onsuccess = () => {
          const names = [...open.result.objectStoreNames];
          const tx = open.result.transaction(names);
          const out = {};
          for (const name of names)
            tx.objectStore(name).getAll().onsuccess = (e) => (out[name] = e.target.result);
          tx.oncomplete = () => {
            open.result.close();
            resolve(out);
          };
        };
      }),
  );

/** Everything recorded so far happened `days` earlier. */
const makeOlder = (page, days) =>
  page.evaluate(
    (age) =>
      new Promise((resolve) => {
        const open = window.indexedDB.open('nexus');
        open.onsuccess = () => {
          const names = ['journal', 'workflows', 'audit'];
          const tx = open.result.transaction([...names, 'settings'], 'readwrite');
          const back = (text) => new Date(Date.parse(text) - age).toISOString();
          const older = {
            journal: (row) => {
              const event = JSON.parse(row.event);
              return { ...row, event: JSON.stringify({ ...event, at: event.at - age }) };
            },
            workflows: (row) => ({ ...row, added: back(row.added) }),
            audit: (row) => ({ ...row, at: back(row.at) }),
          };
          for (const name of names) {
            const store = tx.objectStore(name);
            store.getAll().onsuccess = (e) => {
              for (const row of e.target.result) store.put(older[name](row));
            };
          }
          const settings = tx.objectStore('settings');
          settings.get('export.remindAfter').onsuccess = (e) => {
            if (e.target.result) settings.put(back(e.target.result), 'export.remindAfter');
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    days * DAY,
  );

/** The browser as an installed app sees it, and what it says about keeping data. */
const pretend = ({ installed = true, persistent = true, freeBytes }) => {
  const { matchMedia } = window;
  window.matchMedia = (query) =>
    /display-mode/.test(query) ? { matches: installed } : matchMedia.call(window, query);
  window.persistent = persistent;
  const storage = window.StorageManager.prototype;
  storage.persist = storage.persisted = () => Promise.resolve(window.persistent);
  const { estimate } = storage;
  window.freeBytes = freeBytes;
  storage.estimate = async function () {
    return window.freeBytes === undefined
      ? estimate.call(this)
      : { usage: 900_000_000, quota: 900_000_000 + window.freeBytes };
  };
};

export async function checkData({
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
  const look = async (page, what, problems) => {
    problems.push(...(await page.evaluate(audit)).problems.map((p) => `${what}: ${p}`));
    if (shots)
      await page.screenshot({ fullPage: true, path: join(shots, `${name}-data-${what}.png`) });
  };
  const world = async ({ screen = 'iphone', ...pretended } = {}) => {
    const context = await browser.newContext({ viewport: SCREENS[screen], deviceScaleFactor: 2 });
    context.setDefaultTimeout(8000);
    await context.addInitScript(pretend, pretended);
    const open = async (hash = '') => {
      const page = watch(await context.newPage());
      await page.goto(`${url}${hash}`);
      return page;
    };
    return { context, open };
  };
  const go = async (page, area, title) => {
    await page.goto(`${url}#/${area}`);
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
  };
  /** Reads the store again from the start, as opening the app does. */
  const reopen = async (page, area, title) => {
    await page.goto(`${url}#/${area}`);
    await page.reload();
    await page.getByRole('heading', { level: 1, name: title }).waitFor();
  };
  const addSample = async (page) => {
    await go(page, 'workspace', 'Workspace');
    await page.getByRole('button', { name: /^(Start from|Add) the sample$/ }).click();
    await button(page, 'Save version').click();
    await page.getByText('Version 1 is saved.').waitFor();
  };
  const run = async (page) => {
    await button(page, 'Run').click();
    await button(page, 'Agree and run')
      .click({ timeout: 1500 })
      .catch(() => undefined); // Already agreed to.
    await page.locator('.kept .badge').filter({ hasText: 'Finished' }).waitFor();
  };
  /** Exports from Settings and gives back the file. */
  const exportFile = async (page) => {
    await go(page, 'settings', 'Settings');
    await button(page, 'Export').last().click();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Save export').click(),
    ]);
    await page.getByText('The export was handed to your device').waitFor();
    await button(page, 'Done').click();
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
  };
  const choose = (page, text) =>
    page.locator('input[type=file]').setInputFiles({
      name: 'x.nexus.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    });
  const listed = (page, label) => page.getByRole('list', { name: label }).getByRole('listitem');
  const has = (page, text) => page.getByText(text).first().isVisible();

  await check('export, delete, import: the workflow and its run are back', async () => {
    const w = await world();
    const page = await w.open();
    const problems = [];
    await addSample(page);
    const workflow = page.url();
    await run(page);
    const ran = page.url();
    const file = await exportFile(page);
    if (!/^NEXUS \d{4}-\d\d-\d\d\.nexus\.json$/.test(file.name)) problems.push(file.name);

    await page.goto(ran);
    await button(page, 'Delete this run').click();
    await look(page, 'delete-run', problems);
    await button(page, 'Delete run').click();
    await page.getByText('No runs yet').waitFor();
    await go(page, 'workspace', 'Workspace');
    await page.getByRole('button', { name: /^More for/ }).click();
    for (let i = 0; i < 2; i++)
      await page
        .getByRole('dialog')
        .getByRole('button', { name: /^Delete/ })
        .click();
    await page.getByText('No workflows yet').waitFor();
    const left = await everything(page);
    if (left.journal.length + left.runs.length + left.workflows.length + left.files.length)
      problems.push('deleting left records behind');

    await go(page, 'settings', 'Settings');
    await choose(page, file.text);
    await page.getByRole('dialog', { name: 'What’s in this file' }).waitFor();
    await look(page, 'preview', problems);
    if ((await everything(page)).workflows.length) problems.push('imported before the user agreed');
    await button(page, 'Import what’s new').click();
    await page.getByText('1 workflow version and 1 run came in.').waitFor();
    await look(page, 'imported', problems);
    await button(page, 'Done').click();

    // The imported run can be read, not continued; the workflow asks before it runs.
    await page.goto(ran);
    await page.getByText('This run came with an import').waitFor();
    await look(page, 'imported-run', problems);
    await page.goto(workflow);
    await button(page, 'Run').click();
    await page.getByRole('dialog').waitFor();
    if (!(await button(page, 'Agree and run').isVisible())) problems.push('it didn’t ask first');
    await button(page, 'Agree and run').click();
    await page.locator('.kept .badge').filter({ hasText: 'Finished' }).waitFor();

    // Again: everything is already here.
    await go(page, 'settings', 'Settings');
    await choose(page, file.text);
    await page.getByText('there is nothing to import').waitFor();
    await w.context.close();
    return problems;
  });

  await check('a file that isn’t a sound export is refused, and changes nothing', async () => {
    const w = await world();
    const page = await w.open();
    const problems = [];
    await addSample(page);
    const { text } = await exportFile(page);
    const before = JSON.stringify(await everything(page));
    const doc = JSON.parse(text);
    const cases = {
      'a photo': ['\u0000\u0001 not JSON', /isn’t a file that NEXUS exported/],
      'another app’s file': ['{"a":1}', /isn’t a file that NEXUS exported/],
      damaged: [
        text.replace('Groceries', 'Groceriez').replace('groceries', 'grocerieZ'),
        /file is damaged/,
      ],
      newer: [
        JSON.stringify({ ...doc, manifest: { ...doc.manifest, formatVersion: '2.0' } }),
        /Update this one/,
      ],
      cut: [text.slice(0, -40), /isn’t a file that NEXUS exported/],
    };
    for (const [what, [content, says]] of Object.entries(cases)) {
      if (content === text) problems.push(`${what}: the test changed nothing`);
      await choose(page, content);
      const dialog = page.getByRole('dialog', { name: 'It can’t be imported' });
      await dialog.waitFor();
      const words = await dialog.innerText();
      if (!says.test(words)) problems.push(`${what}: ${words}`);
      if (what === 'damaged') await look(page, 'refused', problems);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
    if (JSON.stringify(await everything(page)) !== before) problems.push('something changed');
    await w.context.close();
    return problems;
  });

  await check('the export says what it leaves out, and holds no more than it says', async () => {
    const w = await world();
    const page = await w.open();
    const problems = [];
    await addSample(page);
    await run(page);
    await go(page, 'workspace', 'Workspace');
    await button(page, 'New workflow').click();
    await button(page, 'Create').click();
    await page.waitForURL(/#\/workspace\/wf_/);
    await go(page, 'settings', 'Settings');
    await button(page, 'Export').click();
    await page.getByText('Changes that aren’t in a saved version stay behind').waitFor();
    await page.getByText('“My workflow”. Open it and tap Save version first.').waitFor();
    await page.getByText('1 workflow version and 1 run,').waitFor();
    if (!(await has(page, /it isn’t encrypted/))) problems.push('it doesn’t say it can be read');
    await look(page, 'export', problems);
    await page.getByRole('checkbox', { name: /Include runs/ }).click();
    await page.getByText('1 workflow version and 0 runs,').waitFor();
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      button(page, 'Save export').click(),
    ]);
    const doc = JSON.parse(await readFile(await file.path(), 'utf8'));
    if (doc.parts.runs !== '[]') problems.push('the runs were included');
    await w.context.close();
    return problems;
  });

  await check('first use: the guide, then what matters', async () => {
    const problems = [];
    for (const screen of ['iphone', 'ipad-landscape']) {
      const w = await world({ screen });
      const page = await w.open();
      const guide = page
        .locator('section, div')
        .filter({ hasText: /^Get started/ })
        .first();
      await guide.waitFor();
      await look(page, `${screen}-first-use`, problems);
      if (await has(page, 'browser tab')) problems.push('the installed app is called a tab');
      await page.getByRole('link', { name: 'Make a workflow' }).click();
      await page.getByText('No workflows yet').waitFor();
      await addSample(page);
      await go(page, '', 'Home');
      await page.getByText('Keep a copy of your workflows').waitFor();
      await look(page, `${screen}-first-workflow`, problems);
      await page.getByRole('link', { name: 'Go to your workflows' }).click();
      await listed(page, 'Your workflows').getByRole('link').first().click();
      await run(page);
      await go(page, '', 'Home');
      await listed(page, 'Recent runs').first().waitFor();
      if (await has(page, 'Get started')) problems.push('the guide stayed after the first run');
      await look(page, `${screen}-dashboard`, problems);
      await w.context.close();
    }
    return problems;
  });

  await check(
    'the reminder: after the first workflow, then after 7 days with something new',
    async () => {
      const w = await world();
      const page = await w.open();
      const problems = [];
      const reminded = async (title) => {
        await reopen(page, '', 'Home');
        await page.getByText('Space used').waitFor();
        return has(page, title);
      };
      if (await reminded('Keep a copy')) problems.push('reminded with nothing to lose');
      await addSample(page);
      if (!(await reminded('Keep a copy'))) problems.push('no reminder after the first workflow');
      await button(page, 'Not now').click();
      await page.getByText('Keep a copy').waitFor({ state: 'hidden' });
      if (await reminded('Keep a copy')) problems.push('“Not now” was forgotten');
      await exportFile(page);
      await makeOlder(page, 30);
      if (await reminded('Time for a new export')) problems.push('reminded with nothing new');
      await addSample(page);
      if (await reminded('Time for a new export')) problems.push('reminded too early');
      await makeOlder(page, 8);
      if (!(await reminded('Time for a new export'))) problems.push('no reminder after 8 days');
      await look(page, 'reminder', problems);
      await button(page, 'Export').click();
      await Promise.all([page.waitForEvent('download'), button(page, 'Save export').click()]);
      await button(page, 'Done').click();
      await page.getByText('Time for a new export').waitFor({ state: 'hidden' });
      await w.context.close();
      return problems;
    },
  );

  await check('a Safari tab and refused storage are each said clearly', async () => {
    const problems = [];
    const tab = await world({ installed: false });
    const page = await tab.open();
    await page.getByText('This is a browser tab, not the installed app').waitFor();
    await look(page, 'tab', problems);
    await addSample(page);
    await go(page, '', 'Home');
    await page.getByText('To move your workflows, export them here').waitFor();
    await tab.context.close();

    const refused = await world({ persistent: false });
    const other = await refused.open();
    await other.getByText('This device may clear NEXUS’s data').waitFor();
    await look(other, 'not-persistent', problems);
    await other.evaluate(() => (window.persistent = true));
    await button(other, 'Ask again').click();
    await other.getByText('This device may clear NEXUS’s data').waitFor({ state: 'hidden' });
    await refused.context.close();
    return problems;
  });

  await check('running out of space: said, nothing deleted, nothing new starts', async () => {
    const w = await world();
    const page = await w.open();
    const problems = [];
    await addSample(page);
    const before = (await everything(page)).workflows.length;
    await page.evaluate(() => (window.freeBytes = 50_000_000));
    await button(page, 'Run').click();
    await button(page, 'Agree and run').click();
    await page.getByText('No new work starts').waitFor();
    await look(page, 'full-run', problems);
    await w.context.addInitScript(() => (window.freeBytes = 50_000_000));
    await reopen(page, '', 'Home');
    await page.getByText('NEXUS is running out of space').waitFor();
    await look(page, 'full', problems);
    await page.getByText(/nearly full/).waitFor();
    if ((await everything(page)).workflows.length !== before)
      problems.push('something was deleted');
    // Exporting still works: it is the way out.
    await exportFile(page);
    await w.context.close();
    return problems;
  });

  await check(
    'how long runs are kept: asked first, a copy offered, then only old ones go',
    async () => {
      const w = await world();
      const page = await w.open();
      const problems = [];
      await addSample(page);
      await run(page);
      await makeOlder(page, 40);
      await go(page, 'workspace', 'Workspace');
      await listed(page, 'Your workflows').getByRole('link').first().click();
      await run(page);
      await go(page, 'settings', 'Settings');
      const keep = page.getByLabel('Keep runs', { exact: true });
      if ((await keep.inputValue()) !== 'forever') problems.push('not kept by default');
      await keep.selectOption('30');
      await page.getByText('1 run will be deleted now.').waitFor();
      await look(page, 'retention', problems);
      if (!(await button(page, 'Export first').isVisible())) problems.push('no copy offered');
      await button(page, 'Cancel').click();
      if ((await keep.inputValue()) !== 'forever') problems.push('Cancel changed the choice');
      if ((await everything(page)).runs.length !== 2) problems.push('Cancel deleted something');
      await keep.selectOption('30');
      await button(page, 'Delete older ones').click();
      await page.waitForFunction(() => document.querySelector('select').value === '30');
      await go(page, 'executions', 'Executions');
      await listed(page, 'Runs').first().waitFor();
      if ((await listed(page, 'Runs').count()) !== 1) problems.push('the wrong runs were kept');
      const kept = JSON.parse((await everything(page)).journal[0].event);
      if (Date.now() - kept.at > DAY)
        problems.push('the old run was kept, and the new one deleted');
      await w.context.close();
      return problems;
    },
  );

  await check('a second window can look at the data but not change it', async () => {
    const w = await world();
    const first = await w.open();
    await addSample(first);
    await run(first);
    const ran = first.url();
    const second = await w.open('#/settings');
    await second.getByText('NEXUS is running in another window').waitFor();
    await second.getByText('On this device', { exact: true }).waitFor();
    const problems = [];
    for (const label of ['Export', 'Import'])
      if (await button(second, label).isVisible()) problems.push(`${label} is offered`);
    await second.goto(ran);
    await second.getByText('Finished').first().waitFor();
    if (await button(second, 'Delete this run').isVisible()) problems.push('Delete is offered');
    await w.context.close();
    return problems;
  });

  await check('an import can’t take over the screen or crash a page', async () => {
    const w = await world();
    const page = await w.open();
    const problems = [];
    await addSample(page);
    await run(page);
    const { text } = await exportFile(page);
    // A well-formed package whose content is odd: checksums only show damage.
    const evil = await page.evaluate(async (source) => {
      const doc = JSON.parse(source);
      const runs = [
        { runId: 'run_odd1', events: [{ type: 'run.created' }] },
        { runId: 'run_odd2', events: [{ type: 'run.created' }, { type: 'op.prepared' }] },
        {
          runId: 'run_odd3',
          events: [{ type: 'run.created', at: 1, workflow: { name: { a: 1 }, nodes: 7 } }],
        },
        { runId: '<img src=x onerror="window.hacked=1">', events: [{ type: 'run.created' }] },
      ];
      const body = JSON.stringify(runs);
      const hash = await window.crypto.subtle.digest(
        'SHA-256',
        new window.TextEncoder().encode(body),
      );
      const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
      doc.parts.runs = body;
      doc.manifest.parts.find((p) => p.name === 'runs').sha256 = `sha256:${hex}`;
      doc.manifest.parts.find((p) => p.name === 'runs').bytes = new window.TextEncoder().encode(
        body,
      ).length;
      doc.manifest.createdAt = '<b>soon</b>';
      return JSON.stringify(doc);
    }, text);
    await choose(page, evil);
    await page.getByText('Exported an unknown date').waitFor();
    await button(page, 'Import what’s new').click();
    await button(page, 'Go to your workflows').click();
    await go(page, 'executions', 'Executions');
    await listed(page, 'Runs').nth(4).waitFor();
    await look(page, 'odd-runs', problems);
    for (const id of ['run_odd1', 'run_odd2', 'run_odd3']) {
      await page.goto(`${url}#/executions/${id}`);
      await page
        .getByText(/isn’t on this device|can’t be read/)
        .first()
        .waitFor();
    }
    await go(page, '', 'Home');
    await page.getByText('Space used').waitFor();
    if (await page.evaluate(() => window.hacked)) problems.push('a script ran');
    await w.context.close();
    return problems;
  });

  await check('no browser storage holds a secret after a full session', async () => {
    const w = await world();
    const page = await w.open();
    await addSample(page);
    await run(page);
    await exportFile(page);
    const all = JSON.stringify([
      await everything(page),
      await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }, document.cookie]),
    ]);
    await w.context.close();
    const found = all.match(/"(authorization|cookie|set-cookie|password|api[_-]?key|token)"\s*:/i);
    return found ? [found[0]] : [];
  });

  await check('the data screens with text at twice the size fit an iPhone', async () => {
    const problems = [];
    for (const screen of ['iphone', 'iphone-small']) {
      const w = await world({ screen, installed: false });
      const page = await w.open();
      await addSample(page);
      await run(page);
      const big = async (what) => {
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
        await page.evaluate(useWideFont);
        await look(page, `large-${screen}-${what}`, problems);
      };
      await go(page, '', 'Home');
      await page.getByText('Keep a copy').waitFor();
      await big('home');
      await go(page, 'settings', 'Settings');
      await page.getByText('Last export').waitFor();
      await big('settings');
      await button(page, 'Export').click();
      await page.getByText(/1 run,/).waitFor();
      await big('export');
      await w.context.close();
    }
    return problems;
  });
}
