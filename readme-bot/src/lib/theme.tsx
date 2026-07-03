'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ThemeMode, ResolvedTheme } from './types';

// ─────────────────────────────────────────────────────────────────────────────
// THEME PROVIDER
// Mode 'system' | 'light' | 'dark' persisted in localStorage['rb-theme'].
// Applies the *resolved* theme to <html data-theme="…">. When mode === 'system'
// it follows prefers-color-scheme and listens for changes.
// A no-flash inline script in layout.tsx sets data-theme before hydration; this
// provider keeps it in sync afterwards.
// ─────────────────────────────────────────────────────────────────────────────

export const THEME_STORAGE_KEY = 'rb-theme';

interface ThemeContextValue {
  /** User's chosen mode. */
  mode: ThemeMode;
  /** Theme actually applied to the document. */
  resolved: ResolvedTheme;
  /** Change the mode (persists + applies). */
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function readStoredMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* ignore */
  }
  return 'system';
}

function resolve(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? getSystemTheme() : mode;
}

function applyTheme(resolved: ResolvedTheme) {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', resolved);
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [resolved, setResolved] = useState<ResolvedTheme>('dark');

  // Hydrate from storage after mount (avoids SSR mismatch; the inline script
  // already set the correct data-theme on first paint).
  useEffect(() => {
    const stored = readStoredMode();
    setModeState(stored);
    const r = resolve(stored);
    setResolved(r);
    applyTheme(r);
  }, []);

  // Follow the system preference while in 'system' mode.
  useEffect(() => {
    if (mode !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      const r = getSystemTheme();
      setResolved(r);
      applyTheme(r);
    };
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
    const r = resolve(next);
    setResolved(r);
    applyTheme(r);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, setMode }),
    [mode, resolved, setMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
