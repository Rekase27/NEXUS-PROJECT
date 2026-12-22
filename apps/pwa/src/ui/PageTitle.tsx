import { useEffect, useRef, type ReactNode } from 'react';

let moved = false;
if (typeof window !== 'undefined') addEventListener('hashchange', () => (moved = true));

/** The page's heading. After a move, reading and tabbing start from it. */
export function PageTitle({ children }: { readonly children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!moved) return; // The app just opened: leave the focus to the browser.
    scrollTo(0, 0);
    ref.current?.focus();
  }, []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}
