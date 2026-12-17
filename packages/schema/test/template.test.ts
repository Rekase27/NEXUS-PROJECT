// Workflow spec §7, §15 item 4: template fixtures.
import { describe, expect, it } from 'vitest';
import {
  evaluateTemplate,
  hasTemplate,
  MISSING,
  parseTemplate,
  ReferenceNotFoundError,
  TemplateSyntaxError,
  type TemplateScope,
} from '@nexus/schema';

const scope: TemplateScope = {
  input: {
    body: { count: 3, items: [{ title: 'First' }], 'content-type': 'json' },
    ok: true,
    none: null,
  },
  nodes: {
    start: { day: '2026-12-08' },
    fetch: { headers: { 'content-type': 'application/json' } },
  },
  vars: { apiBase: 'https://api.example.com', list: [1, 2] },
  workflow: { id: 'wf_X', name: 'Daily', version: 3 },
  execution: { id: 'run_1', attemptId: 'att_2', startedAt: '2026-12-17T00:00:00Z' },
};

describe('syntax (§7.1)', () => {
  it('reads every root', () => {
    expect(evaluateTemplate('{{ input.body.count }}', scope)).toBe(3);
    expect(evaluateTemplate('{{ nodes.start.output.day }}', scope)).toBe('2026-12-08');
    expect(evaluateTemplate('{{ vars.apiBase }}', scope)).toBe('https://api.example.com');
    expect(evaluateTemplate('{{ workflow.version }}', scope)).toBe(3);
    expect(evaluateTemplate('{{execution.attemptId}}', scope)).toBe('att_2');
  });

  it('reads .name, ["key"] and [0] paths, with spaces inside the braces', () => {
    expect(evaluateTemplate('{{   input.body.items[0].title   }}', scope)).toBe('First');
    expect(evaluateTemplate('{{ nodes.fetch.output.headers["content-type"] }}', scope)).toBe(
      'application/json',
    );
    expect(evaluateTemplate('{{ input["body"]["content-type"] }}', scope)).toBe('json');
  });

  it('keeps \\{{ as a literal {{', () => {
    expect(hasTemplate('\\{{ not }}')).toBe(false);
    expect(evaluateTemplate('a \\{{ b }} {{ input.ok }}', scope)).toBe('a {{ b }} true');
  });

  it.each([
    ['{{ input.x', 'unterminated'],
    ['{{ }}', 'empty'],
    ['{{ env.HOME }}', 'unknown root'],
    ['{{ input. }}', 'dot without a name'],
    ['{{ input[01] }}', 'leading zero index'],
    ['{{ input[-1] }}', 'negative index'],
    ['{{ input.a b }}', 'stray text'],
    ['{{ nodes.start.day }}', 'nodes without output'],
    ['{{ vars }}', 'vars without a name'],
    ['{{ workflow.owner }}', 'unknown workflow field'],
    ['{{ execution.id.x }}', 'path after an execution field'],
    ['{{ input.toString() }}', 'a function call'],
    ['{{ input.a + 1 }}', 'an operator'],
  ])('refuses %s (%s)', (text) => {
    expect(() => parseTemplate(text)).toThrow(TemplateSyntaxError);
  });

  it('limits references per string to 50 and path depth to 32', () => {
    expect(() => parseTemplate('{{ input }}'.repeat(50))).not.toThrow();
    expect(() => parseTemplate('{{ input }}'.repeat(51))).toThrow(/More than 50/);
    expect(() => parseTemplate(`{{ input${'.a'.repeat(32)} }}`)).not.toThrow();
    expect(() => parseTemplate(`{{ input${'.a'.repeat(33)} }}`)).toThrow(/deeper than 32/);
  });
});

describe('evaluation (§7.2)', () => {
  it('a single reference keeps its type', () => {
    expect(evaluateTemplate('{{ input.body }}', scope)).toEqual(
      scope.input && (scope.input as { body: unknown }).body,
    );
    expect(evaluateTemplate('{{ input.ok }}', scope)).toBe(true);
    expect(evaluateTemplate('{{ input.none }}', scope)).toBeNull();
    expect(evaluateTemplate('{{ vars.list }}', scope)).toEqual([1, 2]);
  });

  it('mixed text becomes a string, with non-strings as compact JSON', () => {
    expect(evaluateTemplate('Total: {{ input.body.count }}', scope)).toBe('Total: 3');
    expect(evaluateTemplate('{{ vars.apiBase }}/orders', scope)).toBe(
      'https://api.example.com/orders',
    );
    expect(evaluateTemplate('n={{ input.none }} l={{ vars.list }}', scope)).toBe('n=null l=[1,2]');
    expect(evaluateTemplate('{{ input.ok }}{{ input.ok }}', scope)).toBe('truetrue');
    expect(evaluateTemplate('plain text', scope)).toBe('plain text');
  });

  it('a missing path raises REFERENCE_NOT_FOUND naming the missing part (§7.4)', () => {
    expect(() => evaluateTemplate('{{ input.body.nope }}', scope)).toThrow(ReferenceNotFoundError);
    try {
      evaluateTemplate('x {{ input.body.items[5].title }}', scope);
    } catch (error) {
      expect(error).toMatchObject({ code: 'REFERENCE_NOT_FOUND', missing: '["body"]["items"][5]' });
    }
    expect(() => evaluateTemplate('{{ vars.nope }}', scope)).toThrow(ReferenceNotFoundError);
    expect(() => evaluateTemplate('{{ nodes.other.output }}', scope)).toThrow(
      ReferenceNotFoundError,
    );
    expect(() => evaluateTemplate('{{ input.body.count.x }}', scope)).toThrow(
      ReferenceNotFoundError,
    );
    expect(() => evaluateTemplate('{{ input.toString }}', scope)).toThrow(ReferenceNotFoundError);
  });

  it('Condition can treat a missing value as missing (§6.3)', () => {
    expect(evaluateTemplate('{{ input.nope }}', scope, { missingAsMarker: true })).toBe(MISSING);
    expect(evaluateTemplate('a {{ input.nope }}', scope, { missingAsMarker: true })).toBe(MISSING);
  });
});
