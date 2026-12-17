// Lint and package-boundary rules (ADR-0003 §1). The boundary rules are
// checked by tests/boundaries.test.ts, which must fail if they stop working.
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const nodeBuiltins = [...new Set(builtinModules.map((m) => m.replace(/^node:/, '')))];

const noApps = {
  group: ['**/apps/**', '@nexus/worker', '@nexus/worker/*'],
  message: 'packages/* may not depend on apps/* (ADR-0003 §1).',
};
const noNode = {
  group: ['node:*', ...nodeBuiltins, ...nodeBuiltins.map((m) => `${m}/*`)],
  message: 'Platform-neutral packages may not import Node-only APIs (ADR-0003 §1).',
};
const platformGlobals = [
  ...['process', 'Buffer', 'require', 'module', '__dirname', '__filename', 'global'].map(
    (name) => ({
      name,
      message: 'Node-only global: not allowed in a platform-neutral package (ADR-0003 §1).',
    }),
  ),
  ...['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB'].map(
    (name) => ({
      name,
      message: 'Browser-only global: not allowed in a platform-neutral package (ADR-0003 §1).',
    }),
  ),
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'docs/**', 'proofs/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['packages/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [noApps] }] },
  },
  {
    files: [
      'packages/schema/**/*.ts',
      'packages/engine/**/*.ts',
      'packages/nodes/**/*.ts',
      'packages/testing/src/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: [noApps, noNode] }],
      'no-restricted-globals': ['error', ...platformGlobals],
    },
  },
  {
    files: ['packages/schema/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            noApps,
            noNode,
            {
              group: ['@nexus/*'],
              message: '@nexus/schema is the base package: it imports no other NEXUS package.',
            },
          ],
        },
      ],
    },
  },
);
