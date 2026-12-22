/** What this device and window can do, and whether the app is ready offline. */
import { useSyncExternalStore } from 'react';

export type OfflineState = 'preparing' | 'ready' | 'update-waiting' | 'unavailable';

let offline: OfflineState = 'preparing';
const listeners = new Set<() => void>();
const setOffline = (next: OfflineState) => {
  offline = next;
  for (const l of listeners) l();
};

export function useOffline(): OfflineState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => offline,
  );
}

/** Keeps the app's own files on the device. A new version waits; see sw.template.js. */
export async function prepareOffline(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    setOffline('unavailable');
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      updateViaCache: 'none',
    });
    const report = () =>
      setOffline(
        registration.waiting && registration.active
          ? 'update-waiting'
          : registration.active
            ? 'ready'
            : 'preparing',
      );
    const follow = (worker: ServiceWorker | null) =>
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'redundant' && !registration.active) setOffline('unavailable');
        else report();
      });
    follow(registration.installing);
    registration.addEventListener('updatefound', () => follow(registration.installing));
    report();
  } catch {
    setOffline('unavailable');
  }
}

/** True in the app opened from the Home Screen; a Safari tab has separate storage (C-114). */
export function isInstalled(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}
