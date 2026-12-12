import type { Board, BoardId, Card, ConnectorLine, WorkspaceSnapshot } from '../types/workspace';
import type { Point } from './geometry';

type Workspace = Pick<WorkspaceSnapshot, 'cards' | 'boards' | 'lines'>;

export interface CardSelection {
  roots: Card[];
  descendants: Card[];
  boards: Board[];
  lines: ConnectorLine[];
}

/** A board portal can travel inside a column, but isn't a standalone copy target. */
export function canCopyCard(card: Card | undefined): card is Exclude<Card, { type: 'board' }> {
  return !!card && card.type !== 'board';
}

export function captureSelection(selected: readonly Card[], state: Workspace): CardSelection {
  const unique = new Map(selected.filter(canCopyCard).map(card => [card.id, card]));
  const roots = [...unique.values()].filter(card => !card.columnId || !unique.has(card.columnId));
  const cards: Card[] = [...roots];
  const boards: Board[] = [];
  if (roots.some(card => card.type === 'column')) {
    const children = new Map<string, Card[]>();
    for (const card of Object.values(state.cards)) {
      const key = card.columnId ? 'column:' + card.columnId : 'board:' + card.boardId;
      const group = children.get(key);
      if (group) group.push(card);
      else children.set(key, [card]);
    }
    // Traverse the snapshot, including collapsed columns and unopened sub-boards.
    for (const card of cards) {
      if (card.type === 'column') {
        cards.push(...(children.get('column:' + card.id) ?? []).sort((a, b) => a.order - b.order));
      } else if (card.type === 'board') {
        boards.push(state.boards[card.targetBoardId]);
        cards.push(...(children.get('board:' + card.targetBoardId) ?? []));
      }
    }
  }
  const ids = new Set(cards.map(card => card.id));
  const lines = Object.values(state.lines).filter(line => ids.has(line.fromCardId) && ids.has(line.toCardId));
  return structuredClone({ roots, descendants: cards.slice(roots.length), boards, lines });
}

/** Allocate all identities before resolving references. Only the roots move to the paste anchor. */
export function cloneSelection(selection: CardSelection, target: BoardId, delta: Point, highestZ: number) {
  const { roots, descendants, boards, lines } = structuredClone(selection);
  const cards = [...roots, ...descendants];
  const cardIds = new Map(cards.map(card => [card.id, crypto.randomUUID()]));
  const boardIds = new Map(boards.map(board => [board.id, crypto.randomUUID()]));
  const now = Date.now();
  for (const root of roots) {
    root.columnId = null;
    root.order = 0;
    root.x += delta.x;
    root.y += delta.y;
    root.zIndex = ++highestZ;
  }
  for (const board of boards) {
    board.id = boardIds.get(board.id)!;
    board.parentId = boardIds.get(board.parentId!) ?? target;
    board.createdAt = board.updatedAt = now;
  }
  for (const card of cards) {
    card.id = cardIds.get(card.id)!;
    card.boardId = boardIds.get(card.boardId) ?? target;
    if (card.columnId) card.columnId = cardIds.get(card.columnId)!;
    if (card.type === 'board') card.targetBoardId = boardIds.get(card.targetBoardId)!;
    card.createdAt = card.updatedAt = now;
    for (const label of card.labels ?? []) label.id = crypto.randomUUID();
    if (card.type === 'todo') for (const item of card.items) item.id = crypto.randomUUID();
    if (card.type === 'image') for (const stroke of card.annotations ?? []) stroke.id = crypto.randomUUID();
    if (card.type === 'sketch') for (const stroke of card.strokes) stroke.id = crypto.randomUUID();
  }
  for (const line of lines) {
    line.id = crypto.randomUUID();
    line.boardId = boardIds.get(line.boardId) ?? target;
    line.fromCardId = cardIds.get(line.fromCardId)!;
    line.toCardId = cardIds.get(line.toCardId)!;
    line.createdAt = line.updatedAt = now;
  }
  return { cards, boards, lines, rootIds: roots.map(card => card.id) };
}
