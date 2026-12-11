import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SKETCH_COLORS,
  SKETCH_WIDTHS,
  SketchCard,
  addSketchStroke,
  appendSketchPoint,
  applySketchEdit,
  clearSketchStrokes,
  cloneSketchStrokes,
  eraseSketchStroke,
  sameSketchStrokes,
  sketchPointFromRect,
  sketchSurfaceScale,
  undoSketchEdit,
  createSketchSession,
  fitSketchSheet,
  sketchSessionEdit,
  sketchSessionRedo,
  sketchSessionUndo,
  sketchSurfaceClass,
} from '../../src/components/cards/SketchCard';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import { strokePointsToSvgPath } from '../../src/lib/imageEdit';
import type { ImageStroke, SketchCard as SketchData } from '../../src/types/workspace';

function sketchFixture(patch: Partial<SketchData> = {}): SketchData {
  return {
    id: 'sketch-1', boardId: 'home', columnId: null, order: 0, type: 'sketch',
    x: 0, y: 0, width: 240, zIndex: 1, strokes: [], createdAt: 1, updatedAt: 1, ...patch,
  };
}

const line = (id: string, color: string, width = 0.02): ImageStroke => ({
  id,
  color,
  width,
  points: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }],
});

describe('sketch stroke edits', () => {
  it('exposes the drawing palette in Chinese', () => {
    expect(SKETCH_COLORS.map(item => item.label)).toEqual(['黑', '红', '蓝', '绿', '橙']);
    expect(SKETCH_COLORS.map(item => item.value)).toEqual(['black', 'red', 'blue', 'green', 'orange']);
    expect(SKETCH_WIDTHS.map(item => [item.label, item.value])).toEqual([['细', 0.006], ['中', 0.012], ['粗', 0.022]]);
  });

  it('clamps a pointer into the normalized sketch square', () => {
    expect(sketchPointFromRect(10, 20, { left: 0, top: 0, width: 100, height: 50 })).toEqual({ x: 0.1, y: 0.4 });
    expect(sketchPointFromRect(-10, 999, { left: 0, top: 0, width: 100, height: 50 })).toEqual({ x: 0, y: 1 });
    expect(sketchPointFromRect(Number.NaN, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
    expect(sketchSurfaceScale(200, 100)).toBe(0.5);
    expect(sketchSurfaceScale(0, 40)).toBe(1);
  });

  it('adds, samples, undoes, erases and clears strokes without mutating earlier lists', () => {
    const points = [{ x: 0.2, y: 0.3 }];
    const sampled = appendSketchPoint(points, { x: 0.2001, y: 0.3 });
    expect(sampled).toBe(points);
    const extended = appendSketchPoint(points, { x: 0.25, y: 0.3 });
    expect(extended).toEqual([{ x: 0.2, y: 0.3 }, { x: 0.25, y: 0.3 }]);
    expect(points).toHaveLength(1);

    const first = line('a', 'black');
    const second = { id: 'b', color: 'red', width: 0.02, points: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }] };
    let history: ImageStroke[][] = [];
    let current: ImageStroke[] = [];
    const edit = (next: ImageStroke[]) => {
      const applied = applySketchEdit(history, current, next);
      history = applied.history;
      current = applied.strokes;
    };

    edit(addSketchStroke(current, { ...first, points: first.points.map(point => ({ ...point })) }));
    first.points[0].x = 9;
    expect(current[0].points[0].x).toBe(0);
    expect(addSketchStroke(current, { id: '', color: 'black', width: 0.01, points: [{ x: 0, y: 0 }] })).toBe(current);
    edit(addSketchStroke(current, second));
    expect(current.map(stroke => stroke.id)).toEqual(['a', 'b']);
    expect(applySketchEdit(history, current, current).history).toBe(history);

    const undone = undoSketchEdit(history, current);
    history = undone.history;
    current = undone.strokes;
    expect(current.map(stroke => stroke.id)).toEqual(['a']);
    expect(history).toEqual([[]]);

    edit(addSketchStroke(current, second));
    const erased = eraseSketchStroke(current, 0.5, 0.5, 1);
    expect(erased.map(stroke => stroke.id)).toEqual(['a']);
    expect(current.map(stroke => stroke.id)).toEqual(['a', 'b']);
    expect(eraseSketchStroke(erased, 0.5, 0.95, 1)).toBe(erased);
    edit(erased);

    edit(clearSketchStrokes(current));
    expect(current).toEqual([]);
    expect(clearSketchStrokes(current)).toBe(current);
    const restored = undoSketchEdit(history, current);
    expect(restored.strokes.map(stroke => stroke.id)).toEqual(['a']);
    const stuck = undoSketchEdit([], restored.strokes);
    expect(stuck.strokes).toBe(restored.strokes);
    expect(stuck.history).toEqual([]);
    expect(sameSketchStrokes(cloneSketchStrokes(restored.strokes), restored.strokes)).toBe(true);
    expect(sameSketchStrokes(restored.strokes, [])).toBe(false);
  });
});

