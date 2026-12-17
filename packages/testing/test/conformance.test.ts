import { describe, expect, it } from 'vitest';
import { FIXTURES, runConformance, runFixture, type Profile } from '@nexus/testing';

// Proof 1 (Node half) and G1-3 on product code. The browser half runs in
// `pnpm run test:browsers` and must give the same digest.
describe('run fixtures (Node)', () => {
  const cases = FIXTURES.flatMap((f) =>
    (f.profiles ?? (['worker', 'pwa'] as Profile[])).map((p) => [f.name, p, f] as const),
  );
  it.each(cases)('%s [%s]', async (_name, profile, fixture) => {
    const result = await runFixture(fixture, profile);
    expect(result.failures).toEqual([]);
  });

  it('gives the same digest every time', async () => {
    const a = await runConformance('node');
    const b = await runConformance('node');
    expect(a.failed).toBe(0);
    expect(a.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(b.digest).toBe(a.digest);
  });

  it('notices a wrong expectation', async () => {
    const f = FIXTURES[0]!;
    const result = await runFixture({ ...f, expect: { run: { state: 'failed' } } }, 'worker');
    expect(result.pass).toBe(false);
  });
});
