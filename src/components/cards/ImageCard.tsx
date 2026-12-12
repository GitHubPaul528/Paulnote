import { CardText, fieldStyle } from './FieldFormat';
import { DragFirstField, dragField } from './DragFirstField';
import { Expand, ImageOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getAssetObjectURL } from '../../lib/idb';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ImageCard as ImageData } from '../../types/workspace';
import { CardFrame, revealTools, toolButton, type CardProps } from './CardFrame';
import { ImageAnnotationLayer, ImageLightbox } from './ImageLightbox';

function AssetImage({ card }: { card: ImageData }) {
  const [url, setURL] = useState<string | null | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let revision = 0;
    function load() {
      const request = ++revision;
      getAssetObjectURL(card.assetId).then(
        value => { if (request === revision) setURL(value); },
        () => { if (request === revision) setURL(null); },
      );
    }
    load();
    // Undo can restore the card before its Blob transaction finishes. Import
    // can also replace a Blob without changing the card's asset ID.
    const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
      if (state.saveStatus === 'saved' && (previous.saveStatus !== 'saved' || state.cards !== previous.cards)) load();
    });
    return () => { revision++; unsubscribe(); };
  }, [card.assetId]);
  const ratio = card.naturalWidth > 0 && card.naturalHeight > 0 ? card.naturalWidth + ' / ' + card.naturalHeight : undefined;
  return url ? <div className="relative overflow-hidden rounded-t-[var(--radius-card)]">
    <img src={url} alt={card.caption || '图片'} draggable={false} onError={() => setURL(null)}
      onDoubleClick={e => { e.stopPropagation(); trigger.current?.focus({ preventScroll: true }); setExpanded(true); }}
      style={{ aspectRatio: ratio }} className="block h-auto w-full object-contain" />
    <ImageAnnotationLayer strokes={card.annotations} />
    <button ref={trigger} type="button" data-card-primary aria-label="全屏查看" aria-haspopup="dialog" title="全屏查看"
      className={revealTools + ' ' + toolButton + ' absolute top-1 right-1 z-10 bg-(--bg-chrome) shadow-(--shadow-card)'}
      onClick={() => setExpanded(true)}><Expand size={14} /></button>
    {expanded && <ImageLightbox key={url} card={card} src={url} onClose={() => setExpanded(false)} />}
  </div> :
    <div role="status" style={{ aspectRatio: ratio ?? '4 / 3' }} className="flex flex-col items-center justify-center gap-2 bg-[var(--bg-column-slot)] text-meta text-[var(--text-secondary)]">
      {url === null && <ImageOff size={18} />}{url === null ? '图片无法显示' : '正在加载图片…'}
    </div>;
}

export function ImageCard({ card, ...frame }: CardProps<ImageData>) {
  return <CardFrame card={card} {...frame}>
    <AssetImage key={card.assetId} card={card} />
    <DragFirstField className="cursor-grab px-3 py-1.5">
      <CardText card={card}>
        <input aria-label="图片说明" style={fieldStyle(card.textStyle)} placeholder="添加图片说明..." className={dragField + ' text-body text-[var(--text-secondary)]'}
          value={card.caption} onChange={event => useWorkspaceStore.getState().updateCard(card.id, { caption: event.target.value })} />
      </CardText>
    </DragFirstField>
  </CardFrame>;
}
