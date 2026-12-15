import { describe, expect, it } from 'vitest';
import { facingSides, nearestAnchor, buildLinePath, computeCurveOffsetFromPoint, computeEdgeAnchors, resolveAnchorCardId } from '../../src/lib/lineRouting';
import type { Card, ColumnCard, NoteCard } from '../../src/types/workspace';

const note: NoteCard = {
  id: 'note', type: 'note', boardId: 'home', columnId: null, order: 0,
  x: 0, y: 0, width: 100, zIndex: 1, createdAt: 0, updatedAt: 0, html: '',
};
const column: ColumnCard = { ...note, id: 'column', type: 'column', columnId: null, title: '', collapsed: false };

describe('resolveAnchorCardId', () => {
  const cards: Record<string, Card> = { note, column, child: { ...note, id: 'child', columnId: column.id } };
  it('keeps a free card as its own anchor', () => {
    expect(resolveAnchorCardId('note', cards)).toBe('note');
  });
  it('anchors to the individual child in an expanded column', () => {
    expect(resolveAnchorCardId('child', cards)).toBe('child');
  });
  it('substitutes the collapsed column without changing the stored child endpoint', () => {
    expect(resolveAnchorCardId('child', { ...cards, column: { ...column, collapsed: true } })).toBe('column');
    expect(cards.child.columnId).toBe('column');
  });
});

describe('computeEdgeAnchors', () => {
  const rect = { x: -20, y: 10, width: 100, height: 60 };
  it('joins the facing sides of two different-width column children', () => {
    const target = { x: 200, y: 0, width: 140, height: 100 };
    const start = { x: 80, y: 40 };
    const end = { x: 200, y: 50 };
    expect(computeEdgeAnchors(rect, target)).toEqual({ start, end });
    expect(computeEdgeAnchors(target, rect)).toEqual({ start: end, end: start });
  });
  it('joins the bottom and top of vertically stacked cards', () => {
    const target = { ...rect, x: 0, y: 130 };
    expect(computeEdgeAnchors(rect, target)).toEqual({ start: { x: 30, y: 70 }, end: { x: 50, y: 130 } });
  });
  it('uses the axis with the greater edge clearance for diagonal pairs', () => {
    expect(computeEdgeAnchors(rect, { ...rect, x: -240, y: -90 })).toEqual({
      start: { x: -20, y: 40 }, end: { x: -140, y: -60 },
    });
    expect(computeEdgeAnchors(rect, { ...rect, x: -140, y: -190 })).toEqual({
      start: { x: 30, y: 10 }, end: { x: -90, y: -130 },
    });
  });
  it('uses distinct edge midpoints when both children resolve to one header', () => {
    expect(computeEdgeAnchors(rect, rect)).toEqual({ start: { x: 80, y: 40 }, end: { x: -20, y: 40 } });
  });
});

describe('computeCurveOffsetFromPoint', () => {
  const start = { x: 10, y: -10 };
  const end = { x: 70, y: 70 };
  it.each([
    [{ x: 24, y: 42 }, 40],
    [{ x: 56, y: 18 }, -40],
  ] as const)('places the midpoint on the dragged side at %o', (point, expectedOffset) => {
    const bend = computeCurveOffsetFromPoint(start, end, point);
    expect(bend).toEqual({ style: 'curved', curveOffset: expectedOffset });
    expect(buildLinePath(start, end, bend.style, bend.curveOffset).midpoint).toEqual(point);
  });
  it('ignores displacement along the line', () => {
    expect(computeCurveOffsetFromPoint(start, end, { x: 54, y: 82 }).curveOffset).toBe(40);
  });
  it('snaps inclusively on either side and respects a custom threshold', () => {
    for (const y of [-4, 0, 4]) {
      expect(computeCurveOffsetFromPoint(start, { x: 70, y: -10 }, { x: 40, y: -10 + y }))
        .toEqual({ style: 'straight', curveOffset: 0 });
    }
    expect(computeCurveOffsetFromPoint(start, end, { x: 24, y: 42 }, 40))
      .toEqual({ style: 'straight', curveOffset: 0 });
  });
  it('returns a straight line for coincident anchors', () => {
    expect(computeCurveOffsetFromPoint(start, start, end)).toEqual({ style: 'straight', curveOffset: 0 });
  });
});

