import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';
import {
  clearCardClipboard, copyCardsToClipboard, getCopiedCards, osClipboardHasPayload, pasteCardsToBoard, visiblePasteOffset,
} from '../../src/lib/cardClipboard';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card, CardId } from '../../src/types/workspace';

const state = () => useWorkspaceStore.getState();
function card(id: CardId): Card {
  const found = state().cards[id];
  if (!found) throw new Error('Missing card ' + id);
  return found;
}
function targetBoard(id: CardId) {
  const found = card(id);
  if (found.type !== 'board') throw new Error('Expected a board card');
  return found.targetBoardId;
}
const keys = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, target: null, code: '' };

beforeEach(async () => {
  clearCardClipboard();
  if (!state().hydrated) {
    await replaceWorkspace(createSeed(), []);
    await state().hydrateFromIDB();
  }
  const ids = Object.keys(state().cards);
  if (ids.length) state().deleteCards(ids);
  if (state().activeBoardId !== 'home') state().navigateToBoard('home');
  state().clearSelection();
});
afterEach(() => clearCardClipboard());

it('copies one card and pastes an independent clone 24px away on the same board', () => {
  const note = state().createCard('note', { x: 12, y: 30, initialData: { html: '草稿', width: 200, tint: 'sand' } });
  copyCardsToClipboard([card(note)]);
  const snapshot = getCopiedCards();
  snapshot[0].x = 999;
  expect(getCopiedCards()[0]).toMatchObject({ id: note, x: 12, html: '草稿' });
  state().updateCard(note, { html: '改过' });
  const [pasted] = pasteCardsToBoard('home');
  expect(pasted).not.toBe(note);
  expect(card(pasted)).toMatchObject({
    type: 'note', boardId: 'home', columnId: null, html: '草稿', width: 200, tint: 'sand', x: 36, y: 54,
  });
  expect(card(note)).toMatchObject({ html: '改过', x: 12, y: 30 });
  expect(state().selectedCardIds).toEqual([pasted]);
});

it('keeps relative offsets across boards and centers the group on an anchor', () => {
  const s = state();
  const note = s.createCard('note', { x: 0, y: 0, initialData: { html: '甲' } });
  const portal = s.createCard('board', { x: 400, y: 400 });
  const link = s.createCard('link', { x: 80, y: 40, initialData: { url: 'https://example.com/a', title: '例', description: '说明' } });
  const child = targetBoard(portal);
  copyCardsToClipboard([card(note), card(portal), card(link)]);
  expect(getCopiedCards().map(item => item.type)).toEqual(['note', 'link']);
  const pasted = pasteCardsToBoard(child);
  expect(card(pasted[0])).toMatchObject({ boardId: child, columnId: null, x: 0, y: 0, html: '甲' });
  expect(card(pasted[1])).toMatchObject({
    boardId: child, x: 80, y: 40, title: '例', url: 'https://example.com/a', hostname: 'example.com', description: '说明',
  });
  expect(card(pasted[1]).x - card(pasted[0]).x).toBe(80);
  expect(card(pasted[1]).y - card(pasted[0]).y).toBe(40);
  const anchored = pasteCardsToBoard(child, { x: 200, y: 100 });
  expect(card(anchored[0])).toMatchObject({ x: 160, y: 80 });
  expect(card(anchored[1])).toMatchObject({ x: 240, y: 120 });
  const nudged = pasteCardsToBoard('home');
  expect(card(nudged[0])).toMatchObject({ boardId: 'home', x: 24, y: 24 });
  expect(card(nudged[1])).toMatchObject({ boardId: 'home', x: 104, y: 64 });
  const centered = pasteCardsToBoard('home', { x: 100, y: 80 });
  expect(card(centered[0])).toMatchObject({ x: 60, y: 60 });
  expect(card(centered[1])).toMatchObject({ x: 140, y: 100 });
});

