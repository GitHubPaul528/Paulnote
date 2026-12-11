import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { alignCards, computeContentBounds, distributeCards, type Alignment } from '../../src/lib/layout';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import { workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';

const rects = [
  { id: 'a', x: -40, y: 70, width: 40, height: 20 },
  { id: 'b', x: 10, y: -30, width: 20, height: 60 },
  { id: 'c', x: 90, y: 20, width: 30, height: 10 },
];

describe('selection layout', () => {
  const cases: [Alignment, number[][]][] = [
    ['left', [[-40, 70], [-40, -30], [-40, 20]]],
    ['centerX', [[20, 70], [30, -30], [25, 20]]],
    ['right', [[80, 70], [100, -30], [90, 20]]],
    ['top', [[-40, -30], [10, -30], [90, -30]]],
    ['middleY', [[-40, 20], [10, 0], [90, 25]]],
    ['bottom', [[-40, 70], [10, 30], [90, 80]]],
  ];
  it.each(cases)('aligns %s on the selection bounds', (mode, coords) => {
    expect(alignCards(rects, mode)).toEqual(coords.map(([x, y], i) => ({ id: rects[i].id, x, y })));
  });

  it('measures the full extent, including negative coordinates', () => {
    expect(computeContentBounds(rects)).toEqual({ minX: -40, minY: -30, maxX: 120, maxY: 90 });
    expect(computeContentBounds([rects[1]])).toEqual({ minX: 10, minY: -30, maxX: 30, maxY: 30 });
    expect(computeContentBounds([])).toBeNull();
    expect(alignCards([], 'left')).toEqual([]);
  });

  it('equalizes horizontal gaps independent of selection order', () => {
    const shuffled = [rects[2], rects[0], rects[1]];
    expect(distributeCards(shuffled, 'horizontal')).toEqual([
      { id: 'a', x: -40, y: 70 }, { id: 'b', x: 35, y: -30 }, { id: 'c', x: 90, y: 20 },
    ]);
    expect(shuffled.map(card => card.id)).toEqual(['c', 'a', 'b']);
  });

  it('equalizes vertical gaps between cards of different heights', () => {
    expect(distributeCards(rects, 'vertical')).toEqual([
      { id: 'b', x: 10, y: -30 }, { id: 'c', x: 90, y: 45 }, { id: 'a', x: -40, y: 70 },
    ]);
  });

  it('keeps the outer edge anchored when an interior card starts farther right', () => {
    const overlap = [
      { ...rects[0], x: 0, width: 10 }, { ...rects[1], x: 45, width: 100 }, { ...rects[2], x: 90, width: 15 },
    ];
    expect(distributeCards(overlap, 'horizontal')).toEqual([
      { id: 'a', x: 0, y: 70 }, { id: 'c', x: 20, y: 20 }, { id: 'b', x: 45, y: -30 },
    ]);
  });

  it.each(['horizontal', 'vertical'] as const)('returns no %s moves below three cards', axis => {
    for (const count of [0, 1, 2]) expect(distributeCards(rects.slice(0, count), axis)).toEqual([]);
  });
});

it('maps workspace shortcuts and preserves input, textarea and rich text editing', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, target: null };
  const duplicate = { ...base, key: 'd', code: 'KeyD', ctrlKey: true };
  const fit = { ...base, key: '!', code: 'Digit1', shiftKey: true };
  expect(workspaceShortcut(duplicate)).toBe('duplicate');
  expect(workspaceShortcut({ ...duplicate, ctrlKey: false, metaKey: true })).toBe('duplicate');
  expect(workspaceShortcut(fit)).toBe('fit');
  expect(workspaceShortcut({ ...fit, ctrlKey: true })).toBeUndefined();
  expect(workspaceShortcut({ ...duplicate, shiftKey: true })).toBeUndefined();
  for (const selector of ['input', 'textarea', '[contenteditable]']) {
    const target = Object.assign(new EventTarget(), {
      closest: (query: string) => query.split(', ').includes(selector) ? { getAttribute: () => 'true' } : null,
    });
    expect(workspaceShortcut({ ...duplicate, target })).toBeUndefined();
    expect(workspaceShortcut({ ...fit, target })).toBeUndefined();
  }
});

it('duplicates selected content cards once in a single undo step and round-trips tints', async () => {
  await replaceWorkspace(createSeed(), []);
  const store = createWorkspaceStore();
  const state = store.getState;
  await state().hydrateFromIDB();
  const s = state();
  const column = s.createCard('column', {});
  const board = s.createCard('board', {});
  const todo = s.createCard('todo', { x: -20, y: 30, initialData: {
    items: [{ id: 'task', text: 'Review', done: true }],
  } });
  s.updateCard(todo, { tint: 'sage' });
  const note = s.createCard('note', { columnId: column, initialData: { html: 'Draft' } });
  const originals = state().cards;
  const copies = s.duplicateCards([column, todo, board, note, todo, 'missing']);
  expect(copies).toHaveLength(2);
  expect(state().selectedCardIds).toEqual(copies);
  expect(state().cards[copies[0]]).toMatchObject({ x: 4, y: 54, tint: 'sage',
    items: [{ id: expect.not.stringMatching(/^task$/), text: 'Review', done: true }] });
  expect(state().cards[copies[1]]).toMatchObject({ html: 'Draft', columnId: column, order: 1 });
  s.undo();
  expect(state().cards).toEqual(originals);
  s.redo();
  const backup = await s.exportBackupJSON();
  const reopened = createWorkspaceStore();
  await reopened.getState().hydrateFromIDB();
  expect(reopened.getState().cards[copies[0]].tint).toBe('sage');
  reopened.getState().updateCard(copies[0], { tint: 'default' });
  await reopened.getState().exportBackupJSON();
  expect(await reopened.getState().importBackupJSON(backup)).toEqual({ ok: true });
  expect(reopened.getState().cards[copies[0]].tint).toBe('sage');
});