describe('sketch card markup', () => {
  it('shows the empty hint, saved strokes, and caption without the drawing toolbar', () => {
    const empty = renderToStaticMarkup(createElement(SketchCard, { card: sketchFixture() }));
    expect(empty).toContain('双击开始绘制');
    expect(empty).toContain('绘制');
    expect(empty).toContain('说明');
    expect(empty).toContain('viewBox="0 0 1 1"');
    expect(empty).toContain('preserveAspectRatio="none"');
    expect(empty).not.toContain('画笔');

    const stroke = line('stroke-a', 'black', 0.012);
    const filled = renderToStaticMarkup(createElement(SketchCard, {
      card: sketchFixture({ strokes: [stroke], caption: '门口草图' }),
    }));
    expect(filled).toContain('门口草图');
    expect(filled).toContain(strokePointsToSvgPath(stroke.points));
    expect(filled).not.toContain('双击开始绘制');
    expect(filled).not.toContain('画笔');
  });

  it('rests on crisp white paper instead of the gray slot surface', () => {
    const paper = renderToStaticMarkup(createElement(SketchCard, { card: sketchFixture() }));
    expect(paper).toContain('data-sketch-surface="paper"');
    expect(paper).toContain('bg-[var(--bg-card)]');
    expect(paper).not.toContain('bg-[var(--bg-column-slot)]');
    expect(sketchSurfaceClass(false, false)).toContain('bg-[var(--bg-card)]');
    expect(sketchSurfaceClass(false, true)).toContain('rounded-t-[var(--radius-card)]');
  });

  it('renders transparent Draw overlays without paper or the empty placeholder', () => {
    const empty = renderToStaticMarkup(createElement(SketchCard, { card: sketchFixture({ transparent: true }) }));
    expect(empty).toContain('data-sketch-surface="transparent"');
    expect(empty).toContain('data-transparent="true"');
    expect(empty).not.toContain('双击开始绘制');
    expect(empty).not.toContain('bg-[var(--bg-column-slot)]');
    expect(sketchSurfaceClass(true, false)).toContain('bg-transparent');
    expect(sketchSurfaceClass(true, false)).not.toContain('bg-[var(--bg-card)]');

    const stroke = line('stroke-a', 'blue', 0.012);
    const inked = renderToStaticMarkup(createElement(SketchCard, { card: sketchFixture({ transparent: true, strokes: [stroke] }) }));
    expect(inked).toContain(strokePointsToSvgPath(stroke.points));
    expect(inked).toContain('aria-label="手绘草图"');
    expect(inked).toContain('绘制');
  });
});

describe('sketch modal session', () => {
  it('undoes, redoes and drops the redo branch on a new edit', () => {
    const first = line('a', 'black');
    const second = { ...line('b', 'red'), points: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }] };
    const seed = [first];
    let session = createSketchSession(seed);
    expect(session.present).not.toBe(seed);
    expect(sameSketchStrokes(session.present, seed)).toBe(true);
    expect(sketchSessionUndo(session)).toBe(session);
    expect(sketchSessionRedo(session)).toBe(session);
    expect(sketchSessionEdit(session, session.present)).toBe(session);

    session = sketchSessionEdit(session, addSketchStroke(session.present, second));
    expect(session.present.map(stroke => stroke.id)).toEqual(['a', 'b']);
    session = sketchSessionEdit(session, clearSketchStrokes(session.present));
    expect(session.present).toEqual([]);
    expect(session.past).toHaveLength(2);

    session = sketchSessionUndo(session);
    expect(session.present.map(stroke => stroke.id)).toEqual(['a', 'b']);
    session = sketchSessionUndo(session);
    expect(session.present.map(stroke => stroke.id)).toEqual(['a']);
    expect(session.future).toHaveLength(2);

    session = sketchSessionRedo(session);
    expect(session.present.map(stroke => stroke.id)).toEqual(['a', 'b']);
    expect(session.future).toHaveLength(1);

    session = sketchSessionEdit(session, eraseSketchStroke(session.present, 0.5, 0.2, 1));
    expect(session.present.map(stroke => stroke.id)).toEqual(['a']);
    expect(session.future).toEqual([]);
    expect(sketchSessionRedo(session)).toBe(session);
  });

  it('fits the drawing sheet inside the viewport cap while keeping the card aspect', () => {
    expect(fitSketchSheet(2000, 2000, 0.6)).toEqual({ width: 960, height: 576 });
    expect(fitSketchSheet(2000, 2000, 1)).toEqual({ width: 640, height: 640 });
    expect(fitSketchSheet(1000, 500, 0.5)).toEqual({ width: 740, height: 370 });
    expect(fitSketchSheet(2000, 2000, 0)).toEqual({ width: 960, height: 640 });
    expect(fitSketchSheet(2000, 2000, Number.NaN)).toEqual({ width: 960, height: 640 });
  });
});

