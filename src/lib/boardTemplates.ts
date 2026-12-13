import { useWorkspaceStore, type WorkspaceState } from '../store/useWorkspaceStore';
import type { BoardId, CardTint, CardTransactionOp, TextStyle } from '../types/workspace';
import { formatNoteText } from './textPalette';
import type { Accent } from './palette';

const pairs = {
  sky:   { inset: 'plum',  strip: 'blue',  color: 'blue-3' },
  sand:  { inset: 'blush', strip: 'amber', color: 'crimson' },
  sage:  { inset: 'teal',  strip: 'sage',  color: 'muted' },
  blush: { inset: 'mauve', strip: 'rose',  color: 'crimson-3' },
  slate: { inset: 'sky',   strip: 'slate', color: 'muted' },
  plum:  { inset: 'sky',   strip: 'plum',  color: 'blue-4' },
  teal:  { inset: 'sage',  strip: 'teal',  color: 'blue-1' },
} as const satisfies Partial<Record<CardTint, { inset: CardTint; strip: Accent; color: TextStyle['color'] }>>;

type Layout = {
  id: string;
  title: string;
  columns: boolean;
  slots: { title: string; tint: keyof typeof pairs; x: number; y: number }[];
  edges: [number, number][];
};

export const BOARD_TEMPLATES = [
  { id: 'comparison', title: '双栏对照', columns: true,
    slots: ([['方案 A', 'sky'], ['方案 B', 'sand']] as const)
      .map(([title, tint], i) => ({ title, tint, x: i * 352, y: 0 })), edges: [] },
  { id: 'kanban', title: '任务看板', columns: true,
    slots: ([['待办', 'sand'], ['进行中', 'sky'], ['已完成', 'sage']] as const)
      .map(([title, tint], i) => ({ title, tint, x: i * 304, y: 0 })), edges: [] },
  { id: 'matrix', title: '优先级四象限', columns: true,
    slots: ([['重要且紧急', 'blush'], ['重要不紧急', 'sky'], ['紧急不重要', 'sand'], ['不重要不紧急', 'slate']] as const)
      .map(([title, tint], i) => ({ title, tint, x: i % 2 * 312, y: Math.floor(i / 2) * 240 })), edges: [] },
  { id: 'map', title: '中心发散', columns: false,
    slots: [
      { title: '中心主题', tint: 'sand', x: 320, y: 112 },
      { title: '分支一', tint: 'sky', x: 0, y: 0 }, { title: '分支二', tint: 'teal', x: 640, y: 0 },
      { title: '分支三', tint: 'plum', x: 0, y: 224 }, { title: '分支四', tint: 'blush', x: 640, y: 224 },
    ], edges: [[0, 1], [0, 2], [0, 3], [0, 4]] },
] as const satisfies readonly Layout[];

export type BoardTemplateId = (typeof BOARD_TEMPLATES)[number]['id'];

export function layoutStyle(layout: BoardTemplateId, tint: keyof typeof pairs) {
  const { inset, strip, color } = pairs[tint];
  const hl = layout === 'map' && tint === 'sand' ? 'black'
    : layout === 'kanban' && tint === 'sage' ? 'cyan' : undefined;
  const textStyle: TextStyle = hl ? { bold: true, hl } : { bold: true, color };
  return { inset, strip, textStyle };
}

export function applyBoardTemplate(boardId: BoardId, templateId: BoardTemplateId,
  store: { getState: () => WorkspaceState } = useWorkspaceStore,
  canvas?: { heights: Map<string, number>; height: number }) {
  const state = store.getState();
  const board = state.boards[boardId];
  const layout = BOARD_TEMPLATES.find(t => t.id === templateId);
  if (!board || !layout) throw new Error('Board or layout unavailable.');
  const { x, y, zoom } = board.viewport;
  const roots = Object.values(state.cards).filter(c => c.boardId === boardId && !c.columnId);
  const left = (48 - x) / zoom;
  // Keep each batch below the entire board, even when a tall column is offscreen.
  const bottom = roots.reduce((edge, c) => {
    const height = canvas?.heights.get(c.id) ?? Math.max(c.minHeight ?? 0, c.type === 'column' ? 180 : 96);
    return Math.max(edge, c.y + height);
  }, -Infinity);
  const top = Math.max((48 - y) / zoom, bottom + 48);
  const ops: CardTransactionOp[] = [];
  const ids = layout.slots.map(slot => {
    const id = crypto.randomUUID();
    const pos = { id, boardId, x: left + slot.x, y: top + slot.y };
    const { inset, strip, textStyle } = layoutStyle(layout.id, slot.tint);
    const surface = { tint: slot.tint, topStripColor: strip };
    if (layout.columns) {
      ops.push({ op: 'create', cardType: 'column', ...pos, initialData: { width: 272, title: slot.title, ...surface, textStyle } });
      ops.push({ op: 'create', cardType: 'note', boardId, columnId: id, initialData: { html: '', tint: inset } });
    } else {
      ops.push({ op: 'create', cardType: 'note', ...pos, initialData: { width: 232, html: formatNoteText(slot.title, textStyle), ...surface } });
    }
    return id;
  });
  for (const [from, to] of layout.edges) {
    ops.push({ op: 'createLine', fromCardId: ids[from], toCardId: ids[to], style: 'straight' });
  }
  const result = state.commitCardTransaction(ops);
  if (result.ok && canvas && roots.length) {
    const groupHeight = Math.max(...layout.slots.map(s => s.y)) + (layout.columns ? 144 : 64);
    const visibleTop = Math.max(canvas.height * 0.35, canvas.height - 80 - groupHeight * zoom);
    if (top * zoom + y > visibleTop) state.setViewport(boardId, { x, y: visibleTop - top * zoom, zoom });
  }
  return result;
}
