/**
 * What an imported workflow would do, for the review before its first run
 * (security spec §10.3, Proposed): the hosts it contacts (a templated address
 * is "decided at run time"), the permissions its nodes need, what changes
 * outside NEXUS, and the credentials it references.
 */
import type { NodeRegistry } from './registry.js';
import { resolveSideEffects } from './requirements.js';

export interface WorkflowReview {
  readonly nodes: number;
  /** Hosts named in the workflow, sorted. */
  readonly hosts: readonly string[];
  /** Nodes whose address is decided when the workflow runs, from templates. */
  readonly hostsDecidedAtRunTime: readonly string[];
  readonly permissions: readonly string[];
  /**
   * Nodes that change something outside the run: `external` (another system) or
   * `local` (files). `host` is where it goes, when the workflow names it.
   */
  readonly effects: readonly { nodeId: string; type: string; effect: string; host?: string }[];
  /** Credential references. None in the first release: no node accepts credentials (D-049). */
  readonly credentials: readonly string[];
  /** Node types this NEXUS doesn't know. */
  readonly unknownNodes: readonly string[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

export function reviewWorkflow(workflow: unknown, registry: NodeRegistry): WorkflowReview {
  const nodes = isObject(workflow) && Array.isArray(workflow['nodes']) ? workflow['nodes'] : [];
  const hosts = new Set<string>();
  const runTime: string[] = [];
  const permissions = new Set<string>();
  const effects: { nodeId: string; type: string; effect: string; host?: string }[] = [];
  const unknown: string[] = [];
  for (const node of nodes) {
    if (!isObject(node)) continue;
    const id = String(node['id']);
    const type = String(node['type']);
    const config = isObject(node['config']) ? node['config'] : {};
    const registered = registry.get(type, Number(node['typeVersion']));
    if (!registered) {
      unknown.push(`${id} (${type}@${String(node['typeVersion'])})`);
      continue;
    }
    for (const p of registered.manifest.permissions) permissions.add(p);
    const url = config['url'];
    let host: string | undefined;
    if (typeof url === 'string') {
      // A template anywhere before the path can change the host.
      const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(url)?.[1];
      if (authority === undefined || authority.includes('{{')) runTime.push(id);
      else hosts.add((host = authority.replace(/^.*@/, '').toLowerCase()));
    }
    const effect = resolveSideEffects(registered.manifest, config);
    if (effect !== 'none')
      effects.push({ nodeId: id, type, effect, ...(host === undefined ? {} : { host }) });
  }
  return {
    nodes: nodes.length,
    hosts: [...hosts].sort(),
    hostsDecidedAtRunTime: runTime,
    permissions: [...permissions].sort(),
    effects,
    credentials: [],
    unknownNodes: unknown,
  };
}
