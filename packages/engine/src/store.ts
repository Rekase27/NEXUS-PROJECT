/**
 * The run store contract, and an in-memory store. Durable stores (SQLite in
 * the worker, IndexedDB in the PWA) come in Phase 4 and meet the same contract.
 */
import type { RunEvent } from './journal.js';

export interface RunStore {
  /**
   * Creates a run, atomically, unless a run already exists for this
   * submission ID (EX-14, D-075 OQ-9). Then it returns that run instead.
   */
  createRun(
    runId: string,
    submissionId: string,
    events: readonly RunEvent[],
  ): Promise<{ runId: string; created: boolean }>;
  /** Appends events atomically: all of them or none. */
  append(runId: string, events: readonly RunEvent[]): Promise<void>;
  read(runId: string): Promise<RunEvent[]>;
  listRuns(): Promise<string[]>;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function createMemoryStore(): RunStore {
  const runs = new Map<string, RunEvent[]>();
  const bySubmission = new Map<string, string>();
  return {
    createRun(runId, submissionId, events) {
      const existing = bySubmission.get(submissionId);
      if (existing !== undefined) return Promise.resolve({ runId: existing, created: false });
      if (runs.has(runId)) return Promise.reject(new Error(`Run ${runId} already exists.`));
      bySubmission.set(submissionId, runId);
      runs.set(runId, copy([...events]));
      return Promise.resolve({ runId, created: true });
    },
    append(runId, events) {
      const journal = runs.get(runId);
      if (!journal) return Promise.reject(new Error(`No run ${runId}.`));
      journal.push(...copy([...events]));
      return Promise.resolve();
    },
    read(runId) {
      return Promise.resolve(copy(runs.get(runId) ?? []));
    },
    listRuns() {
      return Promise.resolve([...runs.keys()]);
    },
  };
}
