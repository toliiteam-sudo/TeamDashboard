import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_STORAGE_KEY,
  getStoredTheme,
  applyTheme,
  toggleThemeValue,
} from '../src/utils/theme.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

function createFakeDoc() {
  const metaAttrs = { content: 'light' };
  return {
    documentElement: { dataset: {} },
    querySelector: (sel) =>
      sel === 'meta[name="color-scheme"]'
        ? {
            get content() {
              return metaAttrs.content;
            },
            setAttribute: (k, v) => {
              metaAttrs[k] = v;
            },
          }
        : null,
    getMetaContent: () => metaAttrs.content,
  };
}

test('getStoredTheme defaults to light when unset or invalid', () => {
  assert.equal(getStoredTheme(createMemoryStorage()), 'light');
  assert.equal(getStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'invalid' })), 'light');
  assert.equal(getStoredTheme(createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' })), 'dark');
});

test('applyTheme updates document dataset, color-scheme meta, and storage', () => {
  const storage = createMemoryStorage();
  const doc = createFakeDoc();

  assert.equal(applyTheme('dark', doc, storage), 'dark');
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.getMetaContent(), 'dark');
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'dark');

  assert.equal(applyTheme('light', doc, storage), 'light');
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.getMetaContent(), 'light');
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'light');
});

test('toggleThemeValue switches cleanly between light and dark', () => {
  assert.equal(toggleThemeValue('light'), 'dark');
  assert.equal(toggleThemeValue('dark'), 'light');
});
