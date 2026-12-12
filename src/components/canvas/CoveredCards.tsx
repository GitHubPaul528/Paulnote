import { ArrowUpToLine, Layers } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { worldToScreen } from '../../lib/geometry';
import type { coveredCards } from '../../lib/layout';
import { cardFields } from '../../lib/workspaceSearch';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { cardTypeLabel } from '../chrome/uiCopy';

interface Props {
  canvasRef: CanvasRef;
  groups: ReturnType<typeof coveredCards>;
  openId: string | null;
  setOpenId: (id: string | null) => void;
}

function LayerList({ canvasRef, ids, close }: { canvasRef: CanvasRef; ids: string[]; close: () => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const cards = useWorkspaceStore(s => s.cards);
  const boards = useWorkspaceStore(s => s.boards);
  useLayoutEffect(() => {
    if (!preview) return;
    const node = canvasRef.current?.querySelector<HTMLElement>(
      '[data-canvas-world] > [data-card-id="' + CSS.escape(preview) + '"]');
    if (!node) return;
    node.dataset.layerPreview = 'true';
    return () => { delete node.dataset.layerPreview; };
  }, [canvasRef, preview]);

  return <div role="group" aria-label="被遮挡的卡片" className="grid gap-0.5">
    {ids.map(id => {
      const card = cards[id];
      if (!card) return null;
      const name = card.type === 'board' ? boards[card.targetBoardId]?.title :
        cardFields(card).find(text => text?.trim())?.trim().replace(/\s+/g, ' ');
      const type = cardTypeLabel[card.type];
      return <button key={id} type="button" title={name || type}
        className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2 rounded-sm px-2 text-left text-ui text-(--text-primary) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
        onPointerEnter={() => setPreview(id)} onPointerLeave={() => setPreview(null)}
        onFocus={() => setPreview(id)} onBlur={() => setPreview(null)}
        onClick={() => {
          const state = useWorkspaceStore.getState();
          state.bringToFront(id);
          state.selectCards([id]);
          close();
          canvasRef.current?.focus({ preventScroll: true });
        }}>
        <span className="shrink-0 text-meta text-(--text-muted)">{type}</span>
        <span className="min-w-0 flex-1 truncate">{name || '未命名'}</span>
        <span className="flex shrink-0 items-center gap-1 text-meta text-(--text-secondary)"><ArrowUpToLine size={12} />置顶</span>
      </button>;
    })}
  </div>;
}

export function CoveredCards({ canvasRef, groups, openId, setOpenId }: Props) {
  const viewport = useWorkspaceStore(s => s.boards[s.activeBoardId].viewport);
  const active = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => setSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    measure();
    return () => observer.disconnect();
  }, [canvasRef]);

  useLayoutEffect(() => {
    if (!openId) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !active.current?.contains(event.target)) setOpenId(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      active.current?.querySelector('button')?.focus({ preventScroll: true });
      setOpenId(null);
    }
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [openId, setOpenId]);

  if (!size.width) return null;
  return <>{[...groups].map(([id, { cover, ids }]) => {
    const { x, y } = worldToScreen(cover.x, cover.y, viewport);
    const right = x + cover.width * viewport.zoom;
    const open = id === openId;
    if (right < 0 || x > size.width || y > size.height || y + cover.height * viewport.zoom < 0) return null;
    // Use screen pixels so the control stays usable at every canvas zoom.
    const left = Math.max(6, Math.min(right + 5, size.width - 100));
    const top = Math.max(6, Math.min(y, size.height - 36));
    const menuWidth = Math.min(256, size.width - 12);
    const menuLeft = Math.max(6, Math.min(left, size.width - menuWidth - 6));
    const above = top > size.height / 2;
    return <div key={id} ref={open ? active : undefined} data-cover-id={id}
      className={'absolute ' + (open ? 'z-40' : 'z-20')} style={{ left, top }}
      onBlur={event => {
        if (open && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenId(null);
      }}>
      <button type="button" aria-expanded={open}
        className="flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) px-2 text-meta text-(--text-secondary) tabular-nums shadow-(--shadow-card) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
        onClick={() => setOpenId(open ? null : id)}>
        <Layers size={14} aria-hidden="true" />下方 {ids.length} 张
      </button>
      {open && <div className="absolute overflow-y-auto rounded-(--radius-control) border border-(--border-chrome) bg-(--bg-chrome) p-1 shadow-(--shadow-popover)"
        style={{ left: menuLeft - left, width: menuWidth, ...(above ? { bottom: 32 } : { top: 32 }),
          maxHeight: Math.min(300, above ? top - 10 : size.height - top - 40) }}>
        <LayerList canvasRef={canvasRef} ids={ids} close={() => setOpenId(null)} />
      </div>}
    </div>;
  })}</>;
}
