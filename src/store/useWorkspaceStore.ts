import type { ScenePlan } from '../lib/boardSnapshot';
import { placeBoardEntry, type SceneCanvas } from '../lib/boardScenePlacement';
import { checkGraph } from '../lib/boardScenes';
import { defaultSample } from '../lib/palette';
import { create } from 'zustand';
import type {
  Board, BoardId, Card, CardId, CardTransactionOp, CardTransactionOptions, CardTransactionResult, CardType,
  ConnectorLine, LineId, LineStyle, TrashEntry, Viewport, WorkspaceSnapshot, StoredAsset,
} from '../types/workspace';
import { createBoard, createSeed } from './seed';
import { createStarterShowcase } from './starterBoard';
import { clampZoom, snapToGrid, type Point } from '../lib/geometry';
import { resolveMediaLink } from '../lib/mediaEmbed';
import { canCopyCard, captureSelection, cloneSelection, type CardSelection } from '../lib/cardCopies';
import { separateOverlaps, type CardRect } from '../lib/layout';
import * as db from '../lib/idb';
import * as backup from '../lib/backup';

export interface WorkspaceState {
  // Persisted entities
  boards: Record<BoardId, Board>;
  cards: Record<CardId, Card>;
  lines: Record<LineId, ConnectorLine>;
  trash: TrashEntry[];

  // Ephemeral UI state
  activeBoardId: BoardId;
  selectedCardIds: CardId[];
  selectedLineId: LineId | null;
  connectingFromCardId: CardId | null; // Active when drawing a new arrow
  layoutVersion: number;               // Bumped to trigger SVG line re-anchor
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  hydrated: boolean;

  // Navigation & Viewport
  navigateToBoard: (boardId: BoardId) => void;
  setViewport: (boardId: BoardId, viewport: Viewport) => void;

  commitBoardScene: (plan: ScenePlan, measure?: () => SceneCanvas) => Promise<{ok:true; boardId:string} | {ok:false; error:string}>;

  // Card CRUD & Spatial Ops
  createCard: (type: CardType, opts: { boardId?: BoardId; columnId?: CardId | null; x?: number; y?: number; initialData?: Partial<Card> }) => CardId;
  updateCard: (cardId: CardId, patch: Partial<Card>, recordHistory?: boolean) => void;
  commitCardTransaction: (ops: readonly CardTransactionOp[], options?: CardTransactionOptions) => CardTransactionResult;
  hasAssetReference: (assetId: string) => boolean;
  applyPastedMediaTitle: (id: CardId, sourceUrl: string, title: string) => void;
  moveCards: (updates: Array<{ id: CardId; x: number; y: number }>, recordHistory?: boolean, raise?: boolean) => void;
  resolveCardOverlaps: (rects: readonly CardRect[]) => void;
  moveCardToColumn: (cardId: CardId, columnId: CardId, insertIndex: number) => void;
  detachCardFromColumn: (cardId: CardId, worldX: number, worldY: number) => void;
  moveCardsToBoard: (cardIds: CardId[], targetBoardId: BoardId) => boolean;
  deleteCards: (cardIds: CardId[]) => void;
  moveCardsToTrash: (cardIds: CardId[]) => void;
  restoreFromTrash: (entryId: string) => void;
  permanentlyDeleteTrash: (entryId: string) => void;
  emptyTrash: () => void;
  pasteCardSelection: (selection: CardSelection, boardId: BoardId, offset: Point) => CardId[];
  duplicateCards: (cardIds: CardId[]) => CardId[];
  bringToFront: (cardId: CardId) => void;
  sendToBack: (cardId: CardId) => void;

  // Board & Column Ops
  updateBoard: (boardId: BoardId, patch: Partial<Pick<Board, 'title' | 'icon' | 'iconColor'>>) => void;
  toggleColumnCollapse: (columnId: CardId) => void;

  // Line Ops
  startConnecting: (fromCardId: CardId | null) => void;
  createLine: (fromCardId: CardId, toCardId: CardId, style?: LineStyle) => LineId | null;
  updateLine: (lineId: LineId, patch: Partial<Pick<ConnectorLine, 'fromCardId' | 'toCardId' | 'style' | 'startMarker' | 'endMarker' | 'color' | 'dashed' | 'strokeWidth' | 'label' | 'curveOffset' | 'startAnchor' | 'endAnchor'>>) => void;
  deleteLine: (lineId: LineId) => void;

