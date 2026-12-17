/** Condition, version 1 (workflow spec §6.3). No regular expressions in the MVP. */
import { nexusError, type NodeImplementation } from '@nexus/engine';
import { MISSING } from '@nexus/schema';
import { deepEqual, typeOf } from './json.js';

interface Rule {
  readonly left: unknown;
  readonly operator: string;
  readonly right?: unknown;
}

class Mismatch extends Error {}

function isEmpty(v: unknown): boolean {
  return (
    v === null ||
    v === '' ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0)
  );
}

export function evaluateRule(rule: Rule): boolean {
  const { left: l, operator: op, right: r } = rule;
  if (op === 'exists') return l !== MISSING;
  if (op === 'notExists') return l === MISSING;
  // Every other operator is false when a side is missing.
  if (l === MISSING || r === MISSING) return false;
  const mismatch = (): never => {
    throw new Mismatch(`"${op}" can't compare ${typeOf(l)} with ${typeOf(r)}.`);
  };
  switch (op) {
    case 'equals':
      return deepEqual(l, r);
    case 'notEquals':
      return !deepEqual(l, r);
    case 'greaterThan':
    case 'greaterOrEqual':
    case 'lessThan':
    case 'lessOrEqual': {
      if (!(
        (typeof l === 'number' && typeof r === 'number') ||
        (typeof l === 'string' && typeof r === 'string')
      ))
        mismatch();
      // Text compares by Unicode code point.
      const cmp =
        typeof l === 'string' ? compareCodePoints(l, r as string) : (l as number) - (r as number);
      return op === 'greaterThan'
        ? cmp > 0
        : op === 'greaterOrEqual'
          ? cmp >= 0
          : op === 'lessThan'
            ? cmp < 0
            : cmp <= 0;
    }
    case 'contains':
    case 'notContains': {
      let has = false;
      if (typeof l === 'string' && typeof r === 'string') has = l.includes(r);
      else if (Array.isArray(l)) has = l.some((x) => deepEqual(x, r));
      else mismatch();
      return op === 'contains' ? has : !has;
    }
    case 'startsWith':
    case 'endsWith':
      if (typeof l !== 'string' || typeof r !== 'string') mismatch();
      return op === 'startsWith'
        ? (l as string).startsWith(r as string)
        : (l as string).endsWith(r as string);
    case 'isEmpty':
      return isEmpty(l);
    case 'isNotEmpty':
      return !isEmpty(l);
    case 'isTrue':
      return l === true;
    case 'isFalse':
      return l === false;
    default:
      throw new Error(`Unknown operator ${op}.`); // validation refuses it first
  }
}

function compareCodePoints(a: string, b: string): number {
  const ca = [...a];
  const cb = [...b];
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    const d = (ca[i]?.codePointAt(0) ?? 0) - (cb[i]?.codePointAt(0) ?? 0);
    if (d !== 0) return d;
  }
  return ca.length - cb.length;
}

export const condition: NodeImplementation = {
  type: 'core.condition',
  typeVersion: 1,
  execute(_ctx, input, config) {
    const rules = config['rules'] as readonly Rule[];
    try {
      const results = rules.map(evaluateRule);
      const holds = config['match'] === 'any' ? results.some(Boolean) : results.every(Boolean);
      return Promise.resolve({ port: holds ? 'true' : 'false', value: input });
    } catch (error) {
      if (!(error instanceof Mismatch)) throw error;
      return Promise.resolve({
        error: nexusError('TYPE_MISMATCH', error.message, 'data', {
          hint: 'Compare values of the same type; NEXUS never converts them silently.',
        }),
      });
    }
  },
};
