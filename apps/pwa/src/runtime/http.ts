/**
 * HTTP from the app: the browser's own `fetch`.
 *
 * What a browser hides (Gate 3a plan F2, F3): it doesn't say why a request
 * failed, and a request that failed may still have reached the server. So
 * once `fetch` is called, a failure is always "may have been sent". Nor can
 * the app see the address behind a host name; the browser's own rules apply.
 */
import {
  MAX_VALUE_BYTES,
  type AbortSignalLike,
  type HttpAdapter,
  type HttpRequestSpec,
  type HttpResult,
} from '@nexus/engine';

const failed = (
  sent: false | 'maybe',
  reason: Extract<HttpResult, { kind: 'failed' }>['reason'],
  message: string,
): HttpResult => ({ kind: 'failed', sent, reason, message });

/** Reads the body, but never more than NEXUS can keep. Undefined when it is bigger. */
async function readLimited(response: Response): Promise<Uint8Array | undefined> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_VALUE_BYTES) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

/** ASSUMPTION: longer than a page takes to go, once it has begun to. */
const LEAVING_MS = 5000;

export function browserHttp(): HttpAdapter {
  // On a reload, Safari's engine cuts requests before the page is gone. That
  // isn't the service failing, so such a failure waits: if the page goes, the
  // run is found interrupted; if it stays, the failure counts after all.
  let leaving = -Infinity;
  addEventListener('beforeunload', () => (leaving = performance.now()));
  const unlessLeaving = async (stop: AbortSignal) => {
    const wait = leaving + LEAVING_MS - performance.now();
    if (wait <= 0 || stop.aborted) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, wait);
      stop.addEventListener('abort', () => resolve(), { once: true });
    });
  };
  return {
    async send(spec: HttpRequestSpec, signal: AbortSignalLike): Promise<HttpResult> {
      if (signal.aborted) return failed(false, 'aborted', 'stopped');
      const stop = new AbortController();
      const onAbort = () => stop.abort();
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        let request: Request;
        try {
          if (new URL(spec.url).protocol !== 'https:')
            return failed(
              false,
              'blocked-or-unreachable',
              'the app can call https:// addresses only',
            );
          request = new Request(spec.url, {
            method: spec.method,
            headers: { ...spec.headers },
            ...(spec.body ? { body: spec.body as Uint8Array<ArrayBuffer> } : {}),
            // Never the user's cookies or sign-ins for that site, nor where the request came from.
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            cache: 'no-store',
            signal: stop.signal,
          });
        } catch (error) {
          // The browser refused to make the request: it never left.
          return failed(false, 'network', (error as Error).message);
        }
        try {
          const response = await fetch(request);
          const body = await readLimited(response);
          if (!body) return failed('maybe', 'too-large', 'the response is too big');
          return {
            kind: 'response',
            status: response.status,
            statusText: response.statusText,
            headers: Object.fromEntries(response.headers),
            body,
          };
        } catch (error) {
          await unlessLeaving(stop.signal);
          return signal.aborted
            ? failed('maybe', 'aborted', 'stopped')
            : failed('maybe', 'blocked-or-unreachable', (error as Error).message);
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },
  };
}
