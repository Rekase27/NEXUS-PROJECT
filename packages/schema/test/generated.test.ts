// The validators are generated at build time so nothing is evaluated as code at
// run time (security spec §15 item 6).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('generated validators', () => {
  it('are up to date with the schemas and manifests', () => {
    expect(() =>
      execFileSync(process.execPath, [path.join(pkg, 'scripts/generate.mjs'), '--check'], {
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });

  it('contain no eval, new Function or require', () => {
    const code = readFileSync(path.join(pkg, 'src/generated/validators.ts'), 'utf8');
    expect(code).not.toMatch(/\beval\s*\(|new\s+Function|\brequire\s*\(/);
  });

  it('nothing in the package source evaluates code', () => {
    for (const file of [
      'canonical',
      'migrate',
      'pointer',
      'problems',
      'registry',
      'requirements',
      'secrets',
      'template',
      'translate',
      'validate',
    ]) {
      const code = readFileSync(path.join(pkg, `src/${file}.ts`), 'utf8');
      expect(code, file).not.toMatch(/\beval\s*\(|new\s+Function/);
    }
  });
});
