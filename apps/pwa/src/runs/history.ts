/** Reading runs back, for the list and for one page, and keeping them up to date. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { TERMINAL_STATES } from '@nexus/engine';
import type { AppRuntime } from '../runtime/runtime.js';
import {
  detailOf,
  importedDetail,
  importedMark,
  runMark,
  WAITING,
  type Mark,
  type RunDetail,
} from './model.js';

export interface RunSummary {
  readonly runId: string;
  readonly name: string;
  readonly created: number;
  readonly mark: Mark;
  /** Stopped until the user decides. */
  readonly waiting: boolean;
  /** Came with an import: only for reading. */
  readonly imported: boolean;
}

/** A finished run never changes, so it is read once. */
const finished = new WeakMap<AppRuntime, Map<string, RunSummary>>();

async function summaries(runtime: AppRuntime): Promise<RunSummary[]> {
  const known = finished.get(runtime) ?? new Map<string, RunSummary>();
  finished.set(runtime, known);
  const out: RunSummary[] = [];
  for (const runId of await runtime.store.listRuns()) {
    let summary = known.get(runId);
    if (!summary) {
      const events = await runtime.store.read(runId);
      if (events.length === 0) continue; // Deleted in the meantime.
      const { view, workflow, created } = detailOf(events);
      const active = runtime.role === 'owner' && runtime.runs.active === runId;
      summary = {
        runId,
        name: workflow.name,
        created,
        mark: runMark(view),
        waiting: WAITING.has(view.state) && !active,
        imported: false,
      };
      if (TERMINAL_STATES.has(view.state)) known.set(runId, summary);
    }
    out.push(summary);
  }
  for (const { runId, events } of await runtime.store.listImportedRuns()) {
    const run = importedDetail(events);
    out.push({
      runId,
      name: run?.workflow.name ?? 'A run that can’t be read',
      created: run?.created ?? 0,
      mark: importedMark(run),
      waiting: false,
      imported: true,
    });
  }
  return out.toSorted((a, b) => b.created - a.created);
}

/** How often a window that only looks checks for news from the one that runs. */
const LOOK_MS = 2000;

/**
 * Reads now and again after every change. Changes that arrive while reading
 * are read once more, together.
 */
export function useStored<T>(
  runtime: AppRuntime | undefined,
  read: (runtime: AppRuntime) => Promise<T>,
  about?: string,
): { readonly value?: T; readonly error?: string } {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  const reading = useRef<{ again: boolean } | undefined>(undefined);
  useEffect(() => {
    if (!runtime) return;
    let live = true;
    const load = async () => {
      if (reading.current) {
        reading.current.again = true;
        return;
      }
      const mine = { again: true };
      reading.current = mine;
      try {
        while (live && mine.again) {
          mine.again = false;
          const value = await read(runtime);
          if (live) setState({ value });
        }
      } catch (error) {
        if (live) setState((s) => ({ ...s, error: (error as Error).message }));
      } finally {
        if (reading.current === mine) reading.current = undefined;
      }
    };
    void load();
    const stop =
      runtime.role === 'owner'
        ? runtime.runs.changes.subscribe((id) => {
            if (about === undefined || about === id) void load();
          })
        : (() => {
            const timer = setInterval(() => void load(), LOOK_MS);
            return () => clearInterval(timer);
          })();
    return () => {
      live = false;
      reading.current = undefined;
      stop();
    };
  }, [runtime, read, about]);
  return state;
}

export const useRuns = (runtime: AppRuntime | undefined) => useStored(runtime, summaries);

/** `null` when there is no such run. */
export function useRun(runtime: AppRuntime | undefined, runId: string) {
  const read = useCallback(
    async (from: AppRuntime): Promise<RunDetail | null> => {
      const events = await from.store.read(runId);
      if (events.length) return detailOf(events);
      const imported = (await from.store.listImportedRuns()).find((r) => r.runId === runId);
      return (imported && importedDetail(imported.events)) ?? null;
    },
    [runId],
  );
  return useStored(runtime, read, runId);
}
