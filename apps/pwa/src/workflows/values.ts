/**
 * Values from earlier steps: which ones a step can use, how a choice is
 * written in the workflow, and how that reads in plain words.
 */
import { parseTemplate, TemplateSyntaxError } from '@nexus/schema';
import { stepOf, stepsBefore, type Step, type Workflow } from './model.js';

export type Path = readonly (string | number)[];

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const written = (path: Path) =>
  path
    .map((s) =>
      typeof s === 'number' ? `[${s}]` : IDENT.test(s) ? `.${s}` : `[${JSON.stringify(s)}]`,
    )
    .join('');

/** A step's output by its ID, so it stays right when steps are added in between. */
export const reference = (stepId: string, path: Path): string =>
  `{{ nodes.${stepId}.output${written(path)} }}`;

export const RUN_VALUES = [
  { text: '{{ execution.startedAt }}', label: 'Date and time it started' },
  { text: '{{ workflow.name }}', label: 'Workflow name' },
] as const;

export interface Source {
  readonly step: Step;
  readonly fields: readonly Path[];
  /** Places whose contents NEXUS can't know yet: the user types the field. */
  readonly open: readonly Path[];
}

/** The fields of a known value, without going too deep. */
function fieldsIn(value: unknown, at: Path = [], out: Path[] = []): Path[] {
  if (value === null || typeof value !== 'object' || at.length >= 3) return out;
  const entries = Array.isArray(value)
    ? value.slice(0, 1).map((v, i) => [i, v] as const)
    : Object.entries(value);
  for (const [key, v] of entries) {
    if (out.length >= 30) break;
    out.push([...at, key]);
    fieldsIn(v, [...at, key], out);
  }
  return out;
}

export function outputOf(step: Step, port: string): { fields: Path[]; open: Path[] } {
  if (port === 'error')
    return { fields: [['error', 'message'], ['error', 'code'], ['input']], open: [['input']] };
  switch (step.type) {
    case 'core.manual-trigger':
      return { fields: fieldsIn(step.config['sampleInput']), open: [[]] };
    case 'core.http-request':
      return { fields: [['body'], ['status'], ['statusText'], ['headers']], open: [['body']] };
    case 'core.transform-json':
      return step.config['operation'] === 'build'
        ? { fields: fieldsIn(step.config['template']), open: [] }
        : { fields: [], open: step.config['operation'] === 'parse' ? [[]] : [] };
    case 'core.save-file':
      return { fields: [['filename'], ['bytes'], ['mimeType']], open: [] };
    default:
      return { fields: [], open: [[]] };
  }
}

/** The steps whose values this one can use, nearest first. */
export function sourcesFor(wf: Workflow, stepId: string): Source[] {
  return stepsBefore(wf, stepId)
    .filter(({ step, port }) => step.type !== 'core.condition' || port === 'error') // It passes its input on.
    .map(({ step, port }) => ({ step, ...outputOf(step, port) }));
}

export const pathText = (path: Path): string =>
  path.map((s) => (typeof s === 'number' ? `item ${s + 1}` : s)).join(' › ');

/** The text for a field typed by hand, such as `items[0].price`, or why it can't be read. */
export function typedReference(
  stepId: string,
  at: Path,
  typed: string,
): { text: string } | { error: string } {
  const rest = typed.trim();
  const text = `{{ nodes.${stepId}.output${written(at)}${rest === '' || rest.startsWith('[') ? '' : '.'}${rest} }}`;
  try {
    if (parseTemplate(text).single) return { text };
  } catch (error) {
    if (!(error instanceof TemplateSyntaxError)) throw error;
  }
  return { error: 'Write it like price, or items[0].price for the first item in a list.' };
}

export type Piece =
  { readonly text: string } | { readonly from: string; readonly missing: boolean };

/** A text with its references in plain words. Undefined when it can't be read. */
export function readable(wf: Workflow, text: string): Piece[] | undefined {
  try {
    return parseTemplate(text).parts.map((part) => {
      if ('text' in part) return part;
      const { ref } = part;
      const path = pathText(ref.path);
      const say = (what: string) => (path ? `${what} › ${path}` : what);
      if (ref.root === 'nodes') {
        const step = stepOf(wf, ref.target);
        return { from: say(step?.name ?? 'A deleted step'), missing: !step };
      }
      if (ref.root === 'input') return { from: say('The step before'), missing: false };
      if (ref.root === 'vars') return { from: say(`Variable ${ref.target}`), missing: false };
      const run = RUN_VALUES.find((v) => v.text === `{{ ${ref.source} }}`);
      return {
        from: run?.label ?? say(ref.root === 'workflow' ? 'Workflow' : 'Run'),
        missing: false,
      };
    });
  } catch {
    return undefined;
  }
}

/** Whether a value is exactly one reference, which keeps the value's own type. */
export function isReference(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return parseTemplate(value).single;
  } catch {
    return false;
  }
}
