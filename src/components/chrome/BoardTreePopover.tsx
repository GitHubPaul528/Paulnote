import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FolderTree } from 'lucide-react';
import { resolveBoardColorStyle } from '../../lib/boardIcons';
import { formatCounts, getBoardCounts, useWorkspaceStore } from '../../store/useWorkspaceStore';
import { boardDisplayTitle, formatCountLabel } from './uiCopy';
import type { Board, BoardId, Card, CardId } from '../../types/workspace';

interface BoardNode {
  board: Board;
  count: string;
  children: BoardNode[];
}

export function buildBoardTree(boards: Record<BoardId, Board>, cards: Record<CardId, Card>): BoardNode | null {
  const byOwner = new Map<BoardId, Record<CardId, Card>>();
  for (const card of Object.values(cards)) {
    let owned = byOwner.get(card.boardId);
    if (!owned) {
      owned = Object.create(null) as Record<CardId, Card>;
      byOwner.set(card.boardId, owned);
    }
    owned[card.id] = card;
  }
  const nodes = new Map<BoardId, BoardNode>();
  for (const board of Object.values(boards)) {
    nodes.set(board.id, { board, count: formatCounts(getBoardCounts(board.id, byOwner.get(board.id) ?? {})), children: [] });
  }
  for (const node of nodes.values()) {
    // With one parent per board, only a link back to Home could introduce a reachable cycle.
    if (node.board.id !== 'home' && node.board.parentId !== null) nodes.get(node.board.parentId)?.children.push(node);
  }
  for (const node of nodes.values()) {
    node.children.sort((a, b) => a.board.title.localeCompare(b.board.title, undefined, { numeric: true }) ||
      a.board.id.localeCompare(b.board.id));
  }
  return nodes.get('home') ?? null;
}

function BoardDirectory({ onSelect }: { onSelect: (id: BoardId) => void }) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const active = useWorkspaceStore(s => s.activeBoardId);
  const root = useMemo(() => buildBoardTree(boards, cards), [boards, cards]);
  const [collapsed, setCollapsed] = useState(() => new Set<BoardId>());
  function toggle(id: BoardId) {
    setCollapsed(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function row({ board, children }: BoardNode): React.ReactNode {
    const expanded = !collapsed.has(board.id);
    const current = board.id === active;
    return <li key={board.id}>
      <div className={'flex items-center rounded-(--radius-control) ' + (current ? 'bg-(--accent-primary-soft)' : 'hover:bg-(--bg-hover)')}>
        {children.length > 0 ? <button type="button" aria-expanded={expanded}
          aria-label={(expanded ? '折叠 ' : '展开 ') + boardDisplayTitle(board)} onClick={() => toggle(board.id)}
          className="grid size-6 shrink-0 place-items-center text-(--text-secondary)">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button> : <span className="w-6 shrink-0" />}
        <button type="button" aria-current={current ? 'page' : undefined} title={boardDisplayTitle(board)} onClick={() => onSelect(board.id)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-(--radius-control) py-1.5 pr-2 text-left">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: resolveBoardColorStyle(board.iconColor) }} />
          <span className={'truncate ' + (current ? 'font-semibold' : '')}>{boardDisplayTitle(board)}</span>
          <span className="ml-auto shrink-0 text-meta text-(--text-muted) tabular-nums">{formatCountLabel(getBoardCounts(board.id, cards))}</span>
        </button>
      </div>
      {expanded && children.length > 0 && <ul className="ml-3">{children.map(row)}</ul>}
    </li>;
  }
  return <nav aria-label="看板目录" className="absolute top-full left-0 z-30 mt-1 max-h-[65dvh] w-72 max-w-[calc(100vw-4rem)] overflow-auto rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) p-1.5 shadow-(--shadow-popover)">
    <ul>{root && row(root)}</ul>
  </nav>;
}

export function BoardTreePopover() {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return <div ref={wrapper} className="relative shrink-0">
    <button ref={trigger} type="button" aria-label="看板目录" title="看板目录" aria-expanded={open}
      className="grid size-8 place-items-center rounded-(--radius-control) text-(--text-secondary) hover:bg-(--bg-hover) aria-expanded:bg-(--bg-hover)"
      onClick={() => setOpen(!open)}><FolderTree size={16} aria-hidden="true" /></button>
    {open && <BoardDirectory onSelect={id => {
      useWorkspaceStore.getState().navigateToBoard(id);
      setOpen(false);
      trigger.current?.focus();
    }} />}
  </div>;
}
