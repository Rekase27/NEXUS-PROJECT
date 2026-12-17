/**
 * Workflow validation (workflow spec §9). Three stages; every problem found is
 * reported, not just the first. Stage 1 failing stops the others, because the
 * later rules need a well-formed document.
 *
 * Deterministic and complete without AI (Handover, EX-01): an AI explanation
 * may be added later by another layer, but can never change these results.
 */
import { validateWorkflowStructure } from './generated/validators.js';
import { CURRENT_SCHEMA_VERSION, schemaSupport } from './migrate.js';
import { getAtPointer, isPlainObject, pointer } from './pointer.js';
import { problem, type Problem } from './problems.js';
import type { CompiledValidator, NodeManifest, NodeRegistry } from './registry.js';
import { checkCapabilities } from './requirements.js';
import { isForbiddenHeader, isSecretHeaderName, isSecretName } from './secrets.js';
import { hasTemplate, parseTemplate, TemplateSyntaxError } from './template.js';
import { translateSchemaErrors } from './translate.js';

/** Workflow spec §10 and §8. The security spec may lower them. */
export const LIMITS = {
  documentBytes: 1024 * 1024,
  nodes: 100,
  edges: 200,
  configBytes: 64 * 1024,
  variables: 50,
  variablesBytes: 64 * 1024,
} as const;

export interface ValidateOptions {
  /** A runtime's capability report. When given, stage 3 runs too. */
  readonly capabilities?: readonly string[];
}

export interface ValidationResult {
  /** True when no problem has severity `error`. Warnings don't block. */
  readonly valid: boolean;
  readonly problems: readonly Problem[];
}

const encoder = new TextEncoder();
const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;

function result(problems: Problem[]): ValidationResult {
  return { valid: !problems.some((p) => p.severity === 'error'), problems };
}

interface Node {
  readonly index: number;
  readonly id: string;
  readonly type: string;
  readonly typeVersion: number;
  readonly name: string;
  readonly config: Record<string, unknown>;
  readonly settings?: { timeoutMs?: number };
  readonly manifest?: NodeManifest;
}

interface Edge {
  readonly index: number;
  readonly id: string;
  readonly from: { readonly node: string; readonly port: string };
  readonly to: { readonly node: string; readonly port: string };
}

export function validateWorkflow(
  document: unknown,
  registry: NodeRegistry,
  options: ValidateOptions = {},
): ValidationResult {
  const problems: Problem[] = [];

  // Stage 1: structure.
  if (!isPlainObject(document)) {
    return result([
      problem({
        code: 'SCHEMA_INVALID',
        path: '',
        message: `A workflow is a JSON object; this is ${Array.isArray(document) ? 'a list' : typeof document}.`,
        hint: 'Open a NEXUS workflow file (.nexus.json).',
      }),
    ]);
  }
  // A newer minor may add fields this engine doesn't know, so check the version first (§11.1).
  const support = schemaSupport(document['schemaVersion']);
  if (support === 'too-new') {
    return result([
      problem({
        code: 'SCHEMA_TOO_NEW',
        path: '/schemaVersion',
        message: `This workflow uses schema version ${String(document['schemaVersion'])}; this version of NEXUS reads up to ${CURRENT_SCHEMA_VERSION}.`,
        hint: 'Update NEXUS on this device, then open the workflow again.',
        details: { found: document['schemaVersion'], supported: CURRENT_SCHEMA_VERSION },
      }),
    ]);
  }
  if (support === 'needs-migration') {
    return result([
      problem({
        code: 'SCHEMA_INVALID',
        path: '/schemaVersion',
        message: `Schema version ${String(document['schemaVersion'])} must be migrated before it is checked.`,
        hint: 'Open or import the workflow, which migrates it first.',
        details: { found: document['schemaVersion'], supported: CURRENT_SCHEMA_VERSION },
      }),
    ]);
  }
  let size = 0;
  try {
    size = jsonBytes(document);
  } catch {
    // Not serializable (a cycle or a BigInt): structure checks will say why or the value is unusable.
  }
  if (size > LIMITS.documentBytes) {
    problems.push(limit('', 'The workflow file', size, LIMITS.documentBytes, 'bytes'));
  }
  const structure = validateWorkflowStructure as CompiledValidator;
  if (!structure(document)) {
    problems.push(
      ...translateSchemaErrors(structure.errors ?? [], {
        code: 'SCHEMA_INVALID',
        prefix: '',
        valueAt: (p) => getAtPointer(document, p).value,
      }),
    );
    return result(problems);
  }

  // Stage 2: workflow rules.
  const nodes: Node[] = (document['nodes'] as Record<string, unknown>[]).map((n, index) => {
    const registered = registry.get(n['type'] as string, n['typeVersion'] as number);
    return {
      ...(n as unknown as Omit<Node, 'index' | 'manifest'>),
      index,
      ...(registered ? { manifest: registered.manifest } : {}),
    };
  });
  const edges: Edge[] = (document['edges'] as Record<string, unknown>[]).map((e, index) => ({
    ...(e as unknown as Omit<Edge, 'index'>),
    index,
  }));
  const variables = (document['variables'] as Record<string, unknown> | undefined) ?? {};

  checkLimits(nodes, edges, variables, problems);
  checkDuplicateIds(nodes, edges, problems);
  checkNodes(nodes, registry, problems);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  checkEdges(edges, byId, problems);
  // Edges between existing nodes shape the graph even when a port name is wrong,
  // so one wrong port doesn't also make everything after it look unreachable.
  const linked = edges.filter((e) => byId.has(e.from.node) && byId.has(e.to.node));
  checkTrigger(nodes, linked, problems);
  checkCycles(linked, byId, problems);
  checkReferences(nodes, linked, variables, registry, problems);
  checkSecrets(nodes, variables, problems);

  // Stage 3: the runtime, only when a capability report is given and stages 1–2 passed.
  if (options.capabilities && !problems.some((p) => p.severity === 'error')) {
    problems.push(...checkCapabilities(document, registry, options.capabilities));
  }
  return result(problems);
}

