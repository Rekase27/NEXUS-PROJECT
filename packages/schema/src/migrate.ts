/**
 * Schema versions and migration (workflow spec §11.1 and §11.4; connector spec
 * §10). The MVP has only schema version 1.0, so no migration function exists
 * yet. The framework is here, tested with test-only migrations, so the first
 * real one has a place to go and a test pattern to follow.
 */
import { isPlainObject } from './pointer.js';

export const SUPPORTED_SCHEMA = { major: 1, minor: 0 } as const;
export const CURRENT_SCHEMA_VERSION = `${SUPPORTED_SCHEMA.major}.${SUPPORTED_SCHEMA.minor}`;

export interface SchemaVersion {
  readonly major: number;
  readonly minor: number;
}

export function parseSchemaVersion(value: unknown): SchemaVersion | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/.exec(value);
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : undefined;
}

export type SchemaSupport = 'supported' | 'too-new' | 'needs-migration' | 'unreadable';

/** §11.1: same major with equal or lower minor is read as is; higher is too new. */
export function schemaSupport(
  value: unknown,
  supported: SchemaVersion = SUPPORTED_SCHEMA,
): SchemaSupport {
  const v = parseSchemaVersion(value);
  if (!v) return 'unreadable';
  if (v.major > supported.major) return 'too-new';
  if (v.major < supported.major) return 'needs-migration';
  return v.minor > supported.minor ? 'too-new' : 'supported';
}

/** Moves a document from major N to major N + 1. Must not change its meaning. */
export type DocumentMigration = (document: Record<string, unknown>) => Record<string, unknown>;

export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

export interface MigrationResult {
  readonly document: Record<string, unknown>;
  /** Majors stepped through, such as ["0 to 1"]. Empty when nothing changed. */
  readonly steps: readonly string[];
}

/**
 * Migrates an older-major document one major at a time (§11.1). The input is
 * never changed. The caller tells the user, and saves the result as a new
 * `version` only when the user saves (§11.4).
 */
export function migrateDocument(
  document: Record<string, unknown>,
  migrations: Readonly<Record<number, DocumentMigration>> = {},
  supported: SchemaVersion = SUPPORTED_SCHEMA,
): MigrationResult {
  const steps: string[] = [];
  let current = structuredClone(document);
  for (;;) {
    const support = schemaSupport(current['schemaVersion'], supported);
    if (support === 'supported') return { document: current, steps };
    if (support !== 'needs-migration') {
      throw new MigrationError(
        `Schema version ${String(current['schemaVersion'])} can't be migrated (${support}).`,
      );
    }
    const parsed = parseSchemaVersion(current['schemaVersion']);
    if (!parsed) throw new MigrationError('Unreadable schema version.');
    const from = parsed.major;
    const step = migrations[from];
    if (!step) throw new MigrationError(`No migration from schema major ${from}.`);
    const next = step(structuredClone(current));
    const to = parseSchemaVersion(next['schemaVersion']);
    if (!to || to.major !== from + 1) {
      throw new MigrationError(`The migration from major ${from} must produce major ${from + 1}.`);
    }
    steps.push(`${from} to ${to.major}`);
    current = next;
  }
}

/** Moves one node's config from type version N to N + 1 (connector spec §10). */
export type NodeMigration = (config: Record<string, unknown>) => Record<string, unknown>;

/**
 * Upgrades a node to a newer type version, one version at a time. Never
 * automatic: the caller shows the change to the user (§11.4).
 * `migrations` is keyed `type@fromVersion`.
 */
export function upgradeNode(
  node: Record<string, unknown>,
  toVersion: number,
  migrations: Readonly<Record<string, NodeMigration>>,
): Record<string, unknown> {
  const type = node['type'];
  let version = node['typeVersion'];
  if (typeof type !== 'string' || typeof version !== 'number' || !isPlainObject(node['config'])) {
    throw new MigrationError('Not a node.');
  }
  if (toVersion < version)
    throw new MigrationError('A node is never moved to an older type version.');
  let config = structuredClone(node['config']);
  while (version < toVersion) {
    const step = migrations[`${type}@${version}`];
    if (!step) throw new MigrationError(`No migration for ${type} from version ${version}.`);
    config = step(config);
    version += 1;
  }
  return { ...structuredClone(node), typeVersion: version, config };
}
