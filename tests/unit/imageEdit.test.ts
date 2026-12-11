import { describe, expect, it } from 'vitest';
import {
  applyCropDrag,
  normalizeCropRect,
  remapAnnotations,
  strokeHitsPoint,
  strokePointsToSvgPath,
  transformedDimensions,
} from '../../src/lib/imageEdit';
import type { ImageStroke } from '../../src/types/workspace';

describe('normalizeCropRect', () => {
  it('keeps a valid box and is idempotent', () => {
    const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(normalizeCropRect(rect)).toEqual(rect);
    expect(normalizeCropRect(normalizeCropRect(rect))).toEqual(rect);
  });

  it('clamps the origin and enforces the minimum size', () => {
    expect(normalizeCropRect({ x: -0.4, y: -0.2, width: 0.5, height: 0.25 })).toEqual({ x: 0, y: 0, width: 0.5, height: 0.25 });
    expect(normalizeCropRect({ x: 0.2, y: 0.2, width: 0.01, height: -3 })).toEqual({ x: 0.2, y: 0.2, width: 0.05, height: 0.05 });
  });

  it('pulls an overflowing box back inside the unit square', () => {
    expect(normalizeCropRect({ x: 0.9, y: 2, width: 0.5, height: 0.2 })).toEqual({ x: 0.5, y: 0.8, width: 0.5, height: 0.2 });
    expect(normalizeCropRect({ x: 0.98, y: 0.99, width: 0.01, height: 4 })).toEqual({ x: 0.95, y: 0, width: 0.05, height: 1 });
    const repaired = normalizeCropRect({ x: Number.NaN, y: Number.POSITIVE_INFINITY, width: Number.NaN, height: Number.NaN });
    expect(repaired).toEqual({ x: 0, y: 0, width: 0.05, height: 0.05 });
    expect(normalizeCropRect(repaired)).toEqual(repaired);
  });
});

describe('transformedDimensions', () => {
  it('swaps sides for 90 and 270 degrees and preserves 0 and 180', () => {
    expect(transformedDimensions(640, 480, 0)).toEqual({ width: 640, height: 480 });
    expect(transformedDimensions(640, 480, 90)).toEqual({ width: 480, height: 640 });
    expect(transformedDimensions(640, 480, 180)).toEqual({ width: 640, height: 480 });
    expect(transformedDimensions(640, 480, 270)).toEqual({ width: 480, height: 640 });
    expect(transformedDimensions(640, 480, -90)).toEqual(transformedDimensions(640, 480, 270));
    expect(transformedDimensions(640, 480, 450)).toEqual(transformedDimensions(640, 480, 90));
  });

  it('applies a normalized crop after rotation', () => {
    expect(transformedDimensions(640, 480, 90, { x: 0, y: 0.25, width: 0.5, height: 0.5 })).toEqual({ width: 240, height: 320 });
    expect(transformedDimensions(200, 100, 0, { x: 0.98, y: 0.98, width: 0.01, height: 0.01 })).toEqual({ width: 10, height: 5 });
    expect(transformedDimensions(0, 480, 90)).toEqual({ width: 0, height: 0 });
  });
});

describe('strokePointsToSvgPath', () => {
  it('builds a smooth quadratic path and clamps normalized coordinates', () => {
    expect(strokePointsToSvgPath([])).toBe('');
    expect(strokePointsToSvgPath([{ x: Number.NaN, y: 0 }])).toBe('');
    expect(strokePointsToSvgPath([{ x: 0.25, y: 0.5 }])).toBe('M 0.25 0.5');
    expect(strokePointsToSvgPath([{ x: -1, y: 0.5 }, { x: 2, y: 0.5 }])).toBe('M 0 0.5 L 1 0.5');
    expect(strokePointsToSvgPath([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }])).toBe('M 0 0 Q 1 0 1 0.5 L 1 1');
    expect(strokePointsToSvgPath([
      { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0 },
    ])).toBe('M 0 0 Q 0 1 0.5 1 Q 1 1 1 0.5 L 1 0');
  });
});

describe('annotation editing helpers', () => {
  const stroke: ImageStroke = { id: 'stroke-1', color: 'red', width: 0.01, points: [{ x: 0, y: 0 }, { x: 0, y: 1 }] };

  it('remaps strokes through rotation and crop', () => {
    expect(remapAnnotations([stroke], { rotationDeg: 90, flipH: false, flipV: false })).toEqual([{
      id: 'stroke-1', color: 'red', width: 0.01, points: [{ x: 1, y: 0 }, { x: 0, y: 0 }],
    }]);
    expect(remapAnnotations([{ ...stroke, points: [{ x: 0.2, y: 0.4 }] }], { rotationDeg: 0, flipH: true, flipV: false })).toEqual([{
      id: 'stroke-1', color: 'red', width: 0.01, points: [{ x: 0.8, y: 0.4 }],
    }]);
    expect(remapAnnotations([{ ...stroke, points: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.75 }] }], {
      rotationDeg: 0, flipH: false, flipV: false, crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    })).toEqual([{
      id: 'stroke-1', color: 'red', width: 0.02, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    }]);
    expect(remapAnnotations(undefined, { rotationDeg: 0, flipH: false, flipV: false })).toBeUndefined();
  });

  it('drags crop corners and hits a stroke', () => {
    expect(applyCropDrag({ x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, 'se', 0.1, 0.1)).toEqual({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
    const shrunk = applyCropDrag({ x: 0, y: 0, width: 1, height: 1 }, 'nw', 0.2, 0.1);
    expect(shrunk.x).toBeCloseTo(0.2);
    expect(shrunk.y).toBeCloseTo(0.1);
    expect(shrunk.width).toBeCloseTo(0.8);
    expect(shrunk.height).toBeCloseTo(0.9);
    expect(applyCropDrag({ x: 0.1, y: 0.2, width: 0.3, height: 0.3 }, 'move', 0.7, -1)).toEqual({ x: 0.7, y: 0, width: 0.3, height: 0.3 });
    expect(strokeHitsPoint({ width: 0.01, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, 0.5, 0.01)).toBe(true);
    expect(strokeHitsPoint({ width: 0.01, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, 0.5, 0.2)).toBe(false);
  });
});
