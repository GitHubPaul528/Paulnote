import type { Card, CardId, ConnectorLine, LineAnchor, LineStyle } from '../types/workspace';
import { GRID_STEP, type Point, type Rect } from './geometry';

export function resolveAnchorCardId(cardId: CardId, cards: Record<CardId, Card>): CardId {
  const columnId = cards[cardId]?.columnId;
  const column = columnId == null ? undefined : cards[columnId];
  return column?.type === 'column' && column.collapsed ? column.id : cardId;
}

type Side = LineAnchor['side'];
const opposite: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
const horizontalEdge = (side: Side) => side === 'top' || side === 'bottom';
const edgeLength = (rect: Rect, side: Side) => horizontalEdge(side) ? rect.width : rect.height;

// Only offer sides with a clear approach. A diagonal pair can use either exposed side.
export function facingSides(rect: Rect, other: Rect): Side[] {
  const dx = other.x - rect.x + (other.width - rect.width) / 2;
  const dy = other.y - rect.y + (other.height - rect.height) / 2;
  const gapX = Math.abs(dx) - (rect.width + other.width) / 2;
  const gapY = Math.abs(dy) - (rect.height + other.height) / 2;
  const x: Side = dx < 0 ? 'left' : 'right';
  const y: Side = dy < 0 ? 'top' : 'bottom';
  const sides = dy === 0 || (dx !== 0 && gapX >= gapY) ? [x, y] : [y, x];
  return Math.min(gapX, gapY) > 0 ? sides : [sides[0]];
}

// Keep three slots on a 44px note, leaving 4px clear of each rounded corner.
function steps(length: number) {
  return Math.max(0, Math.floor((length / 2 - 4) / GRID_STEP + 1e-5));
}

function snapped(rect: Rect, side: Side, ratio: number): LineAnchor {
  const length = edgeLength(rect, side);
  const count = steps(length);
  const index = Math.max(-count, Math.min(count, Math.round((ratio - 0.5) * length / GRID_STEP)));
  return { side, ratio: length ? 0.5 + index * GRID_STEP / length : 0.5 };
}

export function nearestAnchor(rect: Rect, point: Point, sides: Side[] = ['top', 'bottom', 'left', 'right']): LineAnchor {
  let best = { side: sides[0], ratio: 0.5 };
  let distance = Infinity;
  for (const side of sides) {
    const along = horizontalEdge(side) ? point.x - rect.x : point.y - rect.y;
    const candidate = snapped(rect, side, along / (edgeLength(rect, side) || 1));
    const slot = edgePoint(rect, candidate);
    const d = Math.hypot(point.x - slot.x, point.y - slot.y);
    if (d < distance) { best = candidate; distance = d; }
  }
  return best;
}

function facingPoint(rect: Rect, sides: Side[], anchor?: LineAnchor) {
  const side = anchor && sides.includes(anchor.side) ? anchor.side : sides[0];
  const ratio = anchor && horizontalEdge(anchor.side) === horizontalEdge(side) ? anchor.ratio : 0.5;
  return edgePoint(rect, snapped(rect, side, ratio));
}

function edgePoint(rect: Rect, { side, ratio }: LineAnchor): Point {
  const x = side === 'left' ? 0 : side === 'right' ? 1 : ratio;
  const y = side === 'top' ? 0 : side === 'bottom' ? 1 : ratio;
  return { x: rect.x + rect.width * x, y: rect.y + rect.height * y };
}

export function routeConnector(line: ConnectorLine, cards: Record<CardId, Card>, from: Rect, to: Rect) {
  return computeEdgeAnchors(from, to,
    resolveAnchorCardId(line.fromCardId, cards) === line.fromCardId ? line.startAnchor : undefined,
    resolveAnchorCardId(line.toCardId, cards) === line.toCardId ? line.endAnchor : undefined);
}

export function computeEdgeAnchors(fromRect: Rect, toRect: Rect, start?: LineAnchor, end?: LineAnchor) {
  const sides = facingSides(fromRect, toRect);
  return {
    start: facingPoint(fromRect, sides, start),
    end: facingPoint(toRect, sides.map(side => opposite[side]), end),
  };
}

export function defaultCurveOffset(start: Point, end: Point) {
  return Math.min(100, Math.hypot(end.x - start.x, end.y - start.y) / 4);
}

export function computeCurveOffsetFromPoint(start: Point, end: Point, dragPoint: Point, snapThreshold = 8):
  { style: LineStyle; curveOffset: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const mx = dragPoint.x - (start.x + dx / 2);
  const my = dragPoint.y - (start.y + dy / 2);
  // At t=0.5 the curve travels half the control point's normal displacement.
  const curveOffset = length ? 2 * (my * dx - mx * dy) / length : 0;
  return Math.abs(curveOffset) <= snapThreshold
    ? { style: 'straight', curveOffset: 0 }
    : { style: 'curved', curveOffset };
}

export function buildLinePath(start: Point, end: Point, style: LineStyle, curveOffset?: number) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const center = { x: start.x + dx / 2, y: start.y + dy / 2 };
  const move = `M ${start.x} ${start.y}`;
  const length = Math.hypot(dx, dy);
  const curved = style === 'curved';
  const offset = curved ? curveOffset ?? defaultCurveOffset(start, end) : 0;
  const cx = center.x - (length ? dy / length * offset : 0);
  const cy = center.y + (length ? dx / length * offset : 0);
  return {
    d: curved ? `${move} Q ${cx} ${cy} ${end.x} ${end.y}` : `${move} L ${end.x} ${end.y}`,
    midpoint: { x: (center.x + cx) / 2, y: (center.y + cy) / 2 },
    // End tangent in SVG degrees (clockwise from the positive x-axis).
    tangentAngle: Math.atan2(end.y - cy, end.x - cx) * 180 / Math.PI,
  };
}
