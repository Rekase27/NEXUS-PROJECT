/**
 * The run journal: append-only events, and the current view worked out from
 * them (execution spec §8.2: history is appended, never rewritten).
 */
import type { Problem } from '@nexus/schema';
import type { NodeState, OperationState, RunState } from './states.js';
import type { JsonValue, NexusError } from './types.js';

export type RunEvent =
  | {
      readonly type: 'run.created';
      readonly runId: string;
      readonly submissionId: string;
      readonly workflow: JsonValue;
      readonly definitionHash: string;
      readonly input?: JsonValue;
      readonly at: number;
    }
  | {
      readonly type: 'run.state';
      readonly from: RunState;
      readonly to: RunState;
      readonly at: number;
      readonly reason?: string;
      readonly problems?: readonly Problem[];
      readonly error?: NexusError;
      readonly handledErrors?: boolean;
    }
  | { readonly type: 'run.cancel_requested'; readonly at: number }
  | { readonly type: 'attempt.started'; readonly attemptId: string; readonly at: number }
  | {
      readonly type: 'node.started';
      readonly nodeId: string;
      readonly attemptId: string;
      readonly nodeAttempt: number;
      readonly at: number;
    }
  | {
      readonly type: 'node.retry';
      readonly nodeId: string;
      readonly error: NexusError;
      readonly waitMs: number;
    }
  | {
      readonly type: 'node.finished';
      readonly nodeId: string;
      readonly state: 'succeeded' | 'failed' | 'cancelled' | 'needs_attention';
      readonly port: string | null;
      readonly output?: JsonValue;
      readonly error?: NexusError;
      /** Data label (connector spec §8.3). Recorded only, in the MVP. */
      readonly classification?: string;
      readonly at: number;
    }
  | { readonly type: 'node.skipped'; readonly nodeId: string }
  /** The node runs again from the start, in a recovery (its earlier attempt had no effect). */
  | {
      readonly type: 'node.reset';
      readonly nodeId: string;
      readonly reason: string;
      readonly at: number;
    }
  /** OQ-7: what inspection found, before any plan (execution spec §11.2 steps 1 and 2). */
  | {
      readonly type: 'recovery.inspected';
      readonly attemptId: string | null;
      readonly findings: JsonValue;
      readonly at: number;
    }
  /** OQ-7: the plan put to the user; approval binds to its ID (T5). */
  | {
      readonly type: 'recovery.plan';
      readonly planId: string;
      readonly plan: JsonValue;
      readonly at: number;
    }
  /** A user decision (§6.2: only through an auditable user decision). */
  | {
      readonly type: 'recovery.decision';
      readonly decision: 'approve' | 'applied' | 'not_applied' | 'fail_run';
      readonly planId?: string;
      readonly opId?: string;
      readonly by: 'user';
      readonly note?: string;
      readonly at: number;
    }
  /** OQ-10: storage got low; work paused (D-073). */
  | { readonly type: 'storage.low'; readonly health: JsonValue; readonly at: number }
  | {
      readonly type: 'op.prepared';
      readonly opId: string;
      readonly nodeId: string;
      readonly kind: 'http' | 'file';
      readonly intent: JsonValue;
      readonly at: number;
    }
  | { readonly type: 'op.dispatched'; readonly opId: string; readonly at: number }
  | {
      readonly type: 'op.outcome';
      readonly opId: string;
      readonly outcome: Exclude<OperationState, 'prepared' | 'dispatched'>;
      readonly evidence: JsonValue;
      readonly at: number;
    };

export interface NodeView {
  state: NodeState;
  port: string | null;
  attempts: number;
  output?: JsonValue;
  error?: NexusError;
  classification?: string;
}

export interface OperationView {
  opId: string;
  nodeId: string;
  kind: 'http' | 'file';
  state: OperationState;
  intent: JsonValue;
  /** Whether a "may have been sent" record exists. */
  dispatched: boolean;
  evidence?: JsonValue;
}

