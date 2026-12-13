import { getWorkspaceMeta, readBackupData, referencedAssets, setWorkspaceMeta } from './idb';
import {
  LAST_MANUAL_BACKUP_KEY,
  getLocalFolderSyncSnapshot,
  type LocalFolderSyncState,
  type SyncWritable,
} from './localFolderSync';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { StoredAsset, WorkspaceSnapshot } from '../types/workspace';

export const LAST_CONFIRMED_FILE_BACKUP_KEY = 'lastConfirmedFileBackup';
export const BACKUP_STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;

export interface ConfirmedFileBackupRecord {
  at: number;
  fileName: string;
}

export interface BrowserQuotaEstimate {
  status: 'available' | 'partial' | 'unavailable';
  usageBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
}

export interface AttachmentUsageStats {
  uniqueAssetCount: number;
  deduplicatedBytes: number;
  referencedAssetCount: number;
  totalReferenceCount: number;
  sharedReferenceCount: number;
  imageCardCount: number;
  mediaCardCount: number;
}

export interface BrowserSaveHealth {
  status: 'idle' | 'saving' | 'saved' | 'error';
  savedAt: number | null;
}

export type ExternalTargetKind =
  | 'connected'
  | 'syncing'
  | 'needs-permission'
  | 'write-error'
  | 'pending-choice'
  | 'selecting'
  | 'disconnected'
  | 'unsupported';

export interface ExternalTargetHealth {
  kind: ExternalTargetKind;
  folderName: string | null;
  error: string | null;
}

export interface ExternalBackupHealth {
  status: 'healthy' | 'stale' | 'never';
  lastConfirmedAt: number | null;
  lastConfirmedSource: 'folder' | 'file' | null;
  lastConfirmedTarget: string | null;
  lastFolderSyncAt: number | null;
  lastFileExportAt: number | null;
  lastFileExportName: string | null;
  hasUnsyncedLocalChanges: boolean;
}

export interface UnconfirmedDownloadHealth {
  lastInitiatedAt: number | null;
  confirmed: false;
}

export interface StorageHealthReport {
  boardCount: number;
  cardCount: number;
  trashCount: number;
  snapshotBytes: number;
  workspaceEstimatedBytes: number;
  attachments: AttachmentUsageStats;
  quota: BrowserQuotaEstimate;
  browserSave: BrowserSaveHealth;
  externalBackup: ExternalBackupHealth;
  unconfirmedDownload: UnconfirmedDownloadHealth;
  target: ExternalTargetHealth;
  offline: boolean;
}

export interface SaveFileHandle {
  readonly name: string;
  createWritable(): Promise<SyncWritable>;
}

export interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

export type SaveFilePicker = (options?: SaveFilePickerOptions) => Promise<SaveFileHandle>;

export type SaveBackupFileResult =
  | { ok: true; at: number; fileName: string }
  | { ok: false; reason: 'unsupported' | 'cancelled' | 'denied' | 'write-failed'; message: string };

export type BrowserDownloadResult =
  | { ok: true; initiatedAt: number; fileName: string; confirmed: false }
  | { ok: false; message: string };

function validTimestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function safeNonNegativeBytes(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function safePositiveBytes(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function isAbortError(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError';
}

function isPermissionDeniedError(error: unknown): boolean {
  return (error instanceof DOMException || error instanceof Error)
    && (error.name === 'NotAllowedError' || error.name === 'SecurityError');
}

export function normalizeConfirmedFileBackup(value: unknown): ConfirmedFileBackupRecord | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<ConfirmedFileBackupRecord>;
  const at = validTimestamp(candidate.at);
  if (at === null) return null;
  const fileName = typeof candidate.fileName === 'string' && candidate.fileName.trim()
    ? candidate.fileName.trim()
    : 'paulnote-backup.paulnote.json';
  return { at, fileName };
}

export function buildBackupFileName(now = new Date()): string {
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return 'paulnote-backup-' + date + '.paulnote.json';
}

export function computeAttachmentUsage(
  snapshot: WorkspaceSnapshot | null | undefined,
  assets: readonly StoredAsset[] | null | undefined,
): AttachmentUsageStats {
  const uniqueById = new Map<string, StoredAsset>();
  for (const asset of assets ?? []) {
    if (!asset || typeof asset.id !== 'string' || !asset.id || uniqueById.has(asset.id)) continue;
    uniqueById.set(asset.id, asset);
  }

  let deduplicatedBytes = 0;
  for (const asset of uniqueById.values()) {
    const size = asset.blob?.size;
    if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
      deduplicatedBytes += size;
    }
  }

  let imageCardCount = 0;
  let mediaCardCount = 0;
  let totalReferenceCount = 0;

  const countRefs = (
    cards: WorkspaceSnapshot['cards'] | undefined,
    boards: WorkspaceSnapshot['boards'] | undefined,
    includeLiveCardCounts: boolean,
  ) => {
    for (const card of Object.values(cards ?? {})) {
      if (includeLiveCardCounts) {
        if (card.type === 'image') imageCardCount += 1;
        else if (card.type === 'media') mediaCardCount += 1;
      }
      if ((card.type === 'image' || card.type === 'media') && card.assetId) {
        totalReferenceCount += 1;
      }
    }
    for (const board of Object.values(boards ?? {})) {
      if (typeof board.icon === 'string' && board.icon.startsWith('asset:') && board.icon.length > 6) {
        totalReferenceCount += 1;
      }
    }
  };

  countRefs(snapshot?.cards, snapshot?.boards, true);
  for (const entry of snapshot?.trash ?? []) {
    countRefs(entry.cards, entry.boards, false);
  }

  const referencedIds = snapshot ? referencedAssets(snapshot) : new Set<string>();
  const referencedAssetCount = referencedIds.size;

  return {
    uniqueAssetCount: uniqueById.size,
    deduplicatedBytes,
    referencedAssetCount,
    totalReferenceCount,
    sharedReferenceCount: Math.max(0, totalReferenceCount - referencedAssetCount),
    imageCardCount,
    mediaCardCount,
  };
}

export function estimateSnapshotBytes(snapshot: WorkspaceSnapshot | null | undefined): number {
  if (!snapshot) return 0;
  try {
    return new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  } catch {
    return 0;
  }
}

export async function readBrowserQuotaEstimate(
  storage?: Pick<StorageManager, 'estimate'> | null,
): Promise<BrowserQuotaEstimate> {
  const target = storage !== undefined
    ? storage
    : (typeof navigator !== 'undefined' ? navigator.storage : null);

  if (!target || typeof target.estimate !== 'function') {
    return { status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null };
  }

  try {
    const raw = await target.estimate();
    const usageBytes = safeNonNegativeBytes(raw?.usage);
    const quotaBytes = safePositiveBytes(raw?.quota);
    if (usageBytes === null && quotaBytes === null) {
      return { status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null };
    }
    if (usageBytes !== null && quotaBytes !== null) {
      const percentUsed = Math.min(100, Math.round((usageBytes / quotaBytes) * 1000) / 10);
      return { status: 'available', usageBytes, quotaBytes, percentUsed };
    }
    return { status: 'partial', usageBytes, quotaBytes, percentUsed: null };
  } catch {
    return { status: 'unavailable', usageBytes: null, quotaBytes: null, percentUsed: null };
  }
}

export function resolveExternalTargetHealth(sync: LocalFolderSyncState): ExternalTargetHealth {
  if (sync.pending) {
    return { kind: 'pending-choice', folderName: sync.pending.folderName, error: sync.error };
  }
  if (sync.status === 'needs-permission') {
    return { kind: 'needs-permission', folderName: sync.candidateName ?? sync.folderName, error: sync.error };
  }
  if (sync.error && (sync.candidateName || sync.status === 'connected')) {
    return { kind: 'write-error', folderName: sync.candidateName ?? sync.folderName, error: sync.error };
  }
  if (sync.candidateName) {
    return { kind: 'selecting', folderName: sync.candidateName, error: null };
  }
  if (sync.status === 'connected' && sync.syncing) {
    return { kind: 'syncing', folderName: sync.folderName, error: null };
  }
  if (sync.status === 'connected') {
    return { kind: 'connected', folderName: sync.folderName, error: null };
  }
  if (!sync.supported) {
    return { kind: 'unsupported', folderName: null, error: sync.error };
  }
  return { kind: 'disconnected', folderName: null, error: sync.error };
}

