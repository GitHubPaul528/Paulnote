import type { Card, Viewport } from '../types/workspace';
import { GRID_STEP, screenToWorld, type Point, type Rect } from './geometry';

// Free board tiles have a fixed width. Reserve room for a two-line template title.
export const BOARD_ENTRY_WIDTH = 144;
const height = 150;
const gap = GRID_STEP;
const ceilGrid = (n: number) => Math.ceil(n / GRID_STEP) * GRID_STEP;

export interface SceneCanvas {
  width: number;
  height: number;
  sizes: Map<string, Pick<Rect, 'width' | 'height'>>;
  map?: Point;
}

export function placeBoardEntry(view: Viewport, siblings: Card[], canvas?: SceneCanvas) {
  const width = BOARD_ENTRY_WIDTH;
  const occupied = siblings.map(card => {
    const size = canvas?.sizes.get(card.id);
    return {
      x: card.x, y: card.y, board: card.type === 'board',
      width: size?.width ?? (card.type === 'board' ? width : card.width),
      height: size?.height ?? Math.max(card.minHeight ?? 0, card.type === 'column' ? 320 : height),
    };
  }).sort((a, b) => a.x - b.x);
  const zoom = view.zoom;
  const screenWidth = canvas?.width ?? 1024, screenHeight = canvas?.height ?? 768;
  const margin = Math.max(0, Math.min(24, (screenWidth - width * zoom) / 2));
  const min = screenToWorld(margin, 60, view);
  const max = screenToWorld(screenWidth - margin, screenHeight - 68, view);
  const map = canvas?.map && screenToWorld(canvas.map.x - 12, canvas.map.y - 12, view);
  const left = Math.max(min.x, Math.min(ceilGrid(min.x), max.x - width));
  const top = Math.max(min.y, Math.min(ceilGrid(min.y), max.y - height));
  const right = Math.max(left, max.x - width);
  const bottom = Math.max(top, max.y - height);
  const clear = (x: number, y: number) => !occupied.some(r =>
    x < r.x + r.width + gap && x + width + gap > r.x &&
    y < r.y + r.height + gap && y + height + gap > r.y);
  const visible = (x: number, y: number) => x >= min.x && x <= right && y >= min.y && y <= bottom &&
    (!map || x + width <= map.x || y + height <= map.y);

  // Continue an existing row first, then start the next row on its left edge.
  const boards = occupied.filter(r => r.board && r.x >= min.x && r.x <= right &&
    r.y >= min.y - 36 / zoom && r.y <= bottom).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const board of boards) {
    const x = board.x + board.width + gap * 2, y = board.y;
    if (visible(x, y) && clear(x, y)) return { x, y, viewport: view };
  }
  for (const board of boards) {
    const x = board.x, y = board.y + ceilGrid(Math.max(board.height, height) + gap);
    if (visible(x, y) && clear(x, y)) return { x, y, viewport: view };
  }

  // A new gap can first open below a card. Jump to those rows and skip whole
  // occupied intervals so tall columns and distant cards cost no extra grid steps.
  const rows = new Set([top]);
  for (const r of occupied) {
    const y = ceilGrid(r.y + r.height + gap);
    if (y > top) rows.add(y);
  }
  let best: { x: number; y: number; viewport: Viewport } | undefined;
  let distance = Infinity;
  for (const y of [...rows].sort((a, b) => a - b)) {
    if (y - bottom >= distance) break;
    let x = left;
    for (const r of occupied) {
      if (r.x >= x + width + gap) break;
      if (r.x + r.width + gap <= x || r.y >= y + height + gap || r.y + r.height + gap <= y) continue;
      x = ceilGrid(r.x + r.width + gap);
    }
    if (visible(x, y)) return { x, y, viewport: view };
    // If the view is full, keep the closest extension in sight on return.
    const dx = Math.max(0, x - right);
    const limit = map && x - dx + width > map.x ? Math.max(top, Math.min(bottom, map.y - height)) : bottom;
    const dy = Math.max(0, y - limit);
    const shift = Math.hypot(dx, dy);
    if (shift < distance) {
      distance = shift;
      best = { x, y, viewport: { ...view, x: view.x - dx * zoom, y: view.y - dy * zoom } };
    }
  }
  return best!;
}
