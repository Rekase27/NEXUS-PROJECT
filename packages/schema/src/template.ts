/**
 * The template language (workflow spec §7, ADR-0004). It only reads values and
 * puts them in place: no operators, no functions, no code. A small hand-written
 * parser, so nothing is ever evaluated as code.
 */
import { isPlainObject } from './pointer.js';

export const MAX_TEMPLATES_PER_STRING = 50;
export const MAX_PATH_DEPTH = 32;

export type Segment = string | number;

interface ReferenceBase {
  /** The text between the braces, trimmed, for messages. */
  readonly source: string;
  /** Path after the root (after `output` for `nodes`, after the name for `vars`). */
  readonly path: readonly Segment[];
}

export type Reference =
  | (ReferenceBase & {
      readonly root: 'nodes' | 'vars';
      /** For `nodes`, the node ID. For `vars`, the variable name. */
      readonly target: string;
    })
  | (ReferenceBase & { readonly root: 'input' | 'workflow' | 'execution' });

export type Part = { readonly text: string } | { readonly ref: Reference };

export interface ParsedTemplate {
  readonly parts: readonly Part[];
  /** True when the whole string is exactly one reference (type is kept, §7.2 rule 1). */
  readonly single: boolean;
}

export class TemplateSyntaxError extends Error {
  override readonly name = 'TemplateSyntaxError';
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*/;
const META_FIELDS: Record<'workflow' | 'execution', readonly string[]> = {
  workflow: ['id', 'name', 'version'],
  execution: ['id', 'attemptId', 'startedAt'],
};

/** True when the string holds at least one unescaped `{{`. */
export function hasTemplate(text: string): boolean {
  for (let i = text.indexOf('{{'); i !== -1; i = text.indexOf('{{', i + 1)) {
    if (i === 0 || text[i - 1] !== '\\') return true;
  }
  return false;
}

export function parseTemplate(text: string): ParsedTemplate {
  const parts: Part[] = [];
  let literal = '';
  let refs = 0;
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('\\{{', i)) {
      literal += '{{';
      i += 3;
      continue;
    }
    if (text.startsWith('{{', i)) {
      const end = text.indexOf('}}', i + 2);
      if (end === -1) throw new TemplateSyntaxError('A "{{" has no closing "}}".');
      if (++refs > MAX_TEMPLATES_PER_STRING) {
        throw new TemplateSyntaxError(
          `More than ${MAX_TEMPLATES_PER_STRING} references in one value.`,
        );
      }
      if (literal) parts.push({ text: literal });
      literal = '';
      parts.push({ ref: parseReference(text.slice(i + 2, end)) });
      i = end + 2;
      continue;
    }
    literal += text[i];
    i += 1;
  }
  if (literal) parts.push({ text: literal });
  const [only] = parts;
  return { parts, single: parts.length === 1 && only !== undefined && 'ref' in only };
}

function parseReference(inner: string): Reference {
  const source = inner.trim();
  if (!source) throw new TemplateSyntaxError('An empty reference "{{ }}".');
  const segments: Segment[] = [];
  let rest = source;
  const first = IDENT.exec(rest);
  if (!first)
    throw new TemplateSyntaxError(`"${source}" must start with a name such as input or vars.`);
  segments.push(first[0]);
  rest = rest.slice(first[0].length);
  while (rest.length > 0) {
    if (rest[0] === '.') {
      const m = IDENT.exec(rest.slice(1));
      if (!m) throw new TemplateSyntaxError(`"${source}": a "." must be followed by a field name.`);
      segments.push(m[0]);
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '[') {
      const index = /^\[(0|[1-9][0-9]{0,8})\]/.exec(rest);
      if (index) {
        segments.push(Number(index[1]));
        rest = rest.slice(index[0].length);
        continue;
      }
      const key = /^\["((?:[^"\\]|\\.)*)"\]/.exec(rest);
      if (!key) throw new TemplateSyntaxError(`"${source}": use [0] or ["key"] after a field.`);
      try {
        segments.push(JSON.parse(`"${key[1]}"`) as string);
      } catch {
        throw new TemplateSyntaxError(`"${source}" has a bad escape inside [""].`);
      }
      rest = rest.slice(key[0].length);
    } else {
      throw new TemplateSyntaxError(`"${source}" has unexpected text: "${rest}".`);
    }
    if (segments.length > MAX_PATH_DEPTH + 1) {
      throw new TemplateSyntaxError(`"${source}" is deeper than ${MAX_PATH_DEPTH} steps.`);
    }
  }
  const [root, ...path] = segments;
  switch (root) {
    case 'input':
      return { source, root, path };
    case 'nodes': {
      const [id, output, ...after] = path;
      if (typeof id !== 'string' || output !== 'output') {
        throw new TemplateSyntaxError(`"${source}": write nodes.<node id>.output.`);
      }
      return { source, root, target: id, path: after };
    }
    case 'vars': {
      const [name, ...after] = path;
      if (typeof name !== 'string')
        throw new TemplateSyntaxError(`"${source}": write vars.<name>.`);
      return { source, root, target: name, path: after };
    }
    case 'workflow':
    case 'execution': {
      const allowed = META_FIELDS[root];
      if (path.length !== 1 || !allowed.includes(String(path[0]))) {
        throw new TemplateSyntaxError(`"${source}": ${root} has only ${allowed.join(', ')}.`);
      }
      return { source, root, path };
    }
    default:
      throw new TemplateSyntaxError(
        `"${source}" starts with "${String(root)}"; use input, nodes, vars, workflow or execution.`,
      );
  }
}

