/** Bringing an export back. The rules decide what may come in; this keeps the drafts right. */
import type { ImportPreview, ImportResult } from '@nexus/data';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { newestVersion } from '../workflows/draft-editor.js';
import { sameDefinition, type Workflow } from '../workflows/model.js';

export type Preview = Extract<ImportPreview, { ok: true }>;

export interface Imported {
  readonly result: Extract<ImportResult, { ok: true }>;
  /** Names of workflows that keep changes made here, which no version holds yet. */
  readonly keptChanges: readonly string[];
}

export async function importPackage(runtime: OwnerRuntime, text: string): Promise<Imported> {
  const { store, data } = runtime;
  // A draft without changes of its own would hide a newer version that comes in.
  const drafts = await Promise.all(
    (await store.listDrafts()).map(async ({ id, definition }) => {
      const draft = definition as unknown as Workflow;
      const saved = await newestVersion(runtime, id);
      return { draft, saved, changed: !saved || !sameDefinition(saved, draft) };
    }),
  );
  const result = await data.applyImport(text);
  if (!result.ok) throw new Error(result.message);
  const keptChanges: string[] = [];
  for (const { draft, saved, changed } of drafts) {
    const newest = await newestVersion(runtime, draft.id);
    if (!newest || newest.version === saved?.version) continue;
    if (changed) keptChanges.push(draft.name);
    else await store.deleteDraft(draft.id);
  }
  return { result, keptChanges };
}
