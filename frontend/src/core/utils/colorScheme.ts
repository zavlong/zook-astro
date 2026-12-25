/**
 * Color-scheme preference store.
 * Source of truth: <meta name="color-scheme"> (mapped to CSS `color-scheme` in tokens.css).
 * - "system" → no stored value, meta = "light dark"
 * - "light" / "dark" → stored literally in localStorage("color-scheme")
 * The inline script in index.html applies the stored value before first paint.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

export type ColorSchemePreference = 'system' | 'light' | 'dark';
export type ResolvedScheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';
const listeners = new Set<() => void>();

function readStored(): ColorSchemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

let current: ColorSchemePreference = typeof window === 'undefined' ? 'system' : readStored();

function writeMeta(pref: ColorSchemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.content = pref === 'system' ? 'light dark' : pref;
}

function emit(): void {
  listeners.forEach((l) => l());
}

export function setColorSchemePreference(pref: ColorSchemePreference): void {
  current = pref;
  writeMeta(pref);
  try {
    if (pref === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* storage blocked: scheme still applied for this page */
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    current = readStored();
    writeMeta(current);
    emit();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function useSystemScheme(): ResolvedScheme {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : true
  );
  useEffect(() => {
    if (!window.matchMedia) return;
    const mql = window.matchMedia(query);
    const onChange = () => setDark(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return dark ? 'dark' : 'light';
}

export function useColorScheme() {
  const preference = useSyncExternalStore(subscribe, () => current, () => 'system' as const);
  const system = useSystemScheme();
  const resolved: ResolvedScheme = preference === 'system' ? system : preference;
  return { preference, system, resolved, setPreference: setColorSchemePreference };
}
