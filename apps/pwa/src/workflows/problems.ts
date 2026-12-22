/**
 * What is still to do in a workflow, in the user's words. The rules are the
 * engine's own validator; this only says them beside the field they are about.
 */
import { defaultRegistry, validateWorkflow, type Problem } from '@nexus/schema';
import { APP_CAPABILITIES } from '../runtime/capabilities.js';
import { stepOf, type Workflow } from './model.js';

export interface Issue {
  /** `todo`: something not filled in yet. `error`: something wrong. `device`: fine, but not on this device. */
  readonly kind: 'todo' | 'error' | 'device' | 'advice';
  readonly text: string;
  readonly stepId?: string;
  /** The field, as a pointer inside the step's config, such as `/url`. */
  readonly field?: string;
}

const registry = defaultRegistry();

const TODO: readonly [RegExp, string][] = [
  [/^\/url$/, 'Enter the web address, starting with https://.'],
  [/^\/filename$/, 'Enter a file name.'],
  [/^\/content$/, 'Choose what goes in the file.'],
  [/^\/template$/, 'Add at least one field.'],
  [/^\/source$/, 'Choose the value to use.'],
  [/^\/rules$/, 'Add at least one check.'],
  [/^\/rules\/\d+\/left$/, 'Choose the value to check.'],
  [/^\/rules\/\d+\/right$/, 'Enter what to compare it with.'],
  [/^\/body\/value$/, 'Add what to send.'],
];

/** The validator writes for people who read workflow files; here the user sees fields and buttons. */
const PLAIN: Partial<Record<Problem['code'], string>> = {
  REFERENCE_INVALID:
    'NEXUS can’t read the part in {{ }}. Delete it, and use the button to insert a value.',
  SECRET_IN_DEFINITION:
    'This looks like a password or key. Workflows can be shared, so they can’t hold one. Remove it.',
  UNKNOWN_NODE_TYPE: 'This version of NEXUS doesn’t know this kind of step. Delete it to go on.',
};

function explain(wf: Workflow, p: Problem): Issue {
  const inConfig = /^\/nodes\/\d+\/config(\/.*)?$/.exec(p.path);
  const at = {
    ...(p.nodeId === undefined ? {} : { stepId: p.nodeId }),
    ...(inConfig?.[1] ? { field: inConfig[1] } : {}),
  };
  const kind = p.severity === 'warning' ? 'advice' : 'error';
  const plain = PLAIN[p.code];
  if (plain) return { ...at, kind, text: plain };
  if (p.code === 'CAPABILITY_MISSING' && at.field === '/url')
    return { ...at, kind: 'device', text: 'This app can open only https:// addresses.' };
  if (p.code === 'CAPABILITY_MISSING')
    return { ...at, kind: 'device', text: `${p.message}${p.hint ? ` ${p.hint}` : ''}` };
  if (p.code === 'CONFIG_INVALID' && at.field) {
    const keyword = (p.details?.['schemaError'] as { keyword?: string } | undefined)?.keyword;
    const todo = TODO.find(([field]) => field.test(at.field as string));
    if (todo && ['required', 'minLength', 'minItems'].includes(keyword ?? ''))
      return { ...at, kind: 'todo', text: todo[1] };
  }
  if (p.code === 'REFERENCE_NOT_UPSTREAM') {
    const step = stepOf(wf, String(p.details?.['target']));
    return {
      ...at,
      kind,
      text: step
        ? `This uses “${step.name}”, which doesn’t run before this step. Choose another value.`
        : 'This uses a step that was deleted. Choose another value.',
    };
  }
  return { ...at, kind, text: `${p.message}${p.hint ? ` ${p.hint}` : ''}` };
}

/** Things the engine accepts but that surely won't work, said early. */
function advice(wf: Workflow): Issue[] {
  return wf.nodes.flatMap((n) => {
    const url = n.config['url'];
    if (n.type !== 'core.http-request' || typeof url !== 'string' || url === '') return [];
    if (/^https?:\/\/[^/\s]/i.test(url) || url.startsWith('{{')) return [];
    return [
      { kind: 'advice', stepId: n.id, field: '/url', text: 'Start the address with https://.' },
    ];
  });
}

export function issuesIn(wf: Workflow): Issue[] {
  const { problems } = validateWorkflow(wf, registry, {
    capabilities: APP_CAPABILITIES,
  });
  const seen = new Set<string>();
  return [...problems.map((p) => explain(wf, p)), ...advice(wf)].filter((i) => {
    const key = `${i.stepId}|${i.field}|${i.text}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** What stops a version from being saved. The other kinds only inform. */
export const blocks = (i: Issue): boolean => i.kind === 'todo' || i.kind === 'error';
