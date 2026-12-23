// Opens the built app in real browser engines and checks what Phase 1 promises
// (Gate 3a plan §3): layout, contrast, keyboard, offline, updates, storage and
// the content policy; and what Phase 2 promises, in runtime-checks.mjs. The app is served from this machine only.
//
// Usage: node apps/pwa/scripts/check.mjs [--browsers chromium,webkit] [--shots folder]
// Run `pnpm run build` first. This builds the app and the component gallery.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { chromium, webkit } from 'playwright';
import { build } from 'vite';
import { checkEditor } from './editor-checks.mjs';
import { checkRuns } from './run-checks.mjs';
import { checkData } from './data-checks.mjs';
import { checkRuntime } from './runtime-checks.mjs';
import { here, serve } from './serve.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const browsers = option('browsers', 'chromium,webkit').split(',').filter(Boolean);
const shots = option('shots');
/** Run only the checks whose name contains this. For work on one of them; CI runs all. */
const only = option('only', '');
if (shots) await mkdir(shots, { recursive: true });

const configFile = join(here, 'vite.config.ts');
await build({ configFile, logLevel: 'error' });
await build({ configFile, mode: 'gallery', logLevel: 'error' });

const SCREENS = {
  iphone: { width: 390, height: 844 },
  'iphone-small': { width: 320, height: 568 },
  'ipad-portrait': { width: 834, height: 1194 },
  'ipad-landscape': { width: 1194, height: 834 },
  'ipad-large': { width: 1366, height: 1024 },
};
const AREAS = ['home', 'workspace', 'executions', 'ai', 'integrations', 'settings'];

/** A font wider than Apple's: the app uses the device's own font, whatever it is. */
const useWideFont = () =>
  document.documentElement.style.setProperty('--font', "'DejaVu Sans', Verdana, sans-serif");

/** In the page: text below WCAG AA, controls below 44 points, content wider than the screen. */
function audit() {
  const parse = (c) => {
    const [r, g, b, a = 1] = c.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const behind = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c[3] === 1) return c;
    }
    return [255, 255, 255, 1];
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible';
  };
  const problems = [];
  let texts = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own || el.matches('input:not([type=checkbox]):not([type=radio]), select, textarea')) {
      texts++;
      const [a, b] = [lum(parse(getComputedStyle(el).color)), lum(behind(el))].sort(
        (x, y) => y - x,
      );
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 4.5)
        problems.push(`contrast ${ratio.toFixed(2)}: ${el.textContent.slice(0, 40)}`);
    }
  }
  for (const el of document.querySelectorAll('a, button, input, select, textarea, summary')) {
    if (!visible(el)) continue;
    const box = (el.closest('label') ?? el).getBoundingClientRect();
    if (box.width < 44 || box.height < 44)
      problems.push(
        `target ${Math.round(box.width)}x${Math.round(box.height)}: ${el.textContent || el.getAttribute('aria-label')}`,
      );
    if (!el.closest('label') && !el.labels?.length && !el.textContent && !el.ariaLabel)
      problems.push(`no name: ${el.outerHTML.slice(0, 60)}`);
  }
  if (document.documentElement.scrollWidth > innerWidth) {
    const wide = [...document.querySelectorAll('main *')].filter(
      (el) => el.getBoundingClientRect().right > innerWidth && !el.closest('.diagram-inner'),
    );
    // Or only something inside a control reaches out, which no box shows.
    const inside = [...document.querySelectorAll('main *')].filter(
      (el) => el.scrollWidth > el.clientWidth && el.clientWidth > 0,
    );
    problems.push(
      `content is ${document.documentElement.scrollWidth} wide on ${innerWidth}: ${(wide.at(-1) ?? inside.at(-1))?.outerHTML.slice(0, 90)}`,
    );
  }
  // Nothing in the navigation may be cut off or overlap its neighbour.
  for (const el of document.querySelectorAll('.nav-item'))
    if (visible(el) && el.scrollWidth > el.clientWidth + 1)
      problems.push(`cut off: ${el.textContent}`);
  return { problems, texts };
}

