import { CardText, fieldStyle } from './FieldFormat';
import { Pipette } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { contrastInk, formatRgb, normalizeHex } from '../../lib/colorUtils';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ColorCard as ColorData } from '../../types/workspace';
import { CardFrame, field, type CardProps } from './CardFrame';

/** Fields the swatch writes back: uppercase six-digit hex plus a trimmed color name. */
export function colorCardFields(hexInput: string, name: string): { hex: string; name: string } | null {
  const hex = normalizeHex(hexInput);
  if (!hex) return null;
  return { hex, name: name.trim() };
}

const swatchTools = 'absolute top-2 right-2 z-[2] flex items-center gap-1 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]';
const inkButton = 'inline-flex h-6 cursor-pointer items-center justify-center rounded-sm px-1.5 text-meta font-medium hover:bg-[color-mix(in_srgb,currentColor_16%,transparent)] focus-visible:outline-2 focus-visible:outline-current';

export function ColorCard({ card, ...frame }: CardProps<ColorData>) {
  const picker = useRef<HTMLInputElement>(null);
  const cardState = useRef(card);
  const drafting = useRef(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  cardState.current = card;

  const shown = normalizeHex(card.hex);
  const swatch = shown ?? 'var(--bg-column-slot)';
  const ink = shown && contrastInk(shown) === 'light' ? 'var(--swatch-ink-light)' : 'var(--swatch-ink-dark)';
  const rgb = shown ? formatRgb(shown) : '';
  const pickerValue = (shown ?? normalizeHex('000'))!.toLowerCase();

  const writeHex = (raw: string, record: boolean) => {
    const fields = colorCardFields(raw, cardState.current.name);
    if (!fields) return;
    const same = fields.hex === normalizeHex(cardState.current.hex);
    if (!record) {
      if (same) return;
      useWorkspaceStore.getState().updateCard(cardState.current.id, { hex: fields.hex }, false);
      drafting.current = true;
      return;
    }
    if (same && !drafting.current) return;
    useWorkspaceStore.getState().updateCard(cardState.current.id, { hex: fields.hex }, true);
    drafting.current = false;
  };
  const writeHexRef = useRef(writeHex);
  writeHexRef.current = writeHex;

  useEffect(() => {
    const node = picker.current;
    if (!node) return;
    const preview = () => writeHexRef.current(node.value, false);
    const commit = () => writeHexRef.current(node.value, true);
    node.addEventListener('input', preview);
    node.addEventListener('change', commit);
    return () => {
      node.removeEventListener('input', preview);
      node.removeEventListener('change', commit);
    };
  }, []);

  useEffect(() => {
    setCopied(false);
    setEditingName(false);
    drafting.current = false;
    return () => window.clearTimeout(copiedTimer.current);
  }, [card.id]);

  function copyHex() {
    const text = normalizeHex(card.hex);
    if (!text || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1400);
    }, () => undefined);
  }

  function commitName(raw: string) {
    const name = raw.trim();
    if (name !== card.name) useWorkspaceStore.getState().updateCard(card.id, { name });
    setEditingName(false);
  }

  const toolsHidden = copied
    ? 'opacity-100 pointer-events-auto'
    : 'opacity-0 pointer-events-none group-hover/swatch:opacity-100 group-hover/swatch:pointer-events-auto group-focus-within/swatch:opacity-100 group-focus-within/swatch:pointer-events-auto';

  return <CardFrame card={card} {...frame}>
    <div className={'group/swatch relative flex min-h-28 cursor-grab select-none items-center justify-center px-3 ' +
      (card.labels?.length ? '' : 'rounded-t-[var(--radius-card)]')}
      style={{ backgroundColor: swatch, color: ink }}>
      <p className="text-heading font-medium tracking-wide tabular-nums">{shown ?? card.hex}</p>
      <div className={swatchTools + ' ' + toolsHidden} onPointerDown={event => event.stopPropagation()}>
        <button type="button" className={inkButton} aria-live="polite"
          aria-label={copied ? '已复制' : '复制色值'} title={copied ? '已复制' : '复制色值'}
          onClick={event => { event.stopPropagation(); copyHex(); }}>{copied ? '已复制' : '复制'}</button>
        <label className={inkButton + ' relative size-6 px-0'} title="取色">
          <Pipette size={14} aria-hidden="true" />
          <input ref={picker} type="color" aria-label="取色" value={pickerValue}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            onChange={() => undefined}
            onPointerDown={event => event.stopPropagation()}
            onBlur={event => writeHex(event.currentTarget.value, true)} />
        </label>
      </div>
    </div>
    <footer data-card-primary className={(editingName ? 'cursor-text select-text ' : 'cursor-grab select-none ') +
      'rounded-b-[var(--radius-card)] border-t border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2.5'}
      onDoubleClick={event => {
        if ((event.target as Element).closest('input')) return;
        event.stopPropagation();
        setEditingName(true);
      }}>
      {editingName ? <CardText card={card} scope="标题" strong><input style={fieldStyle(card.textStyle)} autoFocus aria-label="色名" defaultValue={card.name} placeholder="色名"
        className={field + ' card-title'}
        onFocus={event => event.target.select()}
        onPointerDown={event => event.stopPropagation()}
        onBlur={event => commitName(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.value = card.name;
            event.currentTarget.blur();
          }
        }} /></CardText>
        : <div style={fieldStyle(card.textStyle)} title="双击重命名" className={'truncate card-title ' +
          (card.name ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]')}><span className="field-mark">{card.name || '未命名颜色'}</span></div>}
      {rgb && <p className="mt-0.5 text-meta text-[var(--text-muted)] tabular-nums">{rgb}</p>}
    </footer>
  </CardFrame>;
}
