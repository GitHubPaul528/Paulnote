import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteWorkspaceMeta, putAsset, setWorkspaceMeta } from '../../src/lib/idb';
import {
  LAST_MANUAL_BACKUP_KEY,
  SYNC_FILE_NAME,
  cancelLocalFolderChoice,
  connectLocalFolder,
  disconnectLocalFolder,
  getLocalFolderSyncSnapshot,
  refreshLocalFolderPermissionStatus,
  syncNow,
  type LocalFolderSyncState,
  type SyncDirectoryHandle,
  type SyncFileHandle,
  type SyncPermission,
  type SyncWritable,
} from '../../src/lib/localFolderSync';
import {
  BACKUP_STALE_THRESHOLD_MS,
  LAST_CONFIRMED_FILE_BACKUP_KEY,
  buildStorageHealthReport,
  computeAttachmentUsage,
  initiateBrowserBackupDownload,
  readBrowserQuotaEstimate,
  readStorageHealth,
  saveBackupToLocalFile,
  type SaveFileHandle,
} from '../../src/lib/storageHealth';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { StoredAsset, WorkspaceSnapshot } from '../../src/types/workspace';

class MemorySyncFile {
  text = '';
  failWrite = false;
  failClose = false;
  aborts = 0;
}

class MockSyncFileHandle implements SyncFileHandle {
  constructor(private readonly file: MemorySyncFile) {}
  async isSameEntry(other: SyncFileHandle): Promise<boolean> {
    return other instanceof MockSyncFileHandle && other.file === this.file;
  }
  async getFile(): Promise<File> {
    return new File([this.file.text], SYNC_FILE_NAME, { type: 'application/json', lastModified: 100 });
  }
  async createWritable(): Promise<SyncWritable> {
    const file = this.file;
    let buffered = '';
    return {
      async write(data: string) {
        buffered = data;
        if (file.failWrite) throw new Error('模拟磁盘写入失败');
      },
      async close() {
        if (file.failClose) throw new Error('模拟磁盘关闭失败');
        file.text = buffered;
      },
      async abort() {
        file.aborts += 1;
      },
    };
  }
}

class MockSyncDirectory implements SyncDirectoryHandle {
  permission: SyncPermission = 'granted';
  failNextWrite = false;
  queryCalls = 0;
  requestCalls = 0;
  readonly files = new Map<string, MemorySyncFile>();
  constructor(readonly name: string) {}
  queryPermission(): Promise<SyncPermission> {
    this.queryCalls += 1;
    return Promise.resolve(this.permission);
  }
  requestPermission(): Promise<SyncPermission> {
    this.requestCalls += 1;
    return Promise.resolve(this.permission);
  }
  async getFileHandle(name: string, options: { create: boolean }): Promise<SyncFileHandle> {
    let file = this.files.get(name);
    if (!file) {
      if (!options.create) throw new DOMException('missing', 'NotFoundError');
      file = new MemorySyncFile();
      if (this.failNextWrite) {
        file.failWrite = true;
        this.failNextWrite = false;
      }
      this.files.set(name, file);
    }
    return new MockSyncFileHandle(file);
  }
}

function makeAsset(id: string, byteLength: number): StoredAsset {
  return {
    id,
    mimeType: 'image/png',
    blob: new Blob([new Uint8Array(byteLength)], { type: 'image/png' }),
    width: 100,
    height: 100,
    createdAt: 1000,
  };
}

function makeDisconnectedSync(overrides: Partial<LocalFolderSyncState> = {}): LocalFolderSyncState {
  return {
    pending: null,
    candidateName: null,
    supported: true,
    status: 'disconnected',
    folderName: null,
    lastSyncedAt: null,
    confirmedFolderName: null,
    confirmedSyncedAt: null,
    syncing: false,
    error: null,
    ...overrides,
  };
}

beforeEach(async () => {
  await disconnectLocalFolder();
  await deleteWorkspaceMeta(LAST_MANUAL_BACKUP_KEY);
  await deleteWorkspaceMeta(LAST_CONFIRMED_FILE_BACKUP_KEY);
  await useWorkspaceStore.getState().hydrateFromIDB();
});

