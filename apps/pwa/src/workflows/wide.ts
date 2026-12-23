/** Where a step's details open, and moving the focus back to its step. */
import { useSyncExternalStore } from 'react';

const WIDE = matchMedia('(width >= 1000px)');
const onWide = (listener: () => void) => {
  WIDE.addEventListener('change', listener);
  return () => WIDE.removeEventListener('change', listener);
};
/** Room for the details beside the steps; otherwise they open as a sheet. */
export const useWide = () => useSyncExternalStore(onWide, () => WIDE.matches);

export const focusStep = (id: string | undefined) =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-step="${id}"]`)?.focus());
