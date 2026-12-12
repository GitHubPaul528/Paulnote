import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowUpLeft, GripVertical } from 'lucide-react';
import { addImageFiles, centerPlacement } from '../../hooks/useExternalDrop';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { useUnsortedPlacement } from '../../hooks/useUnsortedPlacement';
import { snapToGrid } from '../../lib/geometry';
import { commitUnsortedPlacement } from '../../lib/unsortedPlacement';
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
  const list = useRef<HTMLUListElement>(null);
  const { preview, onPlacementStart } = useUnsortedPlacement(canvasRef);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!selectedId) return;
    const state = useWorkspaceStore.getState();
    const card = state.cards[selectedId];
    if (card?.boardId !== 'unsorted') return;
    const column = card.columnId ? state.cards[card.columnId] : undefined;
    if (column?.type === 'column' && column.collapsed) state.toggleColumnCollapse(column.id);
    state.selectCards([selectedId]);
    const frame = requestAnimationFrame(() => {
      list.current?.querySelector('[data-card-id="' + CSS.escape(selectedId) + '"]')?.scrollIntoView({ block: 'nearest' });
    });
    return () => {
      cancelAnimationFrame(frame);
      const current = useWorkspaceStore.getState();
      if (current.selectedCardIds.includes(selectedId) && current.cards[selectedId]?.boardId === 'unsorted') {
        current.clearSelection();
      }
    };
  }, [selectedId]);

  function move(id: string) {
    const card = useWorkspaceStore.getState().cards[id];
    if (!card) return;
    const placement = centerPlacement(canvasRef);
    const pos = snapToGrid({ x: placement.x - card.width / 2, y: placement.y });
    if (!commitUnsortedPlacement(id, { kind: 'canvas', boardId: placement.boardId, ...pos })) {
      setMessage('无法移至当前看板。');
      return;
    }
    canvasRef.current?.focus({ preventScroll: true });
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
    <div className="flex min-h-0 flex-1 scroll-pt-9 flex-col overflow-y-auto px-3.5 pb-3.5" onDoubleClick={handleDoubleClick}>
      {message && <p role="status" className="mt-3.5 text-center text-xs text-(--accent-danger)">{message}</p>}
      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center select-none">
          <p className="text-[13.5px] leading-[1.6] text-(--text-muted)">先把想法暂存在这里，决定好去处再放到画布</p>
          <p className="mt-2 text-xs leading-[1.6] text-(--text-muted)/80">支持从左侧拖入任意元素、拖入画布卡片，或双击空白新建笔记</p>
        </div>
      ) : (
        <ul ref={list} className="flex flex-col gap-9 pt-9">
          {items.map(card => (
            <li key={card.id} className="flex items-start gap-1">
              <div className="flex shrink-0 flex-col">
                <button type="button" tabIndex={-1} aria-label="拖动到画布" title="拖动到画布或分栏"
                  className="grid size-6 touch-none cursor-grab place-items-center rounded-(--radius-control) text-(--text-muted) hover:bg-(--bg-hover) hover:text-(--text-primary) active:cursor-grabbing"
                  onPointerDown={event => {
                    setMessage('');
                    onPlacementStart(event, card.id);
                  }}
                  onClick={event => { if (event.detail === 0) move(card.id); }}>
                  <GripVertical size={16} aria-hidden="true" />
                </button>
                <button type="button" aria-label="移至当前看板" title="移至画布"
                  className="grid size-6 cursor-pointer place-items-center rounded-(--radius-control) text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
                  onClick={() => move(card.id)}>
                  <ArrowUpLeft size={14} aria-hidden="true" />
                  <span className="sr-only">移至画布</span>
                </button>
              </div>
              <div className="min-w-0 flex-1">{renderCard(card)}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
    {preview && <div aria-hidden="true" data-unsorted-placement-preview={preview.kind}
      className={'pointer-events-none fixed z-50 ' + (preview.kind === 'column' ? 'bg-(--accent-primary)' :
        'rounded-(--radius-card) border border-(--accent-primary) bg-(--accent-primary-soft)')}
      style={{ left: preview.left, top: preview.top, width: preview.width, height: preview.height }} />}
  </aside>;
}
