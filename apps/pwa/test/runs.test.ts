// What the run pages say, and how this window starts, stops and continues runs.
import { asPromises, dataRules } from '@nexus/data';
import {
  createEngine,
  createMemoryStore,
  createRedactor,
  project,
  RUN_STATES,
  type RunEvent,
  type RunStore,
} from '@nexus/engine';
import { coreNodes } from '@nexus/nodes';
import { defaultRegistry } from '@nexus/schema';
import { fakeClock, httpDouble, MATRIX_WORKFLOW, seededIds } from '@nexus/testing';
import { describe, expect, it } from 'vitest';
import {
  answerOutput,
  detailOf,
  duration,
  explainError,
  planWords,
  runMark,
  SHOWN_CHARACTERS,
  stepMark,
  valueText,
} from '../src/runs/model.js';
import { APP_CAPABILITIES } from '../src/runtime/capabilities.js';
import { Changes, RunControl } from '../src/runtime/run-control.js';
import { sampleWorkflow } from '../src/workflows/model.js';

const API = 'https://api.example.test';

function setup(wrap: (store: RunStore) => RunStore = (s) => s) {
  const memory = createMemoryStore();
  const store = wrap(memory);
  const clock = fakeClock();
  const http = httpDouble(
    {
      [`GET ${API}/price`]: [{ status: 200, body: { price: 42 } }],
      [`POST ${API}/orders`]: [{ status: 201, body: { id: 'ord_1' } }],
    },
    { clock },
  );
  const changes = new Changes();
  const pause: { reason?: string } = {};
  const engine = createEngine({
    store: changes.watch(store),
    registry: defaultRegistry(),
    implementations: coreNodes,
    capabilities: APP_CAPABILITIES,
    adapters: {
      http,
      files: {
        save: (f) => Promise.resolve({ kind: 'saved', filename: f.filename, delivery: 'offered' }),
      },
    },
    clock,
    ids: seededIds(),
    pauseReason: () => pause.reason,
  });
  const workflows = [
    {
      id: 'wf',
      version: 1,
      hash: '',
      definition: MATRIX_WORKFLOW,
      enabled: true,
      source: 'local',
      added: '',
    },
  ];
  const data = asPromises(
    dataRules({
      store: { ...memory, listWorkflows: () => workflows, write: () => undefined } as never,
      engine,
      redactor: createRedactor(),
    }),
  );
  const runs = new RunControl(engine, data, changes);
  const settled = (runId: string) =>
    new Promise<void>((resolve) => {
      const done = () => runs.active !== runId && (stop(), resolve());
      const stop = changes.subscribe(done);
      done();
    });
  return { runs, engine, memory, changes, pause, settled };
}

describe('running from the app', () => {
  it('begins once stored, reports each stored change, and works on one run at a time', async () => {
    const { runs, memory, changes, settled } = setup();
    const seen: string[] = [];
    changes.subscribe((id) => seen.push(id));
    const runId = await runs.begin('wf', 1, 'press-1');
    expect(runs.active).toBe(runId);
    await expect(runs.begin('wf', 1, 'press-2')).rejects.toThrow(/Another run is still going/);
    await settled(runId);
    expect(await memory.listRuns()).toEqual([runId]);
    expect(project((await memory.read(runId)) as RunEvent[]).state).toBe('succeeded');
    expect(seen.length).toBeGreaterThan(10);
    expect(runs.trouble(runId)).toBeUndefined();
  });

  it('stores one run when two starts come at the same moment', async () => {
    const { runs, memory, settled } = setup();
    const [one, two] = await Promise.allSettled([
      runs.begin('wf', 1, 'press-1'),
      runs.begin('wf', 1, 'press-2'),
    ]);
    expect([one.status, two.status]).toEqual(['fulfilled', 'rejected']);
    await settled(runs.active ?? '');
    expect(await memory.listRuns()).toHaveLength(1);
  });

  it('pauses, plans in step names, and continues with the plan it showed', async () => {
    const { runs, memory, pause, settled } = setup();
    pause.reason = 'you left';
    const runId = await runs.begin('wf', 1, 'press');
    await settled(runId);
    delete pause.reason;
    await runs.inspect(runId);
    const run = detailOf(await memory.read(runId));
    expect(run.view.state).toBe('awaiting_approval');
    expect(planWords(run).next).toEqual(run.workflow.nodes.map((n) => n.name));
    await runs.approve(runId, 'another plan');
    await settled(runId);
    expect(detailOf(await memory.read(runId)).view.state).toBe('on_hold');
    await runs.inspect(runId);
    await runs.approve(runId, detailOf(await memory.read(runId)).view.plan!.planId);
    await settled(runId);
    expect(detailOf(await memory.read(runId)).view.state).toBe('succeeded');
  });

  it('says so when the device refuses a write, and the run can be looked at again', async () => {
    let writes = 0;
    const { runs, memory, settled } = setup((store) => ({
      ...store,
      append: (id, events) =>
        ++writes === 6 ? Promise.reject(new Error('Full')) : store.append(id, events),
    }));
    const runId = await runs.begin('wf', 1, 'press');
    await settled(runId);
    expect(runs.trouble(runId)).toMatch(/refused a write/);
    expect(detailOf(await memory.read(runId)).view.state).toBe('interrupted');
  });
});

