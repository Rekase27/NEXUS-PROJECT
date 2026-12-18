// Runs the run fixtures in real browser engines (Gate 2 plan, Phase 3, proofs
// 1 and 6; OQ-T1: Chromium and WebKit) and checks that each gives the same
// results as Node, digest for digest. Since Phase 4 it also runs the storage
// conformance suite and the interruption matrix (G1-4) on the in-memory store.
//
// The built packages are served to the page by Playwright's request routing on
// a made-up https origin, so the page is a secure context (crypto.subtle) and
// nothing listens on a port. Nothing leaves the machine.
//
// Usage: node packages/testing/scripts/browser-conformance.mjs [--browsers chromium,webkit] [--out file.json]
// Run `pnpm run build` first.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { chromium, firefox, webkit } from 'playwright';
import { createMemoryStore } from '@nexus/engine';
import { runConformance, runFaultMatrix, runStorageConformance } from '@nexus/testing';
import { buildPackage } from '@nexus/storage';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const ORIGIN = 'https://nexus-conformance.test';
const PACKAGES = ['schema', 'engine', 'nodes', 'storage', 'testing'];
const ENGINES = { chromium, webkit, firefox };

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const browsers = option('browsers', 'chromium,webkit').split(',').filter(Boolean);
const out = option('out', undefined);

const importMap = {
  imports: Object.fromEntries(PACKAGES.map((p) => [`@nexus/${p}`, `/packages/${p}/dist/index.js`])),
};
const PAGE = `<!doctype html><meta charset="utf-8"><title>NEXUS conformance</title>
<script type="importmap">${JSON.stringify(importMap)}</script>
<script type="module">window.nexusReady = import('@nexus/testing');</script>`;
const TYPES = { '.js': 'text/javascript', '.map': 'application/json', '.json': 'application/json' };

async function serve(route) {
  const url = new URL(route.request().url());
  if (url.pathname === '/')
    return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
  // Only files inside the packages' dist folders are served.
  const file = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  const allowed = PACKAGES.some((p) => file.startsWith(join(ROOT, 'packages', p, 'dist') + sep));
  if (!allowed) return route.fulfill({ status: 404, body: 'not served' });
  try {
    return route.fulfill({
      status: 200,
      contentType: TYPES[extname(file)] ?? 'application/octet-stream',
      body: await readFile(file),
    });
  } catch {
    return route.fulfill({ status: 404, body: 'not found' });
  }
}

// Workflow spec §15 item 7, browser side: the definition hash of each hash
// fixture must match the value a separate implementation computed.
const FIXTURES = join(ROOT, 'packages/schema/test/fixtures');
const hashCases = [];
for (const file of (await readdir(join(FIXTURES, 'hash'))).sort()) {
  const expected = JSON.parse(await readFile(join(FIXTURES, 'hash', file), 'utf8'));
  const doc = JSON.parse(
    await readFile(join(FIXTURES, 'valid', `${expected.document}.json`), 'utf8'),
  );
  hashCases.push({ name: expected.document, doc, hash: expected.hash });
}

/** The matrix and storage suite, reduced to what must match across runtimes. */
const recoveryOf = (matrix, storage) => ({
  cases: matrix.length,
  passed: matrix.filter((r) => r.pass).length,
  results: matrix.map((r) => [
    r.name,
    r.pass,
    r.finalState,
    r.posts,
    r.attempts,
    r.decisions.join(','),
  ]),
  storage: storage.map((c) => [c.name, c.pass]),
});
const nodeRecovery = recoveryOf(
  await runFaultMatrix({
    name: 'memory',
    open: async () => createMemoryStore(),
    restart: async (s) => s,
  }),
  await runStorageConformance({ name: 'memory', open: async () => createMemoryStore() }),
);
// The export package (D-073) is platform-neutral: the same content must give
// the same bytes, and each side must read the other's package.
const PACKAGE_CONTENT = {
  workflows: [],
  runs: [{ runId: 'run_pkg', events: [{ type: 'run.created', note: 'é ✓ "quoted"' }] }],
};
const PACKAGE_META = { packageId: 'pkg_conformance', createdAt: '2026-12-18T00:00:00.000Z' };
const nodePackage = await buildPackage(PACKAGE_CONTENT, PACKAGE_META);
const node = await runConformance(`node ${process.version}`);
const report = {
  node: { runtime: node.runtime, total: node.total, passed: node.passed, digest: node.digest },
  browsers: [],
};
let ok =
  node.failed === 0 &&
  nodeRecovery.passed === nodeRecovery.cases &&
  nodeRecovery.storage.every(([, pass]) => pass);
console.log(`${node.runtime}: ${node.passed}/${node.total} passed, ${node.digest}`);
console.log(`  interruption matrix: ${nodeRecovery.passed}/${nodeRecovery.cases} cases passed`);

