import { useStored } from '../runs/history.js';
import type { AppRuntime, OwnerRuntime } from '../runtime/runtime.js';
import { Notice } from '../ui/index.js';
import { ExportButton } from './ExportButton.js';

const readHealth = (runtime: AppRuntime) => runtime.store.health();

/** Storage is full or nearly: nothing new starts, nothing is deleted, and the user decides (D-073). */
export function FullNotice({ runtime }: { readonly runtime: OwnerRuntime }) {
  const { value: health } = useStored(runtime, readHealth);
  if (!health || health.ok) return null;
  return (
    <Notice tone="warning" title="NEXUS is running out of space">
      <p>
        No new run starts until there is room, and nothing was deleted. Export a copy to iCloud
        Drive or another place you use. Then delete old runs, or free space on this device.
      </p>
      <div className="actions">
        <ExportButton runtime={runtime}>Export</ExportButton>
      </div>
      <a className="back" href="#/executions">
        See your runs
      </a>
    </Notice>
  );
}
