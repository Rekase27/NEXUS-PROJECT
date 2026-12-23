/** The workflow as a picture, to look at. The list of steps says the same and can be edited. */
import { Icon, type IconName, type Tone } from '../ui/index.js';
import { BOX, layout } from './layout.js';
import type { Step, Workflow } from './model.js';
import { kindOf } from './steps.js';

const rem = (units: number) => `${units / 16}rem`; // Grows with the user's text size.

/** `run` shows how each step went, and lets the user pick one. */
export function Diagram({
  workflow,
  run,
}: {
  readonly workflow: Workflow;
  readonly run?: {
    readonly selected: string | undefined;
    mark(step: Step): { readonly tone: Tone; readonly icon: IconName; readonly text: string };
    select(id: string): void;
  };
}) {
  const { boxes, lines, width, height } = layout(workflow);
  return (
    <div
      className="diagram"
      role="region"
      aria-label="Diagram. The list of steps has the same content."
      tabIndex={0}
    >
      <div className="diagram-inner" style={{ width: rem(width), height: rem(height) }}>
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {lines.map(({ from, to }) => {
            const [x1, y1] = [from.x + BOX.width / 2, from.y + BOX.height];
            const [x2, y2] = [to.x + BOX.width / 2, to.y];
            const mid = (y1 + y2) / 2;
            return <path key={to.step.id} d={`M${x1} ${y1}V${mid}H${x2}V${y2}`} />;
          })}
        </svg>
        {lines.map(
          ({ to, label }) =>
            label && (
              <span
                key={to.step.id}
                className="diagram-label"
                style={{ left: rem(to.x + BOX.width / 2), top: rem(to.y - BOX.down / 4) }}
              >
                {label}
              </span>
            ),
        )}
        {boxes.map(({ step, x, y }) => {
          const style = {
            left: rem(x),
            top: rem(y),
            width: rem(BOX.width),
            height: rem(BOX.height),
          };
          if (!run)
            return (
              <div key={step.id} className="diagram-box" style={style}>
                <Icon name={kindOf(step)?.icon ?? 'unavailable'} />
                <span>{step.name}</span>
              </div>
            );
          const { tone, icon, text } = run.mark(step);
          return (
            <button
              key={step.id}
              type="button"
              className="diagram-box"
              style={style}
              data-step={step.id}
              aria-current={run.selected === step.id ? 'true' : undefined}
              onClick={() => run.select(step.id)}
            >
              <i className="diagram-mark" data-tone={tone}>
                <Icon name={icon} />
              </i>
              <span>{step.name}</span>
              <span className="visually-hidden">{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
