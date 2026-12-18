/**
 * The worker's HTTP adapter and its network protections (security spec §8.2,
 * controls Proposed). A local server stands in for a public one: the tests
 * resolve names to it and tell the policy that its address is public.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type RunEvent } from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import { createMemoryStore } from '@nexus/storage';
import { fakeClock, seededIds } from '@nexus/testing';
import {
  addressAllowed,
  classifyAddress,
  nodeHttpAdapter,
  type BlockedRequest,
  type ResolvedAddress,
} from '../src/http.js';

let server: Server;
let port = 0;
const seen: { method: string; url: string; headers: IncomingMessage['headers']; body: string }[] =
  [];
let handler: (req: IncomingMessage, res: ServerResponse) => void = (_req, res) => res.end('ok');

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      handler(req, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const signal = () => new AbortController().signal;

/**
 * Names in the table resolve as given. The local server's address counts as
 * public for the test, as if it were a server on the internet.
 */
function testAdapter(
  table: Record<string, readonly string[]>,
  extra: { allowPrivateNetwork?: () => boolean; blocked?: BlockedRequest[] } = {},
) {
  let lookups = 0;
  const adapter = nodeHttpAdapter({
    resolve: (host) => {
      lookups++;
      const addresses = table[host];
      if (!addresses) return Promise.reject(new Error('not found'));
      return Promise.resolve(
        addresses.map((a): ResolvedAddress => ({ address: a, family: a.includes(':') ? 6 : 4 })),
      );
    },
    allow: (address, allowPrivate) =>
      address === '127.0.0.1' && !allowPrivate ? true : addressAllowed(address, allowPrivate),
    ...(extra.allowPrivateNetwork ? { allowPrivateNetwork: extra.allowPrivateNetwork } : {}),
    onBlocked: (e) => extra.blocked?.push(e),
  });
  return { adapter, lookups: () => lookups };
}

describe('address classes (security spec §8.2 control 1)', () => {
  const cases: [string, string][] = [
    ['127.0.0.1', 'loopback'],
    ['127.255.0.9', 'loopback'],
    ['::1', 'loopback'],
    ['0.0.0.0', 'unspecified'],
    ['0.1.2.3', 'unspecified'],
    ['::', 'unspecified'],
    ['10.1.2.3', 'private'],
    ['172.16.0.1', 'private'],
    ['172.31.255.255', 'private'],
    ['192.168.1.1', 'private'],
    ['fc00::1', 'private'],
    ['fd12:3456::1', 'private'],
    ['100.64.0.1', 'shared'],
    ['100.127.255.255', 'shared'],
    ['169.254.169.254', 'link-local'],
    ['fe80::1', 'link-local'],
    ['fe80::1%eth0', 'link-local'],
    ['224.0.0.1', 'multicast'],
    ['ff02::1', 'multicast'],
    ['255.255.255.255', 'reserved'],
    ['240.0.0.1', 'reserved'],
    ['192.0.2.1', 'reserved'],
    ['198.18.0.1', 'reserved'],
    ['2001:db8::1', 'reserved'],
    ['2001:0::1', 'reserved'],
    ['100::1', 'reserved'],
    ['::ffff:127.0.0.1', 'loopback'],
    ['::ffff:7f00:1', 'loopback'],
    ['::ffff:10.0.0.1', 'private'],
    ['::ffff:169.254.169.254', 'link-local'],
    ['::127.0.0.1', 'loopback'],
    ['64:ff9b::a9fe:a9fe', 'link-local'],
    ['2002:7f00:1::', 'loopback'],
    ['2002:0a00:0001::1', 'private'],
    ['8.8.8.8', 'public'],
    ['172.15.255.255', 'public'],
    ['172.32.0.0', 'public'],
    ['100.63.255.255', 'public'],
    ['100.128.0.0', 'public'],
    ['2606:4700::1111', 'public'],
    ['::ffff:8.8.8.8', 'public'],
    ['not-an-address', 'reserved'],
  ];
  for (const [address, cls] of cases)
    it(`${address} is ${cls}`, () => expect(classifyAddress(address)).toBe(cls));

  it('the private-network setting opens loopback, private and shared, never link-local or the rest', () => {
    for (const a of ['127.0.0.1', '10.0.0.1', '100.64.0.1', 'fd00::1', '::1'])
      expect([addressAllowed(a, false), addressAllowed(a, true)]).toEqual([false, true]);
    for (const a of ['169.254.169.254', 'fe80::1', '0.0.0.0', '224.0.0.1', '240.0.0.1', '::'])
      expect([addressAllowed(a, false), addressAllowed(a, true)]).toEqual([false, false]);
    expect(addressAllowed('8.8.8.8', false)).toBe(true);
  });
});

