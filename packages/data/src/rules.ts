/**
 * The data lifecycle (Gate 2 Phase 5): settings, retention, deletion, the
 * audit history, export and import with review. One set of rules for the
 * worker and the app (Gate 3a plan F1); see ./steps.ts for how they run
 * against each kind of store.
 *
 * - Retention is the user's choice per category; the default is to keep
 *   everything, and NEXUS deletes nothing automatically by default (D-073).
 * - Records needed for an unfinished or uncertain run are always kept
 *   (database spec §3, Approved).
 * - Every event of security spec §12 that the runtime has is audited, with
 *   details redacted (§11.3), in the same unit as the change it records.
 */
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
  type DataStore,
  type DataWrite,
  type ExportManifest,
  type PackageRefusal,
  type WorkflowRecord,
} from '@nexus/storage';
import { get, type Steps } from './steps.js';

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

/** Gate 3a plan §4.2: after the first workflow, then after 7 days with something new. */
const REMIND_MS = 7 * DAY_MS;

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

export interface ExportStatus {
  /** When a package was last handed to the user (ISO time). */
  readonly last?: string;
  /** Saved workflow versions made here that no package holds yet. */
  readonly unexported: number;
  /** Time to remind the user. */
  readonly due: boolean;
}

export interface ImportItem {
  readonly id: string;
  readonly version?: number;
  /** `same`: already here, skipped. `conflict`: here with other content, skipped and reported. */
  readonly status: 'new' | 'same' | 'conflict';
}

export type SetRetentionResult = { ok: true } | { ok: false; needsCopy: boolean; message: string };

