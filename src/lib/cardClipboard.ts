import type { Point } from './geometry';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { BoardId, Card, CardId } from '../types/workspace';

let clipboard: Card[] = [];
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

function isContentCard(card: Card) {
  return card.type !== 'board' && card.type !== 'column';
}

export function subscribeCardClipboard(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function hasCopiedCards() {
  return clipboard.length > 0;
}

export function copyCardsToClipboard(cards: readonly Card[]) {
  clipboard = cards.filter(isContentCard).map(card => structuredClone(card));
  publish();
}

export function getCopiedCards(): Card[] {
  return clipboard.map(card => structuredClone(card));
}

export function clearCardClipboard() {
  if (!clipboard.length) return;
  clipboard = [];
  publish();
}

/** System image files or a single http(s) URL should keep the normal paste path. */
export function osClipboardHasPayload(fileTypes: readonly string[], text: string) {
  if (fileTypes.some(type => type.startsWith('image/'))) return true;
  const trimmed = text.trim();
  if (!/^https?:\/\//i.test(trimmed) || /\s/.test(trimmed)) return false;
  try { return new URL(trimmed).hostname.length > 0; }
  catch { return false; }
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

function cloneFields(card: Card, zIndex: number): Partial<Card> {
  const shared = {
    width: card.width,
    zIndex,
    ...(card.minHeight !== undefined ? { minHeight: card.minHeight } : {}),
    ...(card.tint ? { tint: card.tint } : {}),
    ...(card.topStripColor ? { topStripColor: card.topStripColor } : {}),
    ...(card.labels?.length ? { labels: card.labels.map(label => ({ ...label, id: crypto.randomUUID() })) } : {}),
  };
  switch (card.type) {
    case 'note':
      return { ...shared, html: card.html, ...(card.transparent !== undefined ? { transparent: card.transparent } : {}) } as Partial<Card>;
    case 'link':
      return {
        ...shared, url: card.url, title: card.title, hostname: card.hostname, faviconUrl: card.faviconUrl,
        ...(card.description !== undefined ? { description: card.description } : {}),
      } as Partial<Card>;
    case 'todo':
      return {
        ...shared, title: card.title,
        items: card.items.map(item => ({ ...item, id: crypto.randomUUID() })),
      } as Partial<Card>;
    case 'image':
      return {
        ...shared, assetId: card.assetId, caption: card.caption,
        naturalWidth: card.naturalWidth, naturalHeight: card.naturalHeight,
        ...(card.annotations?.length ? { annotations: card.annotations.map(s => ({ ...s, id: crypto.randomUUID(), points: s.points.map(p => ({ ...p })) })) } : {}),
      } as Partial<Card>;
    case 'table':
      return {
        ...shared, headers: [...card.headers],
        rows: card.rows.map(row => row.map(cell => ({ ...cell }))),
        ...(card.columnWidths ? { columnWidths: [...card.columnWidths] } : {}),
      } as Partial<Card>;
    case 'document':
      return {
        ...shared, title: card.title, body: card.body, viewMode: card.viewMode,
        ...(card.caption !== undefined ? { caption: card.caption } : {}),
      } as Partial<Card>;
    case 'heading':
      return { ...shared, text: card.text, level: card.level, align: card.align } as Partial<Card>;
    case 'color':
      return { ...shared, hex: card.hex, name: card.name } as Partial<Card>;
    case 'media':
      return {
        ...shared, mediaKind: card.mediaKind, url: card.url, title: card.title,
        ...(card.assetId !== undefined ? { assetId: card.assetId } : {}),
        ...(card.caption !== undefined ? { caption: card.caption } : {}),
      } as Partial<Card>;
    case 'sketch':
      return {
        ...shared,
        strokes: card.strokes.map(s => ({ ...s, id: crypto.randomUUID(), points: s.points.map(p => ({ ...p })) })),
        ...(card.caption !== undefined ? { caption: card.caption } : {}),
        ...(card.transparent !== undefined ? { transparent: card.transparent } : {}),
      } as Partial<Card>;
    default:
      return shared;
  }
}

export function pasteCardsToBoard(targetBoardId: BoardId, anchorWorldPoint?: Point): CardId[] {
  const sources = getCopiedCards().filter(isContentCard);
  const state = useWorkspaceStore.getState();
  if (!sources.length || (targetBoardId !== 'unsorted' && !state.boards[targetBoardId])) return [];
  const delta = shiftFor(sources, targetBoardId, anchorWorldPoint);
  let zIndex = Object.values(state.cards).reduce((highest, card) => Math.max(highest, card.zIndex), 0);
  const created: CardId[] = [];
  for (const source of sources) {
    created.push(state.createCard(source.type, {
      boardId: targetBoardId,
      columnId: null,
      x: source.x + delta.x,
      y: source.y + delta.y,
      initialData: cloneFields(source, ++zIndex),
    }));
  }
  useWorkspaceStore.getState().selectCards(created);
  return created;
}
