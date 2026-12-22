/** Choosing a value from an earlier step, instead of typing a template. */
import { useState } from 'react';
import { Button, Dialog, TextField } from '../ui/index.js';
import type { Workflow } from './model.js';
import {
  pathText,
  reference,
  RUN_VALUES,
  sourcesFor,
  typedReference,
  type Path,
  type Source,
} from './values.js';

function OtherField({
  source,
  at,
  onPick,
}: {
  readonly source: Source;
  readonly at: Path;
  onPick(text: string): void;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();
  const what = at.length ? pathText(at) : 'the value';
  return (
    <form
      className="picker-other"
      data-own-undo=""
      onSubmit={(e) => {
        e.preventDefault();
        const found = typedReference(source.step.id, at, typed);
        if ('text' in found && typed.trim()) onPick(found.text);
        else setError('error' in found ? found.error : 'Enter the field’s name.');
      }}
    >
      <TextField
        label={`A field inside ${what}`}
        placeholder="price"
        hint="For example price, or items[0].price for the first item in a list."
        value={typed}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          setTyped(e.target.value);
          setError(undefined);
        }}
        {...(error ? { error } : {})}
      />
      <button type="submit" className="button" data-kind="secondary">
        Use this field
      </button>
    </form>
  );
}

export function Picker({
  workflow,
  stepId,
  open,
  onClose,
  onPick,
}: {
  readonly workflow: Workflow;
  readonly stepId: string;
  readonly open: boolean;
  onClose(): void;
  onPick(text: string): void;
}) {
  return (
    <Dialog title="Choose a value" open={open} onClose={onClose} tall>
      {open && (
        <>
          {sourcesFor(workflow, stepId).map((source) => (
            <section key={source.step.id} className="picker-step">
              <h3>{source.step.name}</h3>
              <ul className="picker-values">
                <li>
                  <Button onClick={() => onPick(reference(source.step.id, []))}>
                    Everything it gives
                  </Button>
                </li>
                {source.fields.map((path) => (
                  <li key={pathText(path)}>
                    <Button onClick={() => onPick(reference(source.step.id, path))}>
                      {pathText(path)}
                    </Button>
                  </li>
                ))}
              </ul>
              {source.open.map((at) => (
                <OtherField key={pathText(at)} source={source} at={at} onPick={onPick} />
              ))}
            </section>
          ))}
          <section className="picker-step">
            <h3>This run</h3>
            <ul className="picker-values">
              {RUN_VALUES.map((v) => (
                <li key={v.text}>
                  <Button onClick={() => onPick(v.text)}>{v.label}</Button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Dialog>
  );
}
