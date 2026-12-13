import { useSyncExternalStore } from 'react';
import { deleteWorkspaceMeta, getWorkspaceMeta, setWorkspaceMeta } from './idb';
import { importBackupJSON } from './backup';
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
  abort?(): Promise<void>;
}

export interface SyncFileHandle {
  getFile(): Promise<File>;
  isSameEntry(other: SyncFileHandle): Promise<boolean>;
  createWritable(options?: { mode: 'exclusive' }): Promise<SyncWritable>;
}

export interface SyncDirectoryHandle {
  readonly name: string;
  isSameEntry?(other: SyncDirectoryHandle): Promise<boolean>;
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
  pending: { token: string; folderName: string; modifiedAt: number; boardCount: number; cardCount: number } | null;
  candidateName: string | null;
  supported: boolean;
  status: 'connected' | 'needs-permission' | 'disconnected';
  folderName: string | null;
  lastSyncedAt: number | null;
  confirmedFolderName: string | null;
  confirmedSyncedAt: number | null;
  syncing: boolean;
  error: string | null;
}

const restoreErrors: Record<string, string> = {
  INVALID_JSON: '这不是有效的 Paulnote 备份文件。',
  UNSUPPORTED_SCHEMA: '此备份使用了不受支持的版本。',
  MISSING_ROOT_BOARD: '备份缺少首页看板。',
};

const listeners = new Set<() => void>();
// Keep the directory and its last accepted contents in one IndexedDB record.
interface Binding {
  directory: SyncDirectoryHandle;
  fingerprint: string | null;
  lastSyncedAt: number | null;
}
let active: Binding | null = null;
let candidate: SyncDirectoryHandle | null = null;
let reviewed: FileIdentity | null = null;
// A cancelled re-pick of the same authorized directory may resume its previous binding.
let previousBinding: Binding | null = null;
// Only retry a zero-byte placeholder if this session created that exact handle.
const unfinishedFiles = new WeakMap<SyncDirectoryHandle, SyncFileHandle>();
let epoch = 0;
// Count entity edits even while the user is choosing a folder. A successful
// write acknowledges only the revision it exported, including on cancellation.
let workspaceRevision = 0;
let syncedRevision = 0;
let tail: Promise<void> = Promise.resolve();
const serverSnapshot: LocalFolderSyncState = {
  supported: false, status: 'disconnected', folderName: null, candidateName: null,
  lastSyncedAt: null, confirmedFolderName: null, confirmedSyncedAt: null,
  syncing: false, error: null, pending: null,
};
let snapshot = { ...serverSnapshot, supported: isLocalFolderSyncSupported() };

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

function currentDirectory() {
  return candidate ?? active?.directory;
}

