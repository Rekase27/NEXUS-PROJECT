/** Home: what needs the user, what to do first, the last runs, and how safe the data is. */
import type { ReactNode } from 'react';
import { ExportButton } from '../data/ExportButton.js';
import { useDataStatus, type DataStatus } from '../data/status.js';
import { count, size } from '../data/words.js';
import { isInstalled, useOffline, type OfflineState } from '../device.js';
import { RunLinks } from '../runs/Executions.js';
import { useRuns, type RunSummary } from '../runs/history.js';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { useSession, type Session } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import { Badge, Button, CapabilityLabel, Notice, Panel, Row } from '../ui/index.js';
import '../workflows/workflows.css';

const OFFLINE: Record<OfflineState, ReactNode> = {
  preparing: (
    <Badge tone="neutral" icon="clock">
      Getting ready
    </Badge>
  ),
  ready: (
    <Badge tone="success" icon="check">
      Ready
    </Badge>
  ),
  'update-waiting': (
    <Badge tone="info" icon="check">
      Ready
    </Badge>
  ),
  unavailable: (
    <Badge tone="warning" icon="warning">
      Not available here
    </Badge>
  ),
};

/** Runs that wait for the user, wherever they stopped. */
function WaitingNotice({ runs }: { readonly runs: readonly RunSummary[] }) {
  const waiting = runs.filter((r) => r.waiting);
  if (waiting.length === 0) return null;
  return (
    <Notice
      tone="warning"
      title={
        waiting.length === 1
          ? 'A run is waiting for you'
          : `${waiting.length} runs are waiting for you`
      }
    >
      <p>Everything recorded so far is kept, and nothing runs again without your approval.</p>
      <a
        className="back"
        href={waiting.length === 1 ? `#/executions/${waiting[0]?.runId}` : '#/executions'}
      >
        See what happened
      </a>
    </Notice>
  );
}

function StoreBadge({ session }: { readonly session: Session }) {
  if (session.kind === 'failed')
    return (
      <Badge tone="error" icon="error">
        Not working
      </Badge>
    );
  if (session.kind !== 'open')
    return (
      <Badge tone="neutral" icon="clock">
        Getting ready
      </Badge>
    );
  return session.runtime.role === 'owner' ? (
    <Badge tone="success" icon="check">
      Ready
    </Badge>
  ) : (
    <Badge tone="warning" icon="limited">
      Read only
    </Badge>
  );
}

/** How NEXUS was opened, and whether the data here is safe from being cleared. */
function KeepingNotice({
  installed,
  status,
  owner,
}: {
  readonly installed: boolean;
  readonly status: DataStatus;
  readonly owner: OwnerRuntime;
}) {
  if (!installed)
    return (
      <Notice tone="warning" title="This is a browser tab, not the installed app">
        <p>
          Data in this tab is separate from the app on your Home Screen, and the browser may clear
          it.{' '}
          {status.workflows > 0
            ? 'To move your workflows, export them here and import them in the app.'
            : 'Install NEXUS before you build anything you want to keep.'}
        </p>
        <p>In Safari, tap Share, then Add to Home Screen, and open NEXUS from there.</p>
      </Notice>
    );
  if (status.persistent) return null;
  return (
    <Notice tone="warning" title="This device may clear NEXUS’s data">
      <p>
        It hasn’t agreed to keep the data when space runs low. Export now and then, so that you have
        a copy.
      </p>
      <Button
        onClick={() =>
          void navigator.storage
            .persist()
            .catch(() => false)
            .then(() => owner.runs.changes.emit(''))
        }
      >
        Ask again
      </Button>
    </Notice>
  );
}

function ExportReminder({
  status,
  owner,
}: {
  readonly status: DataStatus;
  readonly owner: OwnerRuntime;
}) {
  if (!status.exported?.due) return null;
  const { last, unexported } = status.exported;
  return (
    <Notice tone="info" title={last ? 'Time for a new export' : 'Keep a copy of your workflows'}>
      <p>
        {last
          ? `${count(unexported, 'workflow version')} since your last export ${unexported === 1 ? 'is' : 'are'} only on this device.`
          : 'They are only on this device. If it is lost, or the app is removed, so are they.'}
      </p>
      <div className="actions">
        <ExportButton runtime={owner}>Export</ExportButton>
        <Button
          kind="quiet"
          onClick={() =>
            void owner.data.remindLater().then(
              () => owner.runs.changes.emit(''),
              () => undefined, // It simply asks again.
            )
          }
        >
          Not now
        </Button>
      </div>
    </Notice>
  );
}

