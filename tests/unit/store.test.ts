import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorkspaceStore, formatCounts, getBoardCounts, getColumnCounts, normalizeURL } from '../../src/store/useWorkspaceStore';
import { createSeed } from '../../src/store/seed';
import { getAsset, getAssetObjectURL, putAsset, readBackupData, replaceWorkspace } from '../../src/lib/idb';

let store: ReturnType<typeof createWorkspaceStore>;
const state = () => store.getState();
function target(id: string) {
  const card = state().cards[id];
  if (card.type !== 'board') throw new Error('Expected a board card');
  return card.targetBoardId;
}
beforeEach(async () => {
  await replaceWorkspace(createSeed(), []);
  store = createWorkspaceStore();
  await state().hydrateFromIDB();
});
afterEach(async () => {
  vi.useRealTimers();
  await state().exportBackupJSON();
  vi.restoreAllMocks();
});

it('persists all seven card variants and only hydrates once', async () => {
  const s = state();
  s.createCard('note', { initialData: { html: '笔记' } });
  const link = s.createCard('link', { initialData: { url: 'zh.wikipedia.org/wiki/中文' } });
  expect(state().cards[link]).toMatchObject({ url: 'https://zh.wikipedia.org/wiki/中文', hostname: 'zh.wikipedia.org' });
  s.updateCard(link, { url: 'example.com/test', title: 'Edited' });
  const items = [{ id: 'one', text: 'first', done: false }];
  const todo = s.createCard('todo', { initialData: { items } });
  items[0].done = true;
  expect(state().cards[todo]).toMatchObject({ items: [{ done: false }] });
  s.createCard('table', { initialData: { headers: ['任务'], rows: [[{ text: '研究' }]] } });
  await putAsset({ id: 'img', mimeType: 'image/png', blob: new Blob(['pic']), width: 1, height: 1, createdAt: 1 });
  s.createCard('image', { initialData: { assetId: 'img', naturalHeight: 1, naturalWidth: 1 } });
  s.createCard('board', {});
  s.createCard('column', {});
  s.updateBoard('home', { title: 'My Home', icon: 'book', iconColor: 'rose' });
  s.setViewport('home', { x: 90, y: 10, zoom: 9 });
  s.selectCards([todo, todo, 'unknown']);
  expect(state().selectedCardIds).toEqual([todo]);
  await s.exportBackupJSON();
  const reopened = createWorkspaceStore();
  await Promise.all([reopened.getState().hydrateFromIDB(), reopened.getState().hydrateFromIDB()]);
  expect(reopened.getState().cards).toEqual(state().cards);
  expect(reopened.getState().boards.home).toMatchObject({ title: 'My Home', viewport: { x: 90, y: 10, zoom: 2 } });
  expect(reopened.getState().selectedCardIds).toEqual([]);
  expect(reopened.getState().canUndo()).toBe(false);
});

it('rejects nesting columns through every creation or update path', () => {
  const s = state();
  const parent = s.createCard('column', {});
  const child = s.createCard('column', {});
  expect(() => s.createCard('column', { columnId: parent })).toThrow();
  expect(() => s.createCard('column', { initialData: { columnId: parent } })).toThrow();
  s.moveCardToColumn(child, parent, 0);
  s.updateCard(child, { columnId: parent });
  expect(state().cards[child].columnId).toBeNull();
});

it('orders mixed children, detaches to world coordinates and derives counts', () => {
  const s = state();
  const col = s.createCard('column', {});
  const board = s.createCard('board', { columnId: col });
  const note = s.createCard('note', {});
  s.moveCardToColumn(note, col, 0);
  expect([state().cards[note].order, state().cards[board].order]).toEqual([0, 1]);
  s.moveCardToColumn(board, col, 0);
  expect([state().cards[board].order, state().cards[note].order]).toEqual([0, 1]);
  expect(getBoardCounts('home', state().cards)).toEqual({ boards: 1, cards: 2 });
  expect(getColumnCounts(col, state().cards)).toEqual({ boards: 1, cards: 1 });
  s.detachCardFromColumn(board, -23, 809);
  expect(state().cards[board]).toMatchObject({ columnId: null, x: -23, y: 809 });
  expect(state().cards[note].order).toBe(0);
  s.toggleColumnCollapse(col);
  expect(state().cards[col]).toMatchObject({ collapsed: true });
  s.bringToFront(board);
  expect(state().cards[board].zIndex).toBeGreaterThan(state().cards[col].zIndex);
});

it('formats empty, singular and plural counters', () => {
  expect([[0, 0], [0, 1], [1, 0], [0, 14], [3, 4], [1, 1]].map(([boards, cards]) =>
    formatCounts({ boards, cards }))).toEqual(['0 cards', '1 card', '1 board', '14 cards', '3 boards, 4 cards', '1 board, 1 card']);
  expect(normalizeURL('bad url')).toEqual({ url: 'bad url', hostname: 'bad url' });
});

