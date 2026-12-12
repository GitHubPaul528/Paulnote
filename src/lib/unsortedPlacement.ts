import { useWorkspaceStore, type WorkspaceState } from '../store/useWorkspaceStore';
import type { BoardId, Card, CardId } from '../types/workspace';
import { findColumnDropTarget, type ColumnDropRect, type ColumnDropTarget } from './dnd';
import { screenToWorld, snapToGrid, type Point, type Rect } from './geometry';

type PlacementState = Pick<WorkspaceState, 'activeBoardId' | 'boards' | 'cards'>;

export type UnsortedPlacement =
  | ({ kind: 'canvas'; boardId: BoardId } & Point)
  | ({ kind: 'column'; boardId: BoardId } & ColumnDropTarget);

function wouldNestBoardInItself(card: Card, state: PlacementState) {
  if (card.type !== 'board' && card.type !== 'column') return false;
  const ancestors = new Set<BoardId>();
  let id: BoardId | null = state.activeBoardId;
  while (id !== null) {
    if (ancestors.has(id)) return true;
    ancestors.add(id);
    id = state.boards[id]?.parentId ?? null;
  }
  if (card.type === 'board') return ancestors.has(card.targetBoardId);
  // A column transfers all its children, including board cards.
  return Object.values(state.cards).some(child =>
    child.columnId === card.id && child.type === 'board' && ancestors.has(child.targetBoardId));
}

/** The caller supplies the visible column under the pointer on the active canvas. */
export function resolveUnsortedPlacement({ state, cardId, client, canvasRect, hitColumn, bypassSnap = false }: {
  state: PlacementState;
  cardId: CardId;
  client: Point;
  canvasRect: Rect;
  hitColumn: ColumnDropRect | null;
  bypassSnap?: boolean;
}): UnsortedPlacement | null {
  const boardId = state.activeBoardId;
  const board = state.boards[boardId];
  const card = state.cards[cardId];
  if (!board || !card || card.boardId !== 'unsorted' || card.columnId !== null) return null;
  const x = client.x - canvasRect.x;
  const y = client.y - canvasRect.y;
  if (x < 0 || y < 0 || x >= canvasRect.width || y >= canvasRect.height) return null;
  if (wouldNestBoardInItself(card, state)) return null;

  if (hitColumn) {
    const column = state.cards[hitColumn.columnId];
    if (card.type === 'column' || column?.type !== 'column' || column.boardId !== boardId) return null;
    if (!column.collapsed && !hitColumn.collapsed) {
      const slot = findColumnDropTarget(client.x, client.y, card.type, cardId, [hitColumn]);
      if (slot) return { kind: 'column', boardId, ...slot };
    }
  }
  const world = screenToWorld(x, y, board.viewport);
  return { kind: 'canvas', boardId, ...(bypassSnap ? world : snapToGrid(world)) };
}

export function commitUnsortedPlacement(cardId: CardId, placement: UnsortedPlacement): boolean {
  const state = useWorkspaceStore.getState();
  const card = state.cards[cardId];
  const { boardId } = placement;
  if (!card || card.boardId !== 'unsorted' || card.columnId !== null || boardId !== state.activeBoardId) return false;

  if (placement.kind === 'column') {
    const { columnId, insertIndex } = placement;
    const column = state.cards[columnId];
    if (column?.type !== 'column' || column.boardId !== boardId || column.collapsed) return false;
    const count = Object.values(state.cards).filter(child => child.columnId === columnId).length;
    if (!Number.isInteger(insertIndex) || insertIndex < 0 || insertIndex > count) return false;
    state.moveCardToColumn(cardId, columnId, insertIndex);
  } else {
    const highest = Object.values(state.cards).reduce((z, other) =>
      other.boardId === boardId ? Math.max(z, other.zIndex) : z, 0);
    state.updateCard(cardId, { boardId, columnId: null, order: 0, x: placement.x, y: placement.y, zIndex: highest + 1 });
  }

  // The store can reject a transfer (e.g. a board moved into one of its descendants).
  const moved = useWorkspaceStore.getState().cards[cardId];
  if (moved?.boardId !== boardId || moved.columnId !== (placement.kind === 'column' ? placement.columnId : null)) return false;
  state.selectCards([cardId]);
  return true;
}
