import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

export function loadFixtures<T>(kind: 'valid' | 'invalid' | 'hash'): { name: string; data: T }[] {
  return readdirSync(path.join(fixtureDir, kind))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({
      name: f.replace(/\.json$/, ''),
      data: JSON.parse(readFileSync(path.join(fixtureDir, kind, f), 'utf8')) as T,
    }));
}

export function loadValid(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(fixtureDir, 'valid', `${name}.json`), 'utf8')) as Record<
    string,
    unknown
  >;
}
