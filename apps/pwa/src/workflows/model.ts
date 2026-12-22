/**
 * Editing a workflow (Gate 3a plan §3, Phase 3). The editor works on the
 * workflow document itself, so what it saves is exactly what the engine
 * validates and runs. Every function returns a new document; none changes the
 * one it is given, which is what makes undo simple.
 */
import { canonicalize } from '@nexus/schema';

export interface Step {
  readonly id: string;
  readonly type: string;
  readonly typeVersion: number;
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly settings?: {
    readonly timeoutMs?: number;
    readonly retry?: { readonly maxAttempts: number };
  };
  readonly notes?: string;
}

export interface Place {
  readonly node: string;
  readonly port: string;
}

export interface Edge {
  readonly id: string;
  readonly from: Place;
  readonly to: Place;
}

export interface Workflow {
  readonly format: 'nexus.workflow';
  readonly schemaVersion: '1.0';
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly description?: string;
  readonly nodes: readonly Step[];
  readonly edges: readonly Edge[];
  readonly meta?: { readonly createdAt?: string; readonly updatedAt?: string };
}

// ------------------------------------------------------------ IDs

const ULID = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `wf_` and a ULID: 48 bits of time, 80 random bits (workflow spec §3.2). */
export function newWorkflowId(now = Date.now()): string {
  let time = '';
  for (let n = now, i = 0; i < 10; i++, n = Math.floor(n / 32)) time = ULID[n % 32] + time;
  const random = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => ULID[b % 32]).join('');
  return `wf_${time}${random}`;
}

function freeId(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let i = 2; ; i++) if (!taken.has(`${wanted}_${i}`)) return `${wanted}_${i}`;
}

/** A name nobody uses yet: "Save File", then "Save File 2". */
export function freeName(wanted: string, taken: readonly string[]): string {
  if (!taken.includes(wanted)) return wanted;
  for (let i = 2; ; i++) if (!taken.includes(`${wanted} ${i}`)) return `${wanted} ${i}`;
}

// ------------------------------------------------------------ whole workflows

export const MAX_NAME = 100;

export function newWorkflow(name: string): Workflow {
  const at = new Date().toISOString();
  return {
    format: 'nexus.workflow',
    schemaVersion: '1.0',
    id: newWorkflowId(),
    version: 1,
    name,
    nodes: [
      { id: 'start', type: 'core.manual-trigger', typeVersion: 1, name: 'Start', config: {} },
    ],
    edges: [],
    meta: { createdAt: at, updatedAt: at },
  };
}

export function duplicate(wf: Workflow, name: string): Workflow {
  const at = new Date().toISOString();
  return { ...wf, id: newWorkflowId(), version: 1, name, meta: { createdAt: at, updatedAt: at } };
}

/** The same for the engine: only the version, layout and dates may differ (workflow spec §11.3). */
export function sameDefinition(a: Workflow, b: Workflow): boolean {
  const text = (wf: Workflow) => {
    const rest = Object.entries(wf).filter(([key]) => !['ui', 'meta', 'version'].includes(key));
    return canonicalize(Object.fromEntries(rest));
  };
  return text(a) === text(b);
}

// ------------------------------------------------------------ the tree

export const stepOf = (wf: Workflow, id: string): Step | undefined =>
  wf.nodes.find((n) => n.id === id);

export const childrenAt = (wf: Workflow, at: Place): readonly Step[] =>
  wf.edges
    .filter((e) => e.from.node === at.node && e.from.port === at.port)
    .map((e) => stepOf(wf, e.to.node))
    .filter((s) => s !== undefined);

export const placeOf = (wf: Workflow, id: string): Place | undefined =>
  wf.edges.find((e) => e.to.node === id)?.from;

/** The steps that run before this one, nearest first, with the way each was left. */
export function stepsBefore(wf: Workflow, id: string): { step: Step; port: string }[] {
  const out: { step: Step; port: string }[] = [];
  const seen = new Set([id]);
  for (let at = placeOf(wf, id); at && !seen.has(at.node); at = placeOf(wf, at.node)) {
    seen.add(at.node);
    const step = stepOf(wf, at.node);
    if (step) out.push({ step, port: at.port });
  }
  return out;
}

/** The step and everything after it. */
function subtree(wf: Workflow, id: string): Set<string> {
  const found = new Set([id]);
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop())
    for (const e of wf.edges)
      if (e.from.node === next && !found.has(e.to.node)) {
        found.add(e.to.node);
        queue.push(e.to.node);
      }
  return found;
}

