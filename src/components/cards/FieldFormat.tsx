import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Card, TextStyle } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { highlights, NoteFormatBar, textColors, type Format } from './NoteFormatBar';
import { positionCardPopover } from './positionCardPopover';

export function fieldStyle({ bold, color, hl }: TextStyle = {}): CSSProperties {
  return {
    ...(bold !== undefined && { fontWeight: bold ? 700 : 400 }),
    ...(color && { color: 'var(' + textColors[color] + ')' }),
    ...(hl && { color: 'var(--hl-' + hl.split('-')[0] + '-fg)', backgroundColor: 'var(' + highlights[hl] + ')' }),
  };
}

export function CardText({ card, scope = '说明', children, strong }: {
  card: Card; scope?: string; children: ReactNode; strong?: boolean;
}) {
  return <FieldFormat scope={scope} style={card.textStyle} strong={strong}
    save={textStyle => useWorkspaceStore.getState().updateCard(card.id, { textStyle })}>{children}</FieldFormat>;
}

// Preserve native inputs, selection, IME and grid navigation. Only show the
// whole-field controls when text is selected, outside the canvas scroll clip.
export function FieldFormat({ scope, style = {}, save, children, strong = false }: {
  scope: string; style?: TextStyle; save: (next: TextStyle) => void; children: ReactNode; strong?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [focused, setFocused] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    if (!focused) return;
    function sync() {
      if (focused && document.activeElement === focused)
        setAnchor(focused.selectionStart !== focused.selectionEnd ? focused : null);
    }
    sync();
    focused.addEventListener('select', sync);
    document.addEventListener('selectionchange', sync);
    return () => {
      focused.removeEventListener('select', sync);
      document.removeEventListener('selectionchange', sync);
    };
  }, [focused]);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (anchor && panel.current) return positionCardPopover(anchor, panel.current, 'start');
  }, [anchor]);
  const { bold, color, hl } = style;
  function apply(format: Format) {
    const next: TextStyle = { bold, color, hl };
    if (format.kind === 'bold') next.bold = !(bold ?? strong);
    if (format.kind === 'color') next.color = format.value === 'default' ? undefined : format.value;
    if (format.kind === 'highlight') next.hl = format.value === 'none' ? undefined : format.value;
    save(format.kind === 'clear' ? { bold: undefined, color: undefined, hl: undefined } : next);
  }
  return <span className="contents" onFocus={event => {
    const input = event.target;
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)
      setFocused(input);
  }} onBlur={() => { setFocused(null); setAnchor(null); }} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 ||
        !(event.metaKey || event.ctrlKey) || event.altKey) return;
    if (event.key.toLowerCase() === 'b') apply({ kind: 'bold' });
    else if (event.shiftKey && event.key.toLowerCase() === 'h') apply({ kind: 'highlight', value: hl === 'yellow' ? 'none' : 'yellow' });
    else if (event.code === 'Backslash') apply({ kind: 'clear' });
    else return;
    event.preventDefault();
    event.stopPropagation();
  }}>
    {children}
    {anchor && createPortal(<div ref={panel} data-canvas-overlay className="fixed z-50 w-max">
      <NoteFormatBar scope={scope} bold={bold ?? strong} color={color} hl={hl} apply={apply} />
    </div>, anchor.closest('dialog') ?? document.body)}
  </span>;
}
