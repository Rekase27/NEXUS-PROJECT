/** The workflow as a picture, to look at. The list of steps says the same and can be edited. */
import { Icon } from '../ui/index.js';
import { BOX, layout } from './layout.js';
import type { Workflow } from './model.js';
import { kindOf } from './steps.js';

const rem = (units: number) => `${units / 16}rem`; // Grows with the user's text size.

export function Diagram({ workflow }: { readonly workflow: Workflow }) {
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
        {boxes.map(({ step, x, y }) => (
          <div
            key={step.id}
            className="diagram-box"
            style={{ left: rem(x), top: rem(y), width: rem(BOX.width), height: rem(BOX.height) }}
          >
            <Icon name={kindOf(step)?.icon ?? 'unavailable'} />
            <span>{step.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
