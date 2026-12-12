import { ShadeButton } from '../cards/ShadeButton';
import { penShades } from '../../lib/shades';
import { initialInk } from '../../lib/palette';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eraser, MousePointer2, PencilLine, Redo2, Undo2 } from 'lucide-react';
import { canvasPoint, currentViewport, type CanvasRef } from '../../hooks/useCanvasViewport';
import { zoomAroundPoint } from '../../lib/geometry';
import {
  DRAW_COLORS, DRAW_WIDTHS, appendWorldPoint, eraseWorldStrokes, findWorldStrokeAt, translateWorldStroke, worldStrokeToSvgPath, worldStrokesToSketchCards, type WorldStroke,
} from '../../lib/canvasDraw';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';

type DrawTool = 'pen' | 'select' | 'eraser';
type Gesture = { id: number; tool: DrawTool; before: WorldStroke[]; selectedId?: string; startX?: number; startY?: number };
type Session = { strokes: WorldStroke[]; past: WorldStroke[][]; future: WorldStroke[][] };

const fallbackView = { x: 0, y: 0, zoom: 1 };
const chip = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-(--radius-control) px-3 text-ui text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-(--accent-primary) disabled:opacity-40 disabled:hover:bg-transparent motion-safe:transition-[background-color,color] motion-safe:duration-150';
const chipOn = ' bg-(--accent-primary-soft) text-(--accent-primary) hover:bg-(--accent-primary-soft) hover:text-(--accent-primary)';
const divider = <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-(--border-chrome)" />;

