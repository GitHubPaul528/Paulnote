import { useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { DotGridCanvas } from '../canvas';
import { AlignmentBar } from '../canvas/AlignmentBar';
import { CanvasDrawOverlay } from '../canvas/CanvasDrawOverlay';
import { CoveredCards } from '../canvas/CoveredCards';
import { ContextMenu, type ContextMenuRequest } from '../canvas/ContextMenu';
import { Minimap } from '../canvas/Minimap';
import { LeftToolRail, TopBar } from '../chrome';
import { ColorCard, DocumentCard, HeadingCard, ImageCard, LinkCard, MediaCard, NoteCard, SketchCard, TableCard, TodoCard } from '../cards';
import { BoardCard, ColumnCard } from '../containers';
import { LinesLayer } from '../lines';
import { UnsortedDrawer } from './UnsortedDrawer';
import { WelcomeBanner, welcomeBelongsOnHome } from './WelcomeBanner';
import { useCardDrag } from '../../hooks/useCardDrag';
import { canvasActions, canvasPoint, type CanvasRef } from '../../hooks/useCanvasViewport';
import { FitToContentContext } from '../../hooks/useKeyboardShortcuts';
import { computeContentBounds, coveredCards, type CardLayer, type CardRect } from '../../lib/layout';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';

export const control = 'dialog-action';
export const primary = 'dialog-action dialog-primary';

export function WorkspaceDialog({ title, customLayout, icon: Icon, anchored, drawer, busy, children, onClose }: {
  title: string; customLayout?: boolean; icon?: LucideIcon; anchored?: boolean; drawer?: boolean; busy?: boolean; children: ReactNode; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    (dialog.querySelector<HTMLElement>('[data-dialog-focus]') ?? dialog.querySelector('h2'))?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);
  const placement = drawer
    ? 'inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-[26rem] max-w-full rounded-none'
    : 'w-[35rem] max-w-[calc(100vw-2rem)] ' + (anchored
      ? 'inset-x-0 top-[12dvh] mx-auto mt-0 max-h-[82dvh]'
      : 'inset-0 m-auto max-h-[86dvh]');
  return <dialog ref={ref} aria-label={title}
    className={'dialog-surface fixed ' + placement}
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
    onClick={e => {
      if (busy || e.target !== e.currentTarget) return;
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom) onClose();
    }}
    onKeyDown={e => e.stopPropagation()} onPaste={e => e.stopPropagation()}>
    {!customLayout && <header className="flex shrink-0 items-center gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
      {Icon && <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="text-(--text-secondary)" />}
      <h2 tabIndex={-1} className="min-w-0 flex-1 text-panel font-semibold outline-none">{title}</h2>
      <button type="button" aria-label="关闭" disabled={busy} onClick={onClose} className="dialog-close"><X size={18} /></button>
    </header>}
    {drawer || customLayout ? children : <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pt-1 pb-5 sm:px-6 sm:pb-6">{children}</div>}
  </dialog>;
}

function useBoardHistory() {
  useLayoutEffect(() => {
    const hashFor = (id: string) => '#board/' + encodeURIComponent(id);
    function followHash() {
      const state = useWorkspaceStore.getState();
      let id = 'home';
      if (location.hash.startsWith('#board/')) {
        try {
          const value = decodeURIComponent(location.hash.slice(7));
          if (Object.hasOwn(state.boards, value)) id = value;
        } catch { /* Invalid bookmarks open Home. */ }
      }
      if (location.hash !== hashFor(id)) history.replaceState(history.state, '', hashFor(id));
      if (state.activeBoardId !== id) state.navigateToBoard(id);
    }
    followHash();
    window.addEventListener('hashchange', followHash);
    const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
      if (state.activeBoardId === previous.activeBoardId) return;
      const hash = hashFor(state.activeBoardId);
      if (location.hash !== hash) history.pushState(null, '', hash);
    });
    return () => { unsubscribe(); window.removeEventListener('hashchange', followHash); };
  }, []);
}

