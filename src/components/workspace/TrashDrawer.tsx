import { Columns2, FileText, Folder, Heading, Image, Layers, Link2, ListChecks, Palette, Pencil, RotateCcw, StickyNote, Table, Trash2, Video } from 'lucide-react';
import { SketchShape } from '../cards/SketchModal';
import { getAssetObjectURL } from '../../lib/idb';
import { useEffect, useMemo, useState } from 'react';
import type { Card, TrashEntry } from '../../types/workspace';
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

const icons = {
  note: StickyNote, heading: Heading, board: Folder, column: Columns2, color: Palette,
  link: Link2, image: Image, document: FileText, table: Table, sketch: Pencil, media: Video, todo: ListChecks,
};

function Preview({ card }: { card?: Card }) {
  const assetId = card?.type === 'image' ? card.assetId : undefined;
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    if (!assetId) return;
    let active = true;
    void getAssetObjectURL(assetId).then(url => { if (active) setImage(url); }, () => {});
    return () => { active = false; };
  }, [assetId]);
  const Icon = card ? icons[card.type] : Layers;
  return <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-(--border-chrome) bg-(--bg-column-slot) text-(--text-secondary)">
    {card?.type === 'sketch' && card.strokes.length
      ? <svg viewBox="0 0 1 1" className="size-full bg-(--swatch-ink-light) p-1">
          {card.strokes.map(stroke => <SketchShape key={stroke.id} stroke={{ ...stroke, width: Math.max(0.035, stroke.width) }} />)}
        </svg>
      : image ? <img className="size-full min-h-0 object-cover" alt="" src={image} onError={() => setImage(null)} />
      : card?.type === 'color' ? <span className="size-full" style={{ backgroundColor: card.hex }} />
      : <Icon size={18} strokeWidth={1.7} />}
  </span>;
}

export function TrashDrawer({ onClose }: { onClose: () => void }) {
  const trash = useWorkspaceStore(s => s.trash);
  const [pending, setPending] = useState<TrashEntry | 'all' | null>(null);
  const entries = useMemo(() => [...trash].sort((a, b) => b.deletedAt - a.deletedAt), [trash]);

  function confirmation(target: TrashEntry | 'all') {
    const all = target === 'all';
    return <div role="group" aria-label={all ? '确认清空回收站' : '确认彻底删除'}
      className="flex flex-wrap items-center gap-1 rounded-lg bg-(--accent-danger)/5 p-2">
      <span className="mr-auto text-meta text-(--text-secondary)">{all ? '清空全部项目' : '彻底删除此项'}后无法恢复</span>
      <button type="button" className="editor-tool" onClick={() => setPending(null)}>取消</button>
      <button type="button" className={danger} onClick={() => {
        const state = useWorkspaceStore.getState();
        if (all) state.emptyTrash();
        else state.permanentlyDeleteTrash(target.id);
        setPending(null);
      }}>{all ? '清空' : '彻底删除'}</button>
    </div>;
  }

  return <WorkspaceDialog title="回收站" icon={Trash2} drawer onClose={onClose}>
    {!entries.length ? <div className="grid justify-items-center gap-3 py-16 text-ui text-(--text-muted)">
      <Trash2 size={28} strokeWidth={1.5} />回收站为空
    </div> : <>
      <div className="mx-4 shrink-0 border-b border-(--border-chrome) pb-2 sm:mx-6">
        {pending === 'all' ? confirmation('all') : <div className="flex items-center justify-between">
          <span className="text-meta tabular-nums text-(--text-muted)">{entries.length} 项</span>
          <button type="button" className="editor-tool hover:text-(--accent-danger)" onClick={() => setPending('all')}>清空回收站</button>
        </div>}
      </div>
      <ul aria-label="已删除项目" className="min-h-0 flex-1 divide-y divide-(--border-chrome) overflow-y-auto overscroll-contain px-4 pb-5 sm:px-6 sm:pb-6 [scrollbar-width:thin]">{entries.map(entry =>
        <li key={entry.id} className="space-y-2 py-3">
          <div className="flex items-center gap-2">
            <Preview card={entry.rootCardIds.length === 1 ? entry.cards[entry.rootCardIds[0]] : undefined} />
            <div className="min-w-0 flex-1">
              <p title={entry.summary} className="truncate text-ui font-medium">{entry.summary}</p>
              <p className="mt-0.5 flex items-center gap-1.5 text-meta text-(--text-muted)">
                <span className="truncate" title={originLabel(entry)}>{originLabel(entry)}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={new Date(entry.deletedAt).toISOString()} title={absoluteDeletedAt(entry.deletedAt)} className="shrink-0 tabular-nums">
                  {formatDeletedAt(entry.deletedAt)}
                </time>
              </p>
            </div>
            <div className="flex shrink-0 items-center">
              <button type="button" className="editor-tool inline-flex items-center gap-1 px-2" onClick={() => {
                setPending(null);
                useWorkspaceStore.getState().restoreFromTrash(entry.id);
              }}><RotateCcw size={14} aria-hidden="true" />还原</button>
              <button type="button" aria-label="彻底删除" title="彻底删除" aria-expanded={pending === entry}
                className="dialog-close hover:bg-(--accent-danger)/10 hover:text-(--accent-danger)"
                onClick={() => setPending(pending === entry ? null : entry)}><Trash2 size={15} /></button>
            </div>
          </div>
          {pending === entry && confirmation(entry)}
        </li>)}</ul>
    </>}
  </WorkspaceDialog>;
}
