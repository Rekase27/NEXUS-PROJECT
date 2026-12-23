/** @nexus/data: the data lifecycle, one set of rules for every runtime. Platform-neutral. */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/data',
  phase: 2,
  purpose: 'Settings, retention, deletion, audit, export and import rules',
  platformNeutral: true,
};

export {
  RETENTION_CATEGORIES,
  SETTABLE_RETENTION,
  WorkflowNotConfirmedError,
  dataRules,
  effectKey,
  reviewKeys,
} from './rules.js';
export type {
  DataRulesOptions,
  DeleteResult,
  ExportStatus,
  ImportItem,
  ImportPreview,
  ImportResult,
  Retention,
  RetentionCategory,
  RetentionResult,
  RunReview,
  SetRetentionResult,
} from './rules.js';
export { asPromises, get, runLater, runNow, type AsPromises, type Steps } from './steps.js';