  // Selection & History
  selectCards: (cardIds: CardId[]) => void;
  selectLine: (lineId: LineId | null) => void;
  clearSelection: () => void;
  bumpLayoutVersion: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Persistence & Backup
  hydrateFromIDB: () => Promise<void>;
  exportBackupJSON: () => Promise<string>;
  importBackupJSON: (jsonText: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

type Entities = Pick<WorkspaceState, 'boards' | 'cards' | 'lines'> & { trash?: TrashEntry[] };
type HistoryFrame = Entities & { sceneNavigation?: { parent:string; child:string } };
type Cards = Entities['cards'];

function entities(state: Entities): Required<Entities> {
  return { boards: state.boards, cards: state.cards, lines: state.lines, trash: state.trash ?? [] };
}

function summarizeCard(card: Card, boards: Record<BoardId, Board>): string {
  switch (card.type) {
    case 'board': return boards[card.targetBoardId]?.title || '子看板';
    case 'column': return card.title || '分栏';
    case 'link': return card.title || card.hostname || '链接';
    case 'todo': return card.title || card.items[0]?.text || '待办清单';
    case 'image': return card.title || card.caption || '图片';
    case 'table': return card.headers.filter(Boolean).join(' / ') || '表格';
    case 'document': return card.title || '长文档';
    case 'heading': return card.text || '标题';
    case 'color': return card.name || card.hex || '色卡';
    case 'media': return card.title || (card.mediaKind === 'video' ? '视频' : '音频');
    case 'sketch': return card.caption || '手绘草图';
    case 'note': {
      const text = card.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return text.slice(0, 36) || '笔记';
    }
  }
}

export function normalizeURL(raw: string) {
  const input = raw.trim();
  if (!input) return { url: '', hostname: '' };
  try {
    const url = /^\w[\w+.-]*:\/\//.test(input) ? input : 'https://' + input;
    return { url, hostname: new URL(url).hostname };
  } catch {
    return { url: input, hostname: input };
  }
}

function counts(children: Card[]) {
  const boards = children.filter(card => card.type === 'board').length;
  return { boards, cards: children.length - boards };
}

export function getBoardCounts(boardId: BoardId, cards: Cards = useWorkspaceStore.getState().cards) {
  return counts(Object.values(cards).filter(card => card.boardId === boardId));
}

export function getColumnCounts(columnId: CardId, cards: Cards = useWorkspaceStore.getState().cards) {
  return counts(Object.values(cards).filter(card => card.columnId === columnId));
}

export function formatCounts({ boards, cards }: { boards: number; cards: number }) {
  const parts = [];
  if (boards) parts.push(boards + (boards === 1 ? ' board' : ' boards'));
  if (cards || !boards) parts.push(cards + (cards === 1 ? ' card' : ' cards'));
  return parts.join(', ');
}

function columnChildren(cards: Cards, columnId: CardId) {
  return Object.values(cards).filter(card => card.columnId === columnId).sort((a, b) => a.order - b.order);
}

function reorder(cards: Cards, children: Card[]) {
  children.forEach((card, order) => {
    if (card.order !== order) cards[card.id] = { ...card, order, updatedAt: Date.now() };
  });
}

function placeCard(cards: Cards, card: Card, previous: Card | undefined, index: number) {
  cards[card.id] = card;
  if (previous?.columnId && previous.columnId !== card.columnId) {
    reorder(cards, columnChildren(cards, previous.columnId));
  }
  if (card.columnId) {
    const siblings = columnChildren(cards, card.columnId).filter(child => child.id !== card.id);
    siblings.splice(Math.max(0, index), 0, card);
    reorder(cards, siblings);
  }
}

function accepts(state: Entities, type: CardType, boardId: BoardId, columnId: CardId | null) {
  if (boardId !== 'unsorted' && !Object.hasOwn(state.boards, boardId)) return false;
  if (columnId === null) return true;
  const column = state.cards[columnId];
  return type !== 'column' && column?.type === 'column' && column.boardId === boardId;
}

function defaults(type: CardType) {
  switch (type) {
    case 'note': return { html: '' };
    case 'link': return { url: '', hostname: '', faviconUrl: null, title: '' };
    case 'todo': return { title: '', items: [] };
    case 'table': return {
      width: 324,
      headers: ['', '', ''],
      rows: [
        [{ text: '' }, { text: '' }, { text: '' }],
        [{ text: '' }, { text: '' }, { text: '' }],
        [{ text: '' }, { text: '' }, { text: '' }],
      ],
    };
    case 'board': return { targetBoardId: crypto.randomUUID() };
    case 'column': return { title: 'Column', collapsed: false };
    case 'image': return { caption: '', naturalWidth: 0, naturalHeight: 0 };
    case 'document': return { title: '未命名文档', body: '', viewMode: 'card' as const };
    case 'heading': return { text: '', level: 1 as const, align: 'left' as const };
    case 'color': return { ...defaultSample };
    case 'media': return { mediaKind: 'audio' as const, url: '', title: '' };
    case 'sketch': return { strokes: [] };
  }
}

function normalizeCard(card: Card): Card {
  if (card.type === 'link') return { ...card, ...normalizeURL(card.url) };
  if (card.type === 'note') return { ...card, html: backup.sanitizeNote(card.html) };
  return card;
}

// Validate detached cards before committing a whole import as one history entry.
export function prepareCard(type: CardType, boardId: BoardId, columnId: CardId | null, data: Partial<Card>, zIndex: number) {
  const now = Date.now();
  const initial = defaults(type);
  return normalizeCard(backup.cardSchema.parse({ width: 240, ...initial, zIndex, order: 0, x: 0, y: 0,
    ...data, type, id: crypto.randomUUID(), boardId, columnId,
    ...(type === 'board' ? initial : {}), createdAt: now, updatedAt: now }));
}

function reachableParent(boards: Entities['boards'], boardId: BoardId, child: BoardId) {
  let next: string | null = boardId;
  while (next) {
    if (next === child) return false;
    next = boards[next]?.parentId ?? null;
  }
  return true;
}

// Moving a Column between the drawer and a board carries its children. Only lines
// whose endpoints still share a board survive, and nested board ancestry follows.
function transfer(state: Entities, card: Card, previous: Card, index: number): Entities | null {
  const cards = { ...state.cards };
  placeCard(cards, card, previous, index);
  if (card.boardId === previous.boardId) return { ...entities(state), cards };
  const boards = { ...state.boards };
  const lines = { ...state.lines };
  const children = card.type === 'column' ? columnChildren(cards, card.id) : [];
  for (const child of [card, ...children]) {
    cards[child.id] = { ...cards[child.id], boardId: card.boardId, updatedAt: Date.now() };
    if (child.type === 'board') {
      if (!reachableParent(boards, card.boardId, child.targetBoardId)) return null;
      boards[child.targetBoardId] = { ...boards[child.targetBoardId], parentId: card.boardId, updatedAt: Date.now() };
    }
  }
  for (const line of Object.values(lines)) {
    const owner = cards[line.fromCardId].boardId;
    if (owner !== cards[line.toCardId].boardId) delete lines[line.id];
    else if (owner !== line.boardId) lines[line.id] = { ...line, boardId: owner, updatedAt: Date.now() };
  }
  return { boards, cards, lines };
}

function cascade(state: Entities, ids: CardId[]): Entities {
  const cards = { ...state.cards };
  const boards = { ...state.boards };
  const lines = { ...state.lines };
  const touched = new Set<string>();
  const queue = [...ids];
  while (queue.length) {
    const id = queue.pop()!;
    const card = cards[id];
    if (!card) continue;
    delete cards[id];
    if (card.columnId) touched.add(card.columnId);
    if (card.type === 'column') {
      for (const child of columnChildren(cards, id)) queue.push(child.id);
    }
    if (card.type === 'board') {
      delete boards[card.targetBoardId];
      for (const child of Object.values(cards)) {
        if (child.boardId === card.targetBoardId) queue.push(child.id);
      }
    }
  }
  for (const id of touched) reorder(cards, columnChildren(cards, id));
  for (const line of Object.values(lines)) {
    if (!cards[line.fromCardId] || !cards[line.toCardId]) delete lines[line.id];
  }
  return { boards, cards, lines };
}

export function createWorkspaceStore(seedFactory: () => WorkspaceSnapshot = createSeed) {
  return create<WorkspaceState>((set, get) => {
    const past: HistoryFrame[] = [];
    const future: HistoryFrame[] = [];
    let group: string | undefined;
    let hydration: Promise<void> | undefined;
    let replacing = false;
    let revision = 0;
    let persisted = 0;
    let pendingRemovals = new Set<string>();
    const archived = new Map<string, StoredAsset>();

    const autosave = db.createAutosave(async () => {
      if (persisted === revision) return;
      const version = revision;
      const snapshot: WorkspaceSnapshot = { ...entities(get()), schemaVersion: 1, updatedAt: Date.now() };
      const removals = pendingRemovals;
      pendingRemovals = new Set();
      try {
        await db.persistSnapshot(snapshot, removals, archived);
      } catch (error) {
        for (const id of removals) pendingRemovals.add(id);
        throw error;
      }
      persisted = version;
      if (archived.size) {
        const needed = new Set<string>();
        for (const frame of [...past, ...future, get()]) {
          for (const id of db.referencedAssets(frame)) needed.add(id);
        }
        for (const id of archived.keys()) if (!needed.has(id)) archived.delete(id);
      }
      if (version === revision) set({ saveStatus: 'saved' });
    }, () => set({ saveStatus: 'error' }));

    function remember(frame: HistoryFrame) {
      past.push(frame);
      if (past.length > 50) past.shift();
    }

    function apply(next: Entities, destination?: string) {
      const state = get();
      const nextTrash = next.trash ?? state.trash;
      const fullNext = { boards: next.boards, cards: next.cards, lines: next.lines, trash: nextTrash };
      if (state.cards !== next.cards || state.boards !== next.boards || state.trash !== nextTrash) {
        const live = db.referencedAssets(fullNext);
        for (const id of db.referencedAssets(state)) if (!live.has(id)) pendingRemovals.add(id);
      }
      revision++;
      set({ ...fullNext, layoutVersion: state.layoutVersion + 1, saveStatus: 'saving',
        activeBoardId: destination ?? (next.boards[state.activeBoardId] ? state.activeBoardId : 'home'),
        selectedCardIds: state.selectedCardIds.filter(id => next.cards[id]),
        selectedLineId: state.selectedLineId && next.lines[state.selectedLineId] ? state.selectedLineId : null,
        connectingFromCardId: state.connectingFromCardId && next.cards[state.connectingFromCardId] ? state.connectingFromCardId : null });
      autosave.schedule();
    }

    function editable() { return get().hydrated && !replacing; }

    // Preview edits with recordHistory=false share their original frame with the final committed edit.
    function change(next: Entities, key = '', record = true) {
      if (!editable()) return;
      if (group === undefined || group !== key) remember(entities(get()));
      group = record ? undefined : key;
      future.length = 0;
      apply(next);
    }

function positionLockedChange(old: Card, patch: Partial<Card>) {
  if (!old.lockedPosition || patch.lockedPosition === false) return false;
  return (patch.x !== undefined && patch.x !== old.x)
    || (patch.y !== undefined && patch.y !== old.y)
    || (patch.boardId !== undefined && patch.boardId !== old.boardId)
    || (patch.columnId !== undefined && patch.columnId !== old.columnId)
    || (patch.order !== undefined && patch.order !== old.order);
}

function sizeLockedChange(old: Card, patch: Partial<Card>) {
  if (!old.lockedSize || patch.lockedSize === false) return false;
  return (patch.width !== undefined && patch.width !== old.width)
    || (patch.minHeight !== undefined && patch.minHeight !== old.minHeight);
}

function buildTrashEntry(state: Entities, after: Entities, validIds: CardId[]): TrashEntry {
  const removedCards: Record<CardId, Card> = {};
  const removedBoards: Record<BoardId, Board> = {};
  const removedLines: Record<LineId, ConnectorLine> = {};
  for (const [id, card] of Object.entries(state.cards)) if (!after.cards[id]) removedCards[id] = card;
  for (const [id, board] of Object.entries(state.boards)) if (!after.boards[id]) removedBoards[id] = board;
  for (const [id, line] of Object.entries(state.lines)) if (!after.lines[id]) removedLines[id] = line;
  const first = state.cards[validIds[0]];
  const originBoardId = first.boardId;
  const originBoardTitle = originBoardId === 'unsorted' ? '未整理' : (state.boards[originBoardId]?.title ?? '首页');
  const summary = validIds.length === 1
    ? summarizeCard(first, state.boards)
    : `${summarizeCard(first, state.boards)} 等 ${validIds.length} 项`;
  return {
    id: crypto.randomUUID(),
    deletedAt: Date.now(),
    originBoardId,
    originBoardTitle,
    summary,
    rootCardIds: validIds,
    boards: removedBoards,
    cards: removedCards,
    lines: removedLines,
  };
}

    function updateCard(id: CardId, patch: Partial<Card>, record = true) {
      const state = get();
      const old = state.cards[id];
      if (!old || (patch.type && old.type !== patch.type)) return;
      if (positionLockedChange(old, patch) || sizeLockedChange(old, patch)) return;
      const boardId = patch.boardId ?? old.boardId;
      const columnId = patch.columnId === undefined ? old.columnId : patch.columnId;
      if (!accepts(state, old.type, boardId, columnId)) return;
      const data = { ...old, ...patch, id, boardId, columnId, createdAt: old.createdAt, updatedAt: Date.now() };
      if (old.type === 'board') Object.assign(data, { targetBoardId: old.targetBoardId });
      const parsed = backup.cardSchema.safeParse(data);
      if (!parsed.success) return;
      const card = normalizeCard(parsed.data);
      const index = patch.order ?? (old.columnId === columnId ? old.order : Infinity);
      const next = transfer(state, card, old, index);
      if (next) change(next, 'edit:' + id, record);
    }

    function commitCardTransaction(ops: readonly CardTransactionOp[], options?: CardTransactionOptions): CardTransactionResult {
      if (!editable()) {
        return { ok: false, error: 'WORKSPACE_UNAVAILABLE', failedIndex: -1, message: 'Workspace unavailable' };
      }
      if (!ops.length) {
        return { ok: false, error: 'EMPTY_TRANSACTION', failedIndex: -1, message: 'Transaction has no operations' };
      }
      const initial = get();
      let working: Required<Entities> = {
        boards: { ...initial.boards },
        cards: { ...initial.cards },
        lines: { ...initial.lines },
        trash: [...initial.trash],
      };
      const createdCardIds: CardId[] = [];
      const createdLineIds: LineId[] = [];
      const affected = new Set<CardId>();

      for (let i = 0; i < ops.length; i += 1) {
        const op = ops[i];
        switch (op.op) {
          case 'create': {
            const data = op.initialData;
            const boardId = op.boardId ?? data?.boardId ?? initial.activeBoardId;
            const columnId = op.columnId === undefined ? data?.columnId ?? null : op.columnId;
            if (!accepts(working, op.cardType, boardId, columnId)) {
              return { ok: false, error: 'INVALID_PARENT', failedIndex: i, message: 'Invalid card parent' };
            }
            const cardId = op.id ?? crypto.randomUUID();
            if (!cardId || cardId in Object.prototype || cardId === 'prototype' || Object.hasOwn(working.cards, cardId)) {
              return { ok: false, error: 'INVALID_CARD', failedIndex: i, message: 'Invalid or duplicate card id' };
            }
            const highest = Object.values(working.cards).reduce(
              (z, other) => other.boardId === boardId ? Math.max(z, other.zIndex) : z,
              0,
            );
            const now = Date.now();
            const init = defaults(op.cardType);
            const candidate = {
              width: 240,
              ...init,
              zIndex: highest + 1,
              order: 0,
              x: op.x ?? data?.x ?? 0,
              y: op.y ?? data?.y ?? 0,
              ...data,
              type: op.cardType,
              id: cardId,
              boardId,
              columnId,
              ...(op.cardType === 'board' ? init : {}),
              createdAt: now,
              updatedAt: now,
            };
            const parsed = backup.cardSchema.safeParse(candidate);
            if (!parsed.success) {
              return { ok: false, error: 'INVALID_CARD', failedIndex: i, message: 'Card schema validation failed' };
            }
            const card = normalizeCard(parsed.data);
            const boards = card.type === 'board'
              ? { ...working.boards, [card.targetBoardId]: createBoard(card.targetBoardId, boardId, 'Untitled board') }
              : working.boards;
            const cards = { ...working.cards };
            placeCard(cards, card, undefined, data?.order ?? Infinity);
            working = { ...working, boards, cards };
            createdCardIds.push(card.id);
            affected.add(card.id);
            break;
          }
          case 'update': {
            const old = working.cards[op.cardId];
            if (!old) {
              return { ok: false, error: 'CARD_NOT_FOUND', failedIndex: i, message: 'Card not found: ' + op.cardId };
            }
            if (op.patch.type && op.patch.type !== old.type) {
              return { ok: false, error: 'TYPE_MISMATCH', failedIndex: i, message: 'Card type cannot be changed via update' };
            }
            if (positionLockedChange(old, op.patch) || sizeLockedChange(old, op.patch)) {
              return { ok: false, error: 'CARD_LOCKED', failedIndex: i, message: 'Card position or size is locked' };
            }
            const boardId = op.patch.boardId ?? old.boardId;
            const columnId = op.patch.columnId === undefined ? old.columnId : op.patch.columnId;
            if (!accepts(working, old.type, boardId, columnId)) {
              return { ok: false, error: 'INVALID_PARENT', failedIndex: i, message: 'Invalid card parent' };
            }
            const data = { ...old, ...op.patch, id: op.cardId, boardId, columnId, createdAt: old.createdAt, updatedAt: Date.now() };
            if (old.type === 'board') Object.assign(data, { targetBoardId: old.targetBoardId });
            const parsed = backup.cardSchema.safeParse(data);
            if (!parsed.success) {
              return { ok: false, error: 'INVALID_CARD', failedIndex: i, message: 'Card patch validation failed' };
            }
            const card = normalizeCard(parsed.data);
            const index = op.patch.order ?? (old.columnId === columnId ? old.order : Infinity);
            const next = transfer(working, card, old, index);
            if (!next) {
              return { ok: false, error: 'INVARIANT_VIOLATION', failedIndex: i, message: 'Transfer violated board hierarchy' };
            }
            working = { ...next, trash: working.trash };
            affected.add(op.cardId);
            break;
          }
          case 'replace': {
            const old = working.cards[op.cardId];
            if (!old) {
              return { ok: false, error: 'CARD_NOT_FOUND', failedIndex: i, message: 'Card not found: ' + op.cardId };
            }
            if (op.nextCard.id !== op.cardId) {
              return { ok: false, error: 'INVALID_CARD', failedIndex: i, message: 'Replacement card id mismatch' };
            }
            const containerChange = (old.type === 'board' || old.type === 'column' || op.nextCard.type === 'board' || op.nextCard.type === 'column')
              && old.type !== op.nextCard.type;
            if (containerChange) {
              return { ok: false, error: 'INVARIANT_VIOLATION', failedIndex: i, message: 'Cannot replace container card type in-place' };
            }
            if (positionLockedChange(old, op.nextCard) || sizeLockedChange(old, op.nextCard)) {
              return { ok: false, error: 'CARD_LOCKED', failedIndex: i, message: 'Card position or size is locked' };
            }
            if (!accepts(working, op.nextCard.type, op.nextCard.boardId, op.nextCard.columnId)) {
              return { ok: false, error: 'INVALID_PARENT', failedIndex: i, message: 'Invalid replacement card parent' };
            }
            const candidate = {
              ...op.nextCard,
              id: op.cardId,
              createdAt: old.createdAt,
              updatedAt: Date.now(),
              ...(old.lockedPosition && op.nextCard.lockedPosition === undefined ? { lockedPosition: true } : {}),
              ...(old.lockedSize && op.nextCard.lockedSize === undefined ? { lockedSize: true } : {}),
              ...(old.lockedSize && op.nextCard.lockedSize !== false && op.nextCard.minHeight === undefined && old.minHeight !== undefined
                ? { minHeight: old.minHeight }
                : {}),
              ...(old.type === 'board' ? { targetBoardId: old.targetBoardId } : {}),
            };
            const parsed = backup.cardSchema.safeParse(candidate);
            if (!parsed.success) {
              return { ok: false, error: 'INVALID_CARD', failedIndex: i, message: 'Replacement card validation failed' };
            }
            const card = normalizeCard(parsed.data);
            const index = op.nextCard.order ?? (old.columnId === card.columnId ? old.order : Infinity);
            const next = transfer(working, card, old, index);
            if (!next) {
              return { ok: false, error: 'INVARIANT_VIOLATION', failedIndex: i, message: 'Replacement violated board hierarchy' };
            }
            working = { ...next, trash: working.trash };
            affected.add(op.cardId);
            break;
          }
          case 'delete': {
            const validIds = [...new Set(op.cardIds)];
            if (!validIds.length || validIds.some(id => !Object.hasOwn(working.cards, id))) {
              return { ok: false, error: 'CARD_NOT_FOUND', failedIndex: i, message: 'Card not found for delete' };
            }
            const after = cascade(working, validIds);
            if (op.mode === 'hard') {
              working = { ...after, trash: working.trash };
            } else {
              const entry = buildTrashEntry(working, after, validIds);
              working = { ...after, trash: [entry, ...working.trash].slice(0, 50) };
            }
            for (const id of validIds) affected.add(id);
            break;
          }
          case 'createLine': {
            const from = working.cards[op.fromCardId];
            const to = working.cards[op.toCardId];
            if (!from || !to || from === to || from.boardId !== to.boardId) {
              return { ok: false, error: 'INVALID_LINE', failedIndex: i, message: 'Invalid line endpoints' };
            }
            const now = Date.now();
            const lineId = crypto.randomUUID();
            const parsed = backup.lineSchema.safeParse({
              endMarker: 'arrow',
              ...op.patch,
              id: lineId,
              boardId: from.boardId,
              fromCardId: op.fromCardId,
              toCardId: op.toCardId,
              style: op.style ?? 'straight',
              createdAt: now,
              updatedAt: now,
            });
            if (!parsed.success) {
              return { ok: false, error: 'INVALID_LINE', failedIndex: i, message: 'Line schema validation failed' };
            }
            working = { ...working, lines: { ...working.lines, [lineId]: parsed.data } };
            createdLineIds.push(lineId);
            break;
          }
          case 'updateLine': {
            const old = working.lines[op.lineId];
            if (!old) {
              return { ok: false, error: 'LINE_NOT_FOUND', failedIndex: i, message: 'Line not found: ' + op.lineId };
            }
            const fromCardId = op.patch.fromCardId ?? old.fromCardId;
            const toCardId = op.patch.toCardId ?? old.toCardId;
            const from = working.cards[fromCardId];
            const to = working.cards[toCardId];
            if (!from || !to || fromCardId === toCardId || from.boardId !== old.boardId || to.boardId !== old.boardId) {
              return { ok: false, error: 'INVALID_LINE', failedIndex: i, message: 'Invalid line endpoints' };
            }
            const parsed = backup.lineSchema.safeParse({
              ...old,
              ...op.patch,
              id: op.lineId,
              boardId: old.boardId,
              fromCardId,
              toCardId,
              createdAt: old.createdAt,
              updatedAt: Date.now(),
            });
            if (!parsed.success) {
              return { ok: false, error: 'INVALID_LINE', failedIndex: i, message: 'Line patch validation failed' };
            }
            working = { ...working, lines: { ...working.lines, [op.lineId]: parsed.data } };
            break;
          }
          case 'deleteLine': {
            if (!Object.hasOwn(working.lines, op.lineId)) {
              return { ok: false, error: 'LINE_NOT_FOUND', failedIndex: i, message: 'Line not found: ' + op.lineId };
            }
            const lines = { ...working.lines };
            delete lines[op.lineId];
            working = { ...working, lines };
            break;
          }
        }
      }

      change(working, options?.historyKey ?? '', options?.recordHistory ?? true);
      if (options?.selectCardIds !== undefined) {
        const nextState = get();
        const candidateIds = options.selectCardIds === 'created'
          ? createdCardIds.filter(id => nextState.cards[id]?.boardId === nextState.activeBoardId)
          : options.selectCardIds.filter(id => Object.hasOwn(nextState.cards, id));
        if (options.selectCardIds !== 'created' || candidateIds.length) {
          set({ selectedCardIds: [...new Set(candidateIds)], selectedLineId: null });
        }
      }
      return { ok: true, createdCardIds, createdLineIds, affectedCardIds: [...affected] };
    }

    function titledPasteCard(card: Card, sourceUrl: string, title: string): Card | null {
      if ((card.type !== 'media' && card.type !== 'link') || !card.autoTitle) return null;
      if (resolveMediaLink(card.url)?.sourceUrl !== sourceUrl || card.title === title) return null;
      const parsed = backup.cardSchema.safeParse({ ...card, title, updatedAt: Date.now() });
      return parsed.success ? normalizeCard(parsed.data) : null;
    }

    function rewritePastedTitle(cards: Cards, id: CardId, sourceUrl: string, title: string): Cards | null {
      const card = cards[id];
      if (!card) return null;
      const next = titledPasteCard(card, sourceUrl, title);
      return next ? { ...cards, [id]: next } : null;
    }

    // Merge into copies of the live card and of history frames that still wait
    // for an automatic name. Never mutate a snapshot object undo also holds.
    function applyPastedMediaTitle(id: CardId, sourceUrl: string, title: string) {
      if (!editable()) return;
      const clean = title.trim();
      if (!clean) return;
      for (let index = 0; index < past.length; index += 1) {
        const cards = rewritePastedTitle(past[index].cards, id, sourceUrl, clean);
        if (cards) past[index] = { ...past[index], cards };
      }
      for (let index = 0; index < future.length; index += 1) {
        const cards = rewritePastedTitle(future[index].cards, id, sourceUrl, clean);
        if (cards) future[index] = { ...future[index], cards };
      }
      const state = get();
      const cards = rewritePastedTitle(state.cards, id, sourceUrl, clean);
      if (cards) apply({ ...entities(state), cards });
    }

    const emptySelection = { selectedCardIds: [], selectedLineId: null, connectingFromCardId: null };
    return {
      boards: {}, cards: {}, lines: {}, trash: [], activeBoardId: 'home', ...emptySelection,
      hydrated: false, saveStatus: 'idle', layoutVersion: 0,
      async commitBoardScene(input, measure) {
        try {
          const plan = structuredClone(input);
          return await autosave.enqueue(async () => {
            let total = 0;
            for (const asset of plan.assets) {
              total += asset.blob.size;
              if (total > 12000000) throw Error('图片容量超限');
              const header = new Uint8Array(await asset.blob.slice(0, 3).arrayBuffer());
              if (header[0] !== 255 || header[1] !== 216 || header[2] !== 255) throw Error('图片数据损坏');
              if (typeof createImageBitmap === 'function') {
                const bitmap = await createImageBitmap(asset.blob);
                const valid = bitmap.width === asset.width && bitmap.height === asset.height;
                bitmap.close();
                if (!valid) throw Error('图片尺寸不符');
              }
            }
            const state = get();
            const { board, entry, cards, lines, assets } = plan;
            const parent = state.boards[entry.boardId];
            if (!editable() || !parent || board.parentId !== parent.id || entry.type !== 'board'
              || entry.targetBoardId !== board.id || entry.columnId !== null || board.icon.startsWith('asset:')) {
              throw Error('父看板或入口无效');
            }
            backup.boardSchema.parse(board);
            backup.cardSchema.parse(entry);
            checkGraph(board.id, cards.map(c => backup.cardSchema.parse(c)), lines.map(l => backup.lineSchema.parse(l)));
            const used = new Set<string>(['home','unsorted']);
            for (const snapshot of [state, ...state.trash, ...past, ...future]) {
              for (const collection of [snapshot.boards, snapshot.cards, snapshot.lines]) {
                for (const id of Object.keys(collection)) used.add(id);
              }
              for (const card of Object.values(snapshot.cards)) {
                if (card.type === 'todo') for (const item of card.items) used.add(item.id);
              }
            }
            const required = new Set<string>();
            const incoming = [board.id, entry.id, ...lines.map(l => l.id)];
            for (const c of cards) {
              incoming.push(c.id);
              if (c.type === 'todo') incoming.push(...c.items.map(item => item.id));
              if (c.type === 'image' && c.assetId) required.add(c.assetId);
            }
            for (const asset of assets) {
              if (!required.delete(asset.id) || state.hasAssetReference(asset.id) || !asset.blob.size
                || asset.blob.type !== 'image/jpeg' || asset.mimeType !== asset.blob.type
                || !(asset.width > 0 && asset.height > 0)) throw Error('图片资源无效');
              incoming.push(asset.id);
            }
            if (required.size) throw Error('缺失图片资源');
            for (const id of incoming) {
              if (used.has(id)) throw Error('标识冲突');
              used.add(id);
            }
            if (measure && state.activeBoardId !== parent.id) throw Error('父看板已切换');
            const siblings = Object.values(state.cards).filter(c => c.boardId === parent.id && !c.columnId);
            const position = placeBoardEntry(parent.viewport, siblings, measure?.());
            entry.x = position.x;
            entry.y = position.y;
            entry.zIndex = siblings.reduce((z, card) => Math.max(z, card.zIndex), 0) + 1;
            const next = entities(state);
            next.boards = { ...state.boards, [board.id]: board };
            if (position.viewport !== parent.viewport) {
              next.boards[parent.id] = { ...parent, viewport: position.viewport, updatedAt: Date.now() };
            }
            next.cards = { ...state.cards, [entry.id]: entry };
            next.lines = { ...state.lines };
            for (const c of cards) next.cards[c.id] = c;
            for (const l of lines) next.lines[l.id] = l;
            replacing = true;
            try {
              await db.persistSnapshot({ ...next, schemaVersion: 1, updatedAt: Date.now() }, pendingRemovals, archived, assets);
              pendingRemovals.clear();
              persisted = ++revision;
              remember({ ...entities(state), sceneNavigation: { parent: parent.id, child: board.id } });
              future.length = 0;
              group = undefined;
              set({ ...next, ...emptySelection, activeBoardId: board.id, layoutVersion: state.layoutVersion + 1, saveStatus: 'saved' });
              return { ok: true, boardId: board.id } as const;
            } finally { replacing = false; }
          });
        } catch (error) { return { ok: false, error: String(error) }; }
      },
      navigateToBoard(id) {
        if (Object.hasOwn(get().boards, id)) set({ activeBoardId: id, ...emptySelection });
      },
      setViewport(id, viewport) {
        const board = get().boards[id];
        if (!editable() || !board || ![viewport.x, viewport.y, viewport.zoom].every(Number.isFinite)) return;
        const next = { ...board, viewport: { ...viewport, zoom: clampZoom(viewport.zoom) }, updatedAt: Date.now() };
        apply({ ...entities(get()), boards: { ...get().boards, [id]: next } });
      },
      createCard(type, opts) {
        if (!editable()) throw new Error('Workspace unavailable');
        const state = get();
        const data = opts.initialData;
        const boardId = opts.boardId ?? data?.boardId ?? state.activeBoardId;
        const columnId = opts.columnId === undefined ? data?.columnId ?? null : opts.columnId;
        if (!accepts(state, type, boardId, columnId)) throw new Error('Invalid card parent');
        const highest = Object.values(state.cards).reduce((z, other) => other.boardId === boardId ? Math.max(z, other.zIndex) : z, 0);
        const card = prepareCard(type, boardId, columnId, {
          ...data, order: 0, x: opts.x ?? data?.x ?? 0, y: opts.y ?? data?.y ?? 0,
        }, highest + 1);
        const id = card.id;
        const boards = card.type === 'board' ? { ...state.boards,
          [card.targetBoardId]: createBoard(card.targetBoardId, boardId, 'Untitled board') } : state.boards;
        const cards = { ...state.cards };
        placeCard(cards, card, undefined, data?.order ?? Infinity);
        change({ boards, cards, lines: state.lines });
        return id;
      },
      updateCard,
      commitCardTransaction,
      hasAssetReference(assetId) {
        if (archived.has(assetId)) return true;
        if (db.referencedAssets(get()).has(assetId)) return true;
        for (const frame of past) if (db.referencedAssets(frame).has(assetId)) return true;
        for (const frame of future) if (db.referencedAssets(frame).has(assetId)) return true;
        return false;
      },
      applyPastedMediaTitle,
      moveCards(updates, record = true, raise = false) {
        const state = get();
        const cards = { ...state.cards };
        const ids: CardId[] = [];
        const movedSet = new Set<CardId>();
        for (const { id, x, y } of updates) {
          const card = cards[id];
          if (card && !card.lockedPosition && card.columnId === null && Number.isFinite(x) && Number.isFinite(y)) {
            cards[id] = { ...card, x, y, updatedAt: Date.now() };
            ids.push(id);
            movedSet.add(id);
          }
        }
        if (raise && ids.length) {
          const boardId = cards[ids[0]].boardId;
          let highestOther = 0;
          for (const other of Object.values(cards)) {
            if (other.boardId === boardId && !movedSet.has(other.id) && other.zIndex > highestOther) {
              highestOther = other.zIndex;
            }
          }
          const ordered = ids.map(id => cards[id]).sort((a, b) => a.zIndex - b.zIndex);
          if (ordered[0].zIndex <= highestOther) {
            let nextZ = highestOther;
            for (const item of ordered) {
              nextZ += 1;
              cards[item.id] = { ...item, zIndex: nextZ };
            }
          }
        }
        if (ids.length) change({ ...entities(state), cards }, 'move:' + ids.sort().join(','), record);
      },
      resolveCardOverlaps(rects) {
        if (!editable()) return;
        const state = get();
        const updates = separateOverlaps(rects.flatMap(rect => {
          const card = state.cards[rect.id];
          if (!card || card.boardId !== state.activeBoardId || card.columnId !== null ||
              card.x !== rect.x || card.y !== rect.y || !(rect.width > 0 && rect.height > 0)) return [];
          return [{ ...rect, zIndex: card.lockedPosition ? -1_000_000_000 + card.zIndex : card.zIndex }];
        })).filter(({ id }) => !state.cards[id]?.lockedPosition);
        if (!updates.length) return;
        const cards = { ...state.cards };
        for (const { id, x, y } of updates) {
          cards[id] = { ...cards[id], x, y, updatedAt: Date.now() };
        }
        // This completes the current layout, including after redo or import.
        // A separate history entry would make undo restore the overlap.
        apply({ ...entities(state), cards });
      },
      moveCardToColumn(id, columnId, index) {
        const card = get().cards[id];
        if (card && !card.lockedPosition && card.type !== 'column' && get().cards[columnId]?.type === 'column') {
          updateCard(id, { columnId, boardId: get().cards[columnId].boardId, order: Math.max(0, Math.trunc(index)) });
        }
      },
      detachCardFromColumn(id, x, y) {
        const state = get();
        const card = state.cards[id];
        if (!card?.columnId || card.lockedPosition) return;
        const highest = Object.values(state.cards).reduce((z, other) => other.boardId === card.boardId ? Math.max(z, other.zIndex) : z, 0);
        updateCard(id, { columnId: null, x, y, order: 0, zIndex: highest + 1 });
      },
      moveCardsToBoard(cardIds, targetBoardId) {
        if (!editable()) return false;
        const state = get();
        const targetBoard = state.boards[targetBoardId];
        if (!targetBoard) return false;
        const idSet = new Set(cardIds);
        const roots = [...idSet]
          .map(id => state.cards[id])
          .filter((card): card is Card =>
            !!card && !card.lockedPosition && card.boardId !== targetBoardId
            && (card.columnId === null || !idSet.has(card.columnId)),
          );
        if (!roots.length) return false;

        // Prevent moving a board (or a column containing a board) into itself or its descendant.
        for (const root of roots) {
          const members = root.type === 'column' ? [root, ...columnChildren(state.cards, root.id)] : [root];
          for (const member of members) {
            if (member.type === 'board' && !reachableParent(state.boards, targetBoardId, member.targetBoardId)) {
              return false;
            }
          }
        }

        const existing = Object.values(state.cards).filter(c => c.boardId === targetBoardId && c.columnId === null);
        const vp = targetBoard.viewport;
        const defaultAnchor = snapToGrid({ x: (90 - vp.x) / vp.zoom, y: (90 - vp.y) / vp.zoom });
        const ordered = [...roots].sort((a, b) => a.zIndex - b.zIndex);
        const minX = ordered.length === 1 ? ordered[0].x : Math.min(...ordered.map(c => c.x));
        const minY = ordered.length === 1 ? ordered[0].y : Math.min(...ordered.map(c => c.y));
        const groupWidth = Math.max(...ordered.map(c => (c.x - minX) + (c.width || 240)));
        const groupHeight = Math.max(...ordered.map(c => (c.y - minY) + (c.minHeight ?? 140)));

        let anchor = defaultAnchor;
        if (existing.length > 0) {
          const overlapsDefault = existing.some(other => {
            const ow = other.width || 240;
            const oh = other.minHeight ?? 140;
            return defaultAnchor.x < other.x + ow && defaultAnchor.x + groupWidth > other.x
              && defaultAnchor.y < other.y + oh && defaultAnchor.y + groupHeight > other.y;
          });
          if (overlapsDefault) {
            const exMinX = Math.min(...existing.map(c => c.x));
            const exMinY = Math.min(...existing.map(c => c.y));
            const exMaxRight = Math.max(...existing.map(c => c.x + (c.width || 240)));
            const exMaxBottom = Math.max(...existing.map(c => c.y + (c.minHeight ?? 140)));
            anchor = exMaxRight - exMinX < 960
              ? snapToGrid({ x: exMaxRight + 36, y: exMinY })
              : snapToGrid({ x: exMinX, y: exMaxBottom + 36 });
          }
        }

        const now = Date.now();
        const boards = { ...state.boards };
        const cards = { ...state.cards };
        const lines = { ...state.lines };
        const touchedColumns = new Set<CardId>();
        let nextZ = Object.values(cards).reduce(
          (z, other) => other.boardId === targetBoardId ? Math.max(z, other.zIndex) : z,
          0,
        );

        for (const root of ordered) {
          if (root.columnId) touchedColumns.add(root.columnId);
          nextZ += 1;
          const dx = ordered.length === 1 ? 0 : root.x - minX;
          const dy = ordered.length === 1 ? 0 : root.y - minY;
          cards[root.id] = {
            ...root,
            boardId: targetBoardId,
            columnId: null,
            order: 0,
            x: anchor.x + dx,
            y: anchor.y + dy,
            zIndex: nextZ,
            updatedAt: now,
          };
          const children = root.type === 'column' ? columnChildren(cards, root.id) : [];
          for (const child of children) {
            cards[child.id] = { ...cards[child.id], boardId: targetBoardId, updatedAt: now };
          }
          for (const member of [cards[root.id], ...children.map(c => cards[c.id])]) {
            if (member.type === 'board' && boards[member.targetBoardId]) {
              boards[member.targetBoardId] = { ...boards[member.targetBoardId], parentId: targetBoardId, updatedAt: now };
            }
          }
        }

        for (const colId of touchedColumns) reorder(cards, columnChildren(cards, colId));
        for (const line of Object.values(lines)) {
          const owner = cards[line.fromCardId]?.boardId;
          if (!owner || owner !== cards[line.toCardId]?.boardId) delete lines[line.id];
          else if (owner !== line.boardId) lines[line.id] = { ...line, boardId: owner, updatedAt: now };
        }

        change({ boards, cards, lines });
        set({ selectedCardIds: [], selectedLineId: null });
        return true;
      },
      deleteCards(ids) {
        if (ids.some(id => Object.hasOwn(get().cards, id))) change(cascade(get(), ids));
      },
      moveCardsToTrash(ids) {
        const state = get();
        const validIds = [...new Set(ids)].filter(id => Object.hasOwn(state.cards, id));
        if (!editable() || !validIds.length) return;
        const after = cascade(state, validIds);
        const entry = buildTrashEntry(state, after, validIds);
        const trash = [entry, ...state.trash].slice(0, 50);
        change({ ...after, trash });
      },
      restoreFromTrash(entryId) {
        const state = get();
        const entry = state.trash.find(item => item.id === entryId);
        if (!editable() || !entry) return;
        const boards = { ...state.boards, ...entry.boards };
        const cards = { ...state.cards };
        const lines = { ...state.lines };
        const fallbackBoardId = entry.originBoardId === 'unsorted' || boards[entry.originBoardId]
          ? entry.originBoardId : state.activeBoardId;
        const rootSet = new Set(entry.rootCardIds);
        for (const [id, raw] of Object.entries(entry.cards)) {
          if (rootSet.has(id)) {
            const targetBoard = raw.boardId === 'unsorted' || boards[raw.boardId] ? raw.boardId : fallbackBoardId;
            const keepCol = raw.columnId && (cards[raw.columnId]?.type === 'column' && cards[raw.columnId].boardId === targetBoard);
            const restored: Card = keepCol
              ? { ...raw, boardId: targetBoard, updatedAt: Date.now() }
              : { ...raw, boardId: targetBoard, columnId: null, order: 0, updatedAt: Date.now() } as Card;
            placeCard(cards, restored, undefined, Infinity);
            if (restored.type === 'board' && boards[restored.targetBoardId]) {
              boards[restored.targetBoardId] = { ...boards[restored.targetBoardId], parentId: targetBoard, updatedAt: Date.now() };
            }
          } else {
            cards[id] = raw;
          }
        }
        for (const [id, line] of Object.entries(entry.lines)) {
          if (cards[line.fromCardId] && cards[line.toCardId] && cards[line.fromCardId].boardId === cards[line.toCardId].boardId) {
            lines[id] = { ...line, boardId: cards[line.fromCardId].boardId };
          }
        }
        const trash = state.trash.filter(item => item.id !== entryId);
        change({ boards, cards, lines, trash });
      },
      permanentlyDeleteTrash(entryId) {
        const state = get();
        if (!editable() || !state.trash.some(item => item.id === entryId)) return;
        change({ ...entities(state), trash: state.trash.filter(item => item.id !== entryId) });
      },
      emptyTrash() {
        const state = get();
        if (!editable() || !state.trash.length) return;
        change({ ...entities(state), trash: [] });
      },
      bringToFront(id) {
        const card = get().cards[id];
        if (!card) return;
        const highest = Object.values(get().cards).reduce((z, other) => other.boardId === card.boardId ? Math.max(z, other.zIndex) : z, 0);
        updateCard(id, { zIndex: highest + 1 });
      },
      sendToBack(id) {
        const state = get();
        const card = state.cards[id];
        if (!editable() || !card) return;
        const siblings = Object.values(state.cards).filter(other => other.boardId === card.boardId && other.id !== id);
        if (!siblings.length) return;
        const lowestOther = siblings.reduce((z, other) => Math.min(z, other.zIndex), Infinity);
        if (card.zIndex < lowestOther) return;
        const now = Date.now();
        if (lowestOther > 1) {
          updateCard(id, { zIndex: lowestOther - 1 });
          return;
        }
        const shift = 2 - lowestOther;
        const cards = { ...state.cards };
        for (const other of siblings) cards[other.id] = { ...other, zIndex: other.zIndex + shift };
        cards[id] = { ...card, zIndex: 1, updatedAt: now };
        change({ ...entities(state), cards });
      },
      pasteCardSelection(selection, boardId, offset) {
        const state = get();
        if (!editable() || !selection.roots.length || !Number.isFinite(offset.x) || !Number.isFinite(offset.y) ||
            (boardId !== 'unsorted' && !Object.hasOwn(state.boards, boardId))) return [];
        const highest = Object.values(state.cards).reduce((z, card) => Math.max(z, card.zIndex), 0);
        const copies = cloneSelection(selection, boardId, offset, highest);
        const cards = { ...state.cards };
        const boards = { ...state.boards };
        const lines = { ...state.lines };
        for (const board of copies.boards) {
          const parsed = backup.boardSchema.safeParse(board);
          if (!parsed.success) return [];
          boards[parsed.data.id] = parsed.data;
        }
        for (const card of copies.cards) {
          const parsed = backup.cardSchema.safeParse(card);
          if (!parsed.success) return [];
          cards[parsed.data.id] = normalizeCard(parsed.data);
        }
        for (const line of copies.lines) {
          const parsed = backup.lineSchema.safeParse(line);
          if (!parsed.success) return [];
          const from = cards[parsed.data.fromCardId];
          const to = cards[parsed.data.toCardId];
          if (!from || !to || from === to || from.boardId !== parsed.data.boardId || to.boardId !== parsed.data.boardId) {
            return [];
          }
          lines[parsed.data.id] = parsed.data;
        }
        change({ boards, cards, lines });
        set({ selectedCardIds: copies.rootIds, selectedLineId: null });
        return copies.rootIds;
      },
      duplicateCards(ids) {
        const state = get();
        if (!editable() || !ids.length) return [];
        const sources = [...new Set(ids)]
          .map(id => state.cards[id])
          .filter(canCopyCard);
        if (!sources.length) return [];
        if (sources.some(card => card.type === 'column')) {
          return state.pasteCardSelection(captureSelection(sources, state), sources[0].boardId, { x: 24, y: 24 });
        }
        const cards = { ...state.cards };
        const now = Date.now();
        let nextZ = Object.values(cards).reduce((z, c) => Math.max(z, c.zIndex), 0);
        const createdIds: CardId[] = [];
        for (const src of sources) {
          const newId = crypto.randomUUID();
          nextZ += 1;
          const clone: Card = src.type === 'todo'
            ? { ...src, id: newId, items: src.items.map(it => ({ ...it, id: crypto.randomUUID() })), x: src.x + 24, y: src.y + 24, zIndex: nextZ, createdAt: now, updatedAt: now }
            : src.type === 'table'
              ? { ...src, id: newId, headers: [...src.headers], rows: src.rows.map(r => r.map(cell => ({ ...cell }))), x: src.x + 24, y: src.y + 24, zIndex: nextZ, createdAt: now, updatedAt: now }
              : { ...src, id: newId, x: src.x + 24, y: src.y + 24, zIndex: nextZ, createdAt: now, updatedAt: now };
          placeCard(cards, clone, undefined, src.columnId ? src.order + 1 : 0);
          createdIds.push(newId);
        }
        change({ ...entities(state), cards });
        set({ selectedCardIds: createdIds, selectedLineId: null });
        return createdIds;
      },
      updateBoard(id, patch) {
        const state = get();
        const old = state.boards[id];
        if (!old) return;
        const board = backup.boardSchema.parse({ ...old, title: patch.title ?? old.title, icon: patch.icon ?? old.icon,
          iconColor: patch.iconColor ?? old.iconColor, updatedAt: Date.now() });
        change({ ...entities(state), boards: { ...state.boards, [id]: board } });
      },
      toggleColumnCollapse(id) {
        const card = get().cards[id];
        if (card?.type === 'column') updateCard(id, { collapsed: !card.collapsed });
      },
      startConnecting(id) {
        if (id === null || Object.hasOwn(get().cards, id)) set({ connectingFromCardId: id });
      },
      createLine(fromCardId, toCardId, style = 'straight') {
        const state = get();
        const from = state.cards[fromCardId];
        const to = state.cards[toCardId];
        if (!editable() || !from || !to || from === to || from.boardId !== to.boardId) return null;
        const id = crypto.randomUUID();
        const now = Date.now();
        const line: ConnectorLine = { id, fromCardId, toCardId, boardId: from.boardId,
          style, endMarker: 'arrow', createdAt: now, updatedAt: now };
        change({ ...entities(state), lines: { ...state.lines, [id]: line } });
        set({ connectingFromCardId: null });
        return id;
      },
      updateLine(id, patch) {
        const state = get();
        const old = state.lines[id];
        if (!old) return;
        const fromCardId = patch.fromCardId ?? old.fromCardId;
        const toCardId = patch.toCardId ?? old.toCardId;
        const from = state.cards[fromCardId];
        const to = state.cards[toCardId];
        if (!from || !to || fromCardId === toCardId || from.boardId !== old.boardId || to.boardId !== old.boardId) return;
        const line = backup.lineSchema.parse({ ...old, ...patch, id, boardId: old.boardId,
          fromCardId, toCardId, createdAt: old.createdAt, updatedAt: Date.now() });
        change({ ...entities(state), lines: { ...state.lines, [id]: line } });
      },
      deleteLine(id) {
        if (!Object.hasOwn(get().lines, id)) return;
        const lines = { ...get().lines };
        delete lines[id];
        change({ ...entities(get()), lines });
      },
      selectCards(ids) { set({ selectedCardIds: [...new Set(ids)].filter(id => Object.hasOwn(get().cards, id)), selectedLineId: null }); },
      selectLine(id) { if (!id || Object.hasOwn(get().lines, id)) set({ selectedLineId: id, selectedCardIds: [] }); },
      clearSelection() { set(emptySelection); },
      bumpLayoutVersion() { set(state => ({ layoutVersion: state.layoutVersion + 1 })); },
      canUndo: () => past.length > 0,
      canRedo: () => Boolean(future.length),
      undo() {
        if (!editable()) return;
        const frame = past.pop();
        group = undefined;
        if (frame) { future.push({ ...entities(get()), sceneNavigation: frame.sceneNavigation }); apply(frame, frame.sceneNavigation?.parent); }
      },
      redo() {
        if (!editable()) return;
        const frame = future.pop();
        if (frame) { remember({ ...entities(get()), sceneNavigation: frame.sceneNavigation }); apply(frame, frame.sceneNavigation?.child); }
      },
      async hydrateFromIDB() {
        if (get().hydrated) return;
        hydration ??= db.loadOrSeed(seedFactory).then(snapshot => {
          set({ ...entities({ ...snapshot, trash: snapshot.trash ?? [] }), hydrated: true, saveStatus: 'saved' });
        }).catch(error => {
          set({ saveStatus: 'error' });
          throw error;
        }).finally(() => { hydration = undefined; });
        return hydration;
      },
      async exportBackupJSON() {
        await get().hydrateFromIDB();
        await autosave.flush();
        return autosave.enqueue(backup.exportBackupJSON);
      },
      async importBackupJSON(jsonText) {
        const result = backup.importBackupJSON(jsonText);
        if (!result.ok) return result;
        await get().hydrateFromIDB();
        return autosave.enqueue(async () => {
          replacing = true;
          try {
            await db.replaceWorkspace(result.snapshot, result.assets);
            past.length = future.length = 0;
            group = undefined;
            pendingRemovals.clear();
            archived.clear();
            persisted = ++revision;
            set({ ...entities({ ...result.snapshot, trash: result.snapshot.trash ?? [] }), ...emptySelection, activeBoardId: 'home',
              layoutVersion: get().layoutVersion + 1, saveStatus: 'saved' });
            return { ok: true } as const;
          } finally { replacing = false; }
        });
      },
    };
  });
}

export const useWorkspaceStore = createWorkspaceStore(createStarterShowcase);
