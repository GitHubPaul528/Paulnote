import { useCardToolbar } from '../../hooks/useCardToolbar';
import { CardText, fieldStyle } from '../cards/FieldFormat';
import { paperInk } from '../cards/cardColors';
import { useLayoutEffect, useRef, useState, type PointerEventHandler, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, CornerRightUp } from 'lucide-react';
import { getColumnCounts, useWorkspaceStore } from '../../store/useWorkspaceStore';
import { accentValue, CardLabelRow, CardStylePopover, tintFill } from '../cards/CardStylePopover';
import { formatCountLabel } from '../chrome/uiCopy';
import type { Card, ColumnCard as ColumnEntity } from '../../types/workspace';

export interface ColumnCardProps {
  column: ColumnEntity;
  previewCards?: Record<string, Card>;
  renderChildCard: (card: Card) => ReactNode;
  onDragStart?: PointerEventHandler<HTMLElement>;
  activeInsertIndex?: number | null;
  /** Exclude the moving item when translating the store insertion index into a visual gap. */
  draggingCardId?: string;
}

export function ColumnCard({ column, previewCards, renderChildCard, onDragStart, activeInsertIndex, draggingCardId }: ColumnCardProps) {
  const cards = useWorkspaceStore(s => previewCards ?? s.cards);
  const selected = useWorkspaceStore(s => s.selectedCardIds.includes(column.id));
  const { updateCard, toggleColumnCollapse, bumpLayoutVersion } = useWorkspaceStore.getState();
  const children = Object.values(cards).filter(card => card.columnId === column.id).sort((a, b) => a.order - b.order);
  const boardList = children.length > 0 && children.every(child => child.type === 'board');
  const siblings = children.filter(child => child.id !== draggingCardId);
  const before = activeInsertIndex != null ? siblings[activeInsertIndex]?.id : undefined;
  const after = activeInsertIndex === siblings.length ? siblings.at(-1)?.id : undefined;
  const [width, setWidth] = useState<number | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const strip = accentValue(column.topStripColor);
  const inUnsorted = column.boardId === 'unsorted';
  const tools = useCardToolbar(selected || styleOpen, inUnsorted);
  const resize = useRef<{ pointer: number; x: number; width: number; zoom: number } | null>(null);
  const resizeWidth = (clientX: number) => {
    const start = resize.current!;
    return Math.max(120, start.width + (clientX - start.x) / start.zoom);
  };
  useLayoutEffect(() => { bumpLayoutVersion(); }, [width, bumpLayoutVersion]);
  const marker = 'pointer-events-none absolute inset-x-0 z-10 h-[2px] bg-[var(--accent-primary)]';

  return <section {...tools.events} data-card-id={column.id} data-card-type="column" data-column-id={column.id}
    data-collapsed={column.collapsed} aria-label={column.title}
    onPointerDown={event => {
      if ((event.target as Element).closest('[data-column-child], [data-card-toolbar], [role="separator"]')) return;
      onDragStart?.(event);
    }}
    className={'group/column rounded-[var(--radius-column)] border border-[var(--border-card)] bg-[var(--bg-column)] shadow-[var(--shadow-card)] ' +
      (boardList ? 'px-1.5 pb-1.5 ' : 'px-3 pb-3 ') +
      (inUnsorted ? 'relative w-full' : 'absolute cursor-grab touch-none pt-[14px] active:cursor-grabbing')}
    style={{ ...(inUnsorted ? {} : { left: column.x, top: column.y, width: width ?? column.width, zIndex: column.zIndex }),
      outline: selected ? '2px solid var(--accent-primary)' : undefined,
      backgroundColor: tintFill(column.tint) }}>
    {strip && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[3px] rounded-t-[var(--radius-column)]"
      style={{ backgroundColor: strip }} />}
    <div className={inUnsorted ? 'sticky top-8 z-20 h-0 group-has-[[data-column-child]:hover]/column:contents group-has-[[data-column-child]:focus-within]/column:contents' : 'contents'}>
      <div ref={tools.ref} data-card-toolbar className={'tool-popover absolute right-0 bottom-full z-20 flex items-center gap-0.5 p-0.5 ' +
        (selected || styleOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover/column:opacity-100 group-hover/column:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto')}>
        <CardStylePopover card={column} variant="icon" onOpenChange={setStyleOpen} />
        <button type="button" data-connect-from={column.id} aria-label="连接箭头" data-tooltip="连接箭头"
          onClick={e => { e.stopPropagation(); useWorkspaceStore.getState().startConnecting(column.id); }}
          className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
          <CornerRightUp size={13} aria-hidden="true" />
        </button>
        <button type="button" aria-expanded={!column.collapsed} aria-label={column.collapsed ? '展开分栏' : '折叠分栏'}
          data-tooltip={column.collapsed ? '展开分栏' : '折叠分栏'}
          onClick={() => toggleColumnCollapse(column.id)}
          className="grid size-6 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]">
          {column.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
    </div>
    <header data-card-primary className={'relative cursor-grab touch-none select-none text-center' + (inUnsorted ? ' mt-[14px]' : '')}
      onDoubleClick={e => {
        if ((e.target as Element).closest('button, input')) return;
        e.stopPropagation();
        setEditingTitle(true);
      }}>
      <div className={boardList ? 'flex min-w-0 flex-col items-center gap-0.5' : 'flex min-w-0 items-baseline justify-center gap-2'}>
        {editingTitle ? <CardText card={column} scope="标题" strong>
          <input autoFocus key={column.title} aria-label="分栏标题" defaultValue={column.title}
            className="max-w-full truncate rounded-sm bg-[var(--bg-column-slot)] text-center text-heading font-semibold outline-1 outline-[var(--accent-primary)]"
            style={{ ...fieldStyle(column.textStyle), width: Math.max(6, Array.from(column.title).length + 2) + 'em' }}
            onFocus={e => e.target.select()}
            onBlur={e => {
              const title = e.target.value.trim() || column.title;
              if (title !== column.title) updateCard(column.id, { title });
              setEditingTitle(false);
            }}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') { e.currentTarget.value = column.title; setEditingTitle(false); }
            }} />
        </CardText>
        : <div style={{ color: paperInk(column.tint), ...fieldStyle(column.textStyle) }} title="双击重命名分栏" className="min-w-0 max-w-full truncate text-heading font-semibold"><span className="field-mark">{column.title}</span></div>}
        <div style={{ color: paperInk(column.tint) }} className="shrink-0 tabular-nums text-meta text-[var(--text-muted)]">{formatCountLabel(getColumnCounts(column.id, cards))}</div>
      </div>
      <CardLabelRow labels={column.labels} className="justify-center px-0" />
    </header>
    {!column.collapsed && <div className={'relative flex flex-col ' + (boardList ? 'mt-3 gap-1.5' : children.length ? 'mt-8 gap-2' : 'mt-3 gap-2')}>
      {children.length === 0 && <div className="h-12 rounded-[var(--radius-card)] border border-dashed border-[var(--border-card)] bg-[var(--bg-column-slot)]" />}
      {siblings.length === 0 && activeInsertIndex === 0 && <div aria-hidden="true" className={marker + ' top-0'} />}
      {children.map(child => <div key={child.id} data-column-child={child.id} className={'relative min-w-0' + (child.type === 'board' ? ' @container/slot' : '')}>
        {before === child.id && <div aria-hidden="true" className={marker + ' -top-[5px]'} />}
        {renderChildCard(child)}
        {after === child.id && <div aria-hidden="true" className={marker + ' -bottom-[5px]'} />}
      </div>)}
    </div>}
    {!inUnsorted && <div role="separator" aria-orientation="vertical" aria-label="分栏宽度" tabIndex={0}
      aria-valuenow={Math.round(width ?? column.width)}
      className="absolute inset-y-0 right-0 w-[5px] touch-none cursor-ew-resize focus-visible:bg-[var(--accent-primary-soft)]"
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        resize.current = { pointer: e.pointerId, x: e.clientX, width: column.width,
          zoom: useWorkspaceStore.getState().boards[column.boardId].viewport.zoom };
      }}
      onPointerMove={e => { if (resize.current?.pointer === e.pointerId) setWidth(resizeWidth(e.clientX)); }}
      onPointerUp={e => {
        if (resize.current?.pointer !== e.pointerId) return;
        const next = resizeWidth(e.clientX);
        resize.current = null;
        setWidth(null);
        if (next !== column.width) updateCard(column.id, { width: next });
      }}
      onLostPointerCapture={() => { resize.current = null; setWidth(null); }}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        updateCard(column.id, { width: Math.max(120, column.width + (e.key === 'ArrowRight' ? 8 : -8)) });
      }} />}
  </section>;
}
