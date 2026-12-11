import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyBoardTemplate, BOARD_TEMPLATES, type BoardTemplateId } from '../../src/lib/boardTemplates';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card } from '../../src/types/workspace';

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

function columnNamed(cards: Card[], title: string) {
  const column = cards.find(card => card.type === 'column' && card.title === title);
  if (!column || column.type !== 'column') throw new Error('Missing column ' + title);
  return column;
}

it('lists the four starter templates', () => {
  expect(BOARD_TEMPLATES.map(template => template.id)).toEqual(['comparison', 'writing', 'moodboard', 'tracker']);
  expect(BOARD_TEMPLATES.map(template => template.title)).toEqual(['对比双栏', '写作选题网格', '视觉情绪板', '结构化表格']);
});

it('applies comparison columns, sample notes, and an arrow', () => {
  const boardId = makeBoard();
  applyBoardTemplate(boardId, 'comparison', store);
  const cards = cardsOn(boardId);
  const left = columnNamed(cards, '来源 / 条目');
  const right = columnNamed(cards, '说明 / 笔记');
  expect(left.x).toBeLessThan(right.x);
  expect(cards.filter(card => card.type === 'column')).toHaveLength(2);
  const leftNotes = cards.filter(card => card.columnId === left.id);
  const rightNotes = cards.filter(card => card.columnId === right.id);
  expect(leftNotes.map(card => card.type)).toEqual(['note']);
  expect(rightNotes.map(card => card.type)).toEqual(['note']);
  const lines = Object.values(store.getState().lines).filter(line => line.boardId === boardId);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({
    fromCardId: leftNotes[0].id, toCardId: rightNotes[0].id, style: 'straight', endMarker: 'arrow',
  });
  expect(cardsOn('home')).toHaveLength(1);
});

it('applies the writing grid as four columns in a 2×2 layout', () => {
  const boardId = makeBoard();
  applyBoardTemplate(boardId, 'writing', store);
  const cards = cardsOn(boardId);
  const columns = cards.filter(card => card.type === 'column');
  expect(columns.map(card => card.type === 'column' && card.title)).toEqual(['选题', '素材', '大纲', '成稿']);
  const xs = [...new Set(columns.map(card => card.x))].sort((a, b) => a - b);
  const ys = [...new Set(columns.map(card => card.y))].sort((a, b) => a - b);
  expect(xs).toHaveLength(2);
  expect(ys).toHaveLength(2);
  expect(xs[1] - xs[0]).toBeGreaterThan(200);
  expect(ys[1] - ys[0]).toBeGreaterThan(200);
  for (const column of columns) {
    expect(cards.filter(card => card.columnId === column.id).map(card => card.type)).toEqual(['note']);
  }
  expect(Object.values(store.getState().lines).filter(line => line.boardId === boardId)).toHaveLength(0);
});

it('applies a moodboard checklist with two note slots on the right', () => {
  const boardId = makeBoard();
  applyBoardTemplate(boardId, 'moodboard', store);
  const cards = cardsOn(boardId);
  expect(cards.map(card => card.type).sort()).toEqual(['note', 'note', 'todo']);
  const todo = cards.find(card => card.type === 'todo');
  if (todo?.type !== 'todo') throw new Error('Missing checklist');
  expect(todo.items.map(item => item.text)).toEqual(['主参考图', '配色', '材质与字体', '不想要的感觉']);
  expect(todo.items.every(item => item.done === false)).toBe(true);
  const notes = cards.filter(card => card.type === 'note');
  expect(notes).toHaveLength(2);
  expect(notes.every(note => note.x > todo.x && note.columnId === null)).toBe(true);
});

it('applies an overview note and a starter table', () => {
  const boardId = makeBoard();
  applyBoardTemplate(boardId, 'tracker', store);
  const cards = cardsOn(boardId);
  expect(cards.map(card => card.type).sort()).toEqual(['note', 'table']);
  const note = cards.find(card => card.type === 'note');
  const table = cards.find(card => card.type === 'table');
  if (note?.type !== 'note' || table?.type !== 'table') throw new Error('Missing tracker cards');
  expect(table.headers).toEqual(['序号', '项目', '日期', '备注']);
  expect(table.rows).toHaveLength(1);
  expect(table.rows[0]).toHaveLength(4);
  expect(note.y).toBeLessThan(table.y);
  expect(note.columnId).toBeNull();
});

it('applies every template onto its own empty sub-board', () => {
  const ids: BoardTemplateId[] = ['comparison', 'writing', 'moodboard', 'tracker'];
  for (const templateId of ids) {
    const boardId = makeBoard();
    expect(cardsOn(boardId)).toHaveLength(0);
    applyBoardTemplate(boardId, templateId, store);
    expect(cardsOn(boardId).length).toBeGreaterThan(0);
  }
});