export type ImportPreview =
  | {
      readonly ok: true;
      readonly manifest: ExportManifest;
      readonly warnings: readonly string[];
      readonly workflows: readonly (ImportItem & {
        name: string;
        definition: unknown;
        review: WorkflowReview;
      })[];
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

/**
 * Each thing a workflow may do that the user agrees to: contact a host, change
 * something there, use a permission. Agreement is per workflow, and lasts
 * until a version adds something new (connector spec §11).
 */
export function reviewKeys(review: WorkflowReview): string[] {
  const keys = new Set<string>(review.permissions.map((p) => `permission:${p}`));
  for (const host of review.hosts) keys.add(`host:${host}`);
  if (review.hostsDecidedAtRunTime.length > 0) keys.add('host:*');
  for (const e of review.effects) keys.add(effectKey(e));
  return [...keys].sort();
}
export const effectKey = (e: WorkflowReview['effects'][number]): string =>
  `effect:${e.type}:${e.effect}${e.effect === 'external' ? `:${e.host ?? '*'}` : ''}`;

export interface RunReview {
  readonly review: WorkflowReview;
  /** The user hasn't agreed to any version of this workflow yet. */
  readonly first: boolean;
  /** What the user hasn't agreed to yet, as `reviewKeys` names it. */
  readonly added: readonly string[];
  /** Show the review, and run only after the user agrees. */
  readonly needed: boolean;
}

export class WorkflowNotConfirmedError extends Error {
  override readonly name = 'WorkflowNotConfirmedError';
}

export interface DataRulesOptions {
  readonly store: DataStore<RunEvent>;
  readonly engine: Engine;
  readonly redactor: Redactor;
  readonly clock?: () => number;
  readonly ids?: () => string;
}

/** The user agreed to what a version does (security spec §10.3 and §12). */
const CONFIRMED = 'workflow.first-run-confirmed';
const EXPORTED = 'data.exported';
const SETTING_LATER = 'export.remindAfter';
const SETTING_PRIVATE = 'network.privateNetwork';
const SETTING_DEBUG = 'logging.debug';
const retentionKey = (c: RetentionCategory) => `retention.${c}`;

export function dataRules(options: DataRulesOptions) {
  const { store, engine, redactor } = options;
  const now = options.clock ?? Date.now;
  const registry = defaultRegistry();

  /** An audit entry, stored in the same unit as the change it records. */
  const entry = (type: string, detail: Record<string, unknown>): DataWrite => ({
    op: 'audit',
    type,
    detail: redactor.redact(detail),
  });
  function* audit(type: string, detail: Record<string, unknown>): Steps<void> {
    yield* get(store.write(`audit ${type}`, [entry(type, detail)]));
  }

  function* flag(key: string): Steps<boolean> {
    return (yield* get(store.getSetting(key))) === 'true';
  }
  function* setFlag(key: string, on: boolean): Steps<void> {
    const from = yield* flag(key);
    yield* get(
      store.write(`setting ${key}`, [
        { op: 'setSetting', key, value: String(on) },
        // Security spec §12: the change is audited, even when it changes nothing.
        entry('setting.changed', { setting: key, from, to: on }),
      ]),
    );
  }

  function* retention(): Steps<Record<RetentionCategory, Retention>> {
    const out = {} as Record<RetentionCategory, Retention>;
    for (const c of RETENTION_CATEGORIES) {
      const raw = yield* get(store.getSetting(retentionKey(c)));
      out[c] = raw && /^\d+$/.test(raw) ? { days: Number(raw) } : 'forever';
    }
    return out;
  }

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

  function* workflowOf(id: string, version: number): Steps<WorkflowRecord> {
    const all = yield* get(store.listWorkflows());
    const w = all.find((x) => x.id === id && x.version === version);
    if (!w) throw new Error(`No workflow ${id} version ${version}.`);
    return w;
  }

  /** Stores the run, queued. The same submission ID always gives the same run (D-075, OQ-9). */
  function* submitWorkflow(id: string, version: number, submissionId: string): Steps<string> {
    const w = yield* workflowOf(id, version);
    if (!w.enabled) {
      yield* audit('workflow.run-refused', { workflowId: id, version, reason: 'not confirmed' });
      throw new WorkflowNotConfirmedError(
        `${id} was imported and hasn’t been confirmed. Review it and confirm its first run.`,
      );
    }
    return (yield* get(engine.submit({ workflow: w.definition, submissionId }))).runId;
  }

  const runEvents = (runId: string) => get(store.read(runId));

  function* deleteRun(runId: string, why: 'user' | 'retention'): Steps<DeleteResult> {
    const events = yield* runEvents(runId);
    if (events.length === 0) {
      // Imported history is only ever read, so nothing in it is unfinished here.
      if (!(yield* get(store.listImportedRuns())).some((r) => r.runId === runId))
        return { deleted: false, refused: `No run ${runId}.`, notReached: [] };
      yield* get(
        store.write(`deleting ${runId}`, [
          { op: 'deleteImportedRun', runId },
          entry('data.deleted', { category: 'history', runId, by: why, imported: true }),
        ]),
      );
      return { deleted: true, notReached: yield* get(store.notReached('run')) };
    }
    const reason = keepReason(project(events), why);
    if (reason) return { deleted: false, refused: `${runId} is kept: ${reason}.`, notReached: [] };
    yield* get(
      store.write(`deleting ${runId}`, [
        { op: 'deleteRun', runId },
        entry('data.deleted', { category: 'history', runId, by: why }),
      ]),
    );
    return { deleted: true, notReached: yield* get(store.notReached('run')) };
  }

  /** Runs that a history limit of `days` would delete, and those it must keep. */
  function* expired(days: number, at: number) {
    const cutoff = at - days * DAY_MS;
    const runs: string[] = [];
    const kept: { runId: string; reason: string }[] = [];
    for (const runId of yield* get(store.listRuns())) {
      const events = yield* runEvents(runId);
      const last = events.at(-1) as { at?: number } | undefined;
      if (typeof last?.at !== 'number' || last.at >= cutoff) continue;
      const reason = keepReason(project(events), 'retention');
      if (reason) kept.push({ runId, reason });
      else runs.push(runId);
    }
    // Counted from the import: a copy just brought back isn't deleted at once.
    for (const r of yield* get(store.listImportedRuns()))
      if (Date.parse(r.imported) < cutoff) runs.push(r.runId);
    return { runs, kept };
  }

  const recordExport = (
    manifest: ExportManifest,
    counts: { readonly workflows: number; readonly runs: number },
  ) =>
    audit(EXPORTED, {
      packageId: manifest.packageId,
      formatVersion: manifest.formatVersion,
      workflows: counts.workflows,
      runs: counts.runs,
    });

  /**
   * `runs: false` leaves the run history out.
   * `record: false` when the package may still not be kept; then call `recordExport`.
   */
  function* exportData(
    meta: { packageId?: string; now?: number; record?: boolean; runs?: boolean } = {},
  ): Steps<{
    text: string;
    manifest: ExportManifest;
    counts: { workflows: number; runs: number };
  }> {
    const workflows = (yield* get(store.listWorkflows())).map((w) => ({
      id: w.id,
      version: w.version,
      hash: w.hash,
      definition: w.definition,
    }));
    const runs: { runId: string; events: unknown[] }[] = [];
    const history = meta.runs !== false;
    for (const runId of history ? yield* get(store.listRuns()) : [])
      runs.push({ runId, events: redactor.redact(yield* runEvents(runId)) as unknown[] });
    for (const r of history ? yield* get(store.listImportedRuns()) : [])
      runs.push({ runId: r.runId, events: redactor.redact(r.events) as unknown[] });
    const packageId = meta.packageId ?? options.ids?.() ?? `pkg_${now()}`;
    const text = yield* get(
      buildPackage(
        { workflows, runs },
        { packageId, createdAt: new Date(meta.now ?? now()).toISOString() },
      ),
    );
    const manifest = (JSON.parse(text) as { manifest: ExportManifest }).manifest;
    const counts = { workflows: workflows.length, runs: runs.length };
    if (meta.record !== false) yield* recordExport(manifest, counts);
    return { text, manifest, counts };
  }

  function* previewImport(text: string): Steps<ImportPreview> {
    const read = yield* get(readPackage(text));
    if (!read.ok) return read;
    const local = new Map(
      (yield* get(store.listWorkflows())).map((w) => [`${w.id}@${w.version}`, w]),
    );
    const workflows: Extract<ImportPreview, { ok: true }>['workflows'][number][] = [];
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
        (yield* get(definitionHash(def))) !== w.hash ||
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
        definition: w.definition,
        status: !here ? 'new' : here.hash === w.hash ? 'same' : 'conflict',
        review: reviewWorkflow(w.definition, registry),
      });
    }
    const localRuns = new Set(yield* get(store.listRuns()));
    const imported = new Map((yield* get(store.listImportedRuns())).map((r) => [r.runId, r]));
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
          canonicalize(yield* runEvents(r.runId)) === canonicalize(r.events) ? 'same' : 'conflict';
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

  function* applyImport(text: string): Steps<ImportResult> {
    const preview = yield* previewImport(text);
    if (!preview.ok) {
      yield* audit('data.import-refused', { reason: preview.reason });
      return preview;
    }
    const read = yield* get(readPackage(text));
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
    const changes: DataWrite[] = [];
    for (const w of read.content.workflows)
      if (newWorkflows.has(`${w.id}@${w.version}`))
        changes.push({
          op: 'putWorkflow',
          record: {
            id: w.id,
            version: w.version,
            hash: w.hash,
            definition: w.definition,
            enabled: false,
            source: `import:${packageId}`,
            added: at,
          },
        });
    for (const r of read.content.runs)
      if (newRuns.has(r.runId))
        changes.push({
          op: 'putImportedRun',
          run: { runId: r.runId, packageId, events: r.events, imported: at },
        });
    changes.push(
      entry('data.imported', {
        packageId,
        formatVersion: preview.manifest.formatVersion,
        workflowsAdded: newWorkflows.size,
        runsAdded: newRuns.size,
        conflicts: conflicts.length,
      }),
    );
    yield* get(store.write(`import ${packageId}`, changes));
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
      setPrivateNetwork: (on: boolean) => setFlag(SETTING_PRIVATE, on),
      debugLogging: () => flag(SETTING_DEBUG),
      setDebugLogging: (on: boolean) => setFlag(SETTING_DEBUG, on),
    },
    retention,
    *setRetention(
      category: RetentionCategory,
      value: Retention,
      confirm: { copyMade?: boolean } = {},
    ): Steps<SetRetentionResult> {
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
      const current = (yield* retention())[category];
      if (isShorter(value, current) && !confirm.copyMade)
        return {
          ok: false,
          needsCopy: true,
          message: `Keeping ${category} for less time deletes older records. Make a copy first (copy, or export), then confirm.`,
        };
      yield* get(
        store.write(`setting ${retentionKey(category)}`, [
          {
            op: 'setSetting',
            key: retentionKey(category),
            value: value === 'forever' ? 'forever' : String(value.days),
          },
          entry('retention.changed', {
            category,
            from: current === 'forever' ? 'forever' : current.days,
            to: value === 'forever' ? 'forever' : value.days,
          }),
        ]),
      );
      return { ok: true };
    },
    *applyRetention(at = now()): Steps<RetentionResult> {
      const r = yield* retention();
      const deletedRuns: string[] = [];
      const keptRuns: { runId: string; reason: string }[] = [];
      if (r.history !== 'forever') {
        const due = yield* expired(r.history.days, at);
        keptRuns.push(...due.kept);
        for (const runId of due.runs) {
          const result = yield* deleteRun(runId, 'retention');
          if (result.deleted) deletedRuns.push(runId);
        }
      }
      let deletedDiagnostics = 0;
      if (r.diagnostics !== 'forever') {
        deletedDiagnostics = yield* get(
          store.deleteDiagnostics(new Date(at - r.diagnostics.days * DAY_MS).toISOString()),
        );
        if (deletedDiagnostics)
          yield* audit('data.deleted', {
            category: 'diagnostics',
            count: deletedDiagnostics,
            by: 'retention',
          });
      }
      return { deletedRuns, keptRuns, deletedDiagnostics };
    },
    /** What a history limit would delete now, before the user chooses it. */
    *previewRetention(days: number, at = now()): Steps<{ runs: number; kept: number }> {
      const due = yield* expired(days, at);
      return { runs: due.runs.length, kept: due.kept.length };
    },
    deleteRun: (runId: string) => deleteRun(runId, 'user'),
    *deleteWorkflow(id: string, version: number): Steps<DeleteResult> {
      if (!(yield* get(store.listWorkflows())).some((w) => w.id === id && w.version === version))
        return { deleted: false, refused: `No workflow ${id} version ${version}.`, notReached: [] };
      yield* get(
        store.write(`deleting workflow ${id}`, [
          { op: 'deleteWorkflow', id, version },
          entry('data.deleted', { category: 'workflows', workflowId: id, version }),
        ]),
      );
      return {
        deleted: true,
        notReached: [
          'runs of this workflow: each run keeps the definition it ran with, until the run is deleted',
          ...(yield* get(store.notReached('workflow'))),
        ],
      };
    },
    auditLog: () => get(store.auditLog()),
    audit,
    *saveWorkflow(definition: Record<string, unknown>): Steps<WorkflowRecord> {
      const result = validateWorkflow(definition, registry);
      if (!result.valid)
        throw new Error(
          `The workflow isn’t valid: ${result.problems.find((p) => p.severity === 'error')?.message ?? ''}`,
        );
      const record: WorkflowRecord = {
        id: String(definition['id']),
        version: Number(definition['version']),
        hash: yield* get(definitionHash(definition)),
        definition,
        enabled: true,
        source: 'local',
        added: new Date(now()).toISOString(),
      };
      yield* get(store.write(`saving workflow ${record.id}`, [{ op: 'putWorkflow', record }]));
      return record;
    },
    workflows: () => get(store.listWorkflows()),
    /** What running this version would do, and whether the user has agreed to all of it. */
    *reviewRun(id: string, version: number): Steps<RunReview> {
      const w = yield* workflowOf(id, version);
      const review = reviewWorkflow(w.definition, registry);
      const agreed = new Set<unknown>();
      let first = true;
      for (const e of yield* get(store.auditLog())) {
        if (e.type !== CONFIRMED || e.detail['workflowId'] !== id) continue;
        first = false;
        const keys = e.detail['agreed'];
        if (Array.isArray(keys)) for (const key of keys) agreed.add(key);
      }
      const added = reviewKeys(review).filter((key) => !agreed.has(key));
      return { review, first, added, needed: first || added.length > 0 || !w.enabled };
    },
    submitWorkflow,
    *runWorkflow(id: string, version: number, submissionId: string): Steps<RunView> {
      return yield* get(engine.execute(yield* submitWorkflow(id, version, submissionId)));
    },
    *confirmFirstRun(id: string, version: number): Steps<void> {
      const w = yield* workflowOf(id, version);
      yield* get(
        store.write(`workflow ${id}`, [
          { op: 'setWorkflowEnabled', id, version, enabled: true },
          entry(CONFIRMED, {
            workflowId: id,
            version,
            agreed: reviewKeys(reviewWorkflow(w.definition, registry)),
          }),
        ]),
      );
    },
    *resolve(runId: string, resolution: Resolution): Steps<RunView> {
      const view = yield* get(engine.resolve(runId, resolution));
      // Security spec §12: the user's resolution; the output itself isn't copied here.
      yield* audit('operation.resolved', {
        runId,
        ...('opId' in resolution ? { opId: resolution.opId } : {}),
        decision: 'decision' in resolution ? resolution.decision : 'fail_run',
      });
      return view;
    },
    exportData,
    recordExport,
    *exportStatus(at = now()): Steps<ExportStatus> {
      const last = (yield* get(store.auditLog())).findLast((e) => e.type === EXPORTED)?.at;
      const added = (yield* get(store.listWorkflows()))
        .filter((w) => w.source === 'local' && (last === undefined || w.added > last))
        .map((w) => Date.parse(w.added));
      const later = Date.parse((yield* get(store.getSetting(SETTING_LATER))) ?? '');
      const due =
        added.length > 0 &&
        !(at < later) &&
        (last === undefined || at - Math.min(...added) >= REMIND_MS);
      return { ...(last === undefined ? {} : { last }), unexported: added.length, due };
    },
    /** "Not now": the reminder comes back after the same 7 days. */
    *remindLater(at = now()): Steps<void> {
      const value = new Date(at + REMIND_MS).toISOString();
      yield* get(
        store.write('a reminder', [
          { op: 'setSetting', key: SETTING_LATER, value },
          entry('setting.changed', { setting: SETTING_LATER, to: value }),
        ]),
      );
    },
    previewImport,
    applyImport,
  };
}
