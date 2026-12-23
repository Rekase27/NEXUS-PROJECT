/** Where a step's details open, and moving the focus back to its step. */
import { useSyncExternalStore } from 'react';

const WIDE = matchMedia('(width >= 1000px)');
const onWide = (listener: () => void) => {
  WIDE.addEventListener('change', listener);
  return () => WIDE.removeEventListener('change', listener);
};
/** Room for the details beside the steps; otherwise they open as a sheet. */
export const useWide = () => useSyncExternalStore(onWide, () => WIDE.matches);

/**
 * At once where it can be, so that a quick Tab isn't pulled back. Behind a
 * sheet nothing takes the focus until the sheet has closed.
 */
export function focusStep(id: string | undefined): void {
  const focus = () => {
    const step = document.querySelector<HTMLElement>(`[data-step="${id}"]`);
    step?.focus();
    return step !== null && step === document.activeElement;
  };
  if (!focus()) requestAnimationFrame(focus);
}
