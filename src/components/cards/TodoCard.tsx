import { Bold, Calendar, Plus } from 'lucide-react';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { classifyDueDate, formatDueDateLabel, todayDateString, type DueDateStatus } from '../../lib/dueDate';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { TodoCard as Todo, TodoItem } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';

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
const quickAction = toolButton + ' h-6 px-1.5 text-xs';

function tomorrowDateString() {
  const now = new Date();
  return todayDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

function DueDateControl({ item, index, open, setEditingId, onCommit }: {
  item: TodoItem;
  index: number;
  open: boolean;
  setEditingId: (id: string | null) => void;
  onCommit: (dueDate: string | undefined) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const today = todayDateString();
  const label = item.dueDate ? formatDueDateLabel(item.dueDate, today) : '';
  const tone = item.dueDate ? dueTone[classifyDueDate(item.dueDate, item.done, today)] : '';

  useEffect(() => {
    if (!open) return;
    dateInput.current?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setEditingId(null);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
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
      aria-label={'设置第 ' + (index + 1) + ' 项截止日期'}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={toolButton + (open ? ' opacity-100' : ' opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100')}
      onClick={() => setEditingId(open ? null : item.id)}>
      <Calendar size={12} aria-hidden="true" />
    </button>
    {item.dueDate && <button type="button"
      className={'cursor-pointer rounded-sm px-0.5 text-xs whitespace-nowrap tabular-nums hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] ' + tone}
      aria-label={'编辑第 ' + (index + 1) + ' 项截止日期，当前 ' + label}
      onClick={() => setEditingId(item.id)}>{label}</button>}
    {open && <div id={panelId} role="dialog" aria-label="设置截止日期"
      className="absolute top-full right-0 z-30 mt-1 flex w-max flex-col gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)] p-2 shadow-[var(--shadow-popover)]"
      onPointerDown={event => event.stopPropagation()}>
      <input ref={dateInput} type="date" aria-label="截止日期" value={item.dueDate ?? ''}
        className="h-7 rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)] px-1.5 text-xs text-[var(--text-primary)] tabular-nums outline-none focus-visible:border-[var(--accent-primary)]"
        onChange={event => commit(event.target.value)} />
      <div className="flex gap-1">
        <button type="button" className={quickAction} onClick={() => commit(today)}>今天</button>
        <button type="button" className={quickAction} onClick={() => commit(tomorrowDateString())}>明天</button>
        <button type="button" className={quickAction} onClick={() => commit('')}>清除</button>
      </div>
    </div>}
  </div>;
}

// Let CardFrame receive the initial press. Focus (double-click, Tab or
// adding an item) restores native text selection for just that field.
const todoField = field + ' block pointer-events-none focus:pointer-events-auto focus:cursor-text focus:select-text';

function TodoField({ children, className }: { children: ReactNode; className: string }) {
  return <div className={'select-none ' + className} title="双击编辑"
    onDoubleClick={event => {
      if (event.target !== event.currentTarget) return;
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')?.focus({ preventScroll: true });
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.stopPropagation();
      if (event.target instanceof HTMLElement) event.target.blur();
    }}>
    {children}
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
  const update = useWorkspaceStore(state => state.updateCard);
  const [editingDueId, setEditingDueId] = useState<string | null>(null);

  useLayoutEffect(() => {
    const fields = [...inputs.current.values()];
    for (const el of fields) el.style.height = '0px';
    const heights = fields.map(el => el.scrollHeight);
    fields.forEach((el, index) => { el.style.height = heights[index] + 'px'; });
  }, [card.items, card.width]);

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id !== undefined) {
      const input = id ? inputs.current.get(id) : null;
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
      else addButton.current?.focus();
      pendingFocus.current = undefined;
    }
  }, [card.items]);

  function insert(after: number) {
    const id = crypto.randomUUID();
    pendingFocus.current = id;
    update(card.id, { items: addItem(card.items, after, id) });
  }

  function setDueDate(id: string, dueDate: string | undefined) {
    update(card.id, { items: editItem(card.items, id, { dueDate }) });
  }

  return <div className="cursor-grab p-3 active:cursor-grabbing">
    <TodoField className="mb-1">
      <input className={todoField + ' text-[15px] leading-snug font-semibold'} aria-label="清单标题" placeholder="清单标题"
        value={card.title} onChange={e => update(card.id, { title: e.target.value })} />
    </TodoField>
    <ul className="space-y-0.5">{card.items.map((item, index) => <li key={item.id} className="group/item flex items-start gap-2 py-0.5">
      <input type="checkbox" aria-label={'完成第 ' + (index + 1) + ' 项'} checked={item.done}
        className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
        onChange={e => update(card.id, { items: editItem(card.items, item.id, { done: e.target.checked }) })} />
      <TodoField className="min-w-0 flex-1">
        <textarea rows={1} aria-label={'第 ' + (index + 1) + ' 项'} placeholder="添加待办..."
          ref={el => { if (el) inputs.current.set(item.id, el); else inputs.current.delete(item.id); }}
          className={todoField + ' resize-none overflow-hidden break-words leading-[1.55] [overflow-wrap:anywhere]' + (item.bold ? ' font-bold' : '') + (item.done ? ' text-[var(--text-muted)] line-through' : '')}
          value={item.text} onChange={e => update(card.id, { items: editItem(card.items, item.id, { text: e.target.value }) })}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter') { event.preventDefault(); insert(index); }
            else if (event.key === 'Backspace' && !item.text) {
              event.preventDefault();
              pendingFocus.current = card.items[index - 1]?.id ?? card.items[index + 1]?.id ?? null;
              update(card.id, { items: removeItem(card.items, item.id) });
            } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
              event.preventDefault();
              update(card.id, { items: editItem(card.items, item.id, { bold: !item.bold }) });
            } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              event.preventDefault();
              const to = index + (event.key === 'ArrowUp' ? -1 : 1);
              if (!card.items[to]) return;
              const items = [...card.items];
              [items[index], items[to]] = [items[to], items[index]];
              pendingFocus.current = item.id;
              update(card.id, { items });
            }
          }} />
      </TodoField>
      <button type="button" aria-label={'加粗第 ' + (index + 1) + ' 项'} aria-pressed={!!item.bold}
        className={toolButton + ' opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100'}
        onClick={() => update(card.id, { items: editItem(card.items, item.id, { bold: !item.bold }) })}><Bold size={12} /></button>
      <DueDateControl item={item} index={index} open={editingDueId === item.id} setEditingId={setEditingDueId}
        onCommit={dueDate => setDueDate(item.id, dueDate)} />
    </li>)}</ul>
    <button ref={addButton} type="button" className={toolButton + ' mt-1 gap-1 text-xs'} onClick={() => insert(card.items.length - 1)}>
      <Plus size={13} /> 添加项目
    </button>
  </div>;
});