export function buildStorageHealthReport(input: {
  snapshot: WorkspaceSnapshot | null | undefined;
  assets: readonly StoredAsset[] | null | undefined;
  quota: BrowserQuotaEstimate;
  saveStatus: BrowserSaveHealth['status'];
  sync: LocalFolderSyncState;
  confirmedFileBackup: ConfirmedFileBackupRecord | null;
  lastDownloadInitiatedAt: number | null;
  offline: boolean;
  now?: number;
}): StorageHealthReport {
  const now = input.now ?? Date.now();
  const attachments = computeAttachmentUsage(input.snapshot, input.assets);
  const snapshotBytes = estimateSnapshotBytes(input.snapshot);
  const savedAt = validTimestamp(input.snapshot?.updatedAt);
  const hasExplicitConfirmedFolder = input.sync.confirmedSyncedAt !== undefined;
  const lastFolderSyncAt = validTimestamp(
    hasExplicitConfirmedFolder ? input.sync.confirmedSyncedAt : input.sync.lastSyncedAt,
  );
  const lastFolderTarget = lastFolderSyncAt !== null
    ? (hasExplicitConfirmedFolder
      ? (input.sync.confirmedFolderName ?? (!input.sync.candidateName ? input.sync.folderName : null))
      : (!input.sync.candidateName ? input.sync.folderName : null))
    : null;
  const lastFileExportAt = validTimestamp(input.confirmedFileBackup?.at);
  const lastFileExportName = lastFileExportAt !== null ? input.confirmedFileBackup?.fileName ?? null : null;

  let lastConfirmedAt: number | null = null;
  let lastConfirmedSource: 'folder' | 'file' | null = null;
  let lastConfirmedTarget: string | null = null;

  if (lastFolderSyncAt !== null && (lastFileExportAt === null || lastFolderSyncAt >= lastFileExportAt)) {
    lastConfirmedAt = lastFolderSyncAt;
    lastConfirmedSource = 'folder';
    lastConfirmedTarget = lastFolderTarget;
  } else if (lastFileExportAt !== null) {
    lastConfirmedAt = lastFileExportAt;
    lastConfirmedSource = 'file';
    lastConfirmedTarget = lastFileExportName;
  }

  const externalStatus: ExternalBackupHealth['status'] = lastConfirmedAt === null
    ? 'never'
    : now - lastConfirmedAt > BACKUP_STALE_THRESHOLD_MS
      ? 'stale'
      : 'healthy';

  return {
    boardCount: Object.keys(input.snapshot?.boards ?? {}).length,
    cardCount: Object.keys(input.snapshot?.cards ?? {}).length,
    trashCount: (input.snapshot?.trash ?? []).length,
    snapshotBytes,
    workspaceEstimatedBytes: snapshotBytes + attachments.deduplicatedBytes,
    attachments,
    quota: input.quota,
    browserSave: {
      status: input.saveStatus,
      savedAt,
    },
    externalBackup: {
      status: externalStatus,
      lastConfirmedAt,
      lastConfirmedSource,
      lastConfirmedTarget,
      lastFolderSyncAt,
      lastFileExportAt,
      lastFileExportName,
      hasUnsyncedLocalChanges: lastConfirmedAt !== null && savedAt !== null && savedAt > lastConfirmedAt,
    },
    unconfirmedDownload: {
      lastInitiatedAt: validTimestamp(input.lastDownloadInitiatedAt),
      confirmed: false,
    },
    target: resolveExternalTargetHealth(input.sync),
    offline: input.offline,
  };
}

