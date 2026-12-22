import { useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';

declare global {
  interface Window {
    /** Set by public/theme.js, which runs before the first paint. */
    readonly nexusTheme: { get(): ThemeChoice; set(choice: ThemeChoice): void };
  }
}

export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState(() => window.nexusTheme.get());
  return [
    choice,
    (next) => {
      window.nexusTheme.set(next);
      setChoice(next);
    },
  ];
}
