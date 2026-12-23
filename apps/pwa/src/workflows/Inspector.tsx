/** One step's settings, in the Handover's sections (§4): the same six for every kind of step. */
import { defaultRegistry, resolveSideEffects, reviewWorkflow } from '@nexus/schema';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Button,
  Icon,
  IconButton,
  Notice,
  Row,
  Segmented,
  SelectField,
  Switch,
  TextArea,
  TextField,
} from '../ui/index.js';
import {
  EditorHelp,
  Fields,
  NumberField,
  ObjectField,
  ValueField,
  ValueText,
  type Said,
} from './fields.js';
import { PORT_LABEL } from './layout.js';
import {
  canMove,
  childrenAt,
  MAX_NAME,
  placeOf,
  stepOf,
  withField,
  type Place,
  type Step,
  type StepChange,
  type Workflow,
} from './model.js';
import { Picker } from './Picker.js';
import type { Issue } from './problems.js';
import { kindOf } from './steps.js';
import { outputOf, pathText, sourcesFor } from './values.js';

const registry = defaultRegistry();

type Config = Readonly<Record<string, unknown>>;
interface ConfigProps {
  readonly config: Config;
  /** Sets one field, or takes it out when undefined. */
  set(key: string, value: unknown): void;
  /** Replaces the whole configuration. */
  replace(config: Config, key: string): void;
  /** What to say beside a field. */
  said(field: string): Said;
}

const HAS_BODY = ['POST', 'PUT', 'PATCH', 'DELETE'];

function HttpConfig({ config, set, replace, said }: ConfigProps) {
  const method = (config['method'] as string | undefined) ?? 'GET';
  const body = (config['body'] as Config | undefined) ?? { type: 'none' };
  const setBody = (next: Config) => set('body', next['type'] === 'none' ? undefined : next);
  return (
    <>
      <SelectField
        label="What to do"
        value={method}
        onChange={(e) => {
          const next = withField(config, 'method', e.target.value);
          // Only these send a body; undo brings it back.
          replace(
            HAS_BODY.includes(e.target.value) ? next : withField(next, 'body', undefined),
            '',
          );
        }}
        {...said('/method')}
      >
        <option value="GET">Get data (GET)</option>
        <option value="POST">Send or create (POST)</option>
        <option value="PUT">Replace (PUT)</option>
        <option value="PATCH">Change (PATCH)</option>
        <option value="DELETE">Delete (DELETE)</option>
        <option value="HEAD">Check only (HEAD)</option>
      </SelectField>
      <ValueText
        label="Web address"
        placeholder="https://example.com/data"
        inputMode="url"
        value={(config['url'] as string | undefined) ?? ''}
        onChange={(v) => set('url', v)}
        hint="The service must allow requests from web apps and need no sign-in."
        {...said('/url')}
      />
      {HAS_BODY.includes(method) && (
        <>
          <SelectField
            label="What to send"
            value={body['type'] as string}
            onChange={(e) =>
              setBody(
                e.target.value === 'text' ? { type: 'text', value: '' } : { type: e.target.value },
              )
            }
          >
            <option value="none">Nothing</option>
            <option value="json">Data (JSON)</option>
            <option value="text">Text</option>
          </SelectField>
          {body['type'] === 'json' && (
            <ObjectField
              key="json"
              label="Data to send"
              add="Add a field"
              value={body['value']}
              onChange={(v) => setBody(withField(body, 'value', v))}
              {...said('/body/value')}
            />
          )}
          {body['type'] === 'text' && (
            <ValueText
              label="Text to send"
              multiline
              value={(body['value'] as string | undefined) ?? ''}
              onChange={(v) => setBody(withField(body, 'value', v))}
              {...said('/body/value')}
            />
          )}
        </>
      )}
      <Fields
        label="Address parameters"
        hint="Added to the address after a question mark."
        add="Add a parameter"
        text
        value={config['query'] as Config | undefined}
        onChange={(v) => set('query', v)}
        {...said('/query')}
      />
      <Fields
        label="Headers"
        hint="Never put a password or key here: workflows can be shared."
        add="Add a header"
        text
        value={config['headers'] as Config | undefined}
        onChange={(v) => set('headers', v)}
        {...said('/headers')}
      />
    </>
  );
}

const OPERATORS: readonly [value: string, label: string][] = [
  ['equals', 'is equal to'],
  ['notEquals', 'is not equal to'],
  ['greaterThan', 'is more than'],
  ['greaterOrEqual', 'is at least'],
  ['lessThan', 'is less than'],
  ['lessOrEqual', 'is at most'],
  ['contains', 'contains'],
  ['notContains', 'doesn’t contain'],
  ['startsWith', 'starts with'],
  ['endsWith', 'ends with'],
  ['isEmpty', 'is empty'],
  ['isNotEmpty', 'is not empty'],
  ['isTrue', 'is yes'],
  ['isFalse', 'is no'],
  ['exists', 'exists'],
  ['notExists', 'doesn’t exist'],
];
const ALONE = ['isEmpty', 'isNotEmpty', 'isTrue', 'isFalse', 'exists', 'notExists'];

