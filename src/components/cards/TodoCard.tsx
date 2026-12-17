import { CardText, FieldFormat, fieldStyle } from './FieldFormat';
import { positionCardPopover } from './positionCardPopover';
import { Calendar, ChevronDown, ChevronRight, Plus, X } from 'lucide-react';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  classifyDueDate,
  formatDueDateLabel,
  shiftDueDate,
  subscribeLocalDayChange,
  todayDateString,
  type DueDateStatus,
} from '../../lib/dueDate';
import {
  loadTodoCompletedCollapsed,
  saveTodoCompletedCollapsed,
  summarizeTodoProgress,
} from '../../lib/todayTasks';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { TodoCard as Todo, TodoItem } from '../../types/workspace';
import { DragFirstField, dragField } from './DragFirstField';
import { CardFrame, toolButton, type CardProps } from './CardFrame';

export function addItem(items: TodoItem[], after: number, id: string) {
  const at = after + 1;
  return [...items.slice(0, at), { id, text: '', done: false }, ...items.slice(at)];
}
export function editItem(items: TodoItem[], id: string, patch: Partial<Omit<TodoItem, 'id'>>) {
  return items.map(item => {
    if (item.id !== id) return item;
    const next = { ...item, ...patch };
    if ('dueDate' in patch && patch.dueDate === undefined) delete next.dueDate;
    return next;
  });
}
export function removeItem(items: TodoItem[], id: string) {
  return items.filter(item => item.id !== id);
}

const dueTone: Record<DueDateStatus, string> = {
  overdue: 'text-[var(--accent-danger)]',
  today: 'font-medium text-[var(--accent-primary)]',
  upcoming: 'text-[var(--text-muted)]',
  done: 'text-[var(--text-muted)] line-through',
};
const quickAction = toolButton + ' h-8 flex-1 px-2 text-ui';
const rowAction = 'inline-flex size-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] focus-visible:pointer-events-auto focus-visible:scale-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] motion-safe:transition-[opacity,transform,color,background-color] motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]';
const ROW_ACTION_REVEAL_DELAY_MS = 200;

