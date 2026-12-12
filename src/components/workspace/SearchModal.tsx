import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { buildWorkspaceSearchIndex, searchWorkspace, type WorkspaceSearchResult } from '../../lib/workspaceSearch';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { WorkspaceDialog } from './WorkspaceCanvas';

function revealCanvasCard(canvasRef: CanvasRef, boardId: string, cardId: string) {
  const state = useWorkspaceStore.getState();
  const root = canvasRef.current;
  if (!root || state.activeBoardId !== boardId) return;
  const target = root.querySelector('[data-card-id="' + CSS.escape(cardId) + '"]');
  if (!target) return;

  const view = root.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom) return;

  const viewport = state.boards[boardId].viewport;
  state.setViewport(boardId, {
    ...viewport,
    x: viewport.x + view.left + (view.width - Math.min(view.width, box.width)) / 2 - box.left,
    y: viewport.y + view.top + (view.height - Math.min(view.height, box.height)) / 2 - box.top,
  });
}

export function SearchModal({ canvasRef, onClose, onUnsorted }: {
  canvasRef: CanvasRef; onClose: () => void; onUnsorted: (id: string) => void;
}) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const boardId = useWorkspaceStore(s => s.activeBoardId);
  const [query, setQuery] = useState('');
  const [currentBoardOnly, setCurrentBoardOnly] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const composing = useRef(false);
  const listId = useId();

  const index = useMemo(() => buildWorkspaceSearchIndex(boards, cards), [boards, cards]);
  const scope = currentBoardOnly ? boardId : undefined;
  const results = useMemo(() => searchWorkspace(index, query, scope), [index, query, scope]);
  const selectedIndex = Math.min(activeIndex, results.length - 1);
  const active = results[selectedIndex];

  useEffect(() => {
    activeOption.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function open(result: WorkspaceSearchResult) {
    const state = useWorkspaceStore.getState();
    const card = result.cardId ? state.cards[result.cardId] : undefined;
    if (result.cardId && !card) return;
    const column = card?.columnId ? state.cards[card.columnId] : undefined;
    if (column?.type === 'column' && column.collapsed) state.toggleColumnCollapse(column.id);

    if (card?.boardId === 'unsorted') {
      state.selectCards([card.id]);
      onUnsorted(card.id);
      requestAnimationFrame(() => {
        document.querySelector('[data-unsorted-panel] [data-card-id="' + CSS.escape(card.id) + '"]')
          ?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    state.navigateToBoard(result.boardId);
    if (card) {
      state.selectCards([card.id]);
      requestAnimationFrame(() => revealCanvasCard(canvasRef, result.boardId, card.id));
    }
    onClose();
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || !active) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((selectedIndex + 1) % results.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((selectedIndex + results.length - 1) % results.length);
        break;
      case 'Enter':
        event.preventDefault();
        open(active);
        break;
    }
  }

  return <WorkspaceDialog title="搜索" onClose={onClose}>
    <div className="flex items-center gap-2 border-b border-(--border-chrome) pb-3 focus-within:border-(--accent-primary)">
      <Search size={16} aria-hidden="true" className="text-(--text-secondary)" />
      <input ref={inputRef} data-dialog-focus type="search" role="combobox" aria-label="搜索看板与卡片"
        aria-autocomplete="list" aria-controls={listId} aria-expanded={results.length > 0}
        aria-activedescendant={active ? listId + '-' + selectedIndex : undefined}
        placeholder="搜索看板与卡片…" value={query} onChange={e => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }} onKeyDown={navigate} onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; }}
        className="w-full bg-transparent text-ui outline-none" />
    </div>
    <div role="group" aria-label="搜索范围" className="my-2 flex gap-1">
      {[false, true].map(local => {
        const label = local ? '当前看板' : '整个工作区';
        return <button key={label} type="button" aria-pressed={currentBoardOnly === local} onClick={() => {
          setCurrentBoardOnly(local);
          setActiveIndex(0);
          inputRef.current?.focus();
        }} className="cursor-pointer rounded-(--radius-control) px-2 py-1 text-meta text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)">
          {label}
        </button>;
      })}
    </div>
    {query.trim() && !results.length && <p role="status" className="mt-4 text-ui text-(--text-secondary)">未找到匹配内容</p>}
    <ul id={listId} role="listbox" aria-label="搜索结果" hidden={!results.length}
      className="max-h-[48dvh] overflow-y-auto overscroll-contain">
      {results.map((result, i) => <li key={result.cardId ? 'card-' + result.cardId : 'board-' + result.boardId}
        id={listId + '-' + i} role="option" aria-selected={selectedIndex === i}
        ref={selectedIndex === i ? activeOption : undefined}
        onPointerMove={e => { if (e.pointerType === 'mouse') setActiveIndex(i); }}
        onMouseDown={e => e.preventDefault()} onClick={() => open(result)}
        className="cursor-pointer rounded-(--radius-control) px-2 py-2 aria-selected:bg-(--accent-primary-soft)">
        <span className="block truncate text-ui font-medium">{result.title}</span>
        {result.snippet && <span className="block wrap-anywhere text-ui">{result.snippet}</span>}
        <span className="block wrap-anywhere text-meta text-(--text-secondary)">{result.context}</span>
      </li>)}
    </ul>
  </WorkspaceDialog>;
}
