/** The product's areas (Handover §3). An area that isn't built yet says so. */
import { lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import { YourData } from '../data/YourData.js';
import { useOffline } from '../device.js';
import { Executions } from '../runs/Executions.js';
import { useSession } from '../runtime/session.js';
import { useTheme } from '../theme.js';
import { Workspace } from '../workflows/Workspace.js';
import {
  CapabilityLabel,
  EmptyState,
  Loading,
  Notice,
  Panel,
  Row,
  Segmented,
  type IconName,
} from '../ui/index.js';
import { Home } from './Home.js';

export type AreaId = 'home' | 'workspace' | 'executions' | 'ai' | 'integrations' | 'settings';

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
  const session = useSession();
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
      <YourData session={session} />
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
            detail="NEXUS keeps its own files, so that it opens offline, your theme choice, your workflows and your runs. They stay on this device, except copies you export and the requests in workflows you run. A device check leaves one small test record."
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
