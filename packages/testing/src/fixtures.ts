/**
 * Run fixtures (testing standards §4.2): workflow, input, recorded answers and
 * the expected result. Ported from the Gate 1 proof (G1-3) with D-073 and
 * D-075 applied, plus Phase 3 cases. Synthetic data only.
 */
import type { JsonValue } from '@nexus/engine';
import type { FileDoubleOptions, HttpStep } from './doubles.js';

/** Where a fixture runs (connector spec §5): the worker or the PWA. */
export type Profile = 'worker' | 'pwa';

export const PROFILE_CAPABILITIES: Readonly<Record<Profile, readonly string[]>> = {
  worker: ['network.outbound', 'files.write.folder'],
  pwa: ['network.outbound.cors', 'files.offer.download'],
};

export interface Expectation {
  readonly run: {
    readonly state: string;
    readonly handledErrors?: boolean;
    readonly errorCode?: string;
  };
  /** Node state, with `:port` for a node that finished on a port. */
  readonly nodes?: Readonly<Record<string, string>>;
  readonly errors?: Readonly<Record<string, string>>;
  readonly outputs?: Readonly<Record<string, JsonValue>>;
  readonly files?: readonly string[];
  readonly requests?: Readonly<Record<string, number>>;
  readonly attempts?: Readonly<Record<string, number>>;
  readonly backoffMs?: readonly number[];
  /** Operation outcomes, in order. */
  readonly operations?: readonly string[];
  /** Validation codes, when the run fails before any node. */
  readonly validation?: readonly string[];
  /** Node IDs whose outputs must be equal. */
  readonly sameOutputs?: readonly string[];
  readonly duplicate?: boolean;
}

export interface RunFixture {
  readonly name: string;
  readonly workflow: JsonValue;
  /** Absent: the trigger's sampleInput. */
  readonly input?: JsonValue;
  readonly http?: Readonly<Record<string, readonly HttpStep[]>>;
  readonly files?: FileDoubleOptions;
  /** Default: both. */
  readonly profiles?: readonly Profile[];
  readonly action?: 'cancel-before-start' | 'cancel-on-arrival' | 'submit-twice';
  readonly expect: Expectation | Readonly<Partial<Record<Profile, Expectation>>>;
}

type Node = {
  id: string;
  type: string;
  typeVersion: 1;
  name: string;
  config: JsonValue;
  settings?: JsonValue;
};
const node = (
  id: string,
  type: string,
  config: Record<string, JsonValue>,
  settings?: Record<string, JsonValue>,
): Node => ({
  id,
  type,
  typeVersion: 1,
  name: id,
  config,
  ...(settings ? { settings } : {}),
});
const edge = (id: string, from: string, fport: string, to: string): JsonValue => ({
  id,
  from: { node: from, port: fport },
  to: { node: to, port: 'main' },
});
let serial = 0;
const wf = (
  name: string,
  nodes: Node[],
  edges: JsonValue[],
  variables?: Record<string, JsonValue>,
  settings?: Record<string, JsonValue>,
): JsonValue => ({
  format: 'nexus.workflow',
  schemaVersion: '1.0',
  id: `wf_01JZ${String(++serial).padStart(22, '0')}`,
  version: 1,
  name,
  ...(variables ? { variables } : {}),
  ...(settings ? { settings } : {}),
  nodes,
  edges,
});
const trigger = (sampleInput?: JsonValue) =>
  node('start', 'core.manual-trigger', sampleInput === undefined ? {} : { sampleInput });

const API = 'https://api.example.test';

