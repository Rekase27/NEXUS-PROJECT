/**
 * Validation problems. Every problem uses the connector spec's error shape
 * (§9) plus `path`, a JSON Pointer to the field at fault (workflow spec §9).
 *
 * Diagnosis (D-073, following the Handover's approved failure architecture,
 * EX-01 and EX-02 and "explainable failure diagnosis"):
 * - a structured `fingerprint` (code, node type, field), not message text
 *   alone, so failures can be compared and recognised later;
 * - a plain `message` (what was found) kept apart from the `hint` (what to do);
 * - an `assessment`: a validation problem is always a likely workflow problem;
 * - `details` holds the evidence: the rule, the limit and the value found.
 * The report is complete without AI. AI may explain it later, but can never
 * override it: these deterministic checks decide.
 */
export type ValidationCode =
  | 'SCHEMA_INVALID'
  | 'SCHEMA_TOO_NEW'
  | 'DUPLICATE_ID'
  | 'UNKNOWN_NODE_TYPE'
  | 'UNSUPPORTED_TYPE_VERSION'
  | 'CONFIG_INVALID'
  | 'TRIGGER_MISSING'
  | 'TRIGGER_MULTIPLE'
  | 'EDGE_INVALID'
  | 'UNKNOWN_PORT'
  | 'INPUT_MULTIPLE_EDGES'
  | 'CYCLE'
  | 'UNREACHABLE_NODE'
  | 'REFERENCE_INVALID'
  | 'REFERENCE_NOT_UPSTREAM'
  | 'UNKNOWN_VARIABLE'
  | 'SECRET_IN_DEFINITION'
  | 'FORBIDDEN_HEADER'
  | 'LIMIT_EXCEEDED'
  | 'CAPABILITY_MISSING'
  | 'TEMPLATE_NOT_ALLOWED';

export interface Problem {
  readonly code: ValidationCode;
  readonly severity: 'error' | 'warning';
  readonly category: 'validation' | 'capability';
  /** What was found, in plain language. Never contains secret values. */
  readonly message: string;
  /** What the user can do. */
  readonly hint?: string;
  /** JSON Pointer to the field at fault. */
  readonly path: string;
  readonly nodeId?: string;
  readonly nodeType?: string;
  /** Evidence: the rule, the limit and the value found. */
  readonly details?: Record<string, unknown>;
  /** Cause assessment (Handover): validation problems are always the workflow's. */
  readonly assessment?: 'likely-workflow-problem';
  /** Stable identity for recognising the same problem again (Handover EX-02). */
  readonly fingerprint: string;
}

export interface ProblemInput {
  code: ValidationCode;
  message: string;
  path: string;
  hint?: string | undefined;
  severity?: 'error' | 'warning';
  nodeId?: string | undefined;
  nodeType?: string | undefined;
  details?: Record<string, unknown> | undefined;
}

export function problem(input: ProblemInput): Problem {
  const category = input.code === 'CAPABILITY_MISSING' ? 'capability' : 'validation';
  const shape = input.path.replace(/\/[0-9]+(?=\/|$)/g, '/*');
  const out: {
    -readonly [K in keyof Problem]: Problem[K];
  } = {
    code: input.code,
    severity: input.severity ?? 'error',
    category,
    message: input.message,
    path: input.path,
    fingerprint: `${input.code}|${input.nodeType ?? '-'}|${shape}`,
  };
  if (input.hint !== undefined) out.hint = input.hint;
  if (input.nodeId !== undefined) out.nodeId = input.nodeId;
  if (input.nodeType !== undefined) out.nodeType = input.nodeType;
  if (input.details !== undefined) out.details = input.details;
  if (category === 'validation') out.assessment = 'likely-workflow-problem';
  return out;
}
