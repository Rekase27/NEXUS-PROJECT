/**
 * The worker's data lifecycle (Gate 2 Phase 5): settings, retention,
 * deletion, the audit history, export and import with review.
 *
 * - Retention is the user's choice per category; the default is to keep
 *   everything, and NEXUS deletes nothing automatically by default (D-073).
 * - Records needed for an unfinished or uncertain run are always kept
 *   (database spec §3, Approved).
 * - Every event of security spec §12 that the worker has is audited, with
 *   details redacted (§11.3).
 */
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import {
  project,
  TERMINAL_STATES,
  type Engine,
  type Redactor,
  type Resolution,
  type RunEvent,
  type RunView,
} from '@nexus/engine';
import {
  canonicalize,
  definitionHash,
  defaultRegistry,
  reviewWorkflow,
  validateWorkflow,
  type WorkflowReview,
} from '@nexus/schema';
import {
  buildPackage,
  EXCLUDED_FROM_EXPORT,
  readPackage,
  type ExportManifest,
  type PackageRefusal,
} from '@nexus/storage';
import type { AuditEntry, SqliteStore, WorkflowRecord } from '@nexus/storage/node';

// ------------------------------------------------------------ retention

/** Database spec §10 categories (EX-13). */
export const RETENTION_CATEGORIES = [
  'history',
  'diagnostics',
  'workflows',
  'outputs',
  'ai-memories',
] as const;
export type RetentionCategory = (typeof RETENTION_CATEGORIES)[number];
export type Retention = 'forever' | { readonly days: number };

/**
 * What the user can set in Gate 2. The others are kept until the user deletes
 * them: workflow definitions one by one; outputs are the user's own files in
 * the output folder, which NEXUS never deletes; AI memories don't exist yet.
 */
export const SETTABLE_RETENTION: readonly RetentionCategory[] = ['history', 'diagnostics'];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Operation states whose outcome is known: nothing left to reconcile. */
const SETTLED_OPS: ReadonlySet<string> = new Set([
  'succeeded',
  'failed_known',
  'not_dispatched',
  'cancelled_before_dispatch',
]);

const isShorter = (next: Retention, current: Retention): boolean =>
  next !== 'forever' && (current === 'forever' || next.days < current.days);

// ------------------------------------------------------------ results

export interface DeleteResult {
  readonly deleted: boolean;
  /** Why not, when `deleted` is false. */
  readonly refused?: string;
  /** What deletion doesn't reach (database spec §10: say so). */
  readonly notReached: readonly string[];
}

export interface RetentionResult {
  readonly deletedRuns: readonly string[];
  readonly keptRuns: readonly { runId: string; reason: string }[];
  readonly deletedDiagnostics: number;
}

export interface ImportItem {
  readonly id: string;
  readonly version?: number;
  /** `same`: already here, skipped. `conflict`: here with other content, skipped and reported. */
  readonly status: 'new' | 'same' | 'conflict';
}

export type ImportPreview =
  | {
      readonly ok: true;
      readonly manifest: ExportManifest;
      readonly warnings: readonly string[];
      readonly workflows: readonly (ImportItem & { name: string; review: WorkflowReview })[];
      readonly runs: readonly ImportItem[];
      /** What happens on import (security spec §10.3; G1-11). */
      readonly notes: readonly string[];
    }
  | { readonly ok: false; readonly reason: PackageRefusal; readonly message: string };

export type ImportResult =
  | {
      readonly ok: true;
      readonly workflowsAdded: number;
      readonly runsAdded: number;
      readonly skipped: number;
      readonly conflicts: readonly string[];
    }
  | { readonly ok: false; readonly reason: PackageRefusal; readonly message: string };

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
  deleteRun(runId: string): Promise<DeleteResult>;
  deleteWorkflow(id: string, version: number): DeleteResult;
  auditLog(): AuditEntry[];
  audit(type: string, detail: Record<string, unknown>): void;
  saveWorkflow(definition: Record<string, unknown>): Promise<WorkflowRecord>;
  workflows(): WorkflowRecord[];
  /** Runs a saved workflow. An imported one runs only after its first run is confirmed. */
  runWorkflow(id: string, version: number, submissionId: string): Promise<RunView>;
  confirmFirstRun(id: string, version: number): void;
  resolve(runId: string, resolution: Resolution): Promise<RunView>;
  exportData(meta?: {
    packageId?: string;
    now?: number;
  }): Promise<{ text: string; manifest: ExportManifest }>;
  previewImport(text: string): Promise<ImportPreview>;
  applyImport(text: string): Promise<ImportResult>;
}

