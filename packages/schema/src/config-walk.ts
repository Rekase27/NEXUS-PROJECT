/**
 * Walks a node's config alongside its config schema, to find the fields that
 * accept templates (workflow spec §7.2 rule 3). Used by validation to check
 * templates and by the engine to resolve them, so both read the same fields.
 */
import { isPlainObject, pointer } from './pointer.js';
import { evaluateTemplate, type TemplateScope } from './template.js';

export interface SchemaNode {
  readonly [key: string]: unknown;
}

/** The sub-schemas that describe property `key` of an object, looking through allOf, if/then/else and the like. */
function propertySchemas(schema: SchemaNode, key: string): SchemaNode[] {
  const out: SchemaNode[] = [];
  const props = schema['properties'];
  if (isPlainObject(props) && isPlainObject(props[key])) out.push(props[key]);
  else if (isPlainObject(schema['additionalProperties'])) out.push(schema['additionalProperties']);
  for (const branch of subSchemas(schema)) out.push(...propertySchemas(branch, key));
  return out;
}

function itemSchemas(schema: SchemaNode): SchemaNode[] {
  const out: SchemaNode[] = isPlainObject(schema['items']) ? [schema['items']] : [];
  for (const branch of subSchemas(schema)) out.push(...itemSchemas(branch));
  return out;
}

function subSchemas(schema: SchemaNode): SchemaNode[] {
  const out: SchemaNode[] = [];
  for (const k of ['allOf', 'anyOf', 'oneOf']) {
    const list = schema[k];
    if (Array.isArray(list)) out.push(...list.filter(isPlainObject));
  }
  for (const k of ['then', 'else']) if (isPlainObject(schema[k])) out.push(schema[k]);
  return out;
}

/** Calls `visit` for every string in a config, saying whether its field takes templates. */
export function walkStrings(
  value: unknown,
  schemas: SchemaNode[],
  path: string,
  inTemplate: boolean,
  visit: (text: string, path: string, template: boolean) => void,
): void {
  const template = inTemplate || schemas.some((s) => s['x-nexus-template'] === true);
  if (typeof value === 'string') {
    visit(value, path, template);
  } else if (Array.isArray(value)) {
    const items = schemas.flatMap(itemSchemas);
    value.forEach((v, i) => walkStrings(v, items, `${path}/${i}`, template, visit));
  } else if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      walkStrings(
        v,
        schemas.flatMap((s) => propertySchemas(s, k)),
        pointer(...path.split('/').slice(1), k),
        template,
        visit,
      );
    }
  }
}

/**
 * Resolves every template field of a config (workflow spec §7.2). Fields marked
 * `"x-nexus-missing": "marker"` (Condition's rule values, §6.3) give the
 * MISSING marker for a reference that finds nothing; any other field throws
 * ReferenceNotFoundError. Plain fields are copied unchanged. The input is
 * never changed.
 */
export function resolveConfig(config: unknown, schema: SchemaNode, scope: TemplateScope): unknown {
  return resolveValue(config, [schema], false, false, scope);
}

function resolveValue(
  value: unknown,
  schemas: SchemaNode[],
  inTemplate: boolean,
  inMarker: boolean,
  scope: TemplateScope,
): unknown {
  const template = inTemplate || schemas.some((s) => s['x-nexus-template'] === true);
  const marker = inMarker || schemas.some((s) => s['x-nexus-missing'] === 'marker');
  if (typeof value === 'string') {
    return template ? evaluateTemplate(value, scope, { missingAsMarker: marker }) : value;
  }
  if (Array.isArray(value)) {
    const items = schemas.flatMap(itemSchemas);
    return value.map((v) => resolveValue(v, items, template, marker, scope));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveValue(
        v,
        schemas.flatMap((s) => propertySchemas(s, k)),
        template,
        marker,
        scope,
      );
    }
    return out;
  }
  return value;
}