it('keeps lines on the same board as their endpoints when moving a column', () => {
  const s = state();
  const col = s.createCard('column', {});
  const a = s.createCard('note', { columnId: col });
  const b = s.createCard('board', { columnId: col });
  const other = s.createCard('todo', {});
  s.startConnecting(a);
  expect(s.createLine(a, a)).toBeNull();
  const inside = s.createLine(a, b, 'curved')!;
  const outside = s.createLine(b, other)!;
  s.updateLine(inside, { label: '关联', endMarker: 'none', curveOffset: 10 });
  s.selectLine(inside);
  expect(state().selectedLineId).toBe(inside);
  s.updateCard(col, { boardId: target(b) });
  expect(state().cards[col].boardId).toBe('home');
  s.updateCard(col, { boardId: 'unsorted' });
  expect(state().boards[target(b)].parentId).toBe('unsorted');
  expect(state().lines[inside]).toMatchObject({ boardId: 'unsorted', style: 'curved', label: '关联' });
  expect(state().lines[outside]).toBeUndefined();
  expect(s.createLine(a, other)).toBeNull();
  s.deleteLine(inside);
  expect(state().selectedLineId).toBeNull();
});

it('deletes a nested subtree, cleans orphan assets, and restores the bytes on undo', async () => {
  const s = state();
  const rootCard = s.createCard('board', {});
  const parent = target(rootCard);
  const col = s.createCard('column', { boardId: parent });
  const child = target(s.createCard('board', { boardId: parent, columnId: col }));
  const img = { mimeType: 'image/png', blob: new Blob(['binary']), width: 2, height: 2, createdAt: 1 };
  for (const id of ['shared', 'private']) await putAsset({ ...img, id });
  const outside = s.createCard('image', { initialData: { assetId: 'shared' } });
  const shared = s.createCard('image', { boardId: child, initialData: { assetId: 'shared' } });
  const last = s.createCard('image', { boardId: child, initialData: { assetId: 'private' } });
  s.createLine(last, shared);
  s.createLine(rootCard, outside);
  const url = await getAssetObjectURL('private');
  expect(await getAssetObjectURL('private')).toBe(url);
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  s.navigateToBoard(child);
  s.selectCards([last]);
  s.startConnecting(last);
  s.deleteCards([rootCard]);
  await s.exportBackupJSON();
  expect(Object.keys(state().boards)).toEqual(['home']);
  expect(Object.keys(state().cards)).toEqual([outside]);
  expect(state()).toMatchObject({ activeBoardId: 'home', selectedCardIds: [], connectingFromCardId: null, lines: {} });
  expect(await getAsset('private')).toBeUndefined();
  expect(await getAsset('shared')).toBeDefined();
  expect(revoke).toHaveBeenCalledWith(url);
  s.undo();
  await s.exportBackupJSON();
  expect(await (await getAsset('private'))!.blob.text()).toBe('binary');
  expect(state().cards[last].boardId).toBe(child);
  expect(Object.keys(state().lines)).toHaveLength(2);
  s.redo();
  await s.exportBackupJSON();
  expect(await getAssetObjectURL('private')).toBeNull();
});

it('batches a drag, limits history to 50 and drops redo on a new edit', () => {
  const s = state();
  const id = s.createCard('note', { x: 0, y: 10 });
  s.moveCards([{ id, x: 14, y: 20 }], false);
  s.moveCards([{ id, x: 40, y: 70 }], false);
  s.moveCards([{ id, x: 40, y: 70 }]);
  s.undo();
  expect(state().cards[id]).toMatchObject({ x: 0, y: 10 });
  s.redo();
  expect(state().cards[id]).toMatchObject({ x: 40, y: 70 });
  for (let i = 1; i <= 52; i++) s.updateCard(id, { html: String(i) });
  for (let i = 0; i < 50; i++) s.undo();
  expect(state().cards[id]).toMatchObject({ html: '2' });
  expect(s.canUndo()).toBe(false);
  s.updateCard(id, { html: 'branch' });
  expect(s.canRedo()).toBe(false);
});

it('debounces edits for 250ms and persists the final version', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const s = state();
  const id = s.createCard('note', {});
  await vi.advanceTimersByTimeAsync(200);
  s.updateCard(id, { html: 'latest' });
  await vi.advanceTimersByTimeAsync(249);
  expect((await readBackupData()).snapshot.cards).toEqual({});
  await vi.advanceTimersByTimeAsync(1);
  expect((await readBackupData()).snapshot.cards[id]).toMatchObject({ html: 'latest' });
});

