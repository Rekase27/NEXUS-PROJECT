import { describe, expect, it } from 'vitest';
import type {
  HttpRequestSpec,
  HttpResult,
  JsonValue,
  NodeContext,
  NodeResult,
  OperationIntent,
} from '@nexus/engine';
import {
  checkFilename,
  condition,
  evaluateRule,
  fromBase64,
  httpRequest,
  manualTrigger,
  mimeTypeFor,
  saveFile,
  toBase64,
  transformJson,
} from '@nexus/nodes';
import { MISSING } from '@nexus/schema';
import { fakeClock, folderFiles, offeredFiles } from '@nexus/testing';

interface Recorder {
  ctx: NodeContext;
  ops: OperationIntent[];
  dispatched: number;
  sent: HttpRequestSpec[];
}

function context(answer?: (req: HttpRequestSpec) => HttpResult, files = offeredFiles()): Recorder {
  const r: Recorder = { ops: [], dispatched: 0, sent: [], ctx: undefined as never };
  const controller = new AbortController();
  r.ctx = {
    executionId: 'run_0001',
    attemptId: 'attempt_0001',
    nodeId: 'n',
    matchedCapabilities: [],
    signal: controller.signal,
    adapters: {
      clock: fakeClock(),
      files,
      ...(answer
        ? {
            http: {
              send: (req: HttpRequestSpec) => (r.sent.push(req), Promise.resolve(answer(req))),
            },
          }
        : {}),
    },
    log: { info: () => undefined, warn: () => undefined },
    recordOperation: (intent) => {
      r.ops.push(intent);
      return Promise.resolve({
        opId: 'op_1',
        dispatching: () => (r.dispatched++, Promise.resolve()),
      });
    },
  };
  return r;
}

const ok = (body: string, headers: Record<string, string> = {}, status = 200): HttpResult => ({
  kind: 'response',
  status,
  statusText: 'OK',
  headers,
  body: new TextEncoder().encode(body),
});
const errOf = (r: NodeResult) => ('error' in r ? r.error : undefined);

describe('Manual Trigger', () => {
  it('passes the run input, or sampleInput when there is none', async () => {
    const { ctx } = context();
    expect(await manualTrigger.execute(ctx, { a: 1 }, {})).toEqual({
      port: 'main',
      value: { a: 1 },
    });
    expect(await manualTrigger.execute(ctx, null, { sampleInput: { s: 2 } })).toEqual({
      port: 'main',
      value: { s: 2 },
    });
    expect(await manualTrigger.execute(ctx, null, {})).toEqual({ port: 'main', value: {} });
  });
});

describe('Condition', () => {
  const t = (left: unknown, operator: string, right?: unknown) =>
    evaluateRule({ left, operator, ...(right === undefined ? {} : { right }) });
  it('compares without converting types', () => {
    expect(t(1, 'equals', 1)).toBe(true);
    expect(t(1, 'equals', '1')).toBe(false);
    expect(t({ a: [1] }, 'equals', { a: [1] })).toBe(true);
    expect(() => t('2', 'greaterThan', 1)).toThrow();
    expect(t('b', 'greaterThan', 'a')).toBe(true);
    expect(t('😀', 'greaterThan', '\uffff')).toBe(true); // code points, not UTF-16 units
    expect(t([1, 2], 'contains', 2)).toBe(true);
    expect(t('abc', 'notContains', 'z')).toBe(true);
    expect(t('abc', 'startsWith', 'ab')).toBe(true);
    expect(t('abc', 'endsWith', 'bc')).toBe(true);
    expect(t([], 'isEmpty')).toBe(true);
    expect(t({}, 'isEmpty')).toBe(true);
    expect(t(0, 'isNotEmpty')).toBe(true);
    expect(t(true, 'isTrue')).toBe(true);
    expect(t(0, 'isFalse')).toBe(false);
  });
  it('treats a missing value as absent, never as an error', () => {
    expect(t(MISSING, 'exists')).toBe(false);
    expect(t(MISSING, 'notExists')).toBe(true);
    expect(t(MISSING, 'equals', null)).toBe(false);
    expect(t(MISSING, 'greaterThan', 1)).toBe(false);
  });
  it('routes to true or false with its input, and reports TYPE_MISMATCH', async () => {
    const { ctx } = context();
    expect(
      await condition.execute(
        ctx,
        { x: 1 },
        {
          match: 'any',
          rules: [
            { left: 1, operator: 'equals', right: 2 },
            { left: 1, operator: 'equals', right: 1 },
          ],
        },
      ),
    ).toEqual({ port: 'true', value: { x: 1 } });
    expect(
      await condition.execute(ctx, null, {
        rules: [
          { left: 1, operator: 'equals', right: 2 },
          { left: 1, operator: 'equals', right: 1 },
        ],
      }),
    ).toEqual({ port: 'false', value: null });
    expect(
      errOf(
        await condition.execute(ctx, null, {
          rules: [{ left: 'a', operator: 'lessThan', right: 1 }],
        }),
      )?.code,
    ).toBe('TYPE_MISMATCH');
  });
});

