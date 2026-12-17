// Workflow spec §11.1, §11.4 and §15 item 6. No real migration exists yet (the
// MVP has schema 1.0 only), so these use test-only migrations.
import { describe, expect, it } from 'vitest';
import {
  defaultRegistry,
  migrateDocument,
  MigrationError,
  parseSchemaVersion,
  schemaSupport,
  upgradeNode,
  validateWorkflow,
} from '@nexus/schema';
import { loadValid } from './helpers.js';

describe('schema versions', () => {
  it('parses major.minor', () => {
    expect(parseSchemaVersion('1.0')).toEqual({ major: 1, minor: 0 });
    for (const bad of ['1', '1.0.0', '01.0', 'v1.0', 1, null])
      expect(parseSchemaVersion(bad)).toBeUndefined();
  });

  it('reads 1.0, refuses newer minors and majors, migrates older majors', () => {
    expect(schemaSupport('1.0')).toBe('supported');
    expect(schemaSupport('1.1')).toBe('too-new');
    expect(schemaSupport('2.0')).toBe('too-new');
    expect(schemaSupport('0.9')).toBe('needs-migration');
    expect(schemaSupport('x')).toBe('unreadable');
    expect(schemaSupport('1.1', { major: 1, minor: 2 })).toBe('supported');
  });
});

describe('document migration (test-only migration 0 to 1)', () => {
  const zeroToOne = (doc: Record<string, unknown>): Record<string, unknown> => {
    const { title, ...rest } = doc;
    return { ...rest, name: title, schemaVersion: '1.0' };
  };

  it('migrates before and after fixtures, without changing the input', () => {
    const after = loadValid('spec-3.1-daily-order-summary');
    const { name, ...rest } = after;
    const before = { ...rest, title: name, schemaVersion: '0.3' };
    const frozen = JSON.stringify(before);
    const result = migrateDocument(before, { 0: zeroToOne });
    expect(result.steps).toEqual(['0 to 1']);
    expect(result.document).toEqual(after);
    expect(JSON.stringify(before)).toBe(frozen);
    expect(validateWorkflow(result.document, defaultRegistry()).valid).toBe(true);
  });

  it('leaves a current document alone and refuses what it cannot migrate', () => {
    const doc = loadValid('trigger-only');
    expect(migrateDocument(doc).steps).toEqual([]);
    expect(() => migrateDocument({ ...doc, schemaVersion: '0.1' })).toThrow(
      /No migration from schema major 0/,
    );
    expect(() => migrateDocument({ ...doc, schemaVersion: '1.5' })).toThrow(MigrationError);
    expect(() => migrateDocument({ ...doc, schemaVersion: '0.1' }, { 0: (d) => d })).toThrow(
      /must produce major 1/,
    );
  });

  it('validation refuses an unmigrated older major instead of guessing', () => {
    const doc = { ...loadValid('trigger-only'), schemaVersion: '0.9' };
    expect(validateWorkflow(doc, defaultRegistry()).problems.map((p) => p.code)).toEqual([
      'SCHEMA_INVALID',
    ]);
  });
});

describe('node upgrade (connector spec §10)', () => {
  const node = { id: 'b', type: 'test.node', typeVersion: 1, name: 'B', config: { a: 1 } };
  const migrations = {
    'test.node@1': (c: Record<string, unknown>) => ({ ...c, b: 2 }),
    'test.node@2': (c: Record<string, unknown>) => ({ value: c }),
  };

  it('steps one version at a time', () => {
    expect(upgradeNode(node, 3, migrations)).toEqual({
      ...node,
      typeVersion: 3,
      config: { value: { a: 1, b: 2 } },
    });
    expect(node.config).toEqual({ a: 1 });
  });

  it('refuses a missing step or a downgrade', () => {
    expect(() => upgradeNode(node, 4, migrations)).toThrow(/from version 3/);
    expect(() => upgradeNode({ ...node, typeVersion: 2 }, 1, migrations)).toThrow(/older/);
  });
});
