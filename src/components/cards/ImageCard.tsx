import { CardPrompt } from './CardFields';
import { addImage } from '../../hooks/useExternalDrop';
import { CardText, FieldFormat, fieldStyle } from './FieldFormat';
import { DragFirstField, dragField } from './DragFirstField';
import { Captions, Expand, ImageOff, ImagePlus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getAssetObjectURL } from '../../lib/idb';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { ImageCard as ImageData } from '../../types/workspace';
import { CardFrame, field, revealTools, toolButton, type CardProps } from './CardFrame';
import { ImageAnnotationLayer, ImageLightbox } from './ImageLightbox';

function AssetImage({ card, assetId, footer, previewUrl }: { previewUrl?: string; card: ImageData; assetId: string; footer: boolean }) {
  const [url, setURL] = useState<string | null | undefined>(previewUrl);
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (previewUrl !== undefined) { setURL(previewUrl); return; }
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
  }, [assetId, previewUrl]);
  const ratio = card.naturalWidth > 0 && card.naturalHeight > 0 ? card.naturalWidth + ' / ' + card.naturalHeight : undefined;
  return url ? <div className={'relative overflow-hidden ' + (footer ? 'rounded-t-(--radius-card)' : 'rounded-(--radius-card)')}>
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

export function ImageCard({ card, previewUrl, ...frame }: CardProps<ImageData> & { previewUrl?: string }) {
  const update = useWorkspaceStore(state => state.updateCard);
  const [adding, setAdding] = useState(false);
  const [focused, setFocused] = useState<'title' | 'caption' | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  const hasTitle = Boolean(card.title?.trim());
  const hasCaption = Boolean(card.caption.trim());
  const showTitle = !card.assetId || hasTitle || adding || focused === 'title';
  const showCaption = hasCaption || adding || focused === 'caption';
  const footer = showTitle || showCaption;
  useLayoutEffect(() => {
    if (adding) (titleRef.current?.value.trim() ? captionRef : titleRef).current?.focus();
  }, [adding]);

  return <CardFrame card={card} {...frame} actions={card.assetId && (!hasTitle || !hasCaption) &&
    <button type="button" className={toolButton} aria-label="添加标题或说明" data-tooltip="添加标题或说明"
      onClick={() => setAdding(true)}><Captions size={14} /></button>}>
    {card.assetId ? <AssetImage previewUrl={previewUrl} key={card.assetId} assetId={card.assetId} card={card} footer={footer} /> : <EmptyImage id={card.id} />}
    {footer && <div className="grid min-w-0 grid-cols-1 gap-0.5 border-t border-(--border-card) px-3 py-2"
      onBlur={event => {
        setFocused(null);
        if (!event.currentTarget.contains(event.relatedTarget)) setAdding(false);
      }}>
      {showTitle && <DragFirstField className="cursor-grab">
        <FieldFormat scope="标题" strong style={card.titleStyle} save={titleStyle => update(card.id, { titleStyle })}>
          <input ref={titleRef} aria-label="图片标题" placeholder="标题（可选）" style={fieldStyle(card.titleStyle)}
            className={(adding ? field : dragField) + ' card-title cursor-text select-text'} onFocus={() => setFocused('title')}
            value={card.title ?? ''} onChange={event => update(card.id, { title: event.target.value })} />
        </FieldFormat>
      </DragFirstField>}
      {showCaption && <DragFirstField className="cursor-grab">
        <CardText card={card}>
          <input ref={captionRef} aria-label="图片说明" style={fieldStyle(card.textStyle)} placeholder="添加说明"
            className={(adding ? field : dragField) + ' card-caption cursor-text select-text'} onFocus={() => setFocused('caption')}
            value={card.caption} onChange={event => update(card.id, { caption: event.target.value })} />
        </CardText>
      </DragFirstField>}
    </div>}
  </CardFrame>;
}