async function checkBrowser(name) {
  const results = [];
  const check = async (label, fn) => {
    if (!only.split('|').some((part) => label.includes(part))) return;
    try {
      const problems = (await fn()) ?? [];
      results.push([label, problems]);
    } catch (error) {
      results.push([
        label,
        [
          String(error?.message ?? error)
            .split('\n')
            .slice(0, 5)
            .join(' | '),
        ],
      ]);
    }
  };
  const browser = await { chromium, webkit }[name].launch();
  const app = await serve('dist');
  const gallery = await serve('dist-gallery');
  const complaints = [];
  const watch = (page) => {
    page.on('console', (m) => m.type() === 'error' && complaints.push(m.text()));
    page.on('pageerror', (e) => complaints.push(e.message));
    return page;
  };

  await check('every area fits every screen, in both themes', async () => {
    const problems = [];
    for (const colorScheme of ['light', 'dark'])
      for (const [screen, viewport] of Object.entries(SCREENS)) {
        const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor: 2 });
        const page = watch(await context.newPage());
        for (const area of AREAS) {
          await page.goto(`${app.url}#/${area}`);
          await page.waitForSelector('h1');
          const found = await page.evaluate(audit);
          if (found.texts < 5) problems.push(`${area}: only ${found.texts} texts seen`);
          problems.push(...found.problems.map((p) => `${screen} ${colorScheme} ${area}: ${p}`));
          const shot =
            shots &&
            screen !== 'iphone-small' &&
            join(shots, `${name}-${screen}-${colorScheme}-${area}.png`);
          if (shot) await page.screenshot({ path: shot });
          await page.evaluate(useWideFont);
          problems.push(
            ...(await page.evaluate(audit)).problems.map(
              (p) => `${screen} wide font ${area}: ${p}`,
            ),
          );
          await page.evaluate(() => document.documentElement.removeAttribute('style'));
        }
        await context.close();
      }
    return problems;
  });

  await check('every component in every state, in both themes', async () => {
    const problems = [];
    for (const colorScheme of ['light', 'dark'])
      for (const screen of ['iphone', 'ipad-portrait']) {
        const context = await browser.newContext({
          viewport: SCREENS[screen],
          colorScheme,
          deviceScaleFactor: 2,
        });
        const page = watch(await context.newPage());
        await page.goto(`${gallery.url}gallery.html`);
        await page.waitForSelector('h1');
        const save = (what, fullPage) =>
          shots &&
          page.screenshot({
            fullPage,
            path: join(shots, `${name}-gallery-${screen}-${colorScheme}-${what}.png`),
          });
        problems.push(...(await page.evaluate(audit)).problems);
        await save('all', true);
        await page.getByRole('button', { name: 'Create workflow' }).click();
        problems.push(...(await page.evaluate(audit)).problems);
        await save('dialog', false);
        await context.close();
      }
    return problems;
  });

  await check('text at twice the size still fits an iPhone', async () => {
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    const page = watch(await context.newPage());
    const problems = [];
    for (const area of AREAS) {
      await page.goto(`${app.url}#/${area}`);
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.evaluate(useWideFont);
      await page.waitForSelector('h1');
      problems.push(...(await page.evaluate(audit)).problems.map((p) => `${area}: ${p}`));
    }
    await context.close();
    return problems;
  });

  await check('navigation by keyboard', async () => {
    const context = await browser.newContext({ viewport: SCREENS['ipad-landscape'] });
    const page = watch(await context.newPage());
    await page.goto(app.url);
    const problems = [];
    // Safari reaches links with Option-Tab.
    const tab = name === 'webkit' ? 'Alt+Tab' : 'Tab';
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(tab);
      seen.add(await page.evaluate(() => document.activeElement?.textContent));
    }
    for (const n of ['Home', 'Workspace', 'Executions', 'AI', 'Integrations', 'Settings'])
      if (!seen.has(n)) problems.push(`Tab never reached ${n}`);
    const title = () => page.locator('h1').textContent();
    await page.getByRole('link', { name: 'Executions' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.tagName === 'H1');
    if ((await title()) !== 'Executions') problems.push('Enter did not open Executions');
    for (const [i, n] of [
      'Home',
      'Workspace',
      'Executions',
      'AI',
      'Integrations',
      'Settings',
    ].entries()) {
      await page.keyboard.press(`Alt+Digit${i + 1}`);
      await page.waitForFunction((t) => document.querySelector('h1').textContent === t, n);
    }
    // Settings is open: change the theme with the arrow keys.
    await page.getByRole('radio', { name: 'Automatic' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark')
      problems.push('the arrow keys did not choose Dark');
    await page.reload();
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark')
      problems.push('the theme was not remembered');
    await context.close();
    return problems;
  });

  await check('the More sheet: opens, closes on Escape, returns focus', async () => {
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    const page = watch(await context.newPage());
    await page.goto(app.url);
    const problems = [];
    const more = page.getByRole('button', { name: 'More' });
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: 'More' }).waitFor();
    if (shots) await page.screenshot({ path: join(shots, `${name}-iphone-more.png`) });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    if (!(await more.evaluate((el) => el === document.activeElement)))
      problems.push('focus did not return to More');
    await more.click();
    await page.getByRole('dialog').getByRole('link', { name: 'Integrations' }).click();
    await page.getByRole('heading', { level: 1, name: 'Integrations' }).waitFor();
    if (await page.getByRole('dialog').isVisible()) problems.push('the sheet stayed open');
    await context.close();
    return problems;
  });

  await check('opens offline, and an update waits until the app is closed', async () => {
    const problems = [];
    let site = await serve('dist');
    const { port } = site;
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    let page = watch(await context.newPage());
    await page.goto(site.url);
    await page
      .getByRole('listitem')
      .filter({ hasText: 'without internet' })
      .getByText('Ready', { exact: true })
      .waitFor();
    const keys = () => page.evaluate(() => caches.keys());
    const [first] = await keys();

    await site.stop(); // The network is really gone, not simulated.
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor();
    await page.close();
    page = watch(await context.newPage());
    await page.goto(`${site.url}#/settings`);
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();

    // Publish a new version while the app is open.
    site = await serve('dist', port);
    const old = first.replace('nexus-app-', '');
    site.state.patch = (path, body) =>
      path === '/sw.js' ? body.toString().replace(old, 'newversion') : body;
    await page.reload();
    await page.getByText('A new version is ready').waitFor();
    await page.reload();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    if (!(await keys()).includes(first)) problems.push('the open version was replaced');
    await page.close();
    page = watch(await context.newPage());
    await page.goto(site.url);
    await page.waitForFunction(
      async () => (await caches.keys()).join() === 'nexus-app-newversion',
      undefined,
      { timeout: 10_000 },
    );
    await context.close();
    await site.stop();
    return problems;
  });

  await check('a new app holds no user data', async () => {
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    const page = watch(await context.newPage());
    await page.goto(app.url);
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Saves on' })
      .getByText('Ready', { exact: true })
      .waitFor();
    await page.goto(`${app.url}#/settings`);
    await page.getByText('Dark', { exact: true }).click();
    const kept = await page.evaluate(async () => ({
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      databases: (await indexedDB.databases()).map((d) => d.name),
      cookies: document.cookie,
      records: await new Promise((resolve) => {
        const open = indexedDB.open('nexus');
        open.onsuccess = () => {
          const names = [...open.result.objectStoreNames].filter((n) => n !== 'owner');
          const tx = open.result.transaction(names);
          let records = 0;
          for (const n of names)
            tx.objectStore(n).count().onsuccess = (e) => (records += e.target.result);
          tx.oncomplete = () => {
            open.result.close();
            resolve(records);
          };
        };
      }),
    }));
    await context.close();
    const expected = {
      local: ['nexus.theme'],
      session: [],
      databases: ['nexus'],
      cookies: '',
      records: 0,
    };
    return JSON.stringify(kept) === JSON.stringify(expected) ? [] : [JSON.stringify(kept)];
  });

  await check('a second window only looks, and takes over when the first closes', async () => {
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    const first = watch(await context.newPage());
    await first.goto(app.url);
    const saves = (p) => p.getByRole('listitem').filter({ hasText: 'Saves on' });
    await saves(first).getByText('Ready', { exact: true }).waitFor();
    const second = watch(await context.newPage());
    await second.goto(app.url);
    await second.getByText('NEXUS is running in another window').waitFor();
    if (shots) await second.screenshot({ path: join(shots, `${name}-second-window.png`) });
    await first.close();
    await saves(second).getByText('Ready', { exact: true }).waitFor();
    await context.close();
  });

  await check('the device check runs and reports, in the app', async () => {
    const context = await browser.newContext({ viewport: SCREENS.iphone });
    const page = watch(await context.newPage());
    await page.goto(`${app.url}#/settings`);
    await page.getByRole('button', { name: 'Check this device' }).click();
    await page.getByText(/All checks passed|checks failed/).waitFor({ timeout: 60_000 });
    if (shots)
      await page.screenshot({ fullPage: true, path: join(shots, `${name}-device-check.png`) });
    const problems = (await page.evaluate(audit)).problems;
    if (!(await page.getByText('All checks passed').isVisible()))
      problems.push(await page.locator('main').innerText());
    await context.close();
    return problems;
  });

  await check('the policy blocks inline scripts and other sites', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    let outside = 0;
    await context.route('https://elsewhere.test/**', (r) => {
      outside++;
      return r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.ran = 1' });
    });
    await page.goto(app.url);
    const ran = await page.evaluate(async () => {
      const inline = document.createElement('script');
      inline.textContent = 'window.ran = 1';
      document.head.append(inline);
      const remote = document.createElement('script');
      remote.src = 'https://elsewhere.test/x.js';
      await new Promise((r) => {
        remote.onload = remote.onerror = r;
        document.head.append(remote);
      });
      return window.ran;
    });
    await context.close();
    return [...(ran ? ['a blocked script ran'] : []), ...(outside ? ['a request left'] : [])];
  });

  await checkEditor({
    browser,
    name,
    url: app.url,
    runtimeUrl: `${gallery.url}runtime.html`,
    check,
    watch,
    audit,
    SCREENS,
    useWideFont,
    shots,
  });

  await checkRuns({
    browser,
    name,
    url: app.url,
    check,
    watch,
    audit,
    SCREENS,
    useWideFont,
    shots,
  });

  await checkData({
    browser,
    name,
    url: app.url,
    check,
    watch,
    audit,
    SCREENS,
    useWideFont,
    shots,
  });

  await checkRuntime({ browser, name, url: `${gallery.url}runtime.html`, check, watch });

  await check('no errors in the console', async () => [...new Set(complaints)]);

  await app.stop();
  await gallery.stop();
  const version = browser.version();
  await browser.close();
  return { name: `${name} ${version}`, results };
}

let ok = true;
for (const { name, results } of await Promise.all(browsers.map(checkBrowser))) {
  const passed = results.filter(([, p]) => p.length === 0).length;
  console.log(`${name}: ${passed}/${results.length} checks passed`);
  for (const [label, problems] of results) {
    console.log(`  ${problems.length ? 'FAIL' : 'ok  '} ${label}`);
    for (const p of problems.slice(0, 12)) console.log(`         ${p}`);
    if (problems.length) ok = false;
  }
}
process.exit(ok ? 0 : 1); // A failed check may leave a server open.
