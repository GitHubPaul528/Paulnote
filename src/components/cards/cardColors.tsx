import { contrastInk } from '../../lib/colorUtils';
import { Pipette } from 'lucide-react';
import { accents as stripPresets, samples, type Accent as StripPreset } from '../../lib/palette';
import type { CardLabel, CardTint } from '../../types/workspace';

export const clearedStrip = 'none';
export const tintOrder = ['slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve'] as const;
export const tintLabel: Record<typeof tintOrder[number], string> = {
  slate: '雾灰', blush: '樱粉', sand: '奶油黄', sage: '春芽绿', teal: '薄荷青',
  sky: '晴空蓝', plum: '薰衣草', mauve: '浅丁香',
};
const swatchButton = 'grid size-7 max-w-full cursor-pointer place-items-center rounded-md hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]';
const colorInput = 'absolute inset-0 size-full cursor-pointer opacity-0';

function isPresetColor(value: string): value is StripPreset {
  return (stripPresets as readonly string[]).includes(value);
}

export function isHexColor(value: string): value is `#${string}` {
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
  if (isHexColor(tint)) return tint;
  return tintOrder.some(key => key === tint) ? 'var(--tint-' + tint + ')' : undefined;
}

export function paperInk(tint: CardTint | undefined) {
  if (tint && isHexColor(tint)) return 'var(--swatch-ink-' + contrastInk(tint) + ')';
}

export function cardSurface(tint: CardTint | undefined) {
  return tintFill(tint) ?? 'var(--bg-card)';
}

export function labelSurface(color: string) {
  const accent = accentValue(color) ?? 'var(--border-card-hover)';
  return 'color-mix(in srgb, ' + accent + ' 18%, var(--bg-card))';
}

export function labelKey(text: string) {
  return text.trim().toLowerCase();
}

export function addCardLabel(labels: readonly CardLabel[] | undefined, text: string, color: string, id: string = crypto.randomUUID()): CardLabel[] | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 40 || !accentValue(color)) return null;
  const current = labels ?? [];
  if (current.some(label => labelKey(label.text) === labelKey(trimmed))) return current as CardLabel[];
  return [...current, { id, text: trimmed, color }];
}

export function removeCardLabel(labels: readonly CardLabel[] | undefined, id: string): CardLabel[] {
  return (labels ?? []).filter(label => label.id !== id);
}

export function readTokenHex(token: string) {
  if (typeof document === 'undefined') return null;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return isHexColor(raw) ? raw : null;
}

export function pickerHex(color: string | undefined) {
  if (color && isHexColor(color)) return color;
  const key = color && isPresetColor(color) ? color : 'blue';
  return readTokenHex('--icon-' + key) ?? samples[key];
}

export function CustomColor({ label, color, onChange, onCommit }: {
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

export function CardLabelRow({ labels, className = '' }: { labels?: readonly CardLabel[]; className?: string }) {
  if (!labels?.length) return null;
  return <div className={'flex flex-wrap gap-1 px-2.5 pt-2 ' + className}>
    {labels.map(label => <span key={label.id} className="max-w-full truncate rounded-full px-1.5 py-px text-meta leading-4 text-[var(--text-primary)]"
      style={{ backgroundColor: labelSurface(label.color) }}>{label.text}</span>)}
  </div>;
}
