/** Import: choose a file, see what is in it, then bring it in (security spec §10.3). */
import { useRef, useState } from 'react';
import { MAX_PACKAGE_BYTES, type PackageRefusal } from '@nexus/storage';
import { doesLines } from '../runs/does.js';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { Badge, Button, Dialog, Notice } from '../ui/index.js';
import type { Workflow } from '../workflows/model.js';
import { importPackage, type Imported, type Preview } from './import.js';
import { count, size } from './words.js';

type Step =
  | { readonly at: 'refused'; readonly message: string; readonly detail?: string }
  | { readonly at: 'preview'; readonly preview: Preview; readonly text: string }
  | { readonly at: 'done'; readonly imported: Imported };

const made = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** The date in a package is only text until it is checked. */
const madeOn = (text: string) =>
  Number.isNaN(Date.parse(text)) ? 'an unknown date' : made.format(Date.parse(text));

const REFUSED: Record<PackageRefusal, string> = {
  'too-large': 'It’s bigger than NEXUS can read.',
  'not-an-export': 'This isn’t a file that NEXUS exported.',
  malformed: 'Something in it isn’t as NEXUS writes it.',
  damaged: 'The file is damaged. Try another copy, or export it again.',
  newer: 'It comes from a newer NEXUS. Update this one, then try again.',
  'contains-secret': 'It seems to hold a password or key, and NEXUS never imports those.',
};

const STATUS = {
  new: { tone: 'info', icon: 'add', text: 'New' },
  same: { tone: 'neutral', icon: 'check', text: 'Already here' },
  conflict: { tone: 'warning', icon: 'warning', text: 'Different here, so it’s left out' },
} as const;

export function ImportButton({ runtime }: { readonly runtime: OwnerRuntime }) {
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>();
  const [busy, setBusy] = useState(false);
  const work = async (body: () => Promise<Step>) => {
    setBusy(true);
    try {
      setStep(await body());
    } catch (e) {
      setStep({ at: 'refused', message: (e as Error).message });
    }
    setBusy(false);
  };
  const read = (file: File) =>
    work(async () => {
      if (file.size > MAX_PACKAGE_BYTES)
        return {
          at: 'refused',
          message: `The file is ${size(file.size)}. NEXUS reads exports up to ${size(MAX_PACKAGE_BYTES)}.`,
        };
      const text = await file.text();
      const preview = await runtime.data.previewImport(text);
      return preview.ok
        ? { at: 'preview', preview, text }
        : { at: 'refused', message: REFUSED[preview.reason], detail: preview.message };
    });
  const bringIn = (text: string) =>
    work(async () => {
      const imported = await importPackage(runtime, text);
      runtime.runs.changes.emit('');
      return { at: 'done', imported };
    });
  const close = () => setStep(undefined);
  return (
    <>
      <Button disabled={busy} onClick={() => input.current?.click()}>
        {busy && !step ? 'Reading the file' : 'Import'}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        aria-label="Export file"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // So that the same file can be chosen again.
          if (file) void read(file);
        }}
      />
      {step?.at === 'refused' && (
        <Dialog title="It can’t be imported" open onClose={close}>
          <p>{step.message}</p>
          {step.detail && <p className="row-detail any-text">{step.detail}</p>}
          <p>Nothing on this device has changed.</p>
        </Dialog>
      )}
      {step?.at === 'preview' && (
        <PreviewDialog
          preview={step.preview}
          busy={busy}
          onClose={close}
          onImport={() => void bringIn(step.text)}
        />
      )}
      {step?.at === 'done' && <DoneDialog imported={step.imported} onClose={close} />}
    </>
  );
}

function PreviewDialog({
  preview,
  busy,
  onClose,
  onImport,
}: {
  readonly preview: Preview;
  readonly busy: boolean;
  onClose(): void;
  onImport(): void;
}) {
  const { workflows, runs, manifest, warnings } = preview;
  const newRuns = runs.filter((r) => r.status === 'new').length;
  const nothing = newRuns === 0 && workflows.every((w) => w.status !== 'new');
  return (
    <Dialog
      title="What’s in this file"
      open
      tall
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>{nothing ? 'Close' : 'Cancel'}</Button>
          {!nothing && (
            <Button kind="primary" disabled={busy} onClick={onImport}>
              Import what’s new
            </Button>
          )}
        </>
      }
    >
      <p>
        Exported {madeOn(manifest.createdAt)}.{' '}
        {nothing
          ? 'Everything in it is already here, so there is nothing to import.'
          : 'Nothing already on this device is changed or replaced.'}
      </p>
      {warnings.map((w) => (
        <Notice key={w} tone="warning" title="This file comes from a newer NEXUS">
          <p>{w}</p>
        </Notice>
      ))}
      {workflows.length > 0 && (
        <ul className="import-list" aria-label="Workflows in the file">
          {workflows.map((w) => {
            const { tone, icon, text } = STATUS[w.status];
            const does =
              w.status === 'new' ? doesLines(w.definition as Workflow, w.review) : undefined;
            return (
              <li key={`${w.id}@${w.version}`}>
                <span className="workflow-name any-text">{w.name}</span>
                <span className="row-detail">Version {w.version}</span>
                <Badge tone={tone} icon={icon}>
                  {text}
                </Badge>
                {does?.length === 0 && <span>Contacts nothing outside NEXUS.</span>}
                {does && does.length > 0 && (
                  <ul className="review any-text">
                    {does.map((line) => (
                      <li key={line.text}>{line.text}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p>
        {runs.length === 0
          ? 'No runs.'
          : `${newRuns === runs.length ? count(newRuns, 'new run') : `${count(runs.length, 'run')}, ${newRuns} of them new`}. Imported runs are only for reading.`}
      </p>
      <p className="row-detail">
        NEXUS can tell that the file isn’t damaged, not who made it. Import only what you trust.
        Each imported workflow asks you before its first run.
      </p>
    </Dialog>
  );
}

function DoneDialog({ imported, onClose }: { readonly imported: Imported; onClose(): void }) {
  const { result, keptChanges } = imported;
  return (
    <Dialog
      title="Imported"
      open
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Done</Button>
          <Button
            kind="primary"
            onClick={() => {
              location.hash = '#/workspace';
            }}
          >
            Go to your workflows
          </Button>
        </>
      }
    >
      <p role="status">
        {count(result.workflowsAdded, 'workflow version')} and {count(result.runsAdded, 'run')} came
        in.
      </p>
      {result.conflicts.length > 0 && (
        <p>{count(result.conflicts.length, 'item')} differed from what is here, and stayed out.</p>
      )}
      {keptChanges.length > 0 && (
        <p className="any-text">
          {keptChanges.map((name) => `“${name}”`).join(', ')}: your own unsaved changes are still
          there. The imported version is the one that runs.
        </p>
      )}
    </Dialog>
  );
}
