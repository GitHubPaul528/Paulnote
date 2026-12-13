import type { CardId } from '../types/workspace';
import { GRID_STEP, type Rect } from './geometry';

export interface CardRect extends Rect {
  id: CardId;
  lockedPosition?: boolean;
  lockedSize?: boolean;
}
export type Alignment = 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom';
export type Axis = 'horizontal' | 'vertical';
export type ArrangeMode = 'row' | 'column' | 'grid';

export interface ArrangeOptions {
  gap?: number;
  columns?: number;
}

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
  return rects.flatMap(({ id, x, y, width, height, lockedPosition }) => {
    if (lockedPosition) return [];
    switch (mode) {
      case 'left': x = minX; break;
      case 'centerX': x = (minX + maxX - width) / 2; break;
      case 'right': x = maxX - width; break;
      case 'top': y = minY; break;
      case 'middleY': y = (minY + maxY - height) / 2; break;
      case 'bottom': y = maxY - height; break;
    }
    return [{ id, x, y }];
  });
}

export function distributeCards(rects: readonly CardRect[], axis: Axis) {
  if (rects.length < 3) return [];
  const horizontal = axis === 'horizontal';
  const position = horizontal ? 'x' : 'y';
  const size = horizontal ? 'width' : 'height';
  const sorted = [...rects].sort((a, b) => (a[position] - b[position]) || a.id.localeCompare(b.id));
  const hasLocked = sorted.some(r => r.lockedPosition);

  if (!hasLocked) {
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

  // With locked cards present, treat outer boundaries and every position-locked card as fixed anchors,
  // and distribute unlocked interior cards independently within each segment. Skip any segment that
  // cannot fit its interior cards without overlapping its anchors.
  const anchors: number[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i === 0 || i === sorted.length - 1 || sorted[i].lockedPosition) anchors.push(i);
  }

  const updates: Array<{ id: CardId; x: number; y: number }> = [];
  for (let seg = 0; seg < anchors.length - 1; seg += 1) {
    const startIdx = anchors[seg];
    const endIdx = anchors[seg + 1];
    const interior = sorted.slice(startIdx + 1, endIdx);
    if (!interior.length) continue;
    const startAnchor = sorted[startIdx];
    const endAnchor = sorted[endIdx];
    const spanStart = startAnchor[position] + startAnchor[size];
    const spanEnd = endAnchor[position];
    const interiorTotal = interior.reduce((sum, r) => sum + r[size], 0);
    const gap = (spanEnd - spanStart - interiorTotal) / (interior.length + 1);
    if (gap < 0) continue;

    let cursor = spanStart + gap;
    for (const rect of interior) {
      const nextPos = cursor;
      cursor += rect[size] + gap;
      if (Math.abs(nextPos - rect[position]) < 1e-6) continue;
      const update = { id: rect.id, x: rect.x, y: rect.y };
      update[position] = nextPos;
      updates.push(update);
    }
  }
  return updates;
}

function rectsOverlap(a: Rect, b: Rect, margin: number): boolean {
  return a.x < b.x + b.width + margin && a.x + a.width + margin > b.x
    && a.y < b.y + b.height + margin && a.y + a.height + margin > b.y;
}

function clearObstaclesHorizontal(candidate: Rect, obstacles: readonly Rect[], gap: number): number {
  let x = candidate.x;
  let shifted = true;
  let guard = 0;
  while (shifted && guard < obstacles.length + 2) {
    shifted = false;
    guard += 1;
    const probe = { x, y: candidate.y, width: candidate.width, height: candidate.height };
    for (const obstacle of obstacles) {
      if (rectsOverlap(probe, obstacle, gap)) {
        x = Math.ceil(obstacle.x + obstacle.width + gap);
        shifted = true;
        break;
      }
    }
  }
  return x;
}

function clearObstaclesVertical(candidate: Rect, obstacles: readonly Rect[], gap: number): number {
  let y = candidate.y;
  let shifted = true;
  let guard = 0;
  while (shifted && guard < obstacles.length + 2) {
    shifted = false;
    guard += 1;
    const probe = { x: candidate.x, y, width: candidate.width, height: candidate.height };
    for (const obstacle of obstacles) {
      if (rectsOverlap(probe, obstacle, gap)) {
        y = Math.ceil(obstacle.y + obstacle.height + gap);
        shifted = true;
        break;
      }
    }
  }
  return y;
}