for (const name of browsers) {
  const engine = ENGINES[name];
  if (!engine) throw new Error(`Unknown browser ${name}.`);
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // Any request off the made-up origin is refused: the run is fully offline.
    await page.route('**/*', (route) =>
      route.request().url().startsWith(ORIGIN) ? serve(route) : route.abort(),
    );
    await page.goto(`${ORIGIN}/`);
    const summary = await page.evaluate(async (runtime) => {
      const testing = await globalThis.nexusReady;
      return testing.runConformance(runtime);
    }, `${name} ${browser.version()}`);
    const recovery = await page.evaluate(async () => {
      const testing = await globalThis.nexusReady;
      const engine = await import('@nexus/engine');
      const matrix = await testing.runFaultMatrix({
        name: 'memory',
        open: async () => engine.createMemoryStore(),
        restart: async (s) => s,
      });
      const storage = await testing.runStorageConformance({
        name: 'memory',
        open: async () => engine.createMemoryStore(),
      });
      return {
        cases: matrix.length,
        passed: matrix.filter((r) => r.pass).length,
        results: matrix.map((r) => [
          r.name,
          r.pass,
          r.finalState,
          r.posts,
          r.attempts,
          r.decisions.join(','),
        ]),
        storage: storage.map((c) => [c.name, c.pass]),
        failures: matrix.filter((r) => !r.pass).map((r) => `${r.name}: ${r.failures.join('; ')}`),
      };
    });
    const { failures: recoveryFailures, ...recoverySeen } = recovery;
    const sameRecovery = JSON.stringify(recoverySeen) === JSON.stringify(nodeRecovery);
    if (!sameRecovery || recovery.passed !== recovery.cases) ok = false;
    const hashes = await page.evaluate(async (cases) => {
      const schema = await import('@nexus/schema');
      return Promise.all(
        cases.map(async (c) => ({
          name: c.name,
          hash: await schema.definitionHash(c.doc),
          expected: c.hash,
        })),
      );
    }, hashCases);
    const badHashes = hashes.filter((h) => h.hash !== h.expected);
    const pkg = await page.evaluate(
      async ({ content, meta, text }) => {
        const storage = await import('@nexus/storage');
        const built = await storage.buildPackage(content, meta);
        const read = await storage.readPackage(text);
        const damaged = await storage.readPackage(text.replace('run_pkg', 'run_pkx'));
        return {
          same: built === text,
          readOk: read.ok,
          damaged: damaged.ok ? 'read' : damaged.reason,
        };
      },
      { content: PACKAGE_CONTENT, meta: PACKAGE_META, text: nodePackage },
    );
    const packageOk = pkg.same && pkg.readOk && pkg.damaged === 'damaged';
    if (!packageOk) ok = false;
    const same = summary.digest === node.digest;
    if (summary.failed > 0 || !same || errors.length > 0 || badHashes.length > 0) ok = false;
    console.log(
      `${summary.runtime}: ${summary.passed}/${summary.total} passed, ${summary.digest}${same ? ' (same as Node)' : ' (DIFFERENT from Node)'}`,
    );
    for (const r of summary.results.filter((x) => !x.pass))
      console.log(`  FAIL ${r.profile} ${r.name}\n    ${r.failures.join('\n    ')}`);
    console.log(
      `  definition hashes: ${hashes.length - badHashes.length}/${hashes.length} match the separate implementation`,
    );
    for (const h of badHashes)
      console.log(`  HASH MISMATCH ${h.name}: ${h.hash}, expected ${h.expected}`);
    console.log(
      `  interruption matrix: ${recovery.passed}/${recovery.cases} cases passed${sameRecovery ? ' (same as Node)' : ' (DIFFERENT from Node)'}; storage suite ${recovery.storage.filter(([, p]) => p).length}/${recovery.storage.length}`,
    );
    console.log(
      `  export package: ${packageOk ? 'same bytes as Node, reads Node’s package, refuses a damaged one' : `FAILED ${JSON.stringify(pkg)}`}`,
    );
    for (const f of recoveryFailures) console.log(`  FAIL ${f}`);
    for (const e of errors) console.log(`  page error: ${e}`);
    report.browsers.push({
      runtime: summary.runtime,
      total: summary.total,
      passed: summary.passed,
      digest: summary.digest,
      sameAsNode: same,
      hashesMatched: hashes.length - badHashes.length,
      hashes: hashes.length,
      recoveryCases: recovery.cases,
      recoveryPassed: recovery.passed,
      recoverySameAsNode: sameRecovery,
      exportPackage: packageOk,
    });
  } finally {
    await browser.close();
  }
}

if (out) await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(ok ? 'Browser conformance passed.' : 'Browser conformance FAILED.');
process.exitCode = ok ? 0 : 1;
