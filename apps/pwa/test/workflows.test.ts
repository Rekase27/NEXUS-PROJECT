// The editor's rules. What it makes must be what the engine accepts.
import { defaultRegistry, validateWorkflow } from '@nexus/schema';
import { describe, expect, it } from 'vitest';
import {
  addStep,
  canMove,
  changeStep,
  duplicate,
  freeName,
  moveStep,
  newWorkflow,
  newWorkflowId,
  record,
  redo,
  removeStep,
  sameDefinition,
  sampleWorkflow,
  startHistory,
  stepOf,
  undo,
  withField,
  type Place,
  type Workflow,
} from '../src/workflows/model.js';
import { layout } from '../src/workflows/layout.js';
import { blocks, issuesIn } from '../src/workflows/problems.js';
import { STEP_KINDS } from '../src/workflows/steps.js';
import {
  isReference,
  readable,
  reference,
  RUN_VALUES,
  sourcesFor,
  typedReference,
} from '../src/workflows/values.js';

const registry = defaultRegistry();
const valid = (wf: Workflow) => validateWorkflow(wf, registry).valid;
const add = (wf: Workflow, at: Place, type: string) => {
  const kind = STEP_KINDS.find((k) => k.type === `core.${type}`);
  if (!kind) throw new Error(type);
  return addStep(wf, at, { type: kind.type, typeVersion: 1, name: kind.name, config: kind.config });
};
const main = (node: string): Place => ({ node, port: 'main' });
/** Each step as "parent.port > step", in running order. */
const shape = (wf: Workflow) =>
  wf.nodes.map((n) => {
    const from = wf.edges.find((e) => e.to.node === n.id)?.from;
    return from ? `${from.node}.${from.port} > ${n.id}` : n.id;
  });
/** Only the shape: a tree the engine accepts, whatever is still to fill in. */
const structure = (wf: Workflow) =>
  validateWorkflow(wf, registry).problems.filter((p) => p.code !== 'CONFIG_INVALID');

/** start, request, check with a true and a false branch. */
function branched(): Workflow {
  let wf = newWorkflow('Test');
  wf = add(wf, main('start'), 'http-request').workflow;
  wf = add(wf, main('http_request'), 'condition').workflow;
  wf = add(wf, { node: 'condition', port: 'true' }, 'transform-json').workflow;
  wf = add(wf, main('transform_json'), 'save-file').workflow;
  return add(wf, { node: 'condition', port: 'false' }, 'save-file').workflow;
}