describe('the worker HTTP adapter', () => {
  it('sends to a checked address and returns the response', async () => {
    handler = (_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end('{"price":3}');
    };
    const { adapter } = testAdapter({ 'api.example.test': ['127.0.0.1'] });
    const result = await adapter.send(
      { method: 'GET', url: `http://api.example.test:${port}/price`, headers: { 'X-A': '1' } },
      signal(),
    );
    expect(result.kind).toBe('response');
    if (result.kind !== 'response') return;
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toBe('application/json');
    expect(new TextDecoder().decode(result.body)).toBe('{"price":3}');
    expect(seen.at(-1)?.headers.host).toBe(`api.example.test:${port}`);
  });

  it('refuses a host that resolves to a private address, before sending, and reports it', async () => {
    const blocked: BlockedRequest[] = [];
    const before = seen.length;
    const { adapter } = testAdapter({ 'intranet.example.test': ['10.0.0.5'] }, { blocked });
    const result = await adapter.send(
      { method: 'POST', url: `http://intranet.example.test:${port}/x`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', sent: false, reason: 'host-not-allowed' });
    expect(seen.length).toBe(before);
    expect(blocked).toEqual([
      {
        host: 'intranet.example.test',
        address: '10.0.0.5',
        addressClass: 'private',
        reason: 'address',
        redirect: 0,
      },
    ]);
  });

  it('refuses a host when any one of its addresses is blocked', async () => {
    const before = seen.length;
    const { adapter } = testAdapter({ 'mixed.example.test': ['127.0.0.1', '169.254.169.254'] });
    const result = await adapter.send(
      { method: 'GET', url: `http://mixed.example.test:${port}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', sent: false, reason: 'host-not-allowed' });
    expect(seen.length).toBe(before);
  });

  it('refuses address literals, IPv6 and IPv4-mapped included, without asking DNS', async () => {
    const { adapter, lookups } = testAdapter({});
    for (const url of [
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:9/',
      'http://[::ffff:127.0.0.1]:9/',
      'http://[fe80::1]/',
      'http://0.0.0.0:9/',
      'http://2130706433/', // 127.0.0.1 written as one number; URL parsing normalizes it
      'http://0x7f.1/',
    ]) {
      const result = await nodeHttpAdapter().send({ method: 'GET', url, headers: {} }, signal());
      expect(result, url).toMatchObject({
        kind: 'failed',
        sent: false,
        reason: 'host-not-allowed',
      });
    }
    expect(lookups()).toBe(0);
    void adapter;
  });

  it('really refuses loopback with the default policy and resolver', async () => {
    const result = await nodeHttpAdapter().send(
      { method: 'GET', url: `http://localhost:${port}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', sent: false, reason: 'host-not-allowed' });
  });

  it('the private-network setting lets a local test server through, read on every request', async () => {
    let on = false;
    const adapter = nodeHttpAdapter({ allowPrivateNetwork: () => on });
    const req = { method: 'GET', url: `http://127.0.0.1:${port}/`, headers: {} };
    handler = (_req, res) => res.end('local');
    expect((await adapter.send(req, signal())).kind).toBe('failed');
    on = true;
    expect((await adapter.send(req, signal())).kind).toBe('response');
  });

  it('only http and https', async () => {
    for (const url of ['ftp://example.test/a', 'file:///etc/passwd', 'gopher://example.test/']) {
      const result = await nodeHttpAdapter().send({ method: 'GET', url, headers: {} }, signal());
      expect(result, url).toMatchObject({
        kind: 'failed',
        sent: false,
        reason: 'host-not-allowed',
      });
    }
  });

  it('checks every redirect again: a public host redirecting to the metadata address is refused', async () => {
    const blocked: BlockedRequest[] = [];
    handler = (_req, res) => {
      res.statusCode = 302;
      res.setHeader('Location', 'http://169.254.169.254/latest/meta-data/');
      res.end();
    };
    const { adapter } = testAdapter({ 'a.example.test': ['127.0.0.1'] }, { blocked });
    const result = await adapter.send(
      { method: 'GET', url: `http://a.example.test:${port}/go`, headers: {} },
      signal(),
    );
    // The first request reached the server, so it can't be "not sent".
    expect(result).toMatchObject({ kind: 'failed', sent: 'maybe', reason: 'host-not-allowed' });
    expect(blocked[0]).toMatchObject({ address: '169.254.169.254', redirect: 1 });
  });

  it('re-resolves on every redirect, so a name that changes to a private address is caught (rebinding)', async () => {
    let n = 0;
    handler = (_req, res) => {
      res.statusCode = 307;
      res.setHeader('Location', `http://rebind.example.test:${port}/again`);
      res.end();
    };
    const adapter = nodeHttpAdapter({
      resolve: () => {
        n++;
        return Promise.resolve([{ address: n === 1 ? '127.0.0.1' : '10.0.0.1', family: 4 }]);
      },
      allow: (a) => a === '127.0.0.1' || addressAllowed(a, false),
    });
    const result = await adapter.send(
      { method: 'GET', url: `http://rebind.example.test:${port}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', reason: 'host-not-allowed' });
    expect(n).toBe(2);
  });

  it('follows at most five redirects', async () => {
    let hops = 0;
    handler = (_req, res) => {
      hops++;
      res.statusCode = 302;
      res.setHeader('Location', `/r${hops}`);
      res.end();
    };
    const { adapter } = testAdapter({ 'loop.example.test': ['127.0.0.1'] });
    const result = await adapter.send(
      { method: 'GET', url: `http://loop.example.test:${port}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', reason: 'network', sent: 'maybe' });
    expect(hops).toBe(6);
  });

  it('follows a redirect: 303 turns POST into GET; credentials are dropped on another origin', async () => {
    handler = (req, res) => {
      if (req.url === '/start') {
        res.statusCode = 303;
        res.setHeader('Location', `http://other.example.test:${port}/done`);
        res.end();
      } else res.end('done');
    };
    const { adapter } = testAdapter({
      'one.example.test': ['127.0.0.1'],
      'other.example.test': ['127.0.0.1'],
    });
    const result = await adapter.send(
      {
        method: 'POST',
        url: `http://one.example.test:${port}/start`,
        headers: {
          Authorization: 'Bearer fake-token',
          'Content-Type': 'text/plain',
          'X-Keep': 'k',
        },
        body: new TextEncoder().encode('hello'),
      },
      signal(),
    );
    expect(result.kind).toBe('response');
    const last = seen.at(-1);
    expect(last?.method).toBe('GET');
    expect(last?.body).toBe('');
    expect(last?.headers.authorization).toBeUndefined();
    expect(last?.headers['x-keep']).toBe('k');
    expect(seen.at(-2)?.body).toBe('hello');
  });

  it('stops reading past the body limit', async () => {
    handler = (_req, res) => res.end('x'.repeat(5000));
    const adapter = nodeHttpAdapter({
      maxBodyBytes: 1000,
      resolve: () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]),
      allow: () => true,
    });
    const result = await adapter.send(
      { method: 'GET', url: `http://big.example.test:${port}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', reason: 'too-large' });
  });

  it('a request stopped before it connects was not sent; one stopped after may have been', async () => {
    const early = new AbortController();
    early.abort();
    const { adapter } = testAdapter({ 'slow.example.test': ['127.0.0.1'] });
    const url = `http://slow.example.test:${port}/`;
    expect(await adapter.send({ method: 'POST', url, headers: {} }, early.signal)).toMatchObject({
      kind: 'failed',
      sent: false,
      reason: 'aborted',
    });
    handler = () => {
      /* never answers */
    };
    const late = new AbortController();
    const pending = adapter.send({ method: 'POST', url, headers: {} }, late.signal);
    await new Promise((r) => setTimeout(r, 100));
    late.abort();
    expect(await pending).toMatchObject({ kind: 'failed', sent: 'maybe', reason: 'aborted' });
  });

  it('a refused connection was not sent', async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const free = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));
    const { adapter } = testAdapter({ 'down.example.test': ['127.0.0.1'] });
    const result = await adapter.send(
      { method: 'POST', url: `http://down.example.test:${free}/`, headers: {} },
      signal(),
    );
    expect(result).toMatchObject({ kind: 'failed', sent: false, reason: 'network' });
  });
});

describe('HTTP Request in the worker', () => {
  it('a blocked address fails the node with HOST_NOT_ALLOWED, outcome none, before any operation is dispatched', async () => {
    const engine = createEngine({
      registry: defaultRegistry(),
      implementations: coreNodes,
      store: createMemoryStore<RunEvent>(),
      adapters: { http: nodeHttpAdapter() },
      clock: fakeClock(),
      ids: seededIds(),
      capabilities: ['network.outbound'],
    });
    const workflow = {
      format: 'nexus.workflow',
      schemaVersion: '1.0',
      id: 'wf_01JZ0000000000000000000950',
      version: 1,
      name: 'metadata',
      nodes: [
        { id: 'start', type: 'core.manual-trigger', typeVersion: 1, name: 'start', config: {} },
        {
          id: 'post',
          type: 'core.http-request',
          typeVersion: 1,
          name: 'post',
          config: { method: 'POST', url: 'http://169.254.169.254/latest/api/token' },
        },
      ],
      edges: [
        { id: 'e1', from: { node: 'start', port: 'main' }, to: { node: 'post', port: 'main' } },
      ],
    };
    const { runId } = await engine.submit({ workflow, submissionId: 'sub_ssrf' });
    const view = await engine.execute(runId);
    expect(view.state).toBe('failed');
    expect(view.nodes['post']?.error).toMatchObject({
      code: 'HOST_NOT_ALLOWED',
      outcome: 'none',
      category: 'network',
    });
    expect(Object.values(view.ops).map((o) => o.state)).not.toContain('uncertain');
  });
});
