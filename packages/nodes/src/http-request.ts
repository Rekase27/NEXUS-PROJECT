/**
 * HTTP Request, version 1 (workflow spec §6.2), with D-075's outcome rules
 * (OQ-6). It reaches the network only through the host's HttpAdapter.
 */
import {
  httpStatusOutcome,
  isTransientStatus,
  MAX_VALUE_BYTES,
  nexusError,
  parseRetryAfter,
  type AbortReason,
  type HttpResult,
  type NexusError,
  type NodeContext,
  type NodeImplementation,
  type NodeResult,
} from '@nexus/engine';
import { decodeUtf8, toBase64, utf8 } from './bytes.js';
import { asJson } from './json.js';

interface Body {
  readonly type: 'none' | 'json' | 'text';
  readonly value?: unknown;
  readonly contentType?: string;
}

function withQuery(url: string, query: Record<string, string>): string {
  const pairs = Object.entries(query).map(
    ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
  );
  if (pairs.length === 0) return url;
  const hash = url.indexOf('#');
  const base = hash === -1 ? url : url.slice(0, hash);
  const fragment = hash === -1 ? '' : url.slice(hash);
  return `${base}${base.includes('?') ? '&' : '?'}${pairs.join('&')}${fragment}`;
}

function stopCode(ctx: NodeContext): 'TIMEOUT' | 'CANCELLED' | undefined {
  return ctx.signal.aborted
    ? ((ctx.signal.reason as AbortReason | undefined)?.code ?? 'CANCELLED')
    : undefined;
}

function failure(
  result: Extract<HttpResult, { kind: 'failed' }>,
  ctx: NodeContext,
  external: boolean,
): NodeResult {
  const notSent = result.sent === false;
  // Not sent: nothing happened outside. Maybe sent: a request with effects is uncertain (R1).
  const outcome = notSent || !external ? 'none' : 'uncertain';
  const retryable = outcome === 'none';
  const stopped = stopCode(ctx);
  let error: NexusError;
  if (stopped === 'CANCELLED') {
    error = nexusError('CANCELLED', 'The request was cancelled.', 'cancelled', { outcome });
  } else if (stopped === 'TIMEOUT' || result.reason === 'aborted') {
    error = nexusError('TIMEOUT', 'The server didn’t answer in time.', 'timeout', {
      outcome,
      retryable,
      hint: 'Check whether the service is slow or down.',
    });
  } else if (result.reason === 'too-large') {
    error = nexusError(
      'VALUE_TOO_LARGE',
      `The response is bigger than ${MAX_VALUE_BYTES} bytes.`,
      'data',
      {
        outcome: external ? 'applied' : 'none',
        hint: 'Ask the service for less data.',
      },
    );
  } else if (result.reason === 'host-not-allowed') {
    // Security spec §8.2 (controls Proposed): refused by the runtime's address check.
    error = nexusError(
      'HOST_NOT_ALLOWED',
      `The request was refused: ${result.message}`,
      'network',
      {
        outcome,
        hint: 'NEXUS doesn’t send requests to local or private network addresses unless the private-network setting is on.',
      },
    );
  } else if (result.reason === 'blocked-or-unreachable') {
    // C-131: a browser reports a CORS refusal and an unreachable server the same way.
    error = nexusError(
      'NETWORK_BLOCKED_OR_UNREACHABLE',
      'The browser couldn’t reach the server, or the server doesn’t allow requests from browsers.',
      'network',
      {
        outcome,
        retryable,
        hint: 'Check the address. If it is right, run this workflow in the worker, which isn’t limited by browser rules.',
      },
    );
  } else {
    error = nexusError('NETWORK_ERROR', `The request failed: ${result.message}`, 'network', {
      outcome,
      retryable,
      hint: 'Check the address and the connection.',
    });
  }
  return notSent ? { error, sent: false } : { error };
}

function readBody(
  format: string,
  headers: Readonly<Record<string, string>>,
  bytes: Uint8Array,
): { value: unknown } | { error: NexusError } {
  const contentType = headers['content-type'] ?? '';
  const wantJson = format === 'json' || (format === 'auto' && /[/+]json\b/i.test(contentType));
  if (format === 'base64') return { value: toBase64(bytes) };
  const text = decodeUtf8(bytes);
  if (text === undefined) {
    return {
      error: nexusError('INVALID_JSON', 'The response isn’t valid UTF-8 text.', 'data', {
        hint: 'Set responseFormat to "base64" for binary data.',
      }),
    };
  }
  if (!wantJson || (format === 'auto' && text === '')) return { value: text };
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return {
      error: nexusError(
        'INVALID_JSON',
        'The response says it is JSON, but it isn’t valid JSON.',
        'data',
        { hint: 'Set responseFormat to "text" to read it as text.' },
      ),
    };
  }
}

