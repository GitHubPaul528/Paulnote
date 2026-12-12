import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Point, Rect } from '../../lib/geometry';
import { buildLinePath, computeCurveOffsetFromPoint, computeEdgeAnchors, defaultCurveOffset } from '../../lib/lineRouting';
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

function center(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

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
}

export function SelectedLine({ line, from, to, start, end, world, markerId, zoom, zIndex }: SelectedLineProps) {
  const updateLine = useWorkspaceStore(state => state.updateLine);
  const gesture = useRef<{ handle: Handle; pointerId: number; down: Point } | null>(null);
  const frame = useRef<number | null>(null);
  const latest = useRef<Point | null>(null);
  const [active, setActive] = useState<Handle | null>(null);
  const [point, setPoint] = useState<Point | null>(null);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  function worldPoint(event: HandleEvent) {
    const origin = world.getBoundingClientRect();
    return { x: (event.clientX - origin.left) / zoom, y: (event.clientY - origin.top) / zoom };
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
      setPoint(latest.current);
    });
  }

  function reset(event: HandleEvent) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    gesture.current = null;
    setActive(null);
    setPoint(null);
  }

  function finish(event: HandleEvent) {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    reset(event);
    if (drag.down.x === event.clientX && drag.down.y === event.clientY) return;
    if (drag.handle === 'midpoint') {
      const bend = computeCurveOffsetFromPoint(start, end, worldPoint(event));
      if (bend.style !== line.style || bend.curveOffset !== line.curveOffset) {
        updateLine(line.id, bend);
      }
      return;
    }
    // Capture keeps events on the handle. Hit-test underneath the SVG at release.
    const svg = event.currentTarget.ownerSVGElement;
    const hit = document.elementsFromPoint(event.clientX, event.clientY).find(el => !svg?.contains(el));
    const id = hit && world.contains(hit) ? hit.closest<HTMLElement>('[data-card-id]')?.dataset.cardId : undefined;
    if (id && id !== line.fromCardId && id !== line.toCardId) {
      updateLine(line.id, drag.handle === 'start' ? { fromCardId: id } : { toCardId: id });
    }
  }

  let fromCenter = center(from);
  let toCenter = center(to);
  let anchors = { start, end };
  let bend = { style: line.style, curveOffset: line.curveOffset };
  if (point && active === 'midpoint') {
    bend = computeCurveOffsetFromPoint(start, end, point);
  } else if (point && (active === 'start' || active === 'end')) {
    const pointerRect = { ...point, width: 0, height: 0 };
    if (active === 'start') {
      fromCenter = point;
      anchors = computeEdgeAnchors(pointerRect, to);
    } else {
      toCenter = point;
      anchors = computeEdgeAnchors(from, pointerRect);
    }
    bend = { style: 'straight', curveOffset: 0 };
  }
  const path = buildLinePath(anchors.start, anchors.end, bend.style, bend.curveOffset);
  function handle(name: Handle, at: Point) {
    const midpoint = name === 'midpoint';
    return (
      <circle data-line-handle={name} cx={at.x} cy={at.y} r={midpoint ? 5 : 4.5}
        fill={midpoint ? 'var(--bg-card)' : 'var(--accent-primary)'}
        stroke={midpoint ? 'var(--accent-primary)' : undefined} strokeWidth={1.5}
        cursor={active === name ? 'grabbing' : 'grab'} pointerEvents="all"
        onPointerDown={event => begin(event, name)}>
        <title>{midpoint ? '弯曲连线' : name === 'start' ? '重连起点' : '重连终点'}</title>
      </circle>
    );
  }
  return (
    <>
      <LineItem line={line} path={path} selected markerId={markerId} />
      <g data-canvas-overlay onPointerMove={move} onPointerUp={finish} onPointerCancel={reset}
        onLostPointerCapture={reset} onClick={event => event.stopPropagation()}>
        <g stroke="var(--text-muted)" strokeDasharray="2 3" pointerEvents="none">
          <line x1={fromCenter.x} y1={fromCenter.y} x2={anchors.start.x} y2={anchors.start.y} />
          <line x1={toCenter.x} y1={toCenter.y} x2={anchors.end.x} y2={anchors.end.y} />
        </g>
        {handle('start', fromCenter)}
        {handle('end', toCenter)}
        {handle('midpoint', path.midpoint)}
      </g>
      {!active && createPortal(
        <LineToolbar line={line} midpoint={path.midpoint} zoom={zoom} zIndex={zIndex}
          offset={line.curveOffset ?? defaultCurveOffset(start, end)} />, world)}
    </>
  );
}
