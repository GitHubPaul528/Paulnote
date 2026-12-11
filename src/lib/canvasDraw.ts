import type { ImageStroke } from '../types/workspace';

/** A freehand stroke drawn directly on the canvas, in world coordinates. */
export interface WorldStroke {
  id: string;
  color: string;
  widthPx: number;
  points: Array<{ x: number; y: number }>;
}

export interface WorldBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DrawnSketchCard {
  x: number;
  y: number;
  width: number;
  minHeight: number;
  strokes: ImageStroke[];
  transparent: true;
}

export const MIN_DRAW_BOX = 48;
export const MIN_NORMALIZED_WIDTH = 0.004;
export const MAX_NORMALIZED_WIDTH = 0.08;
export const DEFAULT_CLUSTER_GAP = 48;

export const DRAW_COLORS = [
  { label: '红', value: '#e5484d' },
  { label: '黑', value: '#1f2328' },
  { label: '蓝', value: '#2563eb' },
  { label: '绿', value: '#16a34a' },
  { label: '橙', value: '#f97316' },
] as const;

export const DRAW_WIDTHS = [
  { label: '细', value: 2 },
  { label: '中', value: 4 },
  { label: '粗', value: 7 },
] as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finitePoint = (point: { x: number; y: number }) => Number.isFinite(point.x) && Number.isFinite(point.y);

/** World-space bounding box around every stroke point, padded and grown to a minimum size. */
export function computeStrokesBounds(strokes: readonly WorldStroke[], padding = 16): WorldBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke.points) {
      if (!finitePoint(point)) continue;
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (minX === Infinity) return null;
  const pad = Number.isFinite(padding) && padding > 0 ? padding : 0;
  let x = minX - pad;
  let y = minY - pad;
  let width = maxX - minX + pad * 2;
  let height = maxY - minY + pad * 2;
  if (width < MIN_DRAW_BOX) {
    x -= (MIN_DRAW_BOX - width) / 2;
    width = MIN_DRAW_BOX;
  }
  if (height < MIN_DRAW_BOX) {
    y -= (MIN_DRAW_BOX - height) / 2;
    height = MIN_DRAW_BOX;
  }
  return { x, y, width, height };
}

/** Converts world strokes into a transparent sketch card payload with normalized [0, 1] strokes. */
export function worldStrokesToSketchCard(strokes: readonly WorldStroke[]): DrawnSketchCard | null {
  const bounds = computeStrokesBounds(strokes);
  if (!bounds) return null;
  const { x, y, width, height } = bounds;
  const longest = Math.max(width, height);
  const normalized: ImageStroke[] = strokes.flatMap(stroke => {
    const points = stroke.points.filter(finitePoint).map(point => ({
      x: clamp((point.x - x) / width, 0, 1),
      y: clamp((point.y - y) / height, 0, 1),
    }));
    if (points.length === 0) return [];
    const widthPx = Number.isFinite(stroke.widthPx) && stroke.widthPx > 0 ? stroke.widthPx : DRAW_WIDTHS[1].value;
    return [{ id: stroke.id, color: stroke.color, width: clamp(widthPx / longest, MIN_NORMALIZED_WIDTH, MAX_NORMALIZED_WIDTH), points }];
  });
  if (normalized.length === 0) return null;
  return { x, y, width, minHeight: height, strokes: normalized, transparent: true };
}

/**
 * Groups nearby strokes into connected clusters so distant annotations on a board
 * become separate compact transparent layers instead of one giant blocking box.
 */
export function clusterWorldStrokes(strokes: readonly WorldStroke[], gapPx = DEFAULT_CLUSTER_GAP): WorldStroke[][] {
  const usable: Array<{ stroke: WorldStroke; minX: number; minY: number; maxX: number; maxY: number }> = [];
  for (const stroke of strokes) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const point of stroke.points) {
      if (!finitePoint(point)) continue;
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
    if (minX === Infinity) continue;
    const half = Math.max(0, Number.isFinite(stroke.widthPx) ? stroke.widthPx : 0) / 2;
    usable.push({ stroke, minX: minX - half, minY: minY - half, maxX: maxX + half, maxY: maxY + half });
  }
  const gap = Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0;
  const visited = new Array<boolean>(usable.length).fill(false);
  const clusters: WorldStroke[][] = [];
  for (let start = 0; start < usable.length; start += 1) {
    if (visited[start]) continue;
    visited[start] = true;
    const queue = [start];
    const indices: number[] = [];
    for (let head = 0; head < queue.length; head += 1) {
      const idx = queue[head];
      indices.push(idx);
      const a = usable[idx];
      for (let other = 0; other < usable.length; other += 1) {
        if (visited[other]) continue;
        const b = usable[other];
        if (a.minX - gap <= b.maxX && b.minX - gap <= a.maxX && a.minY - gap <= b.maxY && b.minY - gap <= a.maxY) {
          visited[other] = true;
          queue.push(other);
        }
      }
    }
    indices.sort((left, right) => left - right);
    clusters.push(indices.map(index => usable[index].stroke));
  }
  return clusters;
}

