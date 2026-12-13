import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { subscribeLocalDayChange, todayDateString } from '../../lib/dueDate';
import {
  clearSearchConditions, hasSearchConditions, parseSearchQuery, searchFacets, filterSearchIndex,
  toggleDateToken, toggleTagToken, toggleTypeToken,
} from '../../lib/searchFilters';
import { deriveTodayTasks, toggleTodoItemById, type TodayTaskItem } from '../../lib/todayTasks';
import { browseWorkspace, buildWorkspaceSearchIndex, searchWorkspace, type WorkspaceSearchResult } from '../../lib/workspaceSearch';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { TodayTasks } from './TodayTasks';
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

function MarkedText({ text, marks }: { text: string; marks: Array<[number, number]> }) {
  if (!marks.length) return text;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  marks.forEach(([start, end], index) => {
    const from = Math.max(start, cursor);
    const to = Math.min(end, text.length);
    if (from > cursor) nodes.push(text.slice(cursor, from));
    if (to > from) nodes.push(<mark key={index} className="rounded-sm bg-(--accent-primary-soft) text-(--text-primary)">{text.slice(from, to)}</mark>);
    cursor = Math.max(cursor, to);
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function SearchModal({ canvasRef, onClose, onUnsorted }: {
  canvasRef: CanvasRef; onClose: () => void; onUnsorted: (id: string) => void;
}) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const boardId = useWorkspaceStore(s => s.activeBoardId);
  const [mode, setMode] = useState<'search' | 'today'>('search');
  const [today, setToday] = useState(() => todayDateString());
  const [query, setQuery] = useState('');
  const [currentBoardOnly, setCurrentBoardOnly] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const composing = useRef(false);
  const queryRef = useRef('');
  const retainSelection = useRef(false);
  const listId = useId();

  useEffect(() => subscribeLocalDayChange(setToday), []);

  const todayGroups = useMemo(() => deriveTodayTasks(boards, cards, today), [boards, cards, today]);
  const index = useMemo(() => buildWorkspaceSearchIndex(boards, cards), [boards, cards]);
  const parsed = useMemo(() => parseSearchQuery(query), [query]);
  const facets = useMemo(() => searchFacets(index), [index]);
  const filterNow = useMemo(() => new Date(), [today]);
  const filtered = useMemo(() => filterSearchIndex(index, parsed.conditions, filterNow), [index, parsed, filterNow]);
  const scope = currentBoardOnly ? boardId : undefined;
  const results = useMemo(() => {
    if (parsed.text) return searchWorkspace(filtered, parsed.text, scope);
    return hasSearchConditions(parsed.conditions) ? browseWorkspace(filtered, scope) : [];
  }, [filtered, parsed, scope]);
  const selectedIndex = Math.min(activeIndex, results.length - 1);
  const active = results[selectedIndex];
  const filtering = hasSearchConditions(parsed.conditions);

  useEffect(() => {
    if (mode !== 'search') return;
    const option = activeOption.current;
    const list = option?.parentElement;
    if (!option || !list) return;
    const reveal = () => {
      const optionBox = option.getBoundingClientRect();
      const listBox = list.getBoundingClientRect();
      if (optionBox.top < listBox.top) list.scrollTop += optionBox.top - listBox.top;
      else if (optionBox.bottom > listBox.bottom) list.scrollTop += optionBox.bottom - listBox.bottom;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [active, mode]);

  function openLocation(targetBoardId: string, cardId?: string) {
    const state = useWorkspaceStore.getState();
    const card = cardId ? state.cards[cardId] : undefined;
    if (cardId && !card) return;
    const destinationBoardId = card ? card.boardId : targetBoardId;
    if (destinationBoardId !== 'unsorted' && !Object.hasOwn(state.boards, destinationBoardId)) return;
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
    state.navigateToBoard(destinationBoardId);
    if (card) {
      state.selectCards([card.id]);
      requestAnimationFrame(() => revealCanvasCard(canvasRef, destinationBoardId, card.id));
    }
    onClose();
  }

  function open(result: WorkspaceSearchResult) {
    openLocation(result.boardId, result.cardId);
  }

  function toggleTaskDone(item: TodayTaskItem) {
    const state = useWorkspaceStore.getState();
    toggleTodoItemById(state.cards, item.cardId, item.itemId, true, state.updateCard);
  }

  function jumpToTask(item: TodayTaskItem) {
    openLocation(item.boardId, item.cardId);
  }

  function switchMode(next: 'search' | 'today') {
    setMode(next);
    if (next === 'search') {
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    }
  }

  function applyQuery(next: string) {
    retainSelection.current = false;
    queryRef.current = next;
    setQuery(next);
    setActiveIndex(0);
    inputRef.current?.focus();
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

  const pressed = 'option-tab';
  return <WorkspaceDialog title="搜索" anchored onClose={onClose}>
    <div className="flex max-h-[calc(82dvh-6.5rem)] flex-col">
      <div role="tablist" aria-label="面板视图" className="option-strip mb-3 w-fit shrink-0">
        <button type="button" role="tab" data-search-tab="search" aria-selected={mode === 'search'}
          aria-pressed={mode === 'search'} onClick={() => switchMode('search')} className="option-tab">
          搜索
        </button>
        <button type="button" role="tab" data-search-tab="today" aria-selected={mode === 'today'}
          aria-pressed={mode === 'today'} onClick={() => switchMode('today')} className="option-tab">
          今日待办
          {todayGroups.total > 0 && <span className="ml-1.5 text-meta tabular-nums opacity-75">{todayGroups.total}</span>}
        </button>
      </div>
      {mode === 'today' ? (
        <TodayTasks groups={todayGroups} onToggleDone={toggleTaskDone} onJump={jumpToTask} />
      ) : <>
        <div className="dialog-input flex min-h-11 shrink-0 items-center gap-2.5 bg-(--bg-chrome)">
          <Search size={16} aria-hidden="true" className="text-(--text-secondary)" />
          <input ref={inputRef} data-dialog-focus type="search" role="combobox" aria-label="搜索看板与卡片"
            aria-autocomplete="list" aria-controls={listId} aria-expanded={results.length > 0}
            aria-activedescendant={active ? listId + '-' + selectedIndex : undefined}
            placeholder="搜索，或 #标签、type:图片、今天、到期" value={query} onChange={event => {
              const next = event.target.value;
              const native = event.nativeEvent;
              const retain = composing.current || ('isComposing' in native && native.isComposing) || retainSelection.current;
              retainSelection.current = false;
              const previous = queryRef.current;
              queryRef.current = next;
              setQuery(next);
              if (!retain && previous !== next) setActiveIndex(0);
            }} onKeyDown={navigate} onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => {
              composing.current = false;
              retainSelection.current = true;
              setTimeout(() => { retainSelection.current = false; }, 0);
            }}
            className="min-w-0 flex-1 bg-transparent text-ui outline-none" />
        </div>
        <div className="min-h-0 overflow-y-auto">
          <div role="group" aria-label="搜索范围" className="option-strip mt-4 mb-1 w-fit">
            {[false, true].map(local => {
              const label = local ? '当前看板' : '整个工作区';
              return <button key={label} type="button" aria-pressed={currentBoardOnly === local} onClick={() => {
                setCurrentBoardOnly(local);
                setActiveIndex(0);
                inputRef.current?.focus();
              }} className="option-tab">
                {label}
              </button>;
            })}
          </div>
          <div role="group" aria-label="日期" className="option-strip mt-2 w-fit max-w-full flex-wrap">
            {(['今天', '到期'] as const).map(token => <button key={token} type="button" className={pressed}
              aria-pressed={token === '今天' ? parsed.conditions.createdToday : parsed.conditions.dueToday}
              onClick={() => applyQuery(toggleDateToken(query, token))}>{token}</button>)}
            {filtering && <button type="button" className={pressed} onClick={() => applyQuery(clearSearchConditions(query))}>清空筛选</button>}
          </div>
          {facets.types.length > 0 && <div role="group" aria-label="类型" className="option-strip mt-2 max-w-full flex-wrap">
            {facets.types.map(label => <button key={label} type="button" className={pressed}
              aria-pressed={parsed.conditions.types.includes(label)}
              onClick={() => applyQuery(toggleTypeToken(query, label))}>{label}</button>)}
          </div>}
          {facets.tags.length > 0 && <div role="group" aria-label="标签" className="option-strip mt-2 max-w-full flex-wrap">
            {facets.tags.map(tag => <button key={tag} type="button" className={pressed}
              aria-pressed={parsed.conditions.tags.some(item => item.toLocaleLowerCase() === tag.toLocaleLowerCase())}
              onClick={() => applyQuery(toggleTagToken(query, tag))}>#{tag}</button>)}
          </div>}
        </div>
        {(parsed.text || filtering) && !results.length && <p role="status" className="py-8 text-center text-ui text-(--text-secondary)">未找到匹配内容</p>}
        <ul id={listId} role="listbox" aria-label="搜索结果" hidden={!results.length}
          className="mt-3 max-h-[clamp(5rem,44dvh-5.5rem,44dvh)] shrink-0 space-y-0.5 overflow-y-auto overscroll-contain">
          {results.map((result, i) => <li key={result.cardId ? 'card-' + result.cardId : 'board-' + result.boardId}
            id={listId + '-' + i} role="option" aria-selected={selectedIndex === i}
            ref={selectedIndex === i ? activeOption : undefined}
            onPointerMove={e => { if (e.pointerType === 'mouse') setActiveIndex(i); }}
            onMouseDown={e => e.preventDefault()} onClick={() => open(result)}
            className="cursor-pointer space-y-1 rounded-lg px-3 py-2.5 aria-selected:bg-(--accent-primary-soft)">
            <span className="block truncate text-ui font-medium"><MarkedText text={result.title} marks={result.titleMarks} /></span>
            {result.snippet && <span className="block wrap-anywhere text-body text-(--text-secondary)"><MarkedText text={result.snippet} marks={result.marks} /></span>}
            {result.due && <span className="block text-meta text-(--text-secondary)">{result.due}</span>}
            <span className="block wrap-anywhere text-meta text-(--text-secondary)">{result.context}</span>
          </li>)}
        </ul>
      </>}
    </div>
  </WorkspaceDialog>;
}