it('assigns new checklist item ids and can paste a single card onto an anchor', () => {
  const items = [
    { id: 'keep', text: '一项', done: false },
    { id: 'two', text: '二项', done: true, bold: true },
  ];
  const todo = state().createCard('todo', { x: 5, y: 8, initialData: { title: '清单', items, width: 210 } });
  copyCardsToClipboard([card(todo)]);
  const [first] = pasteCardsToBoard('home', { x: 40, y: 50 });
  const [second] = pasteCardsToBoard('unsorted');
  const pasted = card(first);
  const drawer = card(second);
  const source = card(todo);
  if (pasted.type !== 'todo' || drawer.type !== 'todo' || source.type !== 'todo') throw new Error('Expected checklist cards');
  expect(pasted).toMatchObject({ title: '清单', width: 210, x: 40, y: 50, columnId: null });
  expect(pasted.items.map(item => item.id)).not.toEqual(['keep', 'two']);
  expect(new Set(pasted.items.map(item => item.id)).size).toBe(2);
  expect(pasted.items.map(({ text, done, bold }) => ({ text, done, bold }))).toEqual([
    { text: '一项', done: false, bold: undefined },
    { text: '二项', done: true, bold: true },
  ]);
  expect(drawer.items.map(item => item.id)).not.toEqual(pasted.items.map(item => item.id));
  expect(drawer).toMatchObject({ boardId: 'unsorted', columnId: null, x: 5, y: 8 });
  expect(source.items.map(item => item.id)).toEqual(['keep', 'two']);
});

it('clones image and table payloads and promotes individually copied column children', () => {
  const s = state();
  const image = s.createCard('image', {
    x: 3, y: 4, initialData: { assetId: 'asset-1', caption: '图', naturalWidth: 12, naturalHeight: 8, width: 180 },
  });
  const table = s.createCard('table', {
    x: 9, y: 10, initialData: { headers: ['名', '值'], rows: [[{ text: '甲', href: 'https://a.test' }, { text: '1' }]], width: 260 },
  });
  const column = s.createCard('column', { x: 1, y: 1 });
  const nested = s.createCard('note', { columnId: column, x: 0, y: 0, initialData: { html: '内' } });
  const portal = s.createCard('board', { x: 2, y: 2 });
  copyCardsToClipboard([card(portal), card(image), card(table), card(nested)]);
  expect(getCopiedCards().map(item => item.id)).toEqual([image, table, nested]);
  s.updateCard(table, { headers: ['改'] });
  const ids = pasteCardsToBoard('home');
  expect(ids).toHaveLength(3);
  expect(card(ids[0])).toMatchObject({
    type: 'image', assetId: 'asset-1', caption: '图', naturalWidth: 12, naturalHeight: 8, width: 180, x: 27, y: 28, columnId: null,
  });
  const pastedTable = card(ids[1]);
  const sourceTable = card(table);
  expect(pastedTable).toMatchObject({
    type: 'table', headers: ['名', '值'], rows: [[{ text: '甲', href: 'https://a.test' }, { text: '1' }]], width: 260, x: 33, y: 34,
  });
  if (pastedTable.type !== 'table' || sourceTable.type !== 'table') throw new Error('Expected tables');
  expect(pastedTable.headers).not.toBe(sourceTable.headers);
  expect(pastedTable.rows[0]).not.toBe(sourceTable.rows[0]);
  expect(sourceTable.headers).toEqual(['改']);
  expect(card(ids[2])).toMatchObject({ type: 'note', html: '内', columnId: null, boardId: 'home' });
  expect(card(nested).columnId).toBe(column);
  const before = Object.keys(state().cards).length;
  expect(pasteCardsToBoard('missing')).toEqual([]);
  copyCardsToClipboard([card(portal)]);
  expect(getCopiedCards()).toEqual([]);
  expect(pasteCardsToBoard('home')).toEqual([]);
  expect(Object.keys(state().cards)).toHaveLength(before);
});

