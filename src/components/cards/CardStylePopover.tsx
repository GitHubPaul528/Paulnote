import { Palette } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardLabel, CardTint } from '../../types/workspace';

export const clearedStrip = 'none';
const stripPresets = ['slate', 'teal', 'sage', 'rose', 'mauve', 'plum', 'blue', 'amber'] as const;
type StripPreset = typeof stripPresets[number];
const stripLabel: Record<StripPreset, string> = {
  slate: '石板', teal: '青绿', sage: '鼠尾草', rose: '玫瑰', mauve: '藕荷', plum: '梅子', blue: '蓝', amber: '琥珀',
};
const tintOrder: CardTint[] = ['default', 'sand', 'sage', 'sky', 'blush'];
const tintLabel: Record<CardTint, string> = { default: '默认', sand: '沙色', sage: '草绿', sky: '天蓝', blush: '粉' };
const tintSwatch: Record<CardTint, string> = {
  default: 'var(--bg-card)',
  sand: 'var(--tint-sand, color-mix(in srgb, var(--icon-amber) 20%, var(--bg-card)))',
  sage: 'var(--tint-sage, color-mix(in srgb, var(--icon-sage) 20%, var(--bg-card)))',
  sky: 'var(--tint-sky, color-mix(in srgb, var(--icon-blue) 16%, var(--bg-card)))',
  blush: 'var(--tint-blush, color-mix(in srgb, var(--icon-rose) 16%, var(--bg-card)))',
};
export const labelPresets: Array<{ text: string; color: StripPreset }> = [
  { text: '重要', color: 'rose' },
  { text: '草稿', color: 'amber' },
  { text: '灵感', color: 'blue' },
  { text: '待定', color: 'plum' },
];

const barButton = 'inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const iconButton = 'grid size-6 shrink-0 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const swatchButton = 'grid size-6 place-items-center rounded-sm hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const colorInput = 'size-3.5 cursor-pointer rounded-full border border-[var(--border-card-hover)] bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0';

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
  return tintSwatch[tint];
}

export function cardSurface(tint: CardTint | undefined) {
  return tintFill(tint) ?? tintSwatch.default;
}

