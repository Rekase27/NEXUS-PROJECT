/** The product's areas (Handover §3). An area that isn't built yet says so. */
import { lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import { isInstalled, useOffline, type OfflineState } from '../device.js';
import { Executions } from '../runs/Executions.js';
import { useRuns } from '../runs/history.js';
import { useSession, type Session } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import { useTheme } from '../theme.js';
import { Workspace } from '../workflows/Workspace.js';
import {
  Badge,
  CapabilityLabel,
  EmptyState,
  Loading,
  Notice,
  Panel,
  Row,
  Segmented,
  type IconName,
} from '../ui/index.js';

export type AreaId = 'home' | 'workspace' | 'executions' | 'ai' | 'integrations' | 'settings';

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
function WaitingNotice({ session }: { readonly session: Session }) {
  const { value: runs = [] } = useRuns(session.kind === 'open' ? session.runtime : undefined);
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

function Home() {
  const session = useSession();
  const offline = useOffline();
  const installed = isInstalled();
  return (
    <>
      <StoreNotice session={session} />
      <WaitingNotice session={session} />
      {!installed && (
        <Notice tone="info" title="Add NEXUS to your Home Screen">
          <p>
            In Safari, tap Share, then Add to Home Screen, and open NEXUS from there. The installed
            app keeps its data separately from this tab.
          </p>
        </Notice>
      )}
      <Panel title="This device">
        <ul>
          <Row title="On the Home Screen">
            {installed ? (
              <Badge tone="success" icon="check">
                Installed
              </Badge>
            ) : (
              <Badge tone="neutral" icon="clock">
                Not yet
              </Badge>
            )}
          </Row>
          <Row title="Opens without internet">{OFFLINE[offline]}</Row>
          <Row title="Saves on this device">
            <StoreBadge session={session} />
          </Row>
          {session.kind === 'open' && session.runtime.role === 'owner' && (
            <Row
              title="Kept when space runs low"
              {...(session.runtime.persistent
                ? {}
                : { detail: 'The browser may clear NEXUS’s data to make room.' })}
            >
              {session.runtime.persistent ? (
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
        </ul>
      </Panel>
      <Panel title="What NEXUS can do so far">
        <ul>
          <Row title="Install and open offline" detail="On iPad and iPhone">
            <CapabilityLabel is="available" />
          </Row>
          <Row title="Build workflows" detail="Step by step, by touch or keyboard">
            <CapabilityLabel is="available" />
          </Row>
          <Row title="Run workflows and see what happened" detail="While NEXUS is open">
            <CapabilityLabel is="available" />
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

function Ai() {
  return (
    <EmptyState title="AI isn’t part of NEXUS yet">
      <CapabilityLabel is="planned" />
      <p>
        You’ll connect your own AI provider. It will explain and suggest; it will never run or
        change a workflow without your approval. Workflows won’t need it to run.
      </p>
    </EmptyState>
  );
}

function Integrations() {
  return (
    <EmptyState title="Connections to other services come later">
      <CapabilityLabel is="planned" />
      <p>
        Workflows start with web addresses that need no password or key and that allow requests from
        a browser app.
      </p>
    </EmptyState>
  );
}

const DeviceCheck = lazy(() => import('../check/DeviceCheck.js'));

function Settings() {
  const [theme, setTheme] = useTheme();
  const offline = useOffline();
  return (
    <>
      {offline === 'update-waiting' && (
        <Notice tone="info" title="A new version is ready">
          <p>Close NEXUS completely and open it again to use it.</p>
        </Notice>
      )}
      <Panel title="Appearance">
        <div className="panel-body">
          <Segmented
            label="Theme"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'system', label: 'Automatic' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </div>
      </Panel>
      <Panel title="Keyboard">
        <ul>
          <Row title="Go to an area">Option 1 to 6</Row>
          <Row title="Undo, in a workflow">Command Z</Row>
          <Row title="Redo">Shift Command Z</Row>
        </ul>
      </Panel>
      <Panel title="Device check">
        <Suspense
          fallback={
            <div className="panel-body">
              <Loading>Opening</Loading>
            </div>
          }
        >
          <DeviceCheck />
        </Suspense>
      </Panel>
      <Panel title="About">
        <ul>
          <Row title="Version">{__APP_VERSION__}</Row>
          <Row
            title="Data on this device"
            detail="NEXUS keeps its own files, so that it opens offline, your theme choice, your workflows and your runs. They stay on this device: the only things sent anywhere are the requests in workflows you run. There is no backup yet. A device check leaves one small test record."
          />
        </ul>
      </Panel>
    </>
  );
}

export interface Area {
  readonly id: AreaId;
  readonly name: string;
  readonly icon: IconName;
  /** `item` is what the address names inside the area, such as one workflow. */
  readonly View: (props: { readonly item: string | undefined }) => ReactNode;
  /** Shows its own heading for an item. */
  readonly ownTitle?: true;
}

export const AREAS: readonly Area[] = [
  { id: 'home', name: 'Home', icon: 'home', View: Home },
  { id: 'workspace', name: 'Workspace', icon: 'workspace', View: Workspace, ownTitle: true },
  { id: 'executions', name: 'Executions', icon: 'executions', View: Executions, ownTitle: true },
  { id: 'ai', name: 'AI', icon: 'ai', View: Ai },
  { id: 'integrations', name: 'Integrations', icon: 'integrations', View: Integrations },
  { id: 'settings', name: 'Settings', icon: 'settings', View: Settings },
];

export interface Route {
  readonly area: Area;
  readonly item: string | undefined;
}

/** `#/workspace/wf_…` is an item in an area. */
function parse(hash: string): Route {
  const [id, item] = hash.replace(/^#\/?/, '').split('/');
  const area = AREAS.find((a) => a.id === id);
  return { area: area ?? (AREAS[0] as Area), item: area && item ? item : undefined };
}

const onHash = (listener: () => void) => {
  addEventListener('hashchange', listener);
  return () => removeEventListener('hashchange', listener);
};

/** The open page lives in the address, so Back works and no router is needed. */
export function useRoute(): Route {
  return parse(useSyncExternalStore(onHash, () => location.hash));
}
