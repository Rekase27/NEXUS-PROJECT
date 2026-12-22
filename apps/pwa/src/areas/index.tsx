/** The product's areas (Handover §3). An area that isn't built yet says so. */
import { useEffect, useState, type ReactNode } from 'react';
import { isInstalled, useOffline, type OfflineState } from '../device.js';
import { useTheme } from '../theme.js';
import {
  Badge,
  CapabilityLabel,
  EmptyState,
  Icon,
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

function Home() {
  const offline = useOffline();
  const installed = isInstalled();
  return (
    <>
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
      <Panel title="About">
        <ul>
          <Row title="Version">{__APP_VERSION__}</Row>
          <Row
            title="Data on this device"
            detail="This version keeps its own files, so that it opens offline, and your theme choice. Nothing else."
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
