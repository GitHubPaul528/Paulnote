import { X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  FULL_CROP,
  applyCropDrag,
  remapAnnotations,
  renderEditedImageBlob,
  strokeHitsPoint,
  strokePointsToSvgPath,
  transformedDimensions,
  type CropHandle,
  type CropRect,
  type ImageEditOptions,
} from '../../lib/imageEdit';
import { deleteAsset, getAsset, putAsset } from '../../lib/idb';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ImageCard as ImageData, ImageStroke } from '../../types/workspace';
import { toolButton } from './CardFrame';

const COLORS = [
  ['红', 'red'],
  ['黑', 'black'],
  ['蓝', 'blue'],
  ['黄', 'yellow'],
  ['白', 'white'],
] as const;
const WIDTHS = [
  ['细', 0.006],
  ['中', 0.012],
  ['粗', 0.022],
] as const;
const HANDLES: Array<[CropHandle & ('nw' | 'ne' | 'sw' | 'se'), string]> = [
  ['nw', '左上'],
  ['ne', '右上'],
  ['sw', '左下'],
  ['se', '右下'],
];

interface EditDraft {
  rotationDeg: number;
  flipH: boolean;
  flipV: boolean;
  crop: CropRect;
  cropping: boolean;
}

const freshEdit = (): EditDraft => ({ rotationDeg: 0, flipH: false, flipV: false, crop: { ...FULL_CROP }, cropping: true });

export function ImageAnnotationLayer({ strokes }: { strokes: ImageStroke[] | undefined }) {
  if (!strokes?.length) return null;
  return <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
    {strokes.map(stroke => <AnnotationShape key={stroke.id} stroke={stroke} />)}
  </svg>;
}

function AnnotationShape({ stroke }: { stroke: ImageStroke }) {
  if (stroke.points.length < 2) {
    const point = stroke.points[0];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    return <circle cx={point.x} cy={point.y} r={Math.max(stroke.width / 2, 0.003)} fill={stroke.color} />;
  }
  const d = strokePointsToSvgPath(stroke.points);
  if (!d) return null;
  return <path d={d} fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />;
}

function PillButton({ label, onClick, disabled, pressed }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  return <button type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
    className="shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-ui whitespace-nowrap text-(--text-secondary) hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary) aria-pressed:bg-(--accent-primary-soft) aria-pressed:text-(--accent-primary) disabled:cursor-default disabled:opacity-40">
    {label}
  </button>;
}

function Divider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-(--border-chrome)" />;
}

function localPoint(event: { clientX: number; clientY: number }, element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0)),
    y: Math.min(1, Math.max(0, rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0)),
  };
}