describe('workflows', () => {
  it('have IDs the format accepts, in time order', () => {
    expect(newWorkflowId()).toMatch(/^wf_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(newWorkflowId(1_000) < newWorkflowId(2_000)).toBe(true);
    expect(newWorkflowId(0)).toMatch(/^wf_0{10}/);
    expect(new Set(Array.from({ length: 500 }, () => newWorkflowId(5))).size).toBe(500);
  });

  it('start valid, and so does the sample', () => {
    expect(valid(newWorkflow('New'))).toBe(true);
    expect(issuesIn(sampleWorkflow('Sample'))).toEqual([]);
  });

  it('duplicate as a new workflow with the same steps', () => {
    const wf = { ...sampleWorkflow('Sample'), version: 4 };
    const copy = duplicate(wf, 'Copy');
    expect(copy).toMatchObject({ name: 'Copy', version: 1, nodes: wf.nodes, edges: wf.edges });
    expect(copy.id).not.toBe(wf.id);
  });

  it('differ only by what the engine sees', () => {
    const wf = sampleWorkflow('Sample');
    expect(sameDefinition(wf, { ...wf, version: 9, meta: {} })).toBe(true);
    expect(sameDefinition(wf, { ...wf, name: 'Other' })).toBe(false);
  });

  it('find a free name', () => {
    expect(freeName('A', [])).toBe('A');
    expect(freeName('A', ['A', 'A 2'])).toBe('A 3');
  });
});

describe('steps', () => {
  it('are added, and what came next follows the new one', () => {
    const wf = branched();
    expect(shape(wf)).toEqual([
      'start',
      'start.main > http_request',
      'http_request.main > condition',
      'condition.false > save_file_2',
      'condition.true > transform_json',
      'transform_json.main > save_file',
    ]);
    expect(stepOf(wf, 'save_file_2')?.name).toBe('Save File 2');
    expect(structure(wf)).toEqual([]);
    const between = add(wf, main('start'), 'condition').workflow;
    expect(shape(between)).toContain('condition_2.true > http_request');
    expect(structure(between)).toEqual([]);
  });

  it('are deleted, and one path after them stays', () => {
    const wf = branched();
    const one = removeStep(wf, 'http_request');
    expect(one.alsoRemoved).toEqual([]);
    expect(shape(one.workflow)).toContain('start.main > condition');
    const two = removeStep(wf, 'condition');
    expect(two.alsoRemoved.map((s) => s.id)).toEqual([
      'save_file_2',
      'transform_json',
      'save_file',
    ]);
    expect(shape(two.workflow)).toEqual(['start', 'start.main > http_request']);
    expect(removeStep(wf, 'start').workflow).toBe(wf);
    const alone = removeStep(removeStep(wf, 'save_file_2').workflow, 'condition');
    expect(shape(alone.workflow)).toContain('http_request.main > transform_json');
    for (const r of [one, two, alone]) expect(structure(r.workflow)).toEqual([]);
  });

  it('that ran only on failure never become the main path', () => {
    let wf = newWorkflow('Test');
    wf = add(wf, main('start'), 'http-request').workflow;
    wf = add(wf, { node: 'http_request', port: 'error' }, 'save-file').workflow;
    const { workflow, alsoRemoved } = removeStep(wf, 'http_request');
    expect(alsoRemoved.map((s) => s.id)).toEqual(['save_file']);
    expect(shape(workflow)).toEqual(['start']);
  });

  it('move past each other, and stay a tree', () => {
    const wf = branched();
    expect(canMove(wf, 'http_request', 'earlier')).toBe(false); // Nothing goes before the start.
    expect(canMove(wf, 'condition', 'earlier')).toBe(false); // It branches.
    expect(canMove(wf, 'transform_json', 'earlier')).toBe(false); // It is first on its branch.
    expect(canMove(wf, 'save_file', 'earlier')).toBe(true);
    expect(canMove(wf, 'transform_json', 'later')).toBe(true);
    const moved = moveStep(wf, 'transform_json', 'later');
    expect(shape(moved)).toEqual([
      'start',
      'start.main > http_request',
      'http_request.main > condition',
      'condition.false > save_file_2',
      'condition.true > save_file',
      'save_file.main > transform_json',
    ]);
    expect(structure(moved)).toEqual([]);
    expect(sameDefinition(moveStep(moved, 'transform_json', 'earlier'), wf)).toBe(true);
  });

  it('keep their failure path when they move', () => {
    let wf = newWorkflow('Test');
    wf = add(wf, main('start'), 'transform-json').workflow;
    wf = add(wf, main('transform_json'), 'http-request').workflow;
    wf = add(wf, { node: 'http_request', port: 'error' }, 'save-file').workflow;
    const moved = moveStep(wf, 'http_request', 'earlier');
    expect(shape(moved).toSorted()).toEqual([
      'http_request.error > save_file',
      'http_request.main > transform_json',
      'start',
      'start.main > http_request',
    ]);
  });

  it('stay a valid tree through any 2,000 changes', () => {
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let wf = newWorkflow('Test');
    for (let i = 0; i < 2000; i++) {
      const at = wf.nodes[pick(wf.nodes.length)]?.id as string;
      const step = stepOf(wf, at);
      const action = pick(wf.nodes.length > 25 ? 2 : 4);
      if (action === 0) wf = removeStep(wf, at).workflow;
      else if (action === 1) wf = moveStep(wf, at, pick(2) ? 'earlier' : 'later');
      else {
        const ports = registry.get(step?.type ?? '', 1)?.manifest.ports.outputs ?? [];
        const types = ['http-request', 'condition', 'transform-json', 'save-file'];
        const place = { node: at, port: ports[pick(ports.length)] as string };
        wf = add(wf, place, types[pick(4)] as string).workflow;
      }
      expect(structure(wf), `after change ${i}`).toEqual([]);
    }
  });

  it('leave out empty notes, settings and fields', () => {
    let wf = changeStep(newWorkflow('Test'), 'start', { notes: 'a', settings: { timeoutMs: 5 } });
    expect(stepOf(wf, 'start')).toMatchObject({ notes: 'a', settings: { timeoutMs: 5 } });
    wf = changeStep(wf, 'start', { notes: '', settings: {} });
    expect(Object.keys(stepOf(wf, 'start') ?? {})).toEqual([
      'id',
      'type',
      'typeVersion',
      'name',
      'config',
    ]);
    expect(withField({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 });
  });
});

describe('undo', () => {
  const named = (name: string) => ({ ...newWorkflow('x'), name });
  it('goes back and forward', () => {
    const [a, b, c] = [named('a'), named('b'), named('c')];
    let h = record(record(startHistory(a), b, ''), c, '');
    h = undo(undo(h));
    expect(h.now).toBe(a);
    expect(undo(h)).toBe(h);
    h = redo(h);
    expect(h.now).toBe(b);
    h = record(h, a, '');
    expect(redo(h)).toBe(h); // A new change ends what could be redone.
  });

  it('takes typing in one field as one change', () => {
    let h = record(startHistory(named('')), named('a'), 'name', 0);
    h = record(h, named('ab'), 'name', 500);
    h = record(h, named('abc'), 'name', 900);
    expect(undo(h).now.name).toBe('');
    h = record(h, named('abcd'), 'name', 5000); // After a pause.
    expect(undo(h).now.name).toBe('abc');
    h = record(undo(h), named('abc!'), 'name', 5100); // Typing after undo starts anew.
    expect(undo(h).now.name).toBe('abc');
  });
});

describe('values from earlier steps', () => {
  const wf = sampleWorkflow('Sample');

  it('come only from steps that surely ran', () => {
    const ids = (id: string) => sourcesFor(wf, id).map((s) => s.step.id);
    expect(ids('save_warning')).toEqual(['warning', 'start']);
    expect(ids('start')).toEqual([]);
    expect(sourcesFor(wf, 'warning')[0]?.fields).toEqual([['item'], ['spent'], ['budget']]);
  });

  it('are all accepted by the validator, for every kind of step', () => {
    let all = branched();
    all = add(all, { node: 'http_request', port: 'error' }, 'save-file').workflow;
    all = changeStep(all, 'transform_json', {
      config: { operation: 'build', template: { 'odd name': 1, list: [{ 'a"b': 2 }] } },
    });
    let checked = 0;
    for (const step of all.nodes)
      for (const source of sourcesFor(all, step.id))
        for (const path of [[], ...source.fields]) {
          const text = reference(source.step.id, path);
          expect(isReference(text), text).toBe(true);
          const reader = {
            type: 'core.transform-json',
            config: { operation: 'parse', source: text },
          };
          const used = {
            ...all,
            nodes: all.nodes.map((n) => (n.id === step.id ? { ...n, ...reader } : n)),
          };
          const wrong = validateWorkflow(used, registry).problems.filter((p) =>
            /REFERENCE|TEMPLATE/.test(p.code),
          );
          expect(wrong, text).toEqual([]);
          checked++;
        }
    expect(checked).toBeGreaterThan(30);
    for (const v of RUN_VALUES) expect(isReference(v.text)).toBe(true);
  });

  it('read as words', () => {
    expect(readable(wf, 'Bought {{ nodes.start.output.item }}!')).toEqual([
      { text: 'Bought ' },
      { from: 'Start › item', missing: false },
      { text: '!' },
    ]);
    expect(readable(wf, '{{ nodes.gone.output }}')).toEqual([
      { from: 'A deleted step', missing: true },
    ]);
    expect(readable(wf, RUN_VALUES[0].text)).toEqual([
      { from: RUN_VALUES[0].label, missing: false },
    ]);
    expect(readable(wf, '{{ nope')).toBeUndefined();
  });

  it('can be typed as a field', () => {
    expect(typedReference('a', ['body'], 'items[0].price')).toEqual({
      text: '{{ nodes.a.output.body.items[0].price }}',
    });
    expect(typedReference('a', [], '[0]')).toEqual({ text: '{{ nodes.a.output[0] }}' });
    for (const bad of ['a b', 'a }} {{ x', '.a', 'a[', 'a..b'])
      expect(typedReference('a', [], bad), bad).toHaveProperty('error');
  });
});

describe('what is still to do', () => {
  it('is said calmly for a new step of every kind, beside its field', () => {
    for (const kind of STEP_KINDS.slice(1)) {
      const { workflow, id } = addStep(newWorkflow('Test'), main('start'), {
        type: kind.type,
        typeVersion: 1,
        name: kind.name,
        config: kind.config,
      });
      const issues = issuesIn(workflow);
      expect(issues.length, kind.name).toBeGreaterThan(0);
      for (const i of issues)
        expect(i, kind.name).toMatchObject({ kind: 'todo', stepId: id, field: expect.any(String) });
      expect(valid(workflow)).toBe(false);
    }
  });

  it('says why a value from a deleted step can’t be used', () => {
    const wf = removeStep(sampleWorkflow('Sample'), 'good_news').workflow;
    const [issue] = issuesIn(wf);
    expect(issue).toMatchObject({ kind: 'error', stepId: 'save_good_news', field: '/content' });
    expect(issue?.text).toBe('This uses a step that was deleted. Choose another value.');
  });

  it('warns about an address this app can’t reach, without blocking', () => {
    const at = (url: string) => {
      const { workflow } = add(newWorkflow('Test'), main('start'), 'http-request');
      return issuesIn(changeStep(workflow, 'http_request', { config: { method: 'GET', url } }));
    };
    expect(at('https://example.com')).toEqual([]);
    for (const url of ['example.com', 'http://example.com']) {
      expect(at(url), url).toHaveLength(1);
      expect(at(url).some(blocks), url).toBe(false);
    }
  });
});

describe('the diagram', () => {
  it('has every step once, none on top of another', () => {
    const wf = branched();
    const { boxes, lines, width } = layout(wf);
    expect(boxes.map((b) => b.step.id).toSorted()).toEqual(wf.nodes.map((n) => n.id).toSorted());
    expect(new Set(boxes.map((b) => `${b.x} ${b.y}`)).size).toBe(boxes.length);
    expect(lines).toHaveLength(wf.edges.length);
    expect(lines.map((l) => l.label).filter(Boolean)).toEqual(['If true', 'If false']);
    expect(Math.max(...boxes.map((b) => b.x))).toBeLessThan(width);
  });
});