function limit(
  path: string,
  what: string,
  found: number,
  max: number,
  unit: string,
  extra: Partial<Node> = {},
): Problem {
  return problem({
    code: 'LIMIT_EXCEEDED',
    path,
    nodeId: extra.id,
    nodeType: extra.type,
    message: `${what} has ${found} ${unit}; the limit is ${max}.`,
    hint: 'Make it smaller, or split the work into more than one workflow.',
    details: { found, max, unit },
  });
}

function checkLimits(
  nodes: Node[],
  edges: Edge[],
  variables: Record<string, unknown>,
  problems: Problem[],
): void {
  if (nodes.length > LIMITS.nodes)
    problems.push(limit('/nodes', 'The workflow', nodes.length, LIMITS.nodes, 'nodes'));
  if (edges.length > LIMITS.edges)
    problems.push(limit('/edges', 'The workflow', edges.length, LIMITS.edges, 'connections'));
  const names = Object.keys(variables);
  if (names.length > LIMITS.variables) {
    problems.push(limit('/variables', 'The workflow', names.length, LIMITS.variables, 'variables'));
  }
  const varBytes = jsonBytes(variables);
  if (varBytes > LIMITS.variablesBytes) {
    problems.push(limit('/variables', 'The variables', varBytes, LIMITS.variablesBytes, 'bytes'));
  }
  for (const n of nodes) {
    const bytes = jsonBytes(n.config);
    if (bytes > LIMITS.configBytes) {
      problems.push(
        limit(
          pointer('nodes', n.index, 'config'),
          `"${n.name}"'s configuration`,
          bytes,
          LIMITS.configBytes,
          'bytes',
          n,
        ),
      );
    }
  }
}

function checkDuplicateIds(nodes: Node[], edges: Edge[], problems: Problem[]): void {
  for (const [list, kind] of [
    [nodes, 'nodes'],
    [edges, 'edges'],
  ] as const) {
    const first = new Map<string, number>();
    for (const item of list) {
      const earlier = first.get(item.id);
      if (earlier === undefined) {
        first.set(item.id, item.index);
        continue;
      }
      problems.push(
        problem({
          code: 'DUPLICATE_ID',
          path: pointer(kind, item.index, 'id'),
          message: `Two ${kind} share the ID "${item.id}" (positions ${earlier + 1} and ${item.index + 1}).`,
          hint: `Give each ${kind === 'nodes' ? 'node' : 'connection'} its own ID.`,
          details: { id: item.id, first: pointer(kind, earlier) },
        }),
      );
    }
  }
}

