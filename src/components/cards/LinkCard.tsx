import { Captions, Globe, Pencil } from 'lucide-react';
import { useState } from 'react';
import { normalizeURL, useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { LinkCard as Link } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';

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

function LinkEditor({ card, close }: { card: Link; close: () => void }) {
  const [url, setURL] = useState(card.url);
  const [title, setTitle] = useState(card.title);
  function save() {
    const parsed = normalizeURL(url);
    if (parsed.url !== card.url || title !== card.title) {
      useWorkspaceStore.getState().updateCard(card.id, { ...parsed, title,
        faviconUrl: parsed.hostname === card.hostname ? card.faviconUrl : null });
    }
    close();
  }
  return <form className="grid gap-2 p-3" onSubmit={event => { event.preventDefault(); save(); }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) save(); }}>
    <input className={field} aria-label="链接地址" placeholder="输入或粘贴网址..." inputMode="url" value={url} onChange={e => setURL(e.target.value)} />
    <input className={field + ' text-heading font-semibold'} aria-label="链接标题" placeholder="链接标题" value={title} onChange={e => setTitle(e.target.value)} />
    <div className="flex justify-end gap-2">
      <button type="button" className={toolButton + ' px-2 text-ui'} onClick={close}>取消</button>
      <button className={toolButton + ' px-2 text-ui'}>保存</button>
    </div>
  </form>;
}

function LinkCaption({ card, onClose }: { card: Link; onClose: () => void }) {
  const raw = card.description ?? '';
  const saved = raw.trim();
  const [editing, setEditing] = useState(!saved);
  if (!editing) {
    if (!saved) return null;
    return <button type="button" aria-label="编辑备注"
      className="block w-full text-left text-body break-words whitespace-pre-wrap text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
      onClick={() => setEditing(true)}>{saved}</button>;
  }
  return <textarea aria-label="备注" rows={2} autoFocus defaultValue={saved} placeholder="备注"
    className={field + ' resize-none text-body text-[var(--text-secondary)]'}
    onBlur={event => {
      const next = event.target.value.trim();
      if (next !== raw) useWorkspaceStore.getState().updateCard(card.id, { description: next });
      setEditing(false);
      if (!next) onClose();
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Escape') { event.currentTarget.value = saved; event.currentTarget.blur(); }
      if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur(); }
    }} />;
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
    <button type="button" className={toolButton} aria-label="编辑链接" title="编辑链接" onClick={() => setEditing(true)}><Pencil size={13} /></button>
    {!showCaption && <button type="button" className={toolButton} aria-label="添加备注" title="添加备注" onClick={() => setCaption(true)}><Captions size={13} /></button>}
  </>}>
    {showEditor ? <LinkEditor key={card.id} card={card} close={() => setEditing(false)} /> :
      <div className="grid gap-1.5 p-3">
        <div className="flex min-w-0 items-center gap-1.5 text-meta text-[var(--text-muted)]">
          {favicon && failed !== favicon ? <img src={favicon} alt="" width={14} height={14} className="size-3.5 shrink-0 object-contain"
            referrerPolicy="no-referrer" onError={() => setFailed(favicon)} /> : <Globe size={14} aria-label="网站" className="shrink-0" />}
          <span title={card.url} className="truncate">{hostname}</span>
        </div>
        {href ? <a className="w-fit max-w-full text-heading font-semibold break-words text-[var(--text-link)] underline underline-offset-2"
          href={href} target="_blank" rel="noopener noreferrer">{title}</a> : <strong className="break-words text-heading font-semibold">{title}</strong>}
      </div>}
    {!showEditor && showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
      <LinkCaption card={card} onClose={() => setCaption(false)} />
    </div>}
  </CardFrame>;
}
