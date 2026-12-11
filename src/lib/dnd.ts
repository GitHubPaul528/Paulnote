import type { Point, Rect } from './geometry';
import type { CardId, CardType } from '../types/workspace';

export interface ColumnDropRect {
  columnId: CardId;
  rect: Rect;
  collapsed: boolean;
  children: readonly { id: CardId; rect: Rect }[];
}

export interface ColumnDropTarget {
  columnId: CardId;
  insertIndex: number;
}

function contains(rect: Rect, x: number, y: number) {
  return rect.width > 0 && rect.height > 0 && x >= rect.x && x <= rect.x + rect.width
    && y >= rect.y && y <= rect.y + rect.height;
}

/** Client-space bounds, frontmost column first. Indices exclude the moving card, as the store does. */
export function findColumnDropTarget(clientX: number, clientY: number, draggingCardType: CardType,
  draggingCardId: CardId, columnRects: readonly ColumnDropRect[]): ColumnDropTarget | null {
  if (draggingCardType === 'column') return null;
  const column = columnRects.find(({ rect }) => contains(rect, clientX, clientY));
  if (!column || column.collapsed) return null;
  let insertIndex = 0;
  for (const child of column.children) {
    if (child.id === draggingCardId) continue;
    if (clientY < child.rect.y + child.rect.height / 2) break;
    insertIndex++;
  }
  return { columnId: column.columnId, insertIndex };
}

export function isOverTrashZone(clientX: number, clientY: number, trashRect?: Rect | null) {
  return !!trashRect && contains(trashRect, clientX, clientY);
}

/** Align left/top edges independently to the nearest sibling, in the caller's coordinate space. */
export function computeSnapPosition(x: number, y: number, siblingRects: readonly Point[], threshold = 6): Point {
  let bestX = x;
  let bestY = y;
  let dx = Infinity;
  let dy = Infinity;
  for (const sibling of siblingRects) {
    const distanceX = Math.abs(x - sibling.x);
    const distanceY = Math.abs(y - sibling.y);
    if (distanceX <= threshold && distanceX < dx) {
      bestX = sibling.x;
      dx = distanceX;
    }
    if (distanceY <= threshold && distanceY < dy) {
      bestY = sibling.y;
      dy = distanceY;
    }
  }
  return { x: bestX, y: bestY };
}
