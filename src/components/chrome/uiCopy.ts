import type { CardType } from '../../types/workspace';

export const appleShortcuts = /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.platform ?? '');
export const shortcutModifier = appleShortcuts ? '⌘' : 'Ctrl+';

export function boardDisplayTitle(board: { id: string; title: string }) {
  return board.id === 'home' && board.title === 'Home' ? '首页' : board.title;
}

export function formatCountLabel({ boards, cards }: { boards: number; cards: number }) {
  const parts: string[] = [];
  if (boards) parts.push(boards + ' 个看板');
  if (cards || !boards) parts.push(cards + ' 张卡片');
  return parts.join(' · ');
}

export const cardTypeLabel: Record<CardType, string> = {
  note: '笔记',
  link: '链接',
  todo: '待办',
  image: '图片',
  table: '表格',
  column: '分栏',
  board: '看板',
  document: '长文档',
  heading: '标题',
  color: '色卡',
  media: '音视频',
  sketch: '手绘草图',
};

export function localizeImageError(message: string) {
  const prefix = 'Could not add ';
  return message.startsWith(prefix) ? '无法添加 ' + message.slice(prefix.length) : message;
}
