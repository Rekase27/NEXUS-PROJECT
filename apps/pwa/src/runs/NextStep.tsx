/**
 * What the user can do about this run now: recovery in plain words (execution
 * spec §11.2). It says what is known, what isn't, and what would happen next,
 * and nothing runs again without a tap here.
 */
import { useState, type ReactNode } from 'react';
import type { OperationView } from '@nexus/engine';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { Button, Dialog, Notice, TextArea, TextField } from '../ui/index.js';
import { stepOf } from '../workflows/model.js';
import {
  answerOutput,
  explainError,
  GOING,
  planWords,
  uncertainOps,
  type RunDetail,
} from './model.js';

const list = (names: readonly string[]) => names.map((n) => `“${n}”`).join(', ');

function Plan({ run }: { readonly run: RunDetail }) {
  const { kept, again, next } = planWords(run);
  return (
    <ul className="bullets">
      {kept.length > 0 && <li>Already done, and not repeated: {list(kept)}</li>}
      {again.length > 0 && <li>Starts over, because it had no effect: {list(again)}</li>}
      {next.length > 0 && <li>Comes after that, where the workflow leads: {list(next)}</li>}
    </ul>
  );
}

const target = (op: OperationView) => {
  const { method, url } = op.intent as { method?: string; url?: string };
  return `${method ?? 'A request'} to ${url ?? 'a service'}`;
};

