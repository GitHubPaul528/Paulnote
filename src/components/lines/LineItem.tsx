import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Point, Rect } from '../../lib/geometry';
import { buildLinePath, computeCurveOffsetFromPoint, computeEdgeAnchors, defaultCurveOffset, facingSides, nearestAnchor, resolveAnchorCardId, routeConnector } from '../../lib/lineRouting';
import { lineDasharray, LineToolbar, resolveLineColor, resolveLineMarkers, resolveLineStrokeWidth } from './LineToolbar';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ConnectorLine } from '../../types/workspace';

interface LineItemProps {
  line: ConnectorLine;
  path: { d: string; midpoint: Point };
  selected: boolean;
  markerId: string;
}

export function LineItem({ line, path, selected, markerId }: LineItemProps) {
  const selectLine = useWorkspaceStore(state => state.selectLine);
  const markers = resolveLineMarkers(line, markerId);
  return (
    <g data-line-id={line.id}
      onPointerDown={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); selectLine(line.id); }}>
      <path d={path.d} fill="none" stroke={resolveLineColor(line.color)} strokeWidth={resolveLineStrokeWidth(line.strokeWidth)}
        strokeDasharray={lineDasharray(line.dashed)} markerStart={markers.markerStart} markerEnd={markers.markerEnd} />
      <path d={path.d} fill="none" stroke="transparent" strokeWidth={14}
        vectorEffect="non-scaling-stroke" pointerEvents="stroke" cursor="pointer"
        role="button" tabIndex={0} aria-label={line.label || '连线'} aria-pressed={selected}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            selectLine(line.id);
          }
        }} />
      {line.label && (
        <foreignObject x={path.midpoint.x - 96} y={path.midpoint.y - 13} width={192} height={26}>
          <div className="flex h-full items-center justify-center">
            <span className="pointer-events-auto cursor-pointer truncate rounded-full border border-(--border-card) bg-(--bg-card) px-2 text-meta text-(--text-secondary)"
              title={line.label}>{line.label}</span>
          </div>
        </foreignObject>
      )}
    </g>
  );
}

type Handle = 'start' | 'end' | 'midpoint';
type HandleEvent = PointerEvent<SVGGElement>;

interface SelectedLineProps {
  line: ConnectorLine;
  from: Rect;
  to: Rect;
  start: Point;
  end: Point;
  world: HTMLElement;
  markerId: string;
  zoom: number;
  zIndex: number;
  rects: Map<string, Rect>;
  clipPath: string;
}

