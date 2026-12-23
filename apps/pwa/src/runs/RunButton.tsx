/** Run, with a look at what the workflow does before its first run (connector spec §11). */
import { useRef, useState, type ReactNode } from 'react';
import { effectKey, type RunReview } from '@nexus/data';
import { useSession } from '../runtime/session.js';
import { Badge, Button, Dialog } from '../ui/index.js';
import { stepOf, type Workflow } from '../workflows/model.js';

interface Line {
  readonly key: string;
  readonly text: string;
}

/** What it does outside NEXUS, one line each. */
function lines(workflow: Workflow, { review }: RunReview): Line[] {
  const name = (id: string) => `“${stepOf(workflow, id)?.name ?? id}”`;
  return [
    ...review.hosts.map((h) => ({ key: `host:${h}`, text: `Contacts ${h}` })),
    ...review.hostsDecidedAtRunTime.map((id) => ({
      key: 'host:*',
      text: `${name(id)} contacts an address that is worked out while it runs`,
    })),
    ...review.effects.map((e) => ({
      key: effectKey(e),
      text:
        e.effect === 'external'
          ? `${name(e.nodeId)} sends to ${e.host ?? 'that address'}, and can change something there`
          : `${name(e.nodeId)} makes a file, which you can then save`,
    })),
  ];
}

export function RunButton({
  workflow,
  kind = 'secondary',
  children,
}: {
  /** A saved version. Only those run. */
  readonly workflow: Workflow;
  readonly kind?: 'primary' | 'secondary';
  readonly children: ReactNode;
}) {
  const session = useSession();
  const [review, setReview] = useState<RunReview>();
  const [error, setError] = useState<string>();
  /** One ID for each press of Run, so a second tap can't make a second run (D-075, OQ-9). */
  const press = useRef<string | undefined>(undefined);
  if (session.kind !== 'open' || session.runtime.role !== 'owner') return null;
  const { data, runs } = session.runtime;
  const { id, version } = workflow;

  const attempt = async (work: (submissionId: string) => Promise<void>) => {
    if (press.current) return;
    const submissionId = crypto.randomUUID();
    press.current = submissionId;
    try {
      await work(submissionId);
    } catch (e) {
      setReview(undefined);
      setError((e as Error).message);
    } finally {
      press.current = undefined;
    }
  };
  const begin = async (submissionId: string) => {
    location.hash = `#/executions/${await runs.begin(id, version, submissionId)}`;
  };
  const run = () =>
    attempt(async (submissionId) => {
      const now = await data.reviewRun(id, version);
      if (now.needed) setReview(now);
      else await begin(submissionId);
    });
  const agree = () =>
    attempt(async (submissionId) => {
      await data.confirmFirstRun(id, version);
      setReview(undefined);
      await begin(submissionId);
    });

  const does = review ? lines(workflow, review) : [];
  return (
    <>
      <Button kind={kind} icon="trigger" onClick={() => void run()}>
        {children}
      </Button>
      {review && (
        <Dialog
          title={review.first ? 'Before the first run' : 'This version does something new'}
          open
          onClose={() => setReview(undefined)}
          actions={
            <>
              <Button onClick={() => setReview(undefined)}>Cancel</Button>
              <Button kind="primary" onClick={() => void agree()}>
                Agree and run
              </Button>
            </>
          }
        >
          {does.length === 0 ? (
            <p>“{workflow.name}” only works with its own data. It contacts nothing.</p>
          ) : (
            <>
              <p>Outside NEXUS, “{workflow.name}”:</p>
              <ul className="review">
                {does.map(({ key, text }) => (
                  <li key={text}>
                    {text}
                    {!review.first && review.added.includes(key) && (
                      <Badge tone="info" icon="add">
                        New
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
              {review.review.effects.some((e) => e.effect === 'external') && (
                <p>What a service does with a request can’t always be undone.</p>
              )}
            </>
          )}
          <p className="row-detail">
            NEXUS asks again only if a later version does something you haven’t agreed to.
          </p>
        </Dialog>
      )}
      {error && (
        <Dialog title="It didn’t start" open onClose={() => setError(undefined)}>
          <p>{error}</p>
        </Dialog>
      )}
    </>
  );
}