export function CanvasDrawOverlay({ canvasRef, onExit }: { canvasRef: CanvasRef; onExit: () => void }) {
  const viewport = useWorkspaceStore(s => s.boards[s.activeBoardId]?.viewport ?? fallbackView);
  const [session, setSession] = useState<Session>({ strokes: [], past: [], future: [] });
  const [draft, setDraft] = useState<WorldStroke | null>(null);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [color, setColor] = useState<string>(initialInk);
  const [widthPx, setWidthPx] = useState<number>(DRAW_WIDTHS[1].value);
  const [error, setError] = useState<string | null>(null);
  const veil = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const strokesRef = useRef(session.strokes);
  const draftRef = useRef(draft);
  strokesRef.current = session.strokes;
  draftRef.current = draft;
  const { strokes, past, future } = session;

  const setLive = useCallback((next: WorldStroke[]) => {
    strokesRef.current = next;
    setSession(current => ({ ...current, strokes: next }));
  }, []);

  const commit = useCallback((before: WorldStroke[], next: WorldStroke[]) => {
    if (before === next) return;
    strokesRef.current = next;
    setSession(current => ({ strokes: next, past: [...current.past, before], future: [] }));
  }, []);

  const undo = useCallback(() => {
    if (gesture.current) return;
    setSession(current => current.past.length ? {
      strokes: current.past[current.past.length - 1], past: current.past.slice(0, -1), future: [current.strokes, ...current.future],
    } : current);
  }, []);

  const redo = useCallback(() => {
    if (gesture.current) return;
    setSession(current => current.future.length ? {
      strokes: current.future[0], past: [...current.past, current.strokes], future: current.future.slice(1),
    } : current);
  }, []);

  function save() {
    const payloads = worldStrokesToSketchCards(strokesRef.current);
    if (!payloads.length) { onExit(); return; }
    try {
      const state = useWorkspaceStore.getState();
      const ids = payloads.map(payload => state.createCard('sketch', {
        x: payload.x, y: payload.y,
        initialData: { width: payload.width, minHeight: payload.minHeight, strokes: payload.strokes, transparent: true },
      }));
      state.selectCards(ids);
      onExit();
    } catch {
      setError('保存失败，请重试');
    }
  }

  // Escape exits; undo/redo shortcuts act on the drawing session instead of the workspace history.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      let handled = true;
      if (event.key === 'Escape') onExit();
      else if (mod && key === 'z') { if (event.shiftKey) redo(); else undo(); }
      else if (mod && key === 'y') redo();
      else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedId) {
          const next = strokesRef.current.filter(stroke => stroke.id !== selectedId);
          if (next.length !== strokesRef.current.length) commit(strokesRef.current, next);
          setSelectedId(null);
        }
      }
      else handled = false;
      if (!handled) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [commit, onExit, redo, selectedId, undo]);

  // Wheel still pans/zooms the board underneath so strokes can be placed anywhere.
  useEffect(() => {
    const el = veil.current;
    const root = canvasRef.current;
    if (!el || !root) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = root!.getBoundingClientRect();
      const view = currentViewport();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const state = useWorkspaceStore.getState();
      if (event.metaKey || event.ctrlKey) {
        const zoom = view.zoom * Math.exp(-event.deltaY * unit * 0.003);
        state.setViewport(state.activeBoardId, zoomAroundPoint(event.clientX - rect.left, event.clientY - rect.top, zoom, view));
      } else {
        state.setViewport(state.activeBoardId, { ...view, x: view.x - event.deltaX * unit, y: view.y - event.deltaY * unit });
      }
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [canvasRef]);

  function worldAt(event: ReactPointerEvent) {
    const root = canvasRef.current;
    return root ? canvasPoint(root, event.clientX, event.clientY) : null;
  }

  function eraseAt(point: { x: number; y: number }) {
    const zoom = currentViewport().zoom || 1;
    const next = eraseWorldStrokes(strokesRef.current, point.x, point.y, 6 / zoom);
    if (next !== strokesRef.current) setLive(next);
  }

  function begin(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.button !== 0 || gesture.current) return;
    const point = worldAt(event);
    if (!point) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setError(null);
    if (tool === 'select') {
      const zoom = currentViewport().zoom || 1;
      const hitId = findWorldStrokeAt(strokesRef.current, point.x, point.y, 6 / zoom);
      setSelectedId(hitId);
      if (hitId) gesture.current = { id: event.pointerId, tool, before: strokesRef.current, selectedId: hitId, startX: point.x, startY: point.y };
      return;
    }
    setSelectedId(null);
    gesture.current = { id: event.pointerId, tool, before: strokesRef.current };
    if (tool === 'eraser') { eraseAt(point); return; }
    const stroke: WorldStroke = { id: crypto.randomUUID(), color, widthPx, points: [point] };
    draftRef.current = stroke;
    setDraft(stroke);
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    const point = worldAt(event);
    if (!point) return;
    if (active.tool === 'select' && active.selectedId && active.startX !== undefined && active.startY !== undefined) {
      setLive(translateWorldStroke(active.before, active.selectedId, point.x - active.startX, point.y - active.startY));
      return;
    }
    if (active.tool === 'eraser') { eraseAt(point); return; }
    const current = draftRef.current;
    if (!current) return;
    const next = appendWorldPoint(current, point, 1 / (currentViewport().zoom || 1));
    if (next !== current) { draftRef.current = next; setDraft(next); }
  }

  function finish(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    gesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (active.tool === 'select' || active.tool === 'eraser') { commit(active.before, strokesRef.current); return; }
    const stroke = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (!stroke || cancelled) return;
    commit(active.before, [...active.before, stroke]);
  }

  function pickColor(nextColor: string) {
    setColor(nextColor);
    if (tool === 'select' && selectedId) {
      commit(strokesRef.current, strokesRef.current.map(stroke => stroke.id === selectedId ? { ...stroke, color: nextColor } : stroke));
      return;
    }
    setTool('pen');
  }

  function pickWidth(nextWidth: number) {
    setWidthPx(nextWidth);
    if (tool === 'select' && selectedId) {
      commit(strokesRef.current, strokesRef.current.map(stroke => stroke.id === selectedId ? { ...stroke, widthPx: nextWidth } : stroke));
      return;
    }
    setTool('pen');
  }

  const { x, y, zoom } = viewport;
  const visible = draft ? [...strokes, draft] : strokes;
  return <div data-canvas-draw-overlay className="absolute inset-0 z-30" onDoubleClick={e => e.stopPropagation()}
    onContextMenu={e => e.preventDefault()}>
    <div ref={veil} role="application" aria-label="涂鸦画布"
      className={'absolute inset-0 touch-none bg-(--bg-canvas)/20 ' + (tool === 'eraser' ? 'cursor-cell' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair')}
      onPointerDown={begin} onPointerMove={move} onPointerUp={e => finish(e)}
      onPointerCancel={e => finish(e, true)} onLostPointerCapture={e => finish(e, true)}>
      <div className="pointer-events-none absolute inset-0 origin-top-left" style={{ transform: `translate3d(${x}px, ${y}px, 0) scale(${zoom})` }}>
        <svg aria-hidden="true" className="absolute left-0 top-0 size-px overflow-visible">
          {visible.map(stroke => {
            const d = worldStrokeToSvgPath(stroke.points);
            return <g key={stroke.id}>
              {stroke.id === selectedId && <path d={d} fill="none" stroke="var(--accent-primary)"
                strokeWidth={stroke.widthPx + 6} strokeLinecap="round" strokeLinejoin="round" opacity={0.45} />}
              <path d={d} fill="none" stroke={stroke.color}
                strokeWidth={stroke.widthPx} strokeLinecap="round" strokeLinejoin="round" />
            </g>;
          })}
        </svg>
      </div>
    </div>
    <div role="toolbar" aria-label="涂鸦工具" onPointerDown={e => e.stopPropagation()}
      className="editor-tools absolute bottom-5 left-1/2 max-w-[calc(100%-1rem)] -translate-x-1/2 whitespace-nowrap [&>*]:shrink-0">
      <button type="button" aria-pressed={tool === 'pen'} className={chip + (tool === 'pen' ? chipOn : '')} onClick={() => { setTool('pen'); setSelectedId(null); }}>
        <PencilLine size={15} strokeWidth={1.75} aria-hidden="true" />画笔
      </button>
      <button type="button" aria-pressed={tool === 'select'} className={chip + (tool === 'select' ? chipOn : '')} onClick={() => setTool('select')}>
        <MousePointer2 size={15} strokeWidth={1.75} aria-hidden="true" />选择
      </button>
      <button type="button" aria-pressed={tool === 'eraser'} className={chip + (tool === 'eraser' ? chipOn : '')} onClick={() => { setTool('eraser'); setSelectedId(null); }}>
        <Eraser size={15} strokeWidth={1.75} aria-hidden="true" />橡皮
      </button>
      {divider}
      {DRAW_COLORS.map(swatch => (
        <ShadeButton key={swatch.value} tones={penShades[swatch.label]} selected={color} onShade={pickColor} type="button" aria-label={swatch.label} title={swatch.label} aria-pressed={color === swatch.value}
          className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-(--bg-hover) focus-visible:outline-(--accent-primary)"
          onClick={() => pickColor(swatch.value)}>
          <span className={'block size-4.5 rounded-full ' + (color === swatch.value ? 'ring-2 ring-(--accent-primary) ring-offset-2 ring-offset-(--bg-card)' : 'ring-1 ring-(--border-chrome)')}
            style={{ backgroundColor: swatch.value }} />
        </ShadeButton>
      ))}
      {divider}
      {DRAW_WIDTHS.map(option => (
        <button key={option.value} type="button" aria-pressed={widthPx === option.value} className={chip + ' px-2.5' + (widthPx === option.value ? chipOn : '')}
          onClick={() => pickWidth(option.value)}>
          {option.label}
        </button>
      ))}
      {divider}
      <button type="button" aria-label="撤销" title="撤销" disabled={!past.length} className={chip + ' px-2'} onClick={undo}>
        <Undo2 size={15} strokeWidth={1.75} aria-hidden="true" />撤销
      </button>
      <button type="button" aria-label="重做" title="重做" disabled={!future.length} className={chip + ' px-2'} onClick={redo}>
        <Redo2 size={15} strokeWidth={1.75} aria-hidden="true" />重做
      </button>
      {divider}
      <button type="button" className={chip} onClick={onExit}>放弃</button>
      <button type="button" disabled={!strokes.length}
        className="inline-flex h-8 items-center justify-center rounded-(--radius-control) bg-(--text-primary) px-4 text-ui font-medium text-(--bg-chrome) hover:opacity-90 focus-visible:outline-(--accent-primary) disabled:opacity-40 motion-safe:transition-opacity motion-safe:duration-150"
        onClick={save}>
        保存
      </button>
    </div>
    {error && <p role="alert" className="absolute bottom-20 left-1/2 -translate-x-1/2 rounded-(--radius-control) bg-(--bg-card) px-3 py-2 text-meta text-(--accent-danger) shadow-(--shadow-card)">{error}</p>}
  </div>;
}
