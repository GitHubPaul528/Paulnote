import { isValidElement, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Card, TextStyle } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { highlights, NoteFormatBar, textColors, type Format } from './NoteFormatBar';
import { positionCardPopover } from './positionCardPopover';

export function fieldStyle({ bold, color, hl }: TextStyle = {}): CSSProperties {
  return {
    ...(bold !== undefined && { fontWeight: bold ? 700 : 400 }),
    ...(color && { color: 'var(' + textColors[color] + ')' }),
    ...(hl && { color: 'var(--hl-' + hl.split('-')[0] + '-fg)', '--field-mark': 'var(' + highlights[hl] + ')' }),
  };
}

// Native controls cannot wrap their value in an inline mark. Measure line
// fragments outside the scaled canvas without changing the input hit area.
function useFieldHighlight(host: RefObject<HTMLSpanElement | null>, hl: TextStyle['hl'], control: unknown) {
  const repaint = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const input = host.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea');
    if (!hl || !input) return;
    const mirror = document.createElement('div');
    mirror.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;contain:layout style';
    const run = document.createElement('span');
    mirror.append(run);
    mirror.setAttribute('aria-hidden', 'true');
    let previous = '';
    const paint = () => {
      const css = getComputedStyle(input);
      const width = input.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const multiline = input instanceof HTMLTextAreaElement;
      const key = [input.value, width, input.clientHeight, css.font, css.letterSpacing, css.textAlign, input.scrollLeft, input.scrollTop].join('\n');
      if (key === previous) return;
      previous = key;
      Object.assign(mirror.style, { width: width + 'px', font: css.font, lineHeight: css.lineHeight,
        letterSpacing: css.letterSpacing, textAlign: css.textAlign, whiteSpace: multiline ? 'pre-wrap' : 'pre',
        overflowWrap: 'anywhere', wordBreak: css.wordBreak, direction: css.direction });
      run.textContent = input.value;
      document.body.append(mirror);
      const origin = mirror.getBoundingClientRect();
      const top = multiline ? parseFloat(css.paddingTop) : (input.clientHeight - (parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2)) / 2;
      const left = parseFloat(css.paddingLeft);
      const rects = Array.from(run.getClientRects()).filter(r => r.width > 0);
      mirror.remove();
      const positions = rects.map(r => [left + r.left - origin.left - input.scrollLeft, top + r.top - origin.top - input.scrollTop]);
      input.style.backgroundImage = rects.map(() => 'linear-gradient(var(--field-mark),var(--field-mark))').join(',');
      input.style.backgroundPosition = positions.map(([x, y]) => x + 'px ' + y + 'px').join(',');
      input.style.backgroundSize = rects.map(r => r.width + 'px ' + r.height + 'px').join(',');
      input.style.backgroundRepeat = 'no-repeat';
    };
    repaint.current = paint;
    const observer = new ResizeObserver(paint);
    observer.observe(input);
    input.addEventListener('input', paint);
    input.addEventListener('scroll', paint);
    return () => {
      repaint.current = null;
      observer.disconnect();
      input.removeEventListener('input', paint);
      input.removeEventListener('scroll', paint);
      input.style.backgroundImage = input.style.backgroundPosition = input.style.backgroundSize = input.style.backgroundRepeat = '';
      mirror.remove();
    };
  }, [host, hl, control]);
  useLayoutEffect(() => { repaint.current?.(); });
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
  const host = useRef<HTMLSpanElement>(null);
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
  useFieldHighlight(host, hl, isValidElement(children) ? children.type : null);
  return <span ref={host} className="contents" onFocus={event => {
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