/**
 * Arrange cards into a non-overlapping horizontal row, vertical column, or balanced grid.
 * Cards with `lockedPosition: true` stay fixed and are avoided as obstacles by unlocked cards.
 */
export function arrangeCards(rects: readonly CardRect[], mode: ArrangeMode, options?: ArrangeOptions) {
  if (rects.length < 2) return [];
  const bounds = computeContentBounds(rects);
  if (!bounds) return [];
  const gap = Math.max(0, options?.gap ?? GRID_STEP);
  const movable = rects.filter(r => !r.lockedPosition);
  if (!movable.length) return [];
  const obstacles = rects.filter(r => r.lockedPosition);
  const originX = bounds.minX;
  const originY = bounds.minY;

  if (mode === 'row') {
    const ordered = [...movable].sort((a, b) => (a.x - b.x) || (a.y - b.y) || a.id.localeCompare(b.id));
    let cursorX = originX;
    return ordered.map(rect => {
      const width = Math.max(1, Math.ceil(rect.width));
      const height = Math.max(1, Math.ceil(rect.height));
      const x = obstacles.length
        ? clearObstaclesHorizontal({ x: cursorX, y: originY, width, height }, obstacles, gap)
        : cursorX;
      cursorX = x + width + gap;
      return { id: rect.id, x, y: originY };
    });
  }

  if (mode === 'column') {
    const ordered = [...movable].sort((a, b) => (a.y - b.y) || (a.x - b.x) || a.id.localeCompare(b.id));
    let cursorY = originY;
    return ordered.map(rect => {
      const width = Math.max(1, Math.ceil(rect.width));
      const height = Math.max(1, Math.ceil(rect.height));
      const y = obstacles.length
        ? clearObstaclesVertical({ x: originX, y: cursorY, width, height }, obstacles, gap)
        : cursorY;
      cursorY = y + height + gap;
      return { id: rect.id, x: originX, y };
    });
  }

  // Balanced grid: column widths accommodate widest card in each column; row heights accommodate tallest card in each row.
  const ordered = [...movable].sort((a, b) =>
    (Math.round(a.y / (GRID_STEP * 2)) - Math.round(b.y / (GRID_STEP * 2)))
    || (a.x - b.x)
    || (a.y - b.y)
    || a.id.localeCompare(b.id),
  );
  const requestedCols = options?.columns;
  const colCount = requestedCols && requestedCols >= 1
    ? Math.min(ordered.length, Math.trunc(requestedCols))
    : Math.max(2, Math.ceil(Math.sqrt(ordered.length)));
  const rowCount = Math.ceil(ordered.length / colCount);
  const colWidths = new Array<number>(colCount).fill(0);
  const rowHeights = new Array<number>(rowCount).fill(0);

  ordered.forEach((rect, index) => {
    const row = Math.floor(index / colCount);
    const col = index % colCount;
    colWidths[col] = Math.max(colWidths[col], Math.ceil(rect.width));
    rowHeights[row] = Math.max(rowHeights[row], Math.ceil(rect.height));
  });

  const colOffsets: number[] = [];
  let cx = originX;
  for (let c = 0; c < colCount; c += 1) {
    colOffsets.push(cx);
    cx += colWidths[c] + gap;
  }

  const updates: Array<{ id: CardId; x: number; y: number }> = [];
  let rowY = originY;
  for (let r = 0; r < rowCount; r += 1) {
    const start = r * colCount;
    const rowItems = ordered.slice(start, start + colCount);
    if (obstacles.length) {
      let shifted = true;
      let guard = 0;
      while (shifted && guard < obstacles.length + 2) {
        shifted = false;
        guard += 1;
        for (let c = 0; c < rowItems.length; c += 1) {
          const item = rowItems[c];
          const probe = { x: colOffsets[c], y: rowY, width: Math.ceil(item.width), height: Math.ceil(item.height) };
          for (const obstacle of obstacles) {
            if (rectsOverlap(probe, obstacle, gap)) {
              rowY = Math.ceil(obstacle.y + obstacle.height + gap);
              shifted = true;
              break;
            }
          }
          if (shifted) break;
        }
      }
    }
    rowItems.forEach((item, c) => {
      updates.push({ id: item.id, x: colOffsets[c], y: rowY });
    });
    rowY += rowHeights[r] + gap;
  }
  return updates;
}