function checkNodes(nodes: Node[], registry: NodeRegistry, problems: Problem[]): void {
  for (const n of nodes) {
    const at = (...rest: (string | number)[]): string => pointer('nodes', n.index, ...rest);
    const registered = registry.get(n.type, n.typeVersion);
    if (!registered) {
      if (!registry.hasType(n.type)) {
        problems.push(
          problem({
            code: 'UNKNOWN_NODE_TYPE',
            path: at('type'),
            nodeId: n.id,
            nodeType: n.type,
            message: `"${n.name}" uses the node type ${n.type}, which this version of NEXUS doesn't have.`,
            hint: 'Remove the node, or replace it with an available type.',
          }),
        );
      } else {
        const versions = registry.versionsOf(n.type);
        problems.push(
          problem({
            code: 'UNSUPPORTED_TYPE_VERSION',
            path: at('typeVersion'),
            nodeId: n.id,
            nodeType: n.type,
            message: `"${n.name}" uses ${n.type} version ${n.typeVersion}; this NEXUS has version ${versions.join(', ')}.`,
            hint: 'Update NEXUS, or replace the node.',
            details: { found: n.typeVersion, supported: versions },
          }),
        );
      }
      continue;
    }
    const validate = registered.validateConfig;
    if (!validate(n.config)) {
      problems.push(
        ...translateSchemaErrors(validate.errors ?? [], {
          code: 'CONFIG_INVALID',
          prefix: at('config'),
          nodeId: n.id,
          nodeType: n.type,
          valueAt: (p) => getAtPointer(n.config, p.slice(at('config').length)).value,
        }),
      );
    }
    const max = registered.manifest.timeouts?.maxMs;
    const timeout = n.settings?.timeoutMs;
    if (timeout !== undefined && max !== undefined && timeout > max) {
      problems.push(
        problem({
          code: 'LIMIT_EXCEEDED',
          path: at('settings', 'timeoutMs'),
          nodeId: n.id,
          nodeType: n.type,
          message: `"${n.name}" asks for a ${timeout} ms time limit; the most for ${registered.manifest.displayName} is ${max} ms.`,
          hint: `Set timeoutMs to ${max} or less.`,
          details: { rule: 'timeouts.maxMs', max, found: timeout },
        }),
      );
    }
  }
}

function checkEdges(edges: Edge[], byId: Map<string, Node>, problems: Problem[]): void {
  const seenPairs = new Map<string, number>();
  const inputs = new Map<string, number>();
  for (const e of edges) {
    let ok = true;
    for (const end of ['from', 'to'] as const) {
      const node = byId.get(e[end].node);
      if (!node) {
        ok = false;
        problems.push(
          problem({
            code: 'EDGE_INVALID',
            path: pointer('edges', e.index, end, 'node'),
            message: `Connection "${e.id}" ${end === 'from' ? 'starts at' : 'goes to'} "${e[end].node}", which isn't a node in this workflow.`,
            hint: 'Connect it to an existing node, or remove the connection.',
          }),
        );
        continue;
      }
      if (!node.manifest) {
        ok = false; // Its type is unknown; that is reported on the node.
        continue;
      }
      const want = end === 'from' ? node.manifest.ports.outputs : node.manifest.ports.inputs;
      const other = end === 'from' ? node.manifest.ports.inputs : node.manifest.ports.outputs;
      const port = e[end].port;
      if (want.includes(port)) continue;
      ok = false;
      const both = other.includes(port);
      problems.push(
        problem({
          code: both ? 'EDGE_INVALID' : 'UNKNOWN_PORT',
          path: pointer('edges', e.index, end, 'port'),
          nodeId: node.id,
          nodeType: node.type,
          message: both
            ? `Connection "${e.id}" ${end === 'from' ? 'starts at the input' : 'ends at the output'} "${port}" of "${node.name}". A connection goes from an output to an input.`
            : `"${node.name}" has no ${end === 'from' ? 'output' : 'input'} port "${port}".`,
          hint: want.length
            ? `Use ${want.map((p) => `"${p}"`).join(' or ')}.`
            : `"${node.name}" takes no input: it starts the workflow.`,
          details: { allowed: want },
        }),
      );
    }
    if (!ok) continue;
    const pair = `${e.from.node}\u0000${e.from.port}\u0000${e.to.node}\u0000${e.to.port}`;
    const dup = seenPairs.get(pair);
    if (dup !== undefined) {
      problems.push(
        problem({
          code: 'EDGE_INVALID',
          path: pointer('edges', e.index),
          message: `Connection "${e.id}" repeats connection "${edges[dup]?.id ?? ''}" between the same two ports.`,
          hint: 'Remove one of them.',
          details: { duplicateOf: pointer('edges', dup) },
        }),
      );
      continue;
    }
    seenPairs.set(pair, e.index);
    const input = `${e.to.node}\u0000${e.to.port}`;
    const firstInput = inputs.get(input);
    if (firstInput !== undefined) {
      const target = byId.get(e.to.node);
      if (!target) continue;
      problems.push(
        problem({
          code: 'INPUT_MULTIPLE_EDGES',
          path: pointer('edges', e.index, 'to'),
          nodeId: target.id,
          nodeType: target.type,
          message: `"${target.name}" receives two connections on "${e.to.port}" ("${edges[firstInput]?.id ?? ''}" and "${e.id}"). An input takes one.`,
          hint: 'Keep one connection. Joining branches needs a Merge node, which comes after the first release.',
          details: { first: pointer('edges', firstInput) },
        }),
      );
      continue;
    }
    inputs.set(input, e.index);
  }
}