function DueDateControl({ item, index, today, open, revealed, setEditingId, onCommit }: {
  item: TodoItem;
  index: number;
  today: string;
  open: boolean;
  revealed: boolean;
  setEditingId: (id: string | null) => void;
  onCommit: (dueDate: string | undefined) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const label = item.dueDate ? formatDueDateLabel(item.dueDate, today) : '';
  const tone = item.dueDate ? dueTone[classifyDueDate(item.dueDate, item.done, today)] : '';
  const tomorrow = shiftDueDate(today, 1) ?? today;

  useLayoutEffect(() => {
    const node = panel.current;
    const button = trigger.current;
    if (!open || !node || !button || !node.showPopover) return;
    // The top layer escapes the drawer's clipping without moving the date input out of its card.
    node.showPopover();
    const stop = positionCardPopover(button, node);
    return () => {
      stop();
      if (node.matches(':popover-open')) node.hidePopover();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    dateInput.current?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setEditingId(null);
    }
    // Canvas selection and card dragging stop pointerdown during bubbling.
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open, setEditingId]);

  function commit(value: string) {
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    onCommit(value || undefined);
  }

  return <div ref={root} className="relative flex shrink-0 items-center"
    onKeyDown={event => {
      if (!open || event.key !== 'Escape') return;
      event.stopPropagation();
      setEditingId(null);
      trigger.current?.focus();
    }}>
    <button ref={trigger} type="button" title="设置截止日期"
      data-visible={item.dueDate || open || revealed ? 'true' : 'false'}
      aria-label={item.dueDate ? '编辑第 ' + (index + 1) + ' 项截止日期，当前 ' + label : '设置第 ' + (index + 1) + ' 项截止日期'}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={item.dueDate
        ? 'min-h-[22px] cursor-pointer rounded-sm px-1 text-meta whitespace-nowrap tabular-nums hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] ' + tone
        : rowAction + ' hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ' +
          (open || revealed ? 'scale-100 opacity-100' : 'scale-90 opacity-0')}
      onClick={() => setEditingId(open ? null : item.id)}>
      {item.dueDate ? label : <Calendar size={13} strokeWidth={1.75} aria-hidden="true" />}
    </button>
    {open && <div ref={panel} popover="manual" id={panelId} role="dialog" aria-label="设置截止日期" data-canvas-overlay
      className="tool-popover absolute top-full right-0 z-30 mt-1 grid max-h-[calc(100dvh-1rem)] w-max max-w-[calc(100vw-1rem)] gap-2 overflow-auto p-3 [&:popover-open]:fixed [&:popover-open]:inset-auto [&:popover-open]:m-0"
      onPointerDown={event => event.stopPropagation()}>
      <input ref={dateInput} type="date" aria-label="截止日期" value={item.dueDate ?? ''}
        className="dialog-input w-full tabular-nums"
        onChange={event => commit(event.target.value)} />
      <div className="flex gap-1">
        <button type="button" className={quickAction} onClick={() => commit(today)}>今天</button>
        <button type="button" className={quickAction} onClick={() => commit(tomorrow)}>明天</button>
        <button type="button" className={quickAction} onClick={() => commit('')}>清除</button>
      </div>
    </div>}
  </div>;
}

export function TodoCard({ card, ...frame }: CardProps<Todo>) {
  return <CardFrame card={card} {...frame}>
    <TodoContent card={card} />
  </CardFrame>;
}

// Drag frames change the frame props, but the checklist stays unchanged until drop.
const TodoContent = memo(function TodoContent({ card }: { card: Todo }) {
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const addButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | null | undefined>(undefined);
  const collapseTouched = useRef(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = useWorkspaceStore(state => state.updateCard);
  const [editingDueId, setEditingDueId] = useState<string | null>(null);
  const [deleteVisibleId, setDeleteVisibleId] = useState<string | null>(null);
  const [today, setToday] = useState(() => todayDateString());
  const [completedCollapsed, setCompletedCollapsed] = useState(false);

  const progress = summarizeTodoProgress(card.items);
  const visibleEntries = card.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !completedCollapsed || !item.done);

  useEffect(() => subscribeLocalDayChange(setToday), []);
  useEffect(() => () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
  }, []);

  function clearDeleteReveal() {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    setDeleteVisibleId(null);
  }

  function scheduleDeleteReveal(id: string) {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setDeleteVisibleId(current => (current === id ? current : null));
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null;
      setDeleteVisibleId(id);
    }, ROW_ACTION_REVEAL_DELAY_MS);
  }

  useEffect(() => {
    let cancelled = false;
    collapseTouched.current = false;
    setCompletedCollapsed(false);
    void loadTodoCompletedCollapsed(card.id).then(saved => {
      if (!cancelled && !collapseTouched.current) setCompletedCollapsed(saved);
    });
    return () => { cancelled = true; };
  }, [card.id]);

  useLayoutEffect(() => {
    const fields = [...inputs.current.values()];
    for (const el of fields) el.style.height = '0px';
    const heights = fields.map(el => el.scrollHeight);
    fields.forEach((el, index) => { el.style.height = heights[index] + 'px'; });
  }, [card.items, card.width, completedCollapsed]);

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id !== undefined) {
      const input = id ? inputs.current.get(id) : null;
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
      else addButton.current?.focus();
      pendingFocus.current = undefined;
    }
  }, [card.items, completedCollapsed]);

  function insert(after: number) {
    const id = crypto.randomUUID();
    pendingFocus.current = id;
    update(card.id, { items: addItem(card.items, after, id) });
  }

  function setDueDate(id: string, dueDate: string | undefined) {
    update(card.id, { items: editItem(card.items, id, { dueDate }) });
  }

  function toggleCompletedCollapsed() {
    collapseTouched.current = true;
    setCompletedCollapsed(previous => {
      const next = !previous;
      void saveTodoCompletedCollapsed(card.id, next);
      return next;
    });
  }

  return <div className="cursor-grab p-3 active:cursor-grabbing">
    <DragFirstField className="mb-1">
      <CardText card={card} scope="标题" strong>
        <input data-card-primary style={fieldStyle(card.textStyle)} onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          const first = visibleEntries[0]?.item;
          if (first) inputs.current.get(first.id)?.focus({ preventScroll: true });
          else insert(card.items.length - 1);
        }} className={dragField + ' card-title'} aria-label="清单标题" placeholder="清单标题"
          value={card.title} onChange={e => update(card.id, { title: e.target.value })} />
      </CardText>
    </DragFirstField>
    {progress.visible && <div className="mb-1.5 flex items-center gap-2" data-todo-progress>
      <div
        role="progressbar"
        aria-label="待办完成进度"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.completed}
        className="h-1 flex-1 overflow-hidden rounded-full bg-(--bg-column-slot)"
      >
        <div
          className="h-full rounded-full bg-(--accent-primary) transition-[width] duration-150 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.round(progress.ratio * 100)}%` }}
        />
      </div>
      <span className="shrink-0 text-meta text-(--text-secondary) tabular-nums">
        {progress.completed}/{progress.total}
      </span>
    </div>}
    <ul className="space-y-0.5">{visibleEntries.map(({ item, index }, visibleIndex) => <li key={item.id}
      data-todo-item={item.id}
      onPointerEnter={event => {
        if (event.buttons !== 0) return;
        scheduleDeleteReveal(item.id);
      }}
      onPointerLeave={clearDeleteReveal}
      className="group/item -mx-1.5 flex items-start gap-1.5 rounded-[var(--radius-control)] px-1.5 py-0.5 motion-safe:transition-[background-color] motion-safe:duration-150 hover:bg-[var(--bg-hover)]/65">
      <input type="checkbox" aria-label={'完成第 ' + (index + 1) + ' 项'} checked={item.done}
        className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
        onChange={e => update(card.id, { items: editItem(card.items, item.id, { done: e.target.checked }) })} />
      <DragFirstField className="min-w-0 flex-1">
        <FieldFormat scope="整项" style={item} save={style => update(card.id, { items: editItem(card.items, item.id, style) })}>
          <textarea style={fieldStyle(item)} rows={1} aria-label={'第 ' + (index + 1) + ' 项'} placeholder="添加待办"
            ref={el => { if (el) inputs.current.set(item.id, el); else inputs.current.delete(item.id); }}
            className={dragField + ' resize-none overflow-hidden break-words [overflow-wrap:anywhere]' + (item.bold ? ' font-bold' : '') + (item.done ? ' text-[var(--text-muted)] line-through' : '')}
            onPaste={event => {
              const field = event.currentTarget;
              if (field.value && (field.selectionStart !== 0 || field.selectionEnd !== field.value.length)) return;
              const lines = event.clipboardData.getData('text/plain').split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
              if (lines.length < 2 || lines.length > 500) return;
              event.preventDefault();
              event.stopPropagation();
              const added = lines.map((line, i) => {
                const clean = line.replace(/^(?:[-*+•]|\d+[.)、])\s+/, '');
                const box = clean.match(/^\[([ xX])\]\s+/);
                return {
                  ...(i ? { id: crypto.randomUUID(), done: false } : item),
                  ...(box ? { done: box[1] !== ' ' } : {}),
                  text: clean.slice(box?.[0].length ?? 0),
                };
              });
              const last = added[added.length - 1];
              pendingFocus.current = last.id;
              update(card.id, { items: [...card.items.slice(0, index), ...added, ...card.items.slice(index + 1)] });
            }}
            value={item.text} onChange={e => update(card.id, { items: editItem(card.items, item.id, { text: e.target.value }) })}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                update(card.id, { items: editItem(card.items, item.id, { done: !item.done }) });
              } else if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                const { selectionStart, selectionEnd } = event.currentTarget;
                if (selectionStart === selectionEnd && selectionStart > 0 && selectionStart < item.text.length) {
                  const id = crypto.randomUUID();
                  const items = addItem(card.items, index, id);
                  items[index] = { ...item, text: item.text.slice(0, selectionStart) };
                  items[index + 1].text = item.text.slice(selectionStart);
                  pendingFocus.current = id;
                  update(card.id, { items });
                } else insert(index);
              }
              else if (event.key === 'Backspace' && !item.text) {
                event.preventDefault();
                pendingFocus.current = visibleEntries[visibleIndex - 1]?.item.id ?? visibleEntries[visibleIndex + 1]?.item.id ?? null;
                update(card.id, { items: removeItem(card.items, item.id) });
              } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault();
                const targetEntry = visibleEntries[visibleIndex + (event.key === 'ArrowUp' ? -1 : 1)];
                if (!targetEntry) return;
                const items = [...card.items];
                [items[index], items[targetEntry.index]] = [items[targetEntry.index], items[index]];
                pendingFocus.current = item.id;
                update(card.id, { items });
              }
            }} />
        </FieldFormat>
      </DragFirstField>
      <div className="flex shrink-0 items-center gap-0.5">
        <DueDateControl item={item} index={index} today={today} open={editingDueId === item.id}
          revealed={deleteVisibleId === item.id} setEditingId={setEditingDueId}
          onCommit={dueDate => setDueDate(item.id, dueDate)} />
        <button
          type="button"
          data-todo-delete={item.id}
          data-visible={deleteVisibleId === item.id ? 'true' : 'false'}
          aria-label={'删除第 ' + (index + 1) + ' 项'}
          title="删除此项"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            clearDeleteReveal();
            if (editingDueId === item.id) setEditingDueId(null);
            if (event.detail === 0) {
              pendingFocus.current = visibleEntries[visibleIndex + 1]?.item.id ?? visibleEntries[visibleIndex - 1]?.item.id ?? null;
            }
            update(card.id, { items: removeItem(card.items, item.id) });
          }}
          className={
            rowAction +
            ' hover:bg-[var(--accent-danger)]/10 hover:text-[var(--accent-danger)] ' +
            (deleteVisibleId === item.id
              ? 'pointer-events-auto scale-100 opacity-100'
              : 'pointer-events-none scale-90 opacity-0')
          }
        >
          <X size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </li>)}</ul>
    <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
      <button ref={addButton} type="button" className={toolButton + ' gap-1 text-caption'} onClick={() => insert(card.items.length - 1)}>
        <Plus size={13} /> 添加项目
      </button>
      {progress.completed > 0 && (
        <button
          type="button"
          data-todo-collapse
          aria-expanded={!completedCollapsed}
          className={toolButton + ' gap-0.5 text-meta text-(--text-secondary) tabular-nums'}
          onClick={toggleCompletedCollapsed}
        >
          {completedCollapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
          {completedCollapsed ? `已完成 ${progress.completed}` : '收起已完成'}
        </button>
      )}
    </div>
  </div>;
});
