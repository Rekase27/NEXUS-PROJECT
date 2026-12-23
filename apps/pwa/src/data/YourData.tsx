/** Settings: what is kept, how long, and copies of it. */
import { useState } from 'react';
import type { Retention, RetentionCategory } from '@nexus/data';
import { useStored } from '../runs/history.js';
import type { AppRuntime, OwnerRuntime } from '../runtime/runtime.js';
import type { Session } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import { Button, Dialog, Loading, Panel, Row, SelectField } from '../ui/index.js';
import { ExportButton } from './ExportButton.js';
import { ImportButton } from './ImportButton.js';
import { useDataStatus } from './status.js';
import { count, size } from './words.js';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function YourData({ session }: { readonly session: Session }) {
  const runtime = session.kind === 'open' ? session.runtime : undefined;
  const { value: status } = useDataStatus(runtime);
  const owner = runtime?.role === 'owner' ? runtime : undefined;
  return (
    <>
      <StoreNotice session={session} />
      <Panel title="Your data">
        {!status && session.kind !== 'failed' && (
          <div className="panel-body">
            <Loading>Looking</Loading>
          </div>
        )}
        {status && (
          <ul>
            <Row
              title="On this device"
              detail="Only here. The requests in workflows you run are all that NEXUS sends."
            >
              {count(status.workflows, 'workflow')}, {count(status.runs, 'run')}
            </Row>
            {status.usedBytes !== undefined && (
              <Row title="Space used" detail="With NEXUS’s own files, by the browser’s estimate">
                {size(status.usedBytes)}
              </Row>
            )}
            {owner && (
              <Row title="Last export">
                {status.exported?.last ? when.format(Date.parse(status.exported.last)) : 'None yet'}
              </Row>
            )}
          </ul>
        )}
        {owner && (
          <div className="panel-body">
            <div className="actions">
              <ExportButton runtime={owner}>Export</ExportButton>
              <ImportButton runtime={owner} />
            </div>
            <Keep runtime={owner} category="history" label="Keep runs" />
            <Keep runtime={owner} category="diagnostics" label="Keep diagnostic records" />
          </div>
        )}
      </Panel>
    </>
  );
}

const CHOICES = [
  { value: 'forever', label: 'Until I delete them' },
  { value: '365', label: 'For a year' },
  { value: '90', label: 'For 90 days' },
  { value: '30', label: 'For 30 days' },
  { value: '7', label: 'For 7 days' },
];
const toValue = (r: Retention) => (r === 'forever' ? r : String(r.days));
const fromValue = (v: string): Retention => (v === 'forever' ? v : { days: Number(v) });
const readRetention = (runtime: AppRuntime) =>
  runtime.role === 'owner' ? runtime.data.retention() : Promise.resolve(undefined);

/** How long one kind of record is kept (database spec §10). Everything, unless the user says otherwise. */
function Keep({
  runtime,
  category,
  label,
}: {
  readonly runtime: OwnerRuntime;
  readonly category: RetentionCategory;
  readonly label: string;
}) {
  const { value: retention } = useStored(runtime, readRetention);
  const [asking, setAsking] = useState<{ value: string; runs: number }>();
  const [error, setError] = useState<string>();
  if (!retention) return null;
  const now = toValue(retention[category]);
  const attempt = async (work: () => Promise<void>) => {
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const set = (value: string, agreed: boolean) =>
    attempt(async () => {
      const result = await runtime.data.setRetention(
        category,
        fromValue(value),
        agreed ? { copyMade: true } : {},
      );
      if (!result.ok && result.needsCopy) {
        const days = Number(value);
        const { runs } =
          category === 'history' ? await runtime.data.previewRetention(days) : { runs: 0 };
        setAsking({ value, runs });
        return;
      }
      setAsking(undefined);
      if (!result.ok) throw new Error(result.message);
      await runtime.data.applyRetention();
      runtime.runs.changes.emit('');
    });
  const chosen = CHOICES.find((c) => c.value === asking?.value)?.label.toLowerCase();
  const close = () => setAsking(undefined);
  return (
    <>
      <SelectField
        label={label}
        value={now}
        onChange={(e) => void set(e.target.value, false)}
        {...(category === 'diagnostics'
          ? {
              hint: 'Notes about writes that NEXUS refused, such as from a window that had lost its turn.',
            }
          : {})}
        {...(error ? { error } : {})}
      >
        {CHOICES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </SelectField>
      {asking && (
        <Dialog
          title={`${label} ${chosen}?`}
          open
          onClose={close}
          actions={
            <>
              <Button onClick={close}>Cancel</Button>
              <Button kind="danger" onClick={() => void set(asking.value, true)}>
                Delete older ones
              </Button>
            </>
          }
        >
          {category === 'history' && (
            <p>
              {asking.runs === 0
                ? 'No run is that old now.'
                : `${count(asking.runs, 'run')} will be deleted now.`}{' '}
              From then on, NEXUS deletes older runs each time it opens. Files they made that you
              didn’t save go with them.
            </p>
          )}
          {category === 'diagnostics' && <p>NEXUS deletes older records each time it opens.</p>}
          <p>
            This can’t be undone.
            {category === 'history' &&
              ' Runs that aren’t finished, or whose result was never clear, are always kept.'}
          </p>
          {category === 'history' && (
            <div>
              <ExportButton runtime={runtime}>Export first</ExportButton>
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}