// Workflow spec §3.1 example, unchanged in structure.
const example = wf(
  'example',
  [
    trigger({ day: '2026-12-08' }),
    node('fetch_orders', 'core.http-request', {
      method: 'GET',
      url: '{{ vars.apiBase }}/orders?day={{ input.day }}',
      responseFormat: 'json',
    }),
    node('has_orders', 'core.condition', {
      match: 'all',
      rules: [{ left: '{{ input.body.count }}', operator: 'greaterThan', right: 0 }],
    }),
    node('summary', 'core.transform-json', {
      operation: 'build',
      template: { day: '{{ nodes.start.output.day }}', orders: '{{ input.body.count }}' },
    }),
    node('save_summary', 'core.save-file', {
      filename: 'orders-{{ nodes.start.output.day }}.json',
      content: '{{ input }}',
      format: 'json',
    }),
    node('save_error', 'core.save-file', {
      filename: 'orders-error.json',
      content: '{{ input.error }}',
      format: 'json',
    }),
  ],
  [
    edge('e1', 'start', 'main', 'fetch_orders'),
    edge('e2', 'fetch_orders', 'main', 'has_orders'),
    edge('e3', 'fetch_orders', 'error', 'save_error'),
    edge('e4', 'has_orders', 'true', 'summary'),
    edge('e5', 'summary', 'main', 'save_summary'),
  ],
  { apiBase: API },
);
const ORDERS = `GET ${API}/orders?day=2026-12-08`;

const call = (
  name: string,
  method: string,
  path: string,
  retry?: number,
  extra: Record<string, JsonValue> = {},
  nodeSettings: Record<string, JsonValue> = {},
) =>
  wf(
    name,
    [
      trigger(),
      node(
        'call',
        'core.http-request',
        {
          method,
          url: `${API}${path}`,
          ...(method === 'GET' || method === 'HEAD'
            ? {}
            : { body: { type: 'json', value: { run: '{{ execution.id }}' } } }),
          ...extra,
        },
        retry || Object.keys(nodeSettings).length
          ? { ...(retry ? { retry: { maxAttempts: retry } } : {}), ...nodeSettings }
          : undefined,
      ),
    ],
    [edge('e1', 'start', 'main', 'call')],
  );
const STATUS = `GET ${API}/status`;
const NOTIFY = (m = 'POST') => `${m} ${API}/notify`;

