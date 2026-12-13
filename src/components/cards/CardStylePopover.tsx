import { ShadeButton } from './ShadeButton';
import { shades, type Hex } from '../../lib/shades';
import { contrastInk, pairedPaper } from '../../lib/colorUtils';
import { accents as stripPresets, accentNames as stripLabel, samples } from '../../lib/palette';
import { positionCardPopover } from './positionCardPopover';
import { Palette, Tag, RotateCcw, Pipette } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card, CardTint } from '../../types/workspace';
import { LabelPicker } from './LabelPicker';
import { accentValue, cardSurface, clearedStrip, isHexColor, paperInk, pickerHex, readTokenHex, tintLabel, tintOrder } from './cardColors';
export { accentValue, addCardLabel, CardLabelRow, cardSurface, clearedStrip, labelSurface, removeCardLabel, tintFill } from './cardColors';

const barButton = 'inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded-sm text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const iconButton = 'grid size-6 shrink-0 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const tile = 'relative h-7 min-w-0 cursor-pointer overflow-hidden rounded-md border border-(--border-card-hover) hover:outline hover:outline-offset-1 hover:outline-(--text-muted) aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-(--accent-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)';
const action = 'flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-meta text-(--text-secondary) hover:bg-(--bg-hover) disabled:opacity-40 aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)';

function Swatch({ label, color, stripe, pressed, onClick, tones, onShade, selected, paper }: {
  tones: readonly Hex[]; onShade: (value: Hex) => void; selected?: string; paper?: (hex: Hex) => string;
  label: string; color: string; stripe?: string; pressed: boolean; onClick: () => void;
}) {
  return <ShadeButton tones={tones} selected={selected} onShade={onShade} paper={paper} type="button" aria-label={label} aria-pressed={pressed} className={tile + ' w-full'}
    style={{ backgroundColor: color }} onClick={onClick}>
    {stripe && <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: stripe }} />}
  </ShadeButton>;
}

