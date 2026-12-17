/**
 * Turns JSON Schema errors into plain problems: what was found (message) kept
 * apart from what to do (hint), with the evidence in `details`.
 */
import { isPlainObject, pointer } from './pointer.js';
import { problem, type Problem, type ValidationCode } from './problems.js';
import type { SchemaError } from './registry.js';

export const MAX_ATTEMPTS = 3;

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'object') return 'an object';
  if (typeof value === 'string') return 'text';
  return `a ${typeof value}`;
}

interface Context {
  readonly code: ValidationCode;
  /** Pointer prefix added in front of the error's instancePath. */
  readonly prefix: string;
  readonly nodeId?: string | undefined;
  readonly nodeType?: string | undefined;
  /** Lets the message name the value found. */
  readonly valueAt: (path: string) => unknown;
}

export function translateSchemaErrors(errors: readonly SchemaError[], ctx: Context): Problem[] {
  const out: Problem[] = [];
  const seen = new Set<string>();
  for (const e of errors) {
    // An `if` error only says that a `then` or `else` failed; that one is reported on its own.
    if (e.keyword === 'if') continue;
    const p = translateOne(e, ctx);
    const key = `${p.code}|${p.path}|${p.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function translateOne(e: SchemaError, ctx: Context): Problem {
  const path =
    ctx.prefix + e.instancePath + (e.propertyName === undefined ? '' : pointer(e.propertyName));
  const found = ctx.valueAt(path);
  let { nodeId, nodeType } = ctx;
  const inNode = /^\/nodes\/([0-9]+)(?=\/|$)/.exec(path);
  if (nodeType === undefined && inNode) {
    const node = ctx.valueAt(`/nodes/${inNode[1]}`);
    if (isPlainObject(node)) {
      if (typeof node['id'] === 'string') nodeId = node['id'];
      if (typeof node['type'] === 'string') nodeType = node['type'];
    }
  }
  const base = { code: ctx.code, nodeId, nodeType };
  const schemaError = { keyword: e.keyword, params: e.params, schemaPath: e.schemaPath };

  // D-073 (OQ-5): more than 3 attempts is refused, with the reason and the fix.
  if (e.keyword === 'maximum' && /^\/nodes\/[0-9]+\/settings\/retry\/maxAttempts$/.test(path)) {
    return problem({
      ...base,
      path,
      message: `This node asks for ${String(found)} attempts in total; the most allowed is ${MAX_ATTEMPTS} (one try and at most two automatic retries).`,
      hint: `Set maxAttempts to ${MAX_ATTEMPTS} or fewer. NEXUS repeats a step only when the failure is proven safe to repeat, so a higher number wouldn't make the step more reliable.`,
      details: { rule: 'retry.maxAttempts', max: MAX_ATTEMPTS, found, schemaError },
    });
  }

  if (
    e.keyword === 'const' &&
    nodeType === 'core.http-request' &&
    path.endsWith('/config/body/type')
  ) {
    return problem({
      ...base,
      path,
      message:
        'This request has a body, but its method sends none. A body is sent only with POST, PUT, PATCH or DELETE.',
      hint: 'Change the method, or set the body type to "none".',
      details: { schemaError },
    });
  }

  switch (e.keyword) {
    case 'required': {
      const field = String(e.params['missingProperty']);
      return problem({
        ...base,
        path: `${path}/${field}`,
        message: `The required field "${field}" is missing.`,
        hint: `Add "${field}".`,
        details: { schemaError },
      });
    }
    case 'additionalProperties': {
      const field = String(e.params['additionalProperty']);
      if (field === 'credential' && nodeType === 'core.http-request') {
        return problem({
          ...base,
          path: `${path}/${field}`,
          message:
            'A credential is attached to this HTTP Request. The first release accepts no workflow credentials (D-049).',
          hint: 'Remove "credential". HTTP Request can call only services that need no sign-in for now.',
          details: { rule: 'D-049', schemaError },
        });
      }
      return problem({
        ...base,
        path: `${path}/${field}`,
        message: `"${field}" isn't a known field here.`,
        hint: 'Check the spelling, or remove it. Unknown fields are refused so a typo is caught rather than ignored.',
        details: { schemaError },
      });
    }
    case 'type':
      return problem({
        ...base,
        path,
        message: `Expected ${String(e.params['type'])}, found ${describeValue(found)}.`,
        hint: `Change this value to ${String(e.params['type'])}.`,
        details: { schemaError },
      });
    case 'enum':
    case 'const': {
      const allowed =
        e.keyword === 'enum'
          ? (e.params['allowedValues'] as unknown[])
          : [e.params['allowedValue']];
      return problem({
        ...base,
        path,
        message: `${JSON.stringify(found) ?? 'This value'} isn't allowed here.`,
        hint: `Use ${allowed.map((v) => JSON.stringify(v)).join(', ')}.`,
        details: { allowed, schemaError },
      });
    }
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum':
    case 'minLength':
    case 'maxLength':
    case 'minItems':
    case 'maxItems':
    case 'minProperties':
    case 'maxProperties':
      return problem({
        ...base,
        path,
        message: `This value is outside the allowed range: it ${e.message ?? 'breaks a limit'}.`,
        hint: 'Change the value to fit the range.',
        details: { limit: e.params['limit'], schemaError },
      });
    case 'pattern':
    case 'propertyNames':
      return problem({
        ...base,
        path,
        message:
          e.propertyName === undefined
            ? "This value doesn't have the expected form."
            : `The name "${e.propertyName}" doesn't have the expected form.`,
        hint:
          ctx.code === 'SCHEMA_INVALID'
            ? 'Names and IDs start with a lower-case letter, followed by letters, digits and underscores (node and connection IDs: lower case only), up to 64 characters.'
            : 'Check the value against the field description.',
        details: { schemaError },
      });
    case 'not':
      return problem({
        ...base,
        path,
        message: "This combination of fields isn't allowed.",
        hint:
          nodeType === 'core.http-request'
            ? 'A request body is allowed only with POST, PUT, PATCH or DELETE, and a "none" body takes no value.'
            : 'Remove the field that does not apply here.',
        details: { schemaError },
      });
    default:
      return problem({
        ...base,
        path,
        message: `This value isn't valid: it ${e.message ?? `fails "${e.keyword}"`}.`,
        hint: 'Check the value against the field description.',
        details: { schemaError },
      });
  }
}