it('lets image files and a single web address preempt card paste', () => {
  expect(osClipboardHasPayload(['image/png'], '')).toBe(true);
  expect(osClipboardHasPayload([], ' https://example.com/a ')).toBe(true);
  expect(osClipboardHasPayload([], 'example.com')).toBe(false);
  expect(osClipboardHasPayload([], 'https://a.test\nhttps://b.test')).toBe(false);
  expect(osClipboardHasPayload(['text/plain'], 'hello')).toBe(false);
});

it('copies with ⌘C only when page text is not selected, and pastes with ⌘V only from the card clipboard', () => {
  expect(workspaceShortcut({ ...keys, key: 'c', code: 'KeyC', metaKey: true })).toBe('copy');
  expect(workspaceShortcut({ ...keys, key: 'c', code: 'KeyC', ctrlKey: true })).toBe('copy');
  expect(workspaceShortcut({ ...keys, key: 'c', code: 'KeyC', metaKey: true, shiftKey: true })).toBeUndefined();
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', metaKey: true })).toBeUndefined();
  const note = state().createCard('note', { initialData: { html: 'a' } });
  copyCardsToClipboard([card(note)]);
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', ctrlKey: true })).toBe('paste');
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true })).toBeUndefined();
  clearCardClipboard();
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', metaKey: true })).toBeUndefined();
  const original = globalThis.getSelection;
  globalThis.getSelection = () => ({ toString: () => '已选文字' }) as Selection;
  try {
    expect(workspaceShortcut({ ...keys, key: 'c', code: 'KeyC', metaKey: true })).toBeUndefined();
  } finally {
    globalThis.getSelection = original;
  }
  const target = Object.assign(new EventTarget(), {
    closest: (query: string) => query.split(', ').includes('textarea') ? { getAttribute: () => 'true' } : null,
  });
  expect(workspaceShortcut({ ...keys, key: 'c', code: 'KeyC', metaKey: true, target })).toBeUndefined();
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', metaKey: true, target })).toBeUndefined();
});

