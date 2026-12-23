/** Building workflows in the real app: by touch alone, by keyboard alone, and through a crash. */
/* global window */
import { join } from 'node:path';

const FIVE = [
  'core.condition',
  'core.http-request',
  'core.manual-trigger',
  'core.save-file',
  'core.transform-json',
];

/** Everything stored about workflows, straight from the database. */
const stored = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = window.indexedDB.open('nexus');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['drafts', 'workflows']);
          const out = {};
          for (const n of ['drafts', 'workflows'])
            tx.objectStore(n).getAll().onsuccess = (e) => (out[n] = e.target.result);
          tx.oncomplete = () => {
            open.result.close();
            resolve(out);
          };
        };
      }),
  );
const parsed = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
export const definitions = async (page) => {
  const { drafts, workflows } = await stored(page);
  return {
    drafts: drafts.map((d) => parsed(d.definition)),
    versions: workflows.map((w) => parsed(w.definition)),
  };
};

/** Ways of doing the same things: with a finger, or with keys only. */
export function byTouch() {
  return {
    press: (target) => target.tap(),
    async type(target, text) {
      await target.tap();
      await target.fill(text);
    },
    choose: (target, label) => target.selectOption({ label }),
  };
}

export function byKeyboard(page, name) {
  const tab = name === 'webkit' ? 'Alt+Tab' : 'Tab'; // Safari reaches buttons and links with Option.
  /** Tabs until the target has the focus, as a person without a pointer would. */
  const reach = async (target) => {
    await target.waitFor();
    const handle = await target.elementHandle();
    for (let i = 0; i < 90; i++) {
      if (await handle.evaluate((el) => el === el.ownerDocument.activeElement)) return;
      await page.keyboard.press(tab);
    }
    throw new Error(
      `Tab never reached ${await handle.evaluate((el) => el.outerHTML.slice(0, 90))}`,
    );
  };
  return {
    async press(target) {
      await reach(target);
      await page.keyboard.press('Enter');
    },
    async type(target, text) {
      await reach(target);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(text);
    },
    async choose(target, label) {
      await reach(target);
      // The list a select opens belongs to the system; arrows change it without opening.
      const steps = await target.evaluate(
        (el, l) => [...el.options].findIndex((o) => o.text === l) - el.selectedIndex,
        label,
      );
      for (let i = 0; i < Math.abs(steps); i++) {
        // With the system's list open on a Mac, Playwright's WebKit can't press its keys.
        if (name === 'webkit') {
          await target.selectOption({ label });
          return;
        }
        await page.keyboard.press(steps > 0 ? 'ArrowDown' : 'ArrowUp');
      }
    },
  };
}

/** Makes a workflow with all five kinds of step from nothing, and saves it as version 1. */
export async function buildFive(page, hand, look = async () => undefined) {
  const button = (label, exact = true) => page.getByRole('button', { name: label, exact });
  const field = (label) => page.getByLabel(label, { exact: true });
  const wide = page.viewportSize().width >= 1000;
  const closeSettings = () => hand.press(button(wide ? 'Close settings' : 'Close'));
  const add = async (where, kind) => {
    await hand.press(button(`Add a step ${where}`));
    await hand.press(
      page
        .getByRole('dialog', { name: 'Add a step' })
        .getByText(kind)
        .locator('xpath=ancestor::button'),
    );
  };
  const pick = async (label, from, value) => {
    await hand.choose(field(label), 'From an earlier step');
    await hand.press(button(`Choose a value for ${label}`));
    if (label === 'Value to check') await look('picker');
    const section = page
      .getByRole('dialog', { name: 'Choose a value' })
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: from, exact: true }) });
    await hand.press(section.getByRole('button', { name: value, exact: true }));
  };

  await hand.press(button('New workflow'));
  await hand.type(field('Name'), 'Price watch');
  await hand.press(button('Create'));
  await page.getByRole('heading', { level: 1, name: 'Price watch' }).waitFor();

  await add('after Start', 'HTTP Request');
  await look('new-step');
  await hand.type(field('Web address'), 'https://prices.test/today');
  await closeSettings();

  await add('after HTTP Request', 'Condition');
  await pick('Value to check', 'HTTP Request', 'status');
  await hand.choose(field('How'), 'is at most');
  await hand.choose(field('Compare with'), 'Number');
  await hand.type(field('Compare with, number'), '299');
  await look('condition');
  await closeSettings();

  await add('to Condition, if true', 'Transform/JSON');
  await hand.press(button('Add a field'));
  await hand.type(field('Name of field 1'), 'prices');
  await pick('Value of prices', 'HTTP Request', 'body');
  await look('transform');
  await closeSettings();

  await add('after Transform/JSON', 'Save File');
  await hand.type(field('File name'), 'prices.json');
  await pick('What goes in the file', 'Transform/JSON', 'Everything it gives');
  await hand.choose(field('Kind of file'), 'Data (JSON)');
  await closeSettings();

  await hand.press(button('Save version'));
  await page.getByText('Version 1 is saved.').waitFor();
  await look('built');
}

