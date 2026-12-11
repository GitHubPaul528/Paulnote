import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { boardAncestry } from '../chrome/TopBar';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Board, Card } from '../../types/workspace';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { cardTypeLabel } from '../chrome/uiCopy';
import { WorkspaceDialog } from './WorkspaceCanvas';

export function cardText(card: Card, boards: Record<string, Board>): string {
  switch (card.type) {
    case 'board': return boards[card.targetBoardId]?.title ?? '';
    case 'column': return card.title;
    case 'image': return card.caption;
    case 'link': return [card.title, card.url].filter(Boolean).join(' · ');
    case 'todo': return [card.title, ...card.items.map(item => item.text)].filter(Boolean).join(' · ');
    case 'table': return [...card.headers, ...card.rows.flatMap(row => row.map(cell => cell.text))].filter(Boolean).join(' · ');
    case 'document': return [card.title, card.body, card.caption].filter(Boolean).join(' · ');
    case 'heading': return card.text;
    case 'color': return [card.name, card.hex].filter(Boolean).join(' ');
    case 'media': return [card.title, card.url, card.caption].filter(Boolean).join(' · ');
    case 'sketch': return card.caption ?? '';
    case 'note': {
      const template = document.createElement('template');
      template.innerHTML = card.html.replace(/<br\s*\/?>|<\/p>/gi, '$& ');
      return (template.content.textContent ?? '').replace(/\s+/g, ' ').trim();
    }
  }
}

interface Result { boardId: string; cardId?: string; title: string; context: string }

export function SearchModal({ canvasRef, onClose, onUnsorted }: {
  canvasRef: CanvasRef; onClose: () => void; onUnsorted: (id: string) => void;
}) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const [query, setQuery] = useState('');
  const index = useMemo(() => {
    const paths = new Map(Object.values(boards).map(board => {
      const ancestry = boardAncestry(boards, board.id);
      const path = ancestry.map(b => b.title);
      if (ancestry[0]?.parentId === 'unsorted') path.unshift('未整理');
      return [board.id, path.join(' / ')];
    }));
    const entries: Result[] = Object.values(boards).map(b => ({ boardId: b.id, title: b.title, context: paths.get(b.id)! }));
    for (const card of Object.values(cards)) {
      if (card.type === 'board') continue;
      const path = paths.get(card.boardId) ?? '未整理';
      const column = card.columnId && cards[card.columnId];
      entries.push({ boardId: card.boardId, cardId: card.id, title: cardText(card, boards),
        context: [path, column && column.type === 'column' && column.title, cardTypeLabel[card.type]].filter(Boolean).join(' / ') });
    }
    return entries;
  }, [boards, cards]);
  const term = query.trim().toLocaleLowerCase();
  const results = useMemo(() => {
    if (!term) return [];
    const exact: Result[] = [], partial: Result[] = [];
    const words = term.split(/\s+/);
    for (const entry of index) {
      const title = entry.title.toLocaleLowerCase();
      if (title.includes(term)) exact.push(entry);
      else if (words.every(word => title.includes(word))) partial.push(entry);
    }
    return [...exact, ...partial];
  }, [index, term]);

  function open(result: Result) {
    const state = useWorkspaceStore.getState();
    if (result.boardId === 'unsorted' && result.cardId) {
      onUnsorted(result.cardId);
      return;
    }
    state.navigateToBoard(result.boardId);
    if (result.cardId) {
      const card = state.cards[result.cardId];
      const column = card.columnId && state.cards[card.columnId];
      if (column && column.type === 'column' && column.collapsed) state.toggleColumnCollapse(column.id);
      state.selectCards([card.id]);
      requestAnimationFrame(() => {
        const root = canvasRef.current;
        const target = root?.querySelector('[data-card-id="' + CSS.escape(card.id) + '"]');
        if (!root || !target || useWorkspaceStore.getState().activeBoardId !== result.boardId) return;
        const view = root.getBoundingClientRect(), box = target.getBoundingClientRect();
        if (box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom) return;
        const viewport = useWorkspaceStore.getState().boards[result.boardId].viewport;
        state.setViewport(result.boardId, { ...viewport,
          x: viewport.x + view.left + view.width / 2 - box.left - Math.min(view.width, box.width) / 2,
          y: viewport.y + view.top + view.height / 2 - box.top - Math.min(view.height, box.height) / 2 });
      });
    }
    onClose();
  }
  return <WorkspaceDialog title="搜索" onClose={onClose}>
    <form className="flex items-center gap-2 border-b border-(--border-chrome) pb-3" onSubmit={e => { e.preventDefault(); if (results[0]) open(results[0]); }}>
      <Search size={16} className="text-(--text-secondary)" />
      <input data-dialog-focus type="search" aria-label="搜索看板与卡片" placeholder="搜索看板与卡片..." value={query}
        onChange={e => setQuery(e.target.value)} className="w-full bg-transparent text-sm outline-none" />
    </form>
    {term && !results.length && <p role="status" className="mt-4 text-sm text-(--text-secondary)">未找到匹配内容</p>}
    <ul>{results.map(result => <li key={result.cardId ? 'card-' + result.cardId : 'board-' + result.boardId}>
      <button type="button" onClick={() => open(result)} className="mt-1 block w-full rounded-(--radius-control) px-2 py-2 text-left hover:bg-(--bg-hover)">
        <span className="line-clamp-2 break-words text-sm">{result.title}</span>
        <span className="block truncate text-xs text-(--text-secondary)">{result.context}</span>
      </button>
    </li>)}</ul>
  </WorkspaceDialog>;
}
