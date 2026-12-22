/** Keeps this window's runtime open, and reopens it after the system took it away. */
import { useSyncExternalStore } from 'react';
import { openAppRuntime, type AppRuntime } from './runtime.js';

export type Session =
  | { readonly kind: 'opening' }
  | { readonly kind: 'open'; readonly runtime: AppRuntime }
  /** Let go, because the browser put this window away. */
  | { readonly kind: 'closed' }
  | { readonly kind: 'failed'; readonly message: string };

let session: Session = { kind: 'closed' };
/** Still this one, after a wait? Someone may have closed or reopened it. */
const isCurrent = (other: Session) => session === other;
const listeners = new Set<() => void>();
function set(next: Session): void {
  session = next;
  for (const listener of listeners) listener();
}

export function useSession(): Session {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => session,
  );
}

async function open(): Promise<void> {
  if (session.kind === 'opening' || session.kind === 'open') return;
  const opening: Session = { kind: 'opening' };
  set(opening);
  try {
    const runtime = await openAppRuntime({ onLost: () => void reopen() });
    if (!isCurrent(opening)) return void runtime.close(); // Put away in the meantime.
    set({ kind: 'open', runtime });
    if (runtime.role === 'reader')
      runtime.whenFree().then(
        () => reopen(),
        () => undefined, // This window closed first.
      );
  } catch (error) {
    if (isCurrent(opening)) set({ kind: 'failed', message: (error as Error).message });
  }
}

/** Lets go at once: another window can take over, and a run here stops where it is. */
function close(): void {
  const was = session;
  set({ kind: 'closed' });
  if (was.kind === 'open') void was.runtime.close();
}

async function reopen(): Promise<void> {
  close();
  if (document.visibilityState === 'visible') await open();
}

export function retry(): void {
  void reopen();
}

/** Call once, when the app starts. */
export function startSession(): void {
  // The browser is putting this window away; it may never come back.
  addEventListener('pagehide', close);
  document.addEventListener('freeze', close);
  addEventListener('pageshow', () => void open());
  document.addEventListener('resume', () => void open());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void open();
  });
  void open();
}