export function SelectedLine({ line, from, to, start, end, world, markerId, zoom, zIndex, rects, clipPath }: SelectedLineProps) {
  const updateLine = useWorkspaceStore(state => state.updateLine);
  const gesture = useRef<{ handle: Handle; pointerId: number; down: Point } | null>(null);
  const frame = useRef<number | null>(null);
  const latest = useRef<Point | null>(null);
  const [target, setTarget] = useState<ReturnType<typeof findTarget>>(undefined);
  const [active, setActive] = useState<Handle | null>(null);
  const [point, setPoint] = useState<Point | null>(null);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  function worldPoint(event: HandleEvent) {
    const origin = world.getBoundingClientRect();
    return { x: (event.clientX - origin.left) / zoom, y: (event.clientY - origin.top) / zoom };
  }

  function findTarget(pointer: Point, handle: Handle) {
    if (handle === 'midpoint') return;
    const origin = world.getBoundingClientRect();
    const x = origin.left + pointer.x * zoom;
    const y = origin.top + pointer.y * zoom;
    const cards = useWorkspaceStore.getState().cards;
    const other = handle === 'start' ? line.toCardId : line.fromCardId;
    const current = handle === 'start' ? line.fromCardId : line.toCardId;
    const hit = document.elementsFromPoint(x, y).find(el => !el.closest('svg[aria-label="连线"]'));
    if (!hit || !world.contains(hit)) return;
    let id = hit.closest<HTMLElement>('[data-card-id]')?.dataset.cardId;
    if (id === resolveAnchorCardId(other, cards)) return;
    // Keep the edge magnetic just outside its painted boundary, even when zoomed out.
    if (!id || cards[id]?.type === 'column') {
      const column = id;
      let distance = 9 / zoom;
      for (const [candidate, r] of rects) {
        if (column && cards[candidate]?.columnId !== column) continue;
        if (candidate === resolveAnchorCardId(other, cards)) continue;
        const gap = Math.hypot(Math.max(0, r.x - pointer.x, pointer.x - r.x - r.width),
          Math.max(0, r.y - pointer.y, pointer.y - r.y - r.height));
        if (gap < distance) { distance = gap; id = candidate; }
      }
    }
    if (!id || (id !== current && id === resolveAnchorCardId(current, cards))) return;
    const rect = rects.get(id);
    if (!rect) return;
    const sides = facingSides(rect, handle === 'start' ? to : from);
    return { id, rect, anchor: nearestAnchor(rect, pointer, sides) };
  }

  function begin(event: HandleEvent, handle: Handle) {
    if (event.button !== 0 || gesture.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { handle, pointerId: event.pointerId, down: { x: event.clientX, y: event.clientY } };
    setActive(handle);
  }

  function move(event: HandleEvent) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    latest.current = worldPoint(event);
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (latest.current && gesture.current) {
        setPoint(latest.current);
        setTarget(findTarget(latest.current, gesture.current.handle));
      }
    });
  }

  function reset(event: HandleEvent) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    gesture.current = null;
    setActive(null);
    setPoint(null);
    setTarget(undefined);
  }

  function finish(event: HandleEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    reset(event);
    if (Math.hypot(drag.down.x - event.clientX, drag.down.y - event.clientY) < 2) return;
    if (drag.handle === 'midpoint') {
      const bend = computeCurveOffsetFromPoint(start, end, worldPoint(event));
      if (bend.style !== line.style || bend.curveOffset !== line.curveOffset) {
        updateLine(line.id, bend);
      }
      return;
    }
    // Pointerup may arrive before the last scheduled preview frame.
    const drop = findTarget(worldPoint(event), drag.handle);
    if (!drop) return;
    const old = drag.handle === 'start' ? line.startAnchor : line.endAnchor;
    const sameCard = drop.id === (drag.handle === 'start' ? line.fromCardId : line.toCardId);
    if (sameCard && old?.side === drop.anchor.side && old.ratio === drop.anchor.ratio) return;
    updateLine(line.id, drag.handle === 'start'
      ? { fromCardId: drop.id, startAnchor: drop.anchor }
      : { toCardId: drop.id, endAnchor: drop.anchor });
  }

  let anchors = { start, end };
  let bend = { style: line.style, curveOffset: line.curveOffset };
  if (point && active === 'midpoint') {
    bend = computeCurveOffsetFromPoint(start, end, point);
  } else if (point && (active === 'start' || active === 'end')) {
    const movingStart = active === 'start';
    const rect = target?.rect ?? { ...point, width: 0, height: 0 };
    if (target) {
      const preview = movingStart
        ? { ...line, fromCardId: target.id, startAnchor: target.anchor }
        : { ...line, toCardId: target.id, endAnchor: target.anchor };
      anchors = routeConnector(preview, useWorkspaceStore.getState().cards,
        movingStart ? rect : from, movingStart ? to : rect);
    } else {
      anchors = movingStart ? computeEdgeAnchors(rect, to, undefined, line.endAnchor)
        : computeEdgeAnchors(from, rect, line.startAnchor);
    }
  }
  const path = buildLinePath(anchors.start, anchors.end, bend.style, bend.curveOffset);
  function handle(name: Handle, at: Point) {
    const midpoint = name === 'midpoint';
    return (
      <g data-line-handle={name} cursor={active === name ? 'grabbing' : 'grab'}
        pointerEvents="all" onPointerDown={event => begin(event, name)}>
        <title>{midpoint ? '弯曲连线' : name === 'start' ? '重连起点' : '重连终点'}</title>
        <circle cx={at.x} cy={at.y} r={10 / zoom} fill="transparent" />
        <circle cx={at.x} cy={at.y} r={(active === name ? 6 : 5) / zoom}
          fill={midpoint ? 'var(--bg-card)' : 'var(--accent-primary)'}
          stroke={midpoint ? 'var(--accent-primary)' : 'var(--bg-card)'} strokeWidth={1.5 / zoom} />
      </g>
    );
  }
  return (
    <>
      <g clipPath={clipPath}><LineItem line={line} path={path} selected markerId={markerId} /></g>
      <g data-canvas-overlay onPointerMove={move} onPointerUp={finish} onPointerCancel={reset}
        onLostPointerCapture={reset} onClick={event => event.stopPropagation()}>
        {target && <rect data-line-target {...target.rect} rx={3} pointerEvents="none" fill="none"
          stroke="var(--accent-primary)" strokeWidth={1.5 / zoom} />}
        {handle('midpoint', path.midpoint)}
        {handle('start', anchors.start)}
        {handle('end', anchors.end)}
      </g>
      {!active && createPortal(
        <LineToolbar line={line} midpoint={path.midpoint} start={start} end={end} zoom={zoom} zIndex={zIndex}
          offset={line.curveOffset ?? defaultCurveOffset(start, end)} />, world)}
    </>
  );
}