export const isCondition = (step: Step): boolean => step.type === 'core.condition';

/** Where the steps after this one go on: a condition's true branch, otherwise the main path. */
const onward = (step: Step): string => (isCondition(step) ? 'true' : 'main');

// ------------------------------------------------------------ changing steps

/** Adds a step at a place. What came next there now comes after the new step. */
export function addStep(
  wf: Workflow,
  at: Place,
  step: Omit<Step, 'id'>,
): { workflow: Workflow; id: string } {
  const wanted =
    step.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[^a-z]+|_+$/g, '')
      .slice(0, 40) || 'step';
  const id = freeId(wanted, new Set(wf.nodes.map((n) => n.id)));
  const added: Step = {
    ...step,
    id,
    name: freeName(
      step.name,
      wf.nodes.map((n) => n.name),
    ),
  };
  const index = wf.nodes.findIndex((n) => n.id === at.node) + 1;
  const edges = wf.edges.map((e) =>
    e.from.node === at.node && e.from.port === at.port
      ? { ...e, from: { node: id, port: onward(added) } }
      : e,
  );
  const edge: Edge = {
    id: freeId(`to_${id}`, new Set(edges.map((e) => e.id))),
    from: at,
    to: { node: id, port: 'main' },
  };
  return {
    id,
    workflow: {
      ...wf,
      nodes: [...wf.nodes.slice(0, index), added, ...wf.nodes.slice(index)],
      edges: [...edges, edge],
    },
  };
}

/**
 * Deletes a step. One path after it is joined to what came before: the main
 * path, or a condition's only branch in use. Any other branch goes with it.
 */
export function removeStep(
  wf: Workflow,
  id: string,
): { workflow: Workflow; alsoRemoved: readonly Step[] } {
  const at = placeOf(wf, id);
  if (!at) return { workflow: wf, alsoRemoved: [] }; // The trigger stays.
  const out = wf.edges.filter((e) => e.from.node === id);
  const ports = [...new Set(out.map((e) => e.from.port))];
  const paths = ports.filter((p) => p !== 'error'); // An error path never becomes the main one.
  const kept = paths.length === 1 ? paths[0] : undefined;
  const gone = new Set([id]);
  for (const e of out)
    if (e.from.port !== kept) for (const n of subtree(wf, e.to.node)) gone.add(n);
  return {
    alsoRemoved: wf.nodes.filter((n) => gone.has(n.id) && n.id !== id),
    workflow: {
      ...wf,
      nodes: wf.nodes.filter((n) => !gone.has(n.id)),
      edges: wf.edges
        .filter((e) => !gone.has(e.to.node))
        .map((e) => (e.from.node === id ? { ...e, from: at } : e)),
    },
  };
}

/** The step just before, if the two can swap: both on the main path, and neither starts nor branches. */
function swappable(wf: Workflow, id: string): Step | undefined {
  const at = placeOf(wf, id);
  const step = stepOf(wf, id);
  const before = at && stepOf(wf, at.node);
  if (!step || !before || at.port !== 'main' || !placeOf(wf, before.id)) return undefined;
  if (isCondition(step) || childrenAt(wf, at).length > 1) return undefined;
  return before;
}

export const canMove = (wf: Workflow, id: string, way: 'earlier' | 'later'): boolean => {
  if (way === 'earlier') return swappable(wf, id) !== undefined;
  const [next] = childrenAt(wf, { node: id, port: 'main' });
  return next !== undefined && swappable(wf, next.id) !== undefined;
};

export function moveStep(wf: Workflow, id: string, way: 'earlier' | 'later'): Workflow {
  if (way === 'later') {
    const [next] = childrenAt(wf, { node: id, port: 'main' });
    return next ? moveStep(wf, next.id, 'earlier') : wf;
  }
  const before = swappable(wf, id);
  if (!before) return wf;
  const nodes = [...wf.nodes];
  const [a, b] = [before.id, id].map((x) => nodes.findIndex((n) => n.id === x)) as [number, number];
  [nodes[a], nodes[b]] = [nodes[b] as Step, nodes[a] as Step];
  return {
    ...wf,
    nodes,
    edges: wf.edges.map((e) => {
      if (e.to.node === before.id) return { ...e, to: { ...e.to, node: id } };
      if (e.to.node === id)
        return { ...e, from: { node: id, port: 'main' }, to: { ...e.to, node: before.id } };
      if (e.from.node === id && e.from.port === 'main')
        return { ...e, from: { node: before.id, port: 'main' } };
      return e;
    }),
  };
}