export const FIXTURES: readonly RunFixture[] = [
  // ---------------------------------------------------------------- G1-3, ported
  {
    name: 'F01 spec example, orders found',
    workflow: example,
    http: { [ORDERS]: [{ status: 200, body: { count: 3 } }] },
    expect: {
      run: { state: 'succeeded', handledErrors: false },
      nodes: {
        start: 'succeeded:main',
        fetch_orders: 'succeeded:main',
        has_orders: 'succeeded:true',
        summary: 'succeeded:main',
        save_summary: 'succeeded:main',
        save_error: 'skipped',
      },
      outputs: { summary: { day: '2026-12-08', orders: 3 } },
      files: ['orders-2026-12-08.json'],
      requests: { [ORDERS]: 1 },
      operations: ['succeeded'],
    },
  },
  {
    name: 'F02 spec example, no orders: the untaken branch is skipped',
    workflow: example,
    http: { [ORDERS]: [{ status: 200, body: { count: 0 } }] },
    expect: {
      run: { state: 'succeeded', handledErrors: false },
      nodes: {
        start: 'succeeded:main',
        fetch_orders: 'succeeded:main',
        has_orders: 'succeeded:false',
        summary: 'skipped',
        save_summary: 'skipped',
        save_error: 'skipped',
      },
      files: [],
    },
  },
  {
    name: 'F03 spec example, 404 handled by the error port',
    workflow: example,
    http: { [ORDERS]: [{ status: 404, statusText: 'Not Found' }] },
    expect: {
      run: { state: 'succeeded', handledErrors: true },
      nodes: {
        start: 'succeeded:main',
        fetch_orders: 'failed:error',
        has_orders: 'skipped',
        summary: 'skipped',
        save_summary: 'skipped',
        save_error: 'succeeded:main',
      },
      errors: { fetch_orders: 'HTTP_STATUS' },
      files: ['orders-error.json'],
      attempts: { fetch_orders: 1 },
    },
  },
  {
    name: 'F04 GET 503, 503, 200 with 3 attempts: retried with 1 s then 2 s, succeeds',
    workflow: call('get-retry', 'GET', '/status', 3),
    http: { [STATUS]: [{ status: 503 }, { status: 503 }, { status: 200, body: 'ok' }] },
    expect: {
      run: { state: 'succeeded' },
      nodes: { call: 'succeeded:main' },
      attempts: { call: 3 },
      backoffMs: [1000, 2000],
      requests: { [STATUS]: 3 },
    },
  },
  {
    name: 'F05 maxAttempts 5: refused at validation (D-073), nothing runs',
    workflow: call('get-five', 'GET', '/status', 5),
    http: { [STATUS]: [{ status: 503 }] },
    expect: { run: { state: 'failed' }, validation: ['SCHEMA_INVALID'], nodes: {}, requests: {} },
  },
  {
    name: 'F06 GET 503 without a retry setting: one attempt',
    workflow: call('get-once', 'GET', '/status'),
    http: { [STATUS]: [{ status: 503 }] },
    expect: {
      run: { state: 'failed', errorCode: 'HTTP_STATUS' },
      attempts: { call: 1 },
      requests: { [STATUS]: 1 },
    },
  },
  {
    name: 'F07 POST with no answer before the time limit: uncertain, never retried',
    workflow: call('post-hang', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ fail: 'hang' }, { status: 201 }] },
    expect: {
      run: { state: 'needs_attention', errorCode: 'TIMEOUT' },
      nodes: { call: 'needs_attention' },
      attempts: { call: 1 },
      operations: ['uncertain'],
      requests: { [NOTIFY()]: 1 },
    },
  },
  {
    name: 'F08 POST refused before sending: proven not dispatched, retried',
    workflow: call('post-refused', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ fail: 'before-send' }, { status: 201, body: { id: 7 } }] },
    expect: {
      run: { state: 'succeeded' },
      attempts: { call: 2 },
      operations: ['not_dispatched', 'succeeded'],
      requests: { [NOTIFY()]: 1 },
      backoffMs: [1000],
    },
  },
  {
    name: 'F09 POST answered 503: uncertain (D-075 corrects G1), never retried',
    workflow: call('post-503', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ status: 503 }, { status: 201 }] },
    expect: {
      run: { state: 'needs_attention', errorCode: 'HTTP_STATUS' },
      attempts: { call: 1 },
      operations: ['uncertain'],
      requests: { [NOTIFY()]: 1 },
    },
  },
  {
    name: 'F10 condition type mismatch with no error edge: the run fails',
    workflow: wf(
      'cond',
      [
        trigger({ v: 'abc' }),
        node('check', 'core.condition', {
          rules: [{ left: '{{ input.v }}', operator: 'greaterThan', right: 0 }],
        }),
      ],
      [edge('e1', 'start', 'main', 'check')],
    ),
    expect: {
      run: { state: 'failed', errorCode: 'TYPE_MISMATCH' },
      nodes: { check: 'failed' },
      errors: { check: 'TYPE_MISMATCH' },
    },
  },
  {
    name: 'F11 a missing value: exists is false, no error',
    workflow: wf(
      'exists',
      [
        trigger({ a: 1 }),
        node('check', 'core.condition', {
          match: 'any',
          rules: [
            { left: '{{ input.b }}', operator: 'exists' },
            { left: '{{ input.b }}', operator: 'equals', right: null },
          ],
        }),
      ],
      [edge('e1', 'start', 'main', 'check')],
    ),
    expect: { run: { state: 'succeeded' }, nodes: { check: 'succeeded:false' } },
  },
  {
    name: 'F12 templates: typed and mixed references, escape, execution ID',
    input: { n: 2, items: [{ t: 'x' }] },
    workflow: wf(
      'tmpl',
      [
        trigger(),
        node('build', 'core.transform-json', {
          operation: 'build',
          template: {
            n: '{{ input.n }}',
            label: 'n={{ input.n }} first={{ input.items[0].t }}',
            obj: 'obj={{ input.items[0] }}',
            run: '{{ execution.id }}',
            lit: '\\{{ not a ref }}',
            wf: '{{ workflow.name }}',
          },
        }),
        node('text', 'core.transform-json', { operation: 'stringify', source: '{{ input }}' }),
        node('back', 'core.transform-json', { operation: 'parse', source: '{{ input }}' }),
      ],
      [
        edge('e1', 'start', 'main', 'build'),
        edge('e2', 'build', 'main', 'text'),
        edge('e3', 'text', 'main', 'back'),
      ],
    ),
    expect: {
      run: { state: 'succeeded' },
      outputs: {
        build: {
          n: 2,
          label: 'n=2 first=x',
          obj: 'obj={"t":"x"}',
          run: 'run_0001',
          lit: '{{ not a ref }}',
          wf: 'tmpl',
        },
      },
      sameOutputs: ['build', 'back'],
    },
  },
  {
    name: 'F13 unknown node type: fails validation before any node runs',
    input: {},
    workflow: wf(
      'bad',
      [trigger(), node('ai', 'core.ai-generate', {})],
      [edge('e1', 'start', 'main', 'ai')],
    ),
    expect: { run: { state: 'failed' }, validation: ['UNKNOWN_NODE_TYPE'], nodes: {} },
  },

  // ---------------------------------------------------------------- Phase 3
  {
    name: 'P01 PUT answered 502: uncertain, needs attention',
    workflow: call('put-502', 'PUT', '/notify', 3),
    http: { [NOTIFY('PUT')]: [{ status: 502 }] },
    expect: {
      run: { state: 'needs_attention' },
      operations: ['uncertain'],
      requests: { [NOTIFY('PUT')]: 1 },
    },
  },
  {
    name: 'P02 POST answered 404: a known failure, not retried',
    workflow: call('post-404', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ status: 404 }] },
    expect: {
      run: { state: 'failed', errorCode: 'HTTP_STATUS' },
      operations: ['failed_known'],
      attempts: { call: 1 },
    },
  },
  {
    name: 'P03 POST answered 429: treated as uncertain (ASSUMPTION, D-075)',
    workflow: call('post-429', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ status: 429, headers: { 'Retry-After': '1' } }] },
    expect: { run: { state: 'needs_attention' }, operations: ['uncertain'], attempts: { call: 1 } },
  },
  {
    name: 'P04 POST connection dropped after sending: uncertain',
    workflow: call('post-drop', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ fail: 'after-send' }] },
    expect: {
      run: { state: 'needs_attention', errorCode: 'NETWORK_ERROR' },
      operations: ['uncertain'],
      requests: { [NOTIFY()]: 1 },
    },
  },
  {
    name: 'P05 GET 503 with Retry-After 3: waits 3 s, as the server asked',
    workflow: call('get-retry-after', 'GET', '/status', 2),
    http: {
      [STATUS]: [
        { status: 503, headers: { 'Retry-After': '3' } },
        { status: 200, body: { ok: true } },
      ],
    },
    expect: { run: { state: 'succeeded' }, backoffMs: [3000], attempts: { call: 2 } },
  },
  {
    name: 'P06 GET 503 with Retry-After 40: outside the 30 s window, not retried',
    workflow: call('get-window', 'GET', '/status', 3),
    http: { [STATUS]: [{ status: 503, headers: { 'Retry-After': '40' } }, { status: 200 }] },
    expect: {
      run: { state: 'failed', errorCode: 'HTTP_STATUS' },
      backoffMs: [],
      attempts: { call: 1 },
    },
  },
  {
    name: 'P07 GET 400: a known failure, not retried',
    workflow: call('get-400', 'GET', '/status', 3),
    http: { [STATUS]: [{ status: 400 }] },
    expect: { run: { state: 'failed', errorCode: 'HTTP_STATUS' }, attempts: { call: 1 } },
  },
  {
    name: 'P08 GET with no answer: times out, retried, then succeeds',
    workflow: call('get-timeout', 'GET', '/status', 2, {}, { timeoutMs: 2000 }),
    http: { [STATUS]: [{ fail: 'hang' }, { status: 200, body: 'ok' }] },
    expect: { run: { state: 'succeeded' }, attempts: { call: 2 }, backoffMs: [1000] },
  },
  {
    name: 'P09 a node that ignores its signal: the engine stops waiting, the POST is uncertain',
    workflow: call('post-stuck', 'POST', '/notify', 1, {}, { timeoutMs: 2000 }),
    http: { [NOTIFY()]: [{ fail: 'stuck' }] },
    expect: { run: { state: 'needs_attention', errorCode: 'TIMEOUT' }, operations: ['uncertain'] },
  },
  {
    name: 'P10 cancel while a GET is waiting: the run is cancelled',
    action: 'cancel-on-arrival',
    workflow: call('get-cancel', 'GET', '/status', 3),
    http: { [STATUS]: [{ fail: 'hang' }] },
    expect: { run: { state: 'cancelled' }, nodes: { call: 'cancelled' }, attempts: { call: 1 } },
  },
  {
    name: 'P11 cancel while a POST is waiting: its outcome is unknown, so the run needs attention',
    action: 'cancel-on-arrival',
    workflow: call('post-cancel', 'POST', '/notify', 3),
    http: { [NOTIFY()]: [{ fail: 'hang' }] },
    expect: { run: { state: 'needs_attention' }, operations: ['uncertain'] },
  },
  {
    name: 'P12 cancel before the run starts: nothing runs',
    action: 'cancel-before-start',
    workflow: call('cancel-queued', 'GET', '/status'),
    http: { [STATUS]: [{ status: 200 }] },
    expect: { run: { state: 'cancelled' }, nodes: {}, requests: {} },
  },
  {
    name: 'P13 the same submission twice: one run (D-075, OQ-9)',
    action: 'submit-twice',
    workflow: call('dedupe', 'POST', '/notify'),
    http: { [NOTIFY()]: [{ status: 201 }] },
    expect: { run: { state: 'succeeded' }, duplicate: true, requests: { [NOTIFY()]: 1 } },
  },
  {
    name: 'P14 a reference to a missing value goes to the error port',
    workflow: wf(
      'missing-ref',
      [
        trigger({ a: 1 }),
        node('call', 'core.http-request', { method: 'GET', url: '{{ input.address }}' }),
        node('save_error', 'core.save-file', {
          filename: 'error.json',
          content: '{{ input.error.code }}',
          format: 'json',
        }),
      ],
      [edge('e1', 'start', 'main', 'call'), edge('e2', 'call', 'error', 'save_error')],
    ),
    expect: {
      run: { state: 'succeeded', handledErrors: true },
      nodes: { call: 'failed:error', save_error: 'succeeded:main' },
      errors: { call: 'REFERENCE_NOT_FOUND' },
      files: ['error.json'],
      requests: {},
    },
  },
  {
    name: 'P15 plain http:// from a variable: refused at run time in the PWA, allowed in the worker',
    workflow: wf(
      'plain-http',
      [trigger(), node('call', 'core.http-request', { url: '{{ vars.base }}/status' })],
      [edge('e1', 'start', 'main', 'call')],
      { base: 'http://lan.example.test' },
    ),
    http: { 'GET http://lan.example.test/status': [{ status: 200, body: 'ok' }] },
    expect: {
      worker: {
        run: { state: 'succeeded' },
        requests: { 'GET http://lan.example.test/status': 1 },
      },
      pwa: { run: { state: 'failed', errorCode: 'CAPABILITY_MISSING' }, requests: {} },
    },
  },
  {
    name: 'P16 Save File with base64 content',
    workflow: wf(
      'b64',
      [
        trigger({ data: 'aGVsbG8=' }),
        node('save', 'core.save-file', {
          filename: 'hello.txt',
          content: '{{ input.data }}',
          format: 'base64',
        }),
      ],
      [edge('e1', 'start', 'main', 'save')],
    ),
    expect: {
      run: { state: 'succeeded' },
      outputs: { save: { filename: 'hello.txt', bytes: 5, mimeType: 'text/plain' } },
      files: ['hello.txt'],
      operations: ['succeeded'],
    },
  },
  {
    name: 'P17 a response over 10 MiB: VALUE_TOO_LARGE',
    workflow: call('too-large', 'GET', '/status'),
    http: { [STATUS]: [{ status: 200, bodyBytes: 10 * 1024 * 1024 + 1 }] },
    expect: { run: { state: 'failed', errorCode: 'VALUE_TOO_LARGE' } },
  },
  {
    name: 'P18 an adapter that throws after sending: INTERNAL, and the POST is uncertain',
    workflow: call('throws', 'POST', '/notify'),
    http: { [NOTIFY()]: [{ fail: 'throw' }] },
    expect: { run: { state: 'needs_attention', errorCode: 'INTERNAL' }, operations: ['uncertain'] },
  },
  {
    name: 'P19 an adapter that throws on a GET: INTERNAL, the run fails',
    workflow: call('throws-get', 'GET', '/status', 3),
    http: { [STATUS]: [{ fail: 'throw' }] },
    expect: { run: { state: 'failed', errorCode: 'INTERNAL' }, attempts: { call: 1 } },
  },
  {
    name: 'P20 the browser can’t reach the server: NETWORK_BLOCKED_OR_UNREACHABLE, retried',
    workflow: call('blocked', 'GET', '/status', 2),
    http: { [STATUS]: [{ fail: 'blocked' }] },
    expect: {
      run: { state: 'failed', errorCode: 'NETWORK_BLOCKED_OR_UNREACHABLE' },
      attempts: { call: 2 },
    },
  },
  {
    name: 'P21 Save File when the name is taken and ifExists is fail',
    workflow: wf(
      'exists-fail',
      [
        trigger(),
        node('save', 'core.save-file', { filename: 'a.txt', content: 'x', ifExists: 'fail' }),
      ],
      [edge('e1', 'start', 'main', 'save')],
    ),
    files: { existing: ['a.txt'] },
    profiles: ['worker'],
    expect: { run: { state: 'failed', errorCode: 'FILE_EXISTS' }, operations: ['not_dispatched'] },
  },
  {
    name: 'P22 Save File renames when the name is taken',
    workflow: wf(
      'exists-rename',
      [trigger(), node('save', 'core.save-file', { filename: 'a.txt', content: 'x' })],
      [edge('e1', 'start', 'main', 'save')],
    ),
    files: { existing: ['a.txt'] },
    profiles: ['worker'],
    expect: {
      run: { state: 'succeeded' },
      outputs: {
        save: { filename: 'a (1).txt', bytes: 1, mimeType: 'text/plain', delivery: 'folder' },
      },
    },
  },
  {
    name: 'P23 a write that may have happened: uncertain',
    workflow: wf(
      'write-maybe',
      [trigger(), node('save', 'core.save-file', { filename: 'a.txt', content: 'x' })],
      [edge('e1', 'start', 'main', 'save')],
    ),
    files: { failWith: { code: 'FILE_WRITE_FAILED', written: 'maybe' } },
    expect: {
      run: { state: 'needs_attention', errorCode: 'FILE_WRITE_FAILED' },
      operations: ['uncertain'],
    },
  },
  {
    name: 'P24 the run’s time limit cuts retries short',
    workflow: wf(
      'run-timeout',
      [
        trigger(),
        node('call', 'core.http-request', { url: `${API}/status` }, { retry: { maxAttempts: 3 } }),
        node('after', 'core.transform-json', { operation: 'build', template: 1 }),
      ],
      [edge('e1', 'start', 'main', 'call'), edge('e2', 'call', 'main', 'after')],
      undefined,
      { timeoutMs: 1500 },
    ),
    http: { [STATUS]: [{ status: 503 }, { status: 503 }, { status: 200 }] },
    expect: {
      run: { state: 'failed', errorCode: 'HTTP_STATUS' },
      attempts: { call: 2 },
      backoffMs: [1000],
      nodes: { start: 'succeeded:main', call: 'failed' },
    },
  },
  {
    name: 'P25 parse of text that isn’t JSON, handled by the error port',
    workflow: wf(
      'bad-json',
      [
        trigger({ t: 'not json' }),
        node('parse', 'core.transform-json', { operation: 'parse', source: '{{ input.t }}' }),
        node('fallback', 'core.transform-json', {
          operation: 'build',
          template: { code: '{{ input.error.code }}', was: '{{ input.input.t }}' },
        }),
      ],
      [edge('e1', 'start', 'main', 'parse'), edge('e2', 'parse', 'error', 'fallback')],
    ),
    expect: {
      run: { state: 'succeeded', handledErrors: true },
      outputs: { fallback: { code: 'INVALID_JSON', was: 'not json' } },
    },
  },
];
