/** @nexus/testing: shared fixtures, test doubles and the conformance runner (testing standards §4, §6). */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/testing',
  phase: 4,
  purpose: 'Shared fixtures and conformance tests',
  platformNeutral: true,
};

export {
  fakeClock,
  candidateNames,
  folderFiles,
  httpDouble,
  offeredFiles,
  seededIds,
  sha256Hex,
  systemClock,
  tempName,
} from './doubles.js';
export type {
  Arrival,
  FakeClock,
  FileDouble,
  FileDoubleOptions,
  HttpDouble,
  HttpDoubleOptions,
  HttpStep,
  SavedFile,
} from './doubles.js';
export { FIXTURES, PROFILE_CAPABILITIES } from './fixtures.js';
export type { Expectation, Profile, RunFixture } from './fixtures.js';
export { runConformance, runFixture } from './runner.js';
export type { ConformanceSummary, FixtureResult, Observed } from './runner.js';
export { runStorageConformance } from './storage-conformance.js';
export type { StorageCheck, StoreFactory } from './storage-conformance.js';
export {
  checkJournal,
  cleanRun,
  MATRIX_NODES,
  MATRIX_WORKFLOW,
  MATRIX_ROUTES,
  matrixCases,
  matrixUser,
  runFaultCase,
  runFaultMatrix,
  settleRun,
} from './recovery.js';
export type { CaseResult, FaultCase, FaultMode, MatrixHost, ScriptedUser } from './recovery.js';