export const httpRequest: NodeImplementation = {
  type: 'core.http-request',
  typeVersion: 1,
  async execute(ctx, _input, config) {
    const method = typeof config['method'] === 'string' ? config['method'] : 'GET';
    const external = method !== 'GET' && method !== 'HEAD';
    const rawUrl = config['url'];
    if (typeof rawUrl !== 'string' || !/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(rawUrl)) {
      return {
        error: nexusError(
          'TYPE_MISMATCH',
          'The address must be a full http:// or https:// address.',
          'data',
          { hint: 'Check what the URL’s references produce.' },
        ),
        sent: false,
      };
    }
    const url = withQuery(rawUrl, (config['query'] ?? {}) as Record<string, string>);
    const headers: Record<string, string> = {
      ...((config['headers'] ?? {}) as Record<string, string>),
    };
    const hasHeader = (name: string) => Object.keys(headers).some((h) => h.toLowerCase() === name);
    const body = (config['body'] ?? { type: 'none' }) as Body;
    let payload: Uint8Array | undefined;
    if (body.type === 'json') {
      payload = utf8(JSON.stringify(body.value ?? null));
      if (!hasHeader('content-type')) headers['Content-Type'] = 'application/json';
    } else if (body.type === 'text') {
      payload = utf8(String(body.value));
      if (!hasHeader('content-type'))
        headers['Content-Type'] = body.contentType ?? 'text/plain; charset=utf-8';
    }
    const http = ctx.adapters.http;
    if (!http) {
      return {
        error: nexusError(
          'CAPABILITY_MISSING',
          'This runtime has no way to send HTTP requests.',
          'capability',
        ),
        sent: false,
      };
    }
    // Connector spec §7 rule 4: record before acting. Only the address without
    // its query string is recorded, so no parameter value is kept.
    const op = external
      ? await ctx.recordOperation({
          kind: 'http',
          summary: { method, url: rawUrl.split(/[?#]/)[0] ?? '' },
        })
      : undefined;
    if (stopCode(ctx))
      return failure(
        { kind: 'failed', sent: false, reason: 'aborted', message: 'stopped' },
        ctx,
        external,
      );
    await op?.dispatching();
    const result = await http.send(
      { method, url, headers, ...(payload ? { body: payload } : {}) },
      ctx.signal,
    );
    if (result.kind === 'failed') return failure(result, ctx, external);

    if (result.body.length > MAX_VALUE_BYTES) {
      return {
        error: nexusError(
          'VALUE_TOO_LARGE',
          `The response is ${result.body.length} bytes; the limit is ${MAX_VALUE_BYTES}.`,
          'data',
          { outcome: external ? 'applied' : 'none', hint: 'Ask the service for less data.' },
        ),
      };
    }
    if (result.status >= 400 && config['failOnHttpError'] !== false) {
      const retryAfterMs = parseRetryAfter(result.headers['retry-after'], ctx.adapters.clock.now());
      return {
        error: nexusError(
          'HTTP_STATUS',
          `The server answered ${result.status}${result.statusText ? ` ${result.statusText}` : ''}.`,
          'http',
          {
            retryable: isTransientStatus(result.status),
            outcome: httpStatusOutcome(result.status, !external),
            hint:
              result.status >= 500
                ? 'The service had a problem. Try again later.'
                : 'Check the address, the method and what is sent.',
            details: {
              status: result.status,
              ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
            },
          },
        ),
      };
    }
    const read =
      method === 'HEAD'
        ? { value: '' }
        : readBody(
            typeof config['responseFormat'] === 'string' ? config['responseFormat'] : 'auto',
            result.headers,
            result.body,
          );
    if ('error' in read)
      return { error: { ...read.error, outcome: external ? 'applied' : 'none' } };
    return {
      port: 'main',
      value: {
        status: result.status,
        statusText: result.statusText,
        headers: { ...result.headers },
        body: asJson(read.value),
      },
    };
  },
};