describe('Transform/JSON', () => {
  const { ctx } = context();
  it('builds, parses and stringifies', async () => {
    expect(
      await transformJson.execute(ctx, null, { operation: 'build', template: { a: [1] } }),
    ).toEqual({ port: 'main', value: { a: [1] } });
    expect(
      await transformJson.execute(ctx, null, { operation: 'parse', source: '{"a":1}' }),
    ).toEqual({ port: 'main', value: { a: 1 } });
    expect(
      await transformJson.execute(ctx, null, {
        operation: 'stringify',
        source: { a: 1 },
        pretty: true,
      }),
    ).toEqual({ port: 'main', value: '{\n  "a": 1\n}' });
  });
  it('reports TYPE_MISMATCH and INVALID_JSON', async () => {
    expect(
      errOf(await transformJson.execute(ctx, null, { operation: 'parse', source: 1 }))?.code,
    ).toBe('TYPE_MISMATCH');
    expect(
      errOf(await transformJson.execute(ctx, null, { operation: 'parse', source: '{' }))?.code,
    ).toBe('INVALID_JSON');
  });
});

describe('HTTP Request', () => {
  it('adds query parameters before a fragment, encoded', async () => {
    const r = context(() => ok('hi'));
    await httpRequest.execute(r.ctx, null, {
      url: 'https://a.test/p?x=1#top',
      query: { 'a b': 'c&d' },
    });
    expect(r.sent[0]?.url).toBe('https://a.test/p?x=1&a%20b=c%26d#top');
  });
  it('sends a JSON body with its content type, and records the operation first', async () => {
    const r = context(() => ok('{"id":1}', { 'content-type': 'application/json' }, 201));
    const result = await httpRequest.execute(r.ctx, null, {
      method: 'POST',
      url: 'https://a.test/n?token=s3cret',
      body: { type: 'json', value: { a: 1 } },
    });
    expect(r.sent[0]?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(new TextDecoder().decode(r.sent[0]?.body)).toBe('{"a":1}');
    expect(r.ops).toEqual([{ kind: 'http', summary: { method: 'POST', url: 'https://a.test/n' } }]); // no query values kept
    expect(r.dispatched).toBe(1);
    expect(result).toEqual({
      port: 'main',
      value: {
        status: 201,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        body: { id: 1 },
      },
    });
  });
  it('records no operation for a GET', async () => {
    const r = context(() => ok('x'));
    await httpRequest.execute(r.ctx, null, { url: 'https://a.test/' });
    expect(r.ops).toEqual([]);
  });
  it('reads the body as asked', async () => {
    const body = (format: string, text: string, ct = 'text/plain') => {
      const r = context(() => ok(text, { 'content-type': ct }));
      return httpRequest.execute(r.ctx, null, { url: 'https://a.test/', responseFormat: format });
    };
    expect(await body('auto', '{"a":1}', 'application/problem+json')).toMatchObject({
      value: { body: { a: 1 } },
    });
    expect(await body('auto', '{"a":1}')).toMatchObject({ value: { body: '{"a":1}' } });
    expect(await body('base64', 'hello')).toMatchObject({ value: { body: 'aGVsbG8=' } });
    expect(errOf(await body('json', 'nope'))?.code).toBe('INVALID_JSON');
  });
  it('reports an error status with what is known (OQ-6)', async () => {
    const get = context(() => ok('', { 'retry-after': '2' }, 503));
    const e1 = errOf(await httpRequest.execute(get.ctx, null, { url: 'https://a.test/' }));
    expect(e1).toMatchObject({
      code: 'HTTP_STATUS',
      retryable: true,
      outcome: 'none',
      details: { status: 503, retryAfterMs: 2000 },
    });
    const post = context(() => ok('', {}, 503));
    expect(
      errOf(await httpRequest.execute(post.ctx, null, { method: 'POST', url: 'https://a.test/' })),
    ).toMatchObject({ outcome: 'uncertain' });
    const kept = context(() => ok('nope', {}, 404));
    expect(
      await httpRequest.execute(kept.ctx, null, { url: 'https://a.test/', failOnHttpError: false }),
    ).toMatchObject({ port: 'main', value: { status: 404 } });
  });
  it('says whether a failed request was sent', async () => {
    const before = context(() => ({
      kind: 'failed',
      sent: false,
      reason: 'network',
      message: 'refused',
    }));
    expect(
      await httpRequest.execute(before.ctx, null, { method: 'POST', url: 'https://a.test/' }),
    ).toMatchObject({
      sent: false,
      error: { code: 'NETWORK_ERROR', outcome: 'none', retryable: true },
    });
    const after = context(() => ({
      kind: 'failed',
      sent: 'maybe',
      reason: 'network',
      message: 'reset',
    }));
    expect(
      await httpRequest.execute(after.ctx, null, { method: 'POST', url: 'https://a.test/' }),
    ).toMatchObject({ error: { outcome: 'uncertain', retryable: false } });
  });
  it('refuses an address that isn’t http or https, before sending', async () => {
    const r = context(() => ok(''));
    expect(errOf(await httpRequest.execute(r.ctx, null, { url: 'file:///etc/passwd' }))?.code).toBe(
      'TYPE_MISMATCH',
    );
    expect(r.sent).toEqual([]);
  });
  it('reports CAPABILITY_MISSING with no HTTP adapter', async () => {
    expect(
      errOf(await httpRequest.execute(context().ctx, null, { url: 'https://a.test/' }))?.code,
    ).toBe('CAPABILITY_MISSING');
  });
});

describe('Save File', () => {
  it('checks file names', () => {
    for (const bad of ['', '.env', '..', 'a/b', 'a\\b', 'a\u0000', 'x'.repeat(201)])
      expect(checkFilename(bad)).toBeDefined();
    expect(checkFilename('report 2026.json')).toBeUndefined();
  });
  it('guesses a MIME type from the extension', () => {
    expect(mimeTypeFor('a.JSON')).toBe('application/json');
    expect(mimeTypeFor('a')).toBe('application/octet-stream');
    expect(mimeTypeFor('a.weird')).toBe('application/octet-stream');
  });
  it('round-trips base64 strictly', () => {
    expect(toBase64(fromBase64('aGVsbG8=')!)).toBe('aGVsbG8=');
    expect(fromBase64('aGVsbG8')).toBeUndefined();
    expect(fromBase64('a$==')).toBeUndefined();
  });
  it('saves text, JSON and base64, recording the operation first', async () => {
    const files = folderFiles();
    const r = context(undefined, files);
    const res = await saveFile.execute(r.ctx, null, {
      filename: 'a.json',
      content: { a: 1 },
      format: 'json',
    });
    expect(res).toEqual({
      port: 'main',
      value: { filename: 'a.json', bytes: 7, mimeType: 'application/json', delivery: 'folder' },
    });
    expect(r.ops[0]).toMatchObject({ kind: 'file', summary: { filename: 'a.json', bytes: 7 } });
    expect(files.files.get('a.json')?.text).toBe('{"a":1}');
    expect(
      errOf(await saveFile.execute(r.ctx, null, { filename: 'a.txt', content: 1, format: 'text' }))
        ?.code,
    ).toBe('TYPE_MISMATCH');
    expect(
      errOf(
        await saveFile.execute(r.ctx, null, { filename: 'a.bin', content: '!!', format: 'base64' }),
      )?.code,
    ).toBe('TYPE_MISMATCH');
  });
  it('reports a write that may have happened as uncertain', async () => {
    const r = context(
      undefined,
      folderFiles({ failWith: { code: 'FILE_WRITE_FAILED', written: 'maybe' } }),
    );
    const res = await saveFile.execute(r.ctx, null, { filename: 'a.txt', content: 'x' });
    expect(res).toMatchObject({ error: { code: 'FILE_WRITE_FAILED', outcome: 'uncertain' } });
    expect('sent' in res).toBe(false);
  });
  it('takes its content as given (JSON value check)', async () => {
    const value: JsonValue = 'x';
    expect(
      await saveFile.execute(context().ctx, null, { filename: 'b.txt', content: value }),
    ).toMatchObject({ value: { delivery: 'offered' } });
  });
});
