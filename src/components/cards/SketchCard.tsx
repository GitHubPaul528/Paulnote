import { CardCaption, CardPrompt } from './CardFields';
import { Captions, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SketchCard as Sketch } from '../../types/workspace';
import { CardFrame, toolButton, type CardProps } from './CardFrame';
import { SketchModal, SketchShape, sketchSurfaceScale } from './SketchModal';

// Re-exported so existing callers / tests keep importing helpers from SketchCard.
export {
  SKETCH_COLORS,
  SKETCH_WIDTHS,
  addSketchStroke,
  appendSketchPoint,
  applySketchEdit,
  clearSketchStrokes,
  cloneSketchStrokes,
  createSketchSession,
  eraseSketchStroke,
  fitSketchSheet,
  sameSketchStrokes,
  sketchPointFromRect,
  sketchSessionEdit,
  sketchSessionRedo,
  sketchSessionUndo,
  sketchSurfaceScale,
  undoSketchEdit,
} from './SketchModal';
export type { SketchBox, SketchSession } from './SketchModal';

/** Resting surface classes: crisp white paper, or fully transparent for Draw overlays. */
export function sketchSurfaceClass(transparent: boolean, roundedTopOnly: boolean): string {
  return 'relative w-full flex-1 overflow-hidden ' +
    (transparent ? 'bg-transparent ' : 'min-h-32 bg-[var(--bg-card)] ') +
    (roundedTopOnly ? 'rounded-t-[var(--radius-card)]' : 'rounded-[var(--radius-card)]');
}

export function SketchCard({ card, ...frame }: CardProps<Sketch>) {
  const [open, setOpen] = useState(false);
  const [aspect, setAspect] = useState(0);
  const [captionOpen, setCaptionOpen] = useState(false);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const transparent = card.transparent === true;
  const savedCaption = card.caption?.trim() ?? '';
  const compact = card.width < 230 && !card.columnId;
  const showCaption = captionOpen || savedCaption.length > 0;
  const minHeight = card.minHeight ? Math.max(transparent ? 54 : 144, card.minHeight - 2) : undefined;

  useEffect(() => { setOpen(false); }, [card.id]);

  function openModal() {
    const box = surfaceRef.current?.getBoundingClientRect();
    setAspect(box ? sketchSurfaceScale(box.width, box.height) : 0);
    setOpen(true);
  }

  return <CardFrame card={card} {...frame} actions={<>
    <button type="button" className={toolButton + ' h-6 gap-1 px-1.5 text-meta'} aria-label="绘制" aria-pressed={open} data-tooltip="绘制" onClick={openModal}>
      <Pencil size={13} aria-hidden="true" />{!compact && '绘制'}
    </button>
    {!showCaption && <button type="button" className={toolButton + ' h-6 gap-1 px-1.5 text-meta'} aria-label="说明" data-tooltip="说明" onClick={() => setCaptionOpen(true)}>
      <Captions size={13} aria-hidden="true" />{!compact && '说明'}
    </button>}
  </>}>
    <div className={'flex flex-col ' + (transparent ? 'min-h-14' : 'min-h-36')} style={minHeight ? { minHeight } : undefined}>
      <div ref={surfaceRef} data-card-primary data-sketch-mode="rest" data-sketch-surface={transparent ? 'transparent' : 'paper'}
        aria-label={card.strokes.length > 0 ? '手绘草图' : undefined}
        className={sketchSurfaceClass(transparent, showCaption)} style={card.tint && card.tint !== 'default' ? { backgroundColor: 'transparent' } : undefined}
        onDoubleClick={event => { event.stopPropagation(); openModal(); }}>
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
          {card.strokes.map(stroke => <SketchShape key={stroke.id} stroke={stroke} />)}
        </svg>
        {!transparent && card.strokes.length === 0 && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[var(--text-muted)]">
          <CardPrompt icon={Pencil}>双击开始绘制</CardPrompt>
        </div>}
      </div>
      {showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
        <CardCaption card={card} onClose={() => setCaptionOpen(false)} />
      </div>}
    </div>
    {open && <SketchModal card={card} aspect={aspect} onClose={() => setOpen(false)} />}
  </CardFrame>;
}
