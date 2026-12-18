/**
 * Redaction (security spec §11.3, Proposed): what is replaced with
 * `[redacted]` before it is stored, logged, exported or audited.
 *
 * - the values of the `Authorization`, `Proxy-Authorization`, `Cookie` and
 *   `Set-Cookie` headers, under those names (any case) at any depth;
 * - every registered secret, wherever it appears inside a string.
 *
 * No workflow node uses credentials in the first release (D-049), so nothing
 * registers a secret yet; the register is here so that one is redacted from
 * the moment it is loaded (§11.3 rule 3).
 */
import { isRedactedHeaderName } from '@nexus/schema';

export const REDACTED = '[redacted]';

export interface Redactor {
  /** Registers a secret value. Values shorter than 4 characters are refused: redacting them would garble ordinary text. */
  register(secret: string): void;
  /** Returns a copy with every secret replaced. JSON-shaped values only. */
  redact<T>(value: T): T;
  /** Replaces registered secrets inside one string. */
  redactText(text: string): string;
}

/** ASSUMPTION: matched by name only; a header value copied under another name is caught only if it is a registered secret. */
export const isRedactedKey = isRedactedHeaderName;

export function createRedactor(): Redactor {
  const secrets = new Set<string>();
  const redactText = (text: string): string => {
    let out = text;
    // Longest first, so a secret that contains another is replaced whole.
    for (const s of [...secrets].sort((a, b) => b.length - a.length))
      if (out.includes(s)) out = out.split(s).join(REDACTED);
    return out;
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return secrets.size ? redactText(value) : value;
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        out[secrets.size ? redactText(k) : k] =
          isRedactedKey(k) && v !== undefined ? REDACTED : walk(v);
      return out;
    }
    return value;
  };
  return {
    register(secret) {
      if (secret.length < 4)
        throw new Error('A secret shorter than 4 characters can’t be redacted safely.');
      secrets.add(secret);
    },
    redact: <T>(value: T): T => walk(value) as T,
    redactText,
  };
}