/** Splits distant world strokes into clustered transparent sketch card payloads. */
export function worldStrokesToSketchCards(strokes: readonly WorldStroke[], gapPx = DEFAULT_CLUSTER_GAP): DrawnSketchCard[] {
  return clusterWorldStrokes(strokes, gapPx)
    .map(group => worldStrokesToSketchCard(group))
    .filter((card): card is DrawnSketchCard => card !== null);
}

function round(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** Smooth quadratic SVG path through world-space points (no clamping). */
export function worldStrokeToSvgPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  const usable = points.filter(finitePoint);
  if (usable.length === 0) return '';
  const first = usable[0];
  // A single tap renders as a dot via a zero-length segment with round caps.
  if (usable.length === 1) return `M ${round(first.x)} ${round(first.y)} L ${round(first.x)} ${round(first.y)}`;
  const commands = [`M ${round(first.x)} ${round(first.y)}`];
  if (usable.length === 2) {
    commands.push(`L ${round(usable[1].x)} ${round(usable[1].y)}`);
    return commands.join(' ');
  }
  for (let index = 1; index < usable.length - 1; index += 1) {
    const control = usable[index];
    const next = usable[index + 1];
    commands.push(`Q ${round(control.x)} ${round(control.y)} ${round((control.x + next.x) / 2)} ${round((control.y + next.y) / 2)}`);
  }
  const last = usable[usable.length - 1];
  commands.push(`L ${round(last.x)} ${round(last.y)}`);
  return commands.join(' ');
}

function segmentDistanceSquared(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / lengthSquared, 0, 1);
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

/** True when a world point lies within `tolerance` world px of the stroke's painted area. */
export function worldStrokeHitsPoint(stroke: WorldStroke, x: number, y: number, tolerance = 6): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const points = stroke.points.filter(finitePoint);
  if (points.length === 0) return false;
  const reach = Math.max(0, stroke.widthPx) / 2 + Math.max(0, tolerance);
  const limit = reach * reach;
  if (points.length === 1) return (points[0].x - x) ** 2 + (points[0].y - y) ** 2 <= limit;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (segmentDistanceSquared(x, y, a.x, a.y, b.x, b.y) <= limit) return true;
  }
  return false;
}

/** Returns the topmost stroke id hit by the world point, or null. */
export function findWorldStrokeAt(strokes: readonly WorldStroke[], x: number, y: number, tolerance = 6): string | null {
  for (let index = strokes.length - 1; index >= 0; index -= 1) {
    if (worldStrokeHitsPoint(strokes[index], x, y, tolerance)) return strokes[index].id;
  }
  return null;
}

/** Moves every point of one world stroke by `(dx, dy)`. */
export function translateWorldStroke(strokes: WorldStroke[], id: string, dx: number, dy: number): WorldStroke[] {
  if (dx === 0 && dy === 0) return strokes;
  if (!strokes.some(stroke => stroke.id === id)) return strokes;
  return strokes.map(stroke => stroke.id !== id ? stroke : {
    ...stroke,
    points: stroke.points.map(point => ({ x: point.x + dx, y: point.y + dy })),
  });
}

/** Removes every stroke hit by the world point; returns the same array when nothing was erased. */
export function eraseWorldStrokes(strokes: WorldStroke[], x: number, y: number, tolerance = 6): WorldStroke[] {
  const kept = strokes.filter(stroke => !worldStrokeHitsPoint(stroke, x, y, tolerance));
  return kept.length === strokes.length ? strokes : kept;
}

/** Appends a point only if it moved at least `minDistance` world px from the previous one. */
export function appendWorldPoint(stroke: WorldStroke, point: { x: number; y: number }, minDistance = 1): WorldStroke {
  if (!finitePoint(point)) return stroke;
  const last = stroke.points[stroke.points.length - 1];
  if (last && Math.hypot(point.x - last.x, point.y - last.y) < minDistance) return stroke;
  return { ...stroke, points: [...stroke.points, { x: point.x, y: point.y }] };
}