export function labelSurface(color: string) {
  const accent = accentValue(color) ?? 'var(--border-card-hover)';
  return 'color-mix(in srgb, ' + accent + ' 24%, var(--bg-card))';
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

function useTokenHex(token: string) {
  const [hex, setHex] = useState<string | null>(() => readTokenHex(token));
  useEffect(() => { setHex(readTokenHex(token)); }, [token]);
  return hex;
}

function Swatch({ label, color, pressed, onClick }: { label: string; color: string; pressed: boolean; onClick: () => void }) {
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} className={swatchButton} onClick={onClick}>
    <span aria-hidden="true" className={'size-3.5 rounded-full border border-[var(--border-card-hover)] ' +
      (pressed ? 'outline outline-offset-1 outline-[var(--accent-primary)]' : '')} style={{ backgroundColor: color }} />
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
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [draftColor, setDraftColor] = useState<string>('rose');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const stripPreview = useRef(false);
  const panelId = useId();
  const stripProbe = useTokenHex('--icon-blue');
  const labelProbe = useTokenHex('--icon-rose');
  const name = card.type === 'column' ? '分栏样式' : '卡片样式';
  const transparent = card.type === 'note' && card.transparent === true;
  const presetTexts = new Set(labelPresets.map(preset => preset.text));
  const customLabels = (card.labels ?? []).filter(label => !presetTexts.has(label.text));
  const customStrip = isHexColor(card.topStripColor ?? '') ? card.topStripColor! : stripProbe;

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
    const place = () => {
      const box = triggerEl.getBoundingClientRect();
      const pw = panelEl.offsetWidth;
      const ph = panelEl.offsetHeight;
      const margin = 8;
      const left = Math.min(Math.max(box.right - pw, margin), Math.max(margin, window.innerWidth - pw - margin));
      const below = window.innerHeight - box.bottom - margin;
      const top = below >= ph || below >= box.top
        ? Math.min(box.bottom + 6, Math.max(margin, window.innerHeight - ph - margin))
        : Math.max(margin, box.top - ph - 6);
      setPos({ top, left });
    };
    place();
    panelEl.focus();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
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
      className="fixed z-50 max-h-[70dvh] w-[18.5rem] overflow-auto overscroll-contain rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)] p-3 text-[var(--text-primary)] shadow-[var(--shadow-popover)] outline-none"
      style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}>
      <div className="grid gap-2.5">
        <div role="group" aria-label="背景底色" className="grid gap-1">
          <p className="text-meta text-[var(--text-secondary)]">背景底色</p>
          <div className="flex flex-wrap gap-0.5">
            {card.type === 'note' && <button type="button" aria-label="背景底色：透明无框底" title="透明无框底" aria-pressed={transparent} className={swatchButton}
              onClick={() => { if (!transparent) commit({ transparent: true }); }}>
              <span aria-hidden="true" className={'size-3.5 rounded-full border border-[var(--border-card-hover)] bg-[var(--bg-card)] ' +
                (transparent ? 'outline outline-offset-1 outline-[var(--accent-primary)]' : '')}
                style={{ backgroundImage: 'linear-gradient(to top right, transparent 46%, var(--text-muted) 46%, var(--text-muted) 54%, transparent 54%)' }} />
            </button>}
            {tintOrder.map(tint => <Swatch key={tint} label={'背景底色：' + tintLabel[tint]} color={tintSwatch[tint]}
              pressed={!transparent && (card.tint ?? 'default') === tint}
              onClick={() => {
                if (transparent) commit({ transparent: false, tint });
                else if ((card.tint ?? 'default') !== tint) commit({ tint });
              }} />)}
          </div>
        </div>
        <div role="group" aria-label="顶部色条" className="grid gap-1">
          <p className="text-meta text-[var(--text-secondary)]">顶部色条</p>
          <div className="flex flex-wrap items-center gap-0.5">
            <button type="button" aria-label="无顶部色条" title="无" aria-pressed={!accentValue(card.topStripColor)} className={swatchButton}
              onClick={() => { if (card.topStripColor && card.topStripColor !== clearedStrip) commitStrip(clearedStrip, true); }}>
              <span aria-hidden="true" className={'size-3.5 rounded-full border border-[var(--border-card-hover)] bg-[var(--bg-card)] ' +
                (!accentValue(card.topStripColor) ? 'outline outline-offset-1 outline-[var(--accent-primary)]' : '')}
                style={{ backgroundImage: 'linear-gradient(to top right, transparent 46%, var(--text-muted) 46%, var(--text-muted) 54%, transparent 54%)' }} />
            </button>
            {stripPresets.map(preset => <Swatch key={preset} label={'顶部色条：' + stripLabel[preset]}
              color={'var(--icon-' + preset + ')'} pressed={card.topStripColor === preset}
              onClick={() => commitStrip(preset, true)} />)}
            {customStrip && <label className={swatchButton + (isHexColor(card.topStripColor ?? '') ? ' outline outline-offset-1 outline-[var(--accent-primary)]' : '')} title="自定义色">
              <input type="color" aria-label="自定义顶部色条" className={colorInput} value={customStrip}
                onChange={event => commitStrip(event.target.value, false)}
                onBlur={event => commitStrip(event.target.value, true)} />
            </label>}
          </div>
        </div>
      </div>
      <form className="mt-2.5 grid gap-1.5 border-t border-[var(--border-card)] pt-2"
        onSubmit={event => {
          event.preventDefault();
          const next = addCardLabel(card.labels, draft, draftColor);
          if (!next || next === card.labels) return;
          commit({ labels: next });
          setDraft('');
        }}>
        <p className="text-meta text-[var(--text-muted)]">卡片标签</p>
        <div className="flex flex-wrap gap-1">
          {labelPresets.map(preset => {
            const on = card.labels?.some(label => label.text === preset.text) ?? false;
            return <button key={preset.text} type="button" aria-pressed={on}
              aria-label={(on ? '移除标签：' : '添加标签：') + preset.text}
              className={'rounded-full px-2 py-0.5 text-ui text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] ' +
                (on ? 'outline outline-offset-1 outline-[var(--accent-primary)]' : '')}
              style={{ backgroundColor: labelSurface(preset.color) }}
              onClick={() => toggleLabel(preset.text, preset.color)}>{preset.text}</button>;
          })}
        </div>
        {customLabels.length > 0 && <div className="flex flex-wrap gap-1">
          {customLabels.map(label => <button key={label.id} type="button" className="rounded-full px-2 py-0.5 text-ui text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
            style={{ backgroundColor: labelSurface(label.color) }} aria-label={'移除标签：' + label.text}
            onClick={() => commit({ labels: removeCardLabel(card.labels, label.id) })}>{label.text}</button>)}
        </div>}
        <div className="flex items-center gap-1">
          <input aria-label="标签文字" placeholder="自定义标签" maxLength={40} value={draft} autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-ui outline-none focus-visible:shadow-[inset_0_-1px_var(--accent-primary)]"
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} />
          <button type="submit" className={barButton + ' px-1.5 text-ui disabled:cursor-default disabled:opacity-40'} disabled={!draft.trim()}>添加</button>
        </div>
        <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="标签颜色">
          {stripPresets.map(preset => <Swatch key={preset} label={'标签颜色：' + stripLabel[preset]}
            color={'var(--icon-' + preset + ')'} pressed={draftColor === preset} onClick={() => setDraftColor(preset)} />)}
          {labelProbe && <label className={swatchButton + (isHexColor(draftColor) ? ' outline outline-offset-1 outline-[var(--accent-primary)]' : '')} title="自定义色">
            <input type="color" aria-label="自定义标签颜色" className={colorInput}
              value={isHexColor(draftColor) ? draftColor : labelProbe}
              onChange={event => setDraftColor(event.target.value)} />
          </label>}
        </div>
      </form>
    </div>, document.body)}
  </div>;
}
