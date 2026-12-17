/** Run states and allowed transitions (execution spec §6.1 and §6.3; D-046, D-055). */
export type RunState =
  | 'queued'
  | 'starting'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'interrupted'
  | 'needs_attention'
  | 'on_hold'
  | 'recovering'
  | 'awaiting_approval';

export const RUN_STATES: readonly RunState[] = [
  'queued',
  'starting',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'interrupted',
  'needs_attention',
  'on_hold',
  'recovering',
  'awaiting_approval',
];

export const TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  queued: ['starting', 'cancelled'],
  starting: ['running', 'failed', 'cancelled', 'interrupted'],
  running: ['succeeded', 'on_hold', 'failed', 'cancelled', 'interrupted', 'needs_attention'],
  on_hold: ['recovering', 'awaiting_approval', 'failed', 'cancelled'],
  recovering: ['running', 'on_hold', 'failed', 'needs_attention'],
  awaiting_approval: ['recovering', 'on_hold', 'needs_attention'],
  interrupted: ['awaiting_approval', 'needs_attention'],
  needs_attention: ['on_hold', 'failed'],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export const TERMINAL_STATES: ReadonlySet<RunState> = new Set(['succeeded', 'failed', 'cancelled']);

export function canTransition(from: RunState, to: RunState): boolean {
  return TRANSITIONS[from].includes(to);
}

export class IllegalTransitionError extends Error {
  override readonly name = 'IllegalTransitionError';
  constructor(
    readonly from: RunState,
    readonly to: RunState,
  ) {
    super(`No allowed transition ${from} -> ${to} (execution spec §6.3).`);
  }
}

/** Node states (execution spec §6.4, Proposed). */
export type NodeState =
  'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'cancelled' | 'needs_attention';

/** Operation states (execution spec §10.2, R1; persisted names Proposed). */
export type OperationState =
  | 'prepared'
  | 'dispatched'
  | 'not_dispatched'
  | 'succeeded'
  | 'failed_known'
  | 'uncertain'
  | 'cancelled_before_dispatch';
