/** Fields for a step's settings: text, numbers, objects, and values from earlier steps. */
import { createContext, use, useId, useRef, useState } from 'react';
import {
  Button,
  Icon,
  IconButton,
  Segmented,
  SelectField,
  TextArea,
  TextField,
} from '../ui/index.js';
import type { Workflow } from './model.js';
import { isReference, readable } from './values.js';

interface Help {
  readonly workflow: Workflow;
  /** Asks the user for a value from an earlier step. */
  pick(use: (text: string) => void): void;
}
export const EditorHelp = createContext<Help | undefined>(undefined);
const useHelp = (): Help => {
  const help = use(EditorHelp);
  if (!help) throw new Error('A step field outside the editor.');
  return help;
};

export interface Said {
  readonly hint?: string;
  readonly error?: string;
  readonly todo?: string;
}

/**
 * What is being typed, kept apart from the stored value while it isn't usable
 * yet (half a number, a field without a name). Follows undo. The setter also
 * takes the value that will be stored, so that its own change isn't taken for undo.
 */
function useTyped<V, T>(value: V, show: (value: V) => T): [T, (typed: T, stored: V) => void] {
  const [state, setState] = useState({ source: value, typed: show(value) });
  if (state.source !== value) setState({ source: value, typed: show(value) });
  return [
    state.source === value ? state.typed : show(value),
    (typed, stored) => setState({ source: stored, typed }),
  ];
}

/** A text with its references in plain words. */
function Readable({ text }: { readonly text: string }) {
  const pieces = readable(useHelp().workflow, text);
  return pieces?.map((p, i) =>
    'text' in p ? (
      <span key={i}>{p.text}</span>
    ) : (
      <span key={i} className="value-chip" data-missing={p.missing ? '' : undefined}>
        {p.from}
      </span>
    ),
  );
}

/** A value taken whole from an earlier step. */
function Reference({
  label,
  hideLabel,
  value,
  onChange,
  onRemove,
  error,
}: {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly value: string;
  onChange(text: string): void;
  onRemove?(): void;
  readonly error?: string;
}) {
  const help = useHelp();
  const id = useId();
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span className={hideLabel ? 'visually-hidden' : 'field-label'} id={id}>
        {label}
      </span>
      <div className="reference">
        <span>
          <Readable text={value} />
        </span>
        <Button kind="quiet" onClick={() => help.pick(onChange)}>
          Change<span className="visually-hidden"> {label}</span>
        </Button>
        {onRemove && <IconButton icon="close" label={`Clear ${label}`} onClick={onRemove} />}
      </div>
      {error && (
        <p className="field-error">
          <Icon name="error" />
          {error}
        </p>
      )}
    </div>
  );
}

/** Text that may hold values from earlier steps. */
export function ValueText({
  label,
  hideLabel = false,
  value,
  onChange,
  multiline = false,
  placeholder,
  inputMode,
  ...said
}: Said & {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly value: string;
  onChange(value: string): void;
  readonly multiline?: boolean;
  readonly placeholder?: string;
  readonly inputMode?: 'url';
}) {
  const help = useHelp();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  if (isReference(value))
    return (
      <Reference
        label={label}
        hideLabel={hideLabel}
        value={value}
        onChange={onChange}
        onRemove={() => onChange('')}
        {...(said.error ? { error: said.error } : {})}
      />
    );
  const insert = () => {
    const at = ref.current?.selectionStart ?? value.length;
    const to = ref.current?.selectionEnd ?? at;
    help.pick((text) => onChange(value.slice(0, at) + text + value.slice(to)));
  };
  const common = {
    ref,
    label,
    value,
    autoCapitalize: 'off',
    autoCorrect: 'off',
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    ...(hideLabel ? { 'data-hide-label': '' } : {}),
    ...(placeholder ? { placeholder } : {}),
    ...(inputMode ? { inputMode } : {}),
    ...said,
  };
  return (
    <div className="value-text">
      {multiline ? <TextArea {...common} /> : <TextField type="text" {...common} />}
      {value.includes('{{') && (
        <p className="value-preview">
          <Readable text={value} />
        </p>
      )}
      <div>
        <Button kind="quiet" icon="add" onClick={insert}>
          Insert a value<span className="visually-hidden"> into {label}</span>
        </Button>
      </div>
    </div>
  );
}

type ValueKind = '' | 'step' | 'text' | 'number' | 'boolean' | 'json';
const kindOfValue = (value: unknown): ValueKind =>
  value === undefined
    ? ''
    : isReference(value)
      ? 'step'
      : typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? ({ string: 'text', number: 'number', boolean: 'boolean' } as const)[
            typeof value as 'string' | 'number' | 'boolean'
          ]
        : 'json';

