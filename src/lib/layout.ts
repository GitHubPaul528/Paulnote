import type { CardId } from '../types/workspace';
import type { Rect } from './geometry';

export interface CardRect extends Rect { id: CardId }
export type Alignment = 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom';
export type Axis = 'horizontal' | 'vertical';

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