function useCardLayers(canvasRef: CanvasRef, freeCards: Card[], dragging: boolean) {
  const [groups, setGroups] = useState<ReturnType<typeof coveredCards>>(() => new Map());
  useLayoutEffect(() => {
    const root = canvasRef.current;
    if (!root || dragging || freeCards.length < 2) {
      setGroups(previous => previous.size ? new Map() : previous);
      return;
    }
    const origins = new Set(freeCards.map(card => card.x + ',' + card.y));

    const byId = new Map(freeCards.map(card => [card.id, card]));
    const nodes = root.querySelectorAll<HTMLElement>('[data-canvas-world] > [data-card-id]');
    const reconcile = () => {
      if (root.querySelector('[data-dragging="true"], [data-corner]:active, [role="separator"]:active')) return;
      const rects: CardLayer[] = [];
      for (const node of nodes) {
        const card = byId.get(node.dataset.cardId!);
        if (!card) continue;
        // Border-box CSS dimensions exclude the canvas zoom and drag transform.
        const style = getComputedStyle(node);
        const opaque = card.type !== 'heading' && card.type !== 'board' &&
          !((card.type === 'note' || card.type === 'sketch') && card.transparent);
        rects.push({ id: card.id, x: card.x, y: card.y, width: parseFloat(style.width), height: parseFloat(style.height),
          zIndex: card.zIndex, opaque });
      }
      if (origins.size < freeCards.length) useWorkspaceStore.getState().resolveCardOverlaps(rects);
      const next = coveredCards(rects);
      setGroups(previous => !next.size && !previous.size ? previous : next);
    };
    // Media loading and text wrapping can change height after the initial render.
    const observer = new ResizeObserver(reconcile);
    for (const node of nodes) observer.observe(node, { box: 'border-box' });
    reconcile();
    return () => observer.disconnect();
  }, [canvasRef, freeCards, dragging]);
  return groups;
}

