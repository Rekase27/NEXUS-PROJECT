/** Starts, stops and continues runs in this window, and says when one changed. */
import type { AsPromises, dataRules } from '@nexus/data';
import type { Engine, InspectResult, Resolution, RunEvent, RunStore } from '@nexus/engine';

type Listener = (runId: string) => void;

/** Tells the screens after an event is stored, never before: they show what is on the device. */
export class Changes {
  readonly #listeners = new Set<Listener>();

  readonly subscribe = (listener: Listener): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  emit(runId: string): void {
    for (const listener of this.#listeners) listener(runId);
  }
  watch(store: RunStore): RunStore {
    return {
      ...store,
      createRun: async (runId, submissionId, events: readonly RunEvent[]) => {
        const result = await store.createRun(runId, submissionId, events);
        this.emit(result.runId);
        return result;
      },
      append: async (runId, events: readonly RunEvent[]) => {
        await store.append(runId, events);
        this.emit(runId);
      },
    };
  }
}

export class RunControl {
  #active: string | undefined;
  /** A run is being stored, and starts next. */
  #beginning = false;
  /** Why a run stopped without the journal saying so, such as a write the device refused. */
  readonly #trouble = new Map<string, string>();

  constructor(
    readonly engine: Engine,
    readonly data: AsPromises<ReturnType<typeof dataRules>>,
    readonly changes: Changes,
  ) {}

  /** The run this window is working on. */
  get active(): string | undefined {
    return this.#active;
  }
  trouble(runId: string): string | undefined {
    return this.#trouble.get(runId);
  }

  /** Stores the run and starts it. Resolves once it is stored, not when it ends. */
  async begin(workflowId: string, version: number, submissionId: string): Promise<string> {
    this.#free();
    this.#beginning = true; // At once, so that a second start can't store a run too.
    let runId: string;
    try {
      runId = await this.data.submitWorkflow(workflowId, version, submissionId);
    } finally {
      this.#beginning = false;
    }
    await this.start(runId);
    return runId;
  }

  /** Resolves once the work has begun; `changes` tells how it goes. */
  start(runId: string): Promise<void> {
    return this.#work(runId, () => this.engine.execute(runId));
  }

  /** The user approves exactly the plan they were shown (T5). */
  approve(runId: string, planId: string): Promise<void> {
    return this.#work(runId, () => this.engine.approve(runId, planId));
  }

  cancel(runId: string): Promise<void> {
    return this.engine.cancel(runId);
  }

  inspect(runId: string): Promise<InspectResult> {
    return this.engine.inspect(runId);
  }

  /** Records the user's answer. Once every action is settled, works out what comes next. */
  async resolve(runId: string, resolution: Resolution): Promise<void> {
    const view = await this.data.resolve(runId, resolution);
    if (view.state !== 'on_hold') return;
    if (view.cancelRequested) await this.engine.cancel(runId);
    else await this.engine.inspect(runId);
  }

  /** One run at a time in one store (execution spec §4, run isolation). */
  #free(): void {
    if (this.#beginning || this.#active !== undefined)
      throw new Error('Another run is still going. Start this one when it has finished.');
  }

  #work(runId: string, work: () => Promise<unknown>): Promise<void> {
    this.#free();
    this.#active = runId;
    this.#trouble.delete(runId);
    this.changes.emit(runId);
    void work()
      .catch(async (error: unknown) => {
        this.#trouble.set(runId, (error as Error).message);
        // The engine stopped where it was. Record that, so that the run can be
        // looked at and continued; if even that can't be stored, opening does it.
        this.#active = undefined;
        await this.engine.startup().catch(() => undefined);
      })
      .finally(() => {
        this.#active = undefined;
        this.changes.emit(runId);
      });
    return Promise.resolve();
  }
}
