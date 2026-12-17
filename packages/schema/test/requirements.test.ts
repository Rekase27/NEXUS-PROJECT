// Workflow spec §14 and stage 3 of §9.
import { describe, expect, it } from 'vitest';
import {
  checkCapabilities,
  defaultRegistry,
  resolveSideEffects,
  ruleApplies,
  validateWorkflow,
  workflowRequirements,
} from '@nexus/schema';
import { loadValid } from './helpers.js';

const registry = defaultRegistry();
const http = registry.get('core.http-request', 1)!.manifest;

describe('requirements are worked out from the nodes', () => {
  it('lists capabilities and permissions for the §3.1 example', () => {
    const req = workflowRequirements(loadValid('spec-3.1-daily-order-summary'), registry);
    expect(req.permissions).toEqual(['files.write', 'network.send']);
    expect(req.nodes.find((n) => n.nodeId === 'fetch_orders')).toMatchObject({
      anyOf: [['network.outbound'], ['network.outbound.cors']],
      conditional: [],
    });
  });

  it('adds the http: condition only when the address is plain http', () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    const fetch = (doc['nodes'] as Record<string, Record<string, unknown>>[])[1]!;
    fetch['config']!['url'] = 'http://api.example.com/x';
    const node = workflowRequirements(doc, registry).nodes.find(
      (n) => n.nodeId === 'fetch_orders',
    )!;
    expect(node.conditional).toEqual([
      { anyOf: [['network.outbound']], message: expect.stringMatching(/worker/) },
    ]);
  });
});

describe('stage 3: capability check', () => {
  const doc = loadValid('spec-3.1-daily-order-summary');

  it('names the node and the missing capability', () => {
    const problems = checkCapabilities(doc, registry, ['network.outbound.cors']);
    expect(problems.map((p) => [p.code, p.nodeId, p.category])).toEqual([
      ['CAPABILITY_MISSING', 'save_summary', 'capability'],
      ['CAPABILITY_MISSING', 'save_error', 'capability'],
    ]);
    expect(problems[0]!.assessment).toBeUndefined();
    expect(problems[0]!.details).toMatchObject({
      needsAnyOf: [['files.write.folder'], ['files.offer.download']],
    });
  });

  it('runs only after stages 1 and 2 pass', () => {
    const broken = { ...doc, name: '' };
    expect(
      validateWorkflow(broken, registry, { capabilities: [] }).problems.map((p) => p.code),
    ).toEqual(['SCHEMA_INVALID']);
  });
});

describe('value rules', () => {
  const startsHttp = { path: '/url', startsWith: 'http:' };
  it('decides from literal text, and waits for run time when a template decides', () => {
    expect(ruleApplies(startsHttp, { url: 'http://a' })).toBe(true);
    expect(ruleApplies(startsHttp, { url: 'https://a' })).toBe(false);
    expect(ruleApplies(startsHttp, { url: '{{ vars.base }}/x' })).toBe('unknown');
    expect(ruleApplies(startsHttp, { url: 'http://{{ vars.host }}' })).toBe(true);
    expect(ruleApplies(startsHttp, { url: 'ht{{ vars.rest }}' })).toBe('unknown');
    expect(ruleApplies(startsHttp, { url: 'ftp{{ vars.rest }}' })).toBe(false);
    expect(ruleApplies(startsHttp, {})).toBe(false);
    expect(ruleApplies({ path: '/a', equals: { b: 1 } }, { a: { b: 1 } })).toBe(true);
    expect(ruleApplies({ path: '/method', in: ['POST'] }, { method: '{{ input.m }}' })).toBe(
      'unknown',
    );
    expect(ruleApplies({ path: '/method', in: ['GET'], default: 'GET' }, {})).toBe(true);
  });

  it('resolves HTTP side effects from the method, GET by default (§6.2)', () => {
    expect(resolveSideEffects(http, { url: 'x' })).toBe('none');
    expect(resolveSideEffects(http, { url: 'x', method: 'HEAD' })).toBe('none');
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(resolveSideEffects(http, { method: m })).toBe('external');
    expect(resolveSideEffects(registry.get('core.save-file', 1)!.manifest, {})).toBe('local');
  });
});
