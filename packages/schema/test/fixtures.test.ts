// Workflow spec §15 items 1, 2 and 5: valid, invalid and node fixtures.
import { describe, expect, it } from 'vitest';
import { defaultRegistry, validateWorkflow, type ValidationCode } from '@nexus/schema';
import { loadFixtures } from './helpers.js';

const registry = defaultRegistry();

interface InvalidFixture {
  description: string;
  capabilities?: string[];
  expect: { valid: boolean; problems: { code: ValidationCode; path: string; severity?: string }[] };
  workflow: unknown;
}

const ALL_CODES: ValidationCode[] = [
  'SCHEMA_INVALID',
  'SCHEMA_TOO_NEW',
  'DUPLICATE_ID',
  'UNKNOWN_NODE_TYPE',
  'UNSUPPORTED_TYPE_VERSION',
  'CONFIG_INVALID',
  'TRIGGER_MISSING',
  'TRIGGER_MULTIPLE',
  'EDGE_INVALID',
  'UNKNOWN_PORT',
  'INPUT_MULTIPLE_EDGES',
  'CYCLE',
  'UNREACHABLE_NODE',
  'REFERENCE_INVALID',
  'REFERENCE_NOT_UPSTREAM',
  'UNKNOWN_VARIABLE',
  'SECRET_IN_DEFINITION',
  'FORBIDDEN_HEADER',
  'LIMIT_EXCEEDED',
  'CAPABILITY_MISSING',
  'TEMPLATE_NOT_ALLOWED',
];

describe('valid fixtures (§15 item 1)', () => {
  const fixtures = loadFixtures<Record<string, unknown>>('valid');

  it('include the §3.1 example', () => {
    expect(fixtures.map((f) => f.name)).toContain('spec-3.1-daily-order-summary');
  });

  for (const { name, data } of fixtures) {
    it(`${name} validates with no problems`, () => {
      expect(validateWorkflow(data, registry)).toEqual({ valid: true, problems: [] });
    });

    it(`${name} serializes and loads again unchanged`, () => {
      const again = JSON.parse(JSON.stringify(data)) as unknown;
      expect(again).toEqual(data);
      expect(validateWorkflow(again, registry).valid).toBe(true);
    });
  }

  it('the §3.1 example runs in the worker and in the PWA (stage 3)', () => {
    const [example] = fixtures.filter((f) => f.name === 'spec-3.1-daily-order-summary');
    const worker = ['network.outbound', 'files.write.folder'];
    const pwa = ['network.outbound.cors', 'files.offer.download'];
    expect(validateWorkflow(example!.data, registry, { capabilities: worker }).problems).toEqual(
      [],
    );
    expect(validateWorkflow(example!.data, registry, { capabilities: pwa }).problems).toEqual([]);
  });
});

describe('invalid fixtures (§15 item 2)', () => {
  const fixtures = loadFixtures<InvalidFixture>('invalid');

  it('cover every validation code in §9', () => {
    const covered = new Set(fixtures.flatMap((f) => f.data.expect.problems.map((p) => p.code)));
    expect([...covered].sort()).toEqual([...ALL_CODES].sort());
  });

  for (const { name, data } of fixtures) {
    it(`${name}: ${data.description}`, () => {
      const result = validateWorkflow(
        data.workflow,
        registry,
        data.capabilities ? { capabilities: data.capabilities } : {},
      );
      const got = result.problems.map((p) => ({
        code: p.code,
        path: p.path,
        severity: p.severity,
      }));
      const want = data.expect.problems.map((p) => ({ ...p, severity: p.severity ?? 'error' }));
      expect(got).toEqual(expect.arrayContaining(want));
      expect(got).toHaveLength(want.length);
      expect(result.valid).toBe(data.expect.valid);
      for (const p of result.problems) {
        expect(p.message.length).toBeGreaterThan(0);
        expect(p.hint?.length).toBeGreaterThan(0);
        expect(p.fingerprint).toMatch(/^[A-Z_]+\|/);
      }
    });
  }
});
