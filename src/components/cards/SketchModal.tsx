import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { sanitizeStrokes, strokeHitsPoint, strokePointsToSvgPath } from '../../lib/imageEdit';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ImageStroke, SketchCard as Sketch } from '../../types/workspace';

export const SKETCH_COLORS = [
  { label: '黑', value: 'black' },
  { label: '红', value: 'red' },
  { label: '蓝', value: 'blue' },
  { label: '绿', value: 'green' },
  { label: '橙', value: 'orange' },
] as const;

export const SKETCH_WIDTHS = [
  { label: '细', value: 0.006 },
  { label: '中', value: 0.012 },
  { label: '粗', value: 0.022 },
] as const;

const MIN_STEP = 0.000004;
const SHEET_MAX_WIDTH = 960;
const SHEET_MAX_HEIGHT = 640;

export interface SketchBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function sketchPointFromRect(clientX: number, clientY: number, box: SketchBox): { x: number; y: number } {
  const rawX = box.width > 0 && Number.isFinite(clientX) ? (clientX - box.left) / box.width : 0;
  const rawY = box.height > 0 && Number.isFinite(clientY) ? (clientY - box.top) / box.height : 0;
  return {
    x: Math.min(1, Math.max(0, Number.isFinite(rawX) ? rawX : 0)),
    y: Math.min(1, Math.max(0, Number.isFinite(rawY) ? rawY : 0)),
  };
}

export function sketchSurfaceScale(width: number, height: number): number {
  return width > 0 && height > 0 ? height / width : 1;
}

export function cloneSketchStrokes(strokes: ImageStroke[]): ImageStroke[] {
  return strokes.map(stroke => ({
    id: stroke.id,
    color: stroke.color,
    width: stroke.width,
    points: stroke.points.map(point => ({ x: point.x, y: point.y })),
  }));
}

export function appendSketchPoint(points: Array<{ x: number; y: number }>, point: { x: number; y: number }): Array<{ x: number; y: number }> {
  const last = points[points.length - 1];
  if (last && (point.x - last.x) ** 2 + (point.y - last.y) ** 2 < MIN_STEP) return points;
  return [...points, { x: point.x, y: point.y }];
}

export function addSketchStroke(strokes: ImageStroke[], stroke: ImageStroke): ImageStroke[] {
  if (stroke.points.length === 0 || stroke.id.length === 0) return strokes;
  return [...strokes, {
    id: stroke.id,
    color: stroke.color,
    width: stroke.width,
    points: stroke.points.map(point => ({ x: point.x, y: point.y })),
  }];
}

/** Returns the topmost stroke id under the normalized point, or null. */
export function findSketchStrokeAt(strokes: ImageStroke[], x: number, y: number, yScale = 1): string | null {
  for (let index = strokes.length - 1; index >= 0; index -= 1) {
    if (strokeHitsPoint(strokes[index], x, y, yScale)) return strokes[index].id;
  }
  return null;
}

/** Moves every point of one stroke by `(dx, dy)` inside `[0, 1]`. */
export function translateSketchStroke(strokes: ImageStroke[], id: string, dx: number, dy: number): ImageStroke[] {
  if (dx === 0 && dy === 0) return strokes;
  const target = strokes.find(stroke => stroke.id === id);
  if (!target) return strokes;
  const clampedDx = target.points.reduce((acc, p) => Math.max(-p.x, Math.min(1 - p.x, acc)), dx);
  const clampedDy = target.points.reduce((acc, p) => Math.max(-p.y, Math.min(1 - p.y, acc)), dy);
  if (clampedDx === 0 && clampedDy === 0) return strokes;
  return strokes.map(stroke => stroke.id !== id ? stroke : {
    ...stroke,
    points: stroke.points.map(point => ({ x: point.x + clampedDx, y: point.y + clampedDy })),
  });
}

/** Removes the topmost stroke under the normalized point. A miss returns the same array. */
export function eraseSketchStroke(strokes: ImageStroke[], x: number, y: number, yScale = 1): ImageStroke[] {
  const id = findSketchStrokeAt(strokes, x, y, yScale);
  return id ? strokes.filter(stroke => stroke.id !== id) : strokes;
}

export function clearSketchStrokes(strokes: ImageStroke[]): ImageStroke[] {
  return strokes.length === 0 ? strokes : [];
}

export function applySketchEdit(history: ImageStroke[][], current: ImageStroke[], next: ImageStroke[]): { history: ImageStroke[][]; strokes: ImageStroke[] } {
  if (next === current) return { history, strokes: current };
  return { history: [...history, current], strokes: next };
}

