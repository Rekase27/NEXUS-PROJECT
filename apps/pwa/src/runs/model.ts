/** One run as the user sees it, worked out from what was recorded. */
import { project, TERMINAL_STATES } from '@nexus/engine';
import type {
  JsonValue,
  NexusError,
  NodeState,
  OperationView,
  RecoveryPlan,
  RunEvent,
  RunView,
} from '@nexus/engine';
import { defaultRegistry, validateWorkflow } from '@nexus/schema';
import { placeOf, type Workflow } from '../workflows/model.js';

export interface StepRun {
  readonly state: NodeState;
  /** Of its latest try. */
  readonly started?: number;
  readonly ended?: number;
  readonly tries: number;
  readonly input?: JsonValue;
  readonly output?: JsonValue;
  readonly error?: NexusError;
}

export interface RunDetail {
  readonly view: RunView;
  readonly workflow: Workflow;
  readonly created: number;
  /** When it ended for good. */
  readonly ended?: number;
  readonly steps: Readonly<Record<string, StepRun>>;
  /** Came with an import: only for reading. */
  readonly imported?: true;
}

const registry = defaultRegistry();

const NOT_STARTED: StepRun = { state: 'pending', tries: 0 };

export function detailOf(events: readonly RunEvent[]): RunDetail {
  const view = project(events);
  const workflow = view.workflow as unknown as Workflow;
  const times = new Map<string, { started?: number; ended?: number }>();
  let ended: number | undefined;
  for (const e of events) {
    if (e.type === 'node.started') times.set(e.nodeId, { started: e.at });
    else if (e.type === 'node.finished')
      times.set(e.nodeId, { ...times.get(e.nodeId), ended: e.at });
    else if (e.type === 'node.reset') times.delete(e.nodeId);
    else if (e.type === 'run.state' && TERMINAL_STATES.has(e.to)) ended = e.at;
  }
  const steps: Record<string, StepRun> = {};
  for (const step of workflow.nodes) {
    const node = view.nodes[step.id];
    const from = placeOf(workflow, step.id);
    // The engine hands a step what the step before it gave.
    const input = node?.attempts && from ? view.nodes[from.node]?.output : undefined;
    steps[step.id] = node
      ? {
          state: node.state,
          tries: node.attempts,
          ...times.get(step.id),
          ...(input === undefined ? {} : { input }),
          ...(node.output === undefined ? {} : { output: node.output }),
          ...(node.error && node.state !== 'succeeded' ? { error: node.error } : {}),
        }
      : NOT_STARTED;
  }
  return {
    view,
    workflow,
    created: events[0]?.type === 'run.created' ? events[0].at : 0,
    ...(ended === undefined ? {} : { ended }),
    steps,
  };
}

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';
type MarkIcon = 'check' | 'clock' | 'error' | 'executions' | 'limited' | 'unavailable' | 'warning';
export interface Mark {
  readonly tone: Tone;
  readonly icon: MarkIcon;
  readonly text: string;
}
const mark = (tone: Tone, icon: MarkIcon, text: string): Mark => ({ tone, icon, text });

export const GOING: ReadonlySet<string> = new Set(['starting', 'running', 'recovering']);
/** Nothing more happens to these until the user says so. */
export const WAITING: ReadonlySet<string> = new Set([
  'queued',
  'interrupted',
  'on_hold',
  'awaiting_approval',
  'needs_attention',
]);

export function runMark(view: Pick<RunView, 'state' | 'handledErrors' | 'cancelRequested'>): Mark {
  switch (view.state) {
    case 'queued':
      return mark('neutral', 'clock', 'Not started');
    case 'starting':
    case 'running':
    case 'recovering':
      return view.cancelRequested
        ? mark('neutral', 'clock', 'Stopping')
        : mark('info', 'executions', 'Running');
    case 'succeeded':
      return view.handledErrors
        ? mark('warning', 'warning', 'Finished, after a step failed')
        : mark('success', 'check', 'Finished');
    case 'failed':
      return mark('error', 'error', 'Failed');
    case 'cancelled':
      return mark('neutral', 'unavailable', 'Cancelled');
    case 'interrupted':
      return mark('warning', 'warning', 'Interrupted');
    case 'on_hold':
      return mark('warning', 'clock', 'Paused');
    case 'awaiting_approval':
      return mark('info', 'limited', 'Ready to continue');
    case 'needs_attention':
      return mark('warning', 'warning', 'Needs your answer');
  }
}

/**
 * A run from an import. Someone else may have made the package, so what it
 * says is checked before it is shown; `undefined` when it isn't a real run.
 */
