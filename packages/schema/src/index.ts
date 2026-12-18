/**
 * @nexus/schema: the workflow JSON Schema, node manifests and validator
 * (Gate 2 Phase 2). Platform-neutral:
 * no Node-only or browser-only APIs (ADR-0003 §1).
 */
export interface PackageInfo {
  readonly name: `@nexus/${string}`;
  /** The Gate 2 phase that fills this package (implementation plan §5). */
  readonly phase: 1 | 2 | 3 | 4 | 5;
  readonly purpose: string;
  /** Platform-neutral packages may run in Node and in a browser engine. */
  readonly platformNeutral: boolean;
}

export const packageInfo: PackageInfo = {
  name: '@nexus/schema',
  phase: 2,
  purpose: 'Workflow JSON Schema and validator',
  platformNeutral: true,
};

export { resolveConfig, walkStrings } from './config-walk.js';
export type { SchemaNode } from './config-walk.js';
export { canonicalize, CanonicalizationError, definitionHash, sha256Hex } from './canonical.js';
export {
  CURRENT_SCHEMA_VERSION,
  migrateDocument,
  MigrationError,
  parseSchemaVersion,
  schemaSupport,
  SUPPORTED_SCHEMA,
  upgradeNode,
} from './migrate.js';
export type {
  DocumentMigration,
  MigrationResult,
  NodeMigration,
  SchemaSupport,
  SchemaVersion,
} from './migrate.js';
export { getAtPointer, isPlainObject, pointer } from './pointer.js';
export { problem } from './problems.js';
export type { Problem, ValidationCode } from './problems.js';
export { defaultRegistry, NodeRegistry, RegistryError } from './registry.js';
export type { CompiledValidator, NodeManifest, RegisteredNode, SchemaError } from './registry.js';
export {
  checkCapabilities,
  resolveSideEffects,
  ruleApplies,
  workflowRequirements,
} from './requirements.js';
export type { NodeRequirement, WorkflowRequirements } from './requirements.js';
export {
  isForbiddenHeader,
  isRedactedHeaderName,
  isSecretHeaderName,
  isSecretName,
} from './secrets.js';
export {
  evaluateTemplate,
  hasTemplate,
  MAX_PATH_DEPTH,
  MAX_TEMPLATES_PER_STRING,
  MISSING,
  parseTemplate,
  ReferenceNotFoundError,
  resolveReference,
  TemplateSyntaxError,
} from './template.js';
export type { ParsedTemplate, Reference, TemplateScope } from './template.js';
export { MAX_ATTEMPTS } from './translate.js';
export { LIMITS, validateWorkflow } from './validate.js';
export type { ValidateOptions, ValidationResult } from './validate.js';
export { reviewWorkflow } from './review.js';
export type { WorkflowReview } from './review.js';
