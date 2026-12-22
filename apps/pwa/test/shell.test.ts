// The app must not describe steps the engine doesn't have.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultRegistry } from '@nexus/schema';
import { describe, expect, it } from 'vitest';

const read = (f: string) =>
  readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');

describe('the app shell', () => {
  it('shows exactly the five steps the engine has (T3)', () => {
    const shown = [...read('src/workflows/steps.ts').matchAll(/type: '(core\.[\w-]+)'/g)].map(
      (m) => m[1],
    );
    const engine = defaultRegistry()
      .list()
      .map((n) => n.manifest.type)
      .toSorted();
    expect(shown.toSorted()).toEqual(engine);
  });

  it('asks for nothing from another site', () => {
    for (const f of ['index.html', 'public/manifest.webmanifest', 'public/theme.js'])
      expect(read(f)).not.toMatch(/https?:\/\//);
  });
});
