/**
 * One window runs NEXUS at a time (EX-06 C): a Web Lock, held for as long as
 * the window lives. The browser frees it when the window closes or crashes.
 * It is never taken from a window that holds it; if it is ever lost, the
 * store's owner generation stops the stale window (D-056).
 */
export interface WindowLock {
  release(): void;
}

function request(name: string, options: LockOptions): Promise<WindowLock | undefined> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, options, (lock) => {
        if (!lock) {
          resolve(undefined);
          return undefined;
        }
        return new Promise<void>((release) => resolve({ release }));
      })
      .catch(reject);
  });
}

const RETRIES = 5;

/**
 * The lock, or undefined when another window has it. Retried for half a
 * second: after a reload, the old page may take a moment to let go.
 */
export async function tryLock(name: string): Promise<WindowLock | undefined> {
  for (let i = 0; ; i++) {
    const lock = await request(name, { ifAvailable: true });
    if (lock || i === RETRIES) return lock;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Resolves once no window holds the lock. It doesn't keep it. */
export async function whenUnlocked(name: string, signal: AbortSignal): Promise<void> {
  (await request(name, { signal }))?.release();
}
