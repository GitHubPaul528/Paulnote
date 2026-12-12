import { useState, type PointerEventHandler } from 'react';
import { CornerRightUp, Pencil } from 'lucide-react';
import { getBoardCounts, useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle, formatCountLabel } from '../chrome/uiCopy';
import type { BoardCard as BoardCardEntity } from '../../types/workspace';
import { CardLabelRow, CardStylePopover } from '../cards/CardStylePopover';
import { BoardIconPicker } from './BoardIconPicker';

export function BoardCard({ card, onDragStart }: { card: BoardCardEntity; onDragStart?: PointerEventHandler<HTMLElement> }) {
  const board = useWorkspaceStore(s => s.boards[card.targetBoardId]);
  const counts = useWorkspaceStore(s => formatCountLabel(getBoardCounts(card.targetBoardId, s.cards)));
  const selected = useWorkspaceStore(s => s.selectedCardIds.includes(card.id));
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const nested = card.columnId !== null;
  const inUnsorted = card.boardId === 'unsorted' && !nested;
  const inFlow = nested || inUnsorted;
  if (!board) return null;
  const enter = () => useWorkspaceStore.getState().navigateToBoard(card.targetBoardId);

  return <article data-card-id={card.id} data-card-primary data-card-type="board" data-board-target-id={card.targetBoardId}
    tabIndex={0} aria-label={boardDisplayTitle(board)} onPointerDown={onDragStart}
    onDoubleClick={event => {
      const target = event.target instanceof Element
        ? event.target
        : event.target instanceof Node ? event.target.parentElement : null;
      if (target?.closest('input, textarea, [contenteditable="true"], [role="dialog"], [data-board-action]')) return;
      event.stopPropagation();
      enter();
    }}
    onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) enter(); }}
    className={'group/board flex touch-none select-none items-center rounded-[var(--radius-card)] focus-within:z-50 motion-safe:transition-[background-color,border-color,box-shadow] motion-safe:duration-150 ' +
      (inUnsorted
        ? 'relative w-full gap-3 border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5 text-left shadow-[var(--shadow-card)] hover:border-[var(--border-card-hover)] hover:shadow-[var(--shadow-card-hover)]'
        : nested
          ? 'relative w-full gap-3 border border-transparent bg-[var(--bg-column-slot)] p-2.5 text-left hover:border-[var(--border-card)] hover:bg-[var(--bg-card)] hover:shadow-[var(--shadow-card)]'
          : 'absolute w-[144px] flex-col justify-center gap-1.5 px-2 pt-2.5 pb-2 text-center hover:bg-[var(--bg-hover)]/60')}
    style={{ left: inFlow ? undefined : card.x, top: inFlow ? undefined : card.y,
      zIndex: inFlow ? undefined : card.zIndex,
      outline: selected ? '2px solid var(--accent-primary)' : undefined }}>
    <BoardIconPicker board={board} size={inFlow ? 'md' : 'lg'} />
    <div className={'min-w-0 ' + (inFlow ? 'flex-1' : 'max-w-full')}>
      {editing ? <input autoFocus aria-label="看板标题" defaultValue={boardDisplayTitle(board)}
        className={'w-full rounded-sm bg-[var(--bg-card)] px-1 text-heading font-semibold outline-1 outline-[var(--accent-primary)] ' + (inFlow ? '' : 'text-center')}
        onFocus={e => e.target.select()}
        onBlur={e => {
          const title = e.target.value.trim();
          const next = board.id === 'home' && board.title === 'Home' && title === '首页' ? board.title : title;
          if (next && next !== board.title) useWorkspaceStore.getState().updateBoard(board.id, { title: next });
          setEditing(false);
        }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { e.currentTarget.value = board.title; e.currentTarget.blur(); }
        }} /> : <div className={inFlow
          ? 'truncate text-heading font-semibold text-[var(--text-primary)]'
          : 'break-words text-heading font-semibold text-[var(--text-primary)]'}>{boardDisplayTitle(board)}</div>}
      <div className="mt-0.5 tabular-nums text-meta text-[var(--text-muted)]">{counts}</div>
      <CardLabelRow labels={card.labels} className={inFlow ? 'px-0' : 'justify-center px-0'} />
    </div>
    {!editing && <div data-board-action="true"
      className={'flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] ' +
        (inFlow
          ? (selected || labelsOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover/board:opacity-100 group-hover/board:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto')
          : 'absolute right-0 bottom-full z-20 bg-[var(--bg-card)] p-0.5 shadow-[var(--shadow-popover)] ' +
            (selected || labelsOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover/board:opacity-100 group-hover/board:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto'))}>
      <CardStylePopover card={card} variant="icon" onOpenChange={setLabelsOpen} />
      <button type="button" aria-label="连接箭头" title="连接箭头"
        onClick={e => { e.stopPropagation(); useWorkspaceStore.getState().startConnecting(card.id); }}
        className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
        <CornerRightUp size={13} aria-hidden="true" />
      </button>
      <button type="button" aria-label="重命名看板" title="重命名看板" onClick={() => setEditing(true)}
        className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
        <Pencil size={13} aria-hidden="true" />
      </button>
    </div>}
  </article>;
}
