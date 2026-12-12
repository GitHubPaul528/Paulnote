import { accents as stripPresets, accentNames as stripLabel, samples, type Accent as StripPreset } from '../../lib/palette';
import { positionCardPopover } from './positionCardPopover';
import { Palette, Pipette } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardLabel, CardTint } from '../../types/workspace';

export const clearedStrip = 'none';
const tintOrder: CardTint[] = ['slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve', 'default'];
const tintLabel: Record<CardTint, string> = {
  slate: '雾灰', blush: '樱粉', sand: '奶油黄', sage: '春芽绿', teal: '薄荷青',
  sky: '晴空蓝', plum: '薰衣草', mauve: '浅丁香', default: '默认',
};
export const labelPresets: Array<{ text: string; color: StripPreset }> = [
  { text: '重要', color: 'rose' },
  { text: '草稿', color: 'amber' },
  { text: '灵感', color: 'blue' },
  { text: '待定', color: 'plum' },
];

const barButton = 'inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const iconButton = 'grid size-6 shrink-0 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const swatchButton = 'grid size-7 max-w-full cursor-pointer place-items-center rounded-md hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const colorInput = 'absolute inset-0 size-full cursor-pointer opacity-0';

function isPresetColor(value: string): value is StripPreset {
  return (stripPresets as readonly string[]).includes(value);
}

function isHexColor(value: string) {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

/** Preset names resolve to theme tokens. Custom values stay `#RRGGBB`. `none` means the strip is off. */
export function accentValue(color: string | undefined): string | undefined {
  if (!color || color === clearedStrip) return undefined;
  if (isPresetColor(color)) return 'var(--icon-' + color + ')';
  if (isHexColor(color)) return color;
  return undefined;
}

export function tintFill(tint: CardTint | undefined): string | undefined {
  if (!tint || tint === 'default') return undefined;
  return tintOrder.includes(tint) ? 'var(--tint-' + tint + ')' : undefined;
}

export function cardSurface(tint: CardTint | undefined) {
  return tintFill(tint) ?? 'var(--bg-card)';
}

export function labelSurface(color: string) {
  const accent = accentValue(color) ?? 'var(--border-card-hover)';
  return 'color-mix(in srgb, ' + accent + ' 18%, var(--bg-card))';
}

export function addCardLabel(labels: readonly CardLabel[] | undefined, text: string, color: string, id: string = crypto.randomUUID()): CardLabel[] | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 40 || !accentValue(color)) return null;
  const current = labels ?? [];
  if (current.some(label => label.text === trimmed)) return current as CardLabel[];
  return [...current, { id, text: trimmed, color }];
}

export function removeCardLabel(labels: readonly CardLabel[] | undefined, id: string): CardLabel[] {
  return (labels ?? []).filter(label => label.id !== id);
}

function readTokenHex(token: string) {
  if (typeof document === 'undefined') return null;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return isHexColor(raw) ? raw : null;
}

function pickerHex(color: string | undefined) {
  if (color && isHexColor(color)) return color;
  const key = color && isPresetColor(color) ? color : 'blue';
  return readTokenHex('--icon-' + key) ?? samples[key];
}

function CustomColor({ label, color, onChange, onCommit }: {
  label: string;
  color?: string;
  onChange: (value: string) => void;
  onCommit?: (value: string) => void;
}) {
  return <label title={label} className={swatchButton + ' relative text-(--text-secondary) focus-within:outline-2 focus-within:outline-(--accent-primary)'}>
    {color && isHexColor(color)
      ? <span className="size-5 rounded-full border border-(--border-card) outline-2 outline-offset-1 outline-(--accent-primary)" style={{ backgroundColor: color }} />
      : <Pipette size={15} />}
    <input type="color" aria-label={label} className={colorInput} value={pickerHex(color)}
      onChange={event => onChange(event.target.value)} onBlur={event => onCommit?.(event.target.value)} />
  </label>;
}

function Swatch({ label, color, pressed, onClick }: { label: string; color: string; pressed: boolean; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} className={swatchButton} onClick={onClick}>
    <span aria-hidden="true" className={'size-5 rounded-full border border-(--border-card) ' +
      (pressed ? 'outline-2 outline-offset-1 outline-[var(--accent-primary)]' : '')} style={{ backgroundColor: color }} />
  </button>;
}

