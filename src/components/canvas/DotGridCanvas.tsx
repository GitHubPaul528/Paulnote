import { useLayoutEffect, useRef, type ReactNode, type MouseEvent } from 'react';
import { Inbox } from 'lucide-react';
import { canvasPoint, isCanvasBackground, useCanvasViewport, type CanvasRef } from '../../hooks/useCanvasViewport';
import { useExternalDrop } from '../../hooks/useExternalDrop';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { snapToGrid } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { localizeImageError } from '../chrome/uiCopy';
import { BoardTemplateStrip } from '../workspace/BoardTemplateStrip';
import { SelectionBox } from './SelectionBox';

interface CanvasProps {
  canvasRef: CanvasRef;
  onOpenSearch: () => void;
  onOpenUnsorted: () => void;
  children?: ReactNode;
  overlay?: ReactNode;
  marqueeMode?: boolean;
}

const pill = 'absolute z-10 flex items-center gap-2 rounded-full border border-(--border-chrome) bg-(--bg-chrome) px-3 py-1 text-ui tabular-nums shadow-(--shadow-card)';

export function DotGridCanvas({ canvasRef, children, overlay, onOpenUnsorted, onOpenSearch, marqueeMode }: CanvasProps) {
  const spaceHeld = useKeyboardShortcuts(onOpenSearch);
  const { viewport, panning, selectionBox, pointerHandlers } = useCanvasViewport(canvasRef, spaceHeld, marqueeMode);
  const error = useExternalDrop(canvasRef);
  const unsorted = useWorkspaceStore(s => Object.values(s.cards).filter(card => card.boardId === 'unsorted' && card.columnId === null).length);
  const activeBoardId = useWorkspaceStore(s => s.activeBoardId);
  const showTemplates = useWorkspaceStore(s => s.activeBoardId !== 'home'
    && !Object.values(s.cards).some(card => card.boardId === s.activeBoardId));
  const { x, y, zoom } = viewport;
  const focusNote = useRef<string | null>(null);
  const selection = useWorkspaceStore(s => s.selectedCardIds);
  useLayoutEffect(() => {
    const id = focusNote.current;
    if (!id || !selection.includes(id)) return;
    focusNote.current = null;
    const card = canvasRef.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`);
    const editor = 'textarea, input, [contenteditable="true"], [role="textbox"]';
    (card?.matches(editor) ? card : card?.querySelector<HTMLElement>(editor))?.focus({ preventScroll: true });
  }, [canvasRef, selection]);

  function createNote(event: MouseEvent<HTMLDivElement>) {
    const root = event.currentTarget;
    if (!isCanvasBackground(event.target, root) || spaceHeld || event.shiftKey || marqueeMode) return;
    const s = useWorkspaceStore.getState();
    const id = s.createCard('note', snapToGrid(canvasPoint(root, event.clientX, event.clientY)));
    focusNote.current = id;
    s.selectCards([id]);
  }
  return (
    <div ref={canvasRef} data-canvas-root="true" tabIndex={-1} aria-label="画布"
      className="dot-grid relative isolate size-full min-h-0 min-w-0 flex-1 touch-none overflow-hidden outline-none"
      style={{ cursor: panning ? 'grabbing' : spaceHeld ? 'grab' : marqueeMode ? 'crosshair' : undefined,
        backgroundImage: zoom < 0.65 ? 'none' : `radial-gradient(var(--bg-canvas-dot) ${Math.max(1, zoom)}px, transparent ${Math.max(1, zoom)}px)`,
        backgroundPosition: `${x - 9 * zoom}px ${y - 9 * zoom}px`, backgroundSize: `${18 * zoom}px ${18 * zoom}px` }}
      onDoubleClick={createNote} {...pointerHandlers}>
      <div data-canvas-world="true" className="absolute inset-0 origin-top-left"
        style={{ transform: `translate3d(${x}px, ${y}px, 0) scale(${zoom})` }}>{children}</div>
      {selectionBox && <SelectionBox bounds={selectionBox} />}
      <button type="button" data-canvas-overlay className={pill + ' right-4 top-4 hover:bg-(--bg-hover)'} onClick={onOpenUnsorted}>
        <Inbox size={15} aria-hidden="true" />未整理（{unsorted} 张卡片）
      </button>
      <output className={pill + ' pointer-events-none bottom-4 left-1/2 -translate-x-1/2'} aria-live="off">{Math.round(zoom * 100)}%</output>
      {showTemplates && <BoardTemplateStrip boardId={activeBoardId} />}
      {error && <p role="alert" data-canvas-overlay className="absolute bottom-4 left-4 rounded bg-(--bg-card) px-3 py-2 text-meta text-(--accent-danger)">{localizeImageError(error)}</p>}
      {overlay && <div data-canvas-overlay className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">{overlay}</div>}
    </div>
  );
}