function checkTrigger(nodes: Node[], edges: Edge[], problems: Problem[]): void {
  const triggers = nodes.filter((n) => n.manifest?.category === 'trigger');
  const [trigger, ...extra] = triggers;
  if (trigger === undefined) {
    problems.push(
      problem({
        code: 'TRIGGER_MISSING',
        path: '/nodes',
        message: 'The workflow has no trigger, so nothing can start it.',
        hint: 'Add a Manual Trigger as the first node.',
      }),
    );
    return;
  }
  if (extra.length > 0) {
    for (const t of extra) {
      problems.push(
        problem({
          code: 'TRIGGER_MULTIPLE',
          path: pointer('nodes', t.index),
          nodeId: t.id,
          nodeType: t.type,
          message: `"${t.name}" is a second trigger. A workflow has exactly one.`,
          hint: 'Remove the extra trigger.',
          details: { first: pointer('nodes', trigger.index) },
        }),
      );
    }
    return;
  }
  const reached = new Set([trigger.id]);
  const queue = [trigger.id];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const e of edges) {
      if (e.from.node === id && !reached.has(e.to.node)) {
        reached.add(e.to.node);
        queue.push(e.to.node);
      }
    }
  }
  for (const n of nodes) {
    if (reached.has(n.id) || !n.manifest) continue;
    problems.push(
      problem({
        code: 'UNREACHABLE_NODE',
        path: pointer('nodes', n.index),
        nodeId: n.id,
        nodeType: n.type,
        message: `"${n.name}" isn't connected to the trigger, so it would never run.`,
        hint: 'Connect it to the workflow, or remove it.',
      }),
    );
  }
}