describe('storage usage and deduplicated attachments', () => {
  it('counts shared Blob attachments only once across multiple cards, board icons, and trash', () => {
    const sharedAsset = makeAsset('shared-blob', 4096);
    const secondAsset = makeAsset('second-blob', 2048);
    const snapshot: WorkspaceSnapshot = {
      schemaVersion: 1,
      updatedAt: 5000,
      boards: {
        home: {
          id: 'home',
          parentId: null,
          title: 'Home',
          icon: 'asset:shared-blob',
          iconColor: 'blue',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: 1,
          updatedAt: 5000,
        },
      },
      cards: {
        img1: {
          id: 'img1', boardId: 'home', columnId: null, order: 0, type: 'image',
          x: 0, y: 0, width: 200, zIndex: 1, createdAt: 1, updatedAt: 1,
          assetId: 'shared-blob', caption: 'A', naturalWidth: 100, naturalHeight: 100,
        },
        img2: {
          id: 'img2', boardId: 'home', columnId: null, order: 1, type: 'image',
          x: 240, y: 0, width: 200, zIndex: 2, createdAt: 1, updatedAt: 1,
          assetId: 'shared-blob', caption: 'B', naturalWidth: 100, naturalHeight: 100,
        },
        media1: {
          id: 'media1', boardId: 'home', columnId: null, order: 2, type: 'media',
          x: 480, y: 0, width: 200, zIndex: 3, createdAt: 1, updatedAt: 1,
          mediaKind: 'audio', url: '', assetId: 'second-blob', title: 'Clip',
        },
        missingRef: {
          id: 'missingRef', boardId: 'home', columnId: null, order: 3, type: 'image',
          x: 720, y: 0, width: 200, zIndex: 4, createdAt: 1, updatedAt: 1,
          assetId: 'missing-id', caption: 'Missing', naturalWidth: 100, naturalHeight: 100,
        },
      },
      lines: {},
      trash: [
        {
          id: 't1',
          deletedAt: 10,
          originBoardId: 'home',
          originBoardTitle: 'Home',
          summary: 'Trashed image',
          rootCardIds: ['trashedImg'],
          boards: {},
          cards: {
            trashedImg: {
              id: 'trashedImg', boardId: 'home', columnId: null, order: 0, type: 'image',
              x: 0, y: 0, width: 200, zIndex: 1, createdAt: 1, updatedAt: 1,
              assetId: 'shared-blob', caption: 'Trashed', naturalWidth: 100, naturalHeight: 100,
            },
          },
          lines: {},
        },
      ],
    };

    // Pass duplicate asset id in array as well to ensure strict deduplication.
    const stats = computeAttachmentUsage(snapshot, [sharedAsset, sharedAsset, secondAsset]);
    expect(stats.uniqueAssetCount).toBe(2);
    expect(stats.deduplicatedBytes).toBe(4096 + 2048);
    expect(stats.referencedAssetCount).toBe(3);
    expect(stats.totalReferenceCount).toBe(6);
    expect(stats.sharedReferenceCount).toBe(3);
    expect(stats.imageCardCount).toBe(3);
    expect(stats.mediaCardCount).toBe(1);
  });

  it('never reports unknown browser quota as zero when storage.estimate is missing, rejecting, or empty', async () => {
    const missingApi = await readBrowserQuotaEstimate(null);
    expect(missingApi).toEqual({ status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null });

    const noEstimateFn = await readBrowserQuotaEstimate({} as Pick<StorageManager, 'estimate'>);
    expect(noEstimateFn).toEqual({ status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null });

    const rejectingApi = await readBrowserQuotaEstimate({
      estimate: () => Promise.reject(new Error('SecurityError')),
    });
    expect(rejectingApi).toEqual({ status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null });

    const zeroQuotaApi = await readBrowserQuotaEstimate({
      estimate: () => Promise.resolve({ usage: undefined, quota: 0 }),
    });
    expect(zeroQuotaApi).toEqual({ status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null });

    const partialApi = await readBrowserQuotaEstimate({
      estimate: () => Promise.resolve({ usage: 2048 }),
    });
    expect(partialApi).toEqual({ status: 'partial', usageBytes: 2048, quotaBytes: null, percentUsed: null });

    const validApi = await readBrowserQuotaEstimate({
      estimate: () => Promise.resolve({ usage: 256 * 1024, quota: 1024 * 1024 }),
    });
    expect(validApi).toEqual({
      status: 'available',
      usageBytes: 256 * 1024,
      quotaBytes: 1024 * 1024,
      percentUsed: 25,
    });
  });
});

