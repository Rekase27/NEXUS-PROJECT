/** @nexus/testing: shared fixtures, test doubles and the conformance runner (testing standards §4, §6). */
import type { PackageInfo } from '@nexus/schema';

export const packageInfo: PackageInfo = {
  name: '@nexus/testing',
  phase: 3,
  purpose: 'Shared fixtures and conformance tests',
  platformNeutral: true,
};

export {
  fakeClock,
  folderFiles,
  httpDouble,
  offeredFiles,
  seededIds,
  systemClock,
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
