import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isValidDueDate,
  msUntilNextLocalMidnight,
  shiftDueDate,
  subscribeLocalDayChange,
  todayDateString,
} from '../../src/lib/dueDate';
import {
  classifyTodayTaskBucket,
  deriveTodayTasks,
  parseTodoCompletedCollapsed,
  summarizeTodoProgress,
  todoCollapseMetaKey,
  toggleTodoItemById,
} from '../../src/lib/todayTasks';
import type { Board, Card, TodoCard } from '../../src/types/workspace';

function makeBoard(id: string, parentId: string | null, title: string): Board {
  return {
    id,
    parentId,
    title,
    icon: 'folder',
    iconColor: 'slate',
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeTodo(id: string, boardId: string, title: string, items: TodoCard['items'], columnId: string | null = null): TodoCard {
  return {
    id,
    boardId,
    columnId,
    order: 0,
    type: 'todo',
    x: 0,
    y: 0,
    width: 260,
    zIndex: 1,
    title,
    items,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('today tasks date classification', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('validates calendar dates and shifts across month, leap-year, and year boundaries', () => {
    expect(isValidDueDate('2026-12-31')).toBe(true);
    expect(isValidDueDate('2024-02-29')).toBe(true);
    expect(isValidDueDate('2026-02-29')).toBe(false);
    expect(isValidDueDate('2026-02-30')).toBe(false);
    expect(isValidDueDate('2026-13-01')).toBe(false);
    expect(isValidDueDate('')).toBe(false);
    expect(isValidDueDate('2026-1-5')).toBe(false);
    expect(isValidDueDate(undefined)).toBe(false);

    expect(shiftDueDate('2026-12-28', 7)).toBe('2027-01-04');
    expect(shiftDueDate('2024-02-25', 7)).toBe('2024-03-03');
    expect(shiftDueDate('2023-02-25', 7)).toBe('2023-03-04');
    expect(shiftDueDate('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('buckets overdue, today, tomorrow..+7 inclusive, and excludes +8, empty, and invalid dates', () => {
    const today = '2026-12-28';
    expect(classifyTodayTaskBucket('2026-12-27', today)).toBe('overdue');
    expect(classifyTodayTaskBucket('2025-01-01', today)).toBe('overdue');
    expect(classifyTodayTaskBucket('2026-12-28', today)).toBe('today');
    expect(classifyTodayTaskBucket('2026-12-29', today)).toBe('upcoming7');
    expect(classifyTodayTaskBucket('2027-01-04', today)).toBe('upcoming7');
    expect(classifyTodayTaskBucket('2027-01-05', today)).toBeNull();
    expect(classifyTodayTaskBucket('', today)).toBeNull();
    expect(classifyTodayTaskBucket('2026-02-30', today)).toBeNull();
    expect(classifyTodayTaskBucket(undefined, today)).toBeNull();

    // Leap year and non-leap year month crossings.
    expect(classifyTodayTaskBucket('2024-03-03', '2024-02-25')).toBe('upcoming7');
    expect(classifyTodayTaskBucket('2024-03-04', '2024-02-25')).toBeNull();
    expect(classifyTodayTaskBucket('2023-03-04', '2023-02-25')).toBe('upcoming7');
    expect(classifyTodayTaskBucket('2023-03-05', '2023-02-25')).toBeNull();
  });

  it('fires day-change subscribers across local midnight and wake events', () => {
    vi.useFakeTimers();
    const fakeWindow = new EventTarget();
    const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 0));
    expect(msUntilNextLocalMidnight(new Date())).toBe(1000);

    const seen: string[] = [];
    const unsubscribe = subscribeLocalDayChange(day => seen.push(day));

    vi.advanceTimersByTime(1200);
    expect(seen).toEqual(['2027-01-01']);

    // Simulate device sleep / clock jump across another day followed by focus wake.
    vi.setSystemTime(new Date(2027, 0, 2, 9, 0, 0, 0));
    fakeWindow.dispatchEvent(new Event('focus'));
    expect(seen).toEqual(['2027-01-01', '2027-01-02']);

    // Simulate visibility wake after another day jump.
    vi.setSystemTime(new Date(2027, 0, 3, 9, 0, 0, 0));
    fakeDocument.dispatchEvent(new Event('visibilitychange'));
    expect(seen).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);

    unsubscribe();
    vi.setSystemTime(new Date(2027, 0, 4, 9, 0, 0, 0));
    fakeWindow.dispatchEvent(new Event('focus'));
    expect(seen).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
  });
});

describe('today tasks derivation and safe updates', () => {
  it('derives open due items across boards, columns, and unsorted while excluding done, undated, invalid, and day +8', () => {
    const today = '2026-12-28';
    const boards: Record<string, Board> = {
      home: makeBoard('home', null, '首页'),
      project: makeBoard('project', 'home', '项目'),
    };
    const cards: Record<string, Card> = {
      col1: {
        id: 'col1',
        boardId: 'project',
        columnId: null,
        order: 0,
        type: 'column',
        x: 0,
        y: 0,
        width: 280,
        zIndex: 1,
        title: '阶段一',
        collapsed: true,
        createdAt: 1,
        updatedAt: 1,
      },
      todoHome: makeTodo('todo-home', 'home', '首页清单', [
        { id: 'overdue-1', text: '昨日未完成', done: false, dueDate: '2026-12-27' },
        { id: 'done-1', text: '今日已完成', done: true, dueDate: '2026-12-28' },
        { id: 'nodate-1', text: '无日期', done: false },
        { id: 'bad-1', text: '非法日期', done: false, dueDate: '2026-02-30' },
      ]),
      todoProject: makeTodo('todo-project', 'project', '阶段任务', [
        { id: 'today-1', text: '今天到期', done: false, dueDate: '2026-12-28' },
        { id: 'day7', text: '第七天跨年', done: false, dueDate: '2027-01-04' },
        { id: 'day8', text: '第八天排除', done: false, dueDate: '2027-01-05' },
      ], 'col1'),
      todoUnsorted: makeTodo('todo-unsorted', 'unsorted', '灵感待办', [
        { id: 'tomorrow-1', text: '明天收件', done: false, dueDate: '2026-12-29' },
      ]),
      todoOrphan: makeTodo('todo-orphan', 'deleted-board', '孤儿板', [
        { id: 'orphan-1', text: '不应出现', done: false, dueDate: '2026-12-28' },
      ]),
    };

    const groups = deriveTodayTasks(boards, cards, today);
    expect(groups.today).toBe(today);
    expect(groups.total).toBe(4);
    expect(groups.overdue.map(i => [i.cardId, i.itemId, i.dueLabel])).toEqual([
      ['todo-home', 'overdue-1', '昨天'],
    ]);
    expect(groups.todayItems.map(i => [i.cardId, i.itemId, i.context, i.dueLabel])).toEqual([
      ['todo-project', 'today-1', '首页 / 项目 / 阶段一 / 阶段任务', '今天'],
    ]);
    expect(groups.upcoming7.map(i => [i.cardId, i.itemId, i.context, i.dueLabel])).toEqual([
      ['todo-unsorted', 'tomorrow-1', '未整理 / 灵感待办', '明天'],
      ['todo-project', 'day7', '首页 / 项目 / 阶段一 / 阶段任务', '2027-01-04'],
    ]);
  });

  it('toggles strictly by cardId and itemId without affecting duplicate-named items or deleted targets', () => {
    const cards: Record<string, Card> = {
      c1: makeTodo('c1', 'home', '清单 A', [
        { id: 'i1', text: '核对清单', done: false, dueDate: todayDateString() },
        { id: 'i2', text: '核对清单', done: false, dueDate: todayDateString() },
      ]),
      c2: makeTodo('c2', 'home', '清单 B', [
        { id: 'i3', text: '核对清单', done: false, dueDate: todayDateString() },
      ]),
    };

    const updates: Array<{ id: string; patch: Partial<TodoCard> }> = [];
    const updateCard = (id: string, patch: Partial<TodoCard>) => {
      updates.push({ id, patch });
    };

    expect(toggleTodoItemById(cards, 'c1', 'i2', true, updateCard)).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe('c1');
    expect(updates[0].patch.items?.map(i => [i.id, i.done])).toEqual([
      ['i1', false],
      ['i2', true],
    ]);

    // Missing card or missing item exits safely without mutating.
    expect(toggleTodoItemById(cards, 'missing-card', 'i1', true, updateCard)).toBe(false);
    expect(toggleTodoItemById(cards, 'c1', 'missing-item', true, updateCard)).toBe(false);
    expect(updates).toHaveLength(1);
  });

  it('computes progress only for non-empty checklists and parses per-card collapse preference safely', () => {
    expect(summarizeTodoProgress([])).toEqual({ completed: 0, total: 0, visible: false, ratio: 0 });
    expect(summarizeTodoProgress([
      { id: 'a', text: '1', done: true },
      { id: 'b', text: '2', done: false },
      { id: 'c', text: '3', done: true },
    ])).toEqual({ completed: 2, total: 3, visible: true, ratio: 2 / 3 });

    expect(todoCollapseMetaKey('card-a')).not.toBe(todoCollapseMetaKey('card-b'));
    expect(parseTodoCompletedCollapsed(true)).toBe(true);
    expect(parseTodoCompletedCollapsed(false)).toBe(false);
    expect(parseTodoCompletedCollapsed(undefined)).toBe(false);
    expect(parseTodoCompletedCollapsed(null)).toBe(false);
    expect(parseTodoCompletedCollapsed('true')).toBe(false);
  });
});
