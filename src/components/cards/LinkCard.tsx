import { CardCaption, SourceFields } from './CardFields';
import { fillMediaTitle } from '../../store/mediaTitles';
import { resolveMediaLink, suggestedMediaTitle } from '../../lib/mediaEmbed';
import { fieldStyle } from './FieldFormat';
import { Captions, Globe, Pencil } from 'lucide-react';
import { useState } from 'react';
import { normalizeURL, useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { LinkCard as Link } from '../../types/workspace';
import { CardFrame, toolButton, type CardProps } from './CardFrame';

export function webHref(raw: string) {
  const { url } = normalizeURL(raw);
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch { /* Malformed input remains editable as plain text. */ }
  return undefined;
}

export function linkDisplay(card: Pick<Link, 'url' | 'title' | 'faviconUrl'>) {
  const { hostname } = normalizeURL(card.url);
  const href = webHref(card.url);
  const favicon = card.faviconUrl || (href ? new URL('/favicon.ico', href).href : null);
  return { hostname, href, favicon, title: card.title.trim() || hostname };
}

function LinkEditor({ card, close, focus }: { card: Link; focus: boolean; close: () => void }) {
  const [url, setURL] = useState(card.url);
  const [title, setTitle] = useState(card.title);
  const [titleStyle, setTitleStyle] = useState(card.titleStyle);
  function save() {
    if (!url.trim()) return;
    const parsed = normalizeURL(url);
    if (parsed.url !== card.url || title !== card.title || titleStyle !== card.titleStyle) {
      const media = resolveMediaLink(parsed.url);
      const reset = title === card.title && parsed.url !== card.url && (card.autoTitle || title === card.hostname);
      const manual = reset ? '' : title.trim();
      const nextTitle = manual || (media?.provider === 'direct' ? suggestedMediaTitle(media) : '');
      const autoTitle = !manual || (title === card.title && card.autoTitle === true);
      useWorkspaceStore.getState().updateCard(card.id, { ...parsed, title: nextTitle, autoTitle, titleStyle,
        faviconUrl: parsed.hostname === card.hostname ? card.faviconUrl : null }, Boolean(nextTitle || !media));
      if (media && !nextTitle) void fillMediaTitle(card.id, media);
    }
    close();
  }
  function cancel() {
    setURL(card.url);
    setTitle(card.title);
    setTitleStyle(card.titleStyle);
    close();
  }
  return <div className="@container grid grid-cols-1"><form className="grid min-w-0 grid-cols-1 gap-2 p-2 @min-[180px]:p-3" onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.stopPropagation();
    event.preventDefault();
    cancel();
    if (!card.url) {
      const target = event.target;
      if (target instanceof HTMLElement) requestAnimationFrame(() => target.blur());
    }
  }} onSubmit={event => { event.preventDefault(); save(); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) save(); }}>
    <SourceFields focus={focus} url={url} setURL={setURL} title={title} setTitle={setTitle}
      style={titleStyle} save={setTitleStyle} />
    <div className="flex flex-wrap justify-end gap-2">
      {card.url && <button type="button" className={toolButton + ' px-2 text-ui'} onClick={cancel}>取消</button>}
      <button className="editor-tool editor-save" disabled={!url.trim()}>保存</button>
    </div>
  </form></div>;
}

export function LinkCard({ card, ...frame }: CardProps<Link>) {
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { href, hostname, favicon, title } = linkDisplay(card);
  const showEditor = editing || !card.url;
  const savedCaption = card.description?.trim() ?? '';
  const showCaption = caption || savedCaption.length > 0;
  return <CardFrame card={card} {...frame} actions={!showEditor && <>
    <button type="button" className={toolButton} data-card-primary aria-label="编辑链接" title="编辑链接" onClick={() => setEditing(true)}><Pencil size={13} /></button>
    {!showCaption && <button type="button" className={toolButton} aria-label="添加说明" title="添加说明" onClick={() => setCaption(true)}><Captions size={13} /></button>}
  </>}>
    {showEditor ? <LinkEditor focus={editing} key={card.id} card={card} close={() => setEditing(false)} /> :
      <div className="grid grid-cols-1 cursor-grab select-none gap-0.5 p-3" onDoubleClick={event => {
        if (!(event.target as Element).closest('a')) setEditing(true);
      }}>
        {title !== hostname && <div className="order-last flex min-w-0 items-center gap-1.5 text-meta text-[var(--text-muted)]">
          {favicon && failed !== favicon ? <img src={favicon} alt="" width={14} height={14} className="size-3.5 shrink-0 object-contain"
            referrerPolicy="no-referrer" onError={() => setFailed(favicon)} /> : <Globe size={14} aria-label="网站" className="shrink-0" />}
          <span title={card.url} className="truncate">{hostname}</span>
        </div>}
        {href ? <a style={fieldStyle(card.titleStyle)} className="w-fit max-w-full card-title [overflow-wrap:anywhere] hover:text-[var(--text-link)] hover:underline underline-offset-2"
          href={href} target="_blank" rel="noopener noreferrer"><span className="field-mark">{title}</span></a> : <strong style={fieldStyle(card.titleStyle)} className="[overflow-wrap:anywhere] card-title"><span className="field-mark">{title}</span></strong>}
      </div>}
    {!showEditor && showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
      <CardCaption card={card} onClose={() => setCaption(false)} />
    </div>}
  </CardFrame>;
}
