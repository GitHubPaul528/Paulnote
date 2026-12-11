import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import manifest from '../../public/manifest.webmanifest?raw';
import { applyTheme, loadSavedTheme, saveTheme } from '../../src/lib/theme';

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()); });
afterEach(() => { vi.unstubAllGlobals(); });

it('applies the mode and copies its chrome color into the browser theme metadata', () => {
  const root = { dataset: { theme: 'light' } };
  const setAttribute = vi.fn();
  vi.stubGlobal('document', {
    documentElement: root,
    querySelector: (query: string) => query === 'meta[name="theme-color"]' ? { setAttribute } : null,
  });
  vi.stubGlobal('getComputedStyle', (element: unknown) => ({
    getPropertyValue: (key: string) =>
      element === root && key === '--bg-chrome' && root.dataset.theme === 'dark' ? ' #1d2025 ' : '',
  }));
  applyTheme('dark');
  expect(root.dataset.theme).toBe('dark');
  expect(setAttribute).toHaveBeenCalledWith('content', '#1d2025');
});

it('defaults to light on first launch and round-trips all three modes', async () => {
  expect(await loadSavedTheme()).toBe('light');
  for (const theme of ['warm', 'dark', 'light'] as const) {
    expect(await saveTheme(theme)).toBe(theme);
    expect(await loadSavedTheme()).toBe(theme);
  }
});

it('falls back for an invalid stored value and preserves the snapshot and other preferences', async () => {
  await saveTheme('warm');
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('paulnote_db', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    expect(db.objectStoreNames.contains('assets')).toBe(true);
    const tx = db.transaction('workspace', 'readwrite');
    const store = tx.objectStore('workspace');
    store.put({ title: 'Home' }, 'snapshot');
    store.put({ theme: 'unknown', zoom: 100 }, 'preferences');
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    expect(await loadSavedTheme()).toBe('light');
    await saveTheme('dark');
    const read = db.transaction('workspace').objectStore('workspace');
    const snapshot = read.get('snapshot');
    const prefs = read.get('preferences');
    await new Promise<void>((resolve, reject) => {
      read.transaction.oncomplete = () => resolve();
      read.transaction.onabort = () => reject(read.transaction.error);
    });
    expect(snapshot.result).toEqual({ title: 'Home' });
    expect(prefs.result).toEqual({ theme: 'dark', zoom: 100 });
  } finally {
    db.close();
  }
});

it('gracefully defaults to light when IndexedDB is unavailable', async () => {
  vi.stubGlobal('indexedDB', undefined);
  expect(await loadSavedTheme()).toBe('light');
  expect(await saveTheme('dark')).toBe('light');
});

it('ships a standalone manifest with the desktop install icons', () => {
  expect(JSON.parse(manifest)).toMatchObject({
    name: 'Paulnote', short_name: 'Paulnote', start_url: './', display: 'standalone',
    icons: expect.arrayContaining([
      expect.objectContaining({ src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' }),
      expect.objectContaining({ src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }),
      expect.objectContaining({ src: './icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }),
    ]),
  });
});