export function undoSketchEdit(history: ImageStroke[][], current: ImageStroke[]): { history: ImageStroke[][]; strokes: ImageStroke[] } {
  if (history.length === 0) return { history, strokes: current };
  return { history: history.slice(0, -1), strokes: history[history.length - 1] };
}

export function sameSketchStrokes(left: ImageStroke[], right: ImageStroke[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((stroke, index) => {
    const other = right[index];
    return stroke.id === other.id && stroke.color === other.color && stroke.width === other.width
      && stroke.points.length === other.points.length
      && stroke.points.every((point, pointIndex) => point.x === other.points[pointIndex].x && point.y === other.points[pointIndex].y);
  });
}

/** Session-local undo / redo timeline used by the drawing modal. */
export interface SketchSession {
  past: ImageStroke[][];
  present: ImageStroke[];
  future: ImageStroke[][];
}

export function createSketchSession(strokes: ImageStroke[]): SketchSession {
  return { past: [], present: cloneSketchStrokes(strokes), future: [] };
}

/** Records `next` as a new step. Returns the same session when nothing changed. */
export function sketchSessionEdit(session: SketchSession, next: ImageStroke[]): SketchSession {
  if (next === session.present) return session;
  return { past: [...session.past, session.present], present: next, future: [] };
}

export function sketchSessionUndo(session: SketchSession): SketchSession {
  if (session.past.length === 0) return session;
  return {
    past: session.past.slice(0, -1),
    present: session.past[session.past.length - 1],
    future: [session.present, ...session.future],
  };
}

export function sketchSessionRedo(session: SketchSession): SketchSession {
  if (session.future.length === 0) return session;
  return {
    past: [...session.past, session.present],
    present: session.future[0],
    future: session.future.slice(1),
  };
}

/**
 * Fits the drawing sheet inside `min(88vw, 960px) × min(74dvh, 640px)` while keeping the
 * card surface aspect (height / width) so normalized strokes are not distorted on the card.
 */
export function fitSketchSheet(viewportWidth: number, viewportHeight: number, aspect: number): { width: number; height: number } {
  const boxW = Math.max(1, Math.min(viewportWidth * 0.88, SHEET_MAX_WIDTH));
  const boxH = Math.max(1, Math.min(viewportHeight * 0.74, SHEET_MAX_HEIGHT));
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : boxH / boxW;
  if (boxW * ratio <= boxH) return { width: Math.round(boxW), height: Math.round(boxW * ratio) };
  return { width: Math.round(boxH / ratio), height: Math.round(boxH) };
}

export function SketchShape({ stroke, selected = false }: { stroke: ImageStroke; selected?: boolean }) {
  if (stroke.points.length < 2) {
    const point = stroke.points[0];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    const r = Math.max(stroke.width / 2, 0.003);
    return <>
      {selected && <circle cx={point.x} cy={point.y} r={r + 0.006} fill="var(--accent-primary)" opacity={0.45} />}
      <circle cx={point.x} cy={point.y} r={r} fill={stroke.color} />
    </>;
  }
  const d = strokePointsToSvgPath(stroke.points);
  if (!d) return null;
  return <>
    {selected && <path d={d} fill="none" stroke="var(--accent-primary)" strokeWidth={stroke.width + 0.01} strokeLinecap="round" strokeLinejoin="round" opacity={0.45} />}
    <path d={d} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />
  </>;
}

function PillButton({ label, onClick, disabled, pressed, primary }: {
  label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; primary?: boolean;
}) {
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
    className={'shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-ui whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--accent-primary) disabled:cursor-default disabled:opacity-40 motion-safe:transition-[background-color,color] motion-safe:duration-150 ' +
      (primary
        ? 'bg-(--accent-primary) font-medium text-(--bg-card) hover:opacity-90'
        : 'text-(--text-secondary) hover:bg-(--bg-hover) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary)')}>
    {label}
  </button>;
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />;
}

export interface SketchModalProps {
  card: Sketch;
  /** Card surface height / width, so the sheet keeps the same proportions. */
  aspect: number;
  onClose: () => void;
}

export function SketchModal({ card, aspect, onClose }: SketchModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<SketchSession>(() => createSketchSession(card.strokes));
  const [live, setLive] = useState<ImageStroke | null>(null);
  const [tool, setTool] = useState<'pen' | 'select' | 'eraser'>('pen');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [color, setColor] = useState<(typeof SKETCH_COLORS)[number]['value']>('black');
  const [brush, setBrush] = useState<(typeof SKETCH_WIDTHS)[number]['value']>(0.012);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(() => typeof window === 'undefined'
    ? { width: SHEET_MAX_WIDTH, height: SHEET_MAX_HEIGHT }
    : fitSketchSheet(window.innerWidth, window.innerHeight, aspect));
  const sessionRef = useRef(session);
  const inkRef = useRef<ImageStroke | null>(null);
  const eraseBaseRef = useRef<ImageStroke[] | null>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; base: ImageStroke[] } | null>(null);
  sessionRef.current = session;

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  useEffect(() => {
    const onResize = () => setSheet(fitSketchSheet(window.innerWidth, window.innerHeight, aspect));
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [aspect]);

  function update(next: SketchSession) {
    if (next === sessionRef.current) return;
    sessionRef.current = next;
    setSession(next);
    setError('');
  }

  function finishStroke() {
    const draft = inkRef.current;
    if (draft) {
      inkRef.current = null;
      setLive(null);
      update(sketchSessionEdit(sessionRef.current, addSketchStroke(sessionRef.current.present, draft)));
    }
    const base = eraseBaseRef.current;
    if (base) {
      eraseBaseRef.current = null;
      const current = sessionRef.current;
      // Collapse one erase drag into a single undo step.
      if (current.present !== base) update({ past: [...current.past, base], present: current.present, future: [] });
    }
    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      const current = sessionRef.current;
      if (current.present !== drag.base) update({ past: [...current.past, drag.base], present: current.present, future: [] });
    }
  }

  function eraseAt(event: ReactPointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const point = sketchPointFromRect(event.clientX, event.clientY, box);
    const current = sessionRef.current;
    const next = eraseSketchStroke(current.present, point.x, point.y, sketchSurfaceScale(box.width, box.height));
    if (next === current.present) return;
    const patched = { ...current, present: next };
    sessionRef.current = patched;
    setSession(patched);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    const point = sketchPointFromRect(event.clientX, event.clientY, box);
    if (tool === 'select') {
      const hitId = findSketchStrokeAt(sessionRef.current.present, point.x, point.y, sketchSurfaceScale(box.width, box.height));
      setSelectedId(hitId);
      if (hitId) dragRef.current = { id: hitId, startX: point.x, startY: point.y, base: sessionRef.current.present };
      return;
    }
    if (tool === 'eraser') {
      setSelectedId(null);
      eraseBaseRef.current = sessionRef.current.present;
      eraseAt(event);
      return;
    }
    setSelectedId(null);
    const draft: ImageStroke = { id: crypto.randomUUID(), color, width: brush, points: [point] };
    inkRef.current = draft;
    setLive(draft);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag) {
      const point = sketchPointFromRect(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
      const next = translateSketchStroke(drag.base, drag.id, point.x - drag.startX, point.y - drag.startY);
      const patched = { ...sessionRef.current, present: next };
      sessionRef.current = patched;
      setSession(patched);
      return;
    }
    if (eraseBaseRef.current) { eraseAt(event); return; }
    const draft = inkRef.current;
    if (!draft) return;
    const point = sketchPointFromRect(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    const points = appendSketchPoint(draft.points, point);
    if (points === draft.points) return;
    const next = { ...draft, points };
    inkRef.current = next;
    setLive(next);
  }

  function deleteSelected() {
    if (!selectedId) return;
    const next = sessionRef.current.present.filter(stroke => stroke.id !== selectedId);
    if (next.length !== sessionRef.current.present.length) update(sketchSessionEdit(sessionRef.current, next));
    setSelectedId(null);
  }

  function pickColor(nextColor: (typeof SKETCH_COLORS)[number]['value']) {
    setColor(nextColor);
    if (tool === 'select' && selectedId) {
      const next = sessionRef.current.present.map(stroke => stroke.id === selectedId ? { ...stroke, color: nextColor } : stroke);
      update(sketchSessionEdit(sessionRef.current, next));
      return;
    }
    setTool('pen');
  }

  function pickBrush(nextBrush: (typeof SKETCH_WIDTHS)[number]['value']) {
    setBrush(nextBrush);
    if (tool === 'select' && selectedId) {
      const next = sessionRef.current.present.map(stroke => stroke.id === selectedId ? { ...stroke, width: nextBrush } : stroke);
      update(sketchSessionEdit(sessionRef.current, next));
      return;
    }
    setTool('pen');
  }

  function undo() { finishStroke(); update(sketchSessionUndo(sessionRef.current)); }
  function redo() { finishStroke(); update(sketchSessionRedo(sessionRef.current)); }
  function clear() { finishStroke(); update(sketchSessionEdit(sessionRef.current, clearSketchStrokes(sessionRef.current.present))); }

  function save() {
    finishStroke();
    const next = sanitizeStrokes(cloneSketchStrokes(sessionRef.current.present));
    if (sameSketchStrokes(card.strokes, next)) { onClose(); return; }
    useWorkspaceStore.getState().updateCard(card.id, { strokes: next });
    const saved = useWorkspaceStore.getState().cards[card.id];
    if (!saved || saved.type !== 'sketch' || !sameSketchStrokes(saved.strokes, next)) {
      setError('草图保存失败');
      return;
    }
    onClose();
  }

  const shown = live ? [...session.present, live] : session.present;

  return createPortal(<dialog ref={ref} aria-label="绘制草图" data-canvas-overlay
    className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col items-center justify-center gap-4 overflow-hidden bg-transparent p-4 text-(--text-primary) open:flex backdrop:bg-[var(--text-primary)]/45"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { event.stopPropagation(); }}
    onDoubleClick={event => event.stopPropagation()}
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      else if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
      else if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) { event.preventDefault(); deleteSelected(); }
    }}
    onKeyUp={event => event.stopPropagation()}
    onPaste={event => { event.stopPropagation(); event.preventDefault(); }}>
    <div className="grid w-[min(88vw,960px)] h-[min(74dvh,640px)] place-items-center">
      <div className="relative overflow-hidden rounded-[var(--radius-control)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)]"
        style={{ width: sheet.width, height: sheet.height }}>
        <div aria-label="绘制区域" data-sketch-mode="draw"
          className={'absolute inset-0 touch-none select-none ' + (tool === 'pen' ? 'cursor-crosshair' : tool === 'select' ? 'cursor-default' : 'cursor-pointer')}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={finishStroke} onPointerCancel={finishStroke} onLostPointerCapture={finishStroke}>
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
            {shown.map(stroke => <SketchShape key={stroke.id} stroke={stroke} selected={stroke.id === selectedId} />)}
          </svg>
        </div>
        <button type="button" aria-label="关闭" title="关闭（不保存）" onClick={onClose}
          className="absolute top-2 right-2 grid size-7 cursor-pointer place-items-center rounded-full text-(--text-muted) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
    {error && <p role="alert" className="rounded-full bg-(--bg-chrome) px-3 py-1 text-meta text-(--accent-danger)">{error}</p>}
    <div role="toolbar" aria-label="绘制工具"
      className="flex max-w-[calc(100vw-1.5rem)] items-center gap-1 overflow-x-auto rounded-full border border-(--border-chrome) bg-(--bg-chrome) px-2 py-1 shadow-(--shadow-popover) [scrollbar-width:none]">
      <PillButton label="画笔" pressed={tool === 'pen'} onClick={() => { setTool('pen'); setSelectedId(null); }} />
      <PillButton label="选择" pressed={tool === 'select'} onClick={() => setTool('select')} />
      <PillButton label="橡皮" pressed={tool === 'eraser'} onClick={() => { setTool('eraser'); setSelectedId(null); }} />
      <Divider />
      {SKETCH_COLORS.map(item => <button key={item.value} type="button" aria-label={item.label} title={item.label}
        aria-pressed={color === item.value && tool !== 'eraser'} onClick={() => pickColor(item.value)}
        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-(--accent-primary) aria-pressed:ring-2 aria-pressed:ring-(--accent-primary)">
        <span aria-hidden="true" className="size-3.5 rounded-full border border-(--border-card)" style={{ backgroundColor: item.value }} />
      </button>)}
      <Divider />
      {SKETCH_WIDTHS.map(item => <PillButton key={item.label} label={item.label} pressed={brush === item.value} onClick={() => pickBrush(item.value)} />)}
      <Divider />
      <PillButton label="撤销" disabled={session.past.length === 0} onClick={undo} />
      <PillButton label="重做" disabled={session.future.length === 0} onClick={redo} />
      <PillButton label="清空" disabled={session.present.length === 0} onClick={clear} />
      <Divider />
      <PillButton label="取消" onClick={onClose} />
      <PillButton label="保存" primary onClick={save} />
    </div>
  </dialog>, document.body);
}
