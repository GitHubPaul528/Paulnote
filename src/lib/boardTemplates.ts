import { useWorkspaceStore, type WorkspaceState } from '../store/useWorkspaceStore';
import type { BoardId, CardId, ColumnCard, NoteCard, TableCard, TodoCard } from '../types/workspace';

export const BOARD_TEMPLATES = [
  { id: 'comparison', title: '对比双栏' },
  { id: 'writing', title: '写作选题网格' },
  { id: 'moodboard', title: '视觉情绪板' },
  { id: 'tracker', title: '结构化表格' },
] as const;

export type BoardTemplateId = (typeof BOARD_TEMPLATES)[number]['id'];

type TemplateStore = { getState: () => WorkspaceState };
type CardInit = NonNullable<Parameters<WorkspaceState['createCard']>[1]['initialData']>;

const columnWidth = 280;
const origin = 48;
const strideX = 360;
const strideY = 320;

function init<T>(data: Partial<T>): CardInit {
  return data as CardInit;
}

function addColumn(state: WorkspaceState, boardId: BoardId, title: string, x: number, y: number) {
  const initialData: Partial<ColumnCard> = { title, width: columnWidth, collapsed: false };
  return state.createCard('column', { boardId, x, y, initialData: init(initialData) });
}

function addNote(state: WorkspaceState, boardId: BoardId, html: string, x: number, y: number, columnId: CardId | null = null, width = 240) {
  const initialData: Partial<NoteCard> = { html, width };
  return state.createCard('note', { boardId, columnId, x, y, initialData: init(initialData) });
}

function comparison(state: WorkspaceState, boardId: BoardId) {
  const left = addColumn(state, boardId, '来源 / 条目', origin, origin);
  const source = addNote(state, boardId, '原始材料：文章、摘录或链接', 0, 0, left);
  const right = addColumn(state, boardId, '说明 / 笔记', origin + strideX, origin);
  const note = addNote(state, boardId, '我的判断：哪里有用，哪里不够', 0, 0, right);
  state.createLine(source, note, 'straight');
}

function writing(state: WorkspaceState, boardId: BoardId) {
  const cells = [
    ['选题', '读者读完应该记住的一句话'],
    ['素材', '例子、引文、自己的经历'],
    ['大纲', '开头、转折、收束'],
    ['成稿', '先写最有把握的一段'],
  ] as const;
  cells.forEach(([title, html], index) => {
    const columnId = addColumn(state, boardId, title, origin + (index % 2) * strideX, origin + Math.floor(index / 2) * strideY);
    addNote(state, boardId, html, 0, 0, columnId);
  });
}

function moodboard(state: WorkspaceState, boardId: BoardId) {
  const items = ['主参考图', '配色', '材质与字体', '不想要的感觉'].map(text => ({
    id: crypto.randomUUID(), text, done: false,
  }));
  const initialData: Partial<TodoCard> = { title: '收集清单', items, width: columnWidth };
  state.createCard('todo', { boardId, x: origin, y: origin, initialData: init(initialData) });
  addNote(state, boardId, '主图：把参考图拖到这张卡片旁边', origin + strideX, origin, null, 260);
  addNote(state, boardId, '细节：材质、光线、局部', origin + strideX * 2, origin, null, 260);
}

function tracker(state: WorkspaceState, boardId: BoardId) {
  addNote(state, boardId, '先写清这张表在跟什么、做到哪一步算完成。', origin, origin, null, 420);
  const initialData: Partial<TableCard> = {
    width: 640,
    headers: ['序号', '项目', '日期', '备注'],
    rows: [[{ text: '' }, { text: '' }, { text: '' }, { text: '' }]],
  };
  state.createCard('table', { boardId, x: origin, y: origin + 220, initialData: init(initialData) });
}

const builders: Record<BoardTemplateId, (state: WorkspaceState, boardId: BoardId) => void> = {
  comparison, writing, moodboard, tracker,
};

export function applyBoardTemplate(boardId: BoardId, templateId: BoardTemplateId, store: TemplateStore = useWorkspaceStore) {
  const state = store.getState();
  if (!state.boards[boardId]) throw new Error('Board is unavailable.');
  builders[templateId](state, boardId);
}
