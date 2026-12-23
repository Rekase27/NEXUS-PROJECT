/** Every run on this device, and the page of one. */
import { useEffect, useRef, useState } from 'react';
import { TERMINAL_STATES } from '@nexus/engine';
import type { OfferedFile } from '@nexus/storage/browser';
import { download } from '../runtime/files.js';
import type { AppRuntime } from '../runtime/runtime.js';
import { useSession } from '../runtime/session.js';
import { StoreNotice } from '../runtime/StoreNotice.js';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Icon,
  Loading,
  Notice,
  Panel,
  Row,
  Segmented,
} from '../ui/index.js';
import { PageTitle } from '../ui/PageTitle.js';
import { Diagram } from '../workflows/Diagram.js';
import { newestVersion } from '../workflows/draft-editor.js';
import { InspectorHead } from '../workflows/Inspector.js';
import { stepOf, type Workflow } from '../workflows/model.js';
import { StepList } from '../workflows/StepList.js';
import { focusStep, useWide } from '../workflows/wide.js';
import '../workflows/workflows.css';
import { useRun, useRuns, type RunSummary } from './history.js';
import { duration, GOING, importedMark, runMark, stepMark, type RunDetail } from './model.js';
import { DeleteRun } from './DeleteRun.js';
import { NextStep } from './NextStep.js';
import { RunButton } from './RunButton.js';
import { StepDetails } from './StepDetails.js';
import './runs.css';

export function Executions({ item }: { readonly item: string | undefined }) {
  return item ? <Run key={item} id={item} /> : <History />;
}

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// ------------------------------------------------------------ the list