export class WorkflowNotConfirmedError extends Error {
  override readonly name = 'WorkflowNotConfirmedError';
}

export interface WorkspaceOptions {
  readonly store: SqliteStore<RunEvent>;
  readonly engine: Engine;
  readonly redactor: Redactor;
  readonly clock?: () => number;
  readonly ids?: () => string;
}

const SETTING_PRIVATE = 'network.privateNetwork';
const SETTING_DEBUG = 'logging.debug';
const retentionKey = (c: RetentionCategory) => `retention.${c}`;

export function createWorkspace(options: WorkspaceOptions): Workspace {
  const { store, engine, redactor } = options;
  const now = options.clock ?? Date.now;
  const registry = defaultRegistry();

  const audit = (type: string, detail: Record<string, unknown>) => {
    store.audit(type, redactor.redact(detail));
  };

  const flag = (key: string) => store.getSetting(key) === 'true';
  const setFlag = (key: string, on: boolean) => {
    const from = flag(key);
    store.setSetting(key, String(on));
    // Security spec §12: the change is audited, even when it changes nothing.
    audit('setting.changed', { setting: key, from, to: on });
  };

  const retention = (): Record<RetentionCategory, Retention> => {
    const out = {} as Record<RetentionCategory, Retention>;
    for (const c of RETENTION_CATEGORIES) {
      const raw = store.getSetting(retentionKey(c));
      out[c] = raw && /^\d+$/.test(raw) ? { days: Number(raw) } : 'forever';
    }
    return out;
  };

  /** Copies deletion can't reach, named for this data folder. */
  const notReached = (what: 'run' | 'workflow'): string[] => {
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
  };

  /**
   * Why a run must be kept, or undefined when it may go. An unfinished run is
   * always kept. Retention also keeps a finished run with an operation whose
   * outcome was never settled (the user closed it as failed): only the user
   * deletes that one, by choice.
   */
  const keepReason = (view: RunView, by: 'user' | 'retention'): string | undefined => {
    if (!TERMINAL_STATES.has(view.state))
      return `it is ${view.state}: unfinished runs are always kept`;
    const open = Object.values(view.ops).find((o) => !SETTLED_OPS.has(o.state));
    if (open && by === 'retention')
      return `operation ${open.opId} is ${open.state}; delete it yourself if you no longer need it`;
    return undefined;
  };

  const runEvents = async (runId: string) => (await store.read(runId)) as RunEvent[];

  async function deleteRun(runId: string, why: 'user' | 'retention'): Promise<DeleteResult> {
    const events = await runEvents(runId);
    if (events.length === 0) return { deleted: false, refused: `No run ${runId}.`, notReached: [] };
    const reason = keepReason(project(events), why);
    if (reason) return { deleted: false, refused: `${runId} is kept: ${reason}.`, notReached: [] };
    store.deleteRun(runId);
    audit('data.deleted', { category: 'history', runId, by: why });
    return { deleted: true, notReached: notReached('run') };
  }

  async function exportData(meta: { packageId?: string; now?: number } = {}) {
    const workflows = store.listWorkflows().map((w) => ({
      id: w.id,
      version: w.version,
      hash: w.hash,
      definition: w.definition,
    }));
    const runs = [];
    for (const runId of await store.listRuns())
      runs.push({ runId, events: redactor.redact(await runEvents(runId)) as unknown[] });
    for (const r of store.listImportedRuns())
      runs.push({ runId: r.runId, events: redactor.redact(r.events) as unknown[] });
    const packageId = meta.packageId ?? options.ids?.() ?? `pkg_${now()}`;
    const text = await buildPackage(
      { workflows, runs },
      { packageId, createdAt: new Date(meta.now ?? now()).toISOString() },
    );
    const manifest = (JSON.parse(text) as { manifest: ExportManifest }).manifest;
    audit('data.exported', {
      packageId,
      formatVersion: manifest.formatVersion,
      workflows: workflows.length,
      runs: runs.length,
    });
    return { text, manifest };
  }

  async function previewImport(text: string): Promise<ImportPreview> {
    const read = await readPackage(text);
    if (!read.ok) return read;
    const local = new Map(store.listWorkflows().map((w) => [`${w.id}@${w.version}`, w]));
    const workflows: (ImportItem & { name: string; review: WorkflowReview })[] = [];
    for (const w of read.content.workflows) {
      const result = validateWorkflow(w.definition, registry);
      if (!result.valid) {
        const first = result.problems.find((p) => p.severity === 'error');
        return {
          ok: false,
          reason: 'malformed',
          message: `Workflow ${w.id} isn’t valid: ${first?.message ?? 'unknown problem'}.`,
        };
      }
      const def = w.definition as Record<string, unknown>;
      if (
        (await definitionHash(def)) !== w.hash ||
        def['id'] !== w.id ||
        def['version'] !== w.version
      )
        return {
          ok: false,
          reason: 'malformed',
          message: `Workflow ${w.id}’s identity or hash doesn’t match its definition.`,
        };
      const here = local.get(`${w.id}@${w.version}`);
      workflows.push({
        id: w.id,
        version: w.version,
        name: typeof def['name'] === 'string' ? def['name'] : w.id,
        status: !here ? 'new' : here.hash === w.hash ? 'same' : 'conflict',
        review: reviewWorkflow(w.definition, registry),
      });
    }
    const localRuns = new Set(await store.listRuns());
    const imported = new Map(store.listImportedRuns().map((r) => [r.runId, r]));
    const runs: ImportItem[] = [];
    for (const r of read.content.runs) {
      const first = r.events[0] as { type?: unknown } | undefined;
      if (
        !r.events.every(
          (e) =>
            e !== null &&
            typeof e === 'object' &&
            typeof (e as { type?: unknown }).type === 'string',
        ) ||
        first?.type !== 'run.created'
      )
        return {
          ok: false,
          reason: 'malformed',
          message: `Run ${r.runId}’s history isn’t readable.`,
        };
      const prior = imported.get(r.runId);
      let status: ImportItem['status'] = 'new';
      if (localRuns.has(r.runId)) {
        status =
          canonicalize(await runEvents(r.runId)) === canonicalize(r.events) ? 'same' : 'conflict';
      } else if (prior) {
        status = canonicalize(prior.events) === canonicalize(r.events) ? 'same' : 'conflict';
      }
      runs.push({ id: r.runId, status });
    }
    return {
      ok: true,
      manifest: read.manifest,
      warnings: read.warnings,
      workflows,
      runs,
      notes: [
        'Imported workflows are switched off until you confirm their first run.',
        'Imported run history is for reading only: unfinished runs from it are never continued.',
        `A package never holds ${EXCLUDED_FROM_EXPORT.join(', ')}.`,
        'The checksums show the package isn’t damaged; they don’t show who made it.',
      ],
    };
  }

  async function applyImport(text: string): Promise<ImportResult> {
    const preview = await previewImport(text);
    if (!preview.ok) {
      audit('data.import-refused', { reason: preview.reason });
      return preview;
    }
    const read = await readPackage(text);
    if (!read.ok) return read; // previewImport read the same text
    const packageId = preview.manifest.packageId;
    const at = new Date(now()).toISOString();
    const conflicts = [
      ...preview.workflows
        .filter((w) => w.status === 'conflict')
        .map((w) => `workflow ${w.id} version ${String(w.version)}`),
      ...preview.runs.filter((r) => r.status === 'conflict').map((r) => `run ${r.id}`),
    ];
    const newWorkflows = new Set(
      preview.workflows.filter((w) => w.status === 'new').map((w) => `${w.id}@${w.version}`),
    );
    const newRuns = new Set(preview.runs.filter((r) => r.status === 'new').map((r) => r.id));
    // All or nothing (G1-11).
    store.atomically(`import ${packageId}`, () => {
      for (const w of read.content.workflows)
        if (newWorkflows.has(`${w.id}@${w.version}`))
          store.putWorkflow({
            id: w.id,
            version: w.version,
            hash: w.hash,
            definition: w.definition,
            enabled: false,
            source: `import:${packageId}`,
            added: at,
          });
      for (const r of read.content.runs)
        if (newRuns.has(r.runId))
          store.putImportedRun({ runId: r.runId, packageId, events: r.events, imported: at });
      audit('data.imported', {
        packageId,
        formatVersion: preview.manifest.formatVersion,
        workflowsAdded: newWorkflows.size,
        runsAdded: newRuns.size,
        conflicts: conflicts.length,
      });
    });
    return {
      ok: true,
      workflowsAdded: newWorkflows.size,
      runsAdded: newRuns.size,
      skipped: preview.workflows.length + preview.runs.length - newWorkflows.size - newRuns.size,
      conflicts,
    };
  }

  return {
    settings: {
      privateNetwork: () => flag(SETTING_PRIVATE),
      setPrivateNetwork: (on) => setFlag(SETTING_PRIVATE, on),
      debugLogging: () => flag(SETTING_DEBUG),
      setDebugLogging: (on) => setFlag(SETTING_DEBUG, on),
    },
    retention,
    setRetention(category, value, confirm = {}) {
      if (!SETTABLE_RETENTION.includes(category))
        return {
          ok: false,
          needsCopy: false,
          message: `${category} is kept until you delete it; it has no retention setting yet.`,
        };
      if (value !== 'forever' && (!Number.isInteger(value.days) || value.days < 1))
        return {
          ok: false,
          needsCopy: false,
          message: 'Retention is a whole number of days, 1 or more.',
        };
      const current = retention()[category];
      if (isShorter(value, current) && !confirm.copyMade)
        return {
          ok: false,
          needsCopy: true,
          message: `Keeping ${category} for less time deletes older records. Make a copy first (copy, or export), then confirm.`,
        };
      store.setSetting(
        retentionKey(category),
        value === 'forever' ? 'forever' : String(value.days),
      );
      audit('retention.changed', {
        category,
        from: current === 'forever' ? 'forever' : current.days,
        to: value === 'forever' ? 'forever' : value.days,
      });
      return { ok: true };
    },
    async applyRetention(at = now()) {
      const r = retention();
      const deletedRuns: string[] = [];
      const keptRuns: { runId: string; reason: string }[] = [];
      if (r.history !== 'forever') {
        const cutoff = at - r.history.days * DAY_MS;
        for (const runId of await store.listRuns()) {
          const events = await runEvents(runId);
          const last = events.at(-1) as { at?: number } | undefined;
          if (typeof last?.at !== 'number' || last.at >= cutoff) continue;
          const reason = keepReason(project(events), 'retention');
          if (reason) {
            keptRuns.push({ runId, reason });
            continue;
          }
          const result = await deleteRun(runId, 'retention');
          if (result.deleted) deletedRuns.push(runId);
        }
      }
      let deletedDiagnostics = 0;
      if (r.diagnostics !== 'forever') {
        deletedDiagnostics = store.deleteDiagnostics(
          new Date(at - r.diagnostics.days * DAY_MS).toISOString(),
        );
        if (deletedDiagnostics)
          audit('data.deleted', {
            category: 'diagnostics',
            count: deletedDiagnostics,
            by: 'retention',
          });
      }
      return { deletedRuns, keptRuns, deletedDiagnostics };
    },
    deleteRun: (runId) => deleteRun(runId, 'user'),
    deleteWorkflow(id, version) {
      if (!store.listWorkflows().some((w) => w.id === id && w.version === version))
        return { deleted: false, refused: `No workflow ${id} version ${version}.`, notReached: [] };
      store.deleteWorkflow(id, version);
      audit('data.deleted', { category: 'workflows', workflowId: id, version });
      return {
        deleted: true,
        notReached: [
          'runs of this workflow: each run keeps the definition it ran with, until the run is deleted',
          ...notReached('workflow'),
        ],
      };
    },
    auditLog: () => store.auditLog(),
    audit,
    async saveWorkflow(definition) {
      const result = validateWorkflow(definition, registry);
      if (!result.valid)
        throw new Error(
          `The workflow isn’t valid: ${result.problems.find((p) => p.severity === 'error')?.message ?? ''}`,
        );
      const record: WorkflowRecord = {
        id: String(definition['id']),
        version: Number(definition['version']),
        hash: await definitionHash(definition),
        definition,
        enabled: true,
        source: 'local',
        added: new Date(now()).toISOString(),
      };
      store.putWorkflow(record);
      return record;
    },
    workflows: () => store.listWorkflows(),
    async runWorkflow(id, version, submissionId) {
      const w = store.listWorkflows().find((x) => x.id === id && x.version === version);
      if (!w) throw new Error(`No workflow ${id} version ${version}.`);
      if (!w.enabled) {
        audit('workflow.run-refused', { workflowId: id, version, reason: 'not confirmed' });
        throw new WorkflowNotConfirmedError(
          `${id} was imported and hasn’t been confirmed. Review it and confirm its first run.`,
        );
      }
      const { runId } = await engine.submit({ workflow: w.definition, submissionId });
      return engine.execute(runId);
    },
    confirmFirstRun(id, version) {
      store.setWorkflowEnabled(id, version, true);
      audit('workflow.first-run-confirmed', { workflowId: id, version });
    },
    async resolve(runId, resolution) {
      const view = await engine.resolve(runId, resolution);
      // Security spec §12: the user's resolution; the output itself isn't copied here.
      audit('operation.resolved', {
        runId,
        ...('opId' in resolution ? { opId: resolution.opId } : {}),
        decision: 'decision' in resolution ? resolution.decision : 'fail_run',
      });
      return view;
    },
    exportData,
    previewImport,
    applyImport,
  };
}