const KIND_TEXT: Record<Exclude<ValueKind, ''>, string> = {
  step: 'From an earlier step',
  text: 'Text',
  number: 'Number',
  boolean: 'Yes or no',
  json: 'List or object (JSON)',
};

/** Any value, with its type chosen in plain sight: the engine never converts one. */
export function ValueField({
  label,
  value,
  onChange,
  plain = false,
  multiline = false,
  ...said
}: Said & {
  readonly label: string;
  readonly value: unknown;
  onChange(value: unknown): void;
  /** Without values from earlier steps. */
  readonly plain?: boolean;
  readonly multiline?: boolean;
}) {
  const help = useHelp();
  // Arrow keys pass over choices in a list, so choosing this one opens nothing by itself.
  const [wanted, setWanted] = useState(false);
  const has = kindOfValue(value);
  const kind = wanted ? 'step' : plain && has === 'step' ? 'text' : has;
  const pick = () =>
    help.pick((text) => {
      setWanted(false);
      onChange(text);
    });
  const choose = (next: ValueKind) => {
    setWanted(next === 'step' && has !== 'step');
    if (next === 'text') onChange(typeof value === 'number' ? String(value) : '');
    else if (next === 'number')
      onChange(typeof value === 'string' && value.trim() && Number.isFinite(+value) ? +value : 0);
    else if (next === 'boolean') onChange(true);
    else if (next === 'json') onChange({});
  };
  const shown = `${label}, ${kind ? KIND_TEXT[kind].toLowerCase() : 'value'}`;
  const error = said.error ? { error: said.error } : {};
  return (
    <div className="value-field">
      <SelectField
        label={label}
        value={kind}
        onChange={(e) => choose(e.target.value as ValueKind)}
        {...(kind === '' ? said : said.hint ? { hint: said.hint } : {})}
      >
        {kind === '' && <option value="">Choose what to use</option>}
        {(Object.keys(KIND_TEXT) as (keyof typeof KIND_TEXT)[])
          .filter((k) => !(plain && k === 'step'))
          .map((k) => (
            <option key={k} value={k}>
              {KIND_TEXT[k]}
            </option>
          ))}
      </SelectField>
      {wanted && (
        <div>
          <Button icon="add" onClick={pick}>
            Choose a value<span className="visually-hidden"> for {label}</span>
          </Button>
        </div>
      )}
      {kind === 'step' && !wanted && (
        <Reference label={shown} hideLabel value={value as string} onChange={onChange} {...error} />
      )}
      {kind === 'text' &&
        (plain ? (
          <TextField
            label={shown}
            data-hide-label=""
            value={value as string}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <ValueText
            label={shown}
            hideLabel
            multiline={multiline}
            value={value as string}
            onChange={onChange}
            {...error}
          />
        ))}
      {kind === 'number' && (
        <NumberField label={shown} hideLabel value={value as number} onChange={onChange} />
      )}
      {kind === 'boolean' && (
        <Segmented
          label={shown}
          hideLabel
          value={value ? 'yes' : 'no'}
          onChange={(v) => onChange(v === 'yes')}
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
        />
      )}
      {kind === 'json' && <JsonField label={shown} hideLabel value={value} onChange={onChange} />}
    </div>
  );
}

export function NumberField({
  label,
  hideLabel = false,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly hint?: string;
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  onChange(value: number): void;
}) {
  const [typed, setTyped] = useTyped(value, String);
  const read = (text: string): number | undefined => {
    const n = Number(text.trim().replace(',', '.'));
    const ok =
      text.trim() !== '' && Number.isFinite(n) && n >= (min ?? -Infinity) && n <= (max ?? Infinity);
    return ok ? n : undefined;
  };
  const range =
    min !== undefined && max !== undefined
      ? `Enter a number from ${min} to ${max}.`
      : 'Enter a number.';
  return (
    <TextField
      label={label}
      inputMode="decimal"
      value={typed}
      onChange={(e) => {
        const n = read(e.target.value);
        setTyped(e.target.value, n ?? value);
        if (n !== undefined) onChange(n);
      }}
      {...(hideLabel ? { 'data-hide-label': '' } : {})}
      {...(hint ? { hint } : {})}
      {...(read(typed) === undefined ? { error: `${range} The last good one is kept.` } : {})}
    />
  );
}

