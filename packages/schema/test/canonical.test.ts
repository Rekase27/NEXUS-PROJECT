// RFC 8785 and the definition hash (workflow spec §11.3; §15 item 7, Node side).
// The browser side of the same fixtures runs in Phase 3 with Playwright.
import { describe, expect, it } from 'vitest';
import { canonicalize, CanonicalizationError, definitionHash, sha256Hex } from '@nexus/schema';
import { loadFixtures, loadValid } from './helpers.js';

describe('canonicalize (RFC 8785)', () => {
  it('matches the RFC 8785 §3.2.2 example', () => {
    const input = JSON.parse(
      '{"numbers":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],' +
        '"string":"\\u20ac$\\u000F\\u000aA\'\\u0042\\u0022\\u005c\\\\\\"\\/","literals":[null,true,false]}',
    ) as unknown;
    expect(canonicalize(input)).toBe(
      '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],' +
        '"string":"€$\\u000f\\nA\'B\\"\\\\\\\\\\"/"}',
    );
  });

  it('sorts keys by UTF-16 code units (RFC 8785 §3.2.3)', () => {
    const keys = ['\u20ac', '\r', '\ufb33', '1', '\ud83d\ude00', '\u0080', '\u00f6'];
    const object = Object.fromEntries(keys.map((k, i) => [k, i]));
    // Checked on the text: JavaScript itself always lists the key "1" first.
    const expected = ['\r', '1', '\u0080', '\u00f6', '\u20ac', '\ud83d\ude00', '\ufb33'];
    expect(canonicalize(object)).toBe(
      `{${expected.map((k) => `${JSON.stringify(k)}:${keys.indexOf(k)}`).join(',')}}`,
    );
  });

  it('writes numbers the ECMAScript way', () => {
    expect(canonicalize([0, -0, 1, -1, 1e21, 1e-7, 0.1, 123456789012345680000, 5e-324])).toBe(
      '[0,0,1,-1,1e+21,1e-7,0.1,123456789012345680000,5e-324]',
    );
  });

  it('refuses values JSON cannot carry', () => {
    for (const bad of [
      NaN,
      Infinity,
      -Infinity,
      undefined,
      () => 1,
      10n,
      new Date(0),
      '\ud800',
      'a\udc00b',
    ]) {
      expect(() => canonicalize(bad)).toThrow(CanonicalizationError);
    }
  });

  it('nests objects and arrays without whitespace', () => {
    expect(canonicalize({ b: [1, { d: 1, c: 2 }], a: {} })).toBe('{"a":{},"b":[1,{"c":2,"d":1}]}');
  });
});

describe('definition hash (§11.3)', () => {
  it('sha256Hex matches the known value for "abc"', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  for (const { name, data } of loadFixtures<{ document: string; canonical: string; hash: string }>(
    'hash',
  )) {
    it(`${name}: matches the separate implementation's canonical form and hash`, async () => {
      const doc = loadValid(data.document);
      const { ui: _u, meta: _m, version: _v, ...definition } = doc;
      expect(canonicalize(definition)).toBe(data.canonical);
      expect(await definitionHash(doc)).toBe(data.hash);
    });
  }

  it('ignores ui, meta and version, but not the definition', async () => {
    const doc = loadValid('spec-3.1-daily-order-summary');
    const hash = await definitionHash(doc);
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    const moved = {
      ...doc,
      version: 99,
      ui: { positions: {} },
      meta: { createdAt: '2027-01-01T00:00:00Z' },
    };
    expect(await definitionHash(moved)).toBe(hash);
    const reordered = Object.fromEntries(Object.entries(doc).reverse());
    expect(await definitionHash(reordered)).toBe(hash);
    expect(await definitionHash({ ...doc, name: 'Renamed' })).not.toBe(hash);
  });
});
