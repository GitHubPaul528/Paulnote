import { screenToWorld, type Point, type Rect } from './geometry';
import { computeContentBounds, type CardRect } from './layout';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { BoardId, Card, CardId } from '../types/workspace';
import { captureSelection, type CardSelection } from './cardCopies';

let clipboard: (CardSelection & { rects: CardRect[] }) | undefined;
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

export function subscribeCardClipboard(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function hasCopiedCards() {
  return !!clipboard?.roots.length;
}

export function copyCardsToClipboard(cards: readonly Card[]) {
  const selection = captureSelection(cards, useWorkspaceStore.getState());
  // Capture the rendered heights before navigation unmounts the source board.
  const rects = selection.roots.map(card => {
    const node = typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('[data-card-id="' + CSS.escape(card.id) + '"]') : null;
    return { id: card.id, x: card.x, y: card.y, width: card.width,
      height: node?.offsetHeight || card.minHeight || 0 };
  });
  clipboard = { ...selection, rects };
  publish();
}

export function getCopiedCards(): Card[] {
  return structuredClone(clipboard?.roots ?? []);
}

export function clearCardClipboard() {
  if (!clipboard) return;
  clipboard = undefined;
  publish();
}

// A restored workspace may use the same asset IDs for different files.
useWorkspaceStore.subscribe((state, previous) => {
  if (state.cards !== previous.cards && state.saveStatus === 'saved') clearCardClipboard();
});

/** System image files or a single http(s) URL should keep the normal paste path. */
export function osClipboardHasPayload(fileTypes: readonly string[], text: string) {
  if (fileTypes.some(type => type.startsWith('image/'))) return true;
  const trimmed = text.trim();
  if (!/^https?:\/\//i.test(trimmed) || /\s/.test(trimmed)) return false;
  try { return new URL(trimmed).hostname.length > 0; }
  catch { return false; }
}

export function visiblePasteOffset(rects: readonly CardRect[], view: Rect, anchor?: Point): Point {
  const bounds = computeContentBounds(rects);
  if (!bounds) return { x: 0, y: 0 };
  // When the selection cannot fit, keep the first card's top-left visible.
  const width = bounds.maxX - bounds.minX, height = bounds.maxY - bounds.minY;
  const group = width > view.width || height > view.height
    ? rects[0] : { x: bounds.minX, y: bounds.minY, width, height };
  function position(start: number, span: number, size: number, click?: number) {
    const desired = click ?? start + (span - size) / 2;
    return Math.max(start, Math.min(desired, start + span - size));
  }
  return {
    x: position(view.x, view.width, group.width, anchor?.x) - group.x,
    y: position(view.y, view.height, group.height, anchor?.y) - group.y,
  };
}

function shiftFor(cards: readonly Card[], targetBoardId: BoardId, anchor?: Point): Point {
  if (anchor) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const card of cards) {
      minX = Math.min(minX, card.x);
      minY = Math.min(minY, card.y);
      maxX = Math.max(maxX, card.x);
      maxY = Math.max(maxY, card.y);
    }
    return { x: anchor.x - (minX + maxX) / 2, y: anchor.y - (minY + maxY) / 2 };
  }
  if (cards.every(card => card.boardId === targetBoardId)) return { x: 24, y: 24 };
  return { x: 0, y: 0 };
}

export function pasteCardsToBoard(targetBoardId: BoardId, anchorWorldPoint?: Point): CardId[] {
  if (!clipboard?.roots.length) return [];
  const state = useWorkspaceStore.getState();
  const canvas = typeof document !== 'undefined' && targetBoardId === state.activeBoardId
    ? document.querySelector<HTMLElement>('[data-canvas-root="true"]') : null;
  let delta: Point;
  if (canvas && canvas.clientWidth && canvas.clientHeight) {
    const viewport = state.boards[targetBoardId].viewport;
    const margin = Math.min(32, canvas.clientWidth / 4, canvas.clientHeight / 4);
    delta = visiblePasteOffset(clipboard.rects, {
      ...screenToWorld(margin, margin, viewport),
      width: (canvas.clientWidth - 2 * margin) / viewport.zoom,
      height: (canvas.clientHeight - 2 * margin) / viewport.zoom,
    }, anchorWorldPoint);
  } else {
    delta = shiftFor(clipboard.roots, targetBoardId, anchorWorldPoint);
  }
  return state.pasteCardSelection(clipboard, targetBoardId, delta);
}
