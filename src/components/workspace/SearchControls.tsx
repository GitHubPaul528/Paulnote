import { useLayoutEffect, useRef, useState } from 'react';
import {
  CalendarDays, Check, ChevronDown, Columns3, FileText, Heading, Image, LayoutGrid,
  Link, ListChecks, Palette, Pencil, Play, StickyNote, Table2, X, type LucideIcon,
} from 'lucide-react';
import { cardTypeLabel } from '../chrome/uiCopy';
import type { CardType } from '../../types/workspace';
import {
  toggleDateToken, toggleTagToken, toggleTypeToken, type SearchConditions,
} from '../../lib/searchFilters';

export const typeIcons: Record<CardType, LucideIcon> = {
  note: StickyNote, link: Link, todo: ListChecks, image: Image, table: Table2,
  column: Columns3, board: LayoutGrid, document: FileText, heading: Heading,
  color: Palette, media: Play, sketch: Pencil,
};
const groups = ['范围', '类型', '日期', '标签'] as const;
type Group = typeof groups[number];
type Choice = { label: string; selected: boolean; choose: () => void; icon?: LucideIcon; disabled?: boolean };

export function SearchControls({ conditions, tags, local, overdue, tokens, apply }: {
  conditions: SearchConditions; tags: string[]; local: boolean; overdue: boolean; tokens: string;
  apply: (tokens: string, local: boolean, overdue: boolean) => void;
}) {
  const [menu, setMenu] = useState<Group | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!menu) return;
    const first = root.current?.querySelector<HTMLButtonElement>('[role=group] button:enabled');
    (first ?? root.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]'))?.focus({ preventScroll: true });
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [menu]);

  const taskOnly = conditions.dueToday || overdue;
  const otherType = conditions.types.some(name => name !== cardTypeLabel.todo);
  const withoutDue = conditions.dueToday ? toggleDateToken(tokens, '到期') : tokens;
  const choices: Record<Group, Choice[]> = {
    范围: ['整个工作区', '当前看板'].map((label, i) => ({
      label, selected: local === Boolean(i), choose: () => apply(tokens, Boolean(i), overdue),
    })),
    类型: (Object.keys(typeIcons) as CardType[]).map(type => {
      const label = cardTypeLabel[type];
      const selected = conditions.types.includes(label);
      return { label, icon: typeIcons[type], selected, disabled: !selected && taskOnly && type !== 'todo',
        choose: () => apply(toggleTypeToken(tokens, label), local, overdue) };
    }),
    日期: [
      { label: '今天创建', selected: conditions.createdToday, icon: CalendarDays,
        choose: () => apply(toggleDateToken(tokens, '今天'), local, overdue) },
      { label: '今天到期', selected: conditions.dueToday, disabled: otherType && !conditions.dueToday,
        choose: () => apply(toggleDateToken(tokens, '到期'), local, false) },
      { label: '已逾期', selected: overdue, disabled: otherType && !overdue,
        choose: () => apply(withoutDue, local, !overdue) },
    ],
    标签: tags.map(tag => ({ label: '#' + tag,
      selected: conditions.tags.some(t => t.toLocaleLowerCase() === tag.toLocaleLowerCase()),
      choose: () => apply(toggleTagToken(tokens, tag), local, overdue) })),
  };
  const chips = [...(local ? [{ label: '当前看板', choose: choices.范围[0].choose }] : []),
    ...choices.类型.filter(c => c.selected), ...choices.日期.filter(c => c.selected),
    ...conditions.tags.map(tag => ({ label: '#' + tag, choose: () => apply(toggleTagToken(tokens, tag), local, overdue) }))];
  return <div ref={root} className="relative shrink-0 select-none border-b border-(--border-chrome) px-3 pb-2 sm:px-4"
    onKeyDown={e => {
      if (e.key === 'Escape' && menu) {
        e.preventDefault();
        root.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus();
        setMenu(null);
      }
    }}>
    <div className="flex items-center gap-1">
      {groups.map(group => <button key={group} data-filter={group} aria-expanded={menu === group}
        className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-body text-(--text-secondary) hover:bg-(--bg-hover) aria-expanded:bg-(--bg-hover)"
        onClick={() => setMenu(menu === group ? null : group)}>{group}<ChevronDown size={13}/></button>)}
    </div>
    {menu && <div role="group" aria-label={menu}
      className={'absolute top-8 z-10 grid max-h-[min(38dvh,16rem)] overflow-y-auto overscroll-contain rounded-xl border border-(--border-chrome) bg-(--bg-chrome) p-1 shadow-(--shadow-popover) ' +
        ({ 范围: 'left-3 w-36', 类型: 'left-8 w-64 grid-cols-2', 日期: 'left-32 w-36', 标签: 'left-1/3 w-1/2 max-w-60' })[menu]}
      onKeyDown={e => {
        if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
        e.preventDefault();
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
        buttons[(buttons.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }}>
      {!choices[menu].length && <span className="p-3 text-body text-(--text-secondary)">暂无标签</span>}
      {choices[menu].map(({ label, selected, choose, disabled, icon: Icon }) =>
        <button key={label} aria-pressed={selected} disabled={disabled} title={disabled ? '到期与逾期仅适用于待办' : label}
          className="flex min-w-0 transition-none cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-body hover:bg-(--bg-hover) focus-visible:bg-(--bg-hover) disabled:cursor-default disabled:opacity-40 aria-pressed:text-(--accent-primary)"
          onClick={() => { setMenu(null); choose(); }}>
          {Icon && <Icon size={15} className="shrink-0"/>}<span className="truncate">{label}</span>
          {selected && <Check size={14} className="ml-auto shrink-0"/>}
        </button>)}
    </div>}
    {chips.length > 0 && <div className="mt-1 flex max-h-16 flex-wrap items-center gap-1.5 overflow-y-auto px-1">
      {chips.map(({label, choose}) => <button key={label} aria-label={'移除' + label} data-search-chip={label}
        className="flex max-w-full cursor-pointer items-center gap-1 rounded-md bg-(--accent-primary-soft) px-2 py-1 text-meta text-(--text-primary)"
        onClick={choose}><span className="truncate">{label}</span><X size={12} className="shrink-0"/></button>)}
      <button className="cursor-pointer px-1 text-meta text-(--text-secondary) hover:underline" onClick={() => apply('', false, false)}>清空筛选</button>
    </div>}
  </div>;
}
