import { ContextMenu } from '../canvas/ContextMenu';
import { createConnectedCard } from '../../lib/cardCommands';
import { lineClipPath } from '../../lib/lineClip';
import { useConnection } from './useConnection';
import { isHex } from '../../lib/shades';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { screenToWorld, type Point, type Rect } from '../../lib/geometry';
import { buildLinePath, computeEdgeAnchors, facingSides, nearestAnchor, routeConnector, resolveAnchorCardId } from '../../lib/lineRouting';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { CardId } from '../../types/workspace';
import { LineItem, SelectedLine } from './LineItem';
import { LINE_COLOR_PRESETS, resolveLineColor, resolveLineMarkers } from './LineToolbar';

function ArrowMarker({ id, color }: { id: string; color: string }) {
  return (
    <marker id={id} markerUnits="userSpaceOnUse" markerWidth={8} markerHeight={6}
      refX={8} refY={3} orient="auto-start-reverse" viewBox="0 0 8 6">
      <path d="M 0 0 L 8 3 L 0 6 Z" fill={color} />
    </marker>
  );
}

/** Mount directly inside DotGridCanvas's transformed world layer, alongside the cards. */
export function LinesLayer() {
  const svg = useRef<SVGSVGElement>(null);
  const markerId = useId();
  const activeBoardId = useWorkspaceStore(state => state.activeBoardId);
  const viewport = useWorkspaceStore(state => state.boards[state.activeBoardId]?.viewport);
  const cards = useWorkspaceStore(state => state.cards);
  const lines = useWorkspaceStore(state => state.lines);
  const selected = useWorkspaceStore(state => state.selectedLineId);
  const source = useWorkspaceStore(state => state.connectingFromCardId);
  const layoutVersion = useWorkspaceStore(state => state.layoutVersion);
  const boardLines = useMemo(() => Object.values(lines).filter(line => line.boardId === activeBoardId), [lines, activeBoardId]);
  const zIndex = useMemo(() => Object.values(cards).reduce((z, card) =>
    card.boardId === activeBoardId ? Math.max(z, card.zIndex + 1) : z, 1), [cards, activeBoardId]);
  const [rects, setRects] = useState(new Map<CardId, Rect>());
  const [clip, setClip] = useState('');
  const { cursor, menu, close } = useConnection(svg, activeBoardId, source, rects);
  const refresh = useRef<(() => void) | null>(null);
  const canvasOrigin = useRef<Point>({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const world = svg.current?.parentElement;
    const canvas = world?.closest<HTMLElement>('[data-canvas-root="true"]');
    if (!world || !canvas || !viewport || (!boardLines.length && source === null)) return;

    const elements = world.querySelectorAll<HTMLElement>('[data-card-id]');
    const measure = () => {
      const origin = canvas.getBoundingClientRect();
      canvasOrigin.current = { x: origin.left, y: origin.top };
      const faces: Rect[] = [];
      const next = new Map<CardId, Rect>();
      for (const element of elements) {
        const id = element.dataset.cardId!;
        if (next.has(id)) continue;
        const r = element.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const point = screenToWorld(r.left - origin.left, r.top - origin.top, viewport);
        const rect = { ...point, width: r.width / viewport.zoom, height: r.height / viewport.zoom };
        next.set(id, rect);
        // The gutters of an expanded column must still carry lines to its children.
        const header = element.dataset.collapsed === 'false' ? element.querySelector('header') : null;
        faces.push(header ? { ...rect, height: (header.getBoundingClientRect().bottom - r.top) / viewport.zoom } : rect);
      }
      setRects(next);
      setClip(lineClipPath({ ...screenToWorld(0, 0, viewport),
        width: origin.width / viewport.zoom, height: origin.height / viewport.zoom }, faces));
    };
    refresh.current = measure;
    const observer = new ResizeObserver(measure);
    observer.observe(world);
    observer.observe(canvas);
    // A sibling resizing above an endpoint in a flex column also moves that endpoint.
    elements.forEach(element => observer.observe(element));
    return () => { refresh.current = null; observer.disconnect(); };
  }, [activeBoardId, boardLines, cards, source, viewport]);

  useLayoutEffect(() => { refresh.current?.(); }, [activeBoardId, boardLines, cards, layoutVersion, source, viewport]);

  const routed = boardLines.flatMap(line => {
    const from = rects.get(resolveAnchorCardId(line.fromCardId, cards));
    const to = rects.get(resolveAnchorCardId(line.toCardId, cards));
    if (!from || !to) return [];
    const { start, end } = routeConnector(line, cards, from, to);
    return [{ line, from, to, start, end }];
  });
  const world = svg.current?.parentElement;
  const current = source === null && world && viewport ? routed.find(item => item.line.id === selected) : undefined;
  const clipPath = `url(#${markerId}-faces)`;
  let preview: string | undefined;
  const target = cursor?.target && cursor.target !== source ? rects.get(cursor.target) : undefined;
  const from = source === null ? undefined : rects.get(resolveAnchorCardId(source, cards));
  if (from && cursor && viewport) {
    const pointer = screenToWorld(cursor.x - canvasOrigin.current.x, cursor.y - canvasOrigin.current.y, viewport);
    const anchor = cursor.dragging && target ? nearestAnchor(target, pointer, facingSides(target, from)) : undefined;
    const { start, end } = computeEdgeAnchors(from, target ?? { ...pointer, width: 0, height: 0 }, undefined, anchor);
    preview = buildLinePath(start, end, 'straight').d;
  }
  return (
    <>
      <svg ref={svg} width={1} height={1} aria-label="连线"
        className={source !== null ? '[&_*]:pointer-events-none!' : undefined}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex }}>
        <defs>
          <clipPath id={`${markerId}-faces`}><path d={clip} /></clipPath>
          {LINE_COLOR_PRESETS.map(preset => (
            <ArrowMarker key={preset.id} id={`${markerId}-${preset.id}`} color={resolveLineColor(preset.id)} />
          ))}
          {Array.from(new Set(routed.map(({ line }) => line.color).filter(isHex)), color =>
            <ArrowMarker key={color} id={`${markerId}-${color.slice(1)}`} color={color} />)}
        </defs>
        <g clipPath={clipPath}>
          {routed.filter(item => item !== current).map(({ line, start, end }) => (
            <LineItem key={line.id} line={line} path={buildLinePath(start, end, line.style, line.curveOffset)} selected={line.id === selected}
              markerId={markerId} />
          ))}
        </g>
        {current && world && viewport && (
          <SelectedLine key={current.line.id} {...current} world={world} markerId={markerId} clipPath={clipPath} rects={rects}
            zoom={viewport.zoom} zIndex={zIndex + 1} />
        )}
        {target && viewport && <rect {...target} rx={3} fill="none"
          stroke="var(--accent-primary)" strokeWidth={1.5 / viewport.zoom} />}
        {preview && <path clipPath={clipPath} d={preview} fill="none" stroke="var(--accent-primary)" strokeWidth={1.5}
          strokeDasharray="5 3" markerEnd={resolveLineMarkers({ color: 'blue', endMarker: 'arrow' }, markerId).markerEnd} />}
      </svg>
      {menu && source && from && <ContextMenu request={menu} onClose={close}
        onConnect={type => createConnectedCard(type, source, from, menu.world)} />}
    </>
  );
}
