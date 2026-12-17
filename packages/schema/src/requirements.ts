/**
 * What a workflow needs (workflow spec §14; connector spec §5 and §6.2).
 * Worked out from the nodes, never declared separately.
 */
import { getAtPointer, isPlainObject } from './pointer.js';
import { problem, type Problem } from './problems.js';
import type { CapabilitySet, NodeManifest, NodeRegistry, ValueRule } from './registry.js';
import { hasTemplate } from './template.js';

/** Whether a manifest's value rule applies to a config. `unknown` when the value is a template. */
export function ruleApplies(rule: ValueRule, config: unknown): boolean | 'unknown' {
  const found = getAtPointer(config, rule.path);
  const value = found.found ? found.value : rule.default;
  if (value === undefined) return false;
  if (typeof value === 'string' && hasTemplate(value)) {
    // Only the literal start of the text is known before the run.
    if (rule.startsWith === undefined) return 'unknown';
    const known = value.slice(0, value.search(/(?<!\\)\{\{/));
    if (known.startsWith(rule.startsWith)) return true;
    return rule.startsWith.startsWith(known) ? 'unknown' : false;
  }
  if ('equals' in rule) return JSON.stringify(value) === JSON.stringify(rule.equals);
  if (rule.startsWith !== undefined)
    return typeof value === 'string' && value.startsWith(rule.startsWith);
  if (rule.in !== undefined) return rule.in.includes(value);
  return false;
}

/** The side-effect class of one configured node (connector spec §6.2). */
export function resolveSideEffects(manifest: NodeManifest, config: unknown): string | 'unknown' {
  if (manifest.sideEffects !== 'config-dependent') return manifest.sideEffects;
  for (const entry of manifest.sideEffectRule ?? []) {
    const applies = ruleApplies(entry.when, config);
    if (applies === 'unknown') return 'unknown';
    if (applies) return entry.sideEffects;
  }
  return 'unknown';
}

export interface NodeRequirement {
  readonly nodeId: string;
  readonly type: string;
  /** Any one of these capability sets is enough. */
  readonly anyOf: readonly CapabilitySet[];
  /** Further conditions that apply to this config. */
  readonly conditional: readonly {
    readonly anyOf: readonly CapabilitySet[];
    readonly message: string;
  }[];
  readonly permissions: readonly string[];
}

export interface WorkflowRequirements {
  readonly nodes: readonly NodeRequirement[];
  /** Every permission the workflow asks for, sorted. */
  readonly permissions: readonly string[];
}

function satisfied(anyOf: readonly CapabilitySet[], have: ReadonlySet<string>): boolean {
  return anyOf.some((set) => set.every((c) => have.has(c)));
}

/** Lists requirements for a workflow that passed stages 1 and 2. */
export function workflowRequirements(
  workflow: unknown,
  registry: NodeRegistry,
): WorkflowRequirements {
  const nodes: NodeRequirement[] = [];
  const permissions = new Set<string>();
  const list = isPlainObject(workflow) && Array.isArray(workflow['nodes']) ? workflow['nodes'] : [];
  for (const node of list) {
    if (!isPlainObject(node)) continue;
    const registered = registry.get(String(node['type']), Number(node['typeVersion']));
    if (!registered) continue;
    const m = registered.manifest;
    const conditional = (m.requiresWhen ?? [])
      .filter((r) => ruleApplies(r.when, node['config']) === true)
      .map((r) => ({ anyOf: r.anyOf, message: r.message }));
    m.permissions.forEach((p) => permissions.add(p));
    nodes.push({
      nodeId: String(node['id']),
      type: m.type,
      anyOf: m.requires.anyOf,
      conditional,
      permissions: m.permissions,
    });
  }
  return { nodes, permissions: [...permissions].sort() };
}

/**
 * Stage 3 (workflow spec §9): checks the requirements against one runtime's
 * capability report. Returns a CAPABILITY_MISSING problem per node that can't run.
 * A condition on a templated value can only be checked at run time, so it is
 * not reported here; the engine checks again just before the node runs.
 */
export function checkCapabilities(
  workflow: unknown,
  registry: NodeRegistry,
  capabilities: readonly string[],
): Problem[] {
  const have = new Set(capabilities);
  const problems: Problem[] = [];
  const list = isPlainObject(workflow) && Array.isArray(workflow['nodes']) ? workflow['nodes'] : [];
  for (const [i, node] of list.entries()) {
    if (!isPlainObject(node)) continue;
    const registered = registry.get(String(node['type']), Number(node['typeVersion']));
    if (!registered) continue;
    const m = registered.manifest;
    const base = {
      code: 'CAPABILITY_MISSING' as const,
      path: `/nodes/${i}`,
      nodeId: String(node['id']),
      nodeType: m.type,
    };
    if (!satisfied(m.requires.anyOf, have)) {
      problems.push(
        problem({
          ...base,
          message: `"${String(node['name'])}" (${m.displayName}) can't run here: this runtime lacks ${describeSets(m.requires.anyOf)}.`,
          hint: 'Run this workflow on a runtime that has it, such as the worker.',
          details: { needsAnyOf: m.requires.anyOf, have: [...have].sort() },
        }),
      );
      continue;
    }
    for (const rule of m.requiresWhen ?? []) {
      if (ruleApplies(rule.when, node['config']) === true && !satisfied(rule.anyOf, have)) {
        problems.push(
          problem({
            ...base,
            path: `/nodes/${i}/config${rule.when.path}`,
            message: rule.message,
            hint: 'Change this field, or run the workflow on a runtime that supports it.',
            details: { needsAnyOf: rule.anyOf, have: [...have].sort() },
          }),
        );
      }
    }
  }
  return problems;
}

function describeSets(anyOf: readonly CapabilitySet[]): string {
  return anyOf.map((set) => set.join(' + ')).join(' or ');
}