export function RunLinks({ label, runs }: { readonly label: string; readonly runs: RunSummary[] }) {
  return (
    <ul className="panel workflows" aria-label={label}>
      {runs.map(({ runId, name, mark, created, imported }) => (
        <li key={runId} className="workflow">
          <a href={`#/executions/${runId}`}>
            <span className="workflow-name">{name}</span>
            <Badge tone={mark.tone} icon={mark.icon}>
              {mark.text}
            </Badge>
            <span className="row-detail">
              {[created > 0 && `Started ${when.format(created)}`, imported && 'From an import']
                .filter(Boolean)
                .join('. ')}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function History() {
  const session = useSession();
  const { value: runs, error } = useRuns(session.kind === 'open' ? session.runtime : undefined);
  const waiting = runs?.filter((r) => r.waiting) ?? [];
  const others = runs?.filter((r) => !r.waiting) ?? [];
  return (
    <>
      <StoreNotice session={session} />
      {error && (
        <Notice tone="error" title="The runs couldn’t be read">
          <p>{error}</p>
        </Notice>
      )}
      {!runs && !error && session.kind !== 'failed' && <Loading>Opening your runs</Loading>}
      {runs?.length === 0 && (
        <EmptyState
          title="No runs yet"
          action={
            <a className="back" href="#/workspace">
              Go to your workflows
            </a>
          }
        >
          <p>
            Open a workflow, save a version and tap Run. Each run is kept here, with what every step
            got, gave and took.
          </p>
        </EmptyState>
      )}
      {waiting.length > 0 && (
        <section className="run-group">
          <h2>Waiting for you</h2>
          <RunLinks label="Waiting for you" runs={waiting} />
        </section>
      )}
      {others.length > 0 && (
        <section className="run-group">
          {waiting.length > 0 && <h2>All other runs</h2>}
          <RunLinks label="Runs" runs={others} />
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------ one run

function Files({ run, runtime }: { readonly run: RunDetail; readonly runtime: AppRuntime }) {
  const [files, setFiles] = useState<OfferedFile[]>([]);
  const made = Object.values(run.view.ops)
    .filter((op) => op.kind === 'file' && op.state === 'succeeded')
    .map((op) => op.opId)
    .join();
  useEffect(() => {
    let live = true;
    void Promise.all(
      made
        .split(',')
        .filter(Boolean)
        .map((id) => runtime.store.getFile(id)),
    )
      .then((all) => live && setFiles(all.filter((f) => f !== undefined)))
      .catch(() => undefined); // The page already says when the store can't be read.
    return () => {
      live = false;
    };
  }, [made, runtime]);
  if (files.length === 0) return null;
  return (
    <Panel title={files.length === 1 ? 'A file is ready' : 'Files are ready'}>
      <ul>
        {files.map((f) => (
          <Row key={f.opId} title={f.filename} detail="Kept in NEXUS until you save it elsewhere.">
            <Button icon="file" onClick={() => download(f)}>
              Save file
            </Button>
          </Row>
        ))}
      </ul>
    </Panel>
  );
}

/** Says out loud how the run goes, for someone who doesn't see the steps change. */
function progress(run: RunDetail): string {
  if (!GOING.has(run.view.state)) return runMark(run.view).text;
  const now = run.workflow.nodes.find((n) => run.steps[n.id]?.state === 'running');
  return now ? `Running ${now.name}` : 'Running';
}

function RunFacts({ run }: { readonly run: RunDetail }) {
  const { tone, icon, text } = run.imported ? importedMark(run) : runMark(run.view);
  const once = run.view.attempts.length <= 1;
  return (
    <div className="kept">
      <Badge tone={tone} icon={icon}>
        {text}
      </Badge>
      <span className="row-detail">
        Version {run.workflow.version}, started {when.format(run.created)}
        {run.ended !== undefined &&
          (once
            ? `, took ${duration(run.ended - run.created)}`
            : `, ended ${when.format(run.ended)}`)}
      </span>
      <p role="status" className="visually-hidden">
        {progress(run)}
      </p>
    </div>
  );
}

function Again({ run, runtime }: { readonly run: RunDetail; readonly runtime: AppRuntime }) {
  const [newest, setNewest] = useState<Workflow>();
  const { id } = run.workflow;
  useEffect(() => {
    let live = true;
    newestVersion(runtime, id).then(
      (wf) => live && setNewest(wf),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [runtime, id]);
  if (!newest) return null; // Deleted since.
  const over = TERMINAL_STATES.has(run.view.state);
  return (
    <div className="toolbar">
      <a className="back" href={`#/workspace/${id}`}>
        Open the workflow
      </a>
      {over && (
        <div className="toolbar-main">
          <RunButton workflow={newest}>
            {newest.version === run.workflow.version
              ? 'Run again'
              : `Run version ${newest.version}`}
          </RunButton>
        </div>
      )}
    </div>
  );
}

function Run({ id }: { readonly id: string }) {
  const session = useSession();
  const runtime = session.kind === 'open' ? session.runtime : undefined;
  const { value: run, error } = useRun(runtime, id);
  const back = (
    <a className="back" href="#/executions">
      <Icon name="back" />
      Executions
    </a>
  );
  if (run === null || (error && !run))
    return (
      <>
        {back}
        <PageTitle>Run</PageTitle>
        <EmptyState title={error ? 'It couldn’t be opened' : 'It isn’t on this device'}>
          <p>{error ?? 'It may have been deleted, or made on another device.'}</p>
        </EmptyState>
      </>
    );
  if (!run)
    return (
      <>
        {back}
        <StoreNotice session={session} />
        {session.kind !== 'failed' && <Loading>Opening the run</Loading>}
      </>
    );
  return (
    <>
      {back}
      <PageTitle>{run.workflow.name}</PageTitle>
      <StoreNotice session={session} />
      <RunPage run={run} runtime={runtime} />
    </>
  );
}

function RunPage({
  run,
  runtime,
}: {
  readonly run: RunDetail;
  readonly runtime: AppRuntime | undefined;
}) {
  const wide = useWide();
  const [view, setView] = useState<'steps' | 'diagram'>('steps');
  const [selected, setSelected] = useState<string>();
  const aside = useRef<HTMLElement>(null);
  const { workflow } = run;
  const step = selected === undefined ? undefined : stepOf(workflow, selected);
  const stepId = step?.id;
  useEffect(() => {
    if (wide && stepId !== undefined)
      aside.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [wide, stepId]);
  const close = () => {
    setSelected(undefined);
    focusStep(selected);
  };
  return (
    <div className="editor" data-inspecting={wide && step ? '' : undefined}>
      <div className="editor-main">
        <RunFacts run={run} />
        {run.imported && (
          <Notice tone="info" title="This run came with an import">
            <p>It’s here to read. It can’t be continued, and files it made aren’t included.</p>
          </Notice>
        )}
        {runtime?.role === 'owner' && !run.imported && <NextStep run={run} runtime={runtime} />}
        {runtime && <Files run={run} runtime={runtime} />}
        <Segmented<'steps' | 'diagram'>
          label="View"
          hideLabel
          value={view}
          onChange={setView}
          options={[
            { value: 'steps', label: 'Steps' },
            { value: 'diagram', label: 'Diagram' },
          ]}
        />
        {view === 'diagram' ? (
          <Diagram
            workflow={workflow}
            run={{
              selected: stepId,
              mark: (of) => stepMark(run, of.id),
              select: setSelected,
            }}
          />
        ) : (
          <StepList
            workflow={workflow}
            selected={stepId}
            select={setSelected}
            badge={(of) => {
              const { tone, icon, text } = stepMark(run, of.id);
              return (
                <Badge tone={tone} icon={icon}>
                  {text}
                </Badge>
              );
            }}
          />
        )}
        {runtime && <Again run={run} runtime={runtime} />}
        {runtime?.role === 'owner' && <DeleteRun run={run} runtime={runtime} />}
      </div>
      {wide && step && (
        <aside ref={aside} className="panel inspector-panel" aria-label="Step details">
          <InspectorHead step={step} closeLabel="Close details" onClose={close} />
          <StepDetails key={step.id} run={run} step={step} />
        </aside>
      )}
      {!wide && step && (
        <Dialog title={step.name} open onClose={close} tall>
          <StepDetails key={step.id} run={run} step={step} />
        </Dialog>
      )}
    </div>
  );
}
