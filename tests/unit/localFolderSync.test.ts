import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { getWorkspaceMeta } from '../../src/lib/idb';
import {
  SYNC_FILE_NAME, SYNC_HANDLE_KEY, SYNC_LAST_AT_KEY,
  connectLocalFolder, disconnectLocalFolder, getLocalFolderSyncSnapshot,
  requestLocalFolderPermission, restoreFromLocalFolder, syncNow,
  type SyncDirectoryHandle, type SyncFileHandle, type SyncPermission, type SyncWritable,
} from '../../src/lib/localFolderSync';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';

class MemoryFile {
  text = '';
}

class MockWritable implements SyncWritable {
  private chunks: string[] = [];
  constructor(private readonly file: MemoryFile) {}
  write(data: string) {
    this.chunks.push(data);
    return Promise.resolve();
  }
  close() {
    this.file.text = this.chunks.join('');
    return Promise.resolve();
  }
}

class MockFileHandle implements SyncFileHandle {
  constructor(private readonly file: MemoryFile) {}
  getFile() {
    return Promise.resolve(new File([this.file.text], SYNC_FILE_NAME, { type: 'application/json' }));
  }
  createWritable() {
    return Promise.resolve(new MockWritable(this.file));
  }
}

class MockDirectory implements SyncDirectoryHandle {
  permission: SyncPermission = 'granted';
  readonly files = new Map<string, MemoryFile>();
  constructor(readonly name: string) {}
  queryPermission() { return Promise.resolve(this.permission); }
  requestPermission() { return Promise.resolve(this.permission); }
  getFileHandle(name: string, options: { create: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options.create) {
        const missing = new Error('missing');
        missing.name = 'NotFoundError';
        return Promise.reject(missing);
      }
      file = new MemoryFile();
      this.files.set(name, file);
    }
    return Promise.resolve(new MockFileHandle(file));
  }
  read(name = SYNC_FILE_NAME) {
    return this.files.get(name)?.text;
  }
}

beforeEach(async () => {
  await disconnectLocalFolder();
  await useWorkspaceStore.getState().hydrateFromIDB();
});

it('connectLocalFolder and syncNow write a valid workspace backup', async () => {
  const store = useWorkspaceStore.getState();
  store.updateBoard('home', { title: '同步前' });
  await store.exportBackupJSON();
  const dir = new MockDirectory('文稿');
  await connectLocalFolder(async () => dir);
  const written = JSON.parse(dir.read() ?? '');
  expect(written.app).toBe('paulnote');
  expect(written.schemaVersion).toBe(1);
  expect(written.snapshot.boards.home.title).toBe('同步前');
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ status: 'connected', folderName: '文稿', error: null });
  expect(await getWorkspaceMeta<{ name: string }>(SYNC_HANDLE_KEY)).toMatchObject({ name: '文稿' });
  expect(await getWorkspaceMeta<number>(SYNC_LAST_AT_KEY)).toEqual(expect.any(Number));

  store.updateBoard('home', { title: '再次同步' });
  await store.exportBackupJSON();
  await syncNow();
  expect(JSON.parse(dir.read() ?? '').snapshot.boards.home.title).toBe('再次同步');
});

it('turns a permission prompt or denial into needs-permission without writing', async () => {
  const dir = new MockDirectory('云盘');
  dir.permission = 'prompt';
  await connectLocalFolder(async () => dir);
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ status: 'needs-permission', folderName: '云盘', error: null });
  expect(dir.read()).toBeUndefined();

  dir.permission = 'denied';
  await syncNow();
  expect(getLocalFolderSyncSnapshot().status).toBe('needs-permission');
  expect(dir.read()).toBeUndefined();

  dir.permission = 'granted';
  await requestLocalFolderPermission();
  expect(getLocalFolderSyncSnapshot().status).toBe('connected');
  expect(JSON.parse(dir.read() ?? '').app).toBe('paulnote');
});

it('restores the workspace from the bound folder file', async () => {
  const store = useWorkspaceStore.getState();
  store.updateBoard('home', { title: '同步前' });
  await store.exportBackupJSON();
  const dir = new MockDirectory('文稿');
  await connectLocalFolder(async () => dir);
  store.updateBoard('home', { title: '同步后' });
  await store.exportBackupJSON();
  expect(useWorkspaceStore.getState().boards.home.title).toBe('同步后');
  await restoreFromLocalFolder();
  expect(getLocalFolderSyncSnapshot().error).toBeNull();
  expect(useWorkspaceStore.getState().boards.home.title).toBe('同步前');
});

it('disconnectLocalFolder clears the saved handle and timestamp', async () => {
  await connectLocalFolder(async () => new MockDirectory('文稿'));
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toBeTruthy();
  await disconnectLocalFolder();
  expect(getLocalFolderSyncSnapshot()).toMatchObject({
    status: 'disconnected', folderName: null, lastSyncedAt: null, error: null,
  });
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toBeUndefined();
  expect(await getWorkspaceMeta(SYNC_LAST_AT_KEY)).toBeUndefined();
});

it('ignores a cancelled directory picker', async () => {
  await connectLocalFolder(async () => { throw new DOMException('aborted', 'AbortError'); });
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ status: 'disconnected', error: null, folderName: null });
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toBeUndefined();
});
