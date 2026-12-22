import { asPromises, get, runLater, runNow, type Steps } from '@nexus/data';
import { describe, expect, it } from 'vitest';

function* sum(a: number | Promise<number>, b: number | Promise<number>): Steps<number> {
  return (yield* get(a)) + (yield* get(b));
}
function* guarded(value: Promise<number>): Steps<string> {
  try {
    return String(yield* get(value));
  } catch (error) {
    return `caught ${(error as Error).message}`;
  }
}

describe('one rule, two kinds of store', () => {
  it('gives the same result at once and later', async () => {
    expect(runNow(sum(1, 2))).toBe(3);
    expect(await runLater(sum(1, 2))).toBe(3);
    expect(await runLater(sum(Promise.resolve(1), 2))).toBe(3);
  });
  it('refuses to run at once against a store that answers later', () => {
    expect(() => runNow(sum(Promise.resolve(1), 2))).toThrow(/answers at once/);
  });
  it('throws a failed store call inside the rule', async () => {
    expect(await runLater(guarded(Promise.reject(new Error('full'))))).toBe('caught full');
    await expect(runLater(sum(Promise.reject(new Error('full')), 1))).rejects.toThrow('full');
  });
  it('turns nested rules into async functions', async () => {
    const rules = asPromises({ sum, settings: { twice: (n: number) => sum(n, n) } });
    expect(await rules.sum(1, 2)).toBe(3);
    expect(await rules.settings.twice(4)).toBe(8);
  });
});
