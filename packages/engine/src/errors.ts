/** Building normalized errors (connector spec §9). */
import type { ErrorCategory, JsonValue, NexusError } from './types.js';

export interface ErrorExtras {
  readonly hint?: string;
  readonly retryable?: boolean;
  readonly outcome?: NexusError['outcome'];
  readonly details?: { readonly [key: string]: JsonValue };
}

export function nexusError(
  code: string,
  message: string,
  category: ErrorCategory,
  extra: ErrorExtras = {},
): NexusError {
  return {
    code,
    message,
    category,
    retryable: extra.retryable ?? false,
    outcome: extra.outcome ?? 'none',
    ...(extra.hint === undefined ? {} : { hint: extra.hint }),
    ...(extra.details === undefined ? {} : { details: extra.details }),
  };
}

/** A bug: reported with an error ID for the logs (connector spec §9). */
export function internalError(errorId: string, message: string): NexusError {
  return nexusError('INTERNAL', `${message} (error ${errorId})`, 'internal', {
    hint: 'This is a fault in NEXUS, not in the workflow. Share the error ID if you report it.',
    details: { errorId },
  });
}

/** The value sent on an `error` port (workflow spec §5.3). */
export function errorOutput(error: NexusError, input: JsonValue): JsonValue {
  return { error: JSON.parse(JSON.stringify(error)) as JsonValue, input };
}
