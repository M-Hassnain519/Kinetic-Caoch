import { useEffect } from 'react';
import type { ThemePreference } from '../types/fitness';

export function applyThemePreference(theme: ThemePreference): void {
  const root = document.documentElement;
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  root.classList.toggle('dark', isDark);
  try {
    localStorage.setItem('kinetic_theme', theme);
  } catch {
    // ignore storage errors
  }
}

export function useThemeSync(theme: ThemePreference): void {
  useEffect(() => {
    applyThemePreference(theme);
    if (theme !== 'system') return;

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyThemePreference('system');
    media.addEventListener?.('change', handler);
    return () => media.removeEventListener?.('change', handler);
  }, [theme]);
}
