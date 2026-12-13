import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Download, FileDown, FolderDown, FolderOpen, FolderSync, RefreshCw, Unlink, Upload } from 'lucide-react';
import { formatBytes } from '../../lib/imageCompress';
import {
  SYNC_FILE_NAME, cancelLocalFolderChoice, connectLocalFolder,
  disconnectLocalFolder, refreshLocalFolderPermissionStatus, requestLocalFolderPermission,
  resolveLocalFolderChoice, restoreFromLocalFolder, syncNow, useLocalFolderSync,
  type LocalFolderSyncState,
} from '../../lib/localFolderSync';
import {
  initiateBrowserBackupDownload, isSaveFilePickerSupported, readStorageHealth,
  saveBackupToLocalFile, type ExternalTargetHealth, type StorageHealthReport,
} from '../../lib/storageHealth';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ImportMilanoteModal } from './ImportMilanoteModal';
import { control, primary, WorkspaceDialog } from './WorkspaceCanvas';

const validationMessages: Record<string, string> = {
  INVALID_JSON: '这不是有效的 Paulnote 备份文件。请检查文件内容及附件是否完整。',
  UNSUPPORTED_SCHEMA: '此备份使用了不受支持的版本。',
  MISSING_ROOT_BOARD: '备份缺少首页看板。',
};

function formatTimestamp(at: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at);
}

function browserSaveLabel(status: StorageHealthReport['browserSave']['status']) {
  switch (status) {
    case 'saving': return '正在保存到浏览器…';
    case 'error': return '浏览器保存失败';
    case 'saved':
    case 'idle':
    default: return '已保存到浏览器';
  }
}

function targetStatusText(target: ExternalTargetHealth): string {
  const folder = target.folderName ? `「${target.folderName}」` : '';
  switch (target.kind) {
    case 'connected': return `已关联本地文件夹${folder}`;
    case 'syncing': return `正在同步到本地文件夹${folder}…`;
    case 'needs-permission': return `文件夹权限已撤销或需重新授权${folder}`;
    case 'write-error': return `文件夹写入失败${folder}`;
    case 'pending-choice': return `待确认文件夹中的已有备份${folder}`;
    case 'selecting': return `正在检查所选文件夹${folder}`;
    case 'unsupported': return '当前浏览器不支持文件夹自动同步';
    case 'disconnected':
    default: return '未关联本地文件夹';
  }
}

const tabs = ['backup', 'restore', 'milanote'] as const;
const tabNames = { backup: '本地备份', restore: '恢复备份', milanote: '导入文档' };

