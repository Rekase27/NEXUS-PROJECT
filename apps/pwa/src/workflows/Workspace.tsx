/** The user's workflows, and the editor for one of them. */
import { useCallback, useEffect, useState } from 'react';
import type { AppRuntime, OwnerRuntime } from '../runtime/runtime.js';
import { useSession } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import { Badge, Button, Dialog, EmptyState, IconButton, Loading, Notice } from '../ui/index.js';
import { Editor } from './Editor.js';
import { copyWorkflow, deleteWorkflow, keepDraft, listEntries, type Entry } from './entries.js';
import { freeName, MAX_NAME, newWorkflow, sampleWorkflow } from './model.js';
import { NameDialog } from './NameDialog.js';

export function Workspace({ item }: { readonly item: string | undefined }) {
  return item ? <Editor key={item} id={item} /> : <Library />;
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function StateBadge({ entry }: { readonly entry: Entry }) {
  if (entry.state === 'saved')
    return (
      <Badge tone="success" icon="check">
        Version {entry.version} saved
      </Badge>
    );
  return entry.state === 'unfinished' ? (
    <Badge tone="neutral" icon="clock">
      Not finished
    </Badge>
  ) : (
    <Badge tone="info" icon="limited">
      {entry.version === undefined ? 'Ready to save' : `Changed since version ${entry.version}`}
    </Badge>
  );
}

type Asking =
  | { readonly what: 'new' }
  | { readonly what: 'actions' | 'rename' | 'delete'; readonly entry: Entry };

const SAMPLE = 'Budget check';

function Library() {
  const session = useSession();
  const runtime = session.kind === 'open' ? session.runtime : undefined;
  const [list, setList] = useState<{ runtime: AppRuntime; entries: Entry[] }>();
  const [asking, setAsking] = useState<Asking>();
  const [error, setError] = useState<string>();

  const load = useCallback(async (from: AppRuntime) => {
    try {
      setList({ runtime: from, entries: await listEntries(from) });
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (!runtime) return;
    const refresh = () => void load(runtime);
    refresh();
    addEventListener('focus', refresh); // Another window may have changed something.
    return () => removeEventListener('focus', refresh);
  }, [runtime, load]);

  const entries = list?.entries;
  const names = entries?.map((e) => e.workflow.name) ?? [];
  const owner = runtime?.role === 'owner' ? runtime : undefined;
  const act = async (work: (owner: OwnerRuntime) => Promise<void>) => {
    if (!owner) return;
    setAsking(undefined);
    setError(undefined);
    try {
      await work(owner);
    } catch (e) {
      setError((e as Error).message);
    }
    await load(owner);
  };
  const create = (workflow: ReturnType<typeof newWorkflow>) =>
    act(async (to) => {
      await keepDraft(to, workflow);
      location.hash = `#/workspace/${workflow.id}`;
    });
  const addSample = () => void create(sampleWorkflow(freeName(SAMPLE, names)));

  return (
    <>
      <StoreNotice session={session} />
      {error && (
        <Notice tone="error" title="That didn’t work">
          <p>{error}</p>
        </Notice>
      )}
      {!entries && session.kind !== 'failed' && <Loading>Opening your workflows</Loading>}
      {entries?.length === 0 && (
        <EmptyState
          title="No workflows yet"
          action={
            owner && (
              <div className="actions">
                <Button kind="primary" icon="add" onClick={() => setAsking({ what: 'new' })}>
                  New workflow
                </Button>
                <Button onClick={addSample}>Start from the sample</Button>
              </div>
            )
          }
        >
          <p>
            A workflow is a list of steps that NEXUS follows for you. The sample checks a budget and
            saves a note. It needs no account and sends nothing.
          </p>
        </EmptyState>
      )}
      {entries && entries.length > 0 && (
        <>
          {owner && (
            <div className="actions">
              <Button kind="primary" icon="add" onClick={() => setAsking({ what: 'new' })}>
                New workflow
              </Button>
              <Button onClick={addSample}>Add the sample</Button>
            </div>
          )}
          <ul className="panel workflows" aria-label="Your workflows">
            {entries.map((entry) => (
              <li key={entry.workflow.id} className="workflow">
                <a href={`#/workspace/${entry.workflow.id}`}>
                  <span className="workflow-name">{entry.workflow.name}</span>
                  <StateBadge entry={entry} />
                  <span className="row-detail">Changed {when.format(new Date(entry.updated))}</span>
                </a>
                {owner && (
                  <IconButton
                    icon="more"
                    label={`More for ${entry.workflow.name}`}
                    aria-haspopup="dialog"
                    onClick={() => setAsking({ what: 'actions', entry })}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {entries && (
        <p className="row-detail">
          This is an early version, so don’t rely on it for anything important. Workflows are kept
          only on this device. To keep a copy elsewhere, export your data in Settings.
        </p>
      )}
      {asking?.what === 'new' && (
        <NameDialog
          title="New workflow"
          action="Create"
          initial={freeName('My workflow', names)}
          onClose={() => setAsking(undefined)}
          onName={(name) => void create(newWorkflow(name))}
        />
      )}
      {asking?.what === 'actions' && (
        <Dialog title={asking.entry.workflow.name} open onClose={() => setAsking(undefined)}>
          <Button onClick={() => setAsking({ what: 'rename', entry: asking.entry })}>Rename</Button>
          <Button
            onClick={() =>
              void act((to) => {
                const { workflow } = asking.entry;
                const copy = `${workflow.name.slice(0, MAX_NAME - 10)} copy`;
                return copyWorkflow(to, workflow, freeName(copy, names));
              })
            }
          >
            Duplicate
          </Button>
          <Button kind="danger" onClick={() => setAsking({ what: 'delete', entry: asking.entry })}>
            Delete
          </Button>
        </Dialog>
      )}
      {asking?.what === 'rename' && (
        <NameDialog
          title="Rename workflow"
          action="Rename"
          initial={asking.entry.workflow.name}
          onClose={() => setAsking(undefined)}
          onName={(name) => void act((to) => keepDraft(to, { ...asking.entry.workflow, name }))}
        />
      )}
      {asking?.what === 'delete' && (
        <Dialog
          title="Delete this workflow?"
          open
          onClose={() => setAsking(undefined)}
          actions={
            <>
              <Button onClick={() => setAsking(undefined)}>Cancel</Button>
              <Button
                kind="danger"
                onClick={() => void act((to) => deleteWorkflow(to, asking.entry.workflow.id))}
              >
                Delete workflow
              </Button>
            </>
          }
        >
          <p>
            “{asking.entry.workflow.name}” and all its saved versions will be gone from this device.
            This can’t be undone.
          </p>
        </Dialog>
      )}
    </>
  );
}
