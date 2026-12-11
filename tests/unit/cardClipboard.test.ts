import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';
import {
  clearCardClipboard, copyCardsToClipboard, getCopiedCards, osClipboardHasPayload, pasteCardsToBoard,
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

it('clones image and table payloads and ignores board and column cards', () => {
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
  copyCardsToClipboard([card(column), card(portal), card(image), card(table), card(nested)]);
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
  copyCardsToClipboard([card(column), card(portal)]);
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
