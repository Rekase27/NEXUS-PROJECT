/**
 * Retry policy and outcome rules (execution spec §10; D-075: OQ-4, OQ-6).
 */
export interface RetryPolicy {
  /** R3 and ESR-2: at most 3 attempts in total. A policy may be stricter, never looser. */
  readonly maxAttempts: number;
  /** Engine-owned backoff (ESR-2): the wait before retry 1, retry 2, … */
  readonly backoffMs: readonly number[];
  /** Maximum time from the first attempt's start to the last retry's start. */
  readonly maxRetryWindowMs: number;
}

/** D-075 (OQ-4): waits of 1 s then 2 s, 30 s in total. */
export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  backoffMs: [1000, 2000],
  maxRetryWindowMs: 30_000,
};

export function checkPolicy(policy: RetryPolicy): RetryPolicy {
  if (!Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 1 || policy.maxAttempts > 3) {
    throw new Error('A retry policy allows 1 to 3 attempts (R3).');
  }
  if (policy.backoffMs.length === 0 || policy.backoffMs.some((ms) => !(ms >= 0))) {
    throw new Error('Backoff waits must be zero or more milliseconds.');
  }
  if (!(policy.maxRetryWindowMs >= 0)) throw new Error('The retry window must be zero or more.');
  return policy;
}

/** D-075 (OQ-4): HTTP statuses that count as temporary. */
export const TRANSIENT_HTTP_STATUSES: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

export function isTransientStatus(status: number): boolean {
  return TRANSIENT_HTTP_STATUSES.has(status);
}

/**
 * D-075 (OQ-6) for an HTTP error status, by whether the request is proven
 * safe to repeat:
 * - safe to repeat (side-effect-free): nothing happened outside, `none`;
 * - 4xx other than 408 and 429: the server refused it, a known failure, `none`;
 * - 5xx: a request not proven safe to repeat may have had its effect, `uncertain`.
 * ASSUMPTION: 408 and 429 are treated like 5xx for a request not safe to repeat,
 * because D-075 lists them apart from the known 4xx failures.
 */
export function httpStatusOutcome(status: number, safeToRepeat: boolean): 'none' | 'uncertain' {
  if (safeToRepeat) return 'none';
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return 'none';
  return 'uncertain';
}

/**
 * A server's Retry-After, in milliseconds from `now`: seconds, or an HTTP date.
 * Undefined when absent or unreadable.
 */
export function parseRetryAfter(value: string | undefined, now: number): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (/^[0-9]{1,9}$/.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - now);
}
