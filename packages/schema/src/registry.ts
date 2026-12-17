/**
 * Node registry: the node manifests a runtime knows, each with its generated
 * config validator. Manifests follow connector spec §6.
 */
import {
  builtInConfigValidators,
  builtInManifests,
  builtInOutputValidators,
  validateManifestSchema,
} from './generated/validators.js';

/** One Ajv error, as the generated validators report it. */
export interface SchemaError {
  readonly instancePath: string;
  readonly schemaPath: string;
  readonly keyword: string;
  readonly params: Record<string, unknown>;
  readonly message?: string;
  /** Set by Ajv for a propertyNames failure: the name at fault. */
  readonly propertyName?: string;
}

/** A generated (build-time) validator. */
export interface CompiledValidator {
  (data: unknown): boolean;
  errors?: SchemaError[] | null;
}

export type CapabilitySet = readonly string[];

export interface ValueRule {
  readonly path: string;
  readonly equals?: unknown;
  readonly startsWith?: string;
  readonly in?: readonly unknown[];
  readonly default?: unknown;
}

export interface NodeManifest {
  readonly type: string;
  readonly typeVersion: number;
  readonly displayName: string;
  readonly description: string;
  readonly category: 'trigger' | 'action' | 'logic' | 'data';
  readonly ports: { readonly inputs: readonly string[]; readonly outputs: readonly string[] };
  readonly configSchema: Record<string, unknown>;
  readonly outputSchema: Record<string, unknown>;
  readonly requires: { readonly anyOf: readonly CapabilitySet[] };
  readonly requiresWhen?: readonly {
    readonly when: ValueRule;
    readonly anyOf: readonly CapabilitySet[];
    readonly message: string;
  }[];
  readonly permissions: readonly string[];
  readonly sideEffects: 'none' | 'local' | 'external' | 'config-dependent';
  readonly sideEffectRule?: readonly { readonly when: ValueRule; readonly sideEffects: string }[];
  readonly idempotency: string;
  readonly timeouts?: { readonly defaultMs: number; readonly maxMs: number };
  readonly limits?: Record<string, number>;
  readonly outputClassification: string;
  readonly errors: readonly string[];
}

export interface RegisteredNode {
  readonly manifest: NodeManifest;
  readonly validateConfig: CompiledValidator;
  /** One validator per output port, from the manifest's outputSchema. */
  readonly validateOutput: Readonly<Record<string, CompiledValidator>>;
}

export class RegistryError extends Error {
  override readonly name = 'RegistryError';
}

export class NodeRegistry {
  readonly #nodes = new Map<string, RegisteredNode>();

  /** Adds a node type. The manifest is checked against the meta-schema first. */
  register(
    manifest: unknown,
    validateConfig: CompiledValidator,
    validateOutput: Readonly<Record<string, CompiledValidator>> = {},
  ): void {
    const check = validateManifestSchema as CompiledValidator;
    if (!check(manifest)) {
      const first = check.errors?.[0];
      throw new RegistryError(
        `Manifest refused: ${first ? `${first.instancePath || '/'} ${first.message ?? first.keyword}` : 'invalid'}.`,
      );
    }
    const m = manifest as NodeManifest;
    const key = `${m.type}@${m.typeVersion}`;
    if (this.#nodes.has(key)) throw new RegistryError(`${key} is already registered.`);
    for (const port of m.ports.outputs) {
      if (!Object.hasOwn(m.outputSchema, port)) {
        throw new RegistryError(`${key}: output port "${port}" has no outputSchema.`);
      }
    }
    this.#nodes.set(key, { manifest: m, validateConfig, validateOutput });
  }

  get(type: string, typeVersion: number): RegisteredNode | undefined {
    return this.#nodes.get(`${type}@${typeVersion}`);
  }

  hasType(type: string): boolean {
    for (const node of this.#nodes.values()) if (node.manifest.type === type) return true;
    return false;
  }

  versionsOf(type: string): number[] {
    return [...this.#nodes.values()]
      .filter((n) => n.manifest.type === type)
      .map((n) => n.manifest.typeVersion)
      .sort((a, b) => a - b);
  }

  list(): RegisteredNode[] {
    return [...this.#nodes.values()];
  }
}

/** The five MVP node types (workflow spec §6). */
export function defaultRegistry(): NodeRegistry {
  const registry = new NodeRegistry();
  const validators = builtInConfigValidators as Record<string, CompiledValidator>;
  const outputs = builtInOutputValidators as Record<string, Record<string, CompiledValidator>>;
  for (const manifest of builtInManifests as unknown as NodeManifest[]) {
    const validate = validators[`${manifest.type}@${manifest.typeVersion}`];
    if (!validate)
      throw new RegistryError(`No validator for ${manifest.type}@${manifest.typeVersion}.`);
    registry.register(
      manifest,
      validate,
      outputs[`${manifest.type}@${manifest.typeVersion}`] ?? {},
    );
  }
  return registry;
}
