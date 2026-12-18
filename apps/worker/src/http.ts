/**
 * The worker's HTTP adapter, with the network protections of security spec
 * §8.2 (controls Proposed; the exact reserved-range list is Open, OQ-S4).
 *
 * - Only http: and https:.
 * - The host is resolved here, every address it resolves to is checked, and
 *   the connection goes only to a checked address (no second lookup).
 * - Redirects are followed by hand, at most five (workflow spec §6.2), and
 *   each new address is checked again.
 * - A refused address fails with `host-not-allowed` before anything is sent.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import {
  MAX_VALUE_BYTES,
  type AbortSignalLike,
  type HttpAdapter,
  type HttpResult,
} from '@nexus/engine';
import { isSecretHeaderName } from '@nexus/schema';

// ------------------------------------------------------------ address policy

/**
 * Why an address is refused. `private` covers what the private-network
 * setting can allow; the others are refused whatever the setting.
 */
export type AddressClass =
  | 'public'
  | 'loopback'
  | 'private'
  | 'shared'
  | 'link-local'
  | 'unspecified'
  | 'multicast'
  | 'reserved';

/** Ranges the private-network setting opens (§8.2 control 3). ASSUMPTION: link-local (cloud metadata) never opens. */
const OPENED_BY_SETTING: ReadonlySet<AddressClass> = new Set(['loopback', 'private', 'shared']);

function v4ToInt(address: string): number | undefined {
  const parts = address.split('.');
  if (parts.length !== 4) return undefined;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return undefined;
    const v = Number(part);
    if (v > 255) return undefined;
    n = n * 256 + v;
  }
  return n;
}

const inV4 = (n: number, base: string, bits: number): boolean => {
  const b = v4ToInt(base) as number;
  const size = 2 ** (32 - bits);
  return Math.floor(n / size) === Math.floor(b / size);
};

function classifyV4(address: string): AddressClass {
  const n = v4ToInt(address);
  if (n === undefined) return 'reserved';
  if (inV4(n, '0.0.0.0', 8)) return 'unspecified';
  if (inV4(n, '127.0.0.0', 8)) return 'loopback';
  if (inV4(n, '10.0.0.0', 8) || inV4(n, '172.16.0.0', 12) || inV4(n, '192.168.0.0', 16))
    return 'private';
  if (inV4(n, '100.64.0.0', 10)) return 'shared';
  if (inV4(n, '169.254.0.0', 16)) return 'link-local';
  if (inV4(n, '224.0.0.0', 4)) return 'multicast';
  // ASSUMPTION (OQ-S4): IANA special-purpose blocks that are never a public server.
  if (
    inV4(n, '192.0.0.0', 24) || // IETF protocol assignments
    inV4(n, '192.0.2.0', 24) || // documentation
    inV4(n, '198.51.100.0', 24) ||
    inV4(n, '203.0.113.0', 24) ||
    inV4(n, '192.88.99.0', 24) || // 6to4 relay anycast
    inV4(n, '198.18.0.0', 15) || // benchmarking
    inV4(n, '240.0.0.0', 4) // reserved, and broadcast
  )
    return 'reserved';
  return 'public';
}

