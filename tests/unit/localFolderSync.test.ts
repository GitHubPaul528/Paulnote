import 'fake-indexeddb/auto';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { getWorkspaceMeta, putAsset } from '../../src/lib/idb';
import {
  SYNC_FILE_NAME, SYNC_HANDLE_KEY, SYNC_LAST_AT_KEY,
  connectLocalFolder, disconnectLocalFolder, getLocalFolderSyncSnapshot,
  requestLocalFolderPermission, restoreFromLocalFolder, syncNow,
  cancelLocalFolderChoice, resolveLocalFolderChoice, startLocalFolderAutoSync,
  type SyncDirectoryHandle, type SyncFileHandle, type SyncPermission, type SyncWritable,
} from '../../src/lib/localFolderSync';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';

class MemoryFile {
  text = '';
  commits = 0;
  aborts = 0;
  fail: 'read' | 'write' | 'close' | null = null;
  beforeCloseCheck?: () => void;
}

class MockFileHandle implements SyncFileHandle {
  constructor(private readonly file: MemoryFile) {}
  async isSameEntry(other: SyncFileHandle): Promise<boolean> { return other instanceof MockFileHandle && other.file === this.file; }
  async getFile() {
    if (this.file.fail === 'read') throw new DOMException('读取中断', 'NotFoundError');
    return new File([this.file.text], SYNC_FILE_NAME, { type: 'application/json', lastModified: 123 });
  }
  async createWritable(): Promise<SyncWritable> {
    const file = this.file;
    let pending = '';
    return {
      async write(data: string) {
        pending = data;
        if (file.fail === 'write') throw new Error('暂存失败');
        file.beforeCloseCheck?.();
      },
      async close() {
        if (file.fail === 'close') throw new Error('提交失败');
        file.text = pending;
        file.commits++;
      },
      async abort() { file.aborts++; },
    };
  }
}

class MockDirectory implements SyncDirectoryHandle {
  permission: SyncPermission = 'granted';
  readonly files = new Map<string, MemoryFile>();
  constructor(readonly name: string) {}
  queryPermission() { return Promise.resolve(this.permission); }
  requestPermission() { return Promise.resolve(this.permission); }
  async getFileHandle(name: string, options: { create: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options.create) throw new DOMException('missing', 'NotFoundError');
      file = new MemoryFile();
      this.files.set(name, file);
    }
    return new MockFileHandle(file);
  }
  seed(text: string) {
    const file = new MemoryFile();
    file.text = text;
    this.files.set(SYNC_FILE_NAME, file);
    return file;
  }
  read() { return this.files.get(SYNC_FILE_NAME)?.text; }
}

function choice() {
  const pending = getLocalFolderSyncSnapshot().pending;
  expect(pending).toBeTruthy();
  return pending!;
}

async function prepare(title: string) {
  const store = useWorkspaceStore.getState();
  store.updateBoard('home', { title });
  return store.exportBackupJSON();
}

function watchAutoSync() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const stop = startLocalFolderAutoSync();
  onTestFinished(() => {
    stop();
    vi.useRealTimers();
  });
}

async function waitForAutoSync() {
  await vi.advanceTimersByTimeAsync(3500);
  await vi.waitFor(() => expect(getLocalFolderSyncSnapshot().syncing).toBe(false));
}

async function linkedFolders() {
  const previous = new MockDirectory('原目录');
  const candidate = new MockDirectory('候选目录');
  const a = await prepare('文件 A');
  const candidateFile = candidate.seed(a);
  const b = await prepare('本机 B');
  await connectLocalFolder(async () => previous);
  const original = previous.files.get(SYNC_FILE_NAME)!;
  watchAutoSync();
  return { previous, original, candidate, candidateFile, a, b };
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
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toMatchObject({ directory: { name: '文稿' },
    fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/), lastSyncedAt: expect.any(Number) });

  store.updateBoard('home', { title: '再次同步' });
  await store.exportBackupJSON();
  await syncNow();
  expect(JSON.parse(dir.read() ?? '').snapshot.boards.home.title).toBe('再次同步');
});

