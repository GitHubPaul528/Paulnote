import { CardText, fieldStyle } from './FieldFormat';
import { Captions, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { SketchCard as Sketch } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';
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

function SketchCaption({ card, onClose }: { card: Sketch; onClose: () => void }) {
  const raw = card.caption ?? '';
  const saved = raw.trim();
  const [editing, setEditing] = useState(!saved);
  if (!editing) {
    if (!saved) return null;
    return <button style={fieldStyle(card.textStyle)} type="button" aria-label="编辑说明"
      className="block w-full text-left text-body break-words whitespace-pre-wrap text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
      onClick={() => setEditing(true)}>{saved}</button>;
  }
  return <CardText card={card}>
    <textarea style={fieldStyle(card.textStyle)} aria-label="说明" rows={2} autoFocus defaultValue={saved} placeholder="说明"
      className={field + ' resize-none text-body text-[var(--text-secondary)]'}
      onBlur={event => {
        const next = event.target.value.trim();
        if (next !== saved) useWorkspaceStore.getState().updateCard(card.id, { caption: next });
        setEditing(false);
        if (!next) onClose();
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') { event.currentTarget.value = saved; event.currentTarget.blur(); }
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
      }} />
  </CardText>;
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
    <button type="button" className={toolButton + ' h-6 gap-1 px-1.5 text-meta'} aria-label="绘制" aria-pressed={open} title="绘制" onClick={openModal}>
      <Pencil size={13} aria-hidden="true" />{!compact && '绘制'}
    </button>
    {!showCaption && <button type="button" className={toolButton + ' h-6 gap-1 px-1.5 text-meta'} aria-label="说明" title="说明" onClick={() => setCaptionOpen(true)}>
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
          <Pencil size={18} strokeWidth={1.5} aria-hidden="true" />
          <span className="text-meta">双击开始绘制</span>
        </div>}
      </div>
      {showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
        <SketchCaption card={card} onClose={() => setCaptionOpen(false)} />
      </div>}
    </div>
    {open && <SketchModal card={card} aspect={aspect} onClose={() => setOpen(false)} />}
  </CardFrame>;
}