function checkCycles(edges: Edge[], byId: Map<string, Node>, problems: Problem[]): void {
  const out = new Map<string, Edge[]>();
  for (const e of edges) out.set(e.from.node, [...(out.get(e.from.node) ?? []), e]);
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const reported = new Set<string>();
  const visit = (id: string): void => {
    state.set(id, 'open');
    stack.push(id);
    for (const e of out.get(id) ?? []) {
      const next = e.to.node;
      if (state.get(next) === 'open') {
        const loop = stack.slice(stack.indexOf(next));
        const key = [...loop].sort().join(',');
        if (!reported.has(key)) {
          reported.add(key);
          problems.push(
            problem({
              code: 'CYCLE',
              path: pointer('edges', e.index),
              message: `The connections loop: ${[...loop, next].map((n) => `"${byId.get(n)?.name ?? n}"`).join(' → ')}.`,
              hint: 'Remove a connection to break the loop. Loops come after the first release.',
              details: { nodes: loop },
            }),
          );
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const id of byId.keys()) if (!state.has(id)) visit(id);
}

/** Every node with a path to `id` (in a valid workflow, the path from the trigger). */
function ancestors(id: string, edges: Edge[]): Set<string> {
  const found = new Set<string>();
  const queue = [id];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    for (const e of edges) {
      if (e.to.node === current && !found.has(e.from.node)) {
        found.add(e.from.node);
        queue.push(e.from.node);
      }
    }
  }
  found.delete(id);
  return found;
}

interface SchemaNode {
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
function walkStrings(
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

function checkReferences(
  nodes: Node[],
  edges: Edge[],
  variables: Record<string, unknown>,
  registry: NodeRegistry,
  problems: Problem[],
): void {
  for (const n of nodes) {
    const registered = registry.get(n.type, n.typeVersion);
    if (!registered) continue;
    const upstream = ancestors(n.id, edges);
    const base = { nodeId: n.id, nodeType: n.type };
    walkStrings(
      n.config,
      [registered.manifest.configSchema],
      pointer('nodes', n.index, 'config'),
      false,
      (text, path, template) => {
        if (!template) {
          if (hasTemplate(text)) {
            problems.push(
              problem({
                ...base,
                code: 'TEMPLATE_NOT_ALLOWED',
                severity: 'warning',
                path,
                message:
                  'This field contains "{{", but it doesn\'t accept templates, so the text is kept as it is.',
                hint: 'If you meant a reference, use a field that accepts one. Otherwise ignore this.',
              }),
            );
          }
          return;
        }
        let refs;
        try {
          refs = parseTemplate(text).parts.flatMap((p) => ('ref' in p ? [p.ref] : []));
        } catch (error) {
          if (!(error instanceof TemplateSyntaxError)) throw error;
          problems.push(
            problem({
              ...base,
              code: 'REFERENCE_INVALID',
              path,
              message: `This template can't be read: ${error.message}`,
              hint: 'Write references as {{ input.field }}, {{ nodes.<node id>.output }} or {{ vars.<name> }}. Write \\{{ for a literal "{{".',
            }),
          );
          return;
        }
        for (const ref of refs) {
          if (ref.root === 'nodes' && !upstream.has(ref.target)) {
            const exists = nodes.some((x) => x.id === ref.target);
            problems.push(
              problem({
                ...base,
                code: 'REFERENCE_NOT_UPSTREAM',
                path,
                message: exists
                  ? `"{{ ${ref.source} }}" refers to "${ref.target}", which doesn't run before "${n.name}" on its path.`
                  : `"{{ ${ref.source} }}" refers to "${ref.target}", which isn't a node in this workflow.`,
                hint: 'Refer only to nodes between the trigger and this node.',
                details: {
                  reference: ref.source,
                  target: ref.target,
                  upstream: [...upstream].sort(),
                },
              }),
            );
          }
          if (ref.root === 'vars' && !Object.hasOwn(variables, ref.target)) {
            problems.push(
              problem({
                ...base,
                code: 'UNKNOWN_VARIABLE',
                path,
                message: `"{{ ${ref.source} }}" uses the variable "${ref.target}", which isn't defined.`,
                hint: `Add "${ref.target}" to the workflow's variables, or fix the name.`,
                details: { reference: ref.source, defined: Object.keys(variables).sort() },
              }),
            );
          }
        }
      },
    );
  }
}

/** The literal text of a value with its references taken out. */
function literalText(value: string): string {
  try {
    return parseTemplate(value)
      .parts.map((p) => ('text' in p ? p.text : ''))
      .join('');
  } catch {
    return value;
  }
}

function checkSecrets(
  nodes: Node[],
  variables: Record<string, unknown>,
  problems: Problem[],
): void {
  for (const name of Object.keys(variables)) {
    if (!isSecretName(name)) continue;
    problems.push(
      problem({
        code: 'SECRET_IN_DEFINITION',
        path: pointer('variables', name),
        message: `The variable "${name}" looks like it holds a secret. Workflows can't hold secrets.`,
        hint: 'Remove it. Workflow files are shared and exported, so a secret in one would leak. The first release takes no workflow credentials (D-049).',
        details: { name },
      }),
    );
  }
  for (const n of nodes) {
    const base = { nodeId: n.id, nodeType: n.type };
    const headers = n.config['headers'];
    if (isPlainObject(headers)) {
      for (const [name, value] of Object.entries(headers)) {
        if (typeof value !== 'string') continue;
        const path = pointer('nodes', n.index, 'config', 'headers', name);
        const literal = literalText(value);
        if (isForbiddenHeader(name, literal)) {
          problems.push(
            problem({
              ...base,
              code: 'FORBIDDEN_HEADER',
              path,
              message: `"${name}" is a header browsers don't let a page set, so the workflow would behave differently in the PWA.`,
              hint: 'Remove the header. The runtime sets it itself where needed.',
              details: { name },
            }),
          );
        } else if (isSecretHeaderName(name) && literal.trim() !== '') {
          problems.push(secretProblem(path, `The header "${name}"`, name, base));
        }
      }
    }
    const query = n.config['query'];
    if (isPlainObject(query)) {
      for (const [name, value] of Object.entries(query)) {
        if (typeof value === 'string' && isSecretName(name) && literalText(value).trim() !== '') {
          problems.push(
            secretProblem(
              pointer('nodes', n.index, 'config', 'query', name),
              `The query parameter "${name}"`,
              name,
              base,
            ),
          );
        }
      }
    }
  }
}

function secretProblem(
  path: string,
  what: string,
  name: string,
  base: { nodeId: string; nodeType: string },
): Problem {
  // The value is never copied into the problem.
  return problem({
    ...base,
    code: 'SECRET_IN_DEFINITION',
    path,
    message: `${what} has a written-in value that looks like a secret. Workflows can't hold secrets.`,
    hint: 'Remove the value. Workflow files are shared and exported, so a secret in one would leak. The first release takes no workflow credentials (D-049).',
    details: { name },
  });
}