export function importedDetail(events: readonly unknown[]): RunDetail | undefined {
  try {
    const run = detailOf(events as readonly RunEvent[]);
    if (!validateWorkflow(run.workflow, registry).valid || !Number.isFinite(run.created))
      return undefined;
    // It never goes on here, whatever it was doing when it was exported.
    return TERMINAL_STATES.has(run.view.state)
      ? { ...run, imported: true }
      : { ...run, imported: true, view: { ...run.view, state: 'interrupted' } };
  } catch {
    return undefined;
  }
}

export function importedMark(run: RunDetail | undefined): Mark {
  if (!run) return mark('error', 'error', 'Not readable');
  return run.view.state === 'interrupted'
    ? mark('neutral', 'unavailable', 'Not finished when exported')
    : runMark(run.view);
}

export function stepMark(run: RunDetail, stepId: string): Mark {
  const step = run.steps[stepId] ?? NOT_STARTED;
  const going = GOING.has(run.view.state);
  switch (step.state) {
    case 'pending':
      if (going && step.tries > 0) return mark('info', 'clock', 'Trying again soon');
      return TERMINAL_STATES.has(run.view.state)
        ? mark('neutral', 'unavailable', 'Didn’t run')
        : mark('neutral', 'clock', 'Not yet');
    case 'running':
      return going
        ? mark('info', 'executions', 'Running')
        : mark('warning', 'warning', 'Interrupted');
    case 'succeeded':
      return mark('success', 'check', 'Done');
    case 'failed':
      return mark('error', 'error', 'Failed');
    case 'skipped':
      return mark('neutral', 'unavailable', 'Skipped');
    case 'cancelled':
      return mark('neutral', 'unavailable', 'Cancelled');
    case 'needs_attention':
      return mark('warning', 'warning', 'Needs your answer');
  }
}

/** Actions that may or may not have happened. Only the user can say. */
export const uncertainOps = (view: RunView): OperationView[] =>
  Object.values(view.ops).filter((op) => op.state === 'uncertain');

/** The plan waiting for approval, in step names. */
export function planWords(run: RunDetail): { kept: string[]; again: string[]; next: string[] } {
  const plan = run.view.plan?.plan as unknown as RecoveryPlan | undefined;
  const names = (ids: readonly string[] = []) =>
    ids.map((id) => run.workflow.nodes.find((n) => n.id === id)?.name ?? id);
  return {
    kept: names(plan?.completed.filter((id) => run.steps[id]?.state !== 'skipped')),
    again: names(plan?.rerun),
    next: names(plan?.notStarted),
  };
}

export function duration(ms: number): string {
  if (ms < 1000) return 'less than a second';
  const s = Math.round(ms / 1000);
  if (s < 60) return s === 1 ? '1 second' : `${s} seconds`;
  const [min, rest] = [Math.floor(s / 60), s % 60];
  return `${min} min${rest ? ` ${rest} s` : ''}`;
}

/** What went wrong, for someone who built the workflow by tapping. */
export function explainError(error: NexusError): { text: string; hint?: string } {
  const limit = Number(error.details?.['timeoutMs']);
  if (error.code === 'TIMEOUT')
    return {
      text: limit
        ? `It didn’t finish within its time limit of ${duration(limit)}.`
        : 'It ran out of time.',
      hint: 'Check whether the service is slow, or give the step more time in its settings.',
    };
  if (error.code === 'NETWORK_BLOCKED_OR_UNREACHABLE')
    return {
      text: 'NEXUS couldn’t reach that address, or the service doesn’t accept requests from apps like this one.',
      hint: 'Check your connection and the address. Some services only answer other servers; those will need a computer or server of your own.',
    };
  if (error.code === 'VALUE_TOO_LARGE')
    return { text: 'There is more data than a step can hold (10 MB).', hint: 'Ask for less data.' };
  return { text: error.message, ...(error.hint ? { hint: error.hint } : {}) };
}

/** Longer texts would freeze a phone. The whole value stays stored. */
export const SHOWN_CHARACTERS = 20_000;

/** A value as text. It may come from a server, so it is only ever shown, never interpreted. */
export function valueText(value: JsonValue): { text: string; cut: boolean } {
  const all = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return all.length > SHOWN_CHARACTERS
    ? { text: all.slice(0, SHOWN_CHARACTERS), cut: true }
    : { text: all, cut: false };
}

/** What the user says a service answered, as the step's result. */
export function answerOutput(status: string, body: string): JsonValue {
  let parsed: JsonValue = body;
  try {
    parsed = JSON.parse(body) as JsonValue;
  } catch {
    // Plain text stays text.
  }
  return { status: Number(status), statusText: '', headers: {}, body: parsed };
}