it('pastes one frozen column tree with its order, independent boards and internal lines in a single undo', async () => {
  const s = state();
  const target = targetBoard(s.createCard('board', {}));
  const column = s.createCard('column', { x: 40, y: 10, initialData: {
    title: '项目', collapsed: true, width: 320, tint: 'sage', topStripColor: 'blue',
    labels: [{ id: 'old-tag', text: '标签', color: 'sage' }],
  } });
  const note = s.createCard('note', { columnId: column, initialData: { html: '旧稿' } });
  const portal = s.createCard('board', { columnId: column, initialData: { order: 0 } });
  const child = targetBoard(portal);
  s.updateBoard(child, { title: '子项目' });
  const nested = s.createCard('column', { boardId: child, x: 100, y: 35 });
  const task = s.createCard('todo', { boardId: child, columnId: nested, initialData: {
    items: [{ id: 'old-item', text: '核对', done: false, dueDate: '2026-12-14' }],
  } });
  const subPortal = s.createCard('board', { boardId: child, columnId: nested });
  const outside = s.createCard('note', {});
  const internal = s.createLine(note, portal, 'curved')!;
  s.updateLine(internal, { color: '#334455', dashed: true, curveOffset: 32 });
  s.createLine(nested, task);
  s.createLine(column, outside);
  copyCardsToClipboard([card(note), card(column), card(column), card(portal)]);
  expect(getCopiedCards().map(c => c.id)).toEqual([column]);
  s.updateCard(note, { html: '新稿' });
  s.updateBoard(child, { title: '已修改' });
  s.navigateToBoard(target);
  const before = state();
  const [copy] = pasteCardsToBoard(target, { x: -90, y: -60 });
  expect(state().selectedCardIds).toEqual([copy]);
  expect(card(copy)).toMatchObject({ type: 'column', boardId: target, columnId: null, collapsed: true,
    x: -90, y: -60, title: '项目', width: 320, tint: 'sage', topStripColor: 'blue',
    labels: [{ id: expect.not.stringMatching(/^old-tag$/), text: '标签' }] });
  const children = (parent: string) => Object.values(state().cards).filter(c => c.columnId === parent).sort((a,b) => a.order - b.order);
  const [newPortal, newNote] = children(copy);
  expect(children(copy)).toHaveLength(2);
  expect(newNote).toMatchObject({ html: '旧稿', boardId: target, order: 1 });
  expect(newNote.id).not.toBe(note);
  const newChild = targetBoard(newPortal.id);
  expect(newChild).not.toBe(child);
  expect(state().boards[newChild]).toMatchObject({ parentId: target, title: '子项目' });
  const newColumn = Object.values(state().cards).find(c => c.boardId === newChild && c.type === 'column')!;
  expect(newColumn).toMatchObject({ x: 100, y: 35 });
  const [newTask, newSub] = children(newColumn.id);
  expect(newTask).toMatchObject({ items: [{ id: expect.not.stringMatching(/^old-item$/), text: '核对', dueDate: '2026-12-14' }] });
  expect(targetBoard(newSub.id)).not.toBe(targetBoard(subPortal));
  expect(state().boards[targetBoard(newSub.id)].parentId).toBe(newChild);
  const lines = Object.values(state().lines).filter(line => !before.lines[line.id]);
  expect(lines).toHaveLength(2);
  expect(lines).toContainEqual(expect.objectContaining({ boardId: target, fromCardId: newNote.id,
    toCardId: newPortal.id, color: '#334455', dashed: true, curveOffset: 32 }));
  expect(lines).toContainEqual(expect.objectContaining({ boardId: newChild, fromCardId: newColumn.id, toCardId: newTask.id }));
  s.undo();
  expect(state().cards).toEqual(before.cards);
  expect(state().boards).toEqual(before.boards);
  expect(state().lines).toEqual(before.lines);
  s.redo();
  expect(card(newNote.id)).toMatchObject({ html: '旧稿' });
  const [second] = pasteCardsToBoard(child);
  expect(second).not.toBe(copy);
  expect(children(second)[0].id).not.toBe(newPortal.id);
  expect(card(note)).toMatchObject({ html: '新稿', columnId: column });
  expect(await s.importBackupJSON(await s.exportBackupJSON())).toEqual({ ok: true });
  expect(getCopiedCards()).toEqual([]);
});

it('copies empty columns and links between selected columns, without flattening their children', () => {
  const s = state();
  const a = s.createCard('column', { x: 400, y: 5 });
  const b = s.createCard('column', { x: 600, y: 5 });
  const item = s.createCard('note', { columnId: b });
  s.createLine(a, item);
  copyCardsToClipboard([card(a), card(b), card(item)]);
  const [left, right] = pasteCardsToBoard('home');
  expect(state().selectedCardIds).toEqual([left, right]);
  expect(card(right).x - card(left).x).toBe(200);
  expect(Object.values(state().cards).some(c => c.columnId === left)).toBe(false);
  const line = Object.values(state().lines).find(line => line.fromCardId === left)!;
  expect(card(line.toCardId).columnId).toBe(right);
});

it('centers measured groups in view, clamps near edges and keeps a tall column header visible', () => {
  const view = { x: -1000, y: 750, width: 600, height: 400 };
  const a = { id: 'a', x: 3000, y: -500, width: 120, height: 80 };
  const b = { id: 'b', x: 3200, y: -400, width: 200, height: 100 };
  expect(visiblePasteOffset([a,b], view)).toEqual({ x: -3900, y: 1350 });
  expect(visiblePasteOffset([a], view, { x: -401, y: 1149 })).toEqual({ x: -3520, y: 1570 });
  expect(visiblePasteOffset([{ ...a, height: 3000 }], view)).toEqual({ x: -3760, y: 1250 });
});
