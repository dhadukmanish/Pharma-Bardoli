/**
 * Light / dark, remembered.
 *
 * daisyUI's own `theme-controller` class flips the theme with no JavaScript at all, but it
 * cannot remember the choice across a reload - so the theme is set on <html> here and
 * stored. The initial value is applied in index.html before the app renders, otherwise a
 * dark-theme user gets a white flash on every load.
 */

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const STORAGE_KEY = 'bpa-theme';
const LIGHT = 'bpa-light';
const DARK = 'bpa-dark';

export const readStoredTheme = (): string => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === LIGHT || saved === DARK) return saved;
  } catch {
    // Private browsing, or storage disabled. The system preference is a fine answer.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;
};

export const ThemeToggle = () => {
  const [theme, setTheme] = useState<string>(() => {
    return document.documentElement.getAttribute('data-theme') ?? LIGHT;
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Not being able to remember the choice is not a reason to refuse to make it.
    }
  }, [theme]);

  const dark = theme === DARK;

  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? LIGHT : DARK)}
      className="btn btn-ghost btn-sm btn-square"
      aria-label={dark ? 'Switch to the light theme' : 'Switch to the dark theme'}
      title={dark ? 'Light theme' : 'Dark theme'}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
};
