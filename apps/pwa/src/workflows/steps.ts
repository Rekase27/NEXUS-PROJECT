/** The kinds of step, in the user's words. test/shell.test.ts checks the list against the engine's. */
import type { Step } from './model.js';

export interface StepKind {
  readonly type: string;
  readonly icon: 'trigger' | 'http' | 'condition' | 'transform' | 'file';
  readonly name: string;
  readonly does: string;
  /** The Handover's node library categories (§4). */
  readonly category: 'Triggers' | 'Logic' | 'Data' | 'Integrations' | 'Files';
  /** Other words someone might search for. */
  readonly words: string;
  /** What a new one starts with. What is missing is asked for. */
  readonly config: Readonly<Record<string, unknown>>;
}

export const STEP_KINDS: readonly StepKind[] = [
  {
    type: 'core.manual-trigger',
    icon: 'trigger',
    name: 'Manual Trigger',
    does: 'Starts the workflow when you tap Run.',
    category: 'Triggers',
    words: 'start begin run',
    config: {},
  },
  {
    type: 'core.http-request',
    icon: 'http',
    name: 'HTTP Request',
    does: 'Fetches from a web address, or sends to it.',
    category: 'Integrations',
    words: 'web api url fetch get post send internet',
    config: { method: 'GET', url: '' },
  },
  {
    type: 'core.condition',
    icon: 'condition',
    name: 'Condition',
    does: 'Checks a value and takes the true or the false branch.',
    category: 'Logic',
    words: 'if else branch compare check',
    config: { rules: [{ operator: 'equals' }] },
  },
  {
    type: 'core.transform-json',
    icon: 'transform',
    name: 'Transform/JSON',
    does: 'Reshapes data for the next step.',
    category: 'Data',
    words: 'build parse text object fields change',
    config: { operation: 'build' },
  },
  {
    type: 'core.save-file',
    icon: 'file',
    name: 'Save File',
    does: 'Offers the result as a file you can keep.',
    category: 'Files',
    words: 'download export write document',
    config: { filename: '', format: 'text' },
  },
];

export const kindOf = (step: Pick<Step, 'type'>): StepKind | undefined =>
  STEP_KINDS.find((k) => k.type === step.type);
