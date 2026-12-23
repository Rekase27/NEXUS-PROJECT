/** What the user should know about their data: how safe it is, and how much there is. */
import type { ExportStatus } from '@nexus/data';
import type { StorageHealth } from '@nexus/storage';
import { useStored } from '../runs/history.js';
import type { AppRuntime } from '../runtime/runtime.js';
import { listEntries } from '../workflows/entries.js';

export interface DataStatus {
  readonly health: StorageHealth;
  /** Everything NEXUS keeps here, its own files included. Not known in every browser. */
  readonly usedBytes?: number;
  /** The browser agreed not to clear the data when the device runs low (C-112). */
  readonly persistent: boolean;
  readonly workflows: number;
  /** Names of workflows whose last changes aren't in a saved version, so not in an export. */
  readonly unsaved: readonly string[];
  readonly runs: number;
  readonly exported: ExportStatus | undefined;
}

export async function dataStatus(runtime: AppRuntime): Promise<DataStatus> {
  const { store } = runtime;
  const [health, estimate, persistent, entries, runs, imported, exported] = await Promise.all([
    store.health(),
    navigator.storage.estimate().catch(() => undefined),
    navigator.storage.persisted().catch(() => false),
    listEntries(runtime),
    store.listRuns(),
    store.listImportedRuns(),
    runtime.role === 'owner' ? runtime.data.exportStatus() : undefined,
  ]);
  return {
    health,
    ...(estimate?.usage === undefined ? {} : { usedBytes: estimate.usage }),
    persistent,
    workflows: entries.length,
    unsaved: entries.filter((e) => e.state !== 'saved').map((e) => e.workflow.name),
    runs: runs.length + imported.length,
    exported,
  };
}

export const useDataStatus = (runtime: AppRuntime | undefined) => useStored(runtime, dataStatus);
