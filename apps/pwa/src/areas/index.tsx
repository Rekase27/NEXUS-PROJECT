/** The product's areas (Handover §3). An area that isn't built yet says so. */
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { isInstalled, useOffline, type OfflineState } from '../device.js';
import { retry, useSession, type Session } from '../runtime/session.js';
import { useTheme } from '../theme.js';
import {
  Badge,
  Button,
  CapabilityLabel,
  EmptyState,
  Icon,
  Loading,
  Notice,
  Panel,
  Row,
  Segmented,
  type IconName,
} from '../ui/index.js';
import './areas.css';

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

/** Whether this window can save, and what the user can do when it can't. */
function StoreNotice({ session }: { readonly session: Session }) {
  if (session.kind === 'failed')
    return (
      <Notice tone="error" title="NEXUS couldn’t open its data">
        <p>{session.message}</p>
        <Button onClick={retry}>Try again</Button>
      </Notice>
    );
  if (session.kind !== 'open') return null;
  if (session.runtime.role === 'reader')
    return (
      <Notice tone="warning" title="NEXUS is running in another window">
        <p>This window can only look. Close the other one, and this one takes over by itself.</p>
      </Notice>
    );
  const { length } = session.runtime.found;
  if (length === 0) return null;
  return (
    <Notice
      tone="warning"
      title={length === 1 ? 'A run needs your attention' : `${length} runs need your attention`}
    >
      <p>
        NEXUS closed before {length === 1 ? 'it' : 'they'} finished. Everything recorded so far is
        kept, and nothing runs again without your approval.
      </p>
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
            <CapabilityLabel is="planned" />
          </Row>
          <Row title="Run workflows and see what happened">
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

/** The first release's five steps (T3). test/shell.test.ts checks them against the engine's own list. */
export const FIRST_STEPS: readonly {
  readonly type: string;
  readonly icon: IconName;
  readonly name: string;
  readonly does: string;
}[] = [
  {
    type: 'core.manual-trigger',
    icon: 'trigger',
    name: 'Manual Trigger',
    does: 'Starts the workflow when you tap Run.',
  },
  {
    type: 'core.http-request',
    icon: 'http',
    name: 'HTTP Request',
    does: 'Fetches from a web address, or sends to it.',
  },
  {
    type: 'core.condition',
    icon: 'condition',
    name: 'Condition',
    does: 'Checks a value and takes the true or the false branch.',
  },
  {
    type: 'core.transform-json',
    icon: 'transform',
    name: 'Transform/JSON',
    does: 'Reshapes data for the next step.',
  },
  {
    type: 'core.save-file',
    icon: 'file',
    name: 'Save File',
    does: 'Offers the result as a file you can keep.',
  },
];

function Workspace() {
  return (
    <>
      <EmptyState title="Workflows will be built here">
        <CapabilityLabel is="planned" />
        <p>The first ones are made of five kinds of step. This is how one could fit together.</p>
      </EmptyState>
      <ol className="path" aria-label="Example of a workflow">
        {FIRST_STEPS.map((s) => (
          <li key={s.type} className="path-step">
            <span className="path-port">
              <Icon name={s.icon} />
            </span>
            <div>
              <h3 className="path-name">{s.name}</h3>
              <p className="row-detail">{s.does}</p>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function Executions() {
  return (
    <EmptyState title="Every run will be kept here">
      <CapabilityLabel is="planned" />
      <p>
        You’ll see each step’s input, output and timing, and what to do when something went wrong.
      </p>
    </EmptyState>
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
            detail="NEXUS keeps its own files, so that it opens offline, your theme choice, and a store for your workflows and runs. You can’t make any yet, so it is empty. A device check leaves one small test record."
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
  readonly View: () => ReactNode;
}

export const AREAS: readonly Area[] = [
  { id: 'home', name: 'Home', icon: 'home', View: Home },
  { id: 'workspace', name: 'Workspace', icon: 'workspace', View: Workspace },
  { id: 'executions', name: 'Executions', icon: 'executions', View: Executions },
  { id: 'ai', name: 'AI', icon: 'ai', View: Ai },
  { id: 'integrations', name: 'Integrations', icon: 'integrations', View: Integrations },
  { id: 'settings', name: 'Settings', icon: 'settings', View: Settings },
];

const fromHash = (): AreaId => {
  const id = location.hash.replace(/^#\/?/, '');
  return AREAS.find((a) => a.id === id)?.id ?? 'home';
};

/** The open area lives in the address, so Back works and no router is needed. */
export function useArea(): AreaId {
  const [area, setArea] = useState(fromHash);
  useEffect(() => {
    const follow = () => setArea(fromHash());
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  return area;
}
