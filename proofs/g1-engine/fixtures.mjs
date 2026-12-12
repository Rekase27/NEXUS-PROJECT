// Run fixtures in the testing standards §4.2 format. Synthetic data only.
const node = (id, type, config, extra = {}) => ({ id, type, typeVersion: 1, name: id, config, ...extra });
const edge = (id, from, fport, to) => ({ id, from: { node: from, port: fport }, to: { node: to, port: 'main' } });
const wf = (id, nodes, edges, variables) => ({ format: 'nexus.workflow', schemaVersion: '1.0', id: `wf_${id}`, version: 1, name: id, ...(variables ? { variables } : {}), nodes, edges });

// Workflow spec §3.1 example, unchanged in structure.
const example = wf('example', [
  node('start', 'core.manual-trigger', { sampleInput: { day: '2026-12-08' } }),
  node('fetch_orders', 'core.http-request', { method: 'GET', url: '{{ vars.apiBase }}/orders?day={{ input.day }}', responseFormat: 'json' }),
  node('has_orders', 'core.condition', { match: 'all', rules: [{ left: '{{ input.body.count }}', operator: 'greaterThan', right: 0 }] }),
  node('summary', 'core.transform-json', { operation: 'build', template: { day: '{{ nodes.start.output.day }}', orders: '{{ input.body.count }}' } }),
  node('save_summary', 'core.save-file', { filename: 'orders-{{ nodes.start.output.day }}.json', content: '{{ input }}', format: 'json' }),
  node('save_error', 'core.save-file', { filename: 'orders-error.json', content: '{{ input.error }}', format: 'json' }),
], [
  edge('e1', 'start', 'main', 'fetch_orders'), edge('e2', 'fetch_orders', 'main', 'has_orders'), edge('e3', 'fetch_orders', 'error', 'save_error'),
  edge('e4', 'has_orders', 'true', 'summary'), edge('e5', 'summary', 'main', 'save_summary'),
], { apiBase: 'https://api.example.test' });
const ORDERS = 'GET https://api.example.test/orders?day=2026-12-08';

const getOnly = (retry) => wf('get', [
  node('start', 'core.manual-trigger', {}),
  node('fetch', 'core.http-request', { method: 'GET', url: 'https://api.example.test/status' }, retry ? { settings: { retry: { maxAttempts: retry } } } : {}),
], [edge('e1', 'start', 'main', 'fetch')]);
const postOnly = (retry) => wf('post', [
  node('start', 'core.manual-trigger', {}),
  node('notify', 'core.http-request', { method: 'POST', url: 'https://api.example.test/notify', body: { type: 'json', value: { run: '{{ execution.id }}' } } }, retry ? { settings: { retry: { maxAttempts: retry } } } : {}),
], [edge('e1', 'start', 'main', 'notify')]);

