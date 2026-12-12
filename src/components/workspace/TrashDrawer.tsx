import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { TrashEntry } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle } from '../chrome/uiCopy';
import { control, WorkspaceDialog } from './WorkspaceCanvas';

const danger = control + ' dialog-danger';

function formatDeletedAt(deletedAt: number, now = Date.now()) {
  const delta = now - deletedAt;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (Math.abs(delta) < minute) return '刚刚';
  if (delta < 0) return absoluteDeletedAt(deletedAt);
  if (delta < hour) return Math.floor(delta / minute) + ' 分钟前';
  if (delta < day) return Math.floor(delta / hour) + ' 小时前';
  if (delta < 7 * day) return Math.floor(delta / day) + ' 天前';
  return absoluteDeletedAt(deletedAt);
}

function absoluteDeletedAt(deletedAt: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(deletedAt);
}

function originLabel(entry: TrashEntry) {
  return '来自：' + boardDisplayTitle({ id: entry.originBoardId, title: entry.originBoardTitle });
}

function EmptyTrashControl({ confirming, onAsk, onCancel, onConfirm }: {
  confirming: boolean; onAsk: () => void; onCancel: () => void; onConfirm: () => void;
}) {
  if (confirming) return <div className="flex flex-wrap items-center gap-2" role="group" aria-label="确认清空回收站">
    <span className="text-ui">确认清空？</span>
    <button type="button" className={danger} onClick={onConfirm}>清空</button>
    <button type="button" className={control} onClick={onCancel}>取消</button>
  </div>;
  return <button type="button" className={danger} onClick={onAsk}>清空回收站</button>;
}

export function TrashDrawer({ onClose }: { onClose: () => void }) {
  const trash = useWorkspaceStore(s => s.trash);
  const [confirming, setConfirming] = useState(false);
  const entries = useMemo(() => [...trash].sort((a, b) => b.deletedAt - a.deletedAt), [trash]);
  useEffect(() => { if (!trash.length) setConfirming(false); }, [trash.length]);

  function confirmEmpty() {
    useWorkspaceStore.getState().emptyTrash();
    setConfirming(false);
  }
  function emptyControl() {
    if (!entries.length) return null;
    return <EmptyTrashControl confirming={confirming} onAsk={() => setConfirming(true)}
      onCancel={() => setConfirming(false)} onConfirm={confirmEmpty} />;
  }

  return <WorkspaceDialog title="回收站" icon={Trash2} drawer onClose={onClose}>
    {emptyControl()}
    {entries.length === 0
      ? <p className="mx-auto max-w-60 py-12 text-center text-body text-(--text-secondary)">回收站为空，拖拽卡片到左下角回收站即可暂存删除。</p>
      : <ul className="mt-4 divide-y divide-(--border-chrome)">{entries.map(entry =>
        <li key={entry.id} className="flex flex-wrap items-center gap-2 py-4">
          <div className="w-full min-w-0">
            <p className="line-clamp-2 break-words text-ui font-medium">{entry.summary}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-(--text-muted)">
              <span className="max-w-full truncate">{originLabel(entry)}</span>
              <time dateTime={new Date(entry.deletedAt).toISOString()} title={absoluteDeletedAt(entry.deletedAt)} className="tabular-nums">
                {formatDeletedAt(entry.deletedAt)}
              </time>
            </p>
          </div>
          <button type="button" className={control + ' shrink-0'} onClick={() => useWorkspaceStore.getState().restoreFromTrash(entry.id)}>还原</button>
          <button type="button" className={danger + ' shrink-0 border-transparent'} onClick={() => useWorkspaceStore.getState().permanentlyDeleteTrash(entry.id)}>彻底删除</button>
        </li>)}</ul>}
  </WorkspaceDialog>;
}