/** The values a template can read, supplied by the engine just before a node runs. */
export interface TemplateScope {
  readonly input?: unknown;
  readonly nodes?: Readonly<Record<string, unknown>>;
  readonly vars?: Readonly<Record<string, unknown>>;
  readonly workflow?: { readonly id: string; readonly name: string; readonly version: number };
  readonly execution?: {
    readonly id: string;
    readonly attemptId: string;
    readonly startedAt: string;
  };
}

export class ReferenceNotFoundError extends Error {
  override readonly name = 'ReferenceNotFoundError';
  readonly code = 'REFERENCE_NOT_FOUND';
  constructor(
    readonly reference: string,
    readonly missing: string,
  ) {
    super(`"{{ ${reference} }}" found nothing at ${missing}.`);
  }
}

/** Marker for a missing value, used by Condition (§6.3). */
export const MISSING: unique symbol = Symbol('missing');

function walk(start: unknown, path: readonly Segment[], ref: Reference): unknown {
  let current = start;
  for (const [i, seg] of path.entries()) {
    if (typeof seg === 'number' && Array.isArray(current) && seg < current.length) {
      current = current[seg];
    } else if (typeof seg === 'string' && isPlainObject(current) && Object.hasOwn(current, seg)) {
      current = current[seg];
    } else {
      throw new ReferenceNotFoundError(ref.source, describe(path.slice(0, i + 1)));
    }
  }
  return current;
}

function describe(path: readonly Segment[]): string {
  return path.map((s) => (typeof s === 'number' ? `[${s}]` : `["${s}"]`)).join('') || 'the root';
}

export function resolveReference(ref: Reference, scope: TemplateScope): unknown {
  switch (ref.root) {
    case 'input':
      if (!('input' in scope)) throw new ReferenceNotFoundError(ref.source, 'input');
      return walk(scope.input, ref.path, ref);
    case 'nodes': {
      const nodes = scope.nodes ?? {};
      if (!Object.hasOwn(nodes, ref.target))
        throw new ReferenceNotFoundError(ref.source, `nodes.${ref.target}`);
      return walk(nodes[ref.target], ref.path, ref);
    }
    case 'vars': {
      const vars = scope.vars ?? {};
      if (!Object.hasOwn(vars, ref.target))
        throw new ReferenceNotFoundError(ref.source, `vars.${ref.target}`);
      return walk(vars[ref.target], ref.path, ref);
    }
    case 'workflow':
    case 'execution': {
      const holder = scope[ref.root];
      if (!holder) throw new ReferenceNotFoundError(ref.source, ref.root);
      return walk(holder, ref.path, ref);
    }
  }
}

export interface EvaluateOptions {
  /** Condition (§6.3): a missing reference gives MISSING instead of an error. */
  readonly missingAsMarker?: boolean;
}

/** Evaluates one template string (§7.2). */
export function evaluateTemplate(
  text: string,
  scope: TemplateScope,
  options: EvaluateOptions = {},
): unknown {
  const parsed = parseTemplate(text);
  const value = (ref: Reference): unknown => {
    try {
      return resolveReference(ref, scope);
    } catch (error) {
      if (options.missingAsMarker && error instanceof ReferenceNotFoundError) return MISSING;
      throw error;
    }
  };
  if (parsed.single) return value((parsed.parts[0] as { ref: Reference }).ref);
  let out = '';
  for (const part of parsed.parts) {
    if ('text' in part) {
      out += part.text;
      continue;
    }
    const v = value(part.ref);
    if (v === MISSING) return MISSING;
    out += typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}
