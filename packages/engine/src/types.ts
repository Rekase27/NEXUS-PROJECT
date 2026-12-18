/**
 * Public types of the engine and the node implementation contract
 * (connector spec §7 and §9; execution spec §5).
 */
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type ErrorCategory =
  | 'validation'
  | 'capability'
  | 'reference'
  | 'data'
  | 'network'
  | 'http'
  | 'timeout'
  | 'file'
  | 'cancelled'
  | 'internal';

/** connector spec §9. `outcome` is what the node knows about effects outside. */
export interface NexusError {
  readonly code: string;
  readonly message: string;
  readonly hint?: string;
  readonly category: ErrorCategory;
  /** Whether trying again could succeed. Not whether it is safe: that also needs `outcome`. */
  readonly retryable: boolean;
  readonly outcome: 'none' | 'uncertain' | 'applied';
  readonly nodeId?: string;
  readonly details?: { readonly [key: string]: JsonValue };
}

/** The part of AbortSignal the engine and nodes use; the platform's AbortSignal fits it. */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/** Why a node's signal fired. */
export interface AbortReason {
  readonly code: 'TIMEOUT' | 'CANCELLED';
}

export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
  /** Waits; used for retry backoff. */
  sleep(ms: number): Promise<void>;
  /** A cancellable timer; used for time limits. */
  timer(ms: number): { readonly promise: Promise<void>; cancel(): void };
}

export type IdKind = 'run' | 'attempt' | 'op' | 'error';

/** ID format and generation are Open (execution spec §5; database spec). */
export interface IdSource {
  next(kind: IdKind): string;
}

// ------------------------------------------------------------ adapters (architecture §4)

export interface HttpRequestSpec {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Uint8Array;
}

export type HttpResult =
  | {
      readonly kind: 'response';
      readonly status: number;
      readonly statusText: string;
      /** Lower-case names. */
      readonly headers: Readonly<Record<string, string>>;
      readonly body: Uint8Array;
    }
  | {
      readonly kind: 'failed';
      /**
       * `false` only when the adapter can prove nothing left the runtime (R1).
       * `'maybe'` whenever the request may have reached the server.
       */
      readonly sent: false | 'maybe';
      readonly reason:
        | 'network'
        | 'blocked-or-unreachable'
        | 'aborted'
        | 'too-large'
        /** The runtime refused the destination (security spec §8.2): `HOST_NOT_ALLOWED`. */
        | 'host-not-allowed';
      readonly message: string;
    };

export interface HttpAdapter {
  send(request: HttpRequestSpec, signal: AbortSignalLike): Promise<HttpResult>;
}

export interface FileWrite {
  /** The operation this write belongs to; adapters name temporary files by it. */
  readonly opId: string;
  readonly filename: string;
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly ifExists: 'rename' | 'overwrite' | 'fail';
}

export type FileResult =
  | { readonly kind: 'saved'; readonly filename: string; readonly delivery: 'folder' | 'offered' }
  | {
      readonly kind: 'failed';
      readonly code: 'FILE_EXISTS' | 'FILE_WRITE_FAILED';
      /** `false` only when the adapter can prove nothing was written. */
      readonly written: false | 'maybe';
      readonly message: string;
    };

/** What an interrupted file write is checked against (execution spec §10.5: file identity and content). */
export interface FileIntent {
  readonly opId: string;
  readonly filename: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly mimeType: string;
  readonly ifExists: 'rename' | 'overwrite' | 'fail';
}

export type FileVerification =
  /** The file is there with exactly the intended content. */
  | {
      readonly outcome: 'applied';
      readonly filename: string;
      readonly delivery: 'folder' | 'offered';
      readonly evidence: { readonly [key: string]: JsonValue };
    }
  /** Proven not written: nothing of it is left. */
  | { readonly outcome: 'not_applied'; readonly evidence: { readonly [key: string]: JsonValue } }
  | { readonly outcome: 'unknown'; readonly evidence: { readonly [key: string]: JsonValue } };

export interface FileOutputAdapter {
  save(file: FileWrite, signal: AbortSignalLike): Promise<FileResult>;
  /** Checks an interrupted write. Without it, an interrupted write is uncertain. */
  verify?(intent: FileIntent): Promise<FileVerification>;
}

export interface Adapters {
  readonly http?: HttpAdapter;
  readonly files?: FileOutputAdapter;
  readonly clock: Clock;
}

// ------------------------------------------------------------ the node contract (connector spec §7)

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
}

/** What an operation will do, recorded before it starts (no secret values). */
export interface OperationIntent {
  readonly kind: 'http' | 'file';
  readonly summary: { readonly [key: string]: JsonValue };
}

/**
 * Proposed answer to connector spec §7 rule 4's open gap: the intent record
 * also gives the node a way to mark the dispatch boundary (R1). The engine
 * works out the outcome from the node's result (D-075, OQ-6).
 */
export interface OperationHandle {
  readonly opId: string;
  /** Persists "may have been sent", right before the effect starts. */
  dispatching(): Promise<void>;
}

export interface NodeContext {
  /** The permanent Run ID (execution spec §5). */
  readonly executionId: string;
  /** The current Execution Attempt ID (ESR-3). */
  readonly attemptId: string;
  readonly nodeId: string;
  /** The alternative from requires.anyOf that matched (connector spec §4.4). */
  readonly matchedCapabilities: readonly string[];
  /** Fires on cancellation or timeout; `reason` is an AbortReason. */
  readonly signal: AbortSignalLike;
  readonly adapters: Adapters;
  readonly log: Logger;
  /** Required before any external or local side effect (connector spec §7 rule 4). */
  recordOperation(intent: OperationIntent): Promise<OperationHandle>;
}

export type NodeResult =
  | { readonly port: string; readonly value: JsonValue }
  /** `sent: false` proves the effect never left the runtime (R1). */
  | { readonly error: NexusError; readonly sent?: boolean };

/** A resolved config. Condition's rule values may hold the MISSING marker (workflow spec §6.3). */
export type ResolvedConfig = Readonly<Record<string, unknown>>;

export interface NodeImplementation {
  readonly type: string;
  readonly typeVersion: number;
  execute(ctx: NodeContext, input: JsonValue, config: ResolvedConfig): Promise<NodeResult>;
  /**
   * OQ-7 (D-078): the node's result when recovery proved its effect happened
   * but the result wasn't stored. Without it, such an effect goes to the user.
   */
  recoverOutput?(
    intent: JsonValue,
    verified: Extract<FileVerification, { outcome: 'applied' }>,
  ): { readonly port: string; readonly value: JsonValue } | undefined;
}
