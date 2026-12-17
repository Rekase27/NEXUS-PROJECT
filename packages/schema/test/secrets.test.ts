// Workflow spec §6.2 and §8; security spec §6.4 (its extra names are Proposed).
import { describe, expect, it } from 'vitest';
import { isForbiddenHeader, isSecretHeaderName, isSecretName } from '@nexus/schema';

describe('forbidden headers (Fetch standard list)', () => {
  it.each([
    'Accept-Charset',
    'Accept-Encoding',
    'Access-Control-Request-Headers',
    'Access-Control-Request-Method',
    'Connection',
    'Content-Length',
    'Cookie',
    'Cookie2',
    'Date',
    'DNT',
    'Expect',
    'Host',
    'Keep-Alive',
    'Origin',
    'Referer',
    'Set-Cookie',
    'TE',
    'Trailer',
    'Transfer-Encoding',
    'Upgrade',
    'Via',
    'Sec-Fetch-Mode',
    'sec-ch-ua',
    'Proxy-Authorization',
    'proxy-anything',
  ])('refuses %s, in any letter case', (name) => {
    expect(isForbiddenHeader(name, 'x')).toBe(true);
    expect(isForbiddenHeader(name.toUpperCase(), 'x')).toBe(true);
  });

  it('refuses method-override headers only with CONNECT, TRACE or TRACK', () => {
    for (const h of ['X-HTTP-Method', 'X-HTTP-Method-Override', 'X-Method-Override']) {
      expect(isForbiddenHeader(h, 'trace')).toBe(true);
      expect(isForbiddenHeader(h, 'GET, CONNECT')).toBe(true);
      expect(isForbiddenHeader(h, 'PATCH')).toBe(false);
    }
  });

  it.each(['Accept', 'Content-Type', 'User-Agent', 'X-Request-Id', 'Secure-Thing', 'Proxyish'])(
    'allows %s',
    (name) => {
      expect(isForbiddenHeader(name, 'x')).toBe(false);
    },
  );
});

describe('secret-looking names', () => {
  it.each([
    'Authorization',
    'proxy-authorization',
    'X-API-Key',
    'api-key',
    'Cookie',
    'X-Auth-Token',
    'X-Session-Token',
  ])('header %s', (name) => expect(isSecretHeaderName(name)).toBe(true));

  it.each([
    'token',
    'clientSecret',
    'PASSWORD',
    'db_passwd',
    'apikey',
    'my_api_key',
    'x-api-key',
    'private_key',
    'aws_access_key',
  ])('parameter or variable %s', (name) => expect(isSecretName(name)).toBe(true));

  it.each(['Accept', 'day', 'apiBase', 'author', 'pass', 'key'])('allows %s', (name) => {
    expect(isSecretHeaderName(name)).toBe(false);
    expect(isSecretName(name)).toBe(false);
  });
});