function ConditionConfig({ config, set, said }: ConfigProps) {
  const rules = (config['rules'] as readonly Config[] | undefined) ?? [];
  const setRule = (i: number, rule: Config) =>
    set(
      'rules',
      rules.map((r, j) => (i === j ? rule : r)),
    );
  return (
    <>
      {rules.length > 1 && (
        <Segmented
          label="Take the true branch when"
          value={(config['match'] as string | undefined) ?? 'all'}
          onChange={(v) => set('match', v)}
          options={[
            { value: 'all', label: 'All are true' },
            { value: 'any', label: 'Any is true' },
          ]}
        />
      )}
      {rules.map((rule, i) => {
        const name = rules.length > 1 ? `Check ${i + 1}` : 'Check';
        const operator = rule['operator'] as string;
        return (
          <div key={i} className="fields-row" role="group" aria-label={name}>
            <ValueField
              label="Value to check"
              value={rule['left']}
              onChange={(v) => setRule(i, withField(rule, 'left', v))}
              {...said(`/rules/${i}/left`)}
            />
            <SelectField
              label="How"
              value={operator}
              onChange={(e) => {
                const next = withField(rule, 'operator', e.target.value);
                setRule(
                  i,
                  ALONE.includes(e.target.value) ? withField(next, 'right', undefined) : next,
                );
              }}
            >
              {OPERATORS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            {!ALONE.includes(operator) && (
              <ValueField
                label="Compare with"
                value={rule['right']}
                onChange={(v) => setRule(i, withField(rule, 'right', v))}
                {...said(`/rules/${i}/right`)}
              />
            )}
            {rules.length > 1 && (
              <div>
                <Button
                  kind="quiet"
                  onClick={() =>
                    set(
                      'rules',
                      rules.filter((_r, j) => j !== i),
                    )
                  }
                >
                  Remove {name.toLowerCase()}
                </Button>
              </div>
            )}
          </div>
        );
      })}
      <div>
        <Button icon="add" onClick={() => set('rules', [...rules, { operator: 'equals' }])}>
          Add a check
        </Button>
      </div>
    </>
  );
}

function TransformConfig({ config, set, replace, said }: ConfigProps) {
  const operation = config['operation'] as string;
  return (
    <>
      <SelectField
        label="What to do"
        value={operation}
        onChange={(e) => {
          const source = config['source'];
          const kept = e.target.value !== 'build' && source !== undefined ? { source } : {};
          replace({ operation: e.target.value, ...kept }, '');
        }}
      >
        <option value="build">Put values together</option>
        <option value="parse">Read JSON from text</option>
        <option value="stringify">Turn data into text</option>
      </SelectField>
      {operation === 'build' ? (
        <ObjectField
          label="What it makes"
          add="Add a field"
          value={config['template']}
          onChange={(v) => set('template', v)}
          {...said('/template')}
        />
      ) : (
        <ValueField
          label={operation === 'parse' ? 'Text to read' : 'Data to turn into text'}
          value={config['source']}
          onChange={(v) => set('source', v)}
          multiline
          {...said('/source')}
        />
      )}
      {operation === 'stringify' && (
        <Switch
          label="Easy to read, on several lines"
          checked={config['pretty'] === true}
          onChange={(v) => set('pretty', v ? true : undefined)}
        />
      )}
    </>
  );
}

function SaveConfig({ config, set, said }: ConfigProps) {
  return (
    <>
      <ValueText
        label="File name"
        placeholder="report.json"
        value={(config['filename'] as string | undefined) ?? ''}
        onChange={(v) => set('filename', v)}
        {...said('/filename')}
      />
      <ValueField
        label="What goes in the file"
        value={config['content']}
        onChange={(v) => set('content', v)}
        multiline
        {...said('/content')}
      />
      <SelectField
        label="Kind of file"
        hint="Data keeps any value. Text works only when the content is text."
        value={(config['format'] as string | undefined) ?? 'text'}
        onChange={(e) => set('format', e.target.value)}
      >
        <option value="json">Data (JSON)</option>
        <option value="text">Text</option>
        <option value="base64">Other file, from base64 text</option>
      </SelectField>
    </>
  );
}

function TriggerConfig({ config, set, said }: ConfigProps) {
  return (
    <ObjectField
      label="Starting values"
      hint="What the workflow starts with. Later steps can use these."
      add="Add a value"
      plain
      value={config['sampleInput']}
      onChange={(v) => set('sampleInput', v)}
      {...said('/sampleInput')}
    />
  );
}

const CONFIG: Readonly<Record<string, (props: ConfigProps) => ReactNode>> = {
  'core.manual-trigger': TriggerConfig,
  'core.http-request': HttpConfig,
  'core.condition': ConditionConfig,
  'core.transform-json': TransformConfig,
  'core.save-file': SaveConfig,
};

function Section({
  title,
  open = true,
  children,
}: {
  readonly title: string;
  readonly open?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

const PERMISSION: Readonly<Record<string, string>> = {
  'network.send': 'Uses the internet',
  'files.write': 'Offers you a file to save',
};

function Permissions({ step }: { readonly step: Step }) {
  const manifest = registry.get(step.type, step.typeVersion)?.manifest;
  if (!manifest) return null;
  const review = reviewWorkflow({ nodes: [step] }, registry);
  const effect = resolveSideEffects(manifest, step.config);
  const where = review.hosts.join(', ') || 'The address is decided when it runs';
  return (
    <ul>
      {manifest.permissions.map((p) => (
        <Row
          key={p}
          title={PERMISSION[p] ?? p}
          {...(p === 'network.send' && step.config['url'] ? { detail: where } : {})}
        />
      ))}
      {manifest.permissions.length === 0 && <Row title="Needs no permissions" />}
      <Row
        title={
          effect === 'external'
            ? 'Can change something at another service'
            : 'Changes nothing at any other service'
        }
      />
    </ul>
  );
}

function Name({ step, onRename }: { readonly step: Step; onRename(name: string): void }) {
  const [typed, setTyped] = useState({ from: step.name, text: step.name });
  if (typed.from !== step.name) setTyped({ from: step.name, text: step.name });
  return (
    <TextField
      label="Name"
      maxLength={MAX_NAME}
      value={typed.text}
      onChange={(e) => {
        const name = e.target.value.trim();
        setTyped({ from: name || step.name, text: e.target.value });
        if (name) onRename(name);
      }}
      {...(typed.text.trim() ? {} : { error: 'Give the step a name.' })}
    />
  );
}

export interface InspectorProps {
  readonly workflow: Workflow;
  readonly step: Step;
  readonly issues: readonly Issue[];
  readonly readOnly: boolean;
  change(change: StepChange, key: string): void;
  move(way: 'earlier' | 'later'): void;
  remove(): void;
  add(at: Place): void;
}

export function Inspector({
  workflow,
  step,
  issues,
  readOnly,
  change,
  move,
  remove,
  add,
}: InspectorProps) {
  const [picking, setPicking] = useState<(text: string) => void>();
  const help = useMemo(
    () => ({ workflow, pick: (use: (text: string) => void) => setPicking(() => use) }),
    [workflow],
  );
  const kind = kindOf(step);
  const manifest = registry.get(step.type, step.typeVersion)?.manifest;
  const said = (field: string): Said => {
    // A problem deeper inside, such as in one header, is said at the nearest field that shows.
    const found = issues.filter(
      (i) => i.field === field || (i.field?.startsWith(`${field}/`) && i.field !== field),
    );
    const error = found.find((i) => i.kind !== 'todo');
    const todo = found.find((i) => i.kind === 'todo');
    return { ...(error ? { error: error.text } : {}), ...(todo ? { todo: todo.text } : {}) };
  };
  const elsewhere = issues.filter((i) => !i.field);
  const set = (key: string, value: unknown) =>
    change({ config: withField(step.config, key, value) }, `${step.id}/${key}`);
  const replace = (config: Config, key: string) => change({ config }, key);
  const Config = CONFIG[step.type];
  const at = placeOf(workflow, step.id);
  const before = at && stepOf(workflow, at.node);
  const { fields, open } = outputOf(step, 'main');
  const settings = step.settings ?? {};
  const setSetting = (key: 'timeoutMs' | 'retry', value: unknown) =>
    change({ settings: withField(settings, key, value) }, `${step.id}/settings/${key}`);
  const onError = childrenAt(workflow, { node: step.id, port: 'error' });
  const seconds = (ms: number) => Math.round(ms / 100) / 10;

  return (
    <EditorHelp value={help}>
      <fieldset className="inspector" disabled={readOnly}>
        <legend className="visually-hidden">Settings of {step.name}</legend>
        {elsewhere.map((i) => (
          <Notice key={i.text} tone={i.kind === 'error' ? 'error' : 'warning'} title={i.text} />
        ))}
        <Section title="Overview">
          {kind && (
            <p className="field-hint">
              {kind.name}. {kind.does}
            </p>
          )}
          <Name
            key={step.id}
            step={step}
            onRename={(name) => change({ name }, `${step.id}/name`)}
          />
          <TextArea
            label="Notes"
            hint="Only for you. They don’t change what the step does."
            rows={2}
            maxLength={2000}
            value={step.notes ?? ''}
            onChange={(e) => change({ notes: e.target.value }, `${step.id}/notes`)}
          />
        </Section>
        <Section title="Configuration">
          {Config ? (
            <Config key={step.id} config={step.config} set={set} replace={replace} said={said} />
          ) : (
            <p>This version of NEXUS doesn’t know this kind of step.</p>
          )}
        </Section>
        {before && (
          <Section title="Input mapping">
            <p>
              Runs after <strong>{before.name}</strong>
              {PORT_LABEL[at.port] ? `, ${(PORT_LABEL[at.port] as string).toLowerCase()}` : ''}. It
              can use:
            </p>
            <ul>
              {sourcesFor(workflow, step.id).map((s) => (
                <Row
                  key={s.step.id}
                  title={s.step.name}
                  detail={s.fields.map(pathText).join(', ') || 'Everything it gives'}
                />
              ))}
            </ul>
          </Section>
        )}
        <Section title="Output">
          {step.type === 'core.condition' ? (
            <p>Passes on what it received, to one of its two branches.</p>
          ) : (
            <ul>
              {fields.map((f) => (
                <Row key={pathText(f)} title={pathText(f)} />
              ))}
              {fields.length === 0 && (
                <Row title={open.length ? 'Whatever it is given or reads' : 'One text'} />
              )}
            </ul>
          )}
        </Section>
        <Section title="Permissions">
          <Permissions step={step} />
        </Section>
        <Section title="Advanced" open={false}>
          {step.type === 'core.http-request' && (
            <>
              <SelectField
                label="Read the answer as"
                value={(step.config['responseFormat'] as string | undefined) ?? 'auto'}
                onChange={(e) => set('responseFormat', e.target.value)}
              >
                <option value="auto">Automatic</option>
                <option value="json">Data (JSON)</option>
                <option value="text">Text</option>
                <option value="base64">Other file, as base64 text</option>
              </SelectField>
              <Switch
                label="An error answer (400 and up) fails the step"
                checked={step.config['failOnHttpError'] !== false}
                onChange={(v) => set('failOnHttpError', v ? undefined : false)}
              />
            </>
          )}
          {manifest?.timeouts && (
            <>
              <NumberField
                label="Time limit in seconds"
                min={0.1}
                max={seconds(manifest.timeouts.maxMs)}
                value={seconds(settings.timeoutMs ?? manifest.timeouts.defaultMs)}
                onChange={(v) => setSetting('timeoutMs', Math.round(v * 1000))}
              />
              <SelectField
                label="Tries in total"
                hint="NEXUS tries again only when that is safe. It never repeats something that may already have happened."
                value={String(settings.retry?.maxAttempts ?? 1)}
                onChange={(e) =>
                  setSetting(
                    'retry',
                    e.target.value === '1' ? undefined : { maxAttempts: Number(e.target.value) },
                  )
                }
              >
                <option value="1">1, no retries</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </SelectField>
            </>
          )}
          {manifest?.ports.outputs.includes('error') && (
            <div className="field">
              <span className="field-label">If this step fails</span>
              <p className="field-hint">
                {onError[0]
                  ? `The workflow goes on with “${onError[0].name}”.`
                  : 'The workflow stops there.'}
              </p>
              {onError.length === 0 && (
                <div>
                  <Button icon="add" onClick={() => add({ node: step.id, port: 'error' })}>
                    Add a step for when it fails
                  </Button>
                </div>
              )}
            </div>
          )}
          <p className="field-hint">ID in the workflow file: {step.id}</p>
        </Section>
        {at && (
          <div className="inspector-actions">
            <Button
              disabled={!canMove(workflow, step.id, 'earlier')}
              onClick={() => move('earlier')}
            >
              Move earlier
            </Button>
            <Button disabled={!canMove(workflow, step.id, 'later')} onClick={() => move('later')}>
              Move later
            </Button>
            <Button kind="danger" onClick={remove}>
              Delete step
            </Button>
          </div>
        )}
      </fieldset>
      <Picker
        workflow={workflow}
        stepId={step.id}
        open={picking !== undefined}
        onClose={() => setPicking(undefined)}
        onPick={(text) => {
          picking?.(text);
          setPicking(undefined);
        }}
      />
    </EditorHelp>
  );
}

export function InspectorHead({
  step,
  closeLabel,
  onClose,
}: {
  readonly step: Step;
  readonly closeLabel: string;
  onClose(): void;
}) {
  const kind = kindOf(step);
  return (
    <div className="dialog-head">
      <h2 tabIndex={-1} className="inspector-title">
        {kind && <Icon name={kind.icon} />}
        {step.name}
      </h2>
      <IconButton icon="close" label={closeLabel} onClick={onClose} />
    </div>
  );
}
