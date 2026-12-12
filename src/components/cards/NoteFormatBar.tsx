import { Bold } from 'lucide-react';
import { toolButton } from './CardFrame';

export const textColors = { default: '--text-primary', blue: '--text-heading-accent', muted: '--text-secondary', crimson: '--text-link' };
export const highlights = { black: '--hl-black-bg', cyan: '--hl-cyan-bg', yellow: '--hl-yellow-bg' };
export type TextColor = keyof typeof textColors;
export type Highlight = keyof typeof highlights;
export type Format = { kind: 'bold' } | { kind: 'color'; value: TextColor } | { kind: 'highlight'; value: Highlight | 'none' };
const colorLabels: Record<TextColor, string> = { default: '默认', blue: '强调蓝', muted: '次要', crimson: '链接红' };
const highlightLabels = { none: '无', black: '黑底白字', cyan: '青色', yellow: '黄色' };

export function NoteFormatBar({ apply, bold = false }: { bold?: boolean | 'mixed'; apply: (format: Format) => void }) {
  return <div role="toolbar" aria-label="笔记格式"
    onMouseDown={event => event.preventDefault()}
    className="tool-popover absolute top-full left-0 z-20 flex items-center p-1">
    <button type="button" aria-pressed={bold}
      className={toolButton + ' aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary) aria-[pressed=mixed]:text-(--accent-primary) aria-[pressed=mixed]:outline-1 aria-[pressed=mixed]:outline-dashed aria-[pressed=mixed]:outline-(--accent-primary)'}
      title="加粗 (⌘B / Ctrl+B)" aria-label="加粗" onClick={() => apply({ kind: 'bold' })}><Bold size={14} /></button>
    {(Object.keys(textColors) as TextColor[]).map(value => <button type="button" key={value} className={toolButton}
      aria-label={'文字颜色：' + colorLabels[value]} title={'文字颜色：' + colorLabels[value]}
      onClick={() => apply({ kind: 'color', value })}><span style={{ color: 'var(' + textColors[value] + ')' }} className="font-semibold">A</span></button>)}
    <span aria-hidden="true" className="mx-1 h-4 border-l border-[var(--border-chrome)]" />
    {(['none', 'black', 'cyan', 'yellow'] as const).map(value => <button type="button" key={value} className={toolButton}
      aria-label={'背景高亮：' + highlightLabels[value]} title={'背景高亮：' + highlightLabels[value]}
      onClick={() => apply({ kind: 'highlight', value })}>
      <span className="inline-flex size-3.5 items-center justify-center rounded-sm border border-[var(--border-card-hover)]"
        style={{ background: value === 'none' ? 'transparent' : 'var(' + highlights[value] + ')' }}>{value === 'none' ? '∕' : ''}</span>
    </button>)}
  </div>;
}
