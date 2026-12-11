import { describe, expect, it } from 'vitest';
import { GRID_STEP, rectFromPoints, rectsIntersect, screenToWorld, snapToGrid, snapToGridValue, worldToScreen, zoomAroundPoint } from '../../src/lib/geometry';

const view = { x: -17, y: 200, zoom: 0.75 };
describe('canvas geometry', () => {
  it('converts between canvas-relative screen pixels and world units', () => {
    expect(worldToScreen(-100, 40, view)).toEqual({ x: -92, y: 230 });
    expect(screenToWorld(-92, 230, view)).toEqual({ x: -100, y: 40 });
  });
  it.each([[0.01, 0.2], [1.25, 1.25], [4, 2]])('anchors the cursor while zooming to %s', (requested, expected) => {
    const world = screenToWorld(138, 51, view);
    const next = zoomAroundPoint(138, 51, requested, view);
    expect(next.zoom).toBe(expected);
    const cursor = worldToScreen(world.x, world.y, next);
    expect(cursor.x).toBeCloseTo(138);
    expect(cursor.y).toBeCloseTo(51);
  });
  it('normalizes reverse drags and includes touching edges', () => {
    const rect = rectFromPoints({ x: 10, y: -2 }, { x: -10, y: -5 });
    expect(rect).toEqual({ x: -10, y: -5, width: 20, height: 3 });
    expect(rectsIntersect(rect, { x: 10, y: -2, width: 1, height: 1 })).toBe(true);
    expect(rectsIntersect(rect, { x: 10.1, y: -2, width: 1, height: 1 })).toBe(false);
  });
  it('snaps coordinates onto the 18px dot-grid without -0', () => {
    expect(GRID_STEP).toBe(18);
    expect(snapToGridValue(-2)).toBe(0);
    expect(Object.is(snapToGridValue(-2), -0)).toBe(false);
    expect(snapToGrid({ x: 40, y: -28 })).toEqual({ x: 36, y: -36 });
  });
});
