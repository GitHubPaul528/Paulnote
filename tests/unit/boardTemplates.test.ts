import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyBoardTemplate, BOARD_TEMPLATES } from '../../src/lib/boardTemplates';
import { cardSchema } from '../../src/lib/backup';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
// Node has no DOM. The browser suite checks the resulting markup after real sanitization.
vi.mock('dompurify', () => ({ default: { sanitize: (html: string) => html } }));

let store: ReturnType<typeof createWorkspaceStore>;

beforeEach(async () => {
  await replaceWorkspace(createSeed(), []);
  store = createWorkspaceStore();
  await store.getState().hydrateFromIDB();
});

afterEach(async () => {
  await store.getState().exportBackupJSON();
  vi.restoreAllMocks();
});

function makeBoard() {
  const id = store.getState().createCard('board', { boardId: 'home' });
  const card = store.getState().cards[id];
  if (card.type !== 'board') throw new Error('Expected a board card');
  return card.targetBoardId;
}

function cardsOn(boardId: string) {
  return Object.values(store.getState().cards).filter(card => card.boardId === boardId);
}

it('lists four reusable spatial layouts', () => {
  expect(BOARD_TEMPLATES.map(t => t.title)).toEqual(['双栏对照', '任务看板', '优先级四象限', '中心发散']);
});

it.each(BOARD_TEMPLATES)('inserts $title on a populated home board in one undo step', layout => {
  const state = store.getState();
  state.createCard('note', { boardId: 'home', x: 400, y: 80, initialData: { html: 'existing', minHeight: 510 } });
  const before = store.getState();
  expect(applyBoardTemplate('home', layout.id, store).ok).toBe(true);
  const cards = cardsOn('home').filter(c => !before.cards[c.id]);
  const roots = cards.filter(c => !c.columnId);
  expect(roots).toHaveLength(layout.slots.length);
  expect(roots.map(c => c.tint)).toEqual(layout.slots.map(s => s.tint));
  expect(roots.every(c => c.topStripColor)).toBe(true);
  expect(roots.every(c => c.y >= 638)).toBe(true);
  if (layout.columns) {
    expect(roots.map(c => c.type === 'column' && c.title)).toEqual(layout.slots.map(s => s.title));
    for (const c of roots) {
      expect(c.textStyle?.bold).toBe(true);
      const children = cards.filter(n => n.columnId === c.id);
      expect(children).toMatchObject([{ type: 'note', html: '', tint: expect.any(String) }]);
      expect(cardSchema.parse(children[0]).tint).toBe(c.tint + '-soft');
    }
  } else {
    expect(roots.map(c => c.type === 'note' && c.html.replace(/<[^>]*>/g, ''))).toEqual(layout.slots.map(s => s.title));
    expect(roots.every(c => c.type === 'note' && c.html.includes('<strong>'))).toBe(true);
    const lines = Object.values(store.getState().lines);
    expect(lines).toHaveLength(4);
    expect(lines.every(l => l.fromCardId === roots[0].id)).toBe(true);
    expect(lines.map(l => l.toCardId)).toEqual(roots.slice(1).map(c => c.id));
  }
  state.undo();
  expect(store.getState().cards).toEqual(before.cards);
  expect(store.getState().lines).toEqual(before.lines);
  expect(store.getState().boards.home.viewport).toEqual(before.boards.home.viewport);
  state.redo();
  expect(cardsOn('home').filter(c => !before.cards[c.id])).toEqual(cards);
});

it('keeps repeated layouts on their own sub-board without overlap', () => {
  for (const t of BOARD_TEMPLATES) {
    const id = makeBoard();
    expect(applyBoardTemplate(id, t.id, store).ok).toBe(true);
    const first = cardsOn(id).filter(c => !c.columnId);
    expect(applyBoardTemplate(id, t.id, store).ok).toBe(true);
    const second = cardsOn(id).filter(c => !c.columnId && !first.some(a => a.id === c.id));
    expect(Math.min(...second.map(c => c.y))).toBeGreaterThan(Math.max(...first.map(c => c.y + 90)));
  }
  expect(cardsOn('home')).toHaveLength(4);
});
