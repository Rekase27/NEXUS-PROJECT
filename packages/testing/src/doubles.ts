/**
 * Test doubles (testing standards §5.2, §6): a fake clock, seeded IDs, an
 * HTTP double and two file doubles. Synthetic data only; nothing leaves the
 * process. They run unchanged in Node and in browsers.
 */
import type {
  AbortReason,
  AbortSignalLike,
  Clock,
  FileOutputAdapter,
  FileResult,
  FileWrite,
  HttpAdapter,
  HttpRequestSpec,
  HttpResult,
  IdKind,
  IdSource,
  JsonValue,
} from '@nexus/engine';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ------------------------------------------------------------ clock

export interface FakeClock extends Clock {
  readonly start: number;
  /** Every sleep, in order: the backoff waits the engine chose. */
  readonly slept: number[];
  /** Moves time to the earliest pending timer and fires it. False if none. */
  fireNextTimer(): boolean;
  pendingTimers(): number;
}

export function fakeClock(start = Date.UTC(2026, 11, 12, 9, 0, 0)): FakeClock {
  let now = start;
  let seq = 0;
  const timers = new Map<number, { due: number; resolve: () => void }>();
  const fireDue = () => {
    for (const [id, t] of [...timers].sort((a, b) => a[1].due - b[1].due)) {
      if (t.due <= now) {
        timers.delete(id);
        t.resolve();
      }
    }
  };
  const slept: number[] = [];
  return {
    start,
    slept,
    now: () => now,
    sleep(ms) {
      slept.push(ms);
      now += ms;
      fireDue();
      return Promise.resolve();
    },
    timer(ms) {
      const id = ++seq;
      const promise = new Promise<void>((resolve) => timers.set(id, { due: now + ms, resolve }));
      return { promise, cancel: () => void timers.delete(id) };
    },
    fireNextTimer() {
      const next = [...timers.values()].sort((a, b) => a.due - b.due)[0];
      if (!next) return false;
      now = Math.max(now, next.due);
      fireDue();
      return true;
    },
    pendingTimers: () => timers.size,
  };
}

/** A real clock, for the browser page and manual runs. */
export function systemClock(): Clock {
  return {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timer(ms) {
      let cancelled = false;
      let fire: () => void = () => undefined;
      const promise = new Promise<void>((resolve) => (fire = resolve));
      setTimeout(() => !cancelled && fire(), ms);
      return { promise, cancel: () => (cancelled = true) };
    },
  };
}

/** Readable IDs in a fixed order, so runs are reproducible (ID format is Open). */
export function seededIds(): IdSource {
  const counts: Partial<Record<IdKind, number>> = {};
  return {
    next(kind) {
      const n = (counts[kind] ?? 0) + 1;
      counts[kind] = n;
      return `${kind}_${String(n).padStart(4, '0')}`;
    },
  };
}

// ------------------------------------------------------------ HTTP

/**
 * One recorded answer. The last one for a route repeats.
 * - `before-send`: nothing left the runtime (connection refused).
 * - `after-send`: the request may have arrived; the connection dropped.
 * - `hang`: the request arrived and no answer comes; the double waits for the node's signal.
 * - `stuck`: like `hang`, but ignores the signal too (a node that won't stop).
 * - `blocked`: the browser couldn't reach the server, or CORS refused (C-131); proven not sent.
 * - `throw`: the adapter itself throws (a bug), after the request arrived.
 */
export type HttpStep =
  | {
      readonly status: number;
      readonly statusText?: string;
      readonly headers?: Readonly<Record<string, string>>;
      /** A string is sent as text; anything else as JSON. */
      readonly body?: JsonValue;
      /** A body of this many bytes, instead of `body`. */
      readonly bodyBytes?: number;
    }
  | { readonly fail: 'before-send' | 'after-send' | 'hang' | 'stuck' | 'blocked' | 'throw' };

export interface Arrival {
  readonly key: string;
  readonly body?: string;
}

export interface HttpDouble extends HttpAdapter {
  /** Every request that reached the destination, in order. */
  readonly world: Arrival[];
  readonly attempts: string[];
}

export interface HttpDoubleOptions {
  /** Called when a request reaches the destination, before it is answered. */
  readonly onArrive?: (arrival: Arrival) => Promise<void> | void;
  /** Drives a fake clock while a request hangs. */
  readonly clock?: FakeClock;
}

function abortCode(signal: AbortSignalLike): 'TIMEOUT' | 'CANCELLED' {
  return (signal.reason as AbortReason | undefined)?.code ?? 'CANCELLED';
}