it('turns a permission prompt or denial into needs-permission without writing', async () => {
  const dir = new MockDirectory('云盘');
  dir.permission = 'prompt';
  await connectLocalFolder(async () => dir);
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ status: 'needs-permission', folderName: '云盘', error: expect.any(String) });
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
  expect(useWorkspaceStore.getState().boards.home.title).toBe('同步后');
  expect(await resolveLocalFolderChoice(choice().token, 'restore')).toBe(true);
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

it('keeps both files and the previous binding untouched when cancelling without edits', async () => {
  const { previous, original, candidate, candidateFile, a, b } = await linkedFolders();
  const oldBinding = await getWorkspaceMeta(SYNC_HANDLE_KEY);
  const originalBytes = original.text;
  await connectLocalFolder(async () => candidate);
  const { boards, cards } = JSON.parse(a).snapshot;
  expect(choice()).toMatchObject({ folderName: candidate.name, modifiedAt: 123,
    boardCount: Object.keys(boards).length, cardCount: Object.keys(cards).length });
  await syncNow();
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toEqual(oldBinding);
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ folderName: previous.name, pending: null });
  expect(original.text).toBe(originalBytes);
  expect(original.commits).toBe(1);
  expect(candidateFile.text).toBe(a);
  expect(candidateFile.commits).toBe(0);
  expect(JSON.parse(await useWorkspaceStore.getState().exportBackupJSON()).snapshot).toEqual(JSON.parse(b).snapshot);
});

it('backs up edits and attachment bytes made while choosing a different folder after cancellation', async () => {
  const { original, candidate, candidateFile, a } = await linkedFolders();
  await connectLocalFolder(async () => candidate);
  await putAsset({ id: 'pending-photo', mimeType: 'image/png', width: 1, height: 1, createdAt: 1,
    blob: new Blob([Uint8Array.of(0, 255, 1)]) });
  const store = useWorkspaceStore.getState();
  store.createCard('image', { initialData: { assetId: 'pending-photo' } });
  store.createCard('note', { initialData: { html: '等待期间' } });
  await waitForAutoSync();
  expect(original.commits).toBe(1);
  expect(candidateFile.commits).toBe(0);

  await cancelLocalFolderChoice();
  await waitForAutoSync();
  const expected = JSON.parse(await store.exportBackupJSON());
  expect(original.commits).toBe(2);
  const saved = JSON.parse(original.text);
  expect(saved.snapshot).toEqual(expected.snapshot);
  expect(saved.assets).toEqual(expected.assets);
  expect(expected.assets).toContainEqual(expect.objectContaining({ id: 'pending-photo', dataUrl: 'data:image/png;base64,AP8B' }));
  expect(candidateFile.text).toBe(a);
  expect(candidateFile.commits).toBe(0);
});

it('retains an edit queued just before switching folders and cancelling', async () => {
  const { original, candidate, candidateFile, a } = await linkedFolders();
  useWorkspaceStore.getState().updateBoard('home', { title: '定时器尚未触发' });
  await connectLocalFolder(async () => candidate);
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  expect(JSON.parse(original.text).snapshot.boards.home.title).toBe('定时器尚未触发');
  expect(original.commits).toBe(2);
  expect(candidateFile.text).toBe(a);
  expect(candidateFile.commits).toBe(0);
});

it('does not replay an edit that was already written before switching folders', async () => {
  const { original, candidate, candidateFile, a } = await linkedFolders();
  useWorkspaceStore.getState().updateBoard('home', { title: '已同步的编辑' });
  await syncNow();
  const saved = original.text;
  expect(JSON.parse(saved).snapshot.boards.home.title).toBe('已同步的编辑');
  await connectLocalFolder(async () => candidate);
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  expect(original.text).toBe(saved);
  expect(original.commits).toBe(2);
  expect(candidateFile.text).toBe(a);
});

