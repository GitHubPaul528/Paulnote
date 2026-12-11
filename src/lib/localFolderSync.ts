import { useEffect, useSyncExternalStore } from 'react';
import { deleteWorkspaceMeta, getWorkspaceMeta, setWorkspaceMeta } from './idb';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export const SYNC_FILE_NAME = 'paulnote-workspace.paulnote.json';
export const SYNC_HANDLE_KEY = 'localSyncDirHandle';
export const SYNC_LAST_AT_KEY = 'localSyncLastAt';
export const LAST_MANUAL_BACKUP_KEY = 'lastManualBackupAt';

const AUTOSYNC_DELAY = 2500;

export type SyncPermission = 'granted' | 'denied' | 'prompt';

export interface SyncWritable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

export interface SyncFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<SyncWritable>;
}

export interface SyncDirectoryHandle {
  readonly name: string;
  queryPermission(descriptor: { mode: 'readwrite' }): Promise<SyncPermission>;
  requestPermission(descriptor: { mode: 'readwrite' }): Promise<SyncPermission>;
  getFileHandle(name: string, options: { create: boolean }): Promise<SyncFileHandle>;
}

export interface DirectoryPickerOptions {
  mode: 'readwrite';
  id: string;
}

export type DirectoryPicker = (options: DirectoryPickerOptions) => Promise<SyncDirectoryHandle>;

export interface LocalFolderSyncState {
  supported: boolean;
  status: 'connected' | 'needs-permission' | 'disconnected';
  folderName: string | null;
  lastSyncedAt: number | null;
  syncing: boolean;
  error: string | null;
}

const restoreErrors: Record<string, string> = {
  INVALID_JSON: '这不是有效的 Paulnote 备份文件。',
  UNSUPPORTED_SCHEMA: '此备份使用了不受支持的版本。',
  MISSING_ROOT_BOARD: '备份缺少首页看板。',
};

const listeners = new Set<() => void>();
let handle: SyncDirectoryHandle | null = null;
let tail: Promise<void> = Promise.resolve();
let snapshot: LocalFolderSyncState = {
  supported: isLocalFolderSyncSupported(),
  status: 'disconnected',
  folderName: null,
  lastSyncedAt: null,
  syncing: false,
  error: null,
};

const serverSnapshot: LocalFolderSyncState = {
  supported: false,
  status: 'disconnected',
  folderName: null,
  lastSyncedAt: null,
  syncing: false,
  error: null,
};

