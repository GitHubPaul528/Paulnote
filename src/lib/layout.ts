import type { CardId } from '../types/workspace';
import { GRID_STEP, type Rect } from './geometry';

export interface CardRect extends Rect { id: CardId }
export type Alignment = 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom';
export type Axis = 'horizontal' | 'vertical';

export interface CardLayer extends CardRect {
  zIndex: number;
  opaque: boolean;
}

/** One visible board, in DOM order. Assign each hidden card to its topmost cover. */
export function coveredCards(layers: readonly CardLayer[]) {
  const sorted = [...layers].sort((a, b) => a.zIndex - b.zIndex).reverse();
  const covers: CardLayer[] = [];
  const groups = new Map<string, { cover: CardLayer; ids: string[] }>();
  for (const card of sorted) {
    const cover = covers.find(top => top.x <= card.x && top.y <= card.y &&
      top.x + top.width >= card.x + card.width && top.y + top.height >= card.y + card.height);
    if (cover) {
      const group = groups.get(cover.id);
      if (group) group.ids.push(card.id);
      else groups.set(cover.id, { cover, ids: [card.id] });
    } else if (card.opaque) covers.push(card);
  }
  return groups;
}

/** One board, in DOM order. Equal z-indices paint later siblings on top. */
export function separateOverlaps(rects: readonly (CardRect & { zIndex: number })[]) {
  const occupied = new Set<string>();
  const stacked = [];
  for (const rect of [...rects].sort((a, b) => a.zIndex - b.zIndex)) {
    const { x, y, width, height } = rect;
    const key = [x, y, width, height].join(',');
    if (occupied.has(key)) stacked.push(rect);
    else occupied.add(key);
  }

  // Reserve every original position before placing duplicates, so a cascade
  // never dislodges a card that was already visible.
  const updates = [];
  for (const { id, x, y, width, height } of stacked) {
    for (let step = 1; step <= rects.length; step++) {
      const nextX = x + step * GRID_STEP;
      const nextY = y + step * GRID_STEP;
      const key = [nextX, nextY, width, height].join(',');
      if (occupied.has(key)) continue;
      occupied.add(key);
      updates.push({ id, x: nextX, y: nextY });
      break;
    }
  }
  return updates;
}

export function computeContentBounds(rects: readonly CardRect[]) {
  if (!rects.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y, width, height } of rects) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  }
  return { minX, minY, maxX, maxY };
}

export function alignCards(rects: readonly CardRect[], mode: Alignment) {
  const bounds = computeContentBounds(rects);
  if (!bounds) return [];
  const { minX, minY, maxX, maxY } = bounds;
  return rects.map(({ id, x, y, width, height }) => {
    switch (mode) {
      case 'left': x = minX; break;
      case 'centerX': x = (minX + maxX - width) / 2; break;
      case 'right': x = maxX - width; break;
      case 'top': y = minY; break;
      case 'middleY': y = (minY + maxY - height) / 2; break;
      case 'bottom': y = maxY - height; break;
    }
    return { id, x, y };
  });
}

export function distributeCards(rects: readonly CardRect[], axis: Axis) {
  if (rects.length < 3) return [];
  const horizontal = axis === 'horizontal';
  const position = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  const sorted = [...rects].sort((a, b) => a[position] - b[position]);
  // If the last two cards overlap, the one starting last may not own the outer edge.
  const farthest = sorted.reduce((outer, r) => r[position] + r[size] >= outer[position] + outer[size] ? r : outer);
  if (farthest !== sorted[0] && farthest !== sorted.at(-1)) {
    sorted.splice(sorted.indexOf(farthest), 1);
    sorted.push(farthest);
  }
  let cursor = sorted[0][position];
  const end = farthest[position] + farthest[size];
  const total = sorted.reduce((sum, r) => sum + r[size], 0);
  const gap = (end - cursor - total) / (sorted.length - 1);
  return sorted.map(rect => {
    const update = { id: rect.id, x: rect.x, y: rect.y };
    update[position] = cursor;
    cursor += rect[size] + gap;
    return update;
  });
}