it.each([false, true])('reviews external changes to the original folder on cancel (pending local edit: %s)', async edited => {
  const { previous, original, candidate, candidateFile, a } = await linkedFolders();
  await connectLocalFolder(async () => candidate);
  if (edited) useWorkspaceStore.getState().updateBoard('home', { title: '挂起的编辑' });
  const external = original.text.replace('本机 B', '外部 C');
  expect(external).not.toBe(original.text);
  original.text = external;
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  expect(choice().folderName).toBe(previous.name);
  expect(original.text).toBe(external);
  expect(original.commits).toBe(1);
  expect(candidateFile.text).toBe(a);
  expect(candidateFile.commits).toBe(0);
  expect(useWorkspaceStore.getState().boards.home.title).toBe(edited ? '挂起的编辑' : '本机 B');
});

it.each(['restore', 'replace'] as const)('consumes deferred edits on confirmed %s without writing to the old binding', async action => {
  const { previous, original, candidate, candidateFile, a } = await linkedFolders();
  const oldBytes = original.text;
  await connectLocalFolder(async () => candidate);
  useWorkspaceStore.getState().updateBoard('home', { title: '待选时修改的本机标题' });
  expect(await resolveLocalFolderChoice(choice().token, action)).toBe(true);
  await connectLocalFolder(async () => previous);
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  expect(original.text).toBe(oldBytes);
  expect(original.commits).toBe(1);
  expect(candidateFile.commits).toBe(action === 'replace' ? 1 : 0);
  if (action === 'restore') {
    expect(candidateFile.text).toBe(a);
    expect(useWorkspaceStore.getState().boards.home.title).toBe('文件 A');
  } else {
    expect(JSON.parse(candidateFile.text).snapshot.boards.home.title).toBe('待选时修改的本机标题');
  }
});

it('auto-syncs a newer edit made while a confirmed replacement is being written', async () => {
  const { original, candidate, candidateFile } = await linkedFolders();
  const oldBytes = original.text;
  await connectLocalFolder(async () => candidate);
  const store = useWorkspaceStore.getState();
  store.updateBoard('home', { title: '选择覆盖时的本机版本' });
  candidateFile.beforeCloseCheck = () => {
    delete candidateFile.beforeCloseCheck;
    store.updateBoard('home', { title: '写入期间的本机版本' });
  };
  expect(await resolveLocalFolderChoice(choice().token, 'replace')).toBe(true);
  await waitForAutoSync();
  expect(original.text).toBe(oldBytes);
  expect(original.commits).toBe(1);
  expect(candidateFile.commits).toBe(2);
  expect(JSON.parse(candidateFile.text).snapshot.boards.home.title).toBe('写入期间的本机版本');
});

it('requires a new choice after a same-size external edit and consumes each decision once', async () => {
  const dir = new MockDirectory('候选目录');
  const a = await prepare('内容A');
  await prepare('内容B');
  const file = dir.seed(a);
  await connectLocalFolder(async () => dir);
  const first = choice().token;
  file.text = a.replace('内容A', '内容C');
  expect(await resolveLocalFolderChoice(first, 'replace')).toBe(false);
  const second = choice().token;
  expect(second).not.toBe(first);
  expect(await resolveLocalFolderChoice(first, 'restore')).toBe(false);
  expect(file.commits).toBe(0);
  expect(await Promise.all([resolveLocalFolderChoice(second, 'replace'), resolveLocalFolderChoice(second, 'replace')])).toEqual([true, false]);
  expect(file.commits).toBe(1);
  expect(JSON.parse(file.text).snapshot.boards.home.title).toBe('内容B');
});

