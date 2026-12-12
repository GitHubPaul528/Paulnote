import { useEffect, useRef, useState } from 'react';
import { Archive, Download, FolderDown, FolderOpen, FolderSync, RefreshCw, Unlink, Upload } from 'lucide-react';
import { getWorkspaceMeta, setWorkspaceMeta } from '../../lib/idb';
import { formatBytes, getLocalStorageStats, type LocalStorageStats } from '../../lib/imageCompress';
import {
  LAST_MANUAL_BACKUP_KEY, SYNC_FILE_NAME, cancelLocalFolderChoice, connectLocalFolder,
  disconnectLocalFolder, requestLocalFolderPermission, resolveLocalFolderChoice, restoreFromLocalFolder,
  syncNow, useLocalFolderSync, type LocalFolderSyncState,
} from '../../lib/localFolderSync';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ImportMilanoteModal } from './ImportMilanoteModal';
import { control, primary, WorkspaceDialog } from './WorkspaceCanvas';

const validationMessages: Record<string, string> = {
  INVALID_JSON: '这不是有效的 Paulnote 备份文件。请检查文件内容及附件是否完整。',
  UNSUPPORTED_SCHEMA: '此备份使用了不受支持的版本。',
  MISSING_ROOT_BOARD: '备份缺少首页看板。',
};

const MANUAL_BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

function formatSynced(at: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at);
}

export function BackupModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'backup' | 'milanote'>('backup');
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [stats, setStats] = useState<LocalStorageStats | null>(null);
  const [lastManualBackupAt, setLastManualBackupAt] = useState<number | null>(null);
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
  const manualBackupStale = sync.status === 'disconnected' && !sync.candidateName
    && lastManualBackupAt !== null
    && Date.now() - lastManualBackupAt > MANUAL_BACKUP_STALE_MS;
  async function run(operation: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(''); setStatus('');
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '备份操作失败。'); }
    finally { running.current = false; setBusy(false); }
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
  return <WorkspaceDialog title="备份" icon={Archive} busy={busy} onClose={onClose}>
    <div role="tablist" aria-label="备份与导入" className="option-strip mb-5">
      {(['backup', 'milanote'] as const).map(id => <button key={id} id={'tab-' + id} role="tab"
        aria-selected={tab === id} aria-controls={'panel-' + id} tabIndex={tab === id ? 0 : -1}
        disabled={busy} onClick={() => setTab(id)} onKeyDown={e => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 'backup' : e.key === 'End' ? 'milanote' : id === 'backup' ? 'milanote' : 'backup';
          setTab(next);
          document.getElementById('tab-' + next)?.focus();
        }}
        className="option-tab flex-1">
        {id === 'backup' ? '本地备份' : '导入 Markdown / HTML'}
      </button>)}
    </div>
    <div hidden={tab !== 'backup'} id="panel-backup" role="tabpanel" aria-labelledby="tab-backup">
      <dl aria-busy={!stats} className="mb-5 grid grid-cols-3 divide-x divide-(--border-chrome) text-center tabular-nums">
        {[
          ['看板', stats?.boardCount ?? '—'], ['卡片', stats?.cardCount ?? '—'],
          [stats ? '图片 · ' + formatBytes(stats.totalAssetBytes) : '图片', stats?.imageCount ?? '—'],
        ].map(([label, value]) => <div key={label} className="flex flex-col-reverse items-center gap-0.5 px-1">
          <dt className="text-meta text-(--text-muted)">{label}</dt>
          <dd className="text-panel font-semibold">{value}</dd>
        </div>)}
      </dl>
      {manualBackupStale && <p className="mb-3 text-meta text-(--text-muted)">距上次手动导出备份已超过 7 天，建议尽快再导出一份。</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button className={primary + ' flex-1'} disabled={busy} onClick={() => void run(download)}><Download size={15} />导出备份文件 (.paulnote.json)</button>
        <button className={control} disabled={busy} onClick={() => input.current?.click()}><Upload size={15} />导入备份文件</button>
        <input hidden ref={input} type="file" accept=".json,.paulnote.json,application/json" onChange={e => {
          setFile(e.target.files?.[0] ?? null); setError(''); setStatus(''); e.target.value = '';
        }} />
      </div>
      {file && <section className="mt-4 rounded-lg bg-(--accent-danger)/5 p-4">
        <p className="text-ui break-words">要用 <strong>{file.name}</strong> 替换本机整个工作区吗？看板、卡片、回收站和附件都会被替换。你可以先导出备份。</p>
        <div className="mt-3 flex justify-end gap-2"><button className={control} disabled={busy} onClick={() => setFile(null)}>取消</button>
          <button className={control + ' dialog-danger'} disabled={busy} onClick={() => void run(restore)}>替换工作区</button></div>
      </section>}
      {error && <p role="alert" className="mt-4 text-ui text-(--accent-danger)">{error}</p>}
      {(busy || status) && <p role="status" className="mt-4 text-ui text-(--text-secondary)">{busy ? '处理中…' : status}</p>}
      <section className="mt-6 border-t border-(--border-chrome) pt-5" aria-labelledby="local-folder-sync-title">
        <h3 id="local-folder-sync-title" className="text-ui font-semibold">本地文件夹自动同步</h3>
        <FolderControls sync={sync} disabled={busy || sync.syncing || !!file} run={run} onComplete={action => {
          setStatus(action === 'restore' ? '工作区已恢复。' : '文件夹中的备份已替换。');
          if (action === 'restore') void getLocalStorageStats().then(setStats, () => setStats(null));
        }} />
        {sync.error && <p role="alert" className="mt-3 text-ui text-(--accent-danger)">{sync.error}</p>}
      </section>
    </div>
    <div hidden={tab !== 'milanote'} id="panel-milanote" role="tabpanel" aria-labelledby="tab-milanote">
      <ImportMilanoteModal onClose={onClose} />
    </div>
  </WorkspaceDialog>;
}

