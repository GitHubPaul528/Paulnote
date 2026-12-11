import type { Viewport } from '../types/workspace';

export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }

export const GRID_STEP = 18;

export function snapToGridValue(value: number, step = GRID_STEP): number {
  const snapped = Math.round(value / step) * step;
  return Object.is(snapped, -0) ? 0 : snapped;
}

export function snapToGrid(point: Point, step = GRID_STEP): Point {
  return { x: snapToGridValue(point.x, step), y: snapToGridValue(point.y, step) };
}

export function clampZoom(zoom: number) {
  return Math.min(2, Math.max(0.2, zoom));
}

export function screenToWorld(sx: number, sy: number, viewport: Viewport): Point {
  return { x: (sx - viewport.x) / viewport.zoom, y: (sy - viewport.y) / viewport.zoom };
}

export function worldToScreen(wx: number, wy: number, viewport: Viewport): Point {
  return { x: wx * viewport.zoom + viewport.x, y: wy * viewport.zoom + viewport.y };
}

export function zoomAroundPoint(sx: number, sy: number, nextZoom: number, viewport: Viewport): Viewport {
  const point = screenToWorld(sx, sy, viewport);
  const zoom = clampZoom(nextZoom);
  return { x: sx - point.x * zoom, y: sy - point.y * zoom, zoom };
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width &&
    a.y <= b.y + b.height && b.y <= a.y + a.height;
}
