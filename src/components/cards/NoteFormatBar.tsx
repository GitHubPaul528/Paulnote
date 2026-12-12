import { ShadeButton } from './ShadeButton';
import { textColors, highlights, steps, type TextColor, type Highlight, type TextBase } from '../../lib/textPalette';
import { useLayoutEffect, useRef } from 'react';
import { positionCardPopover } from './positionCardPopover';
import { Bold, RemoveFormatting } from 'lucide-react';
import { toolButton } from './CardFrame';

export { textColors, highlights, type TextColor, type Highlight };
export type Format = { kind: 'clear' } | { kind: 'bold' } | { kind: 'color'; value: TextColor } | { kind: 'highlight'; value: Highlight | 'none' };
const colorLabels: Record<TextBase, string> = { default: '默认', blue: '强调蓝', muted: '次要', crimson: '链接红' };
const highlightLabels = { none: '无', black: '黑底白字', cyan: '青色', yellow: '黄色' };

export interface FormatState {
  bold?: boolean | 'mixed';
  color?: TextColor | 'mixed';
  hl?: Highlight | 'mixed';
}

const pressed = toolButton + ' shrink-0 aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary) aria-[pressed=mixed]:outline-1 aria-[pressed=mixed]:outline-dashed aria-[pressed=mixed]:outline-(--accent-primary)';
const divider = <span aria-hidden="true" className="mx-1 h-4 border-l border-(--border-chrome)" />;

export function NoteFormatBar({ apply, bold = false, color = 'default', hl, scope, anchor }: FormatState & {
  anchor?: HTMLElement | null; scope?: string; apply: (format: Format) => void;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = toolbar.current;
    if (!el || !anchor || !el.showPopover) return;
    el.showPopover();
    const stop = positionCardPopover(anchor, el, 'start');
    return () => { stop(); el.hidePopover(); };
  }, [anchor]);
  return <div ref={toolbar} popover={anchor ? 'manual' : undefined} data-canvas-overlay role="toolbar" aria-label={scope ? scope + '格式' : '笔记格式'}
    onPointerDown={event => event.stopPropagation()}
    onMouseDown={event => event.preventDefault()}
    onDoubleClick={event => event.stopPropagation()}
    className={'tool-popover flex w-max max-w-[calc(100vw-1rem)] items-center overflow-x-auto p-1 ' +
      (scope ? '' : 'absolute top-full left-0 z-20 mt-1 [&:popover-open]:fixed [&:popover-open]:inset-auto [&:popover-open]:m-0')}>
    {scope && <span className="shrink-0 px-1 text-meta text-(--text-secondary)">{scope}</span>}
    <button type="button" aria-pressed={bold} className={pressed}
      title="加粗 (⌘B / Ctrl+B)" aria-label="加粗" onClick={() => apply({ kind: 'bold' })}><Bold size={14} /></button>
    {divider}
    {(Object.keys(colorLabels) as TextBase[]).map(value => <ShadeButton
      tones={steps(value)} selected={color} preview={id => 'var(' + textColors[id] + ')'}
      onShade={id => apply({ kind: 'color', value: id })} type="button" key={value} className={pressed}
      aria-pressed={color === value} aria-label={'文字颜色：' + colorLabels[value]} title={'文字颜色：' + colorLabels[value]}
      onClick={() => apply({ kind: 'color', value: color === value ? 'default' : value })}><span style={{ color: 'var(' + textColors[value] + ')' }} className="font-semibold">A</span></ShadeButton>)}
    {divider}
    <button type="button" className={pressed} aria-label="背景高亮：无" aria-pressed={!hl} title="背景高亮：无"
      onClick={() => apply({ kind: 'highlight', value: 'none' })}>
      <span className="inline-flex size-3.5 items-center justify-center rounded-sm border border-(--border-card-hover)">∕</span>
    </button>
    {(['black', 'cyan', 'yellow'] as const).map(value => <ShadeButton
      tones={steps(value)} selected={hl} preview={id => 'var(' + highlights[id] + ')'}
      onShade={id => apply({ kind: 'highlight', value: id })} type="button" key={value} className={pressed}
      aria-pressed={(hl ?? 'none') === value} aria-label={'背景高亮：' + highlightLabels[value]} title={'背景高亮：' + highlightLabels[value]}
      onClick={() => apply({ kind: 'highlight', value: hl === value ? 'none' : value })}>
      <span className="inline-flex size-3.5 items-center justify-center rounded-sm border border-(--border-card-hover)"
        style={{ background: 'var(' + highlights[value] + ')' }} />
    </ShadeButton>)}
    {divider}
    <button type="button" className={toolButton + ' shrink-0'} aria-label="清除格式" title="清除格式 (⌘\ / Ctrl+\)"
      onClick={() => apply({ kind: 'clear' })}><RemoveFormatting size={15} /></button>
  </div>;
}
