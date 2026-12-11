export type ThemeMode = 'light' | 'warm' | 'dark';

function themeMode(value: unknown): ThemeMode {
  return value === 'dark' || value === 'warm' ? value : 'light';
}

export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  root.dataset.theme = themeMode(mode);
  const chrome = getComputedStyle(root).getPropertyValue('--bg-chrome').trim();
  if (chrome) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chrome);
}

// Preferences share the workspace database. A first open must initialize both v1 stores.
function openPreferences() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('paulnote_db', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('workspace');
      request.result.createObjectStore('assets', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function preferences(write?: ThemeMode): Promise<ThemeMode> {
  try {
    const db = await openPreferences();
    try {
      return await new Promise<ThemeMode>((resolve, reject) => {
        const tx = db.transaction('workspace', write === undefined ? 'readonly' : 'readwrite');
        const store = tx.objectStore('workspace');
        const request = store.get('preferences');
        request.onsuccess = () => {
          if (write !== undefined) store.put({ ...request.result, theme: write }, 'preferences');
        };
        tx.oncomplete = () => resolve(write ?? themeMode(request.result?.theme));
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return 'light';
  }
}

export function loadSavedTheme() {
  return preferences();
}

export function saveTheme(mode: ThemeMode) {
  return preferences(themeMode(mode));
}
