// What the data screens say, and how imported runs are read.
import { createEngine, createMemoryStore, type RunEvent } from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry, reviewWorkflow } from '@nexus/schema';
import { fakeClock, httpDouble, MATRIX_WORKFLOW, seededIds } from '@nexus/testing';
import { describe, expect, it } from 'vitest';
import { count, exportName, size } from '../src/data/words.js';
import { doesLines } from '../src/runs/does.js';
import { importedDetail, importedMark } from '../src/runs/model.js';
import { APP_CAPABILITIES } from '../src/runtime/capabilities.js';
import type { Workflow } from '../src/workflows/model.js';

async function events(): Promise<readonly RunEvent[]> {
  const store = createMemoryStore();
  const clock = fakeClock();
  const engine = createEngine({
    store,
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: APP_CAPABILITIES,
    adapters: {
      http: httpDouble({}, { clock }),
      files: { save: () => Promise.reject(new Error()) },
    },
    clock,
    ids: seededIds(),
  });
  const { runId } = await engine.submit({ workflow: MATRIX_WORKFLOW, submissionId: 'sub' });
  return store.read(runId);
}

describe('imported runs', () => {
  it('one that wasn’t finished is shown as stopped, never as going on', async () => {
    const run = importedDetail(await events());
    expect(run?.imported).toBe(true);
    expect(run?.view.state).toBe('interrupted');
    expect(importedMark(run).text).toBe('Not finished when exported');
  });

  it('one that isn’t a real run is said to be unreadable, and never throws', async () => {
    const good = await events();
    const first = good[0] as unknown as Record<string, unknown>;
    for (const bad of [
      [],
      [null],
      [{ type: 'run.created' }],
      [{ ...first, workflow: { name: { a: 1 }, nodes: 7 } }],
      [{ ...first, workflow: undefined }],
      // Real but for one name that isn’t text, which no page could show.
      [{ ...first, workflow: { ...(MATRIX_WORKFLOW as object), name: { a: 1 } } }],
      [{ ...first, workflow: { ...(MATRIX_WORKFLOW as object), nodes: [{ name: { a: 1 } }] } }],
      [{ ...first, at: 'yesterday' }],
    ])
      expect(importedDetail(bad)).toBeUndefined();
    expect(importedMark(undefined).text).toBe('Not readable');
  });
});

describe('words about data', () => {
  it('sizes, counts and the file name', () => {
    expect([0, 1499, 740_000, 50_000_000, 2_340_000_000].map(size)).toEqual([
      '1 KB',
      '1 KB',
      '0.7 MB',
      '50.0 MB',
      '2.3 GB',
    ]);
    expect([count(1, 'run'), count(0, 'run')]).toEqual(['1 run', '0 runs']);
    expect(exportName(new Date(2026, 0, 5, 23, 59))).toBe('nexus-2026-01-05.nexus.json');
  });

  it('says what an imported workflow would do before it comes in', () => {
    const wf = MATRIX_WORKFLOW as unknown as Workflow;
    const text = doesLines(wf, reviewWorkflow(wf, defaultRegistry()))
      .map((l) => l.text)
      .join('\n');
    expect(text).toMatch(/api\.example\.test/);
    expect(text).toMatch(/makes a file/);
  });
});
