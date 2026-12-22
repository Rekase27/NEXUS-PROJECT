/** The Simple Builder (Gate 3a decision 3): steps in a list, with branches, edited by tapping. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useSession } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Icon,
  IconButton,
  Loading,
  Notice,
  Segmented,
} from '../ui/index.js';
import { PageTitle } from '../ui/PageTitle.js';
import { Diagram } from './Diagram.js';
import { DraftEditor, type EditorState } from './draft-editor.js';
import { Inspector, InspectorHead } from './Inspector.js';
import { PORT_LABEL } from './layout.js';
import { StepLibrary } from './StepLibrary.js';
import {
  addStep,
  changeStep,
  childrenAt,
  isCondition,
  moveStep,
  placeOf,
  removeStep,
  sameDefinition,
  stepOf,
  type Place,
  type Step,
  type Workflow,
} from './model.js';
import { NameDialog } from './NameDialog.js';
import { blocks, issuesIn, type Issue } from './problems.js';
import { kindOf } from './steps.js';
import './workflows.css';

const WIDE = matchMedia('(width >= 1000px)');
const onWide = (listener: () => void) => {
  WIDE.addEventListener('change', listener);
  return () => WIDE.removeEventListener('change', listener);
};
/** Room for the settings beside the steps; otherwise they open as a sheet. */
const useWide = () => useSyncExternalStore(onWide, () => WIDE.matches);

