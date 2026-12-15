import { useCardToolbar } from '../../hooks/useCardToolbar';
import { paperInk } from './cardColors';
import { Copy, CornerRightUp, Paintbrush, PaintBucket, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEventHandler, type ReactNode } from 'react';
import { copyStyleFromSelection, hasCopiedCardStyle, pasteStyleToSelection, subscribeCardStyleClipboard } from '../../lib/styleClipboard';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';
import { accentValue, CardLabelRow, CardStylePopover, cardSurface } from './CardStylePopover';

export interface CardProps<T extends Card> {
  card: T;
  onDragStart?: PointerEventHandler<HTMLDivElement>;
  dragging?: boolean;
}

export const toolButton = 'tool-choice inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
export const revealTools = 'opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto group-focus-within/card:opacity-100 group-focus-within/card:pointer-events-auto';
export const field = 'w-full min-w-0 bg-transparent outline-none focus-visible:shadow-[inset_0_-1px_var(--accent-primary)]';

interface FrameProps extends CardProps<Card> {
  children: ReactNode;
  actions?: ReactNode;
  minResizeWidth?: number;
}

export function CardFrame({ card, children, actions, onDragStart, dragging = false, minResizeWidth = 96 }: FrameProps) {
  const selected = useWorkspaceStore(state => state.selectedCardIds.includes(card.id));
  const multiSelected = useWorkspaceStore(state => state.selectedCardIds.length > 1);
  const hasCopiedStyle = useSyncExternalStore(subscribeCardStyleClipboard, hasCopiedCardStyle, () => false);
  const [styleOpen, setStyleOpen] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const resize = useRef<{ pointer: number; x: number; y: number; width: number; height: number; scale: number; ratio: number; corner: boolean } | null>(null);
  const free = card.columnId === null && card.boardId !== 'unsorted';
  const transparent = (card.type === 'note' || card.type === 'sketch') && card.transparent === true;
  const strip = accentValue(card.topStripColor);

  useEffect(() => {
    if (multiSelected && styleOpen) setStyleOpen(false);
  }, [multiSelected, styleOpen]);
  const chrome = transparent
    ? 'border border-transparent bg-transparent shadow-none data-[dragging=true]:shadow-[var(--shadow-card-drag)] motion-safe:transition-[box-shadow,border-color,outline-color] ' +
      (selected ? 'outline-2 outline-[var(--accent-primary)]' : 'hover:outline hover:outline-[var(--border-card-hover)]')
    : 'border border-[var(--border-card)] bg-[var(--bg-card)] shadow-[var(--shadow-card)] hover:border-[var(--border-card-hover)] hover:shadow-[var(--shadow-card-hover)] data-[dragging=true]:shadow-[var(--shadow-card-drag)] motion-safe:transition-[box-shadow,border-color] ' +
      (selected ? 'outline-2 outline-[var(--accent-primary)]' : '');

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => useWorkspaceStore.getState().bumpLayoutVersion());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function commitSize(width: number, minHeight?: number) {
    if (card.lockedSize) return;
    const patch: Partial<Card> = { width: Math.max(minResizeWidth, Math.round(width)) };
    if (card.type === 'media') patch.minHeight = undefined;
    else if (minHeight !== undefined) patch.minHeight = Math.max(54, Math.round(minHeight));
    useWorkspaceStore.getState().updateCard(card.id, patch);
    useWorkspaceStore.getState().bumpLayoutVersion();
  }

  const startResize: PointerEventHandler<HTMLButtonElement> = event => {
    if (card.lockedSize || event.button !== 0 || !frame.current || resize.current) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = frame.current.getBoundingClientRect();
    const scale = rect.width / card.width || 1;
    const corner = card.type !== 'media' && Boolean(event.currentTarget.dataset.corner);
    const ratio = corner && card.type === 'image' && card.naturalHeight > 0
      ? card.naturalWidth / card.naturalHeight : 0;
    resize.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, width: card.width, height: rect.height / scale, scale, ratio, corner };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  // Preview directly on the frame. Commit exactly one undoable edit on release.
  const handleResize: PointerEventHandler<HTMLButtonElement> = event => {
    const drag = resize.current;
    if (!drag || event.pointerId !== drag.pointer || !frame.current) return;
    const dx = (event.clientX - drag.x) / drag.scale;
    const dy = (event.clientY - drag.y) / drag.scale;
    const snap = (v: number) => event.altKey ? Math.round(v) : Math.round(v / 18) * 18;
    const rawW = drag.ratio && Math.abs(dy) > Math.abs(dx) ? drag.width + dy * drag.ratio : drag.width + dx;
    const width = !drag.ratio && Math.abs(dx) < 2 ? drag.width : Math.max(minResizeWidth, drag.ratio ? Math.round(rawW) : snap(rawW));
    const height = drag.corner && !drag.ratio && Math.abs(dy) >= 2 ? Math.max(54, snap(drag.height + dy)) : undefined;
    if (event.type === 'pointermove') {
      frame.current.style.width = width + 'px';
      frame.current.style.minHeight = height !== undefined ? height + 'px' : card.minHeight ? card.minHeight + 'px' : '';
    } else {
      resize.current = null;
      frame.current.style.width = card.width + 'px';
      frame.current.style.minHeight = card.minHeight ? card.minHeight + 'px' : '';
      if (event.type === 'pointerup' && (width !== card.width || (height !== undefined && height !== card.minHeight))) {
        commitSize(width, height);
      }
    }
  };

  const inDrawer = card.boardId === 'unsorted';
  const tools = useCardToolbar((selected && !multiSelected) || styleOpen, inDrawer || dragging);
  const toolbar = <div ref={tools.ref} data-card-toolbar className={(((selected && !multiSelected) || styleOpen) ? 'opacity-100 pointer-events-auto ' : revealTools + ' ') + 'tool-popover absolute right-0 bottom-full z-10 flex w-max items-center gap-0.5 whitespace-nowrap p-0.5 [&>*]:shrink-0'}>
    {actions}
    <CardStylePopover card={card} onOpenChange={setStyleOpen} />
    <button type="button" className={toolButton} aria-label="复制样式" data-tooltip="复制样式 (⌘⇧C / Ctrl+Shift+C)"
      onClick={() => { copyStyleFromSelection([card.id]); }}><Paintbrush size={14} /></button>
    {hasCopiedStyle && <button type="button" className={toolButton} aria-label="粘贴样式" data-tooltip="粘贴样式 (⌘⇧V / Ctrl+Shift+V)"
      onClick={() => { pasteStyleToSelection([card.id]); }}><PaintBucket size={14} /></button>}
    <button type="button" className={toolButton} aria-label="复制副本" data-tooltip="复制副本 (⌘D / Ctrl+D)"
      onClick={() => useWorkspaceStore.getState().duplicateCards([card.id])}><Copy size={14} /></button>
    <button type="button" className={toolButton} data-connect-from={card.id} aria-label="连接箭头" data-tooltip="连接箭头"
      onClick={() => useWorkspaceStore.getState().startConnecting(card.id)}><CornerRightUp size={14} /></button>
    <button type="button" className={toolButton + ' hover:text-(--accent-danger) hover:bg-(--accent-danger)/10'} aria-label="删除" data-tooltip="移入回收站"
      onClick={() => useWorkspaceStore.getState().moveCardsToTrash([card.id])}><Trash2 size={14} /></button>
  </div>;

  return <div ref={frame} {...tools.events} data-card-id={card.id} data-card-type={card.type} data-dragging={dragging}
    data-tinted={card.tint && card.tint !== 'default' ? 'true' : undefined}
    data-transparent={transparent ? 'true' : undefined}
    className={'group/card box-border min-w-0 rounded-[var(--radius-card)] text-body text-[var(--text-primary)] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)] ' +
      (card.type === 'table' ? 'flex flex-col ' : '') + chrome}
    style={{ color: transparent ? undefined : paperInk(card.tint), backgroundColor: transparent ? 'transparent' : cardSurface(card.tint), ...(free
      ? { position: 'absolute', left: card.x, top: card.y, width: card.width, minHeight: card.minHeight, zIndex: card.zIndex }
      : { position: 'relative', width: '100%' }) }}
    onPointerDown={event => {
      const target = event.target as Element;
      if (target.closest('[data-card-id]') === event.currentTarget &&
        (target.closest('[data-drag-handle="true"]') ||
          !target.closest('input,textarea,button,a,select,[contenteditable=true]'))) onDragStart?.(event);
    }}>
    {strip && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[3px] rounded-t-[var(--radius-card)]"
      style={{ backgroundColor: strip }} />}
    {/* Keep the floating actions within the drawer scrollport as a card passes under its header. */}
    {inDrawer && <div className="sticky top-8 z-10 h-0 shrink-0">{toolbar}</div>}
    <CardLabelRow labels={card.labels} />
    {children}
    {!inDrawer && toolbar}
    {free && <button type="button"
      data-corner="true"
      aria-label="缩放卡片尺寸"
      title={card.type === 'media' ? '拖动调整宽度' : '拖拽缩放尺寸（双击恢复自动高度）'}
      className={'absolute right-0.5 bottom-0.5 z-10 grid size-4 touch-none place-items-end rounded-sm p-0.5 text-(--text-muted) hover:text-(--text-primary) focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)] ' +
        (card.type === 'media' ? 'cursor-ew-resize ' : 'cursor-nwse-resize ') +
        (selected ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 focus:opacity-100')}
      onPointerDown={startResize} onPointerMove={handleResize} onPointerUp={handleResize}
      onPointerCancel={handleResize} onLostPointerCapture={handleResize}
      onDoubleClick={event => {
        event.stopPropagation();
        if (!card.lockedSize && card.minHeight !== undefined) {
          useWorkspaceStore.getState().updateCard(card.id, { minHeight: undefined });
          useWorkspaceStore.getState().bumpLayoutVersion();
        }
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          event.stopPropagation();
          commitSize(card.width + (event.key === 'ArrowRight' ? 18 : -18));
        }
      }}>
      <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="pointer-events-none">
        <path d="M8.5 3.5L3.5 8.5M8.5 6.5L6.5 8.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    </button>}
  </div>;
}