export async function checkEditor({
  browser,
  name,
  url,
  runtimeUrl,
  check,
  watch,
  audit,
  SCREENS,
  useWideFont,
  shots,
}) {
  const save = (page, what, fullPage = false) =>
    shots ? page.screenshot({ fullPage, path: join(shots, `${name}-${what}.png`) }) : undefined;
  const open = async (options = {}) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, ...options });
    context.setDefaultTimeout(8000);
    const page = watch(await context.newPage());
    await page.goto(`${url}#/workspace`);
    await page.getByText('No workflows yet').waitFor();
    return { context, page };
  };

  for (const [screen, by] of [
    ['iphone', 'touch'],
    ['iphone-small', 'touch'],
    ['ipad-landscape', 'touch'],
    ['iphone', 'keyboard'],
    ['ipad-landscape', 'keyboard'],
  ])
    await check(`five kinds of step from nothing, by ${by} alone, on ${screen}`, async () => {
      const { context, page } = await open({ viewport: SCREENS[screen], hasTouch: by === 'touch' });
      const problems = [];
      const look = async (what) => {
        problems.push(...(await page.evaluate(audit)).problems.map((p) => `${what}: ${p}`));
        if (by === 'touch') await save(page, `editor-${screen}-${what}`);
      };
      try {
        await buildFive(page, by === 'touch' ? byTouch() : byKeyboard(page, name), look);
      } catch (error) {
        await save(page, `editor-${screen}-${by}-failed`);
        throw error;
      }
      const { drafts, versions } = await definitions(page);
      const types = versions[0].nodes.map((n) => n.type).toSorted();
      if (JSON.stringify(types) !== JSON.stringify(FIVE)) problems.push(`saved ${types}`);
      if (versions.length !== 1 || drafts.length !== 1) problems.push('not one draft and version');
      await context.close();
      return problems;
    });

  /** Runs a definition on the app's runtime, with a service that Playwright plays. */
  const runOnEngine = async (workflow) => {
    const context = await browser.newContext();
    await context.route('https://prices.test/**', (r) =>
      r.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '[{"price":42}]',
      }),
    );
    const page = watch(await context.newPage());
    await page.goto(runtimeUrl);
    await page.waitForFunction(() => window.nexusTest);
    const ended = await page.evaluate(async (wf) => {
      const rt = await window.nexusTest.openAppRuntime();
      const { runId } = await rt.engine.submit({ workflow: wf, submissionId: 'one' });
      const { state } = await rt.engine.execute(runId);
      const files = (await rt.store.listFiles()).map((f) => ({
        name: f.filename,
        text: new window.TextDecoder().decode(f.bytes),
      }));
      return { state, files };
    }, workflow);
    await context.close();
    return ended;
  };
  const expectRun = (ended, name, content) => {
    const good =
      ended.state === 'succeeded' &&
      ended.files.length === 1 &&
      ended.files[0].name === name &&
      JSON.stringify(JSON.parse(ended.files[0].text)) === JSON.stringify(content);
    return good ? [] : [JSON.stringify(ended)];
  };

  await check('the workflow the editor saves runs on the engine as it is', async () => {
    const { context, page } = await open({ viewport: SCREENS['ipad-landscape'], hasTouch: true });
    await buildFive(page, byTouch());
    const { versions } = await definitions(page);
    await context.close();
    return expectRun(await runOnEngine(versions[0]), 'prices.json', { prices: [{ price: 42 }] });
  });

  const button = (page, label) => page.getByRole('button', { name: label, exact: true });
  const addSample = async (page) => {
    await button(page, 'Start from the sample').click();
    await page.getByRole('heading', { level: 1, name: 'Budget check' }).waitFor();
  };

  await check('the sample saves, and runs both ways without internet', async () => {
    const { context, page } = await open({ viewport: SCREENS.iphone });
    await addSample(page);
    await button(page, 'Save version').click();
    await page.getByText('Version 1 is saved.').waitFor();
    const { versions } = await definitions(page);
    await context.close();
    const [sample] = versions;
    const over = JSON.parse(JSON.stringify(sample));
    over.nodes[0].config.sampleInput.spent = 120;
    const file = 'budget-groceries.json';
    const note = (spent, message) => ({ item: 'groceries', spent, message });
    return [
      ...expectRun(await runOnEngine(sample), file, note(84, 'Within budget.')),
      ...expectRun(await runOnEngine(over), file, note(120, 'Over budget.')),
    ];
  });

  await check('rename, duplicate and delete, and the versions count up', async () => {
    const { context, page } = await open({ viewport: SCREENS.iphone });
    const problems = [];
    await addSample(page);
    await button(page, 'Save version').click();
    await page.getByText('Version 1 is saved.').waitFor();
    if (!(await button(page, 'Save version').isDisabled()))
      problems.push('an unchanged workflow could be saved again');
    await button(page, 'Rename').click();
    await page.getByLabel('Name', { exact: true }).fill('Food budget');
    await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('heading', { level: 1, name: 'Food budget' }).waitFor();
    await button(page, 'Save version').click();
    await page.getByText('Version 2 is saved.').waitFor();
    await page.getByRole('link', { name: 'Workspace' }).first().click();
    await button(page, 'More for Food budget').click();
    await button(page, 'Duplicate').click();
    await button(page, 'More for Food budget copy').click();
    await button(page, 'Rename').click();
    await page.getByLabel('Name', { exact: true }).fill('Second');
    await button(page, 'Rename').click();
    await button(page, 'More for Second').waitFor();
    let now = await definitions(page);
    if (now.versions.map((v) => v.version).join() !== '1,2') problems.push('not versions 1 and 2');
    if (new Set(now.drafts.map((d) => d.id)).size !== 2) problems.push('the copy has no own ID');
    await button(page, 'More for Food budget').click();
    await button(page, 'Delete').click();
    await button(page, 'Delete workflow').click();
    await button(page, 'More for Food budget').waitFor({ state: 'detached' });
    now = await definitions(page);
    if (now.versions.length || now.drafts.length !== 1 || now.drafts[0].name !== 'Second')
      problems.push(`left after deleting: ${JSON.stringify(now).slice(0, 200)}`);
    await context.close();
    return problems;
  });

  await check('closing the app mid-edit loses at most the last change', async () => {
    const { context, page } = await open({ viewport: SCREENS['ipad-landscape'] });
    await addSample(page);
    await page.locator('[data-step=start]').click();
    const notes = page.getByLabel('Notes', { exact: true });
    await notes.click();
    const problems = [];
    const text = 'closed while typing';
    await page.keyboard.type(text, { delay: 40 }); // Faster than anyone types.
    await page.close(); // Without a word to the page, as when the system stops the app.
    const again = watch(await context.newPage());
    await again.goto(`${url}#/workspace`);
    await again.getByRole('link', { name: /Budget check/ }).waitFor();
    const kept = (await definitions(again)).drafts[0].nodes[0].notes ?? '';
    if (!text.startsWith(kept) || kept.length < text.length - 1)
      problems.push(`typed "${text}", kept "${kept}"`);
    await context.close();
    return problems;
  });

  await check('undo and redo, from the keys and the buttons', async () => {
    const { context, page } = await open({ viewport: SCREENS['ipad-landscape'] });
    const problems = [];
    await addSample(page);
    await page.locator('[data-step=start]').click();
    const notes = page.getByLabel('Notes', { exact: true });
    await notes.click();
    await page.keyboard.type('Hello');
    await page.keyboard.press('ControlOrMeta+z');
    if ((await notes.inputValue()) !== '') problems.push('typing wasn’t undone as one change');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    if ((await notes.inputValue()) !== 'Hello') problems.push('redo didn’t bring it back');
    await page.locator('[data-step=within_budget]').click();
    await button(page, 'Delete step').click();
    await button(page, 'Delete all 5').click();
    await page.getByText('Within budget? was deleted.').waitFor();
    if ((await page.locator('[data-step]').count()) !== 1) problems.push('steps stayed');
    if (!(await page.locator('[data-step=start]').evaluate((el) => el.matches(':focus'))))
      problems.push('the focus was lost after deleting');
    await button(page, 'Undo').click();
    if ((await page.locator('[data-step]').count()) !== 6) problems.push('undo didn’t restore');
    await context.close();
    return problems;
  });

  await check('says why a workflow can’t be saved or run, before it runs', async () => {
    const { context, page } = await open({ viewport: SCREENS['ipad-landscape'] });
    const problems = [];
    await addSample(page);
    await button(page, 'Add a step after Start').click();
    await page.getByLabel('Search').fill('internet');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /HTTP Request/ })
      .click();
    await page.getByText('One thing to finish').waitFor();
    if (!(await button(page, 'Save version').isDisabled()))
      problems.push('unfinished, yet savable');
    const address = page.getByLabel('Web address', { exact: true });
    await address.fill('http://example.com');
    await page.getByText('This device can’t run it as it is').waitFor();
    if ((await page.getByText('This app can open only https:// addresses.').count()) !== 2)
      problems.push('not said both beside the field and above');
    await address.fill('https://example.com');
    await page.getByText('This device can’t run it as it is').waitFor({ state: 'detached' });
    await context.close();
    return problems;
  });

  await check('a change that can’t be stored says so, and can be tried again', async () => {
    const { context, page } = await open({ viewport: SCREENS.iphone });
    await addSample(page);
    await page.evaluate(() => {
      const { put } = window.IDBObjectStore.prototype;
      window.repair = () => (window.IDBObjectStore.prototype.put = put);
      window.IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'drafts') throw new window.DOMException('Full', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await button(page, 'Rename').click();
    await page.getByLabel('Name', { exact: true }).fill('Kept later');
    await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
    await page.getByText('The last change isn’t kept yet').waitFor();
    await save(page, 'editor-iphone-not-kept');
    const problems = (await page.evaluate(audit)).problems;
    if ((await definitions(page)).drafts[0].name !== 'Budget check') problems.push('it was stored');
    await page.evaluate(() => window.repair());
    await button(page, 'Try again').click();
    await page.getByText('Changes kept').waitFor();
    if ((await definitions(page)).drafts[0].name !== 'Kept later') problems.push('it isn’t stored');
    await context.close();
    return problems;
  });

  await check('a second window shows a workflow but can’t change it, then takes over', async () => {
    const { context, page } = await open({ viewport: SCREENS['ipad-landscape'] });
    await addSample(page);
    const second = watch(await context.newPage());
    await second.goto(page.url());
    await second.getByText('This window can only look').waitFor();
    const problems = [];
    await second.locator('[data-step=start]').click();
    if (await second.getByLabel('Notes', { exact: true }).isEnabled())
      problems.push('the second window could type');
    for (const label of ['Undo', 'Save version', 'Add a step after Start'])
      if (await button(second, label).count()) problems.push(`the second window has ${label}`);
    await page.locator('[data-step=start]').click();
    await page.getByLabel('Notes', { exact: true }).fill('From the first');
    await page.getByText('Changes kept').waitFor();
    await page.close();
    await button(second, 'Save version').waitFor();
    if ((await second.getByLabel('Notes', { exact: true }).inputValue()) !== 'From the first')
      problems.push('it took over with old contents');
    await context.close();
    return problems;
  });

  await check('data from version 0.2.0 stays, and its workflows open', async () => {
    const { context, page } = await open({ viewport: SCREENS.iphone });
    await addSample(page);
    const [definition] = (await definitions(page)).drafts;
    await context.close();
    const old = await browser.newContext({ viewport: SCREENS.iphone });
    const before = await old.newPage();
    await before.route(`${url}blank`, (r) => r.fulfill({ contentType: 'text/html', body: '' }));
    await before.goto(`${url}blank`);
    // The stores exactly as version 0.2.0 made them.
    await before.evaluate(
      (wf) =>
        new Promise((resolve, reject) => {
          const request = window.indexedDB.open('nexus', 1);
          request.onupgradeneeded = () => {
            const db = request.result;
            db.createObjectStore('owner');
            const runs = db.createObjectStore('runs', { keyPath: 'runId' });
            runs.createIndex('submission', 'submissionId', { unique: true });
            runs.createIndex('created', 'created', { unique: true });
            db.createObjectStore('journal', { keyPath: ['runId', 'seq'] });
            db.createObjectStore('rejected', { autoIncrement: true });
            db.createObjectStore('audit', { keyPath: 'seq', autoIncrement: true });
            db.createObjectStore('settings');
            db.createObjectStore('workflows', { keyPath: ['id', 'version'] });
            db.createObjectStore('importedRuns', { keyPath: 'runId' });
            db.createObjectStore('files', { keyPath: 'opId' });
          };
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('workflows', 'readwrite');
            tx.objectStore('workflows').add({
              id: wf.id,
              version: 1,
              definition: JSON.stringify(wf),
              enabled: true,
              source: 'local',
              added: '2026-12-22T00:00:00.000Z',
            });
            tx.oncomplete = () => resolve(db.close());
          };
        }),
      definition,
    );
    watch(before);
    await before.goto(`${url}#/workspace`);
    const problems = [];
    await before.getByRole('link', { name: /Budget check/ }).click();
    await before.getByText('Same as version 1').waitFor();
    if ((await before.locator('[data-step]').count()) !== 6) problems.push('steps are missing');
    await old.close();
    return problems;
  });

  await check(
    'the list, editor, settings and diagram fit every screen, in both themes',
    async () => {
      const problems = [];
      await Promise.all(
        ['light', 'dark'].map(async (colorScheme) => {
          const { context, page } = await open({ viewport: SCREENS.iphone, colorScheme });
          await addSample(page);
          await page.getByText('Changes kept').waitFor();
          const editor = page.url();
          for (const [screen, viewport] of Object.entries(SCREENS)) {
            await page.setViewportSize(viewport);
            const look = async (what) => {
              await save(page, `workflow-${screen}-${colorScheme}-${what}`);
              for (const [how, size] of [
                ['', ''],
                ['wide font', ''],
                ['double text', '200%'],
              ]) {
                if (how) await page.evaluate(useWideFont);
                await page.evaluate(
                  (s) => (window.document.documentElement.style.fontSize = s),
                  size,
                );
                problems.push(
                  ...(await page.evaluate(audit)).problems.map(
                    (p) => `${screen} ${colorScheme} ${how} ${what}: ${p}`,
                  ),
                );
              }
              await page.evaluate(() => window.document.documentElement.removeAttribute('style'));
            };
            await page.goto(`${url}#/workspace`);
            await page.getByRole('link', { name: /Budget check/ }).waitFor();
            await look('list');
            await page.goto(editor);
            await page.locator('[data-step=start]').waitFor();
            await look('steps');
            await page.getByText('Diagram', { exact: true }).click();
            await look('diagram');
            await page.getByText('Steps', { exact: true }).click();
            for (const step of ['start', 'within_budget', 'warning', 'save_warning']) {
              await page.locator(`[data-step=${step}]`).click();
              await page.getByText('Advanced', { exact: true }).click();
              await look(step);
              await page.getByRole('button', { name: /^Close/ }).click();
            }
            await button(page, 'Add a step after Start').click();
            await look('library');
            await page.keyboard.press('Escape');
          }
          await context.close();
        }),
      );
      return problems;
    },
  );
}
