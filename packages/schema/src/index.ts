/**
 * @nexus/schema: the workflow JSON Schema and validator arrive in Gate 2 Phase 2.
 * Phase 1 holds only the shared package description type. Platform-neutral:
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
