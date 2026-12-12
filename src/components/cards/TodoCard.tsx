import { CardText, FieldFormat, fieldStyle } from './FieldFormat';
import { positionCardPopover } from './positionCardPopover';
import { Bold, Calendar, Plus } from 'lucide-react';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { classifyDueDate, formatDueDateLabel, todayDateString, type DueDateStatus } from '../../lib/dueDate';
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
  const panel = useRef<HTMLDivElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const today = todayDateString();
  const label = item.dueDate ? formatDueDateLabel(item.dueDate, today) : '';
  const tone = item.dueDate ? dueTone[classifyDueDate(item.dueDate, item.done, today)] : '';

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
      aria-label={item.dueDate ? '编辑第 ' + (index + 1) + ' 项截止日期，当前 ' + label : '设置第 ' + (index + 1) + ' 项截止日期'}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={item.dueDate
        ? 'min-h-6 cursor-pointer rounded-sm px-0.5 text-meta whitespace-nowrap tabular-nums hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] ' + tone
        : toolButton + (open ? ' opacity-100' : ' opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100')}
      onClick={() => setEditingId(open ? null : item.id)}>
      {item.dueDate ? label : <Calendar size={12} aria-hidden="true" />}
    </button>
    {open && <div ref={panel} popover="manual" id={panelId} role="dialog" aria-label="设置截止日期" data-canvas-overlay
      className="tool-popover absolute top-full right-0 z-30 mt-1 grid max-h-[calc(100dvh-1rem)] w-max max-w-[calc(100vw-1rem)] gap-2 overflow-auto p-3 [&:popover-open]:fixed [&:popover-open]:inset-auto [&:popover-open]:m-0"
      onPointerDown={event => event.stopPropagation()}>
      <input ref={dateInput} type="date" aria-label="截止日期" value={item.dueDate ?? ''}
        className="dialog-input w-full tabular-nums"
        onChange={event => commit(event.target.value)} />
      <div className="flex gap-1">
        <button type="button" className={quickAction} onClick={() => commit(today)}>今天</button>
        <button type="button" className={quickAction} onClick={() => commit(tomorrowDateString())}>明天</button>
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
    <DragFirstField className="mb-1">
      <CardText card={card} scope="标题" strong>
        <input data-card-primary style={fieldStyle(card.textStyle)} onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          const first = card.items[0];
          if (first) inputs.current.get(first.id)?.focus({ preventScroll: true });
          else insert(-1);
        }} className={dragField + ' text-heading font-semibold'} aria-label="清单标题" placeholder="清单标题"
          value={card.title} onChange={e => update(card.id, { title: e.target.value })} />
      </CardText>
    </DragFirstField>
    <ul className="space-y-0.5">{card.items.map((item, index) => <li key={item.id} className="group/item flex items-start gap-2 py-0.5">
      <input type="checkbox" aria-label={'完成第 ' + (index + 1) + ' 项'} checked={item.done}
        className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--accent-primary)]"
        onChange={e => update(card.id, { items: editItem(card.items, item.id, { done: e.target.checked }) })} />
      <DragFirstField className="min-w-0 flex-1">
        <FieldFormat scope="整项" style={item} save={style => update(card.id, { items: editItem(card.items, item.id, style) })}>
          <textarea style={fieldStyle(item)} rows={1} aria-label={'第 ' + (index + 1) + ' 项'} placeholder="添加待办..."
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
        </FieldFormat>
      </DragFirstField>
      <button type="button" aria-label={'加粗第 ' + (index + 1) + ' 项'} aria-pressed={!!item.bold}
        className={toolButton + ' opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)'}
        onClick={() => update(card.id, { items: editItem(card.items, item.id, { bold: !item.bold }) })}><Bold size={12} /></button>
      <DueDateControl item={item} index={index} open={editingDueId === item.id} setEditingId={setEditingDueId}
        onCommit={dueDate => setDueDate(item.id, dueDate)} />
    </li>)}</ul>
    <button ref={addButton} type="button" className={toolButton + ' mt-1 gap-1 text-ui'} onClick={() => insert(card.items.length - 1)}>
      <Plus size={13} /> 添加项目
    </button>
  </div>;
});
