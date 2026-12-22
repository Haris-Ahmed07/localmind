import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
const STORAGE_KEY = 'aiServer.theme';
const PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

function readPreference(): ThemePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return PREFERENCES.find((value) => value === stored) ?? 'system';
}

function apply(preference: ThemePreference): void {
  const light = preference === 'light' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
}

/** Theme preference with a "system" default. The inline script in index.html sets the first paint. */
export function useTheme(): { preference: ThemePreference; setPreference: (value: ThemePreference) => void } {
  const [preference, setState] = useState<ThemePreference>(readPreference);

  useEffect(() => {
    apply(preference);
    if (preference !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (): void => apply('system');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [preference]);

  const setPreference = useCallback((value: ThemePreference): void => {
    localStorage.setItem(STORAGE_KEY, value);
    setState(value);
  }, []);
  return { preference, setPreference };
}