export function NextStep({
  run,
  runtime,
}: {
  readonly run: RunDetail;
  readonly runtime: OwnerRuntime;
}) {
  const { runs } = runtime;
  const { view } = run;
  const id = view.runId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [asking, setAsking] = useState<{ what: 'answer' | 'again'; op: OperationView }>();
  const [answer, setAnswer] = useState({ status: '200', body: '' });

  const act = (work: () => Promise<unknown>) => async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await work();
      setAsking(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const failed = error && (
    <p role="alert" data-tone="error">
      {error}
    </p>
  );
  const button = (text: string, work: () => Promise<unknown>, kind?: 'primary' | 'secondary') => (
    <Button kind={kind ?? 'secondary'} disabled={busy} onClick={() => void act(work)()}>
      {text}
    </Button>
  );
  const notice = (
    tone: 'info' | 'warning' | 'error',
    title: string,
    body: ReactNode,
    actions?: ReactNode,
  ) => (
    <Notice tone={tone} title={title}>
      {body}
      {!asking && failed}
      {actions && <div className="actions">{actions}</div>}
    </Notice>
  );
  const dontContinue = button('Don’t continue', () => runs.cancel(id));

  if (runs.active === id || GOING.has(view.state)) {
    if (runs.active !== id)
      return notice(
        'error',
        'This run stopped',
        <p>{runs.trouble(id) ?? 'NEXUS stopped working on it.'}</p>,
        button('Look at it again', () => runs.engine.startup()),
      );
    return view.cancelRequested
      ? notice(
          'info',
          'Stopping',
          <p>The step that is under way may still finish. No other step starts.</p>,
        )
      : notice(
          'info',
          'Keep NEXUS open while it runs',
          <p>If you leave, the run pauses before its next step and waits for you.</p>,
          button('Cancel run', () => runs.cancel(id)),
        );
  }

  switch (view.state) {
    case 'queued':
      return notice(
        'info',
        'It hasn’t started',
        <p>{runs.trouble(id) ?? 'NEXUS closed before the first step. Nothing has run yet.'}</p>,
        <>
          {button('Start now', () => runs.start(id), 'primary')}
          {button('Cancel run', () => runs.cancel(id))}
        </>,
      );
    case 'interrupted':
      return notice(
        'warning',
        'NEXUS stopped during this run',
        <>
          {runs.trouble(id) && <p>{runs.trouble(id)}</p>}
          <p>
            Everything recorded so far is kept, and nothing has been repeated. NEXUS can check what
            is known before you decide.
          </p>
        </>,
        button('Check the run', () => runs.inspect(id), 'primary'),
      );
    case 'on_hold':
      return view.cancelRequested
        ? notice(
            'info',
            'You cancelled this run',
            <p>Every action is settled, so it can be closed now.</p>,
            button('Finish cancelling', () => runs.cancel(id), 'primary'),
          )
        : notice(
            'warning',
            'This run is paused',
            <p>{view.reason}</p>,
            <>
              {button('Check the run', () => runs.inspect(id), 'primary')}
              {dontContinue}
            </>,
          );
    case 'awaiting_approval': {
      const planId = view.plan?.planId ?? '';
      return notice(
        'info',
        'It can continue',
        <>
          <p>If you continue:</p>
          <Plan run={run} />
        </>,
        <>
          {button('Continue the run', () => runs.approve(id, planId), 'primary')}
          {dontContinue}
        </>,
      );
    }
    case 'needs_attention': {
      const [op] = uncertainOps(view);
      const step = op && stepOf(run.workflow, op.nodeId)?.name;
      const close = button('Close the run', () => runs.resolve(id, { decision: 'fail_run' }));
      if (!op) return notice('warning', 'This run can’t continue', <p>{view.reason}</p>, close);
      return (
        <>
          {notice(
            'warning',
            `Did “${step}” happen?`,
            <>
              {op.kind === 'http' ? (
                <>
                  <p className="any-text">{target(op)}</p>
                  <p>
                    NEXUS sent this but never got an answer, so it can’t tell. Look in the service
                    itself, then answer here. NEXUS won’t send it again unless you say it didn’t
                    happen.
                  </p>
                </>
              ) : (
                <p>
                  NEXUS can’t tell whether the file was made. If you say it wasn’t, the step makes
                  it again.
                </p>
              )}
            </>,
            <>
              {op.kind === 'http' && (
                <Button disabled={busy} onClick={() => setAsking({ what: 'answer', op })}>
                  It happened
                </Button>
              )}
              <Button disabled={busy} onClick={() => setAsking({ what: 'again', op })}>
                It didn’t happen
              </Button>
              {close}
            </>,
          )}
          {asking?.what === 'answer' && (
            <Dialog
              title="It happened"
              open
              onClose={() => setAsking(undefined)}
              actions={button(
                'Record this',
                () => {
                  if (!/^[1-5]\d\d$/.test(answer.status))
                    throw new Error('The status is a number from 100 to 599. 200 means it worked.');
                  return runs.resolve(id, {
                    opId: asking.op.opId,
                    decision: 'applied',
                    output: answerOutput(answer.status, answer.body),
                  });
                },
                'primary',
              )}
            >
              <p>
                Later steps may use what the service answered. Fill in what you know, or leave it as
                it is.
              </p>
              <TextField
                label="Status"
                hint="200 means it worked."
                inputMode="numeric"
                value={answer.status}
                onChange={(e) => setAnswer({ ...answer, status: e.target.value })}
              />
              <TextArea
                label="Answer (optional)"
                value={answer.body}
                onChange={(e) => setAnswer({ ...answer, body: e.target.value })}
              />
              {failed}
            </Dialog>
          )}
          {asking?.what === 'again' && (
            <Dialog
              title="Are you sure it didn’t happen?"
              open
              onClose={() => setAsking(undefined)}
              actions={
                <>
                  <Button onClick={() => setAsking(undefined)}>Go back</Button>
                  {button(
                    'It didn’t happen',
                    () => runs.resolve(id, { opId: asking.op.opId, decision: 'not_applied' }),
                    'primary',
                  )}
                </>
              }
            >
              <p>
                {view.cancelRequested
                  ? 'You cancelled this run, so it is then closed. Nothing is sent again.'
                  : `If you then continue the run, “${step}” is done again. If it did happen after all, it will have happened twice.`}
              </p>
              {failed}
            </Dialog>
          )}
        </>
      );
    }
    case 'failed': {
      const why = view.error && explainError(view.error);
      const where = Object.entries(run.steps).find(([, s]) => s.state === 'failed' && s.error);
      const name = where && stepOf(run.workflow, where[0])?.name;
      return notice(
        'error',
        why && name ? `“${name}” failed` : 'This run failed',
        why ? (
          <>
            <p>{why.text}</p>
            {why.hint && <p>{why.hint}</p>}
          </>
        ) : (
          <>
            <p>{view.reason}</p>
            {view.problems?.map((p) => (
              <p key={`${p.path} ${p.code}`}>{p.message}</p>
            ))}
          </>
        ),
      );
    }
    case 'succeeded':
      return view.handledErrors
        ? notice(
            'warning',
            'It finished, but a step failed on the way',
            <p>
              The workflow has steps for that case, and they ran. The failed step is marked below.
            </p>,
          )
        : null;
    default:
      return null;
  }
}