describe('buildLinePath', () => {
  const start = { x: 0, y: 0 };
  const end = { x: 80, y: 0 };
  it('places the straight label halfway along the segment and ignores curvature', () => {
    expect(buildLinePath(start, end, 'straight', -60)).toEqual({
      d: 'M 0 0 L 80 0', midpoint: { x: 40, y: 0 }, tangentAngle: 0,
    });
  });
  it('places the curved label on the quadratic at t=0.5', () => {
    const path = buildLinePath(start, end, 'curved');
    expect(path.d).toBe('M 0 0 Q 40 20 80 0');
    expect(path.midpoint).toEqual({ x: 40, y: 10 });
    expect(path.tangentAngle).toBeCloseTo(-26.565);
  });
  it('flips and scales the arc perpendicular to a vertical segment', () => {
    const path = buildLinePath(start, { x: 0, y: 60 }, 'curved', -30);
    expect(path).toEqual({ d: 'M 0 0 Q 30 30 0 60', midpoint: { x: 15, y: 30 }, tangentAngle: 135 });
  });
  it('preserves an explicit zero offset', () => {
    expect(buildLinePath(start, end, 'curved', 0).midpoint).toEqual({ x: 40, y: 0 });
  });
  it('returns finite geometry for touching endpoints', () => {
    expect(buildLinePath(start, start, 'curved', 50)).toEqual({
      d: 'M 0 0 Q 0 0 0 0', midpoint: start, tangentAngle: 0,
    });
  });
});

describe('grid-spaced connector anchors', () => {
  const box = { x: 20, y: 40, width: 200, height: 100 };
  it.each([
    [70, 45, 'top', 0.23], [170, 134, 'bottom', 0.77],
    [23, 60, 'left', 0.14], [218, 120, 'right', 0.86],
    [20, 40, 'top', 0.05], [220, 140, 'bottom', 0.95],
  ] as const)('projects %i,%i to the closest slot on %s', (x,y,side,ratio) => {
    const anchor = nearestAnchor(box, { x,y });
    expect(anchor.side).toBe(side);
    expect(anchor.ratio).toBeCloseTo(ratio);
  });
  it('spaces slots from the midpoint and handles tiny or fractional edges', () => {
    const ys = [40, 70, 90, 110, 140].map(y => box.y + nearestAnchor(box, { x: 20, y }, ['left']).ratio * box.height);
    expect(ys).toEqual([54,72,90,108,126]);
    expect(nearestAnchor({ ...box, width: 10 }, { x: 21, y: 40 }, ['top']).ratio).toBe(0.5);
    expect(nearestAnchor({ ...box, height: 44 }, { x: 220, y: 40 }, ['right']).ratio).toBeCloseTo(4/44);
    expect(nearestAnchor({ ...box, height: 53.99999 }, { x: 220, y: 40 }, ['right']).ratio).toBeCloseTo(1/6);
  });
  it('keeps a manual offset on reversal and re-snaps after resizing without changing the saved ratio', () => {
    const anchor = { side: 'left', ratio: 0.7 } as const;
    const other = { ...box, x: 400 };
    expect(computeEdgeAnchors(box, other, undefined, anchor).end).toEqual({ x: 400, y: 108 });
    expect(computeEdgeAnchors(other, box, undefined, anchor).end).toEqual({ x: 220, y: 108 });
    expect(computeEdgeAnchors(other, { ...box, height: 200 }, undefined, anchor).end).toEqual({ x: 220, y: 176 });
    expect(anchor.ratio).toBe(0.7);
  });
  it('changes both manual ends on axis changes and only offers reachable slots', () => {
    const other = { ...box, y: -180 };
    expect(facingSides(box, other)).toEqual(['top']);
    expect(computeEdgeAnchors(box, other, { side: 'right', ratio: 0.2 }, { side: 'left', ratio: 0.8 }))
      .toEqual({ start: { x: 120, y: 40 }, end: { x: 120, y: -80 } });
    expect(facingSides(box, { ...other, x: 450 })).toEqual(['right', 'top']);
  });
});
