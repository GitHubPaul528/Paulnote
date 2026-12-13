import { isHex } from '../../lib/shades';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { screenToWorld, type Point, type Rect } from '../../lib/geometry';
import { buildLinePath, computeEdgeAnchors, routeConnector, resolveAnchorCardId } from '../../lib/lineRouting';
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
  const [cursor, setCursor] = useState<Point | null>(null);
  const canvasOrigin = useRef<Point>({ x: 0, y: 0 });

  useLayoutEffect(() => {
    const world = svg.current?.parentElement;
    const canvas = world?.closest<HTMLElement>('[data-canvas-root="true"]');
    if (!world || !canvas || !viewport || (!boardLines.length && source === null)) return;

    const needed = new Set<CardId>();
    for (const line of boardLines) {
      needed.add(resolveAnchorCardId(line.fromCardId, cards));
      needed.add(resolveAnchorCardId(line.toCardId, cards));
    }
    if (source !== null) needed.add(resolveAnchorCardId(source, cards));
    const elements = world.querySelectorAll<HTMLElement>('[data-card-id]');
    const measure = () => {
      const origin = canvas.getBoundingClientRect();
      canvasOrigin.current = { x: origin.left, y: origin.top };
      const next = new Map<CardId, Rect>();
      for (const element of elements) {
        const id = element.dataset.cardId!;
        if (!needed.has(id) || next.has(id)) continue;
        const r = element.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const point = screenToWorld(r.left - origin.left, r.top - origin.top, viewport);
        next.set(id, { ...point, width: r.width / viewport.zoom, height: r.height / viewport.zoom });
      }
      setRects(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(world);
    observer.observe(canvas);
    // A sibling resizing above an endpoint in a flex column also moves that endpoint.
    elements.forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [activeBoardId, boardLines, cards, layoutVersion, source, viewport]);

  useEffect(() => {
    const world = svg.current?.parentElement;
    const canvas = world?.closest<HTMLElement>('[data-canvas-root="true"]');
    setCursor(null);
    if (source === null || !canvas || !world) return;
    const inCanvas = (target: EventTarget | null) =>
      target instanceof Element && (target === canvas || world.contains(target));
    const move = (event: PointerEvent) => setCursor({ x: event.clientX, y: event.clientY });
    const down = (event: PointerEvent) => {
      if (event.button === 0 && inCanvas(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const click = (event: MouseEvent) => {
      if (!inCanvas(event.target) || !(event.target instanceof Element)) return;
      event.preventDefault();
      event.stopPropagation();
      const targetId = event.target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId;
      const store = useWorkspaceStore.getState();
      if (targetId === undefined) store.startConnecting(null);
      else if (targetId !== source) store.createLine(source, targetId);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useWorkspaceStore.getState().startConnecting(null);
    };
    canvas.addEventListener('pointermove', move, true);
    canvas.addEventListener('pointerdown', down, true);
    canvas.addEventListener('click', click, true);
    window.addEventListener('keydown', escape);
    return () => {
      canvas.removeEventListener('pointermove', move, true);
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('click', click, true);
      window.removeEventListener('keydown', escape);
    };
  }, [source, activeBoardId]);

  const routed = boardLines.flatMap(line => {
    const from = rects.get(resolveAnchorCardId(line.fromCardId, cards));
    const to = rects.get(resolveAnchorCardId(line.toCardId, cards));
    if (!from || !to) return [];
    const { start, end } = routeConnector(line, cards, from, to);
    return [{ line, from, to, start, end }];
  });
  const world = svg.current?.parentElement;
  const current = source === null && world && viewport ? routed.find(item => item.line.id === selected) : undefined;
  let preview: string | undefined;
  const from = source === null ? undefined : rects.get(resolveAnchorCardId(source, cards));
  if (from && cursor && viewport) {
    const end = screenToWorld(cursor.x - canvasOrigin.current.x, cursor.y - canvasOrigin.current.y, viewport);
    const { start } = computeEdgeAnchors(from, { ...end, width: 0, height: 0 });
    preview = buildLinePath(start, end, 'straight').d;
  }
  return (
    <>
      <svg ref={svg} width={1} height={1} aria-label="连线"
        className={source !== null ? '[&_*]:pointer-events-none!' : undefined}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none', zIndex }}>
        <defs>
          {LINE_COLOR_PRESETS.map(preset => (
            <ArrowMarker key={preset.id} id={`${markerId}-${preset.id}`} color={resolveLineColor(preset.id)} />
          ))}
          {Array.from(new Set(routed.map(({ line }) => line.color).filter(isHex)), color =>
            <ArrowMarker key={color} id={`${markerId}-${color.slice(1)}`} color={color} />)}
        </defs>
        {routed.filter(item => item !== current).map(({ line, start, end }) => (
          <LineItem key={line.id} line={line} path={buildLinePath(start, end, line.style, line.curveOffset)} selected={line.id === selected}
            markerId={markerId} />
        ))}
        {current && world && viewport && (
          <SelectedLine key={current.line.id} {...current} world={world} markerId={markerId}
            zoom={viewport.zoom} zIndex={zIndex + 1} />
        )}
        {preview && <path d={preview} fill="none" stroke="var(--accent-primary)" strokeWidth={1.5}
          strokeDasharray="5 3" markerEnd={resolveLineMarkers({ color: 'blue', endMarker: 'arrow' }, markerId).markerEnd} />}
      </svg>
    </>
  );
}