export interface RunView {
  runId: string;
  submissionId: string;
  state: RunState;
  workflow: JsonValue;
  definitionHash: string;
  input?: JsonValue;
  attempts: { attemptId: string; at: number }[];
  nodes: Record<string, NodeView>;
  ops: Record<string, OperationView>;
  /** Execution spec §6.4: "succeeded with handled errors". */
  handledErrors: boolean;
  cancelRequested: boolean;
  problems?: readonly Problem[];
  error?: NexusError;
  reason?: string;
  /** The latest recovery plan, while one is waiting for approval. */
  plan?: { planId: string; plan: JsonValue };
  decisions: { decision: string; planId?: string; opId?: string; at: number }[];
}

export function project(events: readonly RunEvent[]): RunView {
  const first = events[0];
  if (!first || first.type !== 'run.created')
    throw new Error('A run journal starts with run.created.');
  const view: RunView = {
    runId: first.runId,
    submissionId: first.submissionId,
    state: 'queued',
    workflow: first.workflow,
    definitionHash: first.definitionHash,
    attempts: [],
    nodes: {},
    ops: {},
    handledErrors: false,
    cancelRequested: false,
    decisions: [],
  };
  if (first.input !== undefined) view.input = first.input;
  for (const ev of events.slice(1)) {
    switch (ev.type) {
      case 'run.created':
        throw new Error('run.created appears twice.');
      case 'run.state':
        view.state = ev.to;
        if (ev.to === 'recovering' || ev.to === 'running') delete view.plan;
        if (ev.handledErrors) view.handledErrors = true;
        if (ev.problems) view.problems = ev.problems;
        if (ev.error) view.error = ev.error;
        if (ev.reason) view.reason = ev.reason;
        break;
      case 'run.cancel_requested':
        view.cancelRequested = true;
        break;
      case 'attempt.started':
        view.attempts.push({ attemptId: ev.attemptId, at: ev.at });
        break;
      case 'node.started': {
        const node = (view.nodes[ev.nodeId] ??= { state: 'pending', port: null, attempts: 0 });
        node.state = 'running';
        node.attempts += 1;
        break;
      }
      case 'node.retry': {
        const node = view.nodes[ev.nodeId];
        if (node) {
          node.state = 'pending';
          node.error = ev.error;
        }
        break;
      }
      case 'node.finished': {
        const node = (view.nodes[ev.nodeId] ??= { state: 'pending', port: null, attempts: 0 });
        node.state = ev.state;
        node.port = ev.port;
        if (ev.output !== undefined) node.output = ev.output;
        if (ev.error) node.error = ev.error;
        if (ev.classification) node.classification = ev.classification;
        break;
      }
      case 'node.skipped':
        view.nodes[ev.nodeId] = {
          state: 'skipped',
          port: null,
          attempts: view.nodes[ev.nodeId]?.attempts ?? 0,
        };
        break;
      case 'node.reset': {
        const node = view.nodes[ev.nodeId];
        if (node) {
          node.state = 'pending';
          node.port = null;
          delete node.output;
        }
        break;
      }
      case 'recovery.inspected':
      case 'storage.low':
        break;
      case 'recovery.plan':
        view.plan = { planId: ev.planId, plan: ev.plan };
        break;
      case 'recovery.decision':
        view.decisions.push({
          decision: ev.decision,
          at: ev.at,
          ...(ev.planId === undefined ? {} : { planId: ev.planId }),
          ...(ev.opId === undefined ? {} : { opId: ev.opId }),
        });
        break;
      case 'op.prepared':
        view.ops[ev.opId] = {
          opId: ev.opId,
          nodeId: ev.nodeId,
          kind: ev.kind,
          state: 'prepared',
          intent: ev.intent,
          dispatched: false,
        };
        break;
      case 'op.dispatched': {
        const op = view.ops[ev.opId];
        if (op) {
          op.state = 'dispatched';
          op.dispatched = true;
        }
        break;
      }
      case 'op.outcome': {
        const op = view.ops[ev.opId];
        if (op) {
          op.state = ev.outcome;
          op.evidence = ev.evidence;
        }
        break;
      }
    }
  }
  return view;
}