export type StepChange = Partial<Pick<Step, 'name' | 'config' | 'settings' | 'notes'>>;

/** Changes a step. An empty note or empty settings are left out of the document. */
export function changeStep(wf: Workflow, id: string, change: StepChange): Workflow {
  return {
    ...wf,
    nodes: wf.nodes.map((n) => {
      if (n.id !== id) return n;
      const next: Record<string, unknown> = { ...n, ...change };
      if (!next['notes']) delete next['notes'];
      if (Object.keys((next['settings'] as object | undefined) ?? {}).length === 0)
        delete next['settings'];
      return next as unknown as Step;
    }),
  };
}

/** Sets a value in a config, or takes it out when it is undefined. */
export function withField(
  config: Readonly<Record<string, unknown>>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  if (value !== undefined) return { ...config, [key]: value };
  return Object.fromEntries(Object.entries(config).filter(([k]) => k !== key));
}

// ------------------------------------------------------------ undo

export interface History {
  readonly now: Workflow;
  readonly past: readonly Workflow[];
  readonly future: readonly Workflow[];
  /** What the last change was to, so that typing in one field is one undo. */
  readonly last?: { readonly key: string; readonly at: number };
}

const MAX_UNDO = 100;
const TYPING_PAUSE_MS = 1500;

export const startHistory = (now: Workflow): History => ({ now, past: [], future: [] });

export function record(h: History, next: Workflow, key: string, at = Date.now()): History {
  const typing = key !== '' && h.last?.key === key && at - h.last.at < TYPING_PAUSE_MS;
  return {
    now: next,
    past: typing ? h.past : [...h.past, h.now].slice(-MAX_UNDO),
    future: [],
    last: { key, at },
  };
}

export function undo(h: History): History {
  const before = h.past.at(-1);
  return before ? { now: before, past: h.past.slice(0, -1), future: [h.now, ...h.future] } : h;
}

export function redo(h: History): History {
  const [next, ...future] = h.future;
  return next ? { now: next, past: [...h.past, h.now], future } : h;
}

// ------------------------------------------------------------ the sample

/** The starter workflow (Gate 3a plan §4.2): no account, no internet, and nothing is sent. */
export function sampleWorkflow(name: string): Workflow {
  const note = (id: string, title: string, message: string): Step => ({
    id,
    type: 'core.transform-json',
    typeVersion: 1,
    name: title,
    config: {
      operation: 'build',
      template: {
        item: '{{ nodes.start.output.item }}',
        spent: '{{ nodes.start.output.spent }}',
        message,
      },
    },
  });
  const save = (id: string, title: string, from: string): Step => ({
    id,
    type: 'core.save-file',
    typeVersion: 1,
    name: title,
    config: {
      filename: 'budget-{{ nodes.start.output.item }}.json',
      content: `{{ nodes.${from}.output }}`,
      format: 'json',
    },
  });
  const edge = (from: string, port: string, to: string): Edge => ({
    id: `to_${to}`,
    from: { node: from, port },
    to: { node: to, port: 'main' },
  });
  return {
    ...newWorkflow(name),
    description: 'Checks what you spent against a budget and saves a note about it.',
    nodes: [
      {
        id: 'start',
        type: 'core.manual-trigger',
        typeVersion: 1,
        name: 'Start',
        config: { sampleInput: { item: 'groceries', spent: 84, budget: 100 } },
      },
      {
        id: 'within_budget',
        type: 'core.condition',
        typeVersion: 1,
        name: 'Within budget?',
        config: {
          rules: [
            {
              left: '{{ nodes.start.output.spent }}',
              operator: 'lessOrEqual',
              right: '{{ nodes.start.output.budget }}',
            },
          ],
        },
      },
      note('good_news', 'Write good news', 'Within budget.'),
      save('save_good_news', 'Save the note', 'good_news'),
      note('warning', 'Write a warning', 'Over budget.'),
      save('save_warning', 'Save the warning', 'warning'),
    ],
    edges: [
      edge('start', 'main', 'within_budget'),
      edge('within_budget', 'true', 'good_news'),
      edge('good_news', 'main', 'save_good_news'),
      edge('within_budget', 'false', 'warning'),
      edge('warning', 'main', 'save_warning'),
    ],
  };
}
