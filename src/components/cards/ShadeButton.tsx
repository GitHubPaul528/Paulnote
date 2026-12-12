import { useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';

type Props<T extends string> = ComponentPropsWithoutRef<'button'> & {
  tones: readonly T[];
  selected?: string;
  onShade: (color: T) => void;
  preview?: (value: T) => string;
  paper?: (hex: T) => string;
};

// The native top layer escapes clipped toolbars but stays inside the owning
// dialog for outside-click checks, keyboard handling and note selection.
export function ShadeButton<T extends string>({ tones, preview, selected, onShade, paper, ...button }: Props<T>) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const [open, setOpen] = useState(false);
  const chosen = tones.find(tone => tone.toLowerCase() === selected?.toLowerCase());
  const label = button['aria-label'];
  function close() {
    clearTimeout(timer.current);
    setOpen(false);
  }
  function schedule(touch: boolean) {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      held.current = touch;
      setOpen(true);
    }, touch ? 440 : 260);
  }
  useLayoutEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const el = panel.current;
    const anchor = trigger.current;
    if (!open || !anchor || !el) return;
    el.showPopover?.();
    const rect = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = rect.left + (rect.width - w) / 2;
    const y = rect.top >= h + 12 ? rect.top - h - 4 : rect.bottom + 4;
    el.style.left = Math.max(6, Math.min(x, innerWidth - w - 6)) + 'px';
    el.dataset.side = y < rect.top ? 'above' : 'below';
    el.style.top = Math.max(6, Math.min(y, innerHeight - h - 6)) + 'px';
    function outside(e: Event) {
      if (e.target instanceof Node && !el?.contains(e.target) && !anchor?.contains(e.target)) close();
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      e.preventDefault();
      if (el?.contains(document.activeElement)) anchor?.focus({ preventScroll: true });
      close();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    return () => {
      el.hidePopover?.();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);
  return <span className="contents" onPointerEnter={e => {
    if (e.pointerType !== 'touch' && !e.buttons) schedule(false);
  }} onPointerLeave={e => {
    if (e.pointerType === 'touch') return;
    clearTimeout(timer.current);
    if (open) timer.current = window.setTimeout(close, 170);
  }} onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) close();
  }}>
    <button {...button} ref={trigger}
      style={chosen ? { ...button.style, boxShadow: 'inset 0 -3px ' + (preview ? preview(chosen) : chosen) } : button.style}
      title={open ? undefined : button.title} aria-expanded={open} aria-keyshortcuts="ArrowDown"
      onPointerDown={e => {
        held.current = false;
        clearTimeout(timer.current);
        if (e.pointerType === 'touch') schedule(true);
        button.onPointerDown?.(e);
      }}
      onPointerUp={() => clearTimeout(timer.current)} onPointerCancel={close}
      onContextMenu={e => { if (held.current) e.preventDefault(); }}
      onKeyDown={e => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        clearTimeout(timer.current);
        setOpen(true);
        requestAnimationFrame(() => panel.current?.querySelector('button')?.focus({ preventScroll: true }));
      }}
      onClick={e => {
        if (held.current && e.detail) { held.current = false; e.preventDefault(); return; }
        close();
        button.onClick?.(e);
      }} />
    {open && <span ref={panel} popover="manual" role="group" aria-label={label + '相近色'} data-canvas-overlay
      className="tool-popover fixed inset-auto z-50 m-0 grid w-max grid-cols-4 min-[300px]:grid-cols-8 gap-1.5 overflow-visible p-1.5 after:absolute after:inset-x-0 after:h-1.5 data-[side=above]:after:top-full data-[side=below]:after:bottom-full"
      onPointerEnter={() => clearTimeout(timer.current)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
        const pos = buttons.indexOf(e.target as HTMLButtonElement);
        buttons[(pos + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }}
      onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.preventDefault()}
      onDoubleClick={e => e.stopPropagation()}>
      {tones.map((tone, i) => <button key={tone} type="button" aria-label={label + ' · ' + (i + 1)}
        aria-pressed={selected?.toLowerCase() === tone.toLowerCase()}
        className="relative size-7 cursor-pointer overflow-hidden rounded-md border border-(--border-card-hover) hover:outline-2 hover:outline-(--text-muted) aria-pressed:outline-2 aria-pressed:outline-(--accent-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
        style={{ backgroundColor: paper ? paper(tone) : preview ? preview(tone) : tone }}
        onClick={e => {
          e.stopPropagation();
          if (!e.detail) trigger.current?.focus({ preventScroll: true });
          onShade(tone);
          close();
        }}>
        {paper && <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: tone }} />}
      </button>)}
    </span>}
  </span>;
}