it('aborts the staged write if the target changes before close', async () => {
  const dir = new MockDirectory('同步目录');
  await prepare('文件A');
  await connectLocalFolder(async () => dir);
  const file = dir.files.get(SYNC_FILE_NAME)!;
  const external = file.text.replace('文件A', '文件C');
  file.beforeCloseCheck = () => { file.text = external; delete file.beforeCloseCheck; };
  await syncNow();
  expect(choice().folderName).toBe(dir.name);
  expect(file.text).toBe(external);
  expect(file.aborts).toBe(1);
  expect(file.commits).toBe(1);
});

it.each(['write', 'close'] as const)('keeps valid bytes after %s failure and retries', async stage => {
  const dir = new MockDirectory('同步目录');
  await connectLocalFolder(async () => dir);
  const last = getLocalFolderSyncSnapshot().lastSyncedAt;
  const file = dir.files.get(SYNC_FILE_NAME)!;
  const original = file.text;
  file.fail = stage;
  await prepare('本机 B');
  await syncNow();
  expect(file.aborts).toBe(1);
  expect(file.text).toBe(original);
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ lastSyncedAt: last, error: expect.any(String) });
  file.fail = null;
  await syncNow();
  expect(JSON.parse(file.text).snapshot.boards.home.title).toBe('本机 B');
});

it('does not treat an unreadable existing entry or an invalid file as an empty directory', async () => {
  const dir = new MockDirectory('旧备份');
  const a = await prepare('文件 A');
  await prepare('本机 B');
  const file = dir.seed(a);
  file.fail = 'read';
  await connectLocalFolder(async () => dir);
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ error: '读取中断', pending: null });
  file.fail = null;
  file.text = '{}';
  await syncNow();
  expect(getLocalFolderSyncSnapshot()).toMatchObject({ error: expect.any(String), pending: null });
  expect(file.text).toBe('{}');
  file.text = a;
  await syncNow();
  expect(choice().folderName).toBe(dir.name);
  expect(file.commits).toBe(0);
});

it('invalidates persisted trust on reauthorization even when bytes still match; cancelling cannot bypass the choice', async () => {
  const dir = new MockDirectory('原目录');
  await connectLocalFolder(async () => dir);
  const file = dir.files.get(SYNC_FILE_NAME)!;
  await requestLocalFolderPermission();
  expect(choice()).toBeTruthy();
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toMatchObject({ fingerprint: null });
  await cancelLocalFolderChoice();
  await syncNow();
  expect(choice()).toBeTruthy();
  expect(file.commits).toBe(1);
});

it('checks the actual bytes when the debounced autosync fires', async () => {
  const dir = new MockDirectory('自动同步');
  const a = await prepare('文件A');
  await connectLocalFolder(async () => dir);
  const file = dir.files.get(SYNC_FILE_NAME)!;
  vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout'] });
  const stop = startLocalFolderAutoSync();
  try {
    useWorkspaceStore.getState().updateBoard('home', { title: '本机B' });
    file.text = a.replace('文件A', '文件C');
    await vi.advanceTimersByTimeAsync(2600);
    await vi.waitFor(() => expect(getLocalFolderSyncSnapshot().pending).toBeTruthy());
    expect(file.commits).toBe(1);
    expect(JSON.parse(file.text).snapshot.boards.home.title).toBe('文件C');
  } finally {
    stop();
    vi.useRealTimers();
  }
});

