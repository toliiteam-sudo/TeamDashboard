export const THEME_STORAGE_KEY = 'tolii_theme';

export function getStoredTheme(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    return storage?.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme, doc = typeof document !== 'undefined' ? document : null, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const next = theme === 'dark' ? 'dark' : 'light';
  if (doc?.documentElement) {
    doc.documentElement.dataset.theme = next;
  }
  const meta = doc?.querySelector?.('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', next);
  }
  try {
    storage?.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage quota/privacy mode errors; theme still applies in memory.
  }
  return next;
}

export function toggleThemeValue(current) {
  return current === 'dark' ? 'light' : 'dark';
}
