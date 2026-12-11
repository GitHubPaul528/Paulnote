import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight, CheckSquare, Columns3, FileText, Film, Folder, Heading, ImagePlus, Link2, MoreHorizontal, Palette, PencilLine, PenTool, StickyNote, Table2, Trash2,
} from 'lucide-react';
import type { CardType } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { isOverTrashZone } from '../../lib/dnd';
import { compressImageBlob } from '../../lib/imageCompress';
import { addImageFiles, centerPlacement, dropPlacement, type Placement } from '../../hooks/useExternalDrop';
import { ToolDragGhost } from '../canvas/ToolDragGhost';
import { localizeImageError } from './uiCopy';

const tools = [
  { type: 'board', label: '看板', Icon: Folder, group: 'structure' },
  { type: 'column', label: '分栏', Icon: Columns3, group: 'structure' },
  { type: 'note', label: '笔记', Icon: StickyNote, group: 'content' },
  { type: 'link', label: '链接', Icon: Link2, group: 'content' },
  { type: 'todo', label: '待办', Icon: CheckSquare, group: 'content' },
  { type: 'table', label: '表格', Icon: Table2, group: 'content' },
  { type: 'image', label: '图片', Icon: ImagePlus, group: 'content' },
  { type: 'line', label: '连线', Icon: ArrowUpRight, group: 'connect' },
] as const;

const moreTools = [
  { type: 'document', label: '文档', Icon: FileText },
  { type: 'heading', label: '大标题', Icon: Heading },
  { type: 'color', label: '色卡', Icon: Palette },
  { type: 'media', label: '音视频', Icon: Film },
  { type: 'sketch', label: '手绘', Icon: PenTool },
] as const;

const allTools = [...tools, ...moreTools] as const;
type Tool = CardType | 'line';
type Drag = { type: Tool; id: number; x: number; y: number; moved: boolean };
const button = 'flex w-full shrink-0 touch-none select-none flex-col items-center justify-center gap-1 rounded-(--radius-control) py-2 text-[11px] leading-none text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)';