/** Runs the fake clock forward, one timer at a time, until `done` settles. */
function drive(clock: FakeClock | undefined, done: () => boolean, rounds = 4): void {
  if (!clock) return;
  let left = rounds;
  const tick = () => {
    if (done() || left-- <= 0) return;
    clock.fireNextTimer();
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

export function httpDouble(
  routes: Readonly<Record<string, readonly HttpStep[]>>,
  options: HttpDoubleOptions = {},
): HttpDouble {
  const served: Record<string, number> = {};
  const world: Arrival[] = [];
  const attempts: string[] = [];
  return {
    world,
    attempts,
    async send(req: HttpRequestSpec, signal: AbortSignalLike): Promise<HttpResult> {
      const key = `${req.method} ${req.url}`;
      attempts.push(key);
      const list = routes[key];
      if (!list || list.length === 0)
        return {
          kind: 'failed',
          sent: false,
          reason: 'network',
          message: `No route for ${key} in the double.`,
        };
      const i = served[key] ?? 0;
      served[key] = i + 1;
      const step = list[Math.min(i, list.length - 1)] as HttpStep;
      if ('fail' in step && step.fail === 'before-send')
        return { kind: 'failed', sent: false, reason: 'network', message: 'connection refused' };
      if ('fail' in step && step.fail === 'blocked')
        return {
          kind: 'failed',
          sent: false,
          reason: 'blocked-or-unreachable',
          message: 'Failed to fetch',
        };
      if (signal.aborted)
        return { kind: 'failed', sent: false, reason: 'aborted', message: abortCode(signal) };

      const arrival: Arrival = { key, ...(req.body ? { body: decoder.decode(req.body) } : {}) };
      world.push(arrival);
      await options.onArrive?.(arrival);

      if ('fail' in step) {
        if (step.fail === 'after-send')
          return { kind: 'failed', sent: 'maybe', reason: 'network', message: 'connection reset' };
        if (step.fail === 'throw') throw new Error('The adapter broke.');
        let settled = false;
        const result = new Promise<HttpResult>((resolve) => {
          if (step.fail === 'hang') {
            const stop = () => {
              settled = true;
              resolve({
                kind: 'failed',
                sent: 'maybe',
                reason: 'aborted',
                message: abortCode(signal),
              });
            };
            if (signal.aborted) stop();
            else signal.addEventListener('abort', stop, { once: true });
          }
          // `stuck` never resolves.
        });
        drive(options.clock, () => settled);
        return result;
      }
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(step.headers ?? {})) headers[k.toLowerCase()] = v;
      let body: Uint8Array;
      if (step.bodyBytes !== undefined) {
        body = new Uint8Array(step.bodyBytes).fill(0x61);
      } else if (step.body === undefined) {
        body = new Uint8Array(0);
      } else if (typeof step.body === 'string') {
        body = encoder.encode(step.body);
        headers['content-type'] ??= 'text/plain; charset=utf-8';
      } else {
        body = encoder.encode(JSON.stringify(step.body));
        headers['content-type'] ??= 'application/json';
      }
      return {
        kind: 'response',
        status: step.status,
        statusText: step.statusText ?? '',
        headers,
        body,
      };
    },
  };
}

// ------------------------------------------------------------ files

export interface SavedFile {
  readonly filename: string;
  readonly text: string;
  readonly bytes: number;
  readonly mimeType: string;
}

export interface FileDouble extends FileOutputAdapter {
  readonly capability: 'files.offer.download' | 'files.write.folder';
  readonly files: Map<string, SavedFile>;
}

export interface FileDoubleOptions {
  /** Files already in the folder. */
  readonly existing?: readonly string[];
  /** Fail every save: `false` proves nothing was written. */
  readonly failWith?: {
    readonly code: 'FILE_EXISTS' | 'FILE_WRITE_FAILED';
    readonly written: false | 'maybe';
  };
}

function keep(files: Map<string, SavedFile>, file: FileWrite, name: string): void {
  files.set(name, {
    filename: name,
    text: decoder.decode(file.bytes),
    bytes: file.bytes.length,
    mimeType: file.mimeType,
  });
}

/** The PWA: the file is kept with the run and offered for download (ESR-6). */
export function offeredFiles(options: FileDoubleOptions = {}): FileDouble {
  const files = new Map<string, SavedFile>();
  return {
    capability: 'files.offer.download',
    files,
    save(file: FileWrite): Promise<FileResult> {
      if (options.failWith)
        return Promise.resolve({
          kind: 'failed',
          ...options.failWith,
          message: 'The browser refused to keep the file.',
        });
      keep(files, file, file.filename);
      return Promise.resolve({ kind: 'saved', filename: file.filename, delivery: 'offered' });
    },
  };
}

/** The worker: the file goes into its output folder (D-038). */
export function folderFiles(options: FileDoubleOptions = {}): FileDouble {
  const files = new Map<string, SavedFile>();
  for (const name of options.existing ?? [])
    files.set(name, { filename: name, text: '', bytes: 0, mimeType: 'application/octet-stream' });
  const renamed = (name: string): string => {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let i = 1; ; i++) {
      const candidate = `${stem} (${i})${ext}`;
      if (!files.has(candidate)) return candidate;
    }
  };
  return {
    capability: 'files.write.folder',
    files,
    save(file: FileWrite): Promise<FileResult> {
      if (options.failWith)
        return Promise.resolve({
          kind: 'failed',
          ...options.failWith,
          message: 'The disk refused the write.',
        });
      let name = file.filename;
      if (files.has(name)) {
        if (file.ifExists === 'fail')
          return Promise.resolve({
            kind: 'failed',
            code: 'FILE_EXISTS',
            written: false,
            message: `${name} already exists.`,
          });
        if (file.ifExists === 'rename') name = renamed(name);
      }
      keep(files, file, name);
      return Promise.resolve({ kind: 'saved', filename: name, delivery: 'folder' });
    },
  };
}
