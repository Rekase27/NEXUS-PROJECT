/**
 * JSON Canonicalization Scheme (RFC 8785) and the definition hash
 * (workflow spec §11.3). Written here rather than added as a dependency, as
 * the spec says. Same input, same bytes, in every runtime.
 */
import { isPlainObject } from './pointer.js';

export class CanonicalizationError extends Error {
  override readonly name = 'CanonicalizationError';
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function canonicalize(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new CanonicalizationError('Numbers must be finite.');
      // RFC 8785 §3.2.2.3 uses ECMAScript's Number serialization; -0 becomes 0.
      return Object.is(value, -0) ? '0' : String(value);
    case 'string':
      if (LONE_SURROGATE.test(value)) {
        throw new CanonicalizationError('Strings must be valid Unicode (no lone surrogates).');
      }
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v)).join(',')}]`;
      const proto: unknown = Object.getPrototypeOf(value);
      if (!isPlainObject(value) || (proto !== Object.prototype && proto !== null)) {
        throw new CanonicalizationError('Only JSON values can be canonicalized.');
      }
      // Sort by UTF-16 code units, which is JavaScript's default string order.
      const keys = Object.keys(value).sort();
      return `{${keys.map((k) => `${canonicalize(k)}:${canonicalize(value[k])}`).join(',')}}`;
    }
    default:
      throw new CanonicalizationError(`A ${typeof value} is not a JSON value.`);
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `sha256:` + hex of the canonical document without `ui`, `meta` and `version`. */
export async function definitionHash(workflow: Record<string, unknown>): Promise<string> {
  const { ui: _ui, meta: _meta, version: _version, ...definition } = workflow;
  return `sha256:${await sha256Hex(canonicalize(definition))}`;
}
