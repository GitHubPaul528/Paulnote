import { CardText, fieldStyle } from '../cards/FieldFormat';
import { useCardToolbar } from '../../hooks/useCardToolbar';
import { useState, type PointerEventHandler } from 'react';
import { CornerRightUp, Pencil } from 'lucide-react';
import { getBoardCounts, useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle, formatCountLabel } from '../chrome/uiCopy';
import type { BoardCard as BoardCardEntity } from '../../types/workspace';
import { CardLabelRow, CardStylePopover } from '../cards/CardStylePopover';
import { BoardIconPicker } from './BoardIconPicker';

export function BoardCard({ card, onDragStart, dropActive = false, dropCount = 0, dropAccepted = null }: {
  card: BoardCardEntity;
  onDragStart?: PointerEventHandler<HTMLElement>;
  dropActive?: boolean;
  dropCount?: number;
  dropAccepted?: { count: number; seq: number } | null;
}) {
  const board = useWorkspaceStore(s => s.boards[card.targetBoardId]);
  const counts = useWorkspaceStore(s => formatCountLabel(getBoardCounts(card.targetBoardId, s.cards)));
  const selected = useWorkspaceStore(s => s.selectedCardIds.includes(card.id));
  const singleSelected = useWorkspaceStore(s => s.selectedCardIds.length === 1 && s.selectedCardIds[0] === card.id);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const nested = card.columnId !== null;
  const inUnsorted = card.boardId === 'unsorted' && !nested;
  const tools = useCardToolbar(selected || labelsOpen, inUnsorted || editing);
  const inFlow = nested || inUnsorted;
  const titleType = nested ? 'text-ui font-semibold' : 'text-heading font-semibold';
  if (!board) return null;
  const enter = () => useWorkspaceStore.getState().navigateToBoard(card.targetBoardId);

  return <article {...tools.events} data-card-id={card.id} data-card-primary data-card-type="board" data-board-target-id={card.targetBoardId}
    data-board-drop-active={dropActive ? 'true' : undefined}
    data-board-drop-accepted={dropAccepted ? 'true' : undefined}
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
          ? 'relative w-full cursor-grab gap-1.5 bg-(--bg-column-slot) px-1.5 py-2 text-left @max-[150px]/slot:flex-col @max-[150px]/slot:text-center @min-[180px]/slot:gap-3 @min-[180px]/slot:px-2.5 hover:bg-[color-mix(in_srgb,var(--bg-column-slot)_92%,var(--text-secondary))] active:cursor-grabbing'
          : 'absolute w-[144px] flex-col justify-center gap-1.5 px-2 pt-2.5 pb-2 text-center hover:bg-[var(--bg-hover)]/60') +
      (dropActive ? ' z-50 bg-[var(--accent-primary-soft)] ring-2 ring-[var(--accent-primary)]/45' : '')}
    style={{ left: inFlow ? undefined : card.x, top: inFlow ? undefined : card.y,
      zIndex: inFlow ? undefined : card.zIndex,
      outline: selected && !dropActive ? '2px solid var(--accent-primary)' : undefined }}>
    <div className="relative shrink-0">
      <BoardIconPicker board={board} size={inUnsorted ? 'md' : 'lg'} dropActive={dropActive} dropPulseKey={dropAccepted?.seq ?? null}
        requireSelected={!inUnsorted} cardSelected={singleSelected} />
      {dropActive && (
        <span aria-hidden="true" data-board-drop-hint="true"
          className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-2 py-0.5 text-meta font-medium text-[var(--bg-card)] shadow-[var(--shadow-popover)]">
          {dropCount > 1 ? `移入 ${dropCount} 项` : '移入看板'}
        </span>
      )}
      {dropAccepted && (
        <span key={dropAccepted.seq} aria-hidden="true" data-board-drop-badge="true"
          className="board-drop-float pointer-events-none absolute -top-2 left-1/2 z-30 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--accent-primary)] px-2 py-0.5 tabular-nums text-meta font-semibold text-[var(--bg-card)] shadow-[var(--shadow-popover)]">
          +{dropAccepted.count}
        </span>
      )}
    </div>
    <div className={'min-w-0 ' + (inFlow ? 'flex-1 @max-[150px]/slot:w-full' : 'max-w-full')}>
      {editing ? <CardText card={card} scope="标题" strong><input style={fieldStyle(card.textStyle)} autoFocus aria-label="看板标题" defaultValue={boardDisplayTitle(board)}
        className={'w-full cursor-text select-text rounded-sm bg-(--bg-card) px-1 outline-1 outline-(--accent-primary) ' + titleType + (inFlow ? '' : ' text-center')}
        onPointerDown={event => event.stopPropagation()}
        onFocus={e => e.target.select()}
        onBlur={e => {
          const title = e.target.value.trim();
          const next = board.id === 'home' && board.title === 'Home' && title === '首页' ? board.title : title;
          if (next && next !== board.title) useWorkspaceStore.getState().updateBoard(board.id, { title: next });
          setEditing(false);
        }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.stopPropagation();
            e.preventDefault();
          }
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { e.currentTarget.value = board.title; e.currentTarget.blur(); }
        }} /></CardText> : <div style={fieldStyle(card.textStyle)} data-board-title title={boardDisplayTitle(board) + ' · 双击重命名'}
          onDoubleClick={event => {
            event.stopPropagation();
            setEditing(true);
          }}
          className={titleType + ' w-fit max-w-full cursor-text text-(--text-primary) ' +
            (nested ? 'line-clamp-2 [overflow-wrap:anywhere] @max-[150px]/slot:mx-auto' : inUnsorted ? 'truncate' : 'mx-auto break-words')}>
          <span className="field-mark">{boardDisplayTitle(board)}</span>
        </div>}
      <div className="mt-0.5 [overflow-wrap:anywhere] tabular-nums text-meta text-(--text-muted)">{counts}</div>
      <CardLabelRow labels={card.labels} className={inFlow ? 'px-0' : 'justify-center px-0'} />
    </div>
    {!editing && <div ref={tools.ref} data-card-toolbar data-board-action="true"
      className={'flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] ' +
        (inUnsorted ? '' : 'absolute right-0 bottom-full z-20 bg-(--bg-card) p-0.5 shadow-(--shadow-popover) ') +
        (selected || labelsOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover/board:opacity-100 group-hover/board:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto')}>
      <CardStylePopover card={card} variant="icon" onOpenChange={setLabelsOpen} />
      <button type="button" data-connect-from={card.id} aria-label="连接箭头" data-tooltip="连接箭头"
        onClick={e => { e.stopPropagation(); useWorkspaceStore.getState().startConnecting(card.id); }}
        className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
        <CornerRightUp size={13} aria-hidden="true" />
      </button>
      <button type="button" aria-label="重命名看板" data-tooltip="重命名看板" onClick={() => setEditing(true)}
        className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
        <Pencil size={13} aria-hidden="true" />
      </button>
    </div>}
  </article>;
}
