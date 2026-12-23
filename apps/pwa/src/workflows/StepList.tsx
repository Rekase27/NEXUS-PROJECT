/** The steps of a workflow, as a list with branches: to edit, or to follow a run. */
import type { ReactNode } from 'react';
import { Icon, IconButton } from '../ui/index.js';
import { PORT_LABEL } from './layout.js';
import { childrenAt, isCondition, placeOf, type Place, type Step, type Workflow } from './model.js';
import { kindOf } from './steps.js';

export interface StepsProps {
  readonly workflow: Workflow;
  readonly selected: string | undefined;
  /** What to say about a step, under its name. */
  badge(step: Step): ReactNode;
  select(id: string): void;
  /** Without it, steps can't be added here. */
  readonly add?: ((at: Place) => void) | undefined;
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

function StepCard({ step, badge, selected, select }: StepsProps & { readonly step: Step }) {
  const kind = kindOf(step);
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
        {badge(step)}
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
  const { workflow, add } = props;
  const items: ReactNode[] = [];
  let place: Place | undefined = at;
  let words = where;
  const seen = new Set<string>();
  while (place) {
    const here: Place = place;
    const [next, ...others]: readonly Step[] = childrenAt(workflow, here);
    if (add)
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

export function StepList(props: StepsProps) {
  const start = props.workflow.nodes.find((n) => !placeOf(props.workflow, n.id));
  return (
    start && (
      <div aria-label="Steps" role="group" data-fixed={props.add ? undefined : ''}>
        <StepCard step={start} {...props} />
        <Path {...props} at={{ node: start.id, port: 'main' }} where={`after ${start.name}`} />
      </div>
    )
  );
}