export function JsonField({
  label,
  hideLabel = false,
  value,
  onChange,
  ...said
}: Said & {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly value: unknown;
  onChange(value: unknown): void;
}) {
  const [typed, setTyped] = useTyped(value, (v) =>
    v === undefined ? '' : JSON.stringify(v, null, 2),
  );
  const read = (text: string): { value: unknown } | undefined => {
    try {
      return { value: JSON.parse(text) as unknown };
    } catch {
      return undefined;
    }
  };
  const wrong = typed.trim() !== '' && !read(typed);
  return (
    <TextArea
      label={label}
      rows={6}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      value={typed}
      onChange={(e) => {
        const next = read(e.target.value);
        setTyped(e.target.value, next ? next.value : value);
        if (next) onChange(next.value);
      }}
      {...(hideLabel ? { 'data-hide-label': '' } : {})}
      {...said}
      {...(wrong
        ? { error: 'This isn’t complete JSON yet. The last good version is kept until it is.' }
        : {})}
    />
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

interface FieldRow {
  readonly key: string;
  readonly value: unknown;
}

/** Named values: an object's fields, headers, or address parameters. */
export function Fields({
  label,
  add,
  value,
  onChange,
  text = false,
  plain = false,
  ...said
}: Said & {
  readonly label: string;
  /** The button's words, such as "Add a header". */
  readonly add: string;
  readonly value: Readonly<Record<string, unknown>> | undefined;
  onChange(value: Record<string, unknown> | undefined): void;
  /** Every value is text. */
  readonly text?: boolean;
  readonly plain?: boolean;
}) {
  const [rows, setRows] = useTyped(value, (v): readonly FieldRow[] =>
    Object.entries(v ?? {}).map(([key, x]) => ({ key, value: x })),
  );
  const change = (next: readonly FieldRow[]) => {
    const named = next.filter((r, i) => r.key && next.findIndex((x) => x.key === r.key) === i);
    const object = named.length
      ? (Object.fromEntries(named.map((r) => [r.key, r.value])) as Record<string, unknown>)
      : undefined;
    // A row without a name yet changes nothing in the workflow.
    if (JSON.stringify(object) === JSON.stringify(value)) setRows(next, value);
    else {
      setRows(next, object);
      onChange(object);
    }
  };
  const replace = (i: number, row: FieldRow) => change(rows.map((r, j) => (i === j ? row : r)));
  const id = useId();
  return (
    <div className="fields" role="group" aria-labelledby={id}>
      <span className="field-label" id={id}>
        {label}
      </span>
      {said.hint && <p className="field-hint">{said.hint}</p>}
      {rows.map((row, i) => {
        const name = row.key || `field ${i + 1}`;
        const twice = row.key !== '' && rows.findIndex((r) => r.key === row.key) !== i;
        return (
          <div key={i} className="fields-row">
            <div className="fields-name">
              <TextField
                label="Name"
                aria-label={`Name of field ${i + 1}`}
                value={row.key}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => replace(i, { ...row, key: e.target.value })}
                {...(twice ? { error: 'This name is used twice; only the first is kept.' } : {})}
                {...(row.key === '' ? { todo: 'Give it a name to keep it.' } : {})}
              />
              <IconButton
                icon="close"
                label={`Remove ${name}`}
                onClick={() => change(rows.filter((_r, j) => j !== i))}
              />
            </div>
            {text ? (
              <ValueText
                label={`Value of ${name}`}
                value={String(row.value)}
                onChange={(v) => replace(i, { ...row, value: v })}
              />
            ) : (
              <ValueField
                label={`Value of ${name}`}
                plain={plain}
                value={row.value}
                onChange={(v) => replace(i, { ...row, value: v })}
              />
            )}
          </div>
        );
      })}
      {said.error && (
        <p className="field-error">
          <Icon name="error" />
          {said.error}
        </p>
      )}
      {said.todo && rows.length === 0 && <p className="field-todo">{said.todo}</p>}
      <div>
        <Button icon="add" onClick={() => change([...rows, { key: '', value: '' }])}>
          {add}
        </Button>
      </div>
    </div>
  );
}

/** An object, by its fields or as JSON. */
export function ObjectField({
  label,
  add,
  value,
  onChange,
  plain = false,
  ...said
}: Said & {
  readonly label: string;
  readonly add: string;
  readonly value: unknown;
  onChange(value: unknown): void;
  readonly plain?: boolean;
}) {
  const simple = value === undefined || isObject(value);
  const [asJson, setAsJson] = useState(!simple);
  const json = asJson || !simple;
  return (
    <div className="value-field">
      {json ? (
        <JsonField label={label} value={value} onChange={onChange} {...said} />
      ) : (
        <Fields label={label} add={add} value={value} onChange={onChange} plain={plain} {...said} />
      )}
      {simple && (
        <div>
          <Button kind="quiet" onClick={() => setAsJson(!json)}>
            {json ? 'Edit as fields' : 'Edit as JSON'}
          </Button>
        </div>
      )}
    </div>
  );
}
