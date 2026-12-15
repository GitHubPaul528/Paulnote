import { useEffect, useMemo, useState, type PointerEvent } from 'react';
import { Map as MapIcon, Minus } from 'lucide-react';
import type { CanvasRef } from '../../hooks/useCanvasViewport';
import { screenToWorld, worldToScreen, type Rect } from '../../lib/geometry';
import { computeContentBounds, type CardRect } from '../../lib/layout';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { Card } from '../../types/workspace';

const width = 180;
const height = 120;

export function computeMinimapTransform(bounds: ReturnType<typeof computeContentBounds>, view: Rect,
  mapWidth: number, mapHeight: number) {
  const left = Math.min(bounds?.minX ?? view.x, view.x);
  const top = Math.min(bounds?.minY ?? view.y, view.y);
  const right = Math.max(bounds?.maxX ?? view.x, view.x + view.width);
  const bottom = Math.max(bounds?.maxY ?? view.y, view.y + view.height);
  const padding = Math.min(6, mapWidth / 4, mapHeight / 4);
  const zoom = Math.min((mapWidth - 2 * padding) / Math.max(1, right - left),
    (mapHeight - 2 * padding) / Math.max(1, bottom - top));
  return { zoom, x: mapWidth / 2 - (left + right) * zoom / 2, y: mapHeight / 2 - (top + bottom) * zoom / 2 };
}

interface Props {
  canvasRef: CanvasRef;
  freeCards: Card[];
  measure: (cards: Card[]) => CardRect[];
}

function MapSurface({ canvasRef, freeCards, measure }: Props) {
  const active = useWorkspaceStore(s => s.activeBoardId);
  const viewport = useWorkspaceStore(s => s.boards[active].viewport);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [rects, setRects] = useState<CardRect[]>([]);
  useEffect(() => {
    const root = canvasRef.current;
    if (!root) return;
    function refresh() {
      if (!root) return;
      setSize({ width: root.clientWidth, height: root.clientHeight });
      setRects(measure(freeCards));
    }
    const observer = new ResizeObserver(refresh);
    observer.observe(root);
    for (const element of root.querySelectorAll('[data-canvas-world] > [data-card-id]')) observer.observe(element);
    refresh();
    return () => observer.disconnect();
  }, [canvasRef, freeCards, measure]);

  const bounds = useMemo(() => computeContentBounds(rects), [rects]);
  const view = { ...screenToWorld(0, 0, viewport), width: size.width / viewport.zoom, height: size.height / viewport.zoom };
  const fitted = computeMinimapTransform(bounds, view, width, height);
  // Keep the map scale fixed for the duration of a drag, even when the viewport leaves the content bounds.
  const [gesture, setGesture] = useState<{
    id: number; transform: typeof fitted; startX: number; startY: number; offsetX: number; offsetY: number;
  } | null>(null);
  const transform = gesture?.transform ?? fitted;
  function project(rect: Rect) {
    return { ...worldToScreen(rect.x, rect.y, transform), width: rect.width * transform.zoom, height: rect.height * transform.zoom };
  }
  function worldPoint(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return screenToWorld((event.clientX - box.left) * width / box.width, (event.clientY - box.top) * height / box.height, transform);
  }
  function center(x: number, y: number) {
    useWorkspaceStore.getState().setViewport(active, { ...viewport,
      x: size.width / 2 - x * viewport.zoom, y: size.height / 2 - y * viewport.zoom });
  }
  function pan(event: PointerEvent<SVGSVGElement>, finish: boolean) {
    if (event.pointerId !== gesture?.id) return;
    const point = worldPoint(event);
    const click = finish && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 2;
    center(point.x + (click ? 0 : gesture.offsetX), point.y + (click ? 0 : gesture.offsetY));
    if (finish) setGesture(null);
  }
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}
    role="img" aria-label="地图" className="block cursor-crosshair touch-none"
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || gesture || !size.width) return;
      const point = worldPoint(event);
      const inside = point.x >= view.x && point.x <= view.x + view.width && point.y >= view.y && point.y <= view.y + view.height;
      event.currentTarget.setPointerCapture(event.pointerId);
      setGesture({ id: event.pointerId, transform, startX: event.clientX, startY: event.clientY,
        offsetX: inside ? view.x + view.width / 2 - point.x : 0, offsetY: inside ? view.y + view.height / 2 - point.y : 0 });
      if (!inside) center(point.x, point.y);
    }}
    onPointerMove={event => pan(event, false)} onPointerUp={event => pan(event, true)}
    onLostPointerCapture={event => { if (event.pointerId === gesture?.id) setGesture(null); }}>
    {rects.map(rect => <rect key={rect.id} {...project(rect)} fill="var(--bg-card)" stroke="var(--border-card-hover)" />)}
    <rect {...project(view)} fill="var(--accent-primary-soft)" stroke="var(--accent-primary)" strokeWidth={1.5} />
  </svg>;
}

export function Minimap(props: Props) {
  const active = useWorkspaceStore(s => s.activeBoardId);
  const [expanded, setExpanded] = useState(true);
  const button = 'flex items-center justify-center gap-1 rounded-(--radius-control) bg-(--bg-chrome) text-meta text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)';
  return <div data-minimap className={'absolute right-4 bottom-4 z-10 rounded-(--radius-control) shadow-(--shadow-card) ' +
    (expanded ? 'overflow-hidden bg-(--bg-canvas) max-[720px]:bottom-24' : 'max-[320px]:bottom-24')}>
    {expanded && <MapSurface key={active} {...props} />}
    <button type="button" aria-expanded={expanded} aria-label={expanded ? '收起地图' : '展开地图'}
      title={expanded ? '收起地图' : '展开地图'} onClick={() => setExpanded(!expanded)}
      className={button + (expanded ? ' absolute top-1 right-1 size-5' : ' h-7 px-2')}>
      {expanded ? <Minus size={14} /> : <><MapIcon size={13} />地图</>}
    </button>
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-(--radius-control) border border-(--border-chrome)" />
  </div>;
}
