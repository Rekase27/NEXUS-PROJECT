/**
 * @nexus/engine: runs a workflow one node at a time (Gate 2 Phase 3).
 * Platform-neutral: no Node-only or browser-only APIs (ADR-0003 §1).
 */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/engine',
  phase: 5,
  purpose: 'Platform-neutral workflow engine',
  platformNeutral: true,
};

export {
  createEngine,
  DEFAULT_WORKFLOW_TIMEOUT_MS,
  EngineConfigError,
  MAX_VALUE_BYTES,
  PersistenceError,
  RuntimeStop,
  StorageLowError,
} from './engine.js';
export type {
  Engine,
  EngineOptions,
  FaultPoint,
  InspectResult,
  RecoveryPlan,
  Resolution,
  SubmitRequest,
} from './engine.js';
export { errorOutput, internalError, nexusError } from './errors.js';
export type { ErrorExtras } from './errors.js';
export { project } from './journal.js';
export type { NodeView, OperationView, RunEvent, RunView } from './journal.js';
export {
  checkPolicy,
  DEFAULT_RETRY_POLICY,
  httpStatusOutcome,
  isTransientStatus,
  parseRetryAfter,
  TRANSIENT_HTTP_STATUSES,
} from './policy.js';
export type { RetryPolicy } from './policy.js';
export {
  canTransition,
  IllegalTransitionError,
  RUN_STATES,
  TERMINAL_STATES,
  TRANSITIONS,
} from './states.js';
export type { NodeState, OperationState, RunState } from './states.js';
export { createMemoryStore } from './store.js';
export type { RunStore } from './store.js';
export type * from './types.js';
export { createRedactor, isRedactedKey, REDACTED } from './redact.js';
export type { Redactor } from './redact.js';
