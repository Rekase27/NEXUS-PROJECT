// Workflow spec §5 and §15 item 3: the format part of architecture proof 5.
// Execution order and skipped branches are run-time behaviour, tested with the
// engine in Phase 3 against these same fixtures.
import { describe, expect, it } from 'vitest';
import { defaultRegistry, validateWorkflow } from '@nexus/schema';
import { loadFixtures, loadValid } from './helpers.js';

interface Doc {
  nodes: { id: string; type: string }[];
  edges: { id: string; from: { node: string; port: string }; to: { node: string; port: string } }[];
}

const registry = defaultRegistry();

describe('graph fixtures', () => {
  for (const { name, data } of loadFixtures<Doc>('valid')) {
    it(`${name} is a tree rooted at the one trigger (rules 2, 4 and 5)`, () => {
      const [trigger, ...others] = data.nodes.filter((n) => n.type === 'core.manual-trigger');
      expect(trigger).toBeDefined();
      expect(others).toEqual([]);
      for (const n of data.nodes) {
        const incoming = data.edges.filter((e) => e.to.node === n.id).length;
        expect(incoming, n.id).toBe(n === trigger ? 0 : 1);
      }
    });
  }

  it('the fixtures use both Condition branches and an error port', () => {
    const ports = new Set(
      ['spec-3.1-daily-order-summary', 'every-node-and-option'].flatMap((f) =>
        (loadValid(f) as unknown as Doc).edges.map((e) => e.from.port),
      ),
    );
    expect([...ports].sort()).toEqual(['error', 'false', 'main', 'true']);
  });

  it('an output port may feed several nodes (rule 3), and an unused port is allowed', () => {
    const doc = loadValid('spec-3.1-daily-order-summary') as unknown as Doc;
    doc.nodes.push({
      id: 'copy',
      type: 'core.transform-json',
      typeVersion: 1,
      name: 'Copy',
      config: { operation: 'stringify', source: '{{ input }}' },
    } as never);
    doc.edges.push({
      id: 'e6',
      from: { node: 'fetch_orders', port: 'main' },
      to: { node: 'copy', port: 'main' },
    });
    expect(validateWorkflow(doc, registry).problems).toEqual([]);
  });
});
