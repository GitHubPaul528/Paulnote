import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, ListChecks, Search } from 'lucide-react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { subscribeLocalDayChange, todayDateString } from '../../lib/dueDate';
import {
  conditionTokens, hasSearchConditions, parseSearchQuery, searchFacets, filterSearchIndex,
} from '../../lib/searchFilters';
import { deriveTodayTasks, toggleTodoItemById, type TodayTaskItem } from '../../lib/todayTasks';
import { browseWorkspace, buildWorkspaceSearchIndex, searchWorkspace, type WorkspaceSearchResult } from '../../lib/workspaceSearch';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { SearchControls, typeIcons } from './SearchControls';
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

export function SearchModal({ recent, canvasRef, onClose, onUnsorted }: {
  recent: string[]; canvasRef: CanvasRef; onClose: () => void; onUnsorted: (id: string) => void;
}) {
  const boards = useWorkspaceStore(s => s.boards);
  const cards = useWorkspaceStore(s => s.cards);
  const boardId = useWorkspaceStore(s => s.activeBoardId);
  const [mode, setMode] = useState<'search' | 'today'>('search');
  const [today, setToday] = useState(() => todayDateString());
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState('');
  const [overdue, setOverdue] = useState(false);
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
  const combined = picked + ' ' + query;
  const parsed = useMemo(() => parseSearchQuery(combined), [combined]);
  const facets = useMemo(() => searchFacets(index), [index]);
  const filterNow = useMemo(() => new Date(), [today]);
  const filtered = useMemo(() => {
    const matches = filterSearchIndex(index, parsed.conditions, filterNow);
    if (!overdue) return matches;
    const ids = new Set(todayGroups.overdue.map(item => item.cardId));
    return matches.filter(entry => entry.cardId && ids.has(entry.cardId));
  }, [index, parsed, filterNow, overdue, todayGroups]);
  const scope = currentBoardOnly ? boardId : undefined;
  const idle = !parsed.text && !hasSearchConditions(parsed.conditions) && !scope && !overdue;
  const visits = useMemo(() => {
    const entries = new Map(index.map(entry => [entry.cardId ? 'card:' + entry.cardId : 'board:' + entry.boardId, entry]));
    return recent.flatMap(key => entries.get(key) ?? []);
  }, [index, recent]);
  const results = useMemo(() => {
    if (parsed.text) return searchWorkspace(filtered, parsed.text, scope);
    if (!idle) return browseWorkspace(filtered, scope);
    const initial = visits.length ? visits : [...index].sort((a,b) => b.facet.createdAt - a.facet.createdAt).slice(0, 6);
    return browseWorkspace(initial).map((row, i) => ({
      ...row, title: initial[i].title.text || initial[i].fields[0]?.text.slice(0, 72) || row.title,
    }));
  }, [filtered, parsed, scope, idle, visits, index]);
  const selectedIndex = Math.min(activeIndex, results.length - 1);
  const active = results[selectedIndex];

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

  useLayoutEffect(() => {
    if (mode === 'search') inputRef.current?.focus({ preventScroll: true });
  }, [mode]);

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

  const close = <button type="button" aria-label="关闭" onClick={onClose}
    className="cursor-pointer rounded-md border border-(--border-chrome) px-1.5 py-0.5 text-meta text-(--text-secondary) hover:bg-(--bg-hover)">Esc</button>;
  return <WorkspaceDialog title="搜索" customLayout anchored onClose={onClose}>
    <div className="group/search flex max-h-[81dvh] min-h-0 flex-col">
      {mode === 'today' ? <>
        <div className="flex items-center justify-between border-b border-(--border-chrome) p-4">
          <button data-search-tab="search" className="flex cursor-pointer items-center gap-2 text-(--text-secondary)" onClick={() => setMode('search')}>
            <ArrowLeft size={16}/>搜索
          </button>
          <h2 className="font-semibold">今日待办</h2>{close}
        </div>
        <div className="flex min-h-0 flex-col p-3"><TodayTasks groups={todayGroups} onToggleDone={toggleTaskDone} onJump={jumpToTask} /></div>
      </> : <>
        <div className="flex shrink-0 items-center gap-3 px-5 pt-4 pb-3">
          <Search size={20} strokeWidth={1.8} aria-hidden="true" className="text-(--text-secondary)" />
          <input ref={inputRef} data-dialog-focus type="search" role="combobox" aria-label="搜索看板与卡片"
            aria-autocomplete="list" aria-controls={listId} aria-expanded={results.length > 0}
            aria-activedescendant={active ? listId + '-' + selectedIndex : undefined}
            placeholder="搜索卡片、看板、标签…" value={query} onChange={event => {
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
            className="min-w-0 flex-1 bg-transparent text-[17px] leading-7 outline-none placeholder:text-(--text-muted)" />
          {close}
        </div>
        <SearchControls conditions={parsed.conditions} tokens={conditionTokens(combined)} tags={facets.tags}
          local={currentBoardOnly} overdue={overdue} apply={(tokens, local, late) => {
            setCurrentBoardOnly(local);
            setPicked(tokens);
            setOverdue(late);
            applyQuery(parsed.text);
          }}/>
        <div className="flex max-h-[min(49dvh,21rem)] min-h-[min(30dvh,10rem)] flex-col group-has-[[data-filter][aria-expanded=true]]/search:h-[min(40dvh,17rem)]">
          {results.length > 0 && <p className="px-5 pt-3 pb-1.5 text-meta text-(--text-secondary)" aria-live="polite">
            {idle ? (visits.length ? '最近访问' : '最近创建') : results.length + ' 个结果'}
          </p>}
          {!results.length && <div className="m-auto text-center text-(--text-secondary)">
            <p role="status">{idle ? '暂无卡片' : '未找到匹配内容'}</p>
            {!idle && <button className="mt-2 cursor-pointer text-body text-(--accent-primary)" onClick={() => {
              setPicked(''); setOverdue(false); setCurrentBoardOnly(false); applyQuery('');
            }}>重新搜索</button>}
          </div>}
          <ul id={listId} role="listbox" aria-label="搜索结果" hidden={!results.length}
            className="min-h-0 space-y-0.5 overflow-y-auto overscroll-contain px-2 pb-2">
            {results.map((result, i) => {
              const Icon = typeIcons[result.cardId ? cards[result.cardId].type : 'board'];
              return <li key={result.cardId ? 'card-' + result.cardId : 'board-' + result.boardId}
                id={listId + '-' + i} role="option" aria-selected={selectedIndex === i}
                ref={selectedIndex === i ? activeOption : undefined}
                onPointerMove={e => { if (e.pointerType === 'mouse') setActiveIndex(i); }}
                onMouseDown={e => e.preventDefault()} onClick={() => open(result)}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 aria-selected:bg-(--accent-primary-soft)">
                <Icon size={17} strokeWidth={1.7} className="shrink-0 text-(--text-secondary)"/>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3">
                    <span className="truncate text-ui font-medium"><MarkedText text={result.title} marks={result.titleMarks} /></span>
                    <span title={result.context} className="truncate text-meta text-(--text-secondary) sm:ml-auto sm:max-w-[48%] sm:shrink-0">{result.context}</span>
                  </div>
                  {result.snippet && <span className="mt-0.5 line-clamp-2 wrap-anywhere text-body text-(--text-secondary)"><MarkedText text={result.snippet} marks={result.marks} /></span>}
                  {result.due && <span className="block truncate text-meta text-(--text-secondary)">{result.due}</span>}
                </div>
              </li>;
          })}
          </ul>
        </div>
        <footer className="flex shrink-0 items-center justify-between border-t border-(--border-chrome) px-4 py-2 text-meta text-(--text-secondary)">
          <span className="whitespace-pre">↑ ↓  选择    ↵  打开</span>
          <button data-search-tab="today" onClick={() => setMode('today')}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-body font-medium text-(--text-primary) hover:bg-(--bg-hover)">
            <ListChecks size={16}/>今日待办
            {todayGroups.total > 0 && <span className="tabular-nums text-(--accent-primary)">{todayGroups.total}</span>}
          </button>
        </footer>
      </>}
    </div>
  </WorkspaceDialog>;
}