export function CardLabelRow({ labels, className = '' }: { labels?: readonly CardLabel[]; className?: string }) {
  if (!labels?.length) return null;
  return <div className={'flex flex-wrap gap-1 px-2.5 pt-2 ' + className}>
    {labels.map(label => <span key={label.id} className="max-w-full truncate rounded-full px-1.5 py-px text-meta leading-4 text-[var(--text-primary)]"
      style={{ backgroundColor: labelSurface(label.color) }}>{label.text}</span>)}
  </div>;
}

export function CardStylePopover({ card, variant = 'toolbar', onOpenChange }: {
  card: Card;
  variant?: 'toolbar' | 'icon';
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftColor, setDraftColor] = useState<string>('rose');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const stripPreview = useRef(false);
  const panelId = useId();
  const name = card.type === 'column' ? '分栏样式' : '卡片样式';
  const transparent = card.type === 'note' && card.transparent === true;
  const presetTexts = new Set(labelPresets.map(preset => preset.text));
  const customLabels = (card.labels ?? []).filter(label => !presetTexts.has(label.text));

  function setOpenState(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
  }

  function commit(patch: Partial<Card>, record = true) {
    useWorkspaceStore.getState().updateCard(card.id, patch, record);
  }

  function commitStrip(color: string, record: boolean) {
    const current = useWorkspaceStore.getState().cards[card.id]?.topStripColor;
    if (current === color && !(record && stripPreview.current)) return;
    stripPreview.current = !record;
    commit({ topStripColor: color }, record);
  }

  function toggleLabel(text: string, color: string) {
    const existing = card.labels?.find(label => label.text === text);
    const next = existing ? removeCardLabel(card.labels, existing.id) : addCardLabel(card.labels, text, color);
    if (!next || next === card.labels) return;
    commit({ labels: next });
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        setOpenState(false);
      }
    }
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return () => {
      if (!stripPreview.current) return;
      const current = useWorkspaceStore.getState().cards[card.id]?.topStripColor;
      stripPreview.current = false;
      if (current) commit({ topStripColor: current }, true);
    };
  }, [open, card.id]);

  useLayoutEffect(() => {
    const panelEl = panel.current;
    const triggerEl = trigger.current;
    if (!open || !panelEl || !triggerEl) return;
    const stop = positionCardPopover(triggerEl, panelEl);
    panelEl.focus({ preventScroll: true });
    return stop;
  }, [open]);

  return <div ref={root} className="relative" onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}>
    <button ref={trigger} type="button" className={variant === 'icon' ? iconButton : barButton}
      aria-label={name} title={name} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => setOpenState(!open)}>
      <Palette size={variant === 'icon' ? 13 : 14} aria-hidden="true" />
    </button>
    {open && createPortal(<div ref={panel} id={panelId} role="dialog" aria-label={name} tabIndex={-1} data-canvas-overlay
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        setOpenState(false);
        trigger.current?.focus();
      }}
      className="tool-popover fixed z-50 max-h-[min(80dvh,calc(100dvh-1rem))] w-80 max-w-[calc(100vw-1rem)] overflow-auto overscroll-contain p-4 outline-none">
      <div className="grid gap-4">
        {card.type === 'color' && <div role="group" aria-label="色卡颜色" className="grid gap-1">
          <p className="text-ui font-medium">色卡颜色</p>
          <div className="grid grid-cols-10 justify-items-center">
            {stripPresets.map(key => <Swatch key={key} label={'色卡颜色：' + stripLabel[key]}
              color={samples[key]} pressed={card.hex.toUpperCase() === samples[key]}
              onClick={() => {
                if (card.hex.toUpperCase() === samples[key]) return;
                const autoName = !card.name || stripPresets.some(id => card.name === stripLabel[id] && card.hex.toUpperCase() === samples[id]);
                commit({ hex: samples[key], name: autoName ? stripLabel[key] : card.name });
              }} />)}
          </div>
        </div>}
        <div role="group" aria-label="背景底色" className="grid gap-1">
          <p className="text-ui font-medium">背景底色</p>
          <div className="grid grid-cols-10 justify-items-center">
            {tintOrder.map(tint => <Swatch key={tint} label={'背景底色：' + tintLabel[tint]} color={cardSurface(tint)}
              pressed={!transparent && (card.tint ?? 'default') === tint}
              onClick={() => {
                if (transparent) commit({ transparent: false, tint });
                else if ((card.tint ?? 'default') !== tint) commit({ tint });
              }} />)}
            {card.type === 'note' && <button type="button" aria-label="背景底色：透明无框底" title="透明无框底" aria-pressed={transparent} className={swatchButton}
              onClick={() => { if (!transparent) commit({ transparent: true }); }}>
              <span aria-hidden="true" className={'size-5 rounded-full border border-(--border-card) bg-[var(--bg-card)] ' +
                (transparent ? 'outline-2 outline-offset-1 outline-[var(--accent-primary)]' : '')}
                style={{ backgroundImage: 'linear-gradient(to top right, transparent 46%, var(--text-muted) 46%, var(--text-muted) 54%, transparent 54%)' }} />
            </button>}
          </div>
        </div>
        <div role="group" aria-label="顶部色条" className="grid gap-1">
          <p className="text-ui font-medium">顶部色条</p>
          <div className="grid grid-cols-10 items-center justify-items-center [&>*]:max-w-full">
            {stripPresets.map(preset => <Swatch key={preset} label={'顶部色条：' + stripLabel[preset]}
              color={'var(--icon-' + preset + ')'} pressed={card.topStripColor === preset}
              onClick={() => commitStrip(preset, true)} />)}
            <button type="button" aria-label="无顶部色条" title="无" aria-pressed={!accentValue(card.topStripColor)} className={swatchButton}
              onClick={() => { if (card.topStripColor && card.topStripColor !== clearedStrip) commitStrip(clearedStrip, true); }}>
              <span aria-hidden="true" className={'size-5 rounded-full border border-(--border-card) bg-[var(--bg-card)] ' +
                (!accentValue(card.topStripColor) ? 'outline-2 outline-offset-1 outline-[var(--accent-primary)]' : '')}
                style={{ backgroundImage: 'linear-gradient(to top right, transparent 46%, var(--text-muted) 46%, var(--text-muted) 54%, transparent 54%)' }} />
            </button>
            <CustomColor label="自定义顶部色条" color={card.topStripColor}
              onChange={value => commitStrip(value, false)} onCommit={value => commitStrip(value, true)} />
          </div>
        </div>
      </div>
      <form className="mt-4 grid gap-2 border-t border-(--border-chrome) pt-4"
        onSubmit={event => {
          event.preventDefault();
          const next = addCardLabel(card.labels, draft, draftColor);
          if (!next || next === card.labels) return;
          commit({ labels: next });
          setDraft('');
        }}>
        <p className="text-ui font-medium">卡片标签</p>
        <div className="flex flex-wrap gap-1">
          {labelPresets.map(preset => {
            const on = card.labels?.some(label => label.text === preset.text) ?? false;
            return <button key={preset.text} type="button" aria-pressed={on}
              aria-label={(on ? '移除标签：' : '添加标签：') + preset.text}
              className={'rounded-full px-2 py-0.5 text-ui text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] ' +
                (on ? 'outline-2 outline-offset-1 outline-[var(--accent-primary)]' : '')}
              style={{ backgroundColor: labelSurface(preset.color) }}
              onClick={() => toggleLabel(preset.text, preset.color)}>{preset.text}</button>;
          })}
        </div>
        {customLabels.length > 0 && <div className="flex flex-wrap gap-1">
          {customLabels.map(label => <button key={label.id} type="button" className="rounded-full px-2 py-0.5 text-ui text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
            style={{ backgroundColor: labelSurface(label.color) }} aria-label={'移除标签：' + label.text}
            onClick={() => commit({ labels: removeCardLabel(card.labels, label.id) })}>{label.text}</button>)}
        </div>}
        <div className="flex items-center gap-2">
          <input aria-label="标签文字" placeholder="自定义标签" maxLength={40} value={draft} autoComplete="off"
            className="dialog-input flex-1"
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} />
          <button type="submit" className="dialog-action dialog-primary" disabled={!draft.trim()}>添加</button>
        </div>
        <div className="grid grid-cols-10 justify-items-center" role="group" aria-label="标签颜色">
          {stripPresets.map(preset => <Swatch key={preset} label={'标签颜色：' + stripLabel[preset]}
            color={'var(--icon-' + preset + ')'} pressed={draftColor === preset} onClick={() => setDraftColor(preset)} />)}
          <CustomColor label="自定义标签颜色" color={draftColor} onChange={setDraftColor} />
        </div>
      </form>
    </div>, document.body)}
  </div>;
}
