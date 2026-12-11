import { useEffect, useRef, useState } from 'react';
import { Download, FolderDown, FolderOpen, FolderSync, RefreshCw, Unlink, Upload } from 'lucide-react';
import { getWorkspaceMeta, setWorkspaceMeta } from '../../lib/idb';
import { formatBytes, getLocalStorageStats, type LocalStorageStats } from '../../lib/imageCompress';
import {
  LAST_MANUAL_BACKUP_KEY, connectLocalFolder, disconnectLocalFolder, getLocalFolderSyncSnapshot,
  hydrateLocalFolderSync, requestLocalFolderPermission, restoreFromLocalFolder, startLocalFolderAutoSync,
  syncNow, useLocalFolderSync,
} from '../../lib/localFolderSync';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ImportMilanoteModal } from './ImportMilanoteModal';
import { control, WorkspaceDialog } from './WorkspaceCanvas';

const validationMessages: Record<string, string> = {
  INVALID_JSON: '这不是有效的 Paulnote 备份文件。',
  UNSUPPORTED_SCHEMA: '此备份使用了不受支持的版本。',
  MISSING_ROOT_BOARD: '备份缺少首页看板。',
};

const MANUAL_BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

function formatSynced(at: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at);
}

let localFolderSyncBooted = false;
function bootLocalFolderSync() {
  if (localFolderSyncBooted || typeof window === 'undefined') return;
  localFolderSyncBooted = true;
  void hydrateLocalFolderSync().finally(() => { startLocalFolderAutoSync(); });
}
bootLocalFolderSync();