/** Parses an IPv6 address into eight 16-bit groups. */
function v6Groups(address: string): number[] | undefined {
  let text = address.toLowerCase();
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  // A trailing dotted IPv4 part becomes two groups.
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    const n = v4ToInt(tail);
    if (n === undefined) return undefined;
    text = `${text.slice(0, lastColon + 1)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  const parse = (part: string) => (part === '' ? [] : part.split(':'));
  const head = parse(halves[0] ?? '');
  const rest = halves.length === 2 ? parse(halves[1] ?? '') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  const groups: number[] = [];
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return undefined;
    groups.push(parseInt(g, 16));
  }
  return groups;
}

const v4From = (hi: number, lo: number) => `${hi >>> 8}.${hi & 0xff}.${lo >>> 8}.${lo & 0xff}`;

function classifyV6(address: string): AddressClass {
  const g = v6Groups(address);
  if (!g) return 'reserved';
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  const zeroTo5 = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (zeroTo5 && g5 === 0 && g6 === 0 && g7 === 0) return 'unspecified';
  if (zeroTo5 && g5 === 0 && g6 === 0 && g7 === 1) return 'loopback';
  // IPv4-mapped (::ffff:a.b.c.d) and the deprecated IPv4-compatible (::a.b.c.d): the IPv4 rules apply.
  if (zeroTo5 && g5 === 0xffff) return classifyV4(v4From(g6, g7));
  if (zeroTo5 && g5 === 0) return classifyV4(v4From(g6, g7));
  // NAT64 (64:ff9b::/96) and 6to4 (2002::/16) carry an IPv4 address: check it.
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0)
    return classifyV4(v4From(g6, g7));
  if (g0 === 0x2002) return classifyV4(v4From(g1, g2));
  if ((g0 & 0xfe00) === 0xfc00) return 'private';
  if ((g0 & 0xffc0) === 0xfe80) return 'link-local';
  if ((g0 & 0xff00) === 0xff00) return 'multicast';
  // ASSUMPTION (OQ-S4): only global unicast (2000::/3) is public, less documentation
  // (2001:db8::/32), Teredo (2001::/32, which hides an IPv4 address) and ORCHID (2001:10::/28, 2001:20::/28).
  if ((g0 & 0xe000) !== 0x2000) return 'reserved';
  if (
    g0 === 0x2001 &&
    (g1 === 0x0db8 || g1 === 0 || (g1 & 0xffe0) === 0x0010 || (g1 & 0xfff0) === 0x0020)
  )
    return 'reserved';
  return 'public';
}

/** Classifies an IP address (security spec §8.2 control 1). Anything unparseable is `reserved`. */
export function classifyAddress(address: string): AddressClass {
  const version = isIP(address.split('%')[0] ?? '');
  if (version === 4) return classifyV4(address);
  if (version === 6) return classifyV6(address);
  return 'reserved';
}

/** Whether a connection to this address is allowed. */
export function addressAllowed(address: string, allowPrivateNetwork: boolean): boolean {
  const cls = classifyAddress(address);
  return cls === 'public' || (allowPrivateNetwork && OPENED_BY_SETTING.has(cls));
}

// ------------------------------------------------------------ adapter

export interface ResolvedAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

/** A refused request, for the audit log (security spec §12). Hosts only: no path, query or header. */
export interface BlockedRequest {
  readonly host: string;
  readonly address?: string;
  readonly addressClass?: AddressClass;
  readonly reason: 'scheme' | 'address';
  readonly redirect: number;
}

export interface NodeHttpOptions {
  /** Read on every request, so a change takes effect at once. Default off (§8.2 control 3). */
  readonly allowPrivateNetwork?: () => boolean;
  /** Test seam: name resolution. Default: the system resolver, every address. */
  readonly resolve?: (host: string) => Promise<readonly ResolvedAddress[]>;
  /** Test seam: the address policy. Default: `addressAllowed`. */
  readonly allow?: (address: string, allowPrivateNetwork: boolean) => boolean;
  readonly maxRedirects?: number;
  readonly maxBodyBytes?: number;
  /** Called for each refused request, for the audit log. */
  readonly onBlocked?: (event: BlockedRequest) => void;
}

const systemResolve = async (host: string): Promise<readonly ResolvedAddress[]> =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((a) => ({
    address: a.address,
    family: a.family === 6 ? 6 : 4,
  }));

/** Headers not carried to another origin on a redirect (as fetch does), and secret-named ones. */
const dropOnCrossOrigin = (name: string) =>
  ['authorization', 'proxy-authorization', 'cookie'].includes(name.toLowerCase()) ||
  isSecretHeaderName(name);

type Hop =
  | { kind: 'response'; res: IncomingMessage; body: Uint8Array }
  | { kind: 'redirect'; res: IncomingMessage; location: string }
  | { kind: 'failed'; result: Extract<HttpResult, { kind: 'failed' }> };

const failed = (
  sent: false | 'maybe',
  reason: Extract<HttpResult, { kind: 'failed' }>['reason'],
  message: string,
): Extract<HttpResult, { kind: 'failed' }> => ({ kind: 'failed', sent, reason, message });

function flattenHeaders(res: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(res.headers)) {
    if (value === undefined) continue;
    out[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

export function nodeHttpAdapter(options: NodeHttpOptions = {}): HttpAdapter {
  const resolve = options.resolve ?? systemResolve;
  const allow = options.allow ?? addressAllowed;
  const maxRedirects = options.maxRedirects ?? 5;
  const maxBody = options.maxBodyBytes ?? MAX_VALUE_BYTES;

  /** One request to one checked address. */
  function hop(
    url: URL,
    target: ResolvedAddress,
    method: string,
    headers: Record<string, string>,
    body: Uint8Array | undefined,
    signal: AbortSignalLike,
    alreadySent: boolean,
  ): Promise<Hop> {
    return new Promise<Hop>((settle) => {
      let connected = alreadySent;
      let done = false;
      const finish = (h: Hop) => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
        settle(h);
      };
      // The connection goes to the checked address only: this lookup never asks DNS again.
      const pinned: LookupFunction = (_host, opts, callback) => {
        const cb = callback as (...args: unknown[]) => void;
        if ((opts as { all?: boolean }).all)
          cb(null, [{ address: target.address, family: target.family }]);
        else cb(null, target.address, target.family);
      };
      const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
      const req = send(url, {
        method,
        headers,
        agent: false,
        lookup: pinned,
      });
      const onAbort = () => {
        req.destroy();
        finish({
          kind: 'failed',
          result: failed(connected ? 'maybe' : false, 'aborted', 'stopped'),
        });
      };
      signal.addEventListener('abort', onAbort, { once: true });
      req.on('socket', (socket) => {
        // Before the connection opens, nothing has left the runtime (R1).
        socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', () => {
          connected = true;
        });
        if (!(socket as { connecting?: boolean }).connecting) connected = true;
      });
      req.on('error', (error) => {
        finish({
          kind: 'failed',
          result: failed(connected ? 'maybe' : false, 'network', error.message),
        });
      });
      req.on('response', (res) => {
        connected = true;
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && typeof location === 'string') {
          res.resume();
          finish({ kind: 'redirect', res, location });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBody) {
            req.destroy();
            finish({
              kind: 'failed',
              result: failed('maybe', 'too-large', `The response is bigger than ${maxBody} bytes.`),
            });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          finish({ kind: 'response', res, body: new Uint8Array(Buffer.concat(chunks)) }),
        );
        res.on('error', (error) =>
          finish({ kind: 'failed', result: failed('maybe', 'network', error.message) }),
        );
      });
      if (body) req.write(body);
      req.end();
    });
  }

  return {
    async send(request, signal): Promise<HttpResult> {
      let url: URL;
      try {
        url = new URL(request.url);
      } catch {
        return failed(false, 'network', 'The address isn’t valid.');
      }
      let method = request.method.toUpperCase();
      let headers: Record<string, string> = { ...request.headers };
      let body = request.body;
      let sent = false;
      const blocked = (event: BlockedRequest, message: string): HttpResult => {
        options.onBlocked?.(event);
        return failed(sent ? 'maybe' : false, 'host-not-allowed', message);
      };

      for (let redirect = 0; ; redirect++) {
        if (signal.aborted) return failed(sent ? 'maybe' : false, 'aborted', 'stopped');
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          return blocked(
            { host: url.host, reason: 'scheme', redirect },
            `only http and https are allowed, not ${url.protocol}`,
          );
        }
        const host = url.hostname.replace(/^\[|\]$/g, '');
        const allowPrivate = options.allowPrivateNetwork?.() ?? false;
        let addresses: readonly ResolvedAddress[];
        const literal = isIP(host);
        if (literal) {
          addresses = [{ address: host, family: literal === 6 ? 6 : 4 }];
        } else {
          try {
            addresses = await resolve(host);
          } catch (error) {
            return failed(
              sent ? 'maybe' : false,
              'network',
              `${host} couldn’t be found: ${(error as Error).message}`,
            );
          }
          if (addresses.length === 0)
            return failed(sent ? 'maybe' : false, 'network', `${host} couldn’t be found.`);
        }
        // Every address is checked: a host with one private address is refused (§8.2 control 2).
        const refused = addresses.find((a) => !allow(a.address, allowPrivate));
        if (refused) {
          const addressClass = classifyAddress(refused.address);
          return blocked(
            { host, address: refused.address, addressClass, reason: 'address', redirect },
            `${host} is a ${addressClass} network address`,
          );
        }
        const target = addresses[0] as ResolvedAddress;
        const result = await hop(url, target, method, headers, body, signal, sent);
        if (result.kind === 'failed') return result.result;
        sent = true;
        if (result.kind === 'response') {
          return {
            kind: 'response',
            status: result.res.statusCode ?? 0,
            statusText: result.res.statusMessage ?? '',
            headers: flattenHeaders(result.res),
            body: result.body,
          };
        }
        if (redirect >= maxRedirects)
          return failed('maybe', 'network', `more than ${maxRedirects} redirects`);
        const next = new URL(result.location, url);
        const status = result.res.statusCode ?? 0;
        if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
          method = method === 'HEAD' ? 'HEAD' : 'GET';
          body = undefined;
          headers = Object.fromEntries(
            Object.entries(headers).filter(
              ([k]) => !['content-type', 'content-length'].includes(k.toLowerCase()),
            ),
          );
        }
        if (next.origin !== url.origin) {
          headers = Object.fromEntries(
            Object.entries(headers).filter(([k]) => !dropOnCrossOrigin(k)),
          );
        }
        url = next;
      }
    },
  };
}
