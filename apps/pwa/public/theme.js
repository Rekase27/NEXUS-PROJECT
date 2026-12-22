// Runs before the first paint, so the app never flashes the wrong theme.
// The choice is a display preference, not user data; nothing else is kept in
// localStorage (database spec §6.1).
(() => {
  const KEY = 'nexus.theme';
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const read = () => {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
      return 'system';
    }
  };
  let choice = read();
  const apply = () => {
    const theme = choice === 'system' ? (dark.matches ? 'dark' : 'light') : choice;
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#151619' : '#f7f7f5');
  };
  dark.addEventListener('change', apply);
  window.nexusTheme = {
    get: () => choice,
    set: (next) => {
      choice = next;
      try {
        if (next === 'system') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, next);
      } catch {
        // The choice still applies until the app closes.
      }
      apply();
    },
  };
  apply();
})();
