/** Export: everything worth keeping, in one file the user puts where they like. */
import { useEffect, useState, type ReactNode } from 'react';
import { MAX_PACKAGE_BYTES } from '@nexus/storage';
import { download } from '../runtime/files.js';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { Button, Checkbox, Dialog, Loading, Notice } from '../ui/index.js';
import { dataStatus } from './status.js';
import { count, exportName, size } from './words.js';

type Package = Awaited<ReturnType<OwnerRuntime['data']['exportData']>> & {
  readonly bytes: Uint8Array;
  readonly unsaved: readonly string[];
};

export function ExportButton({
  runtime,
  kind = 'secondary',
  children,
}: {
  readonly runtime: OwnerRuntime;
  readonly kind?: 'primary' | 'secondary';
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    // Only now: a reminder to export goes away with this, and takes the dialog along.
    runtime.runs.changes.emit('');
  };
  return (
    <>
      <Button kind={kind} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {children}
      </Button>
      {open && <ExportDialog runtime={runtime} onClose={close} />}
    </>
  );
}

function ExportDialog({ runtime, onClose }: { readonly runtime: OwnerRuntime; onClose(): void }) {
  const [history, setHistory] = useState(true);
  const [ready, setReady] = useState<Package>();
  const [error, setError] = useState<string>();
  const [handed, setHanded] = useState(false);
  // Made first, so that the tap on Save itself hands it over: Safari insists on that.
  useEffect(() => {
    let live = true;
    Promise.all([
      runtime.data.exportData({ record: false, runs: history }),
      dataStatus(runtime),
    ]).then(
      ([made, { unsaved }]) =>
        live && setReady({ ...made, bytes: new TextEncoder().encode(made.text), unsaved }),
      (e: unknown) => live && setError((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, [runtime, history]);
  const save = () => {
    if (!ready) return;
    download({
      filename: exportName(new Date()),
      mimeType: 'application/json',
      bytes: ready.bytes,
    });
    setHanded(true);
    runtime.data
      .recordExport(ready.manifest, ready.counts)
      .catch((e: unknown) => setError((e as Error).message));
  };
  const tooBig = (ready?.bytes.length ?? 0) > MAX_PACKAGE_BYTES;
  const empty = ready !== undefined && ready.counts.workflows + ready.counts.runs === 0;
  return (
    <Dialog
      title="Export your data"
      open
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{handed ? 'Done' : 'Cancel'}</Button>
          <Button
            kind={handed ? 'secondary' : 'primary'}
            icon="file"
            disabled={!ready || tooBig || empty}
            onClick={save}
          >
            {handed ? 'Save again' : 'Save export'}
          </Button>
        </>
      }
    >
      {handed ? (
        <Notice tone="success" title="The export was handed to your device">
          <p>
            NEXUS can’t see where it went. Check that you find it where you saved it, before you
            rely on it.
          </p>
        </Notice>
      ) : (
        <>
          <p>
            One file with your saved workflows and your runs. Keep it on this device, in iCloud
            Drive, or with another app you use, such as Google Drive.
          </p>
          <Checkbox
            label="Include runs, with what each step got and gave"
            checked={history}
            onChange={(on) => {
              setReady(undefined);
              setHistory(on);
            }}
          />
          {!ready && !error && <Loading>Making the export</Loading>}
          {ready && !empty && (
            <p role="status">
              {count(ready.counts.workflows, 'workflow version')} and{' '}
              {count(ready.counts.runs, 'run')}, {size(ready.bytes.length)}
            </p>
          )}
          {empty && <p role="status">There is nothing to export yet. Save a workflow first.</p>}
          {tooBig && (
            <p role="alert" data-tone="error">
              That is more than NEXUS can bring back from one file, {size(MAX_PACKAGE_BYTES)}. Leave
              the runs out, or delete some first.
            </p>
          )}
          {ready && ready.unsaved.length > 0 && (
            <Notice tone="warning" title="Changes that aren’t in a saved version stay behind">
              <p className="any-text">
                {ready.unsaved.map((name) => `“${name}”`).join(', ')}. Open{' '}
                {ready.unsaved.length === 1 ? 'it' : 'them'} and tap Save version first.
              </p>
            </Notice>
          )}
          <p className="row-detail">
            Anyone who opens the file can read it: it isn’t encrypted. Files your runs made,
            settings and passwords are never in it.
          </p>
        </>
      )}
      {error && (
        <p role="alert" data-tone="error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