export function WorkspaceCanvas({ canvasRef, onOpenSearch, onOpenBackup, onOpenUnsorted, onOpenTrash, unsortedOpen, unsortedSelectedId, onCloseUnsorted }: {
  canvasRef: CanvasRef;
  onOpenSearch: () => void;
  onOpenBackup: () => void;
  onOpenUnsorted: () => void;
  onOpenTrash: () => void;
  unsortedOpen?: boolean;
  unsortedSelectedId?: string;
  onCloseUnsorted?: () => void;
}) {
  useBoardHistory();
  const [menu, setMenu] = useState<ContextMenuRequest | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const active = useWorkspaceStore(s => s.activeBoardId);
  // Draw mode is tied to the board it was opened on, so switching boards resets it to false.
  const [drawBoardId, setDrawBoardId] = useState<string | null>(null);
  if (drawBoardId !== null && drawBoardId !== active) setDrawBoardId(null);
  const drawMode = drawBoardId !== null && drawBoardId === active;
  const exitDraw = useCallback(() => setDrawBoardId(null), []);
  const toggleDraw = useCallback(() => setDrawBoardId(current => current === active ? null : active), [active]);
  const cards = useWorkspaceStore(s => s.cards);
  const multiSelected = useWorkspaceStore(s => s.selectedCardIds.length > 1);
  const freeCards = useMemo(() => Object.values(cards).filter(card => card.boardId === active && card.columnId === null), [cards, active]);
  const measure = useCallback((candidates: Card[]) => {
    const root = canvasRef.current;
    if (!root) return [];
    const state = useWorkspaceStore.getState();
    const zoom = state.boards[state.activeBoardId].viewport.zoom;
    const wanted = new Map(candidates.map(card => [card.id, card]));
    const rects: CardRect[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('[data-canvas-world] > [data-card-id]')) {
      const card = wanted.get(el.dataset.cardId!);
      if (!card) continue;
      const box = el.getBoundingClientRect();
      rects.push({
        id: card.id,
        x: card.x,
        y: card.y,
        width: box.width / zoom,
        height: box.height / zoom,
        lockedPosition: card.lockedPosition,
        lockedSize: card.lockedSize,
      });
    }
    return rects;
  }, [canvasRef]);
  const fitToContent = useCallback(() => {
    const bounds = computeContentBounds(measure(freeCards));
    canvasActions(canvasRef).fitToContent(bounds ? {
      x: bounds.minX, y: bounds.minY, width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY,
    } : undefined);
  }, [canvasRef, freeCards, measure]);
  const { dragState, recentBoardDrop, onDragStart } = useCardDrag();
  const groups = useCardLayers(canvasRef, freeCards, dragState.draggingIds.length > 0);
  const [openCover, setOpenCover] = useState<string | null>(null);
  const menuCover = menu?.cardId && groups.has(menu.cardId) ? menu.cardId : null;
  if (openCover && (drawMode || !groups.has(openCover))) setOpenCover(null);
  function openContextMenu(event: MouseEvent<HTMLDivElement>) {
    const root = canvasRef.current;
    const target = event.target;
    if (!root || !(target instanceof Element) || !root.contains(target)) return;
    if (target.closest('input, textarea, [contenteditable="true"], [data-canvas-overlay]')) return;
    event.preventDefault();
    const cardId = target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null;
    if (cardId) {
      const state = useWorkspaceStore.getState();
      if (state.cards[cardId] && !state.selectedCardIds.includes(cardId)) state.selectCards([cardId]);
    }
    setMenu({ x: event.clientX, y: event.clientY, world: canvasPoint(root, event.clientX, event.clientY), cardId });
  }
  function renderCard(card: Card): ReactNode {
    const frame = { onDragStart, dragging: dragState.draggingIds.includes(card.id) };
    switch (card.type) {
      case 'column': return <ColumnCard key={card.id} column={card} renderChildCard={renderCard} onDragStart={onDragStart}
        draggingCardId={dragState.draggingIds[0]} activeInsertIndex={dragState.activeColumnDrop?.columnId === card.id ? dragState.activeColumnDrop.insertIndex : null} />;
      case 'board': return <BoardCard key={card.id} card={card} onDragStart={onDragStart}
        dropActive={dragState.activeBoardDrop?.cardId === card.id}
        dropCount={dragState.draggingIds.length}
        dropAccepted={recentBoardDrop?.cardId === card.id ? { count: recentBoardDrop.count, seq: recentBoardDrop.seq } : null} />;
      case 'note': return <NoteCard key={card.id} card={card} {...frame} />;
      case 'link': return <LinkCard key={card.id} card={card} {...frame} />;
      case 'todo': return <TodoCard key={card.id} card={card} {...frame} />;
      case 'image': return <ImageCard key={card.id} card={card} {...frame} />;
      case 'table': return <TableCard key={card.id} card={card} {...frame} />;
      case 'document': return <DocumentCard key={card.id} card={card} {...frame} />;
      case 'heading': return <HeadingCard key={card.id} card={card} {...frame} />;
      case 'color': return <ColorCard key={card.id} card={card} {...frame} />;
      case 'media': return <MediaCard key={card.id} card={card} {...frame} />;
      case 'sketch': return <SketchCard key={card.id} card={card} {...frame} />;
    }
  }
  return <main className="flex h-dvh min-w-0 flex-col overflow-hidden text-ui">
    <TopBar canvasRef={canvasRef} onOpenSearch={onOpenSearch} onOpenBackup={onOpenBackup} />
    <div className={'flex min-h-0 flex-1 ' +
      (multiSelected ? '[&_[data-card-type="column"]:not(:hover)>div>[data-card-toolbar]]:opacity-0 [&_[data-card-type="column"]:not(:hover)>div>[data-card-toolbar]]:pointer-events-none [&_[data-card-type="board"]:not(:hover)>[data-card-toolbar]]:opacity-0 [&_[data-card-type="board"]:not(:hover)>[data-card-toolbar]]:pointer-events-none ' : '') +
      (dragState.overTrash ? '[&_[data-trash-zone]]:bg-(--bg-hover) [&_[data-trash-zone]]:text-(--accent-danger)' : '')}
      onContextMenu={openContextMenu}>
      <LeftToolRail canvasRef={canvasRef} onOpenTrash={onOpenTrash} drawMode={drawMode} onToggleDraw={toggleDraw} />
      <FitToContentContext.Provider value={fitToContent}>
        <DotGridCanvas drawMode={drawMode} canvasRef={canvasRef} onOpenSearch={onOpenSearch} onOpenUnsorted={onOpenUnsorted}
          overlay={<>
            {!drawMode && groups.size > 0 && <CoveredCards canvasRef={canvasRef} groups={groups}
              openId={openCover} setOpenId={setOpenCover} />}
            <AlignmentBar freeCards={freeCards} measure={measure} />
            <Minimap canvasRef={canvasRef} freeCards={freeCards} measure={measure} />
            {welcomeBelongsOnHome(active, freeCards.length) && <WelcomeBanner onOpenBackup={onOpenBackup} />}
            {drawMode && <CanvasDrawOverlay key={active} canvasRef={canvasRef} onExit={exitDraw} />}
          </>}>
          {freeCards.map(renderCard)}
          <LinesLayer />
        </DotGridCanvas>
      </FitToContentContext.Provider>
      {unsortedOpen && onCloseUnsorted && (
        <UnsortedDrawer canvasRef={canvasRef} selectedId={unsortedSelectedId} renderCard={renderCard}
          dropHighlighted={dragState.overUnsorted} onClose={onCloseUnsorted} />
      )}
    </div>
    {menu && <ContextMenu request={menu} onClose={closeMenu} onFitToContent={fitToContent}
      coveredCount={menuCover ? groups.get(menuCover)!.ids.length : 0} onShowCovered={() => setOpenCover(menuCover)} />}
  </main>;
}
