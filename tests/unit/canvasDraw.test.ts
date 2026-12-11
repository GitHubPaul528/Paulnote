import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_NORMALIZED_WIDTH, MIN_DRAW_BOX, MIN_NORMALIZED_WIDTH, appendWorldPoint, clusterWorldStrokes, computeStrokesBounds, eraseWorldStrokes,
  worldStrokeHitsPoint, worldStrokeToSvgPath, worldStrokesToSketchCard, worldStrokesToSketchCards, type WorldStroke,
} from '../../src/lib/canvasDraw';
import { CanvasDrawOverlay } from '../../src/components/canvas/CanvasDrawOverlay';
import { LeftToolRail } from '../../src/components/chrome/LeftToolRail';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

function stroke(id: string, points: Array<[number, number]>, widthPx = 4, color = '#e5484d'): WorldStroke {
  return { id, color, widthPx, points: points.map(([x, y]) => ({ x, y })) };
}

describe('computeStrokesBounds', () => {
  it('returns null when there are no usable points', () => {
    expect(computeStrokesBounds([])).toBeNull();
    expect(computeStrokesBounds([stroke('a', [])])).toBeNull();
    expect(computeStrokesBounds([stroke('a', [[Number.NaN, 4]])])).toBeNull();
  });

  it('pads the union of every stroke in world coordinates', () => {
    const bounds = computeStrokesBounds([stroke('a', [[100, 200], [300, 260]]), stroke('b', [[-50, 400]])]);
    expect(bounds).toEqual({ x: -66, y: 184, width: 382, height: 232 });
    expect(computeStrokesBounds([stroke('a', [[0, 0], [100, 100]])], 0)).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('grows single points and flat lines to the minimum box around their center', () => {
    expect(computeStrokesBounds([stroke('dot', [[10, 20]])])).toEqual({ x: 10 - MIN_DRAW_BOX / 2, y: 20 - MIN_DRAW_BOX / 2, width: MIN_DRAW_BOX, height: MIN_DRAW_BOX });
    const flat = computeStrokesBounds([stroke('line', [[0, 50], [200, 50]])])!;
    expect(flat).toEqual({ x: -16, y: 26, width: 232, height: MIN_DRAW_BOX });
  });
});

describe('worldStrokesToSketchCard', () => {
  it('returns null for empty input', () => {
    expect(worldStrokesToSketchCard([])).toBeNull();
    expect(worldStrokesToSketchCard([stroke('a', [])])).toBeNull();
  });

  it('normalizes world points into [0, 1] relative to the padded box', () => {
    const card = worldStrokesToSketchCard([stroke('a', [[100, 100], [300, 200]], 4, '#1f2328')])!;
    expect(card).toMatchObject({ x: 84, y: 84, width: 232, minHeight: 132, transparent: true });
    const [first] = card.strokes;
    expect(first.id).toBe('a');
    expect(first.color).toBe('#1f2328');
    expect(first.points[0].x).toBeCloseTo(16 / 232);
    expect(first.points[0].y).toBeCloseTo(16 / 132);
    expect(first.points[1].x).toBeCloseTo(216 / 232);
    expect(first.points[1].y).toBeCloseTo(116 / 132);
    expect(first.width).toBeCloseTo(4 / 232);
    for (const point of first.points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(1);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(1);
    }
  });

  it('maps a normalized point back onto the same world position', () => {
    const card = worldStrokesToSketchCard([stroke('a', [[-500, 40], [-120, 300], [-300, 120]])])!;
    const original = { x: -120, y: 300 };
    const point = card.strokes[0].points[1];
    expect(card.x + point.x * card.width).toBeCloseTo(original.x);
    expect(card.y + point.y * card.minHeight).toBeCloseTo(original.y);
  });

  it('clamps stroke widths and handles single points and flat lines', () => {
    const dot = worldStrokesToSketchCard([stroke('dot', [[0, 0]], 7)])!;
    expect(dot).toMatchObject({ width: MIN_DRAW_BOX, minHeight: MIN_DRAW_BOX });
    expect(dot.strokes[0].points).toEqual([{ x: 0.5, y: 0.5 }]);
    expect(dot.strokes[0].width).toBe(MAX_NORMALIZED_WIDTH);

    const flat = worldStrokesToSketchCard([stroke('line', [[0, 0], [4000, 0]], 2)])!;
    expect(flat.minHeight).toBe(MIN_DRAW_BOX);
    expect(flat.strokes[0].points.every(point => point.y === 0.5)).toBe(true);
    expect(flat.strokes[0].width).toBe(MIN_NORMALIZED_WIDTH);
  });

  it('clusters nearby strokes together and splits distant strokes into separate cards', () => {
    const a = stroke('a', [[0, 0], [40, 20]]);
    const b = stroke('b', [[70, 10], [110, 30]]);
    const c = stroke('c', [[400, 400], [460, 430]]);
    const clusters = clusterWorldStrokes([a, c, b], 48);
    expect(clusters.map(group => group.map(item => item.id))).toEqual([['a', 'b'], ['c']]);

    const cards = worldStrokesToSketchCards([a, c, b], 48);
    expect(cards).toHaveLength(2);
    expect(cards[0].strokes.map(item => item.id)).toEqual(['a', 'b']);
    expect(cards[1].strokes.map(item => item.id)).toEqual(['c']);
    expect(cards.every(card => card.transparent === true)).toBe(true);
  });
});

describe('world stroke helpers', () => {
  it('builds unclamped world paths and erases hit strokes', () => {
    expect(worldStrokeToSvgPath([{ x: -20, y: 500 }])).toBe('M -20 500 L -20 500');
    expect(worldStrokeToSvgPath([{ x: -20, y: 500 }, { x: 30, y: 600 }])).toBe('M -20 500 L 30 600');
    const a = stroke('a', [[0, 0], [100, 0]]);
    const b = stroke('b', [[0, 100], [100, 100]]);
    expect(worldStrokeHitsPoint(a, 50, 5)).toBe(true);
    expect(worldStrokeHitsPoint(a, 50, 40)).toBe(false);
    const list = [a, b];
    expect(eraseWorldStrokes(list, 50, 40)).toBe(list);
    expect(eraseWorldStrokes(list, 50, 98).map(item => item.id)).toEqual(['a']);
    expect(appendWorldPoint(a, { x: 100.2, y: 0 }, 1)).toBe(a);
    expect(appendWorldPoint(a, { x: 120, y: 0 }, 1).points).toHaveLength(3);
  });
});

describe('draw mode UI', () => {
  it('renders the rail toggle with aria-pressed and the Chinese toolbar', () => {
    const canvasRef = { current: null };
    const rail = renderToStaticMarkup(createElement(LeftToolRail, { canvasRef, onOpenTrash: () => {}, drawMode: true, onToggleDraw: () => {} }));
    expect(rail).toMatch(/aria-pressed="true"[^>]*>.*涂鸦/s);
    const overlay = renderToStaticMarkup(createElement(CanvasDrawOverlay, { canvasRef, onExit: () => {} }));
    for (const label of ['画笔', '橡皮', '细', '中', '粗', '撤销', '重做', '放弃', '保存', 'aria-label="红"']) expect(overlay).toContain(label);
    expect(overlay).not.toContain('transition-all');
  });
});

describe('transparent sketch persistence', () => {
  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
  });

  it('creates and reloads a transparent sketch card from drawn world strokes', async () => {
    const store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
    const payload = worldStrokesToSketchCard([stroke('circle', [[400, 300], [480, 260], [520, 340], [420, 380]])])!;
    const id = store.getState().createCard('sketch', {
      x: payload.x, y: payload.y,
      initialData: { width: payload.width, minHeight: payload.minHeight, strokes: payload.strokes, transparent: true },
    });
    store.getState().selectCards([id]);
    expect(store.getState().selectedCardIds).toEqual([id]);
    expect(store.getState().cards[id]).toMatchObject({
      type: 'sketch', x: payload.x, y: payload.y, width: payload.width, minHeight: payload.minHeight, strokes: payload.strokes, transparent: true,
    });

    const saved = JSON.parse(await store.getState().exportBackupJSON());
    expect(saved.snapshot.cards[id]).toMatchObject({ type: 'sketch', transparent: true, strokes: payload.strokes });

    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    expect(reopened.getState().cards[id]).toMatchObject({ type: 'sketch', transparent: true, strokes: payload.strokes, minHeight: payload.minHeight });
  });
});
