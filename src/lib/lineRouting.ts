import type { Card, CardId, ConnectorLine, LineAnchor, LineStyle } from '../types/workspace';
import type { Point, Rect } from './geometry';

export function resolveAnchorCardId(cardId: CardId, cards: Record<CardId, Card>): CardId {
  const columnId = cards[cardId]?.columnId;
  const column = columnId == null ? undefined : cards[columnId];
  return column?.type === 'column' && column.collapsed ? column.id : cardId;
}

function facingEdge(rect: Rect, dx: number, dy: number, horizontal: boolean): Point {
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  return horizontal
    ? { x: x + Math.sign(dx) * rect.width / 2, y }
    : { x, y: y + Math.sign(dy) * rect.height / 2 };
}

export function nearestAnchor(rect: Rect, point: Point): LineAnchor {
  const x = Math.max(0, Math.min(rect.width, point.x - rect.x));
  const y = Math.max(0, Math.min(rect.height, point.y - rect.y));
  const nearest = Math.min(y, rect.height - y, x, rect.width - x);
  if (nearest === y || nearest === rect.height - y) {
    return { side: nearest === y ? 'top' : 'bottom', ratio: rect.width ? x / rect.width : 0 };
  }
  return { side: nearest === x ? 'left' : 'right', ratio: rect.height ? y / rect.height : 0 };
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
  const dx = toRect.x - fromRect.x + (toRect.width - fromRect.width) / 2;
  const dy = toRect.y - fromRect.y + (toRect.height - fromRect.height) / 2;
  // Prefer the axis with the most clearance between the two facing edges.
  const gapX = Math.abs(dx) - (fromRect.width + toRect.width) / 2;
  const gapY = Math.abs(dy) - (fromRect.height + toRect.height) / 2;
  const horizontal = dy === 0 || (dx !== 0 && gapX >= gapY);
  const directionX = dx === 0 && dy === 0 ? 1 : dx;
  return {
    start: start ? edgePoint(fromRect, start) : facingEdge(fromRect, directionX, dy, horizontal),
    end: end ? edgePoint(toRect, end) : facingEdge(toRect, -directionX, -dy, horizontal),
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
