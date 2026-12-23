/**
 * The worker's side of the data lifecycle: the shared rules (`@nexus/data`)
 * over the SQLite store, which answers at once.
 */
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  dataRules,
  runLater,
  runNow,
  type DeleteResult,
  type ExportStatus,
  type ImportPreview,
  type ImportResult,
  type Retention,
  type RetentionCategory,
  type RetentionResult,
  type RunReview,
} from '@nexus/data';
import type { Engine, Redactor, Resolution, RunEvent, RunView } from '@nexus/engine';
import type {
  AuditEntry,
  DataStore,
  DataWrite,
  ExportManifest,
  WorkflowRecord,
} from '@nexus/storage';
import type { SqliteStore } from '@nexus/storage/node';

export {
  RETENTION_CATEGORIES,
  SETTABLE_RETENTION,
  WorkflowNotConfirmedError,
  type DeleteResult,
  type ImportItem,
  type ImportPreview,
  type ImportResult,
  type Retention,
  type RetentionCategory,
  type RetentionResult,
} from '@nexus/data';

export interface Workspace {
  readonly settings: {
    privateNetwork(): boolean;
    setPrivateNetwork(on: boolean): void;
    debugLogging(): boolean;
    setDebugLogging(on: boolean): void;
  };
  retention(): Record<RetentionCategory, Retention>;
  /** Shortening asks for a copy first (D-073): pass `copyMade` once the user has one, or chose not to. */
  setRetention(
    category: RetentionCategory,
    value: Retention,
    confirm?: { copyMade?: boolean },
  ): { ok: true } | { ok: false; needsCopy: boolean; message: string };
  /** Deletes what the user's retention settings say has expired. With the default, nothing. */
  applyRetention(now?: number): Promise<RetentionResult>;
  /** What a history limit would delete now. */
  previewRetention(days: number, now?: number): Promise<{ runs: number; kept: number }>;
  deleteRun(runId: string): Promise<DeleteResult>;
  deleteWorkflow(id: string, version: number): DeleteResult;
  auditLog(): AuditEntry[];
  audit(type: string, detail: Record<string, unknown>): void;
  saveWorkflow(definition: Record<string, unknown>): Promise<WorkflowRecord>;
  workflows(): WorkflowRecord[];
  /** Runs a saved workflow. An imported one runs only after its first run is confirmed. */
  runWorkflow(id: string, version: number, submissionId: string): Promise<RunView>;
  /** What running this version would do, and whether the user has agreed to all of it. */
  reviewRun(id: string, version: number): RunReview;
  confirmFirstRun(id: string, version: number): void;
  resolve(runId: string, resolution: Resolution): Promise<RunView>;
  exportData(meta?: {
    packageId?: string;
    now?: number;
    runs?: boolean;
  }): Promise<{ text: string; manifest: ExportManifest }>;
  /** When data was last exported, and whether it is time to remind the user. */
  exportStatus(now?: number): ExportStatus;
  remindLater(now?: number): void;
  previewImport(text: string): Promise<ImportPreview>;
  applyImport(text: string): Promise<ImportResult>;
}

export interface WorkspaceOptions {
  readonly store: SqliteStore<RunEvent>;
  readonly engine: Engine;
  readonly redactor: Redactor;
  readonly clock?: () => number;
  readonly ids?: () => string;
}

function apply(store: SqliteStore<RunEvent>, change: DataWrite): void {
  switch (change.op) {
    case 'setSetting':
      return store.setSetting(change.key, change.value);
    case 'audit':
      store.audit(change.type, change.detail);
      return;
    case 'putWorkflow':
      return store.putWorkflow(change.record);
    case 'setWorkflowEnabled':
      return store.setWorkflowEnabled(change.id, change.version, change.enabled);
    case 'deleteWorkflow':
      return store.deleteWorkflow(change.id, change.version);
    case 'putImportedRun':
      return store.putImportedRun(change.run);
    case 'deleteImportedRun':
      return store.deleteImportedRun(change.runId);
    case 'deleteRun':
      return store.deleteRun(change.runId);
  }
}

function sqliteData(store: SqliteStore<RunEvent>): DataStore<RunEvent> {
  return {
    read: (runId) => store.read(runId),
    listRuns: () => store.listRuns(),
    getSetting: (key) => store.getSetting(key),
    auditLog: () => store.auditLog(),
    listWorkflows: () => store.listWorkflows(),
    listImportedRuns: () => store.listImportedRuns(),
    deleteDiagnostics: (before) => store.deleteDiagnostics(before),
    write: (what, changes) =>
      store.atomically(what, () => {
        for (const change of changes) apply(store, change);
      }),
    /** Copies deletion can't reach, named for this data folder. */
    notReached(what) {
      const dir = dirname(store.file);
      const safety = readdirSync(dir).filter((f) => f.startsWith(`${basename(store.file)}.pre-v`));
      return [
        'copies made earlier: data-folder copies and export packages',
        ...(safety.length
          ? [`the safety copies made before upgrades, in the data folder: ${safety.join(', ')}`]
          : []),
        ...(what === 'run' ? ['files the run saved in the output folder: they are yours'] : []),
        'copies kept outside NEXUS: backups, file-system snapshots and cloud sync of the data folder',
        'traces the disk itself may keep (SSD wear levelling); NEXUS can’t reach those',
      ];
    },
  };
}

export function createWorkspace(options: WorkspaceOptions): Workspace {
  const rules = dataRules({ ...options, store: sqliteData(options.store) });
  return {
    settings: {
      privateNetwork: () => runNow(rules.settings.privateNetwork()),
      setPrivateNetwork: (on) => runNow(rules.settings.setPrivateNetwork(on)),
      debugLogging: () => runNow(rules.settings.debugLogging()),
      setDebugLogging: (on) => runNow(rules.settings.setDebugLogging(on)),
    },
    retention: () => runNow(rules.retention()),
    setRetention: (category, value, confirm) =>
      runNow(rules.setRetention(category, value, confirm)),
    applyRetention: (now) => runLater(rules.applyRetention(now)),
    previewRetention: (days, now) => runLater(rules.previewRetention(days, now)),
    deleteRun: (runId) => runLater(rules.deleteRun(runId)),
    deleteWorkflow: (id, version) => runNow(rules.deleteWorkflow(id, version)),
    auditLog: () => runNow(rules.auditLog()),
    audit: (type, detail) => runNow(rules.audit(type, detail)),
    saveWorkflow: (definition) => runLater(rules.saveWorkflow(definition)),
    workflows: () => runNow(rules.workflows()),
    runWorkflow: (id, version, submissionId) =>
      runLater(rules.runWorkflow(id, version, submissionId)),
    reviewRun: (id, version) => runNow(rules.reviewRun(id, version)),
    confirmFirstRun: (id, version) => runNow(rules.confirmFirstRun(id, version)),
    resolve: (runId, resolution) => runLater(rules.resolve(runId, resolution)),
    exportData: (meta) => runLater(rules.exportData(meta)),
    exportStatus: (now) => runNow(rules.exportStatus(now)),
    remindLater: (now) => runNow(rules.remindLater(now)),
    previewImport: (text) => runLater(rules.previewImport(text)),
    applyImport: (text) => runLater(rules.applyImport(text)),
  };
}
