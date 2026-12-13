import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2, Grid2X2, Kanban, Waypoints } from 'lucide-react';
import { applyBoardTemplate, BOARD_TEMPLATES, layoutStyle } from '../../lib/boardTemplates';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { highlights, textColors } from '../../lib/textPalette';
import { accentValue, cardSurface } from '../cards/cardColors';
import type { BoardId } from '../../types/workspace';

const icons = { comparison: Columns2, kanban: Kanban, matrix: Grid2X2, map: Waypoints };
type Template = (typeof BOARD_TEMPLATES)[number];

function Miniature({ layout }: { layout: Template }) {
  const w = layout.columns ? 272 : 232;
  const h = layout.columns ? 186 : 92;
  const width = Math.max(...layout.slots.map(s => s.x + w));
  const height = Math.max(...layout.slots.map(s => s.y + h));
  return <svg aria-hidden="true" className="dot-grid h-24 w-full rounded-lg" viewBox={[-50, -40, width + 100, height + 80].join(' ')}>
    {layout.edges.map(([a,b]) => <line key={b} x1={layout.slots[a].x + w/2} y1={layout.slots[a].y + h/2}
      x2={layout.slots[b].x + w/2} y2={layout.slots[b].y + h/2} stroke="var(--accent-primary)" strokeWidth="5" />)}
    {layout.slots.map(({ title, tint, x, y }) => {
      const { strip, inset, textStyle: { color, hl } } = layoutStyle(layout.id, tint);
      const ink = hl ? 'var(--hl-' + hl + '-fg)' : 'var(' + textColors[color ?? 'default'] + ')';
      return <g key={title} transform={'translate(' + x + ' ' + y + ')'}>
        <rect width={w} height={h} rx="16" fill={cardSurface(tint)} stroke="var(--border-card)" strokeWidth="4"/>
        <rect x="4" width={w - 8} height="9" rx="4" fill={accentValue(strip)}/>
        {hl && <rect x="11" y="13" width={w - 22} height="60" rx="8" fill={'var(' + highlights[hl] + ')'}/>}
        <text x={w / 2} y={layout.columns ? 66 : 62} textAnchor="middle" fontWeight="700"
          fontSize={layout.id === 'matrix' ? 40 : 49} fill={ink}>{title}</text>
        {layout.columns && <rect x="22" y="92" width={w - 44} height="64" rx="10" fill={cardSurface(inset)}/>}
      </g>;
    })}
  </svg>;
}

export function BoardTemplateStrip({ boardId }: { boardId: BoardId }) {
  const [tip, setTip] = useState<{ layout: Template; left: number; bottom: number }>();
  const timer = useRef<number | undefined>(undefined);
  function insert(layout: Template, button: HTMLElement) {
    hide();
    const canvas = button.closest<HTMLElement>('[data-canvas-root]');
    if (!canvas) return;
    const heights = new Map<string, number>();
    const zoom = useWorkspaceStore.getState().boards[boardId].viewport.zoom;
    for (const el of canvas.querySelectorAll<HTMLElement>('[data-canvas-world] > [data-card-id]')) {
      heights.set(el.dataset.cardId!, el.getBoundingClientRect().height / zoom);
    }
    applyBoardTemplate(boardId, layout.id, useWorkspaceStore, { heights, height: canvas.clientHeight });
  }
  function hide() {
    window.clearTimeout(timer.current);
    setTip(undefined);
  }
  function show(layout: Template, anchor: HTMLElement) {
    hide();
    timer.current = window.setTimeout(() => {
      const r = anchor.getBoundingClientRect();
      setTip({ layout, left: Math.max(8, Math.min(innerWidth - 216, r.left + r.width/2 - 104)), bottom: innerHeight - r.top + 12 });
    }, 180);
  }
  useEffect(() => {
    window.addEventListener('resize', hide);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('resize', hide);
    };
  }, []);
  return <div role="group" aria-label="快捷布局" className="mx-0.5 flex shrink-0 gap-0.5 border-x border-(--border-chrome) px-1">
    {BOARD_TEMPLATES.map(layout => {
      const Icon = icons[layout.id];
      return <button type="button" key={layout.id} aria-label={layout.title}
        className="tool-choice grid size-7 cursor-pointer place-items-center rounded-(--radius-control) text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)"
        onMouseEnter={e => show(layout, e.currentTarget)} onMouseLeave={hide}
        onFocus={e => show(layout, e.currentTarget)} onBlur={hide}
        onKeyDown={e => { if (e.key === 'Escape') hide(); }}
        onClick={e => insert(layout, e.currentTarget)}>
        <Icon size={16} aria-hidden="true"/>
      </button>;
    })}
    {tip && createPortal(<div role="tooltip" style={{ left: tip.left, bottom: tip.bottom }}
      className="pointer-events-none fixed z-50 w-52 rounded-xl border border-(--border-chrome) bg-(--bg-chrome) p-2 text-center text-ui shadow-(--shadow-dialog)">
      <Miniature layout={tip.layout}/><div className="pt-2 pb-0.5 font-medium">{tip.layout.title}</div>
    </div>, document.body)}
  </div>;
}
