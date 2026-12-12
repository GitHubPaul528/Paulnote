import { CardText, fieldStyle } from './FieldFormat';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { HeadingCard as Heading } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';

export const headingLevels = [1, 2, 3] as const;
export const headingAligns = ['left', 'center', 'right'] as const;
export type HeadingLevel = (typeof headingLevels)[number];
export type HeadingAlign = (typeof headingAligns)[number];

const headingSizePx: Record<HeadingLevel, number> = { 1: 28, 2: 22, 3: 17 };

export function isHeadingLevel(value: number): value is HeadingLevel {
  return (headingLevels as readonly number[]).includes(value);
}

export function isHeadingAlign(value: string): value is HeadingAlign {
  return (headingAligns as readonly string[]).includes(value);
}

export function headingFontSize(level: HeadingLevel) {
  return headingSizePx[level];
}

export interface HeadingTypography {
  fontSize: string;
  fontWeight: 700;
  letterSpacing: '-0.02em';
  lineHeight: 1.2;
  textAlign: HeadingAlign;
}

export function headingTypography(level: HeadingLevel, align: HeadingAlign): HeadingTypography {
  return {
    fontSize: headingFontSize(level) + 'px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    lineHeight: 1.2,
    textAlign: align,
  };
}

export function commitHeadingText(value: string) {
  return value.trim();
}

export const HEADING_FRESH_MS = 1500;

export function headingOpensInEdit(text: string, createdAt: number, now = Date.now()) {
  return commitHeadingText(text) === '' && now >= createdAt && now - createdAt < HEADING_FRESH_MS;
}

export function headingContentPatch(
  current: Pick<Heading, 'text' | 'level' | 'align'>,
  patch: { text?: string; level?: number; align?: string },
): Pick<Heading, 'text' | 'level' | 'align'> | null {
  const text = patch.text === undefined ? current.text : commitHeadingText(patch.text);
  const level = patch.level === undefined ? current.level : patch.level;
  const align = patch.align === undefined ? current.align : patch.align;
  if (!isHeadingLevel(level) || !isHeadingAlign(align)) return null;
  if (text === current.text && level === current.level && align === current.align) return null;
  return { text, level, align };
}

export const headingLevelActions = [
  { level: 1, label: 'H1', title: '一级标题' },
  { level: 2, label: 'H2', title: '二级标题' },
  { level: 3, label: 'H3', title: '三级标题' },
] as const satisfies ReadonlyArray<{ level: HeadingLevel; label: string; title: string }>;

export const headingAlignActions = [
  { align: 'left', label: '左', title: '左对齐' },
  { align: 'center', label: '中', title: '居中' },
  { align: 'right', label: '右', title: '右对齐' },
] as const satisfies ReadonlyArray<{ align: HeadingAlign; label: string; title: string }>;

// CardFrame only clears its filled surface for transparent notes. Headings stay
// borderless on the dot grid and pick up an outline while hovered or selected.
export const headingChromeCss = `
[data-card-type="heading"]:not([data-tinted]) {
  background-color: transparent !important;
}
[data-card-type="heading"] {
  border-color: transparent !important;
  box-shadow: none !important;
}
[data-card-type="heading"][data-heading-chrome="rest"]:hover,
[data-card-type="heading"][data-heading-chrome="rest"]:focus-within {
  outline: 1px solid var(--border-card-hover);
}
[data-card-type="heading"][data-dragging="true"] {
  box-shadow: var(--shadow-card-drag) !important;
  transition: none;
}
@media (prefers-reduced-motion: no-preference) {
  [data-card-type="heading"] {
    transition-property: outline-color, box-shadow;
    transition-duration: 150ms;
    transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  }
}
`;

function headingActionClass(active: boolean) {
  return toolButton + ' shrink-0 px-1 text-meta font-semibold tracking-normal' +
    (active ? ' text-[var(--accent-primary)] shadow-[inset_0_-2px_0_var(--accent-primary)]' : '');
}

function useHeadingChrome(anchor: RefObject<HTMLDivElement | null>, selected: boolean) {
  useLayoutEffect(() => {
    const frame = anchor.current?.closest<HTMLElement>('[data-card-type="heading"]');
    if (!frame) return;
    frame.dataset.headingChrome = selected ? 'selected' : 'rest';
    frame.style.cursor = 'grab';
  }, [anchor, selected]);
}

export function HeadingCard({ card, ...frame }: CardProps<Heading>) {
  const selected = useWorkspaceStore(state => state.selectedCardIds.includes(card.id));
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(() => headingOpensInEdit(card.text, card.createdAt));
  useHeadingChrome(anchor, selected);
  useLayoutEffect(() => {
    const el = input.current;
    if (!editing || !el || document.activeElement === el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, [editing]);

  function apply(patch: { text?: string; level?: number; align?: string }) {
    const current = useWorkspaceStore.getState().cards[card.id];
    if (!current || current.type !== 'heading') return;
    const next = headingContentPatch(current, patch);
    if (next) useWorkspaceStore.getState().updateCard(current.id, next);
  }

  const type = { ...headingTypography(card.level, card.align), ...fieldStyle(card.textStyle) };
  const shown = card.text.trim();

  return <CardFrame card={card} {...frame} actions={<>
    <span role="group" aria-label="标题字号" className="inline-flex items-center">
      {headingLevelActions.map(action => <button key={action.level} type="button"
        className={headingActionClass(card.level === action.level)}
        aria-label={action.title} aria-pressed={card.level === action.level} title={action.title}
        onMouseDown={event => event.preventDefault()}
        onClick={() => apply({ level: action.level })}>{action.label}</button>)}
    </span>
    <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-[var(--border-card)]" />
    <span role="group" aria-label="标题对齐" className="inline-flex items-center">
      {headingAlignActions.map(action => <button key={action.align} type="button"
        className={headingActionClass(card.align === action.align)}
        aria-label={action.title} aria-pressed={card.align === action.align} title={action.title}
        onMouseDown={event => event.preventDefault()}
        onClick={() => apply({ align: action.align })}>{action.label}</button>)}
    </span>
  </>}>
    <style>{headingChromeCss}</style>
    <div ref={anchor} className="min-w-0 px-1 py-0.5">
      {editing ? <CardText card={card} scope="标题" strong>
        <input ref={input} aria-label="标题文字" placeholder="输入标题" defaultValue={card.text}
          spellCheck={false} autoComplete="off" style={type}
          className={field + ' min-h-8 cursor-text select-text placeholder:font-bold placeholder:text-[var(--text-muted)]'}
          onBlur={event => { apply({ text: event.currentTarget.value }); setEditing(false); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              const current = useWorkspaceStore.getState().cards[card.id];
              event.currentTarget.value = current?.type === 'heading' ? current.text : card.text;
              event.currentTarget.blur();
            }
          }} />
      </CardText>
      : <div data-card-primary role="heading" aria-level={card.level} title="双击编辑标题" style={type}
        className="min-h-8 cursor-grab select-none break-words whitespace-pre-wrap"
        onDoubleClick={event => {
          event.preventDefault();
          event.stopPropagation();
          setEditing(true);
        }}>
        {shown ? card.text : <span className="text-[var(--text-muted)]">输入标题</span>}
      </div>}
    </div>
  </CardFrame>;
}
