import { useState } from 'react';
import { TERMINAL_STATES } from '@nexus/engine';
import type { OwnerRuntime } from '../runtime/runtime.js';
import { Button, Dialog } from '../ui/index.js';
import type { RunDetail } from './model.js';

/** Only for a run that is over: one that isn't is always kept (database spec §3). */
export function DeleteRun({
  run,
  runtime,
}: {
  readonly run: RunDetail;
  readonly runtime: OwnerRuntime;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  if (!run.imported && !TERMINAL_STATES.has(run.view.state)) return null;
  const { runId } = run.view;
  const remove = async () => {
    try {
      const result = await runtime.data.deleteRun(runId);
      if (!result.deleted) return setError(result.refused);
      location.hash = '#/executions';
      runtime.runs.changes.emit(runId);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const close = () => {
    setAsking(false);
    setError(undefined);
  };
  return (
    <div className="actions">
      <Button kind="quiet" aria-haspopup="dialog" onClick={() => setAsking(true)}>
        Delete this run
      </Button>
      <Dialog
        title="Delete this run?"
        open={asking}
        onClose={close}
        actions={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button kind="danger" onClick={() => void remove()}>
              Delete run
            </Button>
          </>
        }
      >
        <p>
          What each step got and gave will be gone from this device, with any files of this run that
          NEXUS still keeps. This can’t be undone.
        </p>
        <p className="row-detail">
          It can’t reach files you saved, exports you made, or backups of this device. The workflow
          stays.
        </p>
        {error && (
          <p role="alert" data-tone="error">
            {error}
          </p>
        )}
      </Dialog>
    </div>
  );
}
