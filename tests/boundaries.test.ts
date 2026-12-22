// Phase 1 acceptance: "a boundary violation fails" (implementation plan §5).
// Each case lints a snippet as if it lived at the given path, using the
// repository's own ESLint configuration.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const eslint = new ESLint({ cwd: root });

async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

const refused: [string, string, string][] = [
  [
    'engine imports node:fs',
    'packages/engine/src/x.ts',
    "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n",
  ],
  [
    'engine imports fs without the node: prefix',
    'packages/engine/src/x.ts',
    "import fs from 'fs';\nexport const x = fs;\n",
  ],
  [
    'schema imports a Node subpath',
    'packages/schema/src/x.ts',
    "import { join } from 'path/posix';\nexport const x = join;\n",
  ],
  [
    'nodes imports node:child_process',
    'packages/nodes/src/x.ts',
    "import { spawn } from 'node:child_process';\nexport const x = spawn;\n",
  ],
  [
    'storage imports the worker app',
    'packages/storage/src/x.ts',
    "import { describe } from '@nexus/worker';\nexport const x = describe;\n",
  ],
  [
    'the storage contract imports node:fs',
    'packages/storage/src/x.ts',
    "import { statfsSync } from 'node:fs';\nexport const x = statfsSync;\n",
  ],
  [
    'testing imports the worker by path',
    'packages/testing/src/x.ts',
    "import { describe } from '../../../apps/worker/src/main.js';\nexport const x = describe;\n",
  ],
  [
    'schema imports another NEXUS package',
    'packages/schema/src/x.ts',
    "import { packageInfo } from '@nexus/engine';\nexport const x = packageInfo;\n",
  ],
  [
    'the app imports node:fs',
    'apps/pwa/src/x.ts',
    "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n",
  ],
  [
    'the app imports the SQLite store',
    'apps/pwa/src/x.ts',
    "import { openSqliteStore } from '@nexus/storage/node';\nexport const x = openSqliteStore;\n",
  ],
  [
    'the app imports the worker by path',
    'apps/pwa/src/x.ts',
    "import { openRuntime } from '../../worker/src/runtime.js';\nexport const x = openRuntime;\n",
  ],
  [
    'the engine imports the app',
    'packages/engine/src/x.ts',
    "import { App } from '@nexus/pwa';\nexport const x = App;\n",
  ],
];
const restrictedGlobals: [string, string, string][] = [
  ['engine reads process.env', 'packages/engine/src/x.ts', 'export const x = process.env;\n'],
  ['engine uses Buffer', 'packages/engine/src/x.ts', "export const x = Buffer.from('a');\n"],
  ['schema uses window', 'packages/schema/src/x.ts', 'export const x = window.location;\n'],
  ['engine uses indexedDB', 'packages/engine/src/x.ts', "export const x = indexedDB.open('a');\n"],
  [
    'the app uses localStorage',
    'apps/pwa/src/x.ts',
    "export const x = localStorage.getItem('a');\n",
  ],
];

describe('package boundaries (ADR-0003 §1)', () => {
  for (const [label, file, code] of refused) {
    it(`refuses: ${label}`, async () => {
      expect(await ruleIds(file, code)).toContain('no-restricted-imports');
    });
  }
  for (const [label, file, code] of restrictedGlobals) {
    it(`refuses: ${label}`, async () => {
      expect(await ruleIds(file, code)).toContain('no-restricted-globals');
    });
  }
  it('refuses content shown as HTML, and text run as code, in the app (security spec §10.2)', async () => {
    for (const code of [
      'export const X = () => <p dangerouslySetInnerHTML={{ __html: "a" }} />;\n',
      'export const x = (e: Element) => { e.innerHTML = "a"; };\n',
      'export const x = new Function("return 1");\n',
    ])
      expect(await ruleIds('apps/pwa/src/x.tsx', code)).toContain('no-restricted-syntax');
  });
  it('allows the worker app to use Node APIs', async () => {
    expect(
      await ruleIds(
        'apps/worker/src/x.ts',
        "import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n",
      ),
    ).toEqual([]);
  });
  it('allows the SQLite adapter, under storage/src/node, to use Node APIs', async () => {
    expect(
      await ruleIds(
        'packages/storage/src/node/x.ts',
        "import { statfsSync } from 'node:fs';\nexport const x = statfsSync;\n",
      ),
    ).toEqual([]);
  });
  it('allows platform-neutral code in the engine', async () => {
    expect(
      await ruleIds(
        'packages/engine/src/x.ts',
        "import type { PackageInfo } from '@nexus/schema';\nexport const x: PackageInfo['phase'] = 3;\n",
      ),
    ).toEqual([]);
  });
});

describe('declared dependencies', () => {
  const pkgs = readdirSync(path.join(root, 'packages'));
  it('has the five packages ADR-0003 names, and the shared data rules (D-087)', () => {
    expect([...pkgs].sort()).toEqual(['data', 'engine', 'nodes', 'schema', 'storage', 'testing']);
  });
  for (const name of pkgs) {
    it(`packages/${name} declares no dependency on an app`, () => {
      const manifest = JSON.parse(
        readFileSync(path.join(root, 'packages', name, 'package.json'), 'utf8'),
      ) as Record<string, Record<string, string> | undefined>;
      const deps = {
        ...manifest.dependencies,
        ...manifest.devDependencies,
        ...manifest.peerDependencies,
      };
      expect(Object.keys(deps).filter((d) => d === '@nexus/worker')).toEqual([]);
    });
  }
});