it.each([1, 2])('keeps the previous folder safe if restoring fails to persist metadata at step %s', async failAt => {
  const previous = new MockDirectory('以前的目录');
  const next = new MockDirectory('新目录');
  const a = await prepare('文件 A');
  await prepare('本机 B');
  await connectLocalFolder(async () => previous);
  const b = previous.read();
  next.seed(a);
  await connectLocalFolder(async () => next);
  const token = choice().token;
  const put = IDBObjectStore.prototype.put;
  let writes = 0;
  const fault = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (key === SYNC_HANDLE_KEY && ++writes === failAt) throw new DOMException('配额不足', 'QuotaExceededError');
    return put.call(this, value, key);
  });
  try {
    expect(await resolveLocalFolderChoice(token, 'restore')).toBe(failAt === 2);
  } finally {
    fault.mockRestore();
  }
  expect(previous.read()).toBe(b);
  expect(getLocalFolderSyncSnapshot().error).toBeTruthy();
  expect(useWorkspaceStore.getState().boards.home.title).toBe(failAt === 1 ? '本机 B' : '文件 A');
  if (failAt === 2) {
    expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toMatchObject({ fingerprint: null });
    await cancelLocalFolderChoice();
    await syncNow();
    expect(previous.read()).toBe(b);
    expect(choice().folderName).toBe(previous.name);
  }
});

it('retries an interrupted initial write to its own empty placeholder', async () => {
  const dir = new MockDirectory('空目录');
  const get = dir.getFileHandle.bind(dir);
  const fault = vi.spyOn(dir, 'getFileHandle').mockImplementation(async (name, options) => {
    const result = await get(name, options);
    if (options.create) dir.files.get(name)!.fail = 'write';
    return result;
  });
  await connectLocalFolder(async () => dir);
  fault.mockRestore();
  expect(getLocalFolderSyncSnapshot().error).toBeTruthy();
  expect(dir.read()).toBe('');
  dir.files.get(SYNC_FILE_NAME)!.fail = null;
  await syncNow();
  expect(JSON.parse(dir.read()!).app).toBe('paulnote');
});

it.each([false, true])('cancels a re-pick of the same directory, checking for intervening changes (%s)', async changed => {
  const dir = new MockDirectory('原目录');
  await prepare('内容A');
  await connectLocalFolder(async () => dir);
  const file = dir.files.get(SYNC_FILE_NAME)!;
  watchAutoSync();
  await connectLocalFolder(async () => dir);
  expect(choice().folderName).toBe(dir.name);
  expect(await getWorkspaceMeta(SYNC_HANDLE_KEY)).toMatchObject({ fingerprint: null });
  if (changed) file.text = file.text.replace('内容A', '内容C');
  useWorkspaceStore.getState().updateBoard('home', { title: '本机B' });
  await cancelLocalFolderChoice();
  await waitForAutoSync();
  if (changed) {
    expect(choice().folderName).toBe(dir.name);
    expect(JSON.parse(file.text).snapshot.boards.home.title).toBe('内容C');
  } else {
    expect(getLocalFolderSyncSnapshot().pending).toBeNull();
    expect(JSON.parse(file.text).snapshot.boards.home.title).toBe('本机B');
  }
});

it('drops a manual sync queued against a choice that has already restored the file', async () => {
  const dir = new MockDirectory('恢复目录');
  const a = await prepare('文件 A');
  const file = dir.seed(a);
  await prepare('本机 B');
  await connectLocalFolder(async () => dir);
  const [restored] = await Promise.all([resolveLocalFolderChoice(choice().token, 'restore'), syncNow()]);
  expect(restored).toBe(true);
  expect(file.commits).toBe(0);
  expect(file.text).toBe(a);
});

it('aborts before close when the old handle was moved and its replacement has identical bytes', async () => {
  const dir = new MockDirectory('恢复目录');
  const a = await prepare('文件 A');
  const moved = dir.seed(a);
  await prepare('本机 B');
  await connectLocalFolder(async () => dir);
  const token = choice().token;
  moved.beforeCloseCheck = () => {
    dir.files.set('移走的原文件', moved);
    dir.seed(a);
  };
  expect(await resolveLocalFolderChoice(token, 'replace')).toBe(false);
  expect(choice().token).not.toBe(token);
  expect(moved.aborts).toBe(1);
  expect(moved.text).toBe(a);
  expect(dir.read()).toBe(a);
  expect(getLocalFolderSyncSnapshot().error).toBe('同步文件已变化，请重新选择。');
});