function patch(partial: Partial<LocalFolderSyncState>) {
  snapshot = { ...snapshot, ...partial };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getLocalFolderSyncSnapshot() {
  return snapshot;
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = tail.then(task, task);
  tail = result.then(() => undefined, () => undefined);
  return result;
}

function isAbort(error: unknown) {
  return (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError';
}

function isDenied(error: unknown) {
  return (error instanceof DOMException || error instanceof Error)
    && (error.name === 'NotAllowedError' || error.name === 'SecurityError');
}

function normalizePermission(value: unknown): SyncPermission {
  return value === 'granted' || value === 'denied' || value === 'prompt' ? value : 'prompt';
}

function isDirectoryHandle(value: unknown): value is SyncDirectoryHandle {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as SyncDirectoryHandle;
  return typeof candidate.name === 'string'
    && typeof candidate.queryPermission === 'function'
    && typeof candidate.requestPermission === 'function'
    && typeof candidate.getFileHandle === 'function';
}

export function isLocalFolderSyncSupported() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function browserPicker(): DirectoryPicker | undefined {
  if (!isLocalFolderSyncSupported()) return undefined;
  const host = window as Window & { showDirectoryPicker?: DirectoryPicker };
  const picker = host.showDirectoryPicker;
  if (!picker) return undefined;
  return options => picker.call(host, options);
}

async function performSync() {
  const dir = handle;
  if (!dir) {
    patch({ status: 'disconnected', folderName: null, syncing: false });
    return;
  }
  patch({ syncing: true, error: null });
  try {
    let permission: SyncPermission;
    try {
      permission = normalizePermission(await dir.queryPermission({ mode: 'readwrite' }));
    } catch {
      patch({ status: 'needs-permission' });
      return;
    }
    if (permission !== 'granted') {
      patch({ status: 'needs-permission', error: null });
      return;
    }
    const json = await useWorkspaceStore.getState().exportBackupJSON();
    const fileHandle = await dir.getFileHandle(SYNC_FILE_NAME, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(json);
    } finally {
      await writable.close();
    }
    const lastSyncedAt = Date.now();
    await setWorkspaceMeta(SYNC_LAST_AT_KEY, lastSyncedAt);
    patch({ status: 'connected', folderName: dir.name || null, lastSyncedAt, error: null });
  } catch (error) {
    if (isDenied(error)) {
      patch({ status: 'needs-permission', error: null });
      return;
    }
    patch({ error: error instanceof Error && error.message ? error.message : '同步到本地文件夹失败。' });
  } finally {
    patch({ syncing: false });
  }
}

export function hydrateLocalFolderSync() {
  return enqueue(async () => {
    if (handle) return;
    const supported = isLocalFolderSyncSupported();
    try {
      const [saved, last] = await Promise.all([
        getWorkspaceMeta<SyncDirectoryHandle>(SYNC_HANDLE_KEY),
        getWorkspaceMeta<number>(SYNC_LAST_AT_KEY),
      ]);
      const lastSyncedAt = typeof last === 'number' ? last : null;
      if (!isDirectoryHandle(saved)) {
        handle = null;
        patch({ supported, status: 'disconnected', folderName: null, lastSyncedAt: null, error: null, syncing: false });
        return;
      }
      handle = saved;
      let permission: SyncPermission;
      try {
        permission = normalizePermission(await saved.queryPermission({ mode: 'readwrite' }));
      } catch {
        permission = 'prompt';
      }
      patch({
        supported,
        status: permission === 'granted' ? 'connected' : 'needs-permission',
        folderName: saved.name || null,
        lastSyncedAt,
        error: null,
      });
    } catch {
      handle = null;
      patch({ supported, status: 'disconnected', folderName: null, lastSyncedAt: null, syncing: false, error: '无法读取本地同步设置。' });
    }
  });
}

export function connectLocalFolder(picker?: DirectoryPicker) {
  const ready = enqueue(async () => {
    const choose = picker ?? browserPicker();
    if (!choose) {
      patch({ error: '当前浏览器不支持文件夹自动同步。' });
      return false;
    }
    let next: SyncDirectoryHandle;
    try {
      next = await choose({ mode: 'readwrite', id: 'paulnote-sync' });
    } catch (error) {
      if (isAbort(error)) return false;
      patch({ error: '无法关联本地文件夹。' });
      return false;
    }
    try {
      await setWorkspaceMeta(SYNC_HANDLE_KEY, next);
    } catch {
      patch({ error: '无法保存文件夹授权。' });
      return false;
    }
    handle = next;
    patch({ status: 'connected', folderName: next.name || null, error: null });
    return true;
  });
  return ready.then(linked => linked ? syncNow() : undefined);
}

export function requestLocalFolderPermission() {
  const ready = enqueue(async () => {
    const dir = handle;
    if (!dir) return false;
    try {
      const permission = normalizePermission(await dir.requestPermission({ mode: 'readwrite' }));
      if (permission !== 'granted') {
        patch({ status: 'needs-permission', error: null });
        return false;
      }
      patch({ status: 'connected', folderName: dir.name || null, error: null });
      return true;
    } catch (error) {
      if (isAbort(error)) return false;
      patch({ status: 'needs-permission', error: '需要重新授权才能同步。' });
      return false;
    }
  });
  return ready.then(granted => granted ? syncNow() : undefined);
}

export function syncNow() {
  return enqueue(() => performSync());
}

export function restoreFromLocalFolder() {
  return enqueue(async () => {
    const dir = handle;
    if (!dir) {
      patch({ error: '尚未关联本地文件夹。' });
      return;
    }
    let permission: SyncPermission;
    try {
      permission = normalizePermission(await dir.queryPermission({ mode: 'readwrite' }));
    } catch {
      patch({ status: 'needs-permission', error: null });
      return;
    }
    if (permission !== 'granted') {
      patch({ status: 'needs-permission', error: null });
      return;
    }
    try {
      const fileHandle = await dir.getFileHandle(SYNC_FILE_NAME, { create: false });
      const file = await fileHandle.getFile();
      const result = await useWorkspaceStore.getState().importBackupJSON(await file.text());
      if (!result.ok) {
        patch({ error: restoreErrors[result.error] ?? '无法从同步文件恢复工作区。' });
        return;
      }
      patch({ error: null });
    } catch (error) {
      const missing = (error instanceof DOMException || error instanceof Error) && error.name === 'NotFoundError';
      patch({ error: missing ? '文件夹中还没有同步文件。' : '无法从同步文件恢复工作区。' });
    }
  });
}

export function disconnectLocalFolder() {
  return enqueue(async () => {
    await Promise.all([
      deleteWorkspaceMeta(SYNC_HANDLE_KEY),
      deleteWorkspaceMeta(SYNC_LAST_AT_KEY),
    ]);
    handle = null;
    patch({ status: 'disconnected', folderName: null, lastSyncedAt: null, syncing: false, error: null });
  });
}

export function startLocalFolderAutoSync() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
    if (!previous.hydrated) return;
    // Store actions replace these objects when an entity updatedAt changes.
    if (state.boards === previous.boards && state.cards === previous.cards && state.lines === previous.lines && state.trash === previous.trash) return;
    if (snapshot.status !== 'connected') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (snapshot.status === 'connected') void syncNow();
    }, AUTOSYNC_DELAY);
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}

export function useLocalFolderSync() {
  const state = useSyncExternalStore(subscribe, getLocalFolderSyncSnapshot, () => serverSnapshot);
  useEffect(() => { void hydrateLocalFolderSync(); }, []);
  return state;
}