export function BackupModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<typeof tabs[number]>('backup');
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [health, setHealth] = useState<StorageHealthReport | null>(null);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const saveStatus = useWorkspaceStore(state => state.saveStatus);
  const sync = useLocalFolderSync();
  const canSaveFile = isSaveFilePickerSupported();

  const refreshHealth = useCallback(async () => {
    try {
      const next = await readStorageHealth({ offline });
      setHealth(next);
    } catch {
      setHealth(null);
    }
  }, [offline]);

  useEffect(() => {
    void refreshLocalFolderPermissionStatus();
  }, []);

  useEffect(() => {
    let active = true;
    void readStorageHealth({ offline }).then(
      next => { if (active) setHealth(next); },
      () => { if (active) setHealth(null); },
    );
    return () => { active = false; };
  }, [sync, saveStatus, offline]);

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  async function run(operation: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setError(''); setStatus('');
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '备份操作失败。'); }
    finally { running.current = false; setBusy(false); }
  }

  async function download() {
    const result = await initiateBrowserBackupDownload();
    if (!result.ok) {
      setError(result.message);
      return;
    }
    await refreshHealth();
    setStatus('已发起浏览器下载（浏览器无法确认是否落盘，请自行核对下载文件）。');
  }

  async function saveToLocalFile() {
    const result = await saveBackupToLocalFile();
    await refreshHealth();
    if (result.ok) {
      setStatus(`已确认写入本机文件：${result.fileName}。`);
    } else if (result.reason === 'cancelled') {
      setStatus(result.message);
    } else {
      setError(result.message);
    }
  }

  async function restore() {
    if (!file) return;
    const result = await useWorkspaceStore.getState().importBackupJSON(await file.text());
    setFile(null);
    if (result.ok) {
      setStatus('工作区已恢复。');
      await refreshHealth();
    } else setError(validationMessages[result.error] ?? result.error);
  }

  const quota = health?.quota;
  const external = health?.externalBackup;
  const target = health?.target;
  const targetNeedsAttention = target?.kind === 'needs-permission' || target?.kind === 'write-error';

  function switchTab(next: typeof tabs[number]) {
    if (next === tab || running.current) return;
    setFile(null);
    setError('');
    setStatus('');
    setTab(next);
  }

  return <WorkspaceDialog title="备份" icon={Archive} busy={busy} onClose={onClose}>
    <div className="flex h-[min(36rem,calc(86dvh-6.25rem))] min-w-0 flex-col gap-4">
      <div role="tablist" aria-label="备份与导入" className="option-strip shrink-0">
        {tabs.map((id, i) => <button key={id} id={'tab-' + id} role="tab"
          aria-selected={tab === id} aria-controls={'panel-' + id} tabIndex={tab === id ? 0 : -1}
          disabled={busy} onClick={() => switchTab(id)} onKeyDown={e => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const next = e.key === 'Home' ? 'backup' : e.key === 'End' ? 'milanote'
              : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
            switchTab(next);
            document.getElementById('tab-' + next)?.focus();
          }}
          className="option-tab flex-1 px-1">{tabNames[id]}</button>)}
      </div>
      <div hidden={tab !== 'backup'} id="panel-backup" role="tabpanel" aria-labelledby="tab-backup"
        className="min-h-0 overflow-y-auto overscroll-contain px-1 pb-1 wrap-anywhere">
        <h3 className="text-ui font-semibold">手动备份整个工作区</h3>
        <p className="mt-1 text-meta text-(--text-secondary)">包含所有看板、卡片、附件和回收站，保存为 .paulnote.json 文件。</p>
        <div className="mt-3 space-y-3">
          {canSaveFile && <div className="flex items-center gap-3">
            <button className={primary + ' w-32 shrink-0 px-2'} disabled={busy} onClick={() => void run(saveToLocalFile)}>
              <FileDown size={15} />另存为…
            </button>
            <p className="text-caption text-(--text-secondary)">自选文件名和位置，保存后可确认写入。</p>
          </div>}
          <div className="flex items-center gap-3">
            <button className={(canSaveFile ? control : primary) + ' w-32 shrink-0 px-2'} disabled={busy} onClick={() => void run(download)}>
              <Download size={15} />下载备份
            </button>
            <p className="text-caption text-(--text-secondary)">通过浏览器下载，请在下载记录中确认。</p>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 wrap-anywhere text-ui text-(--accent-danger)">{error}</p>}
        {(busy || status) && <p role="status" className="mt-3 wrap-anywhere text-ui text-(--text-secondary)">{busy ? '处理中…' : status}</p>}
        <section className="my-4 border-y border-(--border-chrome) py-4" aria-labelledby="local-folder-sync-title">
          <h3 id="local-folder-sync-title" className="text-ui font-semibold">本地文件夹自动同步</h3>
          {sync.supported && !sync.folderName && !sync.pending && <p className="mt-1 text-meta text-(--text-secondary)">关联后，编辑内容会自动写入同一份备份文件。</p>}
          <FolderControls sync={sync} disabled={busy || sync.syncing || !!file} run={run} onComplete={action => {
            setStatus(action === 'restore' ? '工作区已恢复。' : '文件夹中的备份已替换。');
            void refreshHealth();
          }} />
          {sync.error && <p role="alert" className="mt-3 text-ui text-(--accent-danger)">{sync.error}</p>}
        </section>
        <dl aria-busy={!health} className="mb-4 grid grid-cols-3 divide-x divide-(--border-chrome) text-center tabular-nums">
          {[
            ['看板', health?.boardCount ?? '—'],
            ['卡片', health?.cardCount ?? '—'],
            [
              health ? '附件 · ' + formatBytes(health.attachments.deduplicatedBytes) : '附件',
              health?.attachments.uniqueAssetCount ?? '—',
            ],
          ].map(([label, value]) => <div key={label} className="flex flex-col-reverse items-center gap-0.5 px-1">
            <dt className="text-meta text-(--text-muted)">{label}</dt>
            <dd className="text-panel font-semibold">{value}</dd>
          </div>)}
        </dl>

        <section
          aria-labelledby="storage-usage-title"
          data-testid="storage-usage-section"
          className="mb-4 rounded-lg border border-(--border-chrome) bg-(--bg-column-slot) p-3.5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h3 id="storage-usage-title" className="text-ui font-semibold">空间占用估算</h3>
            <span className="text-meta text-(--text-secondary) tabular-nums" data-testid="workspace-estimated-bytes">
              {health ? `工作区约 ${formatBytes(health.workspaceEstimatedBytes)}` : '读取中…'}
            </span>
          </div>
          <dl className="mt-2.5 space-y-1.5 text-meta tabular-nums">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-(--text-muted)">去重附件占用</dt>
              <dd className="text-(--text-primary)" data-testid="attachment-usage-value">
                {health
                  ? `${formatBytes(health.attachments.deduplicatedBytes)}（${health.attachments.uniqueAssetCount} 个附件${health.attachments.sharedReferenceCount > 0 ? `，已去重，共被 ${health.attachments.totalReferenceCount} 处引用` : ''}）`
                  : '—'}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-(--text-muted)">工作区数据</dt>
              <dd className="text-(--text-secondary)">{health ? formatBytes(health.snapshotBytes) : '—'}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-(--text-muted)">浏览器容量估算</dt>
              <dd className="text-(--text-primary)" data-testid="browser-quota-value">
                {!quota ? '—'
                  : quota.status === 'available'
                    ? `${formatBytes(quota.usageBytes!)} / ${formatBytes(quota.quotaBytes!)}（${quota.percentUsed}%）`
                    : quota.status === 'partial'
                      ? `${quota.usageBytes !== null ? formatBytes(quota.usageBytes) : '未知'} / ${quota.quotaBytes !== null ? formatBytes(quota.quotaBytes) : '未知'}`
                      : '未知（当前浏览器未提供容量接口）'}
              </dd>
            </div>
          </dl>
          {quota?.status === 'available' && quota.percentUsed !== null && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--border-chrome)" aria-hidden="true">
              <div
                className={quota.percentUsed >= 85 ? 'h-full bg-(--accent-danger)' : 'h-full bg-(--accent-primary)'}
                style={{ width: `${Math.max(2, Math.min(100, quota.percentUsed))}%` }}
              />
            </div>
          )}
        </section>

        <section
          aria-labelledby="backup-health-title"
          data-testid="backup-health-section"
          className="mb-4 rounded-lg border border-(--border-chrome) bg-(--bg-column-slot) p-3.5"
        >
          <h3 id="backup-health-title" className="text-ui font-semibold">保存与备份记录</h3>
          <dl className="mt-2.5 space-y-2 text-meta tabular-nums">
            <div className="flex flex-wrap items-baseline justify-between gap-2" data-testid="browser-save-status">
              <dt className="text-(--text-muted)">浏览器本地保存</dt>
              <dd className={health?.browserSave.status === 'error' ? 'text-(--accent-danger)' : 'text-(--text-primary)'}>
                {health
                  ? `${browserSaveLabel(health.browserSave.status)}${health.browserSave.savedAt ? ' · ' + formatTimestamp(health.browserSave.savedAt) : ''}`
                  : '—'}
              </dd>
            </div>
            <p className="text-meta text-(--text-muted)">
              清除网站数据会移除浏览器内的内容，请另存一份备份。
            </p>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-(--border-chrome) pt-2" data-testid="external-backup-status">
              <dt className="text-(--text-muted)">最近成功外部备份</dt>
              <dd className={external?.status === 'never' ? 'font-medium text-(--accent-danger)' : 'font-medium text-(--text-primary)'}>
                {!external ? '—'
                  : external.lastConfirmedAt !== null
                    ? `${formatTimestamp(external.lastConfirmedAt)}（${external.lastConfirmedSource === 'folder' ? '本地文件夹' : '本机文件'}${external.lastConfirmedTarget ? '：' + external.lastConfirmedTarget : ''}）`
                    : '从未完成外部备份'}
              </dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2" data-testid="external-target-status">
              <dt className="text-(--text-muted)">同步文件夹</dt>
              <dd className={targetNeedsAttention ? 'text-(--accent-danger)' : 'text-(--text-secondary)'}>
                {target ? targetStatusText(target) : '—'}
              </dd>
            </div>
            {health?.unconfirmedDownload.lastInitiatedAt !== null && health?.unconfirmedDownload.lastInitiatedAt !== undefined && (
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-(--border-chrome) pt-2" data-testid="unconfirmed-download-status">
                <dt className="text-(--text-muted)">最近发起浏览器下载</dt>
                <dd className="text-(--text-secondary)">
                  {formatTimestamp(health.unconfirmedDownload.lastInitiatedAt)}（未确认落盘）
                </dd>
              </div>
            )}
          </dl>
          {external?.status === 'stale' && (
            <p className="mt-2 text-meta text-(--accent-danger)">距上次成功外部备份已超过 7 天，建议尽快备份到本机文件或文件夹。</p>
          )}
          {external?.hasUnsyncedLocalChanges && (
            <p className="mt-1.5 text-meta text-(--text-secondary)">浏览器内有较新修改，尚未写入外部备份。</p>
          )}
          {offline && (
            <p className="mt-2 text-meta text-(--text-secondary)" data-testid="offline-backup-note">
              当前处于离线状态：本地空间占用查看与手动导出备份均可正常使用。
            </p>
          )}
        </section>

      </div>
      <div hidden={tab !== 'restore'} id="panel-restore" role="tabpanel" aria-labelledby="tab-restore"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-(--border-chrome) bg-(--bg-column-slot) p-4">
        <div className="flex min-h-full flex-col items-center justify-center text-center">
          <Archive size={32} strokeWidth={1.5} aria-hidden="true" className="mb-3 text-(--text-secondary) [@media(max-height:520px)]:hidden" />
          <h3 className="text-heading font-semibold">{file ? '确认替换整个工作区？' : '从备份文件恢复'}</h3>
          {file && <strong className="mt-2 max-w-full wrap-anywhere text-ui">{file.name}</strong>}
          <p className="mt-2 max-w-80 text-body text-(--text-secondary)">
            {!file && '请选择 Paulnote 的 .paulnote.json 文件。'}确认恢复后，当前工作区的所有看板、卡片、附件和回收站内容将全部被替换。
          </p>
          <input hidden ref={input} type="file" accept=".json,.paulnote.json,application/json" onChange={e => {
            setFile(e.target.files?.[0] ?? null); setError(''); setStatus(''); e.target.value = '';
          }} />
          {file ? <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button className={control} disabled={busy} onClick={() => setFile(null)}>取消</button>
            <button className={control + ' dialog-danger'} disabled={busy} onClick={() => void run(restore)}>替换工作区</button>
          </div> : <button className={primary + ' mt-4'} disabled={busy} onClick={() => input.current?.click()}>
            <Upload size={15} />选择备份文件
          </button>}
          {error && <p role="alert" className="mt-3 max-w-full wrap-anywhere text-ui text-(--accent-danger)">{error}</p>}
          {(busy || status) && <p role="status" className="mt-3 text-ui text-(--text-secondary)">{busy ? '处理中…' : status}</p>}
        </div>
      </div>
      <div hidden={tab !== 'milanote'} id="panel-milanote" role="tabpanel" aria-labelledby="tab-milanote"
        className="min-h-0 overflow-y-auto overscroll-contain px-1 pb-1">
        <h3 className="mb-3 text-ui font-semibold">导入 Markdown / HTML</h3>
        <ImportMilanoteModal onClose={onClose} />
      </div>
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
        文件修改时间 {formatTimestamp(pending.modifiedAt)} · {pending.boardCount} 个看板 · {pending.cardCount} 张卡片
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
      {sync.syncing ? '正在同步…' : sync.lastSyncedAt ? '最近同步 ' + formatTimestamp(sync.lastSyncedAt) : '尚未同步'}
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