export function CardStylePopover({ card, variant = 'toolbar', onOpenChange }: {
  card: Card;
  variant?: 'toolbar' | 'icon';
  onOpenChange?: (open: boolean) => void;
}) {
  const [mode, setMode] = useState<'style' | 'labels' | null>(null);
  const open = mode !== null;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const preview = useRef(false);
  const panelId = useId();
  const name = card.type === 'column' ? '分栏样式' : '卡片样式';
  const transparent = (card.type === 'note' || card.type === 'sketch') && card.transparent === true;
  const tintFillActive = !!card.tint && card.tint !== 'default';
  const strip = accentValue(card.topStripColor);

  function setOpenState(next: typeof mode) {
    setMode(next);
    onOpenChange?.(next !== null);
  }

  function commit(patch: Partial<Card>, record = true) {
    useWorkspaceStore.getState().updateCard(card.id, patch, record);
  }

  function finishPreview() {
    if (!preview.current) return;
    preview.current = false;
    // Close the store's edit group without reapplying stale values after undo.
    commit({});
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        setOpenState(null);
      }
    }
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [mode]);

  useEffect(() => {
    if (!open) return;
    return finishPreview;
  }, [mode, card.id]);

  useLayoutEffect(() => {
    const panelEl = panel.current;
    const triggerEl = trigger.current;
    if (!open || !panelEl || !triggerEl) return;
    const stop = positionCardPopover(triggerEl, panelEl, 'beside');
    panelEl.scrollTop = 0;
    (panelEl.querySelector<HTMLElement>('[data-label-search]') ?? panelEl).focus({ preventScroll: true });
    return stop;
  }, [mode]);

  function button(kind: 'style' | 'labels') {
    const labels = kind === 'labels';
    const Icon = labels ? Tag : Palette;
    const title = labels ? '卡片标签' : name;
    return <button type="button" className={(variant === 'icon' ? iconButton : barButton) +
      ' aria-expanded:bg-(--accent-primary-soft) aria-expanded:text-(--accent-primary)'}
      aria-label={title} data-tooltip={title} aria-haspopup="dialog" aria-expanded={mode === kind}
      aria-controls={mode === kind ? panelId : undefined} onClick={event => {
        event.stopPropagation();
        trigger.current = event.currentTarget;
        setOpenState(mode === kind ? null : kind);
      }}>
      <Icon size={variant === 'icon' ? 13 : 14} aria-hidden="true" />
    </button>;
  }

  function colorRow(kind: 'paper' | 'strip' | 'pair') {
    const paper = kind !== 'strip';
    const stripe = kind !== 'paper';
    const title = kind === 'paper' ? '背景底色' : kind === 'strip' ? '顶部色条' : '底色与色条';
    const label = kind === 'paper' ? '底色' : kind === 'strip' ? '色条' : '组合';
    const group = kind === 'pair' ? '配套颜色' : title;
    const reset = kind === 'paper' ? '背景底色：默认' : kind === 'strip' ? '无顶部色条' : '重置';
    const base = readTokenHex('--bg-card') ?? '#ffffff';
    const strengths = contrastInk(base) === 'light'
      ? [0.5, 0.43, 0.37, 0.3, 0.24, 0.18, 0.12, 0.07]
      : [0.12, 0.18, 0.24, 0.3, 0.37, 0.43, 0.5, 0.57];
    const customStrip = strip && isHexColor(strip) ? strip : undefined;
    const customTint = !transparent && card.tint && isHexColor(card.tint) ? card.tint : undefined;
    const active = kind === 'paper' ? customTint : kind === 'strip' ? customStrip :
      customStrip && customTint === pairedPaper(customStrip, base) ? customStrip : undefined;
    const initial = stripe ? pickerHex(card.topStripColor) :
      customTint ?? (tintFillActive ? readTokenHex('--tint-' + card.tint) : null) ?? base;

    function apply(tint: CardTint, topStripColor: string, live = false) {
      const patch: Partial<Card> = {};
      if (paper) {
        patch.tint = tint;
        if (transparent) patch.transparent = false;
      }
      if (stripe) patch.topStripColor = topStripColor;
      if ((!paper || (!transparent && (card.tint ?? 'default') === tint)) &&
          (!stripe || (card.topStripColor ?? clearedStrip) === topStripColor)) return;
      if (live) preview.current = true;
      commit(patch, !live);
    }

    return <div role="group" aria-label={group} className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <p className="text-ui font-medium" title={title}>{label}</p>
        <div className="flex items-center gap-1">
          {kind === 'paper' && card.type === 'note' && <button type="button" className={action} aria-label="背景底色：透明无框底"
            aria-pressed={transparent} onClick={() => commit({ transparent: !transparent })}>透明</button>}
          <button type="button" aria-label={reset} title={reset} className={action}
            disabled={!(paper && (transparent || tintFillActive)) && !(stripe && strip)}
            onClick={() => apply('default', clearedStrip)}><RotateCcw size={13} /></button>
        </div>
      </div>
      <div className="grid grid-cols-9 gap-1.5">
        {stripPresets.map((key, i) => {
          const tint = tintOrder[i];
          const tones = kind === 'paper' ? shades[key].map((hex, index) =>
            pairedPaper(hex, base, strengths[index])) : shades[key];
          return <Swatch key={key} tones={tones} selected={active}
            paper={kind === 'pair' ? hex => pairedPaper(hex, base) : undefined}
            onShade={hex => apply(kind === 'pair' ? pairedPaper(hex, base) : hex, hex)} label={group + '：' + (stripe ? stripLabel[key] : tintLabel[tint])}
            color={paper ? cardSurface(tint) : 'var(--bg-card)'} stripe={stripe ? accentValue(key) : undefined}
            pressed={(!paper || (!transparent && card.tint === tint)) && (!stripe || card.topStripColor === key)}
            onClick={() => apply(tint, key)} />;
        })}
        <label title={'自定义' + title} className={tile + ' grid place-items-center text-(--text-secondary) focus-within:outline-2 focus-within:outline-(--accent-primary)' +
          (active ? ' outline-2 outline-offset-1 outline-(--accent-primary)' : '')}>
          {active && paper && <span className="absolute inset-0" style={{ backgroundColor: customTint }} />}
          {active && stripe && <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: active }} />}
          <Pipette size={14} className={'relative ' + (active && stripe ? 'mt-1.5' : '')}
            style={{ color: active && paper ? paperInk(customTint) : undefined }} />
          <input type="color" className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label={'自定义' + title}
            value={initial} onBlur={finishPreview} onChange={event => {
              const hex = event.currentTarget.value;
              if (isHexColor(hex)) apply(kind === 'pair' ? pairedPaper(hex, base) : hex, hex, true);
            }} />
        </label>
      </div>
    </div>;
  }

  return <div ref={root} className="relative flex shrink-0 items-center gap-0.5" onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}>
    {card.type !== 'board' && button('style')}
    {button('labels')}
    {open && createPortal(<div ref={panel} id={panelId} role="dialog" aria-label={mode === 'labels' ? '卡片标签' : name} tabIndex={-1} data-canvas-overlay
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key !== 'Escape') return;
        event.stopPropagation();
        setOpenState(null);
        trigger.current?.focus();
      }}
      className="tool-popover fixed z-50 max-h-[min(80dvh,calc(100dvh-1rem))] w-[19rem] max-w-[calc(100vw-1rem)] overflow-auto overscroll-contain p-4 outline-none">
      {mode === 'labels' ? <LabelPicker card={card} /> : <div className="grid gap-3">
        {card.type === 'color' && <div role="group" aria-label="色卡颜色" className="grid gap-1">
          <p className="text-ui font-medium">色卡颜色</p>
          <div className="grid grid-cols-8 gap-1.5">
            {stripPresets.map(key => {
              function pick(hex: string) {
                if (card.type !== 'color' || card.hex.toUpperCase() === hex) return;
                const autoName = !card.name || stripPresets.some(id => card.name === stripLabel[id] &&
                  [samples[id], ...shades[id]].includes(card.hex.toUpperCase()));
                commit({ hex, name: autoName ? stripLabel[key] : card.name });
              }
              return <Swatch key={key} label={'色卡颜色：' + stripLabel[key]} tones={shades[key]} selected={card.hex}
                onShade={pick} color={samples[key]} pressed={card.hex.toUpperCase() === samples[key]}
                onClick={() => pick(samples[key])} />;
            })}
          </div>
        </div>}
        {colorRow('paper')}
        {colorRow('strip')}
        {colorRow('pair')}
      </div>}
    </div>, document.body)}
  </div>;
}
