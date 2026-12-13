import type { StoredAsset, WorkspaceSnapshot } from '../types/workspace';

let connection: Promise<IDBDatabase> | undefined;

function openDatabase() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('paulnote_db', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('workspace');
      request.result.createObjectStore('assets', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      db.onclose = () => { connection = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => { connection = undefined; throw error; });
}

async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction) => () => T): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    try {
      const result = run(tx);
      tx.oncomplete = () => resolve(result());
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export function loadOrSeed(createSeed: () => WorkspaceSnapshot) {
  return transaction(['workspace'], 'readwrite', tx => {
    const store = tx.objectStore('workspace');
    const request = store.get('snapshot');
    let snapshot: WorkspaceSnapshot;
    request.onsuccess = () => {
      snapshot = request.result ?? createSeed();
      if (request.result === undefined) store.put(snapshot, 'snapshot');
    };
    return () => snapshot;
  });
}

export function getWorkspaceMeta<T>(key: string): Promise<T | undefined> {
  return transaction(['workspace'], 'readonly', tx => {
    const request = tx.objectStore('workspace').get(key);
    let value: T | undefined;
    request.onsuccess = () => { value = request.result as T | undefined; };
    return () => value;
  });
}

export function setWorkspaceMeta<T>(key: string, value: T): Promise<void> {
  return transaction(['workspace'], 'readwrite', tx => {
    tx.objectStore('workspace').put(value, key);
    return () => undefined;
  });
}

export function deleteWorkspaceMeta(key: string): Promise<void> {
  return transaction(['workspace'], 'readwrite', tx => {
    tx.objectStore('workspace').delete(key);
    return () => undefined;
  });
}

export function referencedAssets(snapshot: Pick<WorkspaceSnapshot, 'cards'> & Partial<Pick<WorkspaceSnapshot, 'boards' | 'trash'>>) {
  const ids = new Set<string>();
  const collect = (cards: WorkspaceSnapshot['cards'], boards?: WorkspaceSnapshot['boards']) => {
    for (const card of Object.values(cards)) {
      if ((card.type === 'image' || card.type === 'media') && card.assetId) ids.add(card.assetId);
    }
    if (boards) {
      for (const board of Object.values(boards)) {
        if (board.icon.startsWith('asset:')) ids.add(board.icon.slice(6));
      }
    }
  };
  collect(snapshot.cards, snapshot.boards);
  for (const entry of snapshot.trash ?? []) collect(entry.cards, entry.boards);
  return ids;
}

export async function persistSnapshot(snapshot: WorkspaceSnapshot, removed: Set<string>, archived: Map<string, StoredAsset>, additions: StoredAsset[] = []) {
  const live = referencedAssets(snapshot);
  const orphaned = [...removed].filter(id => !live.has(id));
  const restored = [...live].filter(id => archived.has(id));
  const changesAssets = additions.length > 0 || orphaned.length > 0 || restored.length > 0;
  const saved = await transaction(changesAssets ? ['workspace', 'assets'] : ['workspace'], 'readwrite', tx => {
    const deleted: StoredAsset[] = [];
    tx.objectStore('workspace').put(snapshot, 'snapshot');
    if (changesAssets) {
      const assets = tx.objectStore('assets');
      for (const asset of additions) assets.add(asset);
      for (const id of restored) assets.put(archived.get(id));
      for (const id of orphaned) {
        const request = assets.get(id);
        request.onsuccess = () => { if (request.result) deleted.push(request.result); };
        assets.delete(id);
      }
    }
    return () => deleted;
  });
  for (const id of orphaned) invalidateURL(id);
  for (const id of restored) archived.delete(id);
  for (const asset of saved) archived.set(asset.id, asset);
}

export function readBackupData() {
  return transaction(['workspace', 'assets'], 'readonly', tx => {
    const snapshot = tx.objectStore('workspace').get('snapshot');
    const assets = tx.objectStore('assets').getAll();
    return () => ({ snapshot: snapshot.result as WorkspaceSnapshot, assets: assets.result as StoredAsset[] });
  });
}

export async function replaceWorkspace(snapshot: WorkspaceSnapshot, assets: StoredAsset[]) {
  await transaction(['workspace', 'assets'], 'readwrite', tx => {
    const store = tx.objectStore('assets');
    store.clear();
    for (const asset of assets) store.add(asset);
    tx.objectStore('workspace').put(snapshot, 'snapshot');
    return () => undefined;
  });
  for (const id of urls.keys()) invalidateURL(id);
}

export async function putAsset(asset: StoredAsset) {
  await transaction(['assets'], 'readwrite', tx => {
    tx.objectStore('assets').put(asset);
    return () => undefined;
  });
  invalidateURL(asset.id);
}

export async function addAssetIfAbsent(asset: StoredAsset): Promise<boolean> {
  const inserted = await transaction(['assets'], 'readwrite', tx => {
    const store = tx.objectStore('assets');
    const existing = store.get(asset.id);
    let added = false;
    existing.onsuccess = () => {
      if (existing.result === undefined) {
        store.add(asset);
        added = true;
      }
    };
    return () => added;
  });
  if (inserted) invalidateURL(asset.id);
  return inserted;
}

export function getAsset(id: string) {
  return transaction(['assets'], 'readonly', tx => {
    const request = tx.objectStore('assets').get(id);
    return () => request.result as StoredAsset | undefined;
  });
}

export async function deleteAsset(id: string) {
  await transaction(['assets'], 'readwrite', tx => {
    tx.objectStore('assets').delete(id);
    return () => undefined;
  });
  invalidateURL(id);
}

const urls = new Map<string, Promise<string | null>>();
function invalidateURL(id: string) {
  const pending = urls.get(id);
  urls.delete(id);
  void pending?.then(url => { if (url) URL.revokeObjectURL(url); }, () => {});
}

export function getAssetObjectURL(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  const pending = getAsset(id).then(asset => asset ? URL.createObjectURL(asset.blob) : null);
  urls.set(id, pending);
  void pending.then(url => {
    if (!url && urls.get(id) === pending) urls.delete(id);
  }, () => { if (urls.get(id) === pending) urls.delete(id); });
  return pending;
}

// Keep a single trailing write and serialize overlapping flushes (including backup operations).
export function createAutosave(write: () => Promise<void>, onError: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>) {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  }
  function flush() {
    clearTimeout(timer);
    return enqueue(write);
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { void flush().catch(onError); }, 250);
  }
  return { schedule, flush, enqueue };
}