export function LeftToolRail({ canvasRef, onOpenTrash, drawMode = false, onToggleDraw }: {
  canvasRef: CanvasRef; onOpenTrash: () => void; drawMode?: boolean; onToggleDraw?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const morePanel = useRef<HTMLDivElement>(null);
  const pendingImage = useRef<Placement | null>(null);
  const pointer = useRef<Drag | null>(null);
  const skipClick = useRef(false);
  const skipTrashClick = useRef(false);
  const [ghost, setGhost] = useState<{ type: Tool; x: number; y: number } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ top: number; left: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceBoard, setSourceBoard] = useState<string | null>(null);
  const active = useWorkspaceStore(s => s.activeBoardId);
  const connecting = useWorkspaceStore(s => s.connectingFromCardId);
  const ready = useWorkspaceStore(s => s.hydrated);
  const trashCount = useWorkspaceStore(s => s.trash.length);
  const hasSelection = useWorkspaceStore(s => s.selectedCardIds.length > 0);

  useEffect(() => {
    if (!moreOpen) return;
    function outside(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !moreTrigger.current?.contains(event.target) && !morePanel.current?.contains(event.target)) {
        setMoreOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMoreOpen(false);
        moreTrigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [moreOpen]);

  useLayoutEffect(() => {
    const triggerEl = moreTrigger.current;
    const panelEl = morePanel.current;
    if (!moreOpen || !triggerEl || !panelEl) return;
    const place = () => {
      const box = triggerEl.getBoundingClientRect();
      const ph = panelEl.offsetHeight;
      const margin = 8;
      const left = box.right + 8;
      const top = Math.min(Math.max(margin, box.top), Math.max(margin, window.innerHeight - ph - margin));
      setMorePos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [moreOpen]);

  useEffect(() => {
    function onPointerUp(event: globalThis.PointerEvent) {
      const zone = document.querySelector('[data-trash-zone="true"]');
      if (zone instanceof Element && isOverTrashZone(event.clientX, event.clientY, zone.getBoundingClientRect())) {
        const nodes = [...document.querySelectorAll<HTMLElement>('[data-canvas-root="true"] [data-dragging="true"]')];
        if (!nodes.length || nodes.some(node => !node.isConnected || !node.dataset.cardId)) return;
        const state = useWorkspaceStore.getState();
        const ids = nodes.map(node => node.dataset.cardId!);
        if (!ids.every(id => state.cards[id]?.boardId === state.activeBoardId)) return;
        state.moveCardsToTrash(ids);
        if (ids.some(id => !useWorkspaceStore.getState().cards[id])) {
          skipTrashClick.current = true;
          window.setTimeout(() => { skipTrashClick.current = false; }, 0);
        }
        return;
      }
      const unsortedZone = document.querySelector('[data-unsorted-panel="true"]');
      if (unsortedZone instanceof Element && isOverTrashZone(event.clientX, event.clientY, unsortedZone.getBoundingClientRect())) {
        const nodes = [...document.querySelectorAll<HTMLElement>('[data-canvas-root="true"] [data-dragging="true"]')];
        if (!nodes.length || nodes.some(node => !node.isConnected || !node.dataset.cardId)) return;
        const state = useWorkspaceStore.getState();
        const ids = nodes.map(node => node.dataset.cardId!).filter(id => {
          const card = state.cards[id];
          return card && card.boardId === state.activeBoardId && card.type !== 'column';
        });
        for (const id of ids) state.updateCard(id, { boardId: 'unsorted', columnId: null });
      }
    }
    window.addEventListener('pointerup', onPointerUp, true);
    return () => window.removeEventListener('pointerup', onPointerUp, true);
  }, []);

  useEffect(() => {
    const root = canvasRef.current;
    if (!root || !sourceBoard) return;
    if (sourceBoard !== active) { setSourceBoard(null); return; }
    function pick(event: MouseEvent) {
      const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId : null;
      setSourceBoard(null);
      if (!id) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      useWorkspaceStore.getState().startConnecting(id);
    }
    function cancel(event: KeyboardEvent) { if (event.key === 'Escape') setSourceBoard(null); }
    root.addEventListener('click', pick, true);
    window.addEventListener('keydown', cancel);
    return () => { root.removeEventListener('click', pick, true); window.removeEventListener('keydown', cancel); };
  }, [active, canvasRef, sourceBoard]);

  function activate(type: Tool, placement: Placement, target?: Element | null) {
    const s = useWorkspaceStore.getState();
    setSourceBoard(null);
    setError(null);
    if (placement.boardId !== 'unsorted') canvasRef.current?.focus({ preventScroll: true });
    if (type === 'line') {
      if (placement.boardId === 'unsorted') return;
      const source = target?.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? s.selectedCardIds[0];
      s.startConnecting(source ?? null);
      if (!source) setSourceBoard(placement.boardId);
    } else if (type === 'image') {
      pendingImage.current = placement;
      input.current?.click();
    } else {
      if (type === 'column' && placement.columnId) return;
      const initialData = type === 'column' ? { title: '分栏' } : undefined;
      const id = s.createCard(type, { ...placement, initialData });
      if (placement.boardId !== 'unsorted') s.selectCards([id]);
    }
  }
  function begin(event: PointerEvent<HTMLButtonElement>, type: Tool) {
    if (event.button !== 0 || pointer.current) return;
    skipClick.current = false;
    pointer.current = { id: event.pointerId, type, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = pointer.current;
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
    drag.moved = true;
    setGhost({ type: drag.type, x: event.clientX, y: event.clientY });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const drag = pointer.current;
    if (!drag || drag.id !== event.pointerId) return;
    pointer.current = null;
    setGhost(null);
    skipClick.current = cancelled || drag.moved;
    if (!cancelled && drag.moved) {
      setMoreOpen(false);
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (target?.closest('[data-unsorted-panel="true"]')) {
        const columnId = target.closest<HTMLElement>('[data-column-id]')?.dataset.columnId ?? null;
        activate(drag.type, { boardId: 'unsorted', columnId, x: 0, y: 0 }, target);
      } else if (canvasRef.current) {
        const placement = dropPlacement(canvasRef.current, target, event.clientX, event.clientY);
        if (placement) activate(drag.type, placement, target);
      }
    }
    if (event.currentTarget.hasPointerCapture(drag.id)) event.currentTarget.releasePointerCapture(drag.id);
  }
  const dragged = allTools.find(tool => tool.type === ghost?.type);
  return <aside aria-label="看板工具" className="relative flex min-h-0 w-(--rail-width) shrink-0 flex-col border-r border-(--border-chrome) bg-(--bg-chrome) px-1.5 py-2">
    <div className="min-h-0 flex-1 overflow-y-auto">
      {tools.map(({ type, label, Icon, group }, i) => {
        const divider = i > 0 && tools[i - 1].group !== group;
        const iconNode = type === 'board'
          ? <span className="grid size-7 place-items-center rounded-(--radius-board-icon) bg-(--icon-blue) text-(--bg-card) shadow-(--shadow-card)">
              <Icon size={15} strokeWidth={1.6} fill="currentColor" aria-hidden="true" />
            </span>
          : type === 'column'
            ? <span className="grid size-7 place-items-center rounded-(--radius-control) border border-(--border-card-hover) bg-(--bg-card) text-(--text-primary) shadow-(--shadow-card)">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <rect x="2" y="2" width="12" height="3.2" rx="1" fill="currentColor" />
                  <rect x="2" y="6.8" width="12" height="3" rx="0.8" fill="currentColor" opacity="0.28" />
                  <rect x="2" y="11" width="12" height="3" rx="0.8" fill="currentColor" opacity="0.28" />
                </svg>
              </span>
            : <Icon size={18} strokeWidth={1.65} aria-hidden="true" />;
        return <div key={type} className={divider ? 'mt-2 border-t border-(--border-chrome) pt-2' : undefined}>
          <button type="button" disabled={!ready} aria-pressed={type === 'line' ? Boolean(sourceBoard || connecting) : undefined}
            className={button + (group === 'structure' ? ' font-medium text-(--text-primary)' : '') + ' aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)'}
            onPointerDown={e => begin(e, type)} onPointerMove={move} onPointerUp={e => finish(e)}
            onPointerCancel={e => finish(e, true)} onLostPointerCapture={e => finish(e, true)}
            onClick={e => {
              if (!skipClick.current || e.detail === 0) activate(type, centerPlacement(canvasRef));
              skipClick.current = false;
            }}>
            {iconNode}{label}
          </button>
          {type === 'line' && onToggleDraw && (
            <button type="button" disabled={!ready} aria-pressed={drawMode} title="在画布上自由涂鸦"
              className={button + (drawMode ? ' bg-(--accent-primary-soft) text-(--accent-primary) hover:bg-(--accent-primary-soft)' : '')}
              onClick={() => { setSourceBoard(null); setMoreOpen(false); onToggleDraw(); }}>
              <PencilLine size={18} strokeWidth={1.65} aria-hidden="true" />
              涂鸦
            </button>
          )}
          {type === 'image' && (
            <button ref={moreTrigger} type="button" disabled={!ready} aria-haspopup="dialog" aria-expanded={moreOpen}
              className={button + (moreOpen ? ' bg-(--bg-hover) text-(--text-primary)' : '')}
              onClick={() => setMoreOpen(open => !open)}>
              <MoreHorizontal size={18} strokeWidth={1.65} aria-hidden="true" />
              更多
            </button>
          )}
        </div>;
      })}
    </div>
    {moreOpen && createPortal(<div ref={morePanel} role="dialog" aria-label="更多卡片" data-canvas-overlay
      className="fixed z-50 grid w-44 grid-cols-2 gap-1 rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-card) p-2 text-(--text-primary) shadow-(--shadow-popover)"
      style={morePos ? { top: morePos.top, left: morePos.left } : { top: -9999, left: -9999 }}>
      {moreTools.map(({ type, label, Icon }) => (
        <button key={type} type="button"
          className={button + ' py-2.5'}
          onPointerDown={e => begin(e, type)} onPointerMove={move} onPointerUp={e => finish(e)}
          onPointerCancel={e => finish(e, true)} onLostPointerCapture={e => finish(e, true)}
          onClick={e => {
            if (!skipClick.current || e.detail === 0) {
              activate(type, centerPlacement(canvasRef));
              setMoreOpen(false);
            }
            skipClick.current = false;
          }}>
          <Icon size={18} strokeWidth={1.65} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>, document.body)}
    <input ref={input} hidden type="file" accept="image/*" multiple onChange={event => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      const placement = pendingImage.current;
      pendingImage.current = null;
      if (placement) void addImageFiles(files, placement, compressImageBlob).then(setError);
    }} />
    <button type="button" data-trash-zone="true" className={button + ' mt-2 hover:text-(--accent-danger)'}
      aria-label={hasSelection ? '将所选卡片移入回收站' : trashCount > 0 ? `打开回收站（${trashCount}）` : '打开回收站'}
      onClick={() => {
        if (skipTrashClick.current) { skipTrashClick.current = false; return; }
        const s = useWorkspaceStore.getState();
        if (s.selectedCardIds.length) s.moveCardsToTrash(s.selectedCardIds);
        else onOpenTrash();
      }}>
      <Trash2 size={18} strokeWidth={1.65} aria-hidden="true" />
      <span className="max-w-full text-center leading-tight">{trashCount > 0 ? <>回收站 <span className="tabular-nums">({trashCount})</span></> : '回收站'}</span>
    </button>
    {error && <p role="alert" className="absolute bottom-3 left-full z-20 w-48 rounded bg-(--bg-card) p-2 text-xs text-(--accent-danger) shadow-(--shadow-card)">{localizeImageError(error)}</p>}
    {ghost && dragged && <ToolDragGhost point={ghost}><dragged.Icon size={16} />{dragged.label}</ToolDragGhost>}
  </aside>;
}
