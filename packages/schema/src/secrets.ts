/**
 * Secret and forbidden-header checks (workflow spec §6.2 and §8; security spec
 * §6.4). The workflow spec's list is Approved. The security spec adds
 * `Cookie`, `X-Auth-Token`, `passwd`, `api-key`, `private_key` and
 * `access_key`; that section is still Proposed. Enforcing the longer list only
 * refuses more, never less, and D-049 (Approved) already says no workflow node
 * accepts credentials in the first release.
 */
const SECRET_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  // Security spec §6.4 (Proposed):
  'cookie',
  'x-auth-token',
]);

const SECRET_PARTS = [
  'token',
  'secret',
  'password',
  'apikey',
  'api_key',
  // Security spec §6.4 (Proposed):
  'passwd',
  'api-key',
  'private_key',
  'access_key',
];

/** True when a header name suggests a secret. */
export function isSecretHeaderName(name: string): boolean {
  const lower = name.toLowerCase();
  return SECRET_HEADERS.has(lower) || SECRET_PARTS.some((p) => lower.includes(p));
}

/**
 * Headers whose values are never stored, logged or exported (security spec
 * §11.3, Proposed): replaced with `[redacted]` wherever they appear by name.
 */
const REDACTED_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie']);

export function isRedactedHeaderName(name: string): boolean {
  return REDACTED_HEADERS.has(name.toLowerCase());
}

/** True when a query parameter or variable name suggests a secret. */
export function isSecretName(name: string): boolean {
  const lower = name.toLowerCase();
  return SECRET_PARTS.some((p) => lower.includes(p));
}

// The Fetch standard's forbidden request-header names.
const FORBIDDEN_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'access-control-request-private-network',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'via',
]);
const METHOD_OVERRIDE = new Set(['x-http-method', 'x-http-method-override', 'x-method-override']);
const FORBIDDEN_METHODS = new Set(['connect', 'trace', 'track']);

/**
 * True when a page may not set this header. `value` is the header's literal
 * text, used only for the method-override headers.
 */
export function isForbiddenHeader(name: string, value: string): boolean {
  const lower = name.toLowerCase();
  if (FORBIDDEN_HEADERS.has(lower) || lower.startsWith('proxy-') || lower.startsWith('sec-'))
    return true;
  if (METHOD_OVERRIDE.has(lower)) {
    return value.split(',').some((m) => FORBIDDEN_METHODS.has(m.trim().toLowerCase()));
  }
  return false;
}