export function BackupModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'backup' | 'milanote'>('backup');
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [stats, setStats] = useState<LocalStorageStats | null>(null);
  const [lastManualBackupAt, setLastManualBackupAt] = useState<number | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const sync = useLocalFolderSync();
  useEffect(() => {
    let active = true;
    void getLocalStorageStats().then(next => { if (active) setStats(next); }, () => { if (active) setStats(null); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void getWorkspaceMeta<number>(LAST_MANUAL_BACKUP_KEY).then(value => {
      if (active) setLastManualBackupAt(typeof value === 'number' ? value : null);
    }, () => { if (active) setLastManualBackupAt(null); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (sync.status !== 'connected') setConfirmRestore(false);
  }, [sync.status]);
  const manualBackupStale = sync.status === 'disconnected'
    && lastManualBackupAt !== null
    && Date.now() - lastManualBackupAt > MANUAL_BACKUP_STALE_MS;
  async function run(operation: () => Promise<void>) {
    setBusy(true); setError(''); setStatus('');
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '备份操作失败。'); }
    finally { setBusy(false); }
  }
  async function download() {
    const json = await useWorkspaceStore.getState().exportBackupJSON();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    link.download = 'paulnote-backup-' + date + '.paulnote.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const savedAt = Date.now();
    await setWorkspaceMeta(LAST_MANUAL_BACKUP_KEY, savedAt);
    setLastManualBackupAt(savedAt);
    setStatus('备份已导出。');
  }
  async function restore() {
    if (!file) return;
    const result = await useWorkspaceStore.getState().importBackupJSON(await file.text());
    setFile(null);
    if (result.ok) {
      setStatus('工作区已恢复。');
      void getLocalStorageStats().then(setStats, () => setStats(null));
    } else setError(validationMessages[result.error] ?? result.error);
  }
  async function connectFolder() {
    await connectLocalFolder();
    const next = getLocalFolderSyncSnapshot();
    if (!next.error && next.status === 'connected') setStatus('已关联本地文件夹。');
  }
  async function syncFolder() {
    await syncNow();
    const next = getLocalFolderSyncSnapshot();
    if (!next.error && next.status === 'connected') setStatus('已同步到本地文件夹。');
  }
  async function restoreFolder() {
    await restoreFromLocalFolder();
    const next = getLocalFolderSyncSnapshot();
    if (next.error || next.status !== 'connected') return;
    setConfirmRestore(false);
    setStatus('工作区已恢复。');
    void getLocalStorageStats().then(setStats, () => setStats(null));
  }
  return <WorkspaceDialog title="备份" busy={busy} onClose={onClose}>
    <div role="tablist" aria-label="备份与导入" className="mb-4 flex border-b border-(--border-chrome)">
      {(['backup', 'milanote'] as const).map(id => <button key={id} id={'tab-' + id} role="tab"
        aria-selected={tab === id} aria-controls={'panel-' + id} tabIndex={tab === id ? 0 : -1}
        disabled={busy} onClick={() => setTab(id)} onKeyDown={e => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 'backup' : e.key === 'End' ? 'milanote' : id === 'backup' ? 'milanote' : 'backup';
          setTab(next);
          document.getElementById('tab-' + next)?.focus();
        }}
        className={'border-b-2 px-3 py-2 text-sm focus-visible:outline-(--accent-primary) ' +
          (tab === id ? 'border-(--accent-primary) font-semibold' : 'border-transparent text-(--text-secondary) hover:bg-(--bg-hover)')}>
        {id === 'backup' ? '本地备份' : '从 Milanote 导入'}
      </button>)}
    </div>
    <div hidden={tab !== 'backup'} id="panel-backup" role="tabpanel" aria-labelledby="tab-backup">
      {stats && <p className="mb-4 text-xs text-(--text-muted) tabular-nums">
        本地占用：{stats.boardCount} 个看板 · {stats.cardCount} 张卡片 · {stats.imageCount} 张图片 ({formatBytes(stats.totalAssetBytes)})
      </p>}
      {manualBackupStale && <p className="mb-3 text-xs text-(--text-muted)">距上次手动导出备份已超过 7 天，建议尽快再导出一份。</p>}
      <div className="flex gap-2">
        <button className={control} disabled={busy || !!file} onClick={() => void run(download)}><Download size={15} />导出备份文件 (.paulnote.json)</button>
        <button className={control} disabled={busy} onClick={() => input.current?.click()}><Upload size={15} />导入备份文件</button>
        <input hidden ref={input} type="file" accept=".json,.paulnote.json,application/json" onChange={e => {
          setFile(e.target.files?.[0] ?? null); setError(''); setStatus(''); e.target.value = '';
        }} />
      </div>
      {file && <section className="mt-4 border-t border-(--border-chrome) pt-4">
        <p className="text-sm break-words">要用 <strong>{file.name}</strong> 替换当前的全部看板、卡片和图片吗？此操作无法撤销。</p>
        <div className="mt-3 flex justify-end gap-2"><button className={control} disabled={busy} onClick={() => setFile(null)}>取消</button>
          <button className={control + ' text-(--accent-danger)'} disabled={busy} onClick={() => void run(restore)}>替换工作区</button></div>
      </section>}
      {error && <p role="alert" className="mt-4 text-sm text-(--accent-danger)">{error}</p>}
      {(busy || status) && <p role="status" className="mt-4 text-sm text-(--text-secondary)">{busy ? '处理中…' : status}</p>}
      <section className="mt-4 border-t border-(--border-chrome) pt-4" aria-labelledby="local-folder-sync-title">
        <h3 id="local-folder-sync-title" className="text-sm font-semibold">本地文件夹自动同步</h3>
        {!sync.supported ? <p className="mt-2 text-xs leading-normal text-(--text-muted)">当前浏览器不支持文件夹自动同步（推荐使用 Chrome / Edge），请定期手动导出备份文件。</p>
          : sync.status === 'disconnected' ? <>
            <button type="button" className={control + ' mt-3'} disabled={busy || sync.syncing} onClick={() => void run(connectFolder)}>
              <FolderOpen size={15} />关联本地文件夹
            </button>
            <p className="mt-2 text-xs leading-normal text-(--text-muted)">选择本机目录或 iCloud / OneDrive 文件夹，编辑后自动落盘，不受浏览器清理缓存制约。</p>
          </> : <>
            <p className="mt-2 text-sm text-(--text-secondary)">已关联：<span className="text-(--text-primary)">{sync.folderName || '未命名文件夹'}</span></p>
            {sync.status === 'connected' && <p className="mt-1 text-xs text-(--text-muted) tabular-nums">
              {sync.syncing ? '正在同步…' : sync.lastSyncedAt ? '最近同步 ' + formatSynced(sync.lastSyncedAt) : '尚未同步'}
            </p>}
            {confirmRestore ? <div className="mt-3">
              <p className="text-sm">要用文件夹中的同步文件替换当前的全部看板、卡片和图片吗？此操作无法撤销。</p>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" className={control} disabled={busy} onClick={() => setConfirmRestore(false)}>取消</button>
                <button type="button" className={control + ' text-(--accent-danger)'} disabled={busy || sync.syncing} onClick={() => void run(restoreFolder)}>替换工作区</button>
              </div>
            </div> : <div className="mt-3 flex flex-wrap gap-2">
              {sync.status === 'needs-permission'
                ? <button type="button" className={control} disabled={busy || sync.syncing} onClick={() => void run(requestLocalFolderPermission)}><FolderSync size={15} />恢复同步授权</button>
                : <>
                  <button type="button" className={control} disabled={busy || sync.syncing} onClick={() => void run(syncFolder)}><RefreshCw size={15} />立即同步</button>
                  <button type="button" className={control} disabled={busy || sync.syncing} onClick={() => setConfirmRestore(true)}><FolderDown size={15} />从文件夹恢复</button>
                </>}
              <button type="button" className={control} disabled={busy} onClick={() => void run(disconnectLocalFolder)}><Unlink size={15} />断开关联</button>
            </div>}
          </>}
        {sync.error && <p role="alert" className="mt-3 text-sm text-(--accent-danger)">{sync.error}</p>}
      </section>
    </div>
    <div hidden={tab !== 'milanote'} id="panel-milanote" role="tabpanel" aria-labelledby="tab-milanote">
      <ImportMilanoteModal onClose={onClose} />
    </div>
  </WorkspaceDialog>;
}