it('orders zIndex by creation, drag raise, column detach, and sendToBack', () => {
  const s = state();
  const a = s.createCard('note', { x: 0, y: 0 });
  const b = s.createCard('note', { x: 18, y: 0 });
  const c = s.createCard('note', { x: 36, y: 0 });
  expect(state().cards[a].zIndex).toBeLessThan(state().cards[b].zIndex);
  expect(state().cards[b].zIndex).toBeLessThan(state().cards[c].zIndex);

  // Dragging a and b raises them above c while preserving relative order (a < b).
  s.moveCards([{ id: b, x: 54, y: 0 }, { id: a, x: 36, y: 0 }], true, true);
  expect(state().cards[a].zIndex).toBeGreaterThan(state().cards[c].zIndex);
  expect(state().cards[b].zIndex).toBeGreaterThan(state().cards[a].zIndex);

  // Dragging an already-top card does not endlessly inflate zIndex.
  const topBefore = state().cards[b].zIndex;
  s.moveCards([{ id: b, x: 72, y: 0 }], true, true);
  expect(state().cards[b].zIndex).toBe(topBefore);

  // sendToBack moves the top card cleanly below all siblings with zIndex >= 1, in one undo step.
  s.sendToBack(b);
  expect(state().cards[b].zIndex).toBeGreaterThanOrEqual(1);
  expect(state().cards[b].zIndex).toBeLessThan(state().cards[c].zIndex);
  expect(state().cards[b].zIndex).toBeLessThan(state().cards[a].zIndex);
  s.undo();
  expect(state().cards[b].zIndex).toBe(topBefore);

  // Detaching from a column places the card above all free cards.
  const col = s.createCard('column', { x: 0, y: 180 });
  const child = s.createCard('note', { columnId: col });
  s.detachCardFromColumn(child, 90, 90);
  expect(state().cards[child].zIndex).toBeGreaterThan(state().cards[col].zIndex);
});

it('moves single, multi-selected, and column cards into a target board with cycle guard and single-step undo', () => {
  const s = state();
  const boardCardId = s.createCard('board', { x: 360, y: 90 });
  const targetBoardId = (state().cards[boardCardId] as Extract<ReturnType<typeof state>['cards'][string], { type: 'board' }>).targetBoardId;
  const n1 = s.createCard('note', { x: 36, y: 36, initialData: { html: 'One' } });
  const n2 = s.createCard('note', { x: 324, y: 72, initialData: { html: 'Two' } });
  const n3 = s.createCard('note', { x: 540, y: 72, initialData: { html: 'Stays' } });
  const internalLine = s.createLine(n1, n2)!;
  const crossLine = s.createLine(n2, n3)!;

  // Rejects dropping a board card into itself.
  expect(s.moveCardsToBoard([boardCardId], targetBoardId)).toBe(false);
  expect(state().cards[boardCardId].boardId).toBe('home');

  // Moves multi-selected cards atomically, preserving relative offset and internal connector.
  expect(s.moveCardsToBoard([n1, n2], targetBoardId)).toBe(true);
  expect(state().cards[n1].boardId).toBe(targetBoardId);
  expect(state().cards[n2].boardId).toBe(targetBoardId);
  expect(state().cards[n2].x - state().cards[n1].x).toBe(288);
  expect(state().cards[n2].y - state().cards[n1].y).toBe(36);
  expect(state().lines[internalLine]?.boardId).toBe(targetBoardId);
  expect(state().lines[crossLine]).toBeUndefined();
  expect(state().selectedCardIds).toEqual([]);

  // Single undo restores both cards and both lines.
  s.undo();
  expect(state().cards[n1].boardId).toBe('home');
  expect(state().cards[n2].boardId).toBe('home');
  expect(state().lines[internalLine]?.boardId).toBe('home');
  expect(state().lines[crossLine]?.boardId).toBe('home');

  // Redo moves them back, and a subsequent column drop carries its children without overlapping.
  s.redo();
  const col = s.createCard('column', { x: 0, y: 200 });
  const colChild = s.createCard('note', { columnId: col });
  expect(s.moveCardsToBoard([col], targetBoardId)).toBe(true);
  expect(state().cards[col].boardId).toBe(targetBoardId);
  expect(state().cards[colChild].boardId).toBe(targetBoardId);
  expect(state().cards[colChild].columnId).toBe(col);
  expect(state().cards[col].x).not.toBe(state().cards[n1].x);

  // Locked cards are not moved.
  const locked = s.createCard('note', { x: 18, y: 18, initialData: { lockedPosition: true } });
  expect(s.moveCardsToBoard([locked], targetBoardId)).toBe(false);
  expect(state().cards[locked].boardId).toBe('home');
});