async function sha256(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function readCurrent(dir: SyncDirectoryHandle) {
  let handle: SyncFileHandle;
  try {
    handle = await dir.getFileHandle(SYNC_FILE_NAME, { create: false });
  } catch (error) {
    // NotFound from getFile()/arrayBuffer() is a failed read of an existing entry.
    if (error instanceof Error && error.name === 'NotFoundError') return null;
    throw error;
  }
  const file = await handle.getFile();
  const bytes = await file.arrayBuffer();
  return { handle, bytes, fingerprint: await sha256(bytes), modifiedAt: file.lastModified };
}

type DiskFile = NonNullable<Awaited<ReturnType<typeof readCurrent>>>;
type FileIdentity = Pick<DiskFile, 'handle' | 'fingerprint'>;

async function sameVersion(file: FileIdentity | null, expected: FileIdentity | null) {
  if (!file || !expected) return file === expected;
  return file.fingerprint === expected.fingerprint &&
    (file.handle === expected.handle || await file.handle.isSameEntry(expected.handle));
}

async function forgetFingerprint() {
  if (active?.fingerprint) {
    const untrusted = { ...active, fingerprint: null };
    await setWorkspaceMeta(SYNC_HANDLE_KEY, untrusted);
    active = untrusted;
  }
}

function clearChoice() {
  reviewed = null;
  patch({ pending: null });
}

async function showChoice(dir: SyncDirectoryHandle, file: DiskFile) {
  if (!candidate) await forgetFingerprint();
  if (snapshot.pending && await sameVersion(file, reviewed)) return;
  clearChoice();
  const result = importBackupJSON(new TextDecoder().decode(file.bytes));
  if (!result.ok) throw new Error(restoreErrors[result.error]);
  reviewed = { handle: file.handle, fingerprint: file.fingerprint };
  patch({ pending: {
    token: crypto.randomUUID(), folderName: dir.name, modifiedAt: file.modifiedAt,
    boardCount: Object.keys(result.snapshot.boards).length, cardCount: Object.keys(result.snapshot.cards).length,
  } });
}

async function checkPermission(dir: SyncDirectoryHandle, request = false) {
  const permission = request
    ? await dir.requestPermission({ mode: 'readwrite' })
    : await dir.queryPermission({ mode: 'readwrite' });
  if (normalizePermission(permission) !== 'granted') {
    previousBinding = null;
    if (!candidate) await forgetFingerprint();
    clearChoice();
    patch({ status: 'needs-permission', error: '需要文件夹读写授权。' });
    return false;
  }
  patch({ status: 'connected' });
  return true;
}

async function guarded(task: () => Promise<void>) {
  patch({ syncing: true, error: null });
  try {
    await task();
  } catch (error) {
    clearChoice();
    if (isDenied(error)) {
      previousBinding = null;
      patch({ status: 'needs-permission', error: '需要文件夹读写授权。' });
      if (!candidate) {
        try { await forgetFingerprint(); }
        catch { patch({ error: '无法保存文件夹授权状态，请重试。' }); }
      }
    } else {
      patch({ error: error instanceof Error && error.message ? error.message : '读取或写入同步文件失败，请重试。' });
    }
  } finally {
    patch({ syncing: false });
  }
}

async function acceptFile(directory: SyncDirectoryHandle, fingerprint: string, lastSyncedAt: number | null, revision: number) {
  const binding = { directory, fingerprint, lastSyncedAt };
  await setWorkspaceMeta(SYNC_HANDLE_KEY, binding);
  active = binding;
  syncedRevision = revision;
  previousBinding = null;
  candidate = null;
  clearChoice();
  patch({
    status: 'connected',
    folderName: directory.name,
    candidateName: null,
    lastSyncedAt,
    confirmedFolderName: lastSyncedAt !== null ? directory.name : null,
    confirmedSyncedAt: lastSyncedAt,
  });
}

async function matches(dir: SyncDirectoryHandle, expected: FileIdentity | null) {
  const file = await readCurrent(dir);
  if (await sameVersion(file, expected)) return true;
  if (!file) throw new Error('同步文件已移除，请重新选择文件夹。');
  await showChoice(dir, file);
  patch({ error: '同步文件已变化，请重新选择。' });
  return false;
}

async function writeCurrent(dir: SyncDirectoryHandle, original: DiskFile | null) {
  const revision = workspaceRevision;
  const json = await useWorkspaceStore.getState().exportBackupJSON();
  const fingerprint = await sha256(new TextEncoder().encode(json).buffer);
  if (!await matches(dir, original)) return false;
  const handle = original?.handle ?? await dir.getFileHandle(SYNC_FILE_NAME, { create: true });
  if (!original) unfinishedFiles.set(dir, handle);
  // Chrome stages writes until close. Never close a partial write.
  const writable = await handle.createWritable({ mode: 'exclusive' });
  let committed = false;
  try {
    await writable.write(json);
    const beforeClose = original ?? { handle, fingerprint: await sha256(new ArrayBuffer(0)) };
    if (!await matches(dir, beforeClose)) return false;
    await writable.close();
    committed = true;
  } finally {
    if (!committed) await writable.abort?.().catch(() => {});
  }
  unfinishedFiles.delete(dir);
  await acceptFile(dir, fingerprint, Date.now(), revision);
  return true;
}

async function inspect(intent: 'hydrate' | 'sync' | 'review') {
  const dir = currentDirectory();
  if (!dir || !await checkPermission(dir)) return;
  const file = await readCurrent(dir);
  if (!file) {
    if (snapshot.pending || intent === 'review') throw new Error('文件夹中没有同步文件，请重新选择文件夹。');
    if (intent === 'sync') await writeCurrent(dir, null);
    return;
  }
  const unfinished = unfinishedFiles.get(dir);
  if (unfinished && intent === 'sync' && file.bytes.byteLength === 0 &&
      (file.handle === unfinished || await file.handle.isSameEntry(unfinished))) {
    await writeCurrent(dir, file);
    return;
  }
  if (candidate || intent === 'review' || snapshot.pending || file.fingerprint !== active?.fingerprint) {
    await showChoice(dir, file);
    return;
  }
  if (intent === 'sync') await writeCurrent(dir, file);
}

export function hydrateLocalFolderSync() {
  return enqueue(async () => {
    if (active || candidate) return;
    await guarded(async () => {
      const saved = await getWorkspaceMeta<SyncDirectoryHandle | Binding>(SYNC_HANDLE_KEY);
      if (!saved) return;
      if (isDirectoryHandle(saved)) {
        // Older versions persisted only the directory and a separate timestamp.
        active = { directory: saved, fingerprint: null, lastSyncedAt: await getWorkspaceMeta<number>(SYNC_LAST_AT_KEY) ?? null };
      } else if (isDirectoryHandle(saved.directory)) {
        active = saved;
      } else {
        throw new Error('无法读取本地同步设置，请重新选择文件夹。');
      }
      patch({
        folderName: active.directory.name,
        lastSyncedAt: active.lastSyncedAt,
        confirmedFolderName: active.lastSyncedAt !== null ? active.directory.name : null,
        confirmedSyncedAt: active.lastSyncedAt,
      });
      await inspect('hydrate');
    });
  });
}

export function connectLocalFolder(picker?: DirectoryPicker) {
  return enqueue(() => guarded(async () => {
    const choose = picker ?? browserPicker();
    if (!choose) throw new Error('当前浏览器不支持文件夹自动同步。');
    let next: SyncDirectoryHandle;
    try {
      next = await choose({ mode: 'readwrite', id: 'paulnote-sync' });
    } catch (error) {
      if (isAbort(error)) return;
      throw error;
    }
    epoch++;
    previousBinding = null;
    if (active?.fingerprint && (next === active.directory || await next.isSameEntry?.(active.directory))) {
      const prior = active;
      await forgetFingerprint();
      previousBinding = prior;
    }
    candidate = next;
    clearChoice();
    patch({ candidateName: next.name, folderName: next.name, lastSyncedAt: null });
    await inspect('sync');
  }));
}

export function requestLocalFolderPermission() {
  return enqueue(() => guarded(async () => {
    const dir = currentDirectory();
    if (!dir) return;
    previousBinding = null;
    epoch++;
    if (!candidate) await forgetFingerprint();
    if (await checkPermission(dir, true)) await inspect('sync');
  }));
}

export function syncNow() {
  const requestedEpoch = epoch;
  return enqueue(async () => {
    if (requestedEpoch === epoch) await guarded(() => inspect('sync'));
  });
}

export function restoreFromLocalFolder() {
  return enqueue(() => guarded(async () => {
    epoch++;
    if (!candidate) await forgetFingerprint();
    await inspect('review');
  }));
}

export function resolveLocalFolderChoice(token: string, action: 'restore' | 'replace') {
  return enqueue(async () => {
    const dir = currentDirectory();
    if (!dir || snapshot.pending?.token !== token) return false;
    epoch++;
    let completed = false;
    await guarded(async () => {
      if (!await checkPermission(dir)) return;
      const file = await readCurrent(dir);
      if (!file) throw new Error('同步文件已移除，请重新选择文件夹。');
      if (!await sameVersion(file, reviewed)) {
        await showChoice(dir, file);
        patch({ error: '同步文件已变化，请重新选择。' });
        return;
      }
      if (action === 'replace') {
        completed = await writeCurrent(dir, file);
        return;
      }
      // Invalidate the old association before changing the workspace. If settings
      // cannot be committed afterwards, a reload still cannot write A over B.
      previousBinding = null;
      await forgetFingerprint();
      if (!await matches(dir, file)) return;
      const result = await useWorkspaceStore.getState().importBackupJSON(new TextDecoder().decode(file.bytes));
      if (!result.ok) throw new Error(restoreErrors[result.error] ?? '无法恢复工作区。');
      completed = true;
      try {
        await acceptFile(dir, file.fingerprint, candidate ? null : active?.lastSyncedAt ?? null, workspaceRevision);
      } catch {
        throw new Error('工作区已恢复，但文件夹关联未保存，请重新关联。');
      }
    });
    return completed;
  });
}

export function cancelLocalFolderChoice() {
  return enqueue(() => guarded(async () => {
    epoch++;
    const wasChoosingFolder = candidate !== null;
    const prior = previousBinding;
    previousBinding = null;
    candidate = null;
    clearChoice();
    patch({
      candidateName: null,
      folderName: active?.directory.name ?? null,
      lastSyncedAt: active?.lastSyncedAt ?? null,
      confirmedFolderName: active?.lastSyncedAt ? active.directory.name : null,
      confirmedSyncedAt: active?.lastSyncedAt ?? null,
      status: 'disconnected',
    });
    if (!active || !await checkPermission(active.directory) || !wasChoosingFolder) return;
    const dir = active.directory;
    const file = await readCurrent(dir);
    if (!file) throw new Error('原目录中的同步文件已移除，请重新选择文件夹。');
    if (file.fingerprint !== (prior ?? active).fingerprint) {
      await showChoice(dir, file);
      return;
    }
    if (prior) {
      await setWorkspaceMeta(SYNC_HANDLE_KEY, prior);
      active = prior;
    }
    if (workspaceRevision !== syncedRevision) await writeCurrent(dir, file);
  }));
}

export function disconnectLocalFolder() {
  return enqueue(() => guarded(async () => {
    await deleteWorkspaceMeta(SYNC_HANDLE_KEY);
    await deleteWorkspaceMeta(SYNC_LAST_AT_KEY);
    epoch++;
    previousBinding = null;
    active = candidate = null;
    clearChoice();
    patch({
      status: 'disconnected',
      folderName: null,
      candidateName: null,
      lastSyncedAt: null,
      confirmedFolderName: null,
      confirmedSyncedAt: null,
    });
  }));
}

function mayAutoSync() {
  return active && !candidate && !snapshot.pending && !snapshot.error && snapshot.status === 'connected';
}

export function startLocalFolderAutoSync() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
    if (!previous.hydrated || (!active && !candidate)) return;
    if (state.boards === previous.boards && state.cards === previous.cards && state.lines === previous.lines && state.trash === previous.trash) return;
    workspaceRevision++;
    clearTimeout(timer);
    const scheduledEpoch = epoch;
    timer = setTimeout(() => {
      void enqueue(async () => {
        if (scheduledEpoch === epoch && workspaceRevision !== syncedRevision && mayAutoSync()) {
          await guarded(() => inspect('sync'));
        }
      });
    }, AUTOSYNC_DELAY);
  });
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}

export function useLocalFolderSync() {
  return useSyncExternalStore(subscribe, getLocalFolderSyncSnapshot, () => serverSnapshot);
}

/** Read-only permission check for UI health inspection; never requests permission or writes to disk. */
export function refreshLocalFolderPermissionStatus() {
  return enqueue(async () => {
    const dir = currentDirectory();
    if (!dir || snapshot.pending || snapshot.syncing) return snapshot.status;
    try {
      const permission = normalizePermission(await dir.queryPermission({ mode: 'readwrite' }));
      if (permission !== 'granted') {
        if (snapshot.status !== 'needs-permission') {
          patch({ status: 'needs-permission', error: '需要文件夹读写授权。' });
        }
        return 'needs-permission' as const;
      }
      return snapshot.status;
    } catch (error) {
      if (isDenied(error)) {
        if (snapshot.status !== 'needs-permission') {
          patch({ status: 'needs-permission', error: '需要文件夹读写授权。' });
        }
        return 'needs-permission' as const;
      }
      return snapshot.status;
    }
  });
}
