import { useId, useState } from 'react';
import { Button, Dialog, TextField } from '../ui/index.js';
import { MAX_NAME } from './model.js';

/** Asks for a workflow's name. */
export function NameDialog({
  title,
  action,
  initial,
  onClose,
  onName,
}: {
  readonly title: string;
  readonly action: string;
  readonly initial: string;
  onClose(): void;
  onName(name: string): void;
}) {
  const [name, setName] = useState(initial);
  const [tried, setTried] = useState(false);
  const form = useId();
  return (
    <Dialog
      title={title}
      open
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <button type="submit" form={form} className="button" data-kind="primary">
            {action}
          </button>
        </>
      }
    >
      <form
        id={form}
        data-own-undo=""
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onName(name.trim());
          else setTried(true);
        }}
      >
        <TextField
          label="Name"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => setName(e.target.value)}
          {...(tried && !name.trim() ? { error: 'Enter a name.' } : {})}
        />
      </form>
    </Dialog>
  );
}
