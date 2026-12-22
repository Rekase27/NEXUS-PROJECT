/**
 * The shared components (Handover §5). Native elements underneath, so touch,
 * keyboard and VoiceOver behave as the device's user expects.
 */
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './Icon.js';
import './ui.css';

export { Icon, type IconName } from './Icon.js';

// ------------------------------------------------------------ buttons

type NativeButton = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'>;

export function Button({
  kind = 'secondary',
  icon,
  children,
  ...rest
}: NativeButton & {
  readonly kind?: 'primary' | 'secondary' | 'quiet' | 'danger';
  readonly icon?: IconName;
}) {
  return (
    <button type="button" className="button" data-kind={kind} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  ...rest
}: Omit<NativeButton, 'children'> & { readonly icon: IconName; readonly label: string }) {
  return (
    <button
      type="button"
      className="button"
      data-kind="quiet"
      data-icon-only=""
      aria-label={label}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  );
}

// ------------------------------------------------------------ fields

interface FieldProps {
  readonly label: string;
  readonly hint?: string;
  /** What is wrong and how to fix it. */
  readonly error?: string;
  /** What is still to fill in: said calmly, because nothing went wrong. */
  readonly todo?: string;
}

function Field({
  id,
  label,
  hint,
  error,
  todo,
  children,
}: FieldProps & { readonly id: string; readonly children: ReactNode }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-error`}>
          <Icon name="error" />
          {error}
        </p>
      )}
      {todo && !error && (
        <p className="field-todo" id={`${id}-todo`}>
          {todo}
        </p>
      )}
    </div>
  );
}

const describedBy = (id: string, { hint, error, todo }: FieldProps) => ({
  'aria-describedby':
    [hint && `${id}-hint`, error ? `${id}-error` : todo && `${id}-todo`]
      .filter(Boolean)
      .join(' ') || undefined,
  'aria-invalid': error ? true : undefined,
});

/** Splits what the field says from what the control gets. */
function fieldOf<T extends FieldProps>({ label, hint, error, todo, ...rest }: T) {
  return {
    rest,
    field: {
      label,
      ...(hint ? { hint } : {}),
      ...(error ? { error } : {}),
      ...(todo ? { todo } : {}),
    },
  };
}

export function TextField(
  props: FieldProps & Omit<ComponentPropsWithRef<'input'>, 'className' | 'id'>,
) {
  const id = useId();
  const { field, rest } = fieldOf(props);
  return (
    <Field id={id} {...field}>
      <input id={id} className="input" {...describedBy(id, field)} {...rest} />
    </Field>
  );
}

export function TextArea(
  props: FieldProps & Omit<ComponentPropsWithRef<'textarea'>, 'className' | 'id'>,
) {
  const id = useId();
  const { field, rest } = fieldOf(props);
  return (
    <Field id={id} {...field}>
      <textarea id={id} className="input" rows={3} {...describedBy(id, field)} {...rest} />
    </Field>
  );
}

export function SelectField(
  props: FieldProps & Omit<ComponentPropsWithRef<'select'>, 'className' | 'id'>,
) {
  const id = useId();
  const { field, rest } = fieldOf(props);
  return (
    <Field id={id} {...field}>
      <select id={id} className="input" {...describedBy(id, field)} {...rest} />
    </Field>
  );
}

interface ToggleProps {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  onChange(checked: boolean): void;
}

export function Checkbox({ label, checked, disabled, onChange }: ToggleProps) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** For a setting that applies at once. */
export function Switch({ label, checked, disabled, onChange }: ToggleProps) {
  return (
    <label className="check">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  hideLabel = false,
  onChange,
}: {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  onChange(value: T): void;
}) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend className={hideLabel ? 'visually-hidden' : undefined}>{label}</legend>
      <div className="segmented-options">
        {options.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ------------------------------------------------------------ surfaces

export function Panel({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 className="panel-title" id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A named fact, with its state on the right. */
export function Row({
  title,
  detail,
  children,
}: {
  readonly title: string;
  readonly detail?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <li className="row">
      <div>
        <div>{title}</div>
        {detail && <div className="row-detail">{detail}</div>}
      </div>
      {children && <div className="row-end">{children}</div>}
    </li>
  );
}

export function Dialog({
  title,
  open,
  onClose,
  actions,
  tall = false,
  children,
}: {
  readonly title: string;
  readonly open: boolean;
  /** Fills a phone's height, for content that is long or changes. */
  readonly tall?: boolean;
  onClose(): void;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // The browser traps focus, closes on Escape and returns focus afterwards.
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="dialog"
      data-tall={tall ? '' : undefined}
      aria-labelledby={id}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose(); // Not a dialog opened from this one.
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // A tap outside the sheet.
      }}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <IconButton icon="close" label="Close" onClick={onClose} />
      </div>
      <div className="dialog-body">{children}</div>
      {actions && <div className="dialog-actions">{actions}</div>}
    </dialog>
  );
}

// ------------------------------------------------------------ status

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/** Always an icon and a word: colour never carries the meaning alone. */
export function Badge({
  tone,
  icon,
  children,
}: {
  readonly tone: Tone;
  readonly icon: IconName;
  readonly children: ReactNode;
}) {
  return (
    <span className="badge" data-tone={tone}>
      <Icon name={icon} />
      {children}
    </span>
  );
}

/** The five labels every capability carries (D-045). */
export type Capability = 'available' | 'simulated' | 'planned' | 'unavailable' | 'limited';

const CAPABILITY: Record<Capability, { tone: Tone; icon: IconName; text: string }> = {
  available: { tone: 'success', icon: 'check', text: 'Available' },
  simulated: { tone: 'info', icon: 'simulated', text: 'Simulated' },
  planned: { tone: 'neutral', icon: 'clock', text: 'Planned' },
  unavailable: { tone: 'error', icon: 'unavailable', text: 'Unavailable' },
  limited: { tone: 'warning', icon: 'limited', text: 'Platform-limited' },
};

export function CapabilityLabel({ is }: { readonly is: Capability }) {
  const { tone, icon, text } = CAPABILITY[is];
  return (
    <Badge tone={tone} icon={icon}>
      {text}
    </Badge>
  );
}

const NOTICE_ICON: Record<Tone, IconName> = {
  neutral: 'limited',
  info: 'limited',
  success: 'check',
  warning: 'warning',
  error: 'error',
};

export function Notice({
  tone,
  title,
  children,
}: {
  readonly tone: Tone;
  readonly title: string;
  readonly children?: ReactNode;
}) {
  return (
    <div className="notice" role={tone === 'error' ? 'alert' : undefined}>
      <span data-tone={tone}>
        <Icon name={NOTICE_ICON[tone]} />
      </span>
      <div className="notice-body">
        <p className="notice-title">{title}</p>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
      {action}
    </div>
  );
}

export function Loading({ children }: { readonly children: ReactNode }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {children}
    </div>
  );
}