describe('backup health distinction and failure isolation', () => {
  it('distinguishes browser local save, unconfirmed download, and confirmed external backup', async () => {
    // Legacy download timestamp from older versions must NOT count as a confirmed external backup.
    const legacyDownloadAt = 1_700_000_000_000;
    await setWorkspaceMeta(LAST_MANUAL_BACKUP_KEY, legacyDownloadAt);

    const beforeDownload = await readStorageHealth({
      storage: null,
      saveStatus: 'saved',
      sync: makeDisconnectedSync(),
      offline: false,
      now: legacyDownloadAt + 1000,
    });
    expect(beforeDownload.browserSave.status).toBe('saved');
    expect(beforeDownload.externalBackup.status).toBe('never');
    expect(beforeDownload.externalBackup.lastConfirmedAt).toBeNull();
    expect(beforeDownload.unconfirmedDownload.lastInitiatedAt).toBe(legacyDownloadAt);
    expect(beforeDownload.unconfirmedDownload.confirmed).toBe(false);

    // Initiating a browser download marks unconfirmed download only, never confirmed external backup.
    const downloadNow = 1_700_000_050_000;
    const downloadSpy = vi.fn();
    const downloadResult = await initiateBrowserBackupDownload({
      exportJson: () => Promise.resolve('{"app":"paulnote"}'),
      triggerDownload: downloadSpy,
      now: () => downloadNow,
    });
    expect(downloadResult.ok).toBe(true);
    if (downloadResult.ok) {
      expect(downloadResult.confirmed).toBe(false);
    }
    expect(downloadSpy).toHaveBeenCalledTimes(1);

    const afterDownload = await readStorageHealth({
      storage: null,
      saveStatus: 'saved',
      sync: makeDisconnectedSync(),
      offline: false,
      now: downloadNow + 1000,
    });
    expect(afterDownload.externalBackup.status).toBe('never');
    expect(afterDownload.externalBackup.lastConfirmedAt).toBeNull();
    expect(afterDownload.unconfirmedDownload.lastInitiatedAt).toBe(downloadNow);
  });

  it('updates last confirmed time only when direct file write succeeds, and preserves it on cancel, deny, or write failure', async () => {
    const t1 = 1_700_100_000_000;
    let writtenText = '';
    const okHandle: SaveFileHandle = {
      name: 'my-backup.paulnote.json',
      async createWritable() {
        let pending = '';
        return {
          async write(data: string) { pending = data; },
          async close() { writtenText = pending; },
          async abort() {},
        };
      },
    };

    const okResult = await saveBackupToLocalFile({
      picker: () => Promise.resolve(okHandle),
      exportJson: () => Promise.resolve('{"app":"paulnote","schemaVersion":1}'),
      now: () => t1,
    });
    expect(okResult).toEqual({ ok: true, at: t1, fileName: 'my-backup.paulnote.json' });
    expect(writtenText).toBe('{"app":"paulnote","schemaVersion":1}');

    const afterOk = await readStorageHealth({
      storage: null,
      sync: makeDisconnectedSync(),
      now: t1 + 1000,
    });
    expect(afterOk.externalBackup.status).toBe('healthy');
    expect(afterOk.externalBackup.lastConfirmedAt).toBe(t1);
    expect(afterOk.externalBackup.lastConfirmedSource).toBe('file');
    expect(afterOk.externalBackup.lastConfirmedTarget).toBe('my-backup.paulnote.json');

    // 1. User cancels file picker (AbortError) -> timestamp unchanged.
    const cancelResult = await saveBackupToLocalFile({
      picker: () => Promise.reject(new DOMException('cancelled', 'AbortError')),
      now: () => t1 + 5000,
    });
    expect(cancelResult.ok).toBe(false);
    if (!cancelResult.ok) expect(cancelResult.reason).toBe('cancelled');

    // 2. Permission denied (NotAllowedError) -> timestamp unchanged.
    const deniedResult = await saveBackupToLocalFile({
      picker: () => Promise.reject(new DOMException('denied', 'NotAllowedError')),
      now: () => t1 + 6000,
    });
    expect(deniedResult.ok).toBe(false);
    if (!deniedResult.ok) expect(deniedResult.reason).toBe('denied');

    // 3. Disk write failure -> abort called, timestamp unchanged.
    let abortCalled = 0;
    const failingHandle: SaveFileHandle = {
      name: 'broken.paulnote.json',
      async createWritable() {
        return {
          async write() { throw new Error('ENOSPC: no space left on device'); },
          async close() {},
          async abort() { abortCalled += 1; },
        };
      },
    };
    const writeFailResult = await saveBackupToLocalFile({
      picker: () => Promise.resolve(failingHandle),
      exportJson: () => Promise.resolve('{}'),
      now: () => t1 + 7000,
    });
    expect(writeFailResult.ok).toBe(false);
    if (!writeFailResult.ok) expect(writeFailResult.reason).toBe('write-failed');
    expect(abortCalled).toBe(1);

    const afterFailures = await readStorageHealth({
      storage: null,
      sync: makeDisconnectedSync(),
      now: t1 + 8000,
    });
    expect(afterFailures.externalBackup.lastConfirmedAt).toBe(t1);
    expect(afterFailures.externalBackup.lastConfirmedTarget).toBe('my-backup.paulnote.json');
  });

  it('detects revoked folder permission via read-only query without auto-requesting permission, and preserves lastSyncedAt on write failure', async () => {
    const dir = new MockSyncDirectory('测试同步目录');
    await connectLocalFolder(async () => dir);
    const firstSyncedAt = getLocalFolderSyncSnapshot().lastSyncedAt;
    expect(firstSyncedAt).toBeTypeOf('number');
    const requestCallsBefore = dir.requestCalls;

    // Revoke permission externally.
    dir.permission = 'prompt';
    const nextStatus = await refreshLocalFolderPermissionStatus();
    expect(nextStatus).toBe('needs-permission');
    expect(dir.requestCalls).toBe(requestCallsBefore);

    const revokedHealth = await readStorageHealth({ storage: null });
    expect(revokedHealth.target.kind).toBe('needs-permission');
    expect(revokedHealth.externalBackup.lastConfirmedAt).toBe(firstSyncedAt);
    expect(revokedHealth.externalBackup.lastConfirmedSource).toBe('folder');

    // Restore permission and inject disk write failure.
    dir.permission = 'granted';
    const file = dir.files.get(SYNC_FILE_NAME)!;
    file.failWrite = true;
    await syncNow();

    const failedSync = getLocalFolderSyncSnapshot();
    expect(failedSync.error).toBeTruthy();
    expect(failedSync.lastSyncedAt).toBe(firstSyncedAt);
    expect(file.aborts).toBeGreaterThan(0);

    const failedHealth = await readStorageHealth({ storage: null });
    expect(failedHealth.target.kind).toBe('write-error');
    expect(failedHealth.externalBackup.lastConfirmedAt).toBe(firstSyncedAt);
  });

  it('marks stale backups after 7 days and keeps confirmed backup intact across card edits and undo', async () => {
    const store = useWorkspaceStore.getState();
    const shared = makeAsset('shared-card-asset', 1024);
    await putAsset(shared);
    store.createCard('image', { boardId: 'home', x: 10, y: 10, initialData: { assetId: 'shared-card-asset', caption: 'A' } });
    store.createCard('image', { boardId: 'home', x: 260, y: 10, initialData: { assetId: 'shared-card-asset', caption: 'B' } });

    const dir = new MockSyncDirectory('本地备份');
    await connectLocalFolder(async () => dir);
    const confirmedAt = getLocalFolderSyncSnapshot().lastSyncedAt!;

    // Edit and undo on the workspace must not erase confirmed external backup status.
    const noteId = store.createCard('note', { boardId: 'home', x: 40, y: 200, initialData: { html: 'Draft' } });
    store.updateCard(noteId, { html: 'Updated' });
    store.undo();

    const afterUndo = await readStorageHealth({ storage: null, offline: true, now: confirmedAt + 5000 });
    expect(afterUndo.offline).toBe(true);
    expect(afterUndo.externalBackup.lastConfirmedAt).toBe(confirmedAt);
    expect(afterUndo.externalBackup.status).toBe('healthy');
    expect(afterUndo.attachments.deduplicatedBytes).toBe(1024);

    // Stale threshold check (> 7 days).
    const staleReport = buildStorageHealthReport({
      snapshot: null,
      assets: [],
      quota: { status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null },
      saveStatus: 'saved',
      sync: makeDisconnectedSync({
        lastSyncedAt: confirmedAt,
        confirmedSyncedAt: confirmedAt,
        confirmedFolderName: '本地备份',
        folderName: '本地备份',
        status: 'connected',
      }),
      confirmedFileBackup: null,
      lastDownloadInitiatedAt: null,
      offline: true,
      now: confirmedAt + BACKUP_STALE_THRESHOLD_MS + 1,
    });
    expect(staleReport.externalBackup.status).toBe('stale');
  });

  it('preserves folder A confirmed backup across candidate folder B write failure, permission denial, cancel, and switches only after B commits', async () => {
    const dirA = new MockSyncDirectory('合成A');
    await connectLocalFolder(async () => dirA);
    const syncedA = getLocalFolderSyncSnapshot().confirmedSyncedAt!;
    const contentA = dirA.files.get(SYNC_FILE_NAME)!.text;
    expect(syncedA).toBeTypeOf('number');
    expect(contentA).toBeTruthy();

    // Switch to empty folder B whose initial write fails.
    const dirB = new MockSyncDirectory('合成B');
    dirB.failNextWrite = true;
    await connectLocalFolder(async () => dirB);

    const afterBFail = await readStorageHealth({ storage: null });
    expect(afterBFail.externalBackup.lastConfirmedAt).toBe(syncedA);
    expect(afterBFail.externalBackup.lastConfirmedSource).toBe('folder');
    expect(afterBFail.externalBackup.lastConfirmedTarget).toBe('合成A');
    expect(afterBFail.target.kind).toBe('write-error');
    expect(afterBFail.target.folderName).toBe('合成B');

    // Read-only permission check on reopen keeps write-error and A's confirmed record without calling requestPermission.
    await refreshLocalFolderPermissionStatus();
    expect(dirB.requestCalls).toBe(0);
    const afterReopen = await readStorageHealth({ storage: null });
    expect(afterReopen.externalBackup.lastConfirmedAt).toBe(syncedA);
    expect(afterReopen.externalBackup.lastConfirmedTarget).toBe('合成A');
    expect(afterReopen.target.kind).toBe('write-error');
    expect(afterReopen.target.folderName).toBe('合成B');

    // Revoking permission on candidate B surfaces needs-permission for B while still preserving A's confirmed record.
    dirB.permission = 'denied';
    await refreshLocalFolderPermissionStatus();
    expect(dirB.requestCalls).toBe(0);
    const afterBDenied = await readStorageHealth({ storage: null });
    expect(afterBDenied.externalBackup.lastConfirmedAt).toBe(syncedA);
    expect(afterBDenied.externalBackup.lastConfirmedTarget).toBe('合成A');
    expect(afterBDenied.target.kind).toBe('needs-permission');
    expect(afterBDenied.target.folderName).toBe('合成B');

    // Cancelling candidate B restores A as target without touching A's original file.
    await cancelLocalFolderChoice();
    const afterCancel = await readStorageHealth({ storage: null });
    expect(afterCancel.target.kind).toBe('connected');
    expect(afterCancel.target.folderName).toBe('合成A');
    expect(afterCancel.externalBackup.lastConfirmedAt).toBe(syncedA);
    expect(afterCancel.externalBackup.lastConfirmedTarget).toBe('合成A');
    expect(dirA.files.get(SYNC_FILE_NAME)!.text).toBe(contentA);

    // Retry switching to B: fail once, clear fault, retry syncNow() -> only now updates confirmed target to B.
    const dirB2 = new MockSyncDirectory('合成B');
    dirB2.failNextWrite = true;
    await connectLocalFolder(async () => dirB2);
    const beforeRetry = await readStorageHealth({ storage: null });
    expect(beforeRetry.externalBackup.lastConfirmedTarget).toBe('合成A');
    expect(beforeRetry.target.kind).toBe('write-error');

    dirB2.files.get(SYNC_FILE_NAME)!.failWrite = false;
    await syncNow();
    const afterRetry = await readStorageHealth({ storage: null });
    expect(afterRetry.target.kind).toBe('connected');
    expect(afterRetry.target.folderName).toBe('合成B');
    expect(afterRetry.externalBackup.lastConfirmedTarget).toBe('合成B');
    expect(afterRetry.externalBackup.lastConfirmedAt).toBeGreaterThanOrEqual(syncedA);
    expect(dirA.files.get(SYNC_FILE_NAME)!.text).toBe(contentA);
  });
});
