export type ThemeSetting = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export function resolveTheme(setting: ThemeSetting, systemDark: boolean): Theme {
  if (setting === 'system') return systemDark ? 'dark' : 'light';
  return setting;
}

/**
 * Keeps the page's `data-theme` in step with the user's setting, following the system while the setting says so.
 * `onChange` runs whenever the theme on screen actually changes.
 */
export function createTheme(initial: ThemeSetting, onChange: (theme: Theme) => void) {
  const system = matchMedia('(prefers-color-scheme: dark)');
  let setting = initial;
  const apply = () => {
    const theme = resolveTheme(setting, system.matches);
    if (document.documentElement.dataset.theme === theme) return;
    document.documentElement.dataset.theme = theme;
    onChange(theme);
  };
  system.addEventListener('change', apply);
  apply();
  return {
    set(next: ThemeSetting) {
      setting = next;
      apply();
    },
  };
}
