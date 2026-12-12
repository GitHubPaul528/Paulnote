import { CardPrompt } from './CardFields';
import { addImage } from '../../hooks/useExternalDrop';
import { CardText, FieldFormat, fieldStyle } from './FieldFormat';
import { DragFirstField, dragField } from './DragFirstField';
import { Expand, ImageOff, ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getAssetObjectURL } from '../../lib/idb';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ImageCard as ImageData } from '../../types/workspace';
import { CardFrame, revealTools, toolButton, type CardProps } from './CardFrame';
import { ImageAnnotationLayer, ImageLightbox } from './ImageLightbox';

function AssetImage({ card, assetId }: { card: ImageData; assetId: string }) {
  const [url, setURL] = useState<string | null | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let revision = 0;
    function load() {
      const request = ++revision;
      getAssetObjectURL(assetId).then(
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
  }, [assetId]);
  const ratio = card.naturalWidth > 0 && card.naturalHeight > 0 ? card.naturalWidth + ' / ' + card.naturalHeight : undefined;
  return url ? <div className="relative overflow-hidden rounded-t-[var(--radius-card)]">
    <img src={url} alt={card.title || card.caption || '图片'} draggable={false} onError={() => setURL(null)}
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

function EmptyImage({ id }: { id: string }) {
  const picker = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  function pick() {
    if (status !== 'busy') picker.current?.click();
  }
  return <>
    <div role="button" data-card-primary tabIndex={0} aria-label="上传图片" aria-busy={status === 'busy'}
      className="m-2 grid min-h-24 cursor-grab select-none place-items-center rounded-sm bg-(--bg-column-slot) focus-visible:outline-(--accent-primary)"
      onDoubleClick={event => { event.stopPropagation(); pick(); }}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) pick();
      }}>
      <CardPrompt icon={ImagePlus}>{status === 'busy' ? '正在上传' : status === 'failed' ? '上传失败，双击重试' : '双击上传图片'}</CardPrompt>
    </div>
    <input ref={picker} type="file" hidden accept="image/*" onChange={async event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setStatus('busy');
      try { await addImage(file, { cardId: id }); }
      catch { setStatus('failed'); }
    }} />
  </>;
}

export function ImageCard({ card, ...frame }: CardProps<ImageData>) {
  const update = useWorkspaceStore(state => state.updateCard);
  return <CardFrame card={card} {...frame}>
    {card.assetId ? <AssetImage key={card.assetId} assetId={card.assetId} card={card} /> : <EmptyImage id={card.id} />}
    <div className="grid min-w-0 grid-cols-1 gap-0.5 border-t border-(--border-card) px-3 py-2">
      <DragFirstField className="cursor-grab">
        <FieldFormat scope="标题" strong style={card.titleStyle} save={titleStyle => update(card.id, { titleStyle })}>
          <input aria-label="图片标题" placeholder="标题（可选）" style={fieldStyle(card.titleStyle)} className={dragField + ' card-title'}
            value={card.title ?? ''} onChange={event => update(card.id, { title: event.target.value })} />
        </FieldFormat>
      </DragFirstField>
      <DragFirstField className="cursor-grab">
        <CardText card={card}>
          <input aria-label="图片说明" style={fieldStyle(card.textStyle)} placeholder="添加说明" className={dragField + ' card-caption'}
            value={card.caption} onChange={event => update(card.id, { caption: event.target.value })} />
        </CardText>
      </DragFirstField>
    </div>
  </CardFrame>;
}
