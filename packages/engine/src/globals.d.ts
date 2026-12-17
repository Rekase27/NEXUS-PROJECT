// The few web-platform globals the engine uses internally. Node 22+ and every
// supported browser have them, so no Node or DOM types are needed (ADR-0003 §1).
// None of them appears in the engine's public types.
declare function setTimeout(handler: () => void, ms: number): unknown;
declare function clearTimeout(handle: unknown): void;
declare class AbortController {
  readonly signal: import('./types.js').AbortSignalLike;
  abort(reason?: unknown): void;
}
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