const focusStep = (id: string | undefined) =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-step="${id}"]`)?.focus());

// ------------------------------------------------------------ the list of steps

interface StepsProps {
  readonly workflow: Workflow;
  readonly issues: readonly Issue[];
  readonly selected: string | undefined;
  readonly readOnly: boolean;
  select(id: string): void;
  add(at: Place): void;
}

function AddHere({
  at,
  where,
  add,
}: {
  readonly at: Place;
  readonly where: string;
  add(at: Place): void;
}) {
  return (
    <div className="add-here">
      <IconButton icon="add" label={`Add a step ${where}`} onClick={() => add(at)} />
    </div>
  );
}

function StepCard({ step, issues, selected, select }: StepsProps & { readonly step: Step }) {
  const kind = kindOf(step);
  const own = issues.filter((i) => i.stepId === step.id);
  const wrong = own.some((i) => i.kind === 'error');
  const todo = own.some((i) => i.kind === 'todo');
  return (
    <button
      type="button"
      className="step"
      data-step={step.id}
      aria-current={selected === step.id ? 'true' : undefined}
      onClick={() => select(step.id)}
    >
      <span className="step-icon">
        <Icon name={kind?.icon ?? 'unavailable'} />
      </span>
      <span className="step-text">
        <span className="step-name">{step.name}</span>
        {kind && kind.name !== step.name && <span className="row-detail">{kind.name}</span>}
        {wrong ? (
          <Badge tone="error" icon="error">
            Needs fixing
          </Badge>
        ) : todo ? (
          <Badge tone="warning" icon="limited">
            To finish
          </Badge>
        ) : (
          own.length > 0 && (
            <Badge tone="warning" icon="warning">
              Take a look
            </Badge>
          )
        )}
      </span>
    </button>
  );
}

function Branch({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <li className="branch">
      <p className="branch-title">{title}</p>
      {children}
    </li>
  );
}

/** What follows one way out of a step, until it ends. */
function Path({
  at,
  where,
  ...props
}: StepsProps & { readonly at: Place; readonly where: string }) {
  const { workflow, readOnly, add } = props;
  const items: ReactNode[] = [];
  let place: Place | undefined = at;
  let words = where;
  const seen = new Set<string>();
  while (place) {
    const here: Place = place;
    const [next, ...others]: readonly Step[] = childrenAt(workflow, here);
    if (!readOnly)
      items.push(
        <li key={`add ${here.node} ${here.port}`}>
          <AddHere at={here} where={words} add={add} />
        </li>,
      );
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    // Only an imported workflow can send one result to several steps.
    for (const other of others)
      items.push(
        <Branch key={other.id} title="At the same time">
          <Subtree step={other} {...props} />
        </Branch>,
      );
    items.push(
      <li key={next.id}>
        <StepCard step={next} {...props} />
      </li>,
      ...branches(next, props),
    );
    place = isCondition(next) ? undefined : { node: next.id, port: 'main' };
    words = `after ${next.name}`;
  }
  return <ol className="steps">{items}</ol>;
}

function branches(step: Step, props: StepsProps): ReactNode[] {
  const ports = [
    ...(isCondition(step) ? ['true', 'false'] : []),
    ...(childrenAt(props.workflow, { node: step.id, port: 'error' }).length > 0 ? ['error'] : []),
  ];
  return ports.map((port) => {
    const title = PORT_LABEL[port] as string;
    return (
      <Branch key={`${step.id} ${port}`} title={title}>
        <Path
          {...props}
          at={{ node: step.id, port }}
          where={`to ${step.name}, ${title.toLowerCase()}`}
        />
      </Branch>
    );
  });
}

function Subtree({ step, ...props }: StepsProps & { readonly step: Step }) {
  return (
    <ol className="steps">
      <li>
        <StepCard step={step} {...props} />
      </li>
      {branches(step, props)}
      {!isCondition(step) && (
        <li>
          <Path {...props} at={{ node: step.id, port: 'main' }} where={`after ${step.name}`} />
        </li>
      )}
    </ol>
  );
}

// ------------------------------------------------------------ what is still to do

function Todo({
  workflow,
  issues,
  select,
}: {
  readonly workflow: Workflow;
  readonly issues: readonly Issue[];
  select(id: string): void;
}) {
  const stop = issues.filter(blocks);
  const others = issues.filter((i) => !blocks(i));
  const list = (some: readonly Issue[]) => (
    <ul className="todo">
      {some.map((i) => {
        const step = i.stepId === undefined ? undefined : stepOf(workflow, i.stepId);
        return (
          <li key={`${i.stepId} ${i.field} ${i.text}`}>
            {step ? (
              <button type="button" className="todo-item" onClick={() => select(step.id)}>
                <strong>{step.name}</strong> {i.text}
              </button>
            ) : (
              i.text
            )}
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      {stop.length > 0 && (
        <Notice
          tone="info"
          title={stop.length === 1 ? 'One thing to finish' : `${stop.length} things to finish`}
        >
          {list(stop)}
        </Notice>
      )}
      {others.length > 0 && (
        <Notice
          tone="warning"
          title={
            others.some((i) => i.kind === 'device')
              ? 'This device can’t run it as it is'
              : 'Worth a look before you run it'
          }
        >
          {list(others)}
        </Notice>
      )}
    </>
  );
}

// ------------------------------------------------------------ the page

const KEPT: Record<EditorState['kept'], ReactNode> = {
  yes: (
    <Badge tone="success" icon="check">
      Changes kept
    </Badge>
  ),
  saving: (
    <Badge tone="neutral" icon="clock">
      Keeping changes
    </Badge>
  ),
  failed: (
    <Badge tone="error" icon="error">
      Not kept
    </Badge>
  ),
};

type Asking =
  | { readonly what: 'add'; readonly at: Place }
  | { readonly what: 'rename' }
  | { readonly what: 'delete'; readonly step: Step; readonly also: readonly Step[] };

export function Editor({ id }: { readonly id: string }) {
  const session = useSession();
  const runtime = session.kind === 'open' ? session.runtime : undefined;
  const editor = useMemo(() => new DraftEditor(id), [id]);
  const state = useSyncExternalStore(editor.subscribe, editor.state);
  useEffect(() => {
    if (!runtime) return;
    void editor.attach(runtime);
    return () => editor.detach();
  }, [editor, runtime]);

  // Undo works while typing too: every field's text is part of the same history.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return;
      if ((e.target as Element | null)?.closest?.('[data-own-undo]')) return;
      e.preventDefault();
      if (e.shiftKey) editor.redo();
      else editor.undo();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [editor]);

  const back = (
    <a className="back" href="#/workspace">
      <Icon name="back" />
      Workspace
    </a>
  );
  if (state.kind === 'missing' || state.kind === 'failed')
    return (
      <>
        {back}
        <PageTitle>Workflow</PageTitle>
        <EmptyState
          title={state.kind === 'missing' ? 'It isn’t on this device' : 'It couldn’t be opened'}
        >
          <p>{state.error ?? 'It may have been deleted, or made on another device.'}</p>
        </EmptyState>
      </>
    );
  if (!state.history)
    return (
      <>
        {back}
        <StoreNotice session={session} />
        {session.kind !== 'failed' && <Loading>Opening the workflow</Loading>}
      </>
    );
  return (
    <>
      {back}
      <PageTitle>{state.history.now.name}</PageTitle>
      <StoreNotice session={session} />
      <Builder editor={editor} state={state} workflow={state.history.now} />
    </>
  );
}

function Builder({
  editor,
  state,
  workflow,
}: {
  readonly editor: DraftEditor;
  readonly state: EditorState;
  readonly workflow: Workflow;
}) {
  const wide = useWide();
  const { readOnly, saved } = state;
  const [view, setView] = useState<'steps' | 'diagram'>('steps');
  const [selected, setSelected] = useState<string>();
  const [asking, setAsking] = useState<Asking>();
  const [note, setNote] = useState<{ text: string; tone: 'neutral' | 'error' }>();
  const aside = useRef<HTMLElement>(null);
  const issues = useMemo(() => issuesIn(workflow), [workflow]);
  const step = selected === undefined ? undefined : stepOf(workflow, selected);
  const start = workflow.nodes.find((n) => !placeOf(workflow, n.id));
  const isSaved = saved !== undefined && sameDefinition(saved, workflow);
  const stepId = step?.id;

  useEffect(() => {
    // Reading and tabbing go on in the settings that just opened.
    if (wide && stepId !== undefined)
      aside.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [wide, stepId]);

  const select = (id: string) => {
    setSelected(id);
    if (id === selected) aside.current?.querySelector('h2')?.focus({ preventScroll: true });
  };
  const close = () => {
    setSelected(undefined);
    focusStep(selected);
  };
  const add = (at: Place) => setAsking({ what: 'add', at });
  const remove = (step: Step) => {
    const before = placeOf(workflow, step.id)?.node;
    editor.change((wf) => removeStep(wf, step.id).workflow);
    setAsking(undefined);
    setSelected(undefined);
    setNote({ text: `${step.name} was deleted. Undo brings it back.`, tone: 'neutral' });
    focusStep(before);
  };
  const saveVersion = async () => {
    try {
      const version = await editor.saveVersion();
      setNote({ text: `Version ${version} is saved.`, tone: 'neutral' });
    } catch (e) {
      setNote({ text: (e as Error).message, tone: 'error' });
    }
  };

  const steps: StepsProps = { workflow, issues, selected: stepId, readOnly, select, add };
  const inspector = step && (
    <Inspector
      key={step.id}
      workflow={workflow}
      step={step}
      issues={issues.filter((i) => i.stepId === step.id)}
      readOnly={readOnly}
      change={(change, key) => editor.change((wf) => changeStep(wf, step.id, change), key)}
      move={(way) => editor.change((wf) => moveStep(wf, step.id, way))}
      remove={() => {
        const { alsoRemoved } = removeStep(workflow, step.id);
        if (alsoRemoved.length) setAsking({ what: 'delete', step, also: alsoRemoved });
        else remove(step);
      }}
      add={add}
    />
  );

  return (
    <div className="editor" data-inspecting={wide && step ? '' : undefined}>
      <div className="editor-main">
        <div className="toolbar">
          {!readOnly && (
            <>
              <IconButton
                icon="undo"
                label="Undo"
                disabled={!state.history?.past.length}
                onClick={() => editor.undo()}
              />
              <IconButton
                icon="redo"
                label="Redo"
                disabled={!state.history?.future.length}
                onClick={() => editor.redo()}
              />
              <Button onClick={() => setAsking({ what: 'rename' })}>Rename</Button>
              <Button
                kind="primary"
                disabled={isSaved || issues.some(blocks)}
                onClick={() => void saveVersion()}
              >
                Save version
              </Button>
            </>
          )}
        </div>
        <div className="kept">
          {!readOnly && KEPT[state.kept]}
          {saved && (
            <span className="row-detail">
              {isSaved
                ? `Same as version ${saved.version}`
                : `Changed since version ${saved.version}`}
            </span>
          )}
          <p role="status" data-tone={note?.tone}>
            {note?.text}
          </p>
        </div>
        {state.kept === 'failed' && (
          <Notice tone="error" title="The last change isn’t kept yet">
            <p>{state.error}</p>
            <Button onClick={() => editor.retry()}>Try again</Button>
          </Notice>
        )}
        {state.replaced && (
          <Notice tone="warning" title="This workflow was changed in another window">
            <p>You now see that version. Your last change here wasn’t kept.</p>
          </Notice>
        )}
        <Todo workflow={workflow} issues={issues} select={select} />
        <Segmented<'steps' | 'diagram'>
          label="View"
          hideLabel
          value={view}
          onChange={setView}
          options={[
            { value: 'steps', label: 'Steps' },
            { value: 'diagram', label: 'Diagram' },
          ]}
        />
        {view === 'diagram' ? (
          <Diagram workflow={workflow} />
        ) : (
          start && (
            <div aria-label="Steps" role="group">
              <StepCard step={start} {...steps} />
              <Path
                {...steps}
                at={{ node: start.id, port: 'main' }}
                where={`after ${start.name}`}
              />
            </div>
          )
        )}
      </div>
      {wide && step && (
        <aside ref={aside} className="panel inspector-panel" aria-label="Step settings">
          <InspectorHead step={step} onClose={close} />
          {inspector}
        </aside>
      )}
      {!wide && step && (
        <Dialog title={step.name} open onClose={close} tall>
          {inspector}
        </Dialog>
      )}
      {asking?.what === 'add' && (
        <StepLibrary
          where={placeWords(workflow, asking.at)}
          onClose={() => setAsking(undefined)}
          onPick={(kind) => {
            const added = addStep(workflow, asking.at, {
              type: kind.type,
              typeVersion: 1,
              name: kind.name,
              config: kind.config,
            });
            editor.change(() => added.workflow);
            setAsking(undefined);
            setView('steps');
            setSelected(added.id);
          }}
        />
      )}
      {asking?.what === 'rename' && (
        <NameDialog
          title="Rename workflow"
          action="Rename"
          initial={workflow.name}
          onClose={() => setAsking(undefined)}
          onName={(name) => {
            editor.change((wf) => ({ ...wf, name }));
            setAsking(undefined);
          }}
        />
      )}
      {asking?.what === 'delete' && (
        <Dialog
          title={`Delete ${asking.step.name}?`}
          open
          onClose={() => setAsking(undefined)}
          actions={
            <>
              <Button onClick={() => setAsking(undefined)}>Cancel</Button>
              <Button kind="danger" onClick={() => remove(asking.step)}>
                Delete all {asking.also.length + 1}
              </Button>
            </>
          }
        >
          <p>These steps come after it and go with it:</p>
          <ul className="bullets">
            {asking.also.map((s) => (
              <li key={s.id}>{s.name}</li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  );
}

function placeWords(workflow: Workflow, at: Place): string {
  const name = stepOf(workflow, at.node)?.name ?? '';
  const branch = PORT_LABEL[at.port];
  return branch ? `After “${name}”, ${branch.toLowerCase()}.` : `After “${name}”.`;
}
