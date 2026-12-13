import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { ScenePlan } from '../../lib/boardSnapshot';
import type { Card } from '../../types/workspace';
import { ColorCard, DocumentCard, HeadingCard, ImageCard, LinkCard, NoteCard, SketchCard, TableCard, TodoCard } from '../cards';
import { ColumnCard } from '../containers';

export function BoardScenePreview({ plan }: { plan: ScenePlan }) {
  const frame = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [box, setBox] = useState({ x: 0, y: 0, width: 0, height: 0, fit: 1 });
  const cards = useMemo(() => Object.fromEntries(plan.cards.map(c => [c.id, c])), [plan]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useLayoutEffect(() => {
    const sources = Object.fromEntries(plan.assets.map(a => [a.id, URL.createObjectURL(a.blob)]));
    setUrls(sources);
    return () => Object.values(sources).forEach(url => URL.revokeObjectURL(url));
  }, [plan]);

  useLayoutEffect(() => {
    const viewport = frame.current!;
    const nodes = [...world.current!.querySelectorAll<HTMLElement>(':scope > [data-card-id]')];
    if (!nodes.length) return;
    function measure() {
      const x = Math.min(...nodes.map(n => n.offsetLeft));
      const y = Math.min(...nodes.map(n => n.offsetTop));
      const width = Math.max(...nodes.map(n => n.offsetLeft + n.offsetWidth)) - x;
      const height = Math.max(...nodes.map(n => n.offsetTop + n.offsetHeight)) - y;
      const pad = viewport.clientWidth < 500 ? 28 : 80;
      const fit = Math.max(0.01, Math.min(1.2, (viewport.clientWidth - pad) / width, (viewport.clientHeight - pad) / height));
      setBox({ x, y, width, height, fit });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    nodes.forEach(n => observer.observe(n));
    measure();
    return () => observer.disconnect();
  }, [plan]);

  function render(card: Card): ReactNode {
    switch (card.type) {
      case 'column': return <ColumnCard key={card.id} column={card} previewCards={cards} renderChildCard={render} />;
      case 'image': return <ImageCard key={card.id} card={card} previewUrl={card.assetId ? urls[card.assetId] ?? '' : undefined} />;
      case 'note': return <NoteCard key={card.id} card={card} />;
      case 'table': return <TableCard key={card.id} card={card} />;
      case 'todo': return <TodoCard key={card.id} card={card} />;
      case 'color': return <ColorCard key={card.id} card={card} />;
      case 'heading': return <HeadingCard key={card.id} card={card} />;
      case 'document': return <DocumentCard key={card.id} card={card} />;
      case 'sketch': return <SketchCard key={card.id} card={card} />;
      case 'link': return <LinkCard key={card.id} card={card} />;
    }
  }
  const scale = box.fit * zoom;
  return <div className="relative min-h-0 flex-1 border-y border-(--border-chrome)">
    <div ref={frame} data-scene-preview role="region" aria-label="看板预览" tabIndex={0}
      className="dot-grid absolute inset-0 overflow-auto overscroll-contain">
      <div className="grid min-h-full min-w-full place-items-center overflow-clip" inert
        style={{ width: box.width * scale + 24, height: box.height * scale + 24 }}>
        <div className="relative" style={{ width: box.width * scale, height: box.height * scale }}>
          <div ref={world} className="absolute left-0 top-0 origin-top-left"
            style={{ transform: 'scale(' + scale + ') translate(' + -box.x + 'px,' + -box.y + 'px)' }}>
            {plan.cards.filter(c => !c.columnId).map(render)}
          </div>
        </div>
      </div>
    </div>
    <div className="tool-popover absolute right-3 bottom-3 flex p-0.5">
      <button className="dialog-close" aria-label="缩小预览" disabled={zoom <= 1} onClick={() => setZoom(zoom / 1.5)}><Minus size={15}/></button>
      <button className="dialog-close" aria-label="适应窗口" onClick={() => setZoom(1)}><Maximize size={14}/></button>
      <button className="dialog-close" aria-label="放大预览" disabled={zoom >= 5} onClick={() => setZoom(zoom * 1.5)}><Plus size={15}/></button>
    </div>
  </div>;
}
