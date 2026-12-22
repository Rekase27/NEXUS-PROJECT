/**
 * One open workflow: its undo history, and keeping every change on the device
 * at once. A change waits only for the write before it, so closing the app
 * loses at most the last one.
 */
import type { AppRuntime } from '../runtime/runtime.js';
import {
  record,
  redo,
  sameDefinition,
  startHistory,
  undo,
  type History,
  type Workflow,
} from './model.js';

export type Kept = 'yes' | 'saving' | 'failed';

export interface EditorState {
  readonly kind: 'loading' | 'missing' | 'open' | 'failed';
  readonly history?: History;
  readonly kept: Kept;
  /** Why the last change couldn't be kept, or the workflow couldn't be opened. */
  readonly error?: string;
  readonly readOnly: boolean;
  /** The newest saved version: what a run would use. */
  readonly saved?: Workflow;
  /** Another window changed this workflow; its version is shown now. */
  readonly replaced?: boolean;
}

/** The newest saved version of a workflow. */
export async function newestVersion(
  runtime: AppRuntime,
  id: string,
): Promise<Workflow | undefined> {
  const all = (await runtime.store.listWorkflows()).filter((w) => w.id === id);
  return all.toSorted((a, b) => b.version - a.version)[0]?.definition as Workflow | undefined;
}

export class DraftEditor {
  #state: EditorState = { kind: 'loading', kept: 'yes', readOnly: true };
  readonly #listeners = new Set<() => void>();
  #runtime: AppRuntime | undefined;
  #unsaved = false;
  #writing: Promise<void> | undefined;
  /** When the stored draft last changed, as far as this window knows. */
  #base: string | undefined;

  constructor(readonly id: string) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly state = (): EditorState => this.#state;

  #set(next: Partial<EditorState>): void {
    this.#state = { ...this.#state, ...next };
    for (const listener of this.#listeners) listener();
  }

  /** Called with each runtime this window opens. The app may have been away in between. */
  async attach(runtime: AppRuntime): Promise<void> {
    this.#runtime = runtime;
    try {
      const [draft, saved] = await Promise.all([
        runtime.store.getDraft(this.id),
        newestVersion(runtime, this.id),
      ]);
      if (this.#runtime !== runtime) return;
      const readOnly = runtime.role !== 'owner';
      const common = { readOnly, ...(saved ? { saved } : {}) };
      const now = this.#state.history?.now;
      if (now && this.#unsaved && !readOnly && draft?.updated === this.#base) {
        this.#set(common);
        await this.#keep(); // A change that couldn't be stored before the app went away.
        return;
      }
      const stored = (draft?.definition as unknown as Workflow | undefined) ?? saved;
      if (!stored) {
        this.#set({ kind: 'missing', ...common });
        return;
      }
      const replaced = this.#unsaved && !readOnly;
      this.#unsaved = false;
      this.#base = draft?.updated;
      this.#set({
        kind: 'open',
        kept: 'yes',
        ...common,
        ...(now && sameDefinition(now, stored) ? {} : { history: startHistory(stored), replaced }),
      });
    } catch (error) {
      if (this.#runtime === runtime && !this.#state.history)
        this.#set({ kind: 'failed', error: (error as Error).message });
    }
  }

  detach(): void {
    this.#runtime = undefined;
  }

  #move(next: History): void {
    if (this.#state.readOnly || next === this.#state.history) return;
    this.#unsaved = true;
    this.#set({ history: next });
    void this.#keep();
  }

  /** `key` names the field, so that typing in it is one undo. */
  change(edit: (wf: Workflow) => Workflow, key = ''): void {
    const { history } = this.#state;
    if (!history) return;
    const next = edit(history.now);
    if (next !== history.now) this.#move(record(history, next, key));
  }
  undo(): void {
    if (this.#state.history) this.#move(undo(this.#state.history));
  }
  redo(): void {
    if (this.#state.history) this.#move(redo(this.#state.history));
  }

  /** Stores the newest change; one write at a time, skipping any it has overtaken. */
  #keep(): Promise<void> {
    this.#writing ??= this.#write().finally(() => (this.#writing = undefined));
    return this.#writing;
  }

  async #write(): Promise<void> {
    this.#set({ kept: 'saving' });
    while (this.#unsaved) {
      const now = this.#state.history?.now;
      const runtime = this.#runtime;
      if (!now || !runtime) return;
      this.#unsaved = false;
      const updated = new Date().toISOString();
      try {
        await runtime.store.putDraft({
          id: this.id,
          updated,
          definition: { ...now, meta: { ...now.meta, updatedAt: updated } },
        });
        this.#base = updated;
      } catch (error) {
        this.#unsaved = true;
        this.#set({ kept: 'failed', error: (error as Error).message });
        return;
      }
    }
    this.#set({ kept: 'yes' });
  }

  retry(): void {
    void this.#keep();
  }

  /** Saves the workflow as its next version. The engine's rules decide whether it may (workflow spec §11.2). */
  async saveVersion(): Promise<number> {
    const runtime = this.#runtime;
    const now = this.#state.history?.now;
    if (!now || runtime?.role !== 'owner') throw new Error('This window can’t save.');
    const newest = await newestVersion(runtime, this.id);
    if (newest && sameDefinition(newest, now)) return newest.version;
    const version: Workflow = {
      ...now,
      version: (newest?.version ?? 0) + 1,
      meta: { ...now.meta, updatedAt: new Date().toISOString() },
    };
    await runtime.data.saveWorkflow(version as unknown as Record<string, unknown>);
    this.#set({ saved: version });
    return version.version;
  }
}