export async function readStorageHealth(options?: {
  storage?: Pick<StorageManager, 'estimate'> | null;
  sync?: LocalFolderSyncState;
  saveStatus?: BrowserSaveHealth['status'];
  offline?: boolean;
  now?: number;
}): Promise<StorageHealthReport> {
  const [backupData, rawFileBackup, rawDownloadAt, quota] = await Promise.all([
    readBackupData(),
    getWorkspaceMeta<ConfirmedFileBackupRecord>(LAST_CONFIRMED_FILE_BACKUP_KEY).catch(() => undefined),
    getWorkspaceMeta<number>(LAST_MANUAL_BACKUP_KEY).catch(() => undefined),
    readBrowserQuotaEstimate(options?.storage),
  ]);

  return buildStorageHealthReport({
    snapshot: backupData.snapshot,
    assets: backupData.assets,
    quota,
    saveStatus: options?.saveStatus ?? useWorkspaceStore.getState().saveStatus,
    sync: options?.sync ?? getLocalFolderSyncSnapshot(),
    confirmedFileBackup: normalizeConfirmedFileBackup(rawFileBackup),
    lastDownloadInitiatedAt: validTimestamp(rawDownloadAt),
    offline: options?.offline ?? (typeof navigator !== 'undefined' ? navigator.onLine === false : false),
    now: options?.now,
  });
}

export function isSaveFilePickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

function browserSaveFilePicker(): SaveFilePicker | undefined {
  if (!isSaveFilePickerSupported()) return undefined;
  const host = window as Window & { showSaveFilePicker?: SaveFilePicker };
  const picker = host.showSaveFilePicker;
  if (!picker) return undefined;
  return options => picker.call(host, options);
}

export async function saveBackupToLocalFile(options?: {
  picker?: SaveFilePicker;
  exportJson?: () => Promise<string>;
  now?: () => number;
}): Promise<SaveBackupFileResult> {
  const picker = options?.picker ?? browserSaveFilePicker();
  if (!picker) {
    return {
      ok: false,
      reason: 'unsupported',
      message: '当前浏览器不支持直接保存到指定文件，请使用浏览器下载导出。',
    };
  }

  let handle: SaveFileHandle;
  try {
    handle = await picker({
      suggestedName: buildBackupFileName(new Date((options?.now ?? Date.now)())),
      types: [{ description: 'Paulnote 备份文件', accept: { 'application/json': ['.paulnote.json', '.json'] } }],
    });
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, reason: 'cancelled', message: '已取消导出，最近成功备份时间未改变。' };
    }
    if (isPermissionDeniedError(error)) {
      return { ok: false, reason: 'denied', message: '未获得文件写入权限，备份未写入磁盘。' };
    }
    return {
      ok: false,
      reason: 'write-failed',
      message: error instanceof Error && error.message ? error.message : '选择保存位置失败。',
    };
  }

  let writable: SyncWritable | null = null;
  let committed = false;
  try {
    const json = await (options?.exportJson ?? (() => useWorkspaceStore.getState().exportBackupJSON()))();
    writable = await handle.createWritable();
    await writable.write(json);
    await writable.close();
    committed = true;
  } catch (error) {
    if (writable && !committed) {
      await writable.abort?.().catch(() => {});
    }
    if (isPermissionDeniedError(error)) {
      return { ok: false, reason: 'denied', message: '未获得文件写入权限，备份未写入磁盘。' };
    }
    return {
      ok: false,
      reason: 'write-failed',
      message: error instanceof Error && error.message ? error.message : '磁盘写入失败，备份未完成。',
    };
  }

  const at = (options?.now ?? Date.now)();
  const fileName = typeof handle.name === 'string' && handle.name.trim()
    ? handle.name.trim()
    : buildBackupFileName(new Date(at));
  await setWorkspaceMeta<ConfirmedFileBackupRecord>(LAST_CONFIRMED_FILE_BACKUP_KEY, { at, fileName });
  return { ok: true, at, fileName };
}

export async function initiateBrowserBackupDownload(options?: {
  exportJson?: () => Promise<string>;
  triggerDownload?: (json: string, fileName: string) => void;
  now?: () => number;
}): Promise<BrowserDownloadResult> {
  try {
    const now = (options?.now ?? Date.now)();
    const fileName = buildBackupFileName(new Date(now));
    const json = await (options?.exportJson ?? (() => useWorkspaceStore.getState().exportBackupJSON()))();
    if (options?.triggerDownload) {
      options.triggerDownload(json, fileName);
    } else {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const link = document.createElement('a');
      link.download = fileName;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    await setWorkspaceMeta(LAST_MANUAL_BACKUP_KEY, now);
    return { ok: true, initiatedAt: now, fileName, confirmed: false };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : '发起备份下载失败。',
    };
  }
}