type FolderChoice = 'restore' | 'replace';
type FolderRun = (operation: () => Promise<void>) => Promise<void>;

function FolderControls({ sync, disabled, run, onComplete }: {
  sync: LocalFolderSyncState; disabled: boolean; run: FolderRun; onComplete: (action: FolderChoice) => void;
}) {
  const [confirmation, setConfirmation] = useState<{ token: string; action: FolderChoice } | null>(null);
  const pending = sync.pending;
  if (!sync.supported) return <p className="mt-2 text-meta leading-normal text-(--text-muted)">
    当前浏览器不支持文件夹自动同步（推荐使用 Chrome / Edge），请定期手动导出备份文件。
  </p>;

  if (pending) {
    const action = confirmation?.token === pending.token ? confirmation.action : null;
    const confirm = async () => {
      if (!action) return;
      const completed = await resolveLocalFolderChoice(pending.token, action);
      setConfirmation(null);
      if (completed) onComplete(action);
    };
    return <fieldset disabled={disabled} className="mt-3 space-y-2">
      <legend className="break-all text-ui font-medium">{pending.folderName} / {SYNC_FILE_NAME}</legend>
      <p className="text-meta text-(--text-secondary) tabular-nums">
        文件修改时间 {formatSynced(pending.modifiedAt)} · {pending.boardCount} 个看板 · {pending.cardCount} 张卡片
      </p>
      {action ? <>
        <p className="text-ui break-words">{action === 'restore'
          ? '文件中的看板、卡片、回收站和附件将替换本机整个工作区。你可以先导出备份。'
          : <>要用当前工作区覆盖 <strong>{pending.folderName} / {SYNC_FILE_NAME}</strong> 吗？该文件中的原备份将被替换。</>}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={control} onClick={() => setConfirmation(null)}>返回</button>
          <button type="button" className={control + ' dialog-danger'} onClick={() => void run(confirm)}>
            {action === 'restore' ? '替换工作区' : '确认替换文件'}
          </button>
        </div>
      </> : <div className="flex flex-wrap gap-2">
        <button type="button" className={control} onClick={() => setConfirmation({ token: pending.token, action: 'restore' })}><FolderDown size={15} />从文件恢复</button>
        <button type="button" className={control} onClick={() => setConfirmation({ token: pending.token, action: 'replace' })}>用当前工作区替换文件</button>
        <button type="button" className={control} onClick={() => void run(cancelLocalFolderChoice)}>取消</button>
      </div>}
    </fieldset>;
  }

  const candidate = sync.candidateName;
  const connected = sync.status === 'connected';
  const folder = candidate ?? sync.folderName;
  return <fieldset disabled={disabled} className="mt-3">
    {folder && <p className="mb-1 break-words text-ui">{candidate ? '所选文件夹' : '已关联'}：{folder}</p>}
    {connected && !candidate && <p className="mb-2 text-meta text-(--text-muted) tabular-nums">
      {sync.syncing ? '正在同步…' : sync.lastSyncedAt ? '最近同步 ' + formatSynced(sync.lastSyncedAt) : '尚未同步'}
    </p>}
    <div className="flex flex-wrap gap-2">
      {sync.status === 'needs-permission' ?
        <button type="button" className={control} onClick={() => void run(requestLocalFolderPermission)}><FolderSync size={15} />恢复同步授权</button>
        : candidate || (sync.error && connected) ?
          <button type="button" className={control} onClick={() => void run(syncNow)}><RefreshCw size={15} />{candidate ? '重新读取' : '重试同步'}</button>
          : connected && <>
            <button type="button" className={control} onClick={() => void run(syncNow)}><RefreshCw size={15} />立即同步</button>
            <button type="button" className={control} onClick={() => void run(restoreFromLocalFolder)}><FolderDown size={15} />从文件夹恢复</button>
          </>}
      {candidate ?
        <button type="button" className={control} onClick={() => void run(cancelLocalFolderChoice)}>取消</button>
        : <>
          <button type="button" className={control} onClick={() => void run(connectLocalFolder)}>
            <FolderOpen size={15} />{folder ? '更换文件夹' : '关联本地文件夹'}
          </button>
          {folder && <button type="button" className={control} onClick={() => void run(disconnectLocalFolder)}><Unlink size={15} />断开关联</button>}
        </>}
    </div>
  </fieldset>;
}