describe('what a run page says', () => {
  const at = 1000;
  const workflow = sampleWorkflow('Budget');
  const created: RunEvent = {
    type: 'run.created',
    runId: 'run_1',
    submissionId: 's',
    workflow: JSON.parse(JSON.stringify(workflow)),
    definitionHash: 'h',
    at,
  };
  const node = (nodeId: string, output: string, from = at): RunEvent[] => [
    { type: 'node.started', nodeId, attemptId: 'a', nodeAttempt: 1, at: from },
    { type: 'node.finished', nodeId, state: 'succeeded', port: 'main', output, at: from + 2500 },
  ];

  it('gives each step its input, output and time', () => {
    const run = detailOf([created, ...node('start', 'a'), ...node('within_budget', 'b', 5000)]);
    expect(run.steps['within_budget']).toEqual({
      state: 'succeeded',
      tries: 1,
      started: 5000,
      ended: 7500,
      input: 'a',
      output: 'b',
    });
    expect(run.steps['good_news']).toEqual({ state: 'pending', tries: 0 });
  });

  it('never says a stopped step is running', () => {
    const events: RunEvent[] = [
      created,
      { type: 'run.state', from: 'queued', to: 'running', at },
      node('start', 'a')[0]!,
    ];
    expect(stepMark(detailOf(events), 'start').text).toBe('Running');
    events.push({ type: 'run.state', from: 'running', to: 'interrupted', at });
    expect(stepMark(detailOf(events), 'start').text).toBe('Interrupted');
    expect(stepMark(detailOf(events), 'good_news').text).toBe('Not yet');
    events.push({ type: 'run.state', from: 'interrupted', to: 'failed', at });
    expect(stepMark(detailOf(events), 'good_news').text).toBe('Didn’t run');
  });

  it('has different words for every state that means something different', () => {
    const words = RUN_STATES.map(
      (state) => runMark({ state, handledErrors: false, cancelRequested: false }).text,
    );
    expect(new Set(words).size).toBe(RUN_STATES.length - 2); // Starting and recovering say Running.
    expect(runMark({ state: 'running', handledErrors: false, cancelRequested: true }).text).toBe(
      'Stopping',
    );
    expect(runMark({ state: 'succeeded', handledErrors: true, cancelRequested: false }).text).toBe(
      'Finished, after a step failed',
    );
  });

  it('writes times, errors and values for people', () => {
    expect([5, 1000, 59_000, 60_000, 125_000].map(duration)).toEqual([
      'less than a second',
      '1 second',
      '59 seconds',
      '1 min',
      '2 min 5 s',
    ]);
    const error = {
      code: 'TIMEOUT',
      message: '30000 ms',
      category: 'timeout',
      retryable: true,
      outcome: 'none',
    } as const;
    expect(explainError({ ...error, details: { timeoutMs: 30_000 } }).text).toContain('30 seconds');
    expect(valueText({ a: 1 })).toEqual({ text: '{\n  "a": 1\n}', cut: false });
    expect(valueText('x'.repeat(SHOWN_CHARACTERS + 1)).cut).toBe(true);
    expect(answerOutput('201', '{"id":1}')).toMatchObject({ status: 201, body: { id: 1 } });
    expect(answerOutput('200', 'fine')).toMatchObject({ status: 200, body: 'fine' });
  });
});