describe('sketch modal toolbar copy', () => {
  it('keeps the Chinese palette available for the floating pill', () => {
    expect(SKETCH_COLORS).toHaveLength(5);
    expect(SKETCH_WIDTHS.map(item => item.label)).toEqual(['细', '中', '粗']);
  });
});

describe('sketch card persistence', () => {
  let store: ReturnType<typeof createWorkspaceStore>;
  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
  });
  afterEach(async () => {
    await store.getState().exportBackupJSON();
  });

  it('persists added, undone, erased and cleared strokes with the caption', async () => {
    const id = store.getState().createCard('sketch', {});
    expect(store.getState().cards[id]).toMatchObject({ type: 'sketch', strokes: [] });

    const first = line('stroke-a', 'black', 0.012);
    const second = line('stroke-b', 'red', 0.022);
    const added = addSketchStroke(addSketchStroke([], first), second);
    store.getState().updateCard(id, { strokes: added, caption: '门口草图' });
    expect(store.getState().cards[id]).toMatchObject({ strokes: added, caption: '门口草图' });

    store.getState().undo();
    expect(store.getState().cards[id]).toMatchObject({ type: 'sketch', strokes: [] });
    store.getState().redo();
    expect(store.getState().cards[id]).toMatchObject({ strokes: added, caption: '门口草图' });

    const erased = eraseSketchStroke(added, 0.2, 0.5, 1);
    expect(erased.map(stroke => stroke.id)).toEqual(['stroke-a']);
    store.getState().updateCard(id, { strokes: erased });
    expect(store.getState().cards[id]).toMatchObject({ strokes: erased, caption: '门口草图' });

    store.getState().updateCard(id, { strokes: clearSketchStrokes(erased) });
    expect(store.getState().cards[id]).toMatchObject({ strokes: [] });
    store.getState().undo();
    expect(store.getState().cards[id]).toMatchObject({ strokes: erased });

    const kept = cloneSketchStrokes(erased);
    store.getState().updateCard(id, { strokes: kept, caption: '门口草图' });
    const saved = JSON.parse(await store.getState().exportBackupJSON());
    expect(saved.snapshot.cards[id]).toMatchObject({ type: 'sketch', strokes: kept, caption: '门口草图' });

    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    const card = reopened.getState().cards[id];
    expect(card).toMatchObject({ type: 'sketch', strokes: kept, caption: '门口草图' });
    if (card.type !== 'sketch') throw new Error('expected a sketch card');
    expect(sameSketchStrokes(card.strokes, kept)).toBe(true);
  });

  it('commits a modal session as one undoable edit and keeps transparent overlays transparent', async () => {
    const id = store.getState().createCard('sketch', {});
    store.getState().updateCard(id, { transparent: true });
    let session = createSketchSession([]);
    session = sketchSessionEdit(session, addSketchStroke(session.present, line('s1', 'black')));
    session = sketchSessionEdit(session, addSketchStroke(session.present, line('s2', 'red')));
    store.getState().updateCard(id, { strokes: session.present });
    expect(store.getState().cards[id]).toMatchObject({ transparent: true, strokes: session.present });

    store.getState().undo();
    expect(store.getState().cards[id]).toMatchObject({ transparent: true, strokes: [] });
    store.getState().redo();

    await store.getState().exportBackupJSON();
    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    const card = reopened.getState().cards[id];
    if (card.type !== 'sketch') throw new Error('expected a sketch card');
    expect(card.transparent).toBe(true);
    expect(card.strokes.map(stroke => stroke.id)).toEqual(['s1', 's2']);
  });
});
