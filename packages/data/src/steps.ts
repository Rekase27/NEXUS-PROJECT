/**
 * One set of rules for two kinds of store. SQLite answers at once; IndexedDB
 * answers later. Each rule is written once, as a generator that hands every
 * store call to whoever runs it: `runNow` for a store that answers at once,
 * `runLater` for one that doesn't.
 */
import type { Maybe } from '@nexus/storage';

export type Steps<T> = Generator<unknown, T, unknown>;

/** Waits for a store call inside a rule: `const x = yield* get(store.getSetting(key))`. */
export function* get<T>(value: Maybe<T>): Steps<T> {
  return (yield value) as T;
}

/** Runs a rule against a store that answers at once, and returns its result at once. */
export function runNow<T>(steps: Steps<T>): T {
  let next = steps.next();
  while (!next.done) {
    if (next.value instanceof Promise)
      throw new Error('This rule needs a store that answers at once.');
    next = steps.next(next.value);
  }
  return next.value;
}

/** Runs a rule against any store. A failed store call is thrown inside the rule, like any other. */
export async function runLater<T>(steps: Steps<T>): Promise<T> {
  let next = steps.next();
  while (!next.done) {
    let value: unknown;
    try {
      value = await next.value;
    } catch (error) {
      next = steps.throw(error);
      continue;
    }
    next = steps.next(value);
  }
  return next.value;
}

/** The same rules with every generator turned into an ordinary async function. */
export type AsPromises<T> = {
  readonly [K in keyof T]: T[K] extends (...args: infer A) => Steps<infer R>
    ? (...args: A) => Promise<R>
    : AsPromises<T[K]>;
};

export function asPromises<T extends object>(rules: T): AsPromises<T> {
  return Object.fromEntries(
    Object.entries(rules).map(([name, rule]) => [
      name,
      typeof rule === 'function'
        ? (...args: unknown[]) => runLater((rule as (...a: unknown[]) => Steps<unknown>)(...args))
        : asPromises(rule as object),
    ]),
  ) as AsPromises<T>;
}
