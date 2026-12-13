import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { type TodayTaskBucket, type TodayTaskGroups, type TodayTaskItem } from '../../lib/todayTasks';

const BUCKET_META: Array<{
  key: TodayTaskBucket;
  title: string;
  dueTone: string;
  itemsOf: (groups: TodayTaskGroups) => TodayTaskItem[];
}> = [
  { key: 'overdue', title: '逾期', dueTone: 'text-[var(--accent-danger)] font-medium', itemsOf: g => g.overdue },
  { key: 'today', title: '今天', dueTone: 'text-[var(--accent-primary)] font-medium', itemsOf: g => g.todayItems },
  { key: 'upcoming7', title: '未来七天', dueTone: 'text-[var(--text-secondary)]', itemsOf: g => g.upcoming7 },
];

export function TodayTasks({
  groups,
  onToggleDone,
  onJump,
}: {
  groups: TodayTaskGroups;
  onToggleDone: (item: TodayTaskItem) => void;
  onJump: (item: TodayTaskItem) => void;
}) {
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const flatItems = useMemo(
    () => [...groups.overdue, ...groups.todayItems, ...groups.upcoming7],
    [groups],
  );
  const selectedIndex = flatItems.length ? Math.min(activeIndex, flatItems.length - 1) : -1;
  const active = selectedIndex >= 0 ? flatItems[selectedIndex] : undefined;
  const activeKey = active ? active.cardId + ':' + active.itemId : '';

  useEffect(() => {
    listRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const option = activeOptionRef.current;
    const list = listRef.current;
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
  }, [activeKey]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!active || !flatItems.length) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActiveIndex((selectedIndex + 1) % flatItems.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActiveIndex((selectedIndex + flatItems.length - 1) % flatItems.length);
        break;
      case 'Enter':
        event.preventDefault();
        onJump(active);
        break;
      case ' ':
        if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') return;
        event.preventDefault();
        onToggleDone(active);
        break;
    }
  }

  if (!groups.total) {
    return (
      <div role="status" className="py-10 text-center">
        <p className="text-ui font-medium text-(--text-primary)">近期没有未完成待办</p>
        <p className="mt-1.5 text-meta text-(--text-secondary)">
          为待办设置截止日期后，逾期、今天和未来七天的未完成项会自动汇总在这里
        </p>
      </div>
    );
  }

  let runningIndex = 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-meta text-(--text-secondary) tabular-nums">
        <span>逾期 {groups.overdue.length}</span>
        <span>今天 {groups.todayItems.length}</span>
        <span>未来七天 {groups.upcoming7.length}</span>
      </div>
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={0}
        aria-label="今日待办列表"
        aria-activedescendant={selectedIndex >= 0 ? listId + '-' + selectedIndex : undefined}
        onKeyDown={handleKeyDown}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-(--accent-primary)/30"
      >
        {BUCKET_META.map(section => {
          const items = section.itemsOf(groups);
          if (!items.length) return null;
          return (
            <section key={section.key} aria-label={section.title} data-today-bucket={section.key} className="space-y-1">
              <header className="flex items-center justify-between px-1 text-meta font-medium text-(--text-secondary)">
                <span>{section.title}</span>
                <span className="tabular-nums">{items.length}</span>
              </header>
              <div className="space-y-0.5">
                {items.map(item => {
                  const index = runningIndex++;
                  const isSelected = index === selectedIndex;
                  const optionId = listId + '-' + index;
                  return (
                    <div
                      key={item.cardId + ':' + item.itemId}
                      id={optionId}
                      role="option"
                      aria-selected={isSelected}
                      data-today-task-card={item.cardId}
                      data-today-task-item={item.itemId}
                      ref={isSelected ? activeOptionRef : undefined}
                      onPointerMove={e => { if (e.pointerType === 'mouse') setActiveIndex(index); }}
                      onClick={() => onJump(item)}
                      className="group flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 transition-[background-color] duration-150 ease-out hover:bg-(--bg-hover) aria-selected:bg-(--accent-primary-soft) motion-reduce:transition-none"
                    >
                      <input
                        type="checkbox"
                        checked={false}
                        aria-label={'完成待办：' + item.text}
                        onClick={e => e.stopPropagation()}
                        onMouseDown={e => e.stopPropagation()}
                        onChange={() => onToggleDone(item)}
                        className="mt-1 size-3.5 shrink-0 cursor-pointer accent-(--accent-primary)"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 flex-1 wrap-anywhere text-body text-(--text-primary)">{item.text}</span>
                          <span className={'shrink-0 text-meta whitespace-nowrap tabular-nums ' + section.dueTone}>
                            {item.dueLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-meta text-(--text-secondary)">
                          <span className="min-w-0 truncate">{item.context}</span>
                          <span
                            aria-hidden="true"
                            className="inline-flex shrink-0 items-center gap-0.5 text-(--text-muted) opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-aria-selected:opacity-100 motion-reduce:transition-none"
                          >
                            前往
                            <ArrowUpRight size={12} />
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