function CropOverlay({ crop, onChange }: { crop: CropRect; onChange: (next: CropRect) => void }) {
  const drag = useRef<{ handle: CropHandle; crop: CropRect; x: number; y: number; width: number; height: number } | null>(null);

  function begin(handle: CropHandle, event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const frame = event.currentTarget.closest('[data-crop-frame]');
    if (!(frame instanceof HTMLElement)) return;
    const bounds = frame.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    drag.current = { handle, crop, x: event.clientX, y: event.clientY, width: bounds.width, height: bounds.height };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  }
  function move(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current) return;
    onChange(applyCropDrag(current.crop, current.handle, (event.clientX - current.x) / current.width, (event.clientY - current.y) / current.height));
  }
  function end() { drag.current = null; }

  return <div className="absolute inset-0">
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div role="group" aria-label="裁剪区域" onPointerDown={event => begin('move', event)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        className="pointer-events-auto absolute cursor-move touch-none border-2 border-(--bg-chrome)"
        style={{
          left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%`,
          boxShadow: '0 0 0 1px var(--text-primary), 0 0 0 9999px color-mix(in srgb, var(--text-primary) 42%, transparent)',
        }} />
    </div>
    {HANDLES.map(([handle, label]) => {
      const x = handle === 'nw' || handle === 'sw' ? crop.x : crop.x + crop.width;
      const y = handle === 'nw' || handle === 'ne' ? crop.y : crop.y + crop.height;
      return <button key={handle} type="button" aria-label={label} onPointerDown={event => begin(handle, event)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer touch-none rounded-sm border border-(--text-primary) bg-(--bg-chrome) focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
        style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />;
    })}
  </div>;
}

export function ImageLightbox({ card, src, onClose }: { card: ImageData; src: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const [mode, setMode] = useState<'view' | 'edit' | 'draw'>('view');
  const [edit, setEdit] = useState<EditDraft>(freshEdit);
  const [natural, setNatural] = useState({ w: card.naturalWidth, h: card.naturalHeight });
  const [dimensions, setDimensions] = useState('');
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const [strokes, setStrokes] = useState<ImageStroke[]>(card.annotations ?? []);
  const [live, setLive] = useState<ImageStroke | null>(null);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [color, setColor] = useState<(typeof COLORS)[number][1]>('black');
  const [brush, setBrush] = useState<(typeof WIDTHS)[number][1]>(0.012);
  const [canUndo, setCanUndo] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const strokesRef = useRef(strokes);
  const history = useRef<ImageStroke[][]>([]);
  const drawing = useRef<{ id: string; color: string; width: number; points: Array<{ x: number; y: number }> } | null>(null);
  strokesRef.current = strokes;

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { mounted.current = false; dialog.close(); };
  }, []);

  const shown = mode === 'edit'
    ? transformedDimensions(Math.max(natural.w, 1), Math.max(natural.h, 1), edit.rotationDeg)
    : { width: Math.max(natural.w, 1), height: Math.max(natural.h, 1) };
  const crop = edit.cropping ? edit.crop : FULL_CROP;
  const output = natural.w > 0 && natural.h > 0 ? transformedDimensions(natural.w, natural.h, edit.rotationDeg, crop) : null;
  const swapped = edit.rotationDeg % 180 !== 0;

  useLayoutEffect(() => {
    const element = frameRef.current;
    if (!element || mode !== 'edit') return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const w = Math.round(rect.width * 2) / 2;
      const h = Math.round(rect.height * 2) / 2;
      setFrame(current => current.w === w && current.h === h ? current : { w, h });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mode, edit.rotationDeg, shown.width, shown.height]);

  function dismiss() {
    if (status === 'saving') return;
    if (mode === 'view') onClose();
    else { setStatus('idle'); setMode('view'); }
  }

  function enterEdit() {
    setEdit(freshEdit());
    setStatus('idle');
    setMode('edit');
  }

  function enterDraw() {
    const initial = (card.annotations ?? []).map(stroke => ({ ...stroke, points: stroke.points.map(point => ({ ...point })) }));
    history.current = [];
    strokesRef.current = initial;
    setStrokes(initial);
    setLive(null);
    setCanUndo(false);
    setTool('pen');
    setStatus('idle');
    setMode('draw');
  }

  function remember(next: ImageStroke[]) {
    history.current.push(strokesRef.current);
    strokesRef.current = next;
    setStrokes(next);
    setCanUndo(true);
  }

  function undoStroke() {
    const previous = history.current.pop();
    if (!previous) return;
    strokesRef.current = previous;
    setStrokes(previous);
    setCanUndo(history.current.length > 0);
  }

  function finishStroke() {
    const current = drawing.current;
    if (!current) return;
    drawing.current = null;
    setLive(null);
    remember([...strokesRef.current, { id: current.id, color: current.color, width: current.width, points: current.points }]);
  }

  function onDrawPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || status === 'saving') return;
    const point = localPoint(event, event.currentTarget);
    if (tool === 'eraser') {
      const yScale = event.currentTarget.getBoundingClientRect();
      const scale = yScale.width > 0 ? yScale.height / yScale.width : 1;
      const hit = [...strokesRef.current].reverse().find(stroke => strokeHitsPoint(stroke, point.x, point.y, scale));
      if (hit) remember(strokesRef.current.filter(stroke => stroke.id !== hit.id));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const id = crypto.randomUUID();
    drawing.current = { id, color, width: brush, points: [point] };
    setLive({ id, color, width: brush, points: [point] });
  }

  function onDrawPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = drawing.current;
    if (!current) return;
    const point = localPoint(event, event.currentTarget);
    const last = current.points[current.points.length - 1];
    if (last && (point.x - last.x) ** 2 + (point.y - last.y) ** 2 < 0.000004) return;
    current.points.push(point);
    setLive({ id: current.id, color: current.color, width: current.width, points: current.points.slice() });
  }

  async function saveEdit() {
    if (status === 'saving' || natural.w <= 0 || natural.h <= 0) return;
    setStatus('saving');
    setErrorText('');
    const options: ImageEditOptions = { rotationDeg: edit.rotationDeg, flipH: edit.flipH, flipV: edit.flipV, crop };
    try {
      const asset = await getAsset(card.assetId);
      if (!asset) throw new Error('Missing image');
      const rendered = await renderEditedImageBlob(asset.blob, options);
      const id = crypto.randomUUID();
      await putAsset({ id, mimeType: rendered.blob.type || 'image/png', blob: rendered.blob, width: rendered.width, height: rendered.height, createdAt: Date.now() });
      const annotations = remapAnnotations(card.annotations, options);
      useWorkspaceStore.getState().updateCard(card.id, {
        assetId: id,
        naturalWidth: rendered.width,
        naturalHeight: rendered.height,
        ...(annotations ? { annotations } : {}),
      });
      const saved = useWorkspaceStore.getState().cards[card.id];
      if (!saved || saved.type !== 'image' || saved.assetId !== id) {
        await deleteAsset(id).catch(() => {});
        throw new Error('Card update failed');
      }
      if (mounted.current) onClose();
    } catch {
      if (mounted.current) { setErrorText('图片保存失败'); setStatus('error'); }
    }
  }

  function saveDraw() {
    if (status === 'saving') return;
    const next = strokesRef.current;
    const before = card.annotations ?? [];
    if (JSON.stringify(before) === JSON.stringify(next)) { setMode('view'); return; }
    useWorkspaceStore.getState().updateCard(card.id, { annotations: next });
    const saved = useWorkspaceStore.getState().cards[card.id];
    if (!saved || saved.type !== 'image' || JSON.stringify(saved.annotations ?? []) !== JSON.stringify(next)) {
      setErrorText('标注保存失败');
      setStatus('error');
      return;
    }
    setStatus('idle');
    setMode('view');
  }

  const visibleStrokes = mode === 'draw' ? [...strokes, ...(live ? [live] : [])] : mode === 'view' ? card.annotations : undefined;
  const sizeLabel = mode === 'edit' ? (output && output.width > 0 ? `${output.width} × ${output.height}` : '') : dimensions;

  return createPortal(<dialog ref={ref} aria-label={mode === 'edit' ? '编辑图片' : mode === 'draw' ? '图上标注' : '全屏查看'} data-canvas-overlay
    className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none place-items-center overflow-auto bg-transparent px-4 pt-14 pb-20 text-(--text-primary) open:grid backdrop:bg-(--bg-canvas)/95"
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) dismiss(); }}
    onDoubleClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()} onPaste={event => event.stopPropagation()}>
    <button type="button" aria-label="关闭" autoFocus onClick={dismiss}
      className={toolButton + ' fixed top-3 right-3 z-20 size-9 bg-(--bg-chrome) shadow-(--shadow-card)'}>
      <X size={18} />
    </button>
    <figure className="grid max-w-[92vw] justify-items-center gap-2">
      <div ref={frameRef} data-crop-frame className={'relative max-w-[92vw] ' + (mode === 'view' ? '' : 'touch-none select-none')}
        style={{
          aspectRatio: `${shown.width} / ${shown.height}`,
          height: `min(64dvh, calc(92vw * ${shown.height} / ${shown.width}))`,
          width: `min(92vw, calc(64dvh * ${shown.width} / ${shown.height}))`,
        }}>
        <img src={src} alt={card.caption || '图片'} draggable={false}
          className={mode === 'edit' && frame.w > 0 ? 'absolute max-w-none' : 'absolute inset-0 size-full'}
          style={mode === 'edit' && frame.w > 0 ? {
            left: '50%', top: '50%', width: swapped ? frame.h : frame.w, height: swapped ? frame.w : frame.h,
            transform: `translate(-50%, -50%) scale(${edit.flipH ? -1 : 1}, ${edit.flipV ? -1 : 1}) rotate(${edit.rotationDeg}deg)`,
            transformOrigin: 'center',
          } : undefined}
          onLoad={event => {
            const w = event.currentTarget.naturalWidth;
            const h = event.currentTarget.naturalHeight;
            if (w > 0 && h > 0) setNatural({ w, h });
            setDimensions(w + ' × ' + h);
          }} />
        <ImageAnnotationLayer strokes={visibleStrokes} />
        {mode === 'edit' && edit.cropping && <CropOverlay crop={edit.crop} onChange={next => setEdit(current => ({ ...current, crop: next }))} />}
        {mode === 'draw' && <div aria-label="标注区域" className={'absolute inset-0 touch-none ' + (tool === 'pen' ? 'cursor-crosshair' : 'cursor-pointer')}
          onPointerDown={onDrawPointerDown} onPointerMove={onDrawPointerMove} onPointerUp={finishStroke} onPointerCancel={finishStroke} />}
      </div>
      <figcaption className="flex max-w-full flex-wrap items-baseline justify-center gap-x-3 px-2 text-center text-ui">
        {mode === 'view' && card.caption && <span className="break-words [overflow-wrap:anywhere]">{card.caption}</span>}
        <span className="text-meta whitespace-nowrap text-(--text-secondary) tabular-nums">{sizeLabel}</span>
      </figcaption>
      {status === 'error' && <p role="alert" className="text-center text-meta text-(--accent-danger)">{errorText}</p>}
    </figure>
    <div role="toolbar" aria-label={mode === 'edit' ? '编辑图片' : mode === 'draw' ? '图上标注' : '图片'}
      className="fixed bottom-4 left-1/2 z-20 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-full border border-(--border-chrome) bg-(--bg-chrome) px-2 py-1 text-(--text-primary) shadow-(--shadow-popover) [scrollbar-width:none]">
      {mode === 'view' && <>
        <PillButton label="编辑图片" onClick={enterEdit} />
        <PillButton label="图上标注" onClick={enterDraw} />
        <PillButton label="关闭" onClick={onClose} />
      </>}
      {mode === 'edit' && <>
        <PillButton label="裁剪" pressed={edit.cropping} onClick={() => setEdit(current => ({ ...current, cropping: !current.cropping }))} />
        <PillButton label="旋转 90°" disabled={status === 'saving'} onClick={() => setEdit(current => ({ ...current, rotationDeg: (current.rotationDeg + 90) % 360 }))} />
        <PillButton label="水平翻转" pressed={edit.flipH} disabled={status === 'saving'} onClick={() => setEdit(current => ({ ...current, flipH: !current.flipH }))} />
        <PillButton label="垂直翻转" pressed={edit.flipV} disabled={status === 'saving'} onClick={() => setEdit(current => ({ ...current, flipV: !current.flipV }))} />
        <Divider />
        <PillButton label="取消" disabled={status === 'saving'} onClick={dismiss} />
        <PillButton label={status === 'saving' ? '保存中' : '保存'} disabled={status === 'saving' || natural.w <= 0 || natural.h <= 0} onClick={() => { void saveEdit(); }} />
      </>}
      {mode === 'draw' && <>
        <PillButton label="画笔" pressed={tool === 'pen'} onClick={() => setTool('pen')} />
        <PillButton label="橡皮" pressed={tool === 'eraser'} onClick={() => setTool('eraser')} />
        <Divider />
        {COLORS.map(([label, value]) => <button key={value} type="button" aria-label={label} title={label} aria-pressed={color === value} onClick={() => { setColor(value); setTool('pen'); }}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border border-(--border-card) focus-visible:outline-2 focus-visible:outline-(--accent-primary) aria-pressed:ring-2 aria-pressed:ring-(--accent-primary)">
          <span className="size-3.5 rounded-full border border-(--border-card)" style={{ backgroundColor: value }} />
        </button>)}
        <Divider />
        {WIDTHS.map(([label, value]) => <PillButton key={label} label={label} pressed={brush === value} onClick={() => setBrush(value)} />)}
        <Divider />
        <PillButton label="撤销" disabled={!canUndo} onClick={undoStroke} />
        <PillButton label="放弃" onClick={dismiss} />
        <PillButton label="保存" onClick={saveDraw} />
      </>}
    </div>
  </dialog>, document.body);
}
