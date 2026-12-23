/** What one step got, gave and took. Everything here is shown as text (security spec §9). */
import { Badge } from '../ui/index.js';
import type { Step } from '../workflows/model.js';
import { duration, explainError, stepMark, valueText, type RunDetail } from './model.js';
import type { JsonValue } from '@nexus/engine';

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

function Value({
  title,
  value,
  open = false,
}: {
  readonly title: string;
  readonly value: JsonValue;
  readonly open?: boolean;
}) {
  const { text, cut } = valueText(value);
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">
        {text === '' ? (
          <p className="row-detail">An empty text.</p>
        ) : (
          <pre className="value" tabIndex={0} aria-label={title}>
            {text}
          </pre>
        )}
        {cut && <p className="row-detail">Only the beginning is shown. All of it is kept.</p>}
      </div>
    </details>
  );
}

export function StepDetails({ run, step }: { readonly run: RunDetail; readonly step: Step }) {
  const did = run.steps[step.id];
  const { tone, icon, text } = stepMark(run, step.id);
  const error = did?.error && explainError(did.error);
  const ops = Object.values(run.view.ops).filter((op) => op.nodeId === step.id);
  return (
    <div className="inspector">
      <div className="step-facts">
        <Badge tone={tone} icon={icon}>
          {text}
        </Badge>
        {did?.started !== undefined && (
          <p className="row-detail">
            Started at {clock.format(did.started)}
            {did.ended !== undefined && `, took ${duration(did.ended - did.started)}`}
            {did.tries > 1 && `, on try ${did.tries}`}
          </p>
        )}
        {did?.state === 'skipped' && (
          <p>The workflow took another branch, so this step wasn’t needed.</p>
        )}
        {error && (
          <>
            <p>{error.text}</p>
            {error.hint && <p>{error.hint}</p>}
          </>
        )}
      </div>
      {did?.output !== undefined && <Value title="What it gave" value={did.output} open />}
      {did?.input !== undefined && <Value title="What it got" value={did.input} />}
      {(did?.error ?? ops.length > 0) && (
        <Value
          title="Technical details"
          value={
            JSON.parse(
              JSON.stringify({
                ...(did?.error ? { error: did.error } : {}),
                ...(ops.length ? { operations: ops } : {}),
              }),
            ) as JsonValue
          }
        />
      )}
    </div>
  );
}
