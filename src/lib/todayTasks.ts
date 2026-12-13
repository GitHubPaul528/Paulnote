import { formatDueDateLabel, isValidDueDate, shiftDueDate, todayDateString } from './dueDate';
import { getWorkspaceMeta, setWorkspaceMeta } from './idb';
import type { Board, BoardCard, Card, TodoCard, TodoItem } from '../types/workspace';

export type TodayTaskBucket = 'overdue' | 'today' | 'upcoming7';

export interface TodayTaskItem {
  cardId: string;
  itemId: string;
  boardId: string;
  columnId: string | null;
  text: string;
  cardTitle: string;
  context: string;
  dueDate: string;
  dueLabel: string;
  bucket: TodayTaskBucket;
}

export interface TodayTaskGroups {
  today: string;
  overdue: TodayTaskItem[];
  todayItems: TodayTaskItem[];
  upcoming7: TodayTaskItem[];
  total: number;
}

export interface TodoProgress {
  completed: number;
  total: number;
  visible: boolean;
  ratio: number;
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function columnTitle(card: Card | undefined, cards: Record<string, Card>) {
  const column = card?.columnId ? cards[card.columnId] : undefined;
  return column?.type === 'column' ? column.title.trim() : '';
}

function boardPaths(boards: Record<string, Board>, cards: Record<string, Card>) {
  const entrances = new Map<string, BoardCard>();
  for (const card of Object.values(cards)) {
    if (card.type === 'board') entrances.set(card.targetBoardId, card);
  }
  const siblings = new Map<string, Board[]>();
  for (const board of Object.values(boards)) {
    const key = JSON.stringify([board.parentId, board.title]);
    const group = siblings.get(key);
    if (group) group.push(board);
    else siblings.set(key, [board]);
  }
  const segments = new Map<string, string>();
  for (const group of siblings.values()) {
    group.sort((a, b) => compareText(a.id, b.id));
    group.forEach((board, index) => {
      const name = group.length > 1 ? `${board.title}（${index + 1}）` : board.title;
      segments.set(board.id, [columnTitle(entrances.get(board.id), cards), name].filter(Boolean).join(' / '));
    });
  }

  const paths = new Map<string, string>([['unsorted', '未整理']]);
  for (const board of Object.values(boards)) {
    const trail: Board[] = [];
    const seen = new Set<string>();
    let next: string | null = board.id;
    while (next && boards[next] && !paths.has(next) && !seen.has(next)) {
      seen.add(next);
      trail.push(boards[next]);
      next = boards[next].parentId;
    }
    let path = next ? paths.get(next) : '';
    for (const step of trail.reverse()) {
      path = [path, segments.get(step.id)].filter(Boolean).join(' / ');
      paths.set(step.id, path);
    }
  }
  return paths;
}

/**
 * Classifies a due date against the local calendar day into overdue, today, or tomorrow..+7 days (inclusive).
 * Empty strings, invalid calendar dates, and dates beyond +7 days return null.
 */
export function classifyTodayTaskBucket(dueDate: unknown, today: string = todayDateString()): TodayTaskBucket | null {
  if (!isValidDueDate(dueDate) || !isValidDueDate(today)) return null;
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'today';
  const seventhDay = shiftDueDate(today, 7);
  if (seventhDay && dueDate <= seventhDay) return 'upcoming7';
  return null;
}

/**
 * Derives open due tasks across all live boards and Unsorted directly from cards by cardId + itemId.
 * Trash is never part of `cards` and orphan board references are excluded.
 */
export function deriveTodayTasks(
  boards: Record<string, Board>,
  cards: Record<string, Card>,
  today: string = todayDateString(),
): TodayTaskGroups {
  const overdue: Array<TodayTaskItem & { itemIndex: number }> = [];
  const todayItems: Array<TodayTaskItem & { itemIndex: number }> = [];
  const upcoming7: Array<TodayTaskItem & { itemIndex: number }> = [];
  if (!isValidDueDate(today)) {
    return { today, overdue: [], todayItems: [], upcoming7: [], total: 0 };
  }

  const paths = boardPaths(boards, cards);
  for (const card of Object.values(cards)) {
    if (card.type !== 'todo') continue;
    if (card.boardId !== 'unsorted' && !Object.hasOwn(boards, card.boardId)) continue;
    const cardTitle = card.title.trim() || '清单';
    const context = [paths.get(card.boardId), columnTitle(card, cards), cardTitle].filter(Boolean).join(' / ');
    card.items.forEach((item, itemIndex) => {
      if (item.done) return;
      const bucket = classifyTodayTaskBucket(item.dueDate, today);
      if (!bucket || !item.dueDate) return;
      const entry: TodayTaskItem & { itemIndex: number } = {
        cardId: card.id,
        itemId: item.id,
        boardId: card.boardId,
        columnId: card.columnId,
        text: item.text.trim() || '未命名待办',
        cardTitle,
        context,
        dueDate: item.dueDate,
        dueLabel: formatDueDateLabel(item.dueDate, today),
        bucket,
        itemIndex,
      };
      if (bucket === 'overdue') overdue.push(entry);
      else if (bucket === 'today') todayItems.push(entry);
      else upcoming7.push(entry);
    });
  }

  const order = (a: TodayTaskItem & { itemIndex: number }, b: TodayTaskItem & { itemIndex: number }) =>
    compareText(a.dueDate, b.dueDate) || compareText(a.cardId, b.cardId) || a.itemIndex - b.itemIndex;

  const strip = ({ itemIndex: _index, ...item }: TodayTaskItem & { itemIndex: number }): TodayTaskItem => item;
  const sortedOverdue = overdue.sort(order).map(strip);
  const sortedToday = todayItems.sort(order).map(strip);
  const sortedUpcoming = upcoming7.sort(order).map(strip);

  return {
    today,
    overdue: sortedOverdue,
    todayItems: sortedToday,
    upcoming7: sortedUpcoming,
    total: sortedOverdue.length + sortedToday.length + sortedUpcoming.length,
  };
}

/**
 * Updates a single todo item strictly by latest cardId + itemId.
 * Returns false without mutating when the card or item has already been removed.
 */
export function toggleTodoItemById(
  cards: Record<string, Card>,
  cardId: string,
  itemId: string,
  done: boolean,
  updateCard: (id: string, patch: Partial<TodoCard>) => void,
): boolean {
  const card = cards[cardId];
  if (!card || card.type !== 'todo') return false;
  const target = card.items.find(item => item.id === itemId);
  if (!target || target.done === done) return false;
  const items = card.items.map(item => (item.id === itemId ? { ...item, done } : item));
  updateCard(card.id, { items });
  return true;
}

export function summarizeTodoProgress(items: readonly TodoItem[]): TodoProgress {
  const total = items.length;
  if (total === 0) return { completed: 0, total: 0, visible: false, ratio: 0 };
  let completed = 0;
  for (const item of items) {
    if (item.done) completed += 1;
  }
  return { completed, total, visible: true, ratio: completed / total };
}

export function todoCollapseMetaKey(cardId: string) {
  return 'todoCompletedCollapsed:' + cardId;
}

export function parseTodoCompletedCollapsed(value: unknown): boolean {
  return value === true;
}

export async function loadTodoCompletedCollapsed(cardId: string): Promise<boolean> {
  try {
    return parseTodoCompletedCollapsed(await getWorkspaceMeta(todoCollapseMetaKey(cardId)));
  } catch {
    return false;
  }
}

/** Local per-card UI preference only; never written into cards, backup snapshots, or undo history. */
export async function saveTodoCompletedCollapsed(cardId: string, collapsed: boolean): Promise<void> {
  try {
    await setWorkspaceMeta(todoCollapseMetaKey(cardId), Boolean(collapsed));
  } catch {
    // Ignore local storage errors so collapsing never blocks editing.
  }
}
