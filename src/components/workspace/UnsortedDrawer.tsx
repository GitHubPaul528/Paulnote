import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpLeft, ImagePlus, Link2, StickyNote, Trash2, X } from 'lucide-react';
import { addImageFiles, centerPlacement } from '../../hooks/useExternalDrop';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';
import { formatNoteText } from '../cards/NoteCard';
import { localizeImageError } from '../chrome/uiCopy';
import { control } from './WorkspaceCanvas';

export function UnsortedDrawer({ canvasRef, selectedId, renderCard, onClose }: {
  canvasRef: CanvasRef; selectedId?: string; renderCard: (card: Card) => ReactNode; onClose: () => void;
}) {
  const cards = useWorkspaceStore(s => s.cards);
  const items = Object.values(cards)
    .filter(card => card.boardId === 'unsorted')
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const fileInput = useRef<HTMLInputElement>(null);
  const match = useRef<HTMLLIElement>(null);
  const [kind, setKind] = useState<'note' | 'link' | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!selectedId) return;
    match.current?.scrollIntoView({ block: 'nearest' });
    const state = useWorkspaceStore.getState();
    state.selectCards([selectedId]);
    return () => {
      const current = useWorkspaceStore.getState();
      if (current.selectedCardIds.includes(selectedId) && current.cards[selectedId]?.boardId === 'unsorted') {
        current.clearSelection();
      }
    };
  }, [selectedId]);

  function move(id: string) {
    const state = useWorkspaceStore.getState();
    const card = state.cards[id];
    if (!card) return;
    const placement = centerPlacement(canvasRef);
    state.updateCard(id, { ...placement, x: placement.x - card.width / 2, order: 0 });
    if (useWorkspaceStore.getState().cards[id]?.boardId !== placement.boardId) {
      setMessage('看板不能移入自身。');
      return;
    }
    state.selectCards([id]);
    setMessage('已移至' + state.boards[placement.boardId].title);
  }

  return <aside data-unsorted-panel="true" aria-label="未整理"
    className="flex h-full w-84 shrink-0 flex-col border-l border-(--border-chrome) bg-(--bg-chrome) text-(--text-primary)"
    onKeyDown={e => e.stopPropagation()} onPaste={e => e.stopPropagation()}>
    <header className="flex shrink-0 items-center justify-between border-b border-(--border-chrome) px-4 py-2.5">
      <h2 className="text-[14px] font-semibold tabular-nums">未整理（{items.length} 张卡片）</h2>
      <button type="button" aria-label="关闭" onClick={onClose}
        className="grid size-7 cursor-pointer place-items-center rounded-(--radius-control) text-(--text-secondary) hover:bg-(--bg-hover)">
        <X size={15} />
      </button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className="flex flex-wrap gap-1.5">
        {(['note', 'link'] as const).map(type => {
          const Icon = type === 'note' ? StickyNote : Link2;
          return <button key={type} type="button" className={control + ' px-2.5 py-1 text-xs'} aria-pressed={kind === type}
            onClick={() => { setKind(type); setDraft(''); setMessage(''); }}><Icon size={14} />{type === 'note' ? '笔记' : '链接'}</button>;
        })}
        <button type="button" className={control + ' px-2.5 py-1 text-xs'} onClick={() => fileInput.current?.click()}>
          <ImagePlus size={14} />图片
        </button>
        <input ref={fileInput} hidden type="file" accept="image/*" multiple onChange={async e => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          const error = await addImageFiles(files, { boardId: 'unsorted', columnId: null, x: 0, y: 0 });
          setMessage(error ? localizeImageError(error) : '');
        }} />
      </div>
      {kind && <form className="mt-2.5 grid gap-2" onSubmit={e => {
        e.preventDefault();
        const value = draft.trim();
        if (!value) return;
        const initialData = kind === 'note' ? { html: formatNoteText(value, {}).replaceAll('\n', '<br>') } : { url: value };
        useWorkspaceStore.getState().createCard(kind, { boardId: 'unsorted', initialData });
        setDraft(''); setKind(null);
      }}>
        <textarea key={kind} autoFocus required aria-label={kind === 'note' ? '笔记内容' : '链接地址'}
          placeholder={kind === 'note' ? '输入笔记...' : '输入或粘贴网址...'} value={draft} onChange={e => setDraft(e.target.value)}
          rows={kind === 'note' ? 3 : 1} className="resize-y rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) p-2 text-sm outline-none focus-visible:border-(--accent-primary)" />
        <div className="flex justify-end gap-1.5">
          <button type="button" className={control + ' px-2.5 py-1 text-xs'} onClick={() => setKind(null)}>取消</button>
          <button type="submit" className={control + ' px-2.5 py-1 text-xs'} disabled={!draft.trim()}>{kind === 'note' ? '添加笔记' : '添加链接'}</button>
        </div>
      </form>}
      {message && <p role="status" className="mt-2.5 text-xs text-(--text-secondary)">{message}</p>}
      {items.length === 0 ? (
        <div className="mt-4 rounded-(--radius-card) border border-dashed border-(--border-card-hover) px-4 py-8 text-center text-xs text-(--text-muted)">
          <p>没有未整理的卡片</p>
          <p className="mt-1">可从左侧直接拖入任意卡片在此编辑，或将画布卡片拖到此处暂存</p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {items.map(card => (
            <li key={card.id} ref={selectedId === card.id ? match : undefined}
              className={'group/unsorted relative rounded-(--radius-card) ' + (selectedId === card.id ? 'ring-2 ring-(--accent-primary)' : '')}>
              {renderCard(card)}
              <div className="mt-1 flex justify-end gap-1">
                <button type="button" className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--text-primary)"
                  aria-label="移至当前看板" title="移至当前看板" onClick={() => move(card.id)}>
                  <ArrowUpLeft size={12} />移至当前看板
                </button>
                <button type="button" className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--accent-danger)"
                  aria-label="删除" title="删除" onClick={() => {
                    useWorkspaceStore.getState().moveCardsToTrash([card.id]);
                    setMessage('');
                  }}>
                  <Trash2 size={12} />删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  </aside>;
}