export const FIXTURES = [
  { name: 'F01 spec example, orders found', workflow: example, input: null, requires: ['network.fetch'],
    http: { [ORDERS]: [{ status: 200, body: { count: 3 } }] },
    expect: { run: { state: 'succeeded', handledErrors: false },
      nodes: { start: 'succeeded', fetch_orders: 'succeeded', has_orders: 'succeeded:true', summary: 'succeeded', save_summary: 'succeeded', save_error: 'skipped' },
      outputs: { summary: { day: '2026-12-08', orders: 3 } }, files: ['orders-2026-12-08.json'], requests: { [ORDERS]: 1 } } },
  { name: 'F02 spec example, no orders: untaken branch skipped', workflow: example, input: null, requires: ['network.fetch'],
    http: { [ORDERS]: [{ status: 200, body: { count: 0 } }] },
    expect: { run: { state: 'succeeded', handledErrors: false },
      nodes: { start: 'succeeded', fetch_orders: 'succeeded', has_orders: 'succeeded:false', summary: 'skipped', save_summary: 'skipped', save_error: 'skipped' }, files: [] } },
  { name: 'F03 spec example, 404 handled by the error port', workflow: example, input: null, requires: ['network.fetch'],
    http: { [ORDERS]: [{ status: 404, statusText: 'Not Found' }] },
    expect: { run: { state: 'succeeded', handledErrors: true },
      nodes: { start: 'succeeded', fetch_orders: 'failed:error', has_orders: 'skipped', summary: 'skipped', save_summary: 'skipped', save_error: 'succeeded' },
      errors: { fetch_orders: 'HTTP_STATUS' }, files: ['orders-error.json'], attempts: { fetch_orders: 1 } } },
  { name: 'F04 GET 503, 503, 200 with 3 attempts: retried, succeeds', workflow: getOnly(3), input: {}, requires: ['network.fetch'],
    http: { 'GET https://api.example.test/status': [{ status: 503 }, { status: 503 }, { status: 200, body: 'ok' }] },
    expect: { run: { state: 'succeeded' }, nodes: { fetch: 'succeeded' }, attempts: { fetch: 3 }, backoffMs: [1000, 2000] } },
  { name: 'F05 GET always 503 with maxAttempts 5: capped at 3 attempts', workflow: getOnly(5), input: {}, requires: ['network.fetch'],
    http: { 'GET https://api.example.test/status': [{ status: 503 }] },
    expect: { run: { state: 'failed' }, nodes: { fetch: 'failed' }, attempts: { fetch: 3 }, requests: { 'GET https://api.example.test/status': 3 } } },
  { name: 'F06 GET 503 without retry setting: one attempt', workflow: getOnly(0), input: {}, requires: ['network.fetch'],
    http: { 'GET https://api.example.test/status': [{ status: 503 }] },
    expect: { run: { state: 'failed' }, attempts: { fetch: 1 } } },
  { name: 'F07 POST timeout after sending: uncertain, never retried', workflow: postOnly(3), input: {}, requires: ['network.fetch'],
    http: { 'POST https://api.example.test/notify': [{ fail: 'timeout' }, { status: 201 }] },
    expect: { run: { state: 'needs_attention' }, nodes: { notify: 'needs_attention' }, attempts: { notify: 1 }, operations: ['uncertain'], requests: { 'POST https://api.example.test/notify': 1 } } },
  { name: 'F08 POST refused before sending: proven not dispatched, retried', workflow: postOnly(3), input: {}, requires: ['network.fetch'],
    http: { 'POST https://api.example.test/notify': [{ fail: 'before-send' }, { status: 201, body: { id: 7 } }] },
    expect: { run: { state: 'succeeded' }, attempts: { notify: 2 }, operations: ['not_dispatched', 'succeeded'], requests: { 'POST https://api.example.test/notify': 1 } } },
  { name: 'F09 POST answered 503: dispatched and non-idempotent, no retry', workflow: postOnly(3), input: {}, requires: ['network.fetch'],
    http: { 'POST https://api.example.test/notify': [{ status: 503 }, { status: 201 }] },
    expect: { run: { state: 'failed' }, attempts: { notify: 1 }, operations: ['failed_known'], requests: { 'POST https://api.example.test/notify': 1 } } },
  { name: 'F10 condition type mismatch with no error edge: run fails', input: null, requires: [],
    workflow: wf('cond', [node('start', 'core.manual-trigger', { sampleInput: { v: 'abc' } }), node('check', 'core.condition', { rules: [{ left: '{{ input.v }}', operator: 'greaterThan', right: 0 }] })], [edge('e1', 'start', 'main', 'check')]),
    expect: { run: { state: 'failed' }, nodes: { check: 'failed' }, errors: { check: 'TYPE_MISMATCH' } } },
  { name: 'F11 missing value: exists is false, no error', input: null, requires: [],
    workflow: wf('exists', [node('start', 'core.manual-trigger', { sampleInput: { a: 1 } }), node('check', 'core.condition', { match: 'any', rules: [{ left: '{{ input.b }}', operator: 'exists' }, { left: '{{ input.b }}', operator: 'equals', right: null }] })], [edge('e1', 'start', 'main', 'check')]),
    expect: { run: { state: 'succeeded' }, nodes: { check: 'succeeded:false' } } },
  { name: 'F12 templates: typed and mixed references, escape, execution id', input: { n: 2, items: [{ t: 'x' }] }, requires: [],
    workflow: wf('tmpl', [
      node('start', 'core.manual-trigger', {}),
      node('build', 'core.transform-json', { operation: 'build', template: { n: '{{ input.n }}', label: 'n={{ input.n }} first={{ input.items[0].t }}', obj: 'obj={{ input.items[0] }}', run: '{{ execution.id }}', lit: '\\{{ not a ref }}', wf: '{{ workflow.name }}' } }),
      node('text', 'core.transform-json', { operation: 'stringify', source: '{{ input }}' }),
      node('back', 'core.transform-json', { operation: 'parse', source: '{{ input }}' }),
    ], [edge('e1', 'start', 'main', 'build'), edge('e2', 'build', 'main', 'text'), edge('e3', 'text', 'main', 'back')]),
    expect: { run: { state: 'succeeded' }, outputs: { build: { n: 2, label: 'n=2 first=x', obj: 'obj={"t":"x"}', run: 'run_0001', lit: '{{ not a ref }}', wf: 'tmpl' } }, sameOutputs: ['build', 'back'] } },
  { name: 'F13 unknown node type: fails validation before any node runs', input: {}, requires: [],
    workflow: wf('bad', [node('start', 'core.manual-trigger', {}), node('ai', 'core.ai-generate', {})], [edge('e1', 'start', 'main', 'ai')]),
    expect: { run: { state: 'failed' }, validation: ['UNKNOWN_NODE_TYPE'], nodes: {} } },
];

// The fault-matrix workflow (G1-4): a read, an external write and a local
// write, so every fault point meets every kind of node.
export const MATRIX = {
  workflow: wf('matrix', [
    node('start', 'core.manual-trigger', { sampleInput: { day: '2026-12-12' } }),
    node('fetch', 'core.http-request', { method: 'GET', url: 'https://api.example.test/items' }),
    node('notify', 'core.http-request', { method: 'POST', url: 'https://api.example.test/notify', body: { type: 'json', value: { count: '{{ input.body.count }}' } } }),
    node('save', 'core.save-file', { filename: 'report-{{ nodes.start.output.day }}.json', content: { count: '{{ nodes.fetch.output.body.count }}', posted: '{{ input.body.id }}' }, format: 'json' }),
  ], [edge('e1', 'start', 'main', 'fetch'), edge('e2', 'fetch', 'main', 'notify'), edge('e3', 'notify', 'main', 'save')]),
  http: { 'GET https://api.example.test/items': [{ status: 200, body: { count: 4 } }], 'POST https://api.example.test/notify': [{ status: 201, statusText: 'Created', body: { id: 'n-1' } }] },
  // Fault points (testing standards §5.1) and the nodes each applies to.
  points: [
    { n: 1, point: 'run-created', nodes: [null] },
    { n: 2, point: 'node-started', nodes: ['start', 'fetch', 'notify', 'save'] },
    { n: 3, point: 'op-intent', nodes: ['notify', 'save'] },
    { n: 4, point: 'op-dispatched', nodes: ['notify', 'save'] },
    { n: 5, point: 'node-result', nodes: ['start', 'fetch', 'notify', 'save'] },
    { n: 6, point: 'next-node', nodes: ['start', 'fetch', 'notify'] },
  ],
};
