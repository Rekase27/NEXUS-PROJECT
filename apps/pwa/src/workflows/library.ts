/** The user's workflows: drafts and saved versions, seen as one list. */
import type { AppRuntime, OwnerRuntime } from '../runtime/runtime.js';
import { duplicate, sameDefinition, type Workflow } from './model.js';
import { issuesIn, blocks } from './problems.js';

export interface Entry {
  readonly workflow: Workflow;
  readonly updated: string;
  /** The newest saved version. */
  readonly version?: number;
  readonly state: 'unfinished' | 'changed' | 'saved';
}

export async function listEntries(runtime: AppRuntime): Promise<Entry[]> {
  const [drafts, versions] = await Promise.all([
    runtime.store.listDrafts(),
    runtime.store.listWorkflows(),
  ]);
  const entries = new Map<string, { workflow: Workflow; updated: string }>();
  const newest = new Map<string, Workflow>();
  for (const v of versions.toSorted((a, b) => a.version - b.version)) {
    newest.set(v.id, v.definition as Workflow);
    entries.set(v.id, { workflow: v.definition as Workflow, updated: v.added });
  }
  for (const d of drafts)
    entries.set(d.id, { workflow: d.definition as unknown as Workflow, updated: d.updated });
  return [...entries.values()]
    .map(({ workflow, updated }): Entry => {
      const saved = newest.get(workflow.id);
      return {
        workflow,
        updated,
        ...(saved ? { version: saved.version } : {}),
        state:
          saved && sameDefinition(saved, workflow)
            ? 'saved'
            : issuesIn(workflow).some(blocks)
              ? 'unfinished'
              : 'changed',
      };
    })
    .toSorted((a, b) => b.updated.localeCompare(a.updated));
}

export async function keepDraft(runtime: OwnerRuntime, workflow: Workflow): Promise<void> {
  await runtime.store.putDraft({
    id: workflow.id,
    updated: new Date().toISOString(),
    definition: { ...workflow },
  });
}

export async function copyWorkflow(
  runtime: OwnerRuntime,
  workflow: Workflow,
  name: string,
): Promise<void> {
  await keepDraft(runtime, duplicate(workflow, name));
}

/** Deletes every saved version, then the draft. Runs already made keep their own copy. */
export async function deleteWorkflow(runtime: OwnerRuntime, id: string): Promise<void> {
  for (const w of await runtime.store.listWorkflows())
    if (w.id === id) await runtime.data.deleteWorkflow(id, w.version);
  await runtime.store.deleteDraft(id);
  await runtime.data.audit('data.deleted', { category: 'workflows', workflowId: id, draft: true });
}