const done = (
  <Badge tone="success" icon="check">
    Done
  </Badge>
);
const todo = (
  <Badge tone="neutral" icon="clock">
    To do
  </Badge>
);

/** Shown until the first run. */
function GettingStarted({
  installed,
  status,
}: {
  readonly installed: boolean;
  readonly status: DataStatus;
}) {
  return (
    <Panel title="Get started">
      <ul>
        <Row
          title="1. Install NEXUS"
          detail={installed ? undefined : 'Share, then Add to Home Screen, in Safari.'}
        >
          {installed ? done : todo}
        </Row>
        <Row
          title="2. Make your first workflow"
          detail="The sample needs no account and sends nothing."
        >
          {status.workflows > 0 ? done : todo}
        </Row>
        <Row title="3. Run it" detail="Save a version, then tap Run.">
          {todo}
        </Row>
      </ul>
      <div className="panel-body">
        <a className="back" href="#/workspace">
          {status.workflows > 0 ? 'Go to your workflows' : 'Make a workflow'}
        </a>
      </div>
    </Panel>
  );
}

const RECENT = 3;

export function Home() {
  const session = useSession();
  const offline = useOffline();
  const installed = isInstalled();
  const runtime = session.kind === 'open' ? session.runtime : undefined;
  const owner = runtime?.role === 'owner' ? runtime : undefined;
  const { value: status } = useDataStatus(runtime);
  const { value: runs } = useRuns(runtime);
  const recent = runs?.filter((r) => !r.waiting).slice(0, RECENT) ?? [];
  return (
    <>
      <StoreNotice session={session} />
      {runs && <WaitingNotice runs={runs} />}
      {owner && status && <KeepingNotice installed={installed} status={status} owner={owner} />}
      {owner && status && <ExportReminder status={status} owner={owner} />}
      {owner && status && runs?.length === 0 && (
        <GettingStarted installed={installed} status={status} />
      )}
      {recent.length > 0 && (
        <section className="run-group">
          <h2>Recent runs</h2>
          <RunLinks label="Recent runs" runs={recent} />
          <a className="back" href="#/executions">
            See all runs
          </a>
        </section>
      )}
      <Panel title="This device">
        <ul>
          <Row title="Opens without internet">{OFFLINE[offline]}</Row>
          <Row title="Saves on this device">
            <StoreBadge session={session} />
          </Row>
          {status && (
            <Row title="Kept when space runs low">
              {status.persistent ? (
                <Badge tone="success" icon="check">
                  Yes
                </Badge>
              ) : (
                <Badge tone="warning" icon="limited">
                  Not promised
                </Badge>
              )}
            </Row>
          )}
          {status?.usedBytes !== undefined && (
            <Row title="Space used">
              {status.health.ok ? (
                size(status.usedBytes)
              ) : (
                <Badge tone="warning" icon="warning">
                  {size(status.usedBytes)}, nearly full
                </Badge>
              )}
            </Row>
          )}
        </ul>
      </Panel>
      <Panel title="What NEXUS can do so far">
        <ul>
          <Row title="Build and run workflows" detail="While NEXUS is open, also without internet">
            <CapabilityLabel is="available" />
          </Row>
          <Row title="Export and import" detail="One file, which isn’t encrypted">
            <CapabilityLabel is="available" />
          </Row>
          <Row title="Encrypted backup">
            <CapabilityLabel is="planned" />
          </Row>
          <Row
            title="Run while the app is closed"
            detail="iPadOS and iOS stop apps that aren’t open. It will need a computer or server of your own."
          >
            <CapabilityLabel is="limited" />
          </Row>
        </ul>
      </Panel>
    </>
  );
}
