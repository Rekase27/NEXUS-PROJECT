// D-073 (OQ-5) and the Handover's failure-diagnosis architecture (EX-01, EX-02).
import { describe, expect, it } from 'vitest';
import { defaultRegistry, validateWorkflow } from '@nexus/schema';
import { loadValid } from './helpers.js';

const registry = defaultRegistry();

function withRetry(maxAttempts: number, nodeIndex = 1): Record<string, unknown> {
  const doc = loadValid('spec-3.1-daily-order-summary');
  (doc['nodes'] as Record<string, unknown>[])[nodeIndex]!['settings'] = { retry: { maxAttempts } };
  return doc;
}

describe('maxAttempts above 3 is rejected and diagnosed (D-073)', () => {
  it.each([1, 2, 3])('accepts %i', (n) => {
    expect(validateWorkflow(withRetry(n), registry).valid).toBe(true);
  });

  it.each([4, 5, 100])('refuses %i, separating what was found from what to do', (n) => {
    const { valid, problems } = validateWorkflow(withRetry(n), registry);
    expect(valid).toBe(false);
    expect(problems).toHaveLength(1);
    const p = problems[0]!;
    expect(p).toMatchObject({
      code: 'SCHEMA_INVALID',
      severity: 'error',
      category: 'validation',
      assessment: 'likely-workflow-problem',
      path: '/nodes/1/settings/retry/maxAttempts',
      nodeId: 'fetch_orders',
      nodeType: 'core.http-request',
      details: { rule: 'retry.maxAttempts', max: 3, found: n },
    });
    expect(p.message).toContain(`${n} attempts`);
    expect(p.message).toContain('3');
    expect(p.hint).toMatch(/Set maxAttempts to 3 or fewer/);
    expect(p.message).not.toEqual(p.hint);
  });

  it('gives the same structured fingerprint for the same mistake in another workflow position', () => {
    const a = validateWorkflow(withRetry(5, 1), registry).problems[0]!;
    const b = validateWorkflow(withRetry(9, 1), registry).problems[0]!;
    expect(a.fingerprint).toBe(
      'SCHEMA_INVALID|core.http-request|/nodes/*/settings/retry/maxAttempts',
    );
    expect(b.fingerprint).toBe(a.fingerprint);
  });

  it('applies to side-effect-free nodes too (ESR-2)', () => {
    const p = validateWorkflow(withRetry(4, 3), registry).problems[0]!;
    expect(p.nodeType).toBe('core.transform-json');
    expect(p.details).toMatchObject({ max: 3, found: 4 });
  });
});

describe('every validation problem is complete without AI', () => {
  it('carries code, plain message, hint, path, fingerprint and assessment', () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    (doc['nodes'] as Record<string, unknown>[])[2]!['typeVersion'] = 7;
    const [p] = validateWorkflow(doc, registry).problems;
    expect(p).toMatchObject({
      code: 'UNSUPPORTED_TYPE_VERSION',
      category: 'validation',
      assessment: 'likely-workflow-problem',
      details: { found: 7, supported: [1] },
    });
    expect(p!.message).toMatch(/Any orders\?/);
    expect(p!.hint).toBeTruthy();
  });

  it('never copies a secret value into a problem', () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    const fetch = (doc['nodes'] as Record<string, Record<string, unknown>>[])[1]!;
    fetch['config']!['headers'] = {
      'X-API-Key': 'FAKE-SECRET-VALUE-123',
      Cookie: 'FAKE-COOKIE-456',
    };
    fetch['config']!['query'] = { password: 'FAKE-PASSWORD-789' };
    const { problems } = validateWorkflow(doc, registry);
    expect(problems.map((p) => p.code).sort()).toEqual([
      'FORBIDDEN_HEADER',
      'SECRET_IN_DEFINITION',
      'SECRET_IN_DEFINITION',
    ]);
    const text = JSON.stringify(problems);
    for (const v of ['FAKE-SECRET-VALUE-123', 'FAKE-COOKIE-456', 'FAKE-PASSWORD-789'])
      expect(text).not.toContain(v);
  });

  it('allows a secret-named header whose value is only a reference, and refuses one with written-in text', () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    const config = (doc['nodes'] as Record<string, Record<string, unknown>>[])[1]!['config']!;
    config['headers'] = { 'X-Request-Token': '{{ input.requestId }}' };
    expect(validateWorkflow(doc, registry).valid).toBe(true);
    config['headers'] = { 'X-Request-Token': 'Bearer {{ input.requestId }}' };
    expect(validateWorkflow(doc, registry).problems.map((p) => p.code)).toEqual([
      'SECRET_IN_DEFINITION',
    ]);
  });

  it('stops after stage 1, because later rules need a well-formed document', () => {
    const doc = { ...loadValid('trigger-only'), name: '', nodes: [] };
    expect(validateWorkflow(doc, registry).problems.map((p) => `${p.code} ${p.path}`)).toEqual([
      'SCHEMA_INVALID /name',
    ]);
  });

  it('reports every problem, not just the first', () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    const nodes = doc['nodes'] as Record<string, Record<string, unknown>>[];
    nodes[1]!['config']!['url'] = '{{ vars.nope }}';
    nodes[5]!['config']!['filename'] = '{{ nodes.summary.output }}';
    nodes[1]!['config']!['headers'] = { Origin: 'x' };
    expect(
      validateWorkflow(doc, registry)
        .problems.map((p) => p.code)
        .sort(),
    ).toEqual(['FORBIDDEN_HEADER', 'REFERENCE_NOT_UPSTREAM', 'UNKNOWN_VARIABLE']);
  });
});
