// Workflow spec §10 and §8 limits.
import { describe, expect, it } from 'vitest';
import { defaultRegistry, LIMITS, validateWorkflow } from '@nexus/schema';
import { loadValid } from './helpers.js';

const registry = defaultRegistry();

function chain(count: number): Record<string, unknown> {
  const doc = loadValid('trigger-only');
  const nodes = doc['nodes'] as unknown[];
  const edges = doc['edges'] as unknown[];
  for (let i = 1; i < count; i++) {
    nodes.push({
      id: `n${i}`,
      type: 'core.transform-json',
      typeVersion: 1,
      name: `N${i}`,
      config: { operation: 'build', template: {} },
    });
    edges.push({
      id: `e${i}`,
      from: { node: i === 1 ? 'start' : `n${i - 1}`, port: 'main' },
      to: { node: `n${i}`, port: 'main' },
    });
  }
  return doc;
}

const codesAt = (doc: unknown): string[] =>
  validateWorkflow(doc, registry).problems.map((p) => `${p.code} ${p.path}`);

describe('limits', () => {
  it('allows 100 nodes and refuses 101', () => {
    expect(codesAt(chain(LIMITS.nodes))).toEqual([]);
    expect(codesAt(chain(LIMITS.nodes + 1))).toEqual(['LIMIT_EXCEEDED /nodes']);
  });

  it('refuses more than 200 edges', () => {
    const doc = chain(2);
    const edges = doc['edges'] as Record<string, unknown>[];
    for (let i = 0; i < LIMITS.edges; i++) edges.push({ ...edges[0]!, id: `x${i}` });
    expect(codesAt(doc)).toContain('LIMIT_EXCEEDED /edges');
  });

  it('refuses a config over 64 KiB and a document over 1 MiB', () => {
    const doc = chain(2);
    const node = (doc['nodes'] as Record<string, Record<string, unknown>>[])[1]!;
    node['config']!['template'] = { big: 'x'.repeat(LIMITS.configBytes) };
    expect(codesAt(doc)).toEqual(['LIMIT_EXCEEDED /nodes/1/config']);
    doc['description'] = 'y';
    (doc['nodes'] as unknown[]).push(
      ...Array.from({ length: 17 }, (_, i) => ({
        id: `big${i}`,
        type: 'core.transform-json',
        typeVersion: 1,
        name: 'B',
        config: { operation: 'build', template: 'z'.repeat(63 * 1024) },
      })),
    );
    expect(codesAt(doc)).toContain('LIMIT_EXCEEDED ');
  });

  it('refuses more than 50 variables or 64 KiB of them', () => {
    const doc = loadValid('trigger-only');
    doc['variables'] = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`v${i}`, i]));
    expect(codesAt(doc)).toEqual(['LIMIT_EXCEEDED /variables']);
    doc['variables'] = { big: 'x'.repeat(LIMITS.variablesBytes) };
    expect(codesAt(doc)).toEqual(['LIMIT_EXCEEDED /variables']);
  });

  it('refuses a per-node time limit above the node type’s maximum', () => {
    const doc = chain(2);
    (doc['nodes'] as Record<string, unknown>[])[1]!['settings'] = { timeoutMs: 30001 };
    expect(codesAt(doc)).toEqual(['LIMIT_EXCEEDED /nodes/1/settings/timeoutMs']);
  });
});
