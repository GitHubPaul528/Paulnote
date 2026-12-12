import { ShadeButton } from './ShadeButton';
import { shades } from '../../lib/shades';
import { Check, Plus, Search, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { accents, accentNames } from '../../lib/palette';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardLabel } from '../../types/workspace';
import { accentValue, addCardLabel, CustomColor, labelKey, labelSurface, removeCardLabel } from './cardColors';

type Choice = Pick<CardLabel, 'text' | 'color'>;

// Use the most recently updated live card for spelling and color. Never share label IDs.
export function collectLabels(cards: Record<string, Card>) {
  const found = new Map<string, Choice>();
  const labeled = Object.values(cards).filter(c => c.labels?.length).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const card of labeled) for (const label of card.labels!) {
    const key = labelKey(label.text);
    if (key && !found.has(key) && accentValue(label.color)) found.set(key, { text: label.text.trim(), color: label.color });
  }
  return [...found.values()];
}

const chip = 'inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-ui focus-visible:outline-(--accent-primary) hover:ring-1 hover:ring-(--border-card-hover)';

export function LabelPicker({ card }: { card: Card }) {
  const cards = useWorkspaceStore(s => s.cards);
  const options = useMemo(() => collectLabels(cards), [cards]);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [color, setColor] = useState<string>('blue');
  const [index, setIndex] = useState(-1);
  const key = labelKey(draft);
  const labels = card.labels ?? [];
  const used = new Set(labels.map(label => labelKey(label.text)));
  const matches = options.filter(option => !used.has(labelKey(option.text)) && labelKey(option.text).includes(key));
  const exact = matches.find(option => labelKey(option.text) === key);
  const create = !!key && !used.has(key) && !exact;
  const selected = matches[index] ?? exact;

  function change(next: CardLabel[] | null) {
    if (!next || next === card.labels) return;
    useWorkspaceStore.getState().updateCard(card.id, { labels: next });
    setDraft('');
    setIndex(-1);
    input.current?.focus({ preventScroll: true });
  }
  function add({ text, color }: Choice) {
    change(addCardLabel(labels, text, color));
  }

  return <form className="grid gap-3" onSubmit={event => {
    event.preventDefault();
    if (selected) add(selected);
    else if (create) add({ text: draft, color });
  }}>
    <label className="dialog-input flex items-center gap-2">
      <Search size={15} className="shrink-0 text-(--text-muted)" />
      <input ref={input} data-label-search aria-label="标签文字" placeholder={options.length ? '搜索或新建标签' : '输入标签，按回车创建'} maxLength={40} value={draft}
        className="min-w-0 flex-1 bg-transparent outline-none" autoComplete="off"
        onChange={event => { setDraft(event.target.value); setIndex(-1); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape' && draft) {
            event.stopPropagation();
            setDraft('');
            setIndex(-1);
          }
          if (!matches.length || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === 'ArrowDown' ? (index + 1) % matches.length : index <= 0 ? matches.length - 1 : index - 1;
          setIndex(next);
          event.currentTarget.form?.querySelectorAll('[data-choice]')[next]?.scrollIntoView({ block: 'nearest' });
        }} />
    </label>
    {!!labels.length && <div className="flex flex-wrap gap-1.5" role="group" aria-label="已添加标签">
      {labels.map(label => <button type="button" key={label.id} className={chip} aria-label={'移除标签：' + label.text}
        style={{ backgroundColor: labelSurface(label.color) }} onClick={() => change(removeCardLabel(labels, label.id))}>
        <span className="truncate">{label.text}</span><X size={13} className="shrink-0" />
      </button>)}
    </div>}
    {used.has(key) && <p role="status" className="text-meta text-(--text-muted)">已添加此标签</p>}
    {create && <div className="grid gap-2">
      <button type="button" className={chip + ' justify-self-start'} style={{ backgroundColor: labelSurface(color) }}
        onClick={() => add({ text: draft, color })}>
        <Plus size={14} className="shrink-0" /><span className="truncate">新建「{draft.trim()}」</span>
      </button>
      <div className="grid grid-cols-9 justify-items-center" role="group" aria-label="标签颜色">
        {accents.map(id => <ShadeButton key={id} tones={shades[id]} selected={color}
          onShade={hex => { setColor(hex); setIndex(-1); input.current?.focus({ preventScroll: true }); }}
          type="button" className="grid size-7 cursor-pointer place-items-center rounded-md hover:bg-(--bg-hover)"
          aria-label={'标签颜色：' + accentNames[id]} title={accentNames[id]} aria-pressed={color === id} onClick={() => {
            setColor(id);
            setIndex(-1);
            input.current?.focus({ preventScroll: true });
          }}>
          <span className="grid size-5 place-items-center rounded-full text-(--bg-card)" style={{ backgroundColor: accentValue(id) }}>
            {color === id && <Check size={13} strokeWidth={3} />}
          </span>
        </ShadeButton>)}
        <CustomColor label="自定义标签颜色" color={color} onChange={setColor} />
      </div>
    </div>}
    {!!matches.length && <div className="grid gap-2 border-t border-(--border-chrome) pt-3">
      <p className="text-meta text-(--text-muted)">{key ? '匹配标签' : '工作区标签'}</p>
      <div className="flex max-h-44 flex-wrap gap-2 overflow-auto overscroll-contain p-1">
        {matches.map(option => <button key={option.text} type="button" data-choice aria-label={'添加标签：' + option.text}
          className={chip + (selected === option ? ' outline-2 outline-offset-1 outline-(--accent-primary)' : '')}
          style={{ backgroundColor: labelSurface(option.color) }} onClick={() => add(option)}>
          <span className="truncate">{option.text}</span>
        </button>)}
      </div>
    </div>}
  </form>;
}
