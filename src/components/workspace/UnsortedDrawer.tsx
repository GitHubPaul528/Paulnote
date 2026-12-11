import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpLeft } from 'lucide-react';
import { addImageFiles, centerPlacement } from '../../hooks/useExternalDrop';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { snapToGrid } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';
import { localizeImageError } from '../chrome/uiCopy';

export function UnsortedDrawer({ canvasRef, selectedId, renderCard, dropHighlighted = false, onClose }: {
  canvasRef: CanvasRef;
  selectedId?: string;
  renderCard: (card: Card) => ReactNode;
  dropHighlighted?: boolean;
  onClose: () => void;
}) {
  const cards = useWorkspaceStore(s => s.cards);
  const items = Object.values(cards)
    .filter(card => card.boardId === 'unsorted' && card.columnId === null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const match = useRef<HTMLLIElement>(null);
  const [fileDragOver, setFileDragOver] = useState(false);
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
    const pos = snapToGrid({ x: placement.x - card.width / 2, y: placement.y });
    const highest = Object.values(state.cards).reduce((z, other) => other.boardId === placement.boardId ? Math.max(z, other.zIndex) : z, 0);
    state.updateCard(id, { boardId: placement.boardId, columnId: null, x: pos.x, y: pos.y, order: 0, zIndex: highest + 1 });
    if (useWorkspaceStore.getState().cards[id]?.boardId !== placement.boardId) {
      setMessage('看板不能移入自身。');
      return;
    }
    state.selectCards([id]);
    setMessage('');
  }

  function handleDoubleClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-card-id], button, input, textarea, [contenteditable="true"]')) return;
    useWorkspaceStore.getState().createCard('note', { boardId: 'unsorted', columnId: null });
    setMessage('');
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    setFileDragOver(true);
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    setFileDragOver(false);
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    if (!files.length) return;
    void addImageFiles(files, { boardId: 'unsorted', columnId: null, x: 0, y: 0 })
      .then(error => setMessage(error ? localizeImageError(error) : ''));
  }

  const activeDrop = dropHighlighted || fileDragOver;

  return <aside data-unsorted-panel="true" aria-label="未整理"
    className={'flex h-full w-80 shrink-0 flex-col border-l border-(--border-chrome) bg-(--bg-column-slot) text-(--text-primary) motion-safe:transition-[box-shadow,background-color] motion-safe:duration-150 ' +
      (activeDrop ? 'ring-2 ring-inset ring-(--accent-primary)/50' : '')}
    onDragOver={handleDragOver}
    onDragLeave={() => setFileDragOver(false)}
    onDrop={handleDrop}
    onKeyDown={e => e.stopPropagation()}
    onPaste={e => e.stopPropagation()}>
    <header className="relative flex h-11 shrink-0 items-center justify-center border-b border-(--border-chrome) px-4">
      <h2 className="text-[13.5px] font-semibold text-(--text-primary)">
        未整理{items.length > 0 && <span className="ml-1.5 font-normal tabular-nums text-(--text-muted)">{items.length}</span>}
      </h2>
      <button type="button" onClick={onClose}
        className="absolute right-3 cursor-pointer rounded-(--radius-control) px-2 py-1 text-xs text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)">
        关闭
      </button>
    </header>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5" onDoubleClick={handleDoubleClick}>
      {message && <p role="status" className="mb-2.5 text-center text-xs text-(--accent-danger)">{message}</p>}
      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center select-none">
          <p className="text-[13.5px] leading-[1.6] text-(--text-muted)">先把想法暂存在这里，决定好去处再放到画布</p>
          <p className="mt-2 text-xs leading-[1.6] text-(--text-muted)/80">支持从左侧拖入任意元素、拖入画布卡片，或双击空白新建笔记</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map(card => (
            <li key={card.id} ref={selectedId === card.id ? match : undefined}
              className={'group/unsorted relative rounded-(--radius-card) ' + (selectedId === card.id ? 'ring-2 ring-(--accent-primary)' : '')}>
              {renderCard(card)}
              <button type="button"
                className="pointer-events-none absolute top-1.5 left-1.5 z-20 inline-flex cursor-pointer items-center gap-1 rounded-(--radius-control) bg-(--bg-card)/95 px-2 py-0.5 text-[11px] font-medium text-(--text-secondary) opacity-0 shadow-(--shadow-popover) hover:bg-(--bg-hover) hover:text-(--text-primary) group-hover/unsorted:pointer-events-auto group-hover/unsorted:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
                aria-label="移至当前看板" title="移至当前看板" onClick={() => move(card.id)}>
                <ArrowUpLeft size={12} aria-hidden="true" />移至画布
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  </aside>;
}
