import { CardCaption, SourceFields } from './CardFields';
import { cancelMediaTitleLookup, fillMediaTitle } from '../../store/mediaTitles';
import { findDuplicateLinkCards, linkIdentityKey, locateExistingCard, type DuplicateLinkMatch } from '../../lib/linkIdentity';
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
  const [duplicate, setDuplicate] = useState<{ url: string; matches: DuplicateLinkMatch[] } | null>(null);

  function commitSave() {
    if (!url.trim()) return;
    const parsed = normalizeURL(url);
    const urlChanged = parsed.url !== card.url;
    if (urlChanged || title !== card.title || titleStyle !== card.titleStyle) {
      const media = resolveMediaLink(parsed.url);
      const sameIdentity = urlChanged && card.url !== ''
        && linkIdentityKey(parsed.url) !== null
        && linkIdentityKey(parsed.url) === linkIdentityKey(card.url);
      const reset = title === card.title && urlChanged && !sameIdentity && (card.autoTitle || title === card.hostname);
      const manual = reset ? '' : title.trim();
      const nextTitle = manual || (media?.provider === 'direct' ? suggestedMediaTitle(media) : '');
      const autoTitle = !manual || (title === card.title && card.autoTitle === true);
      cancelMediaTitleLookup(card.id);
      useWorkspaceStore.getState().updateCard(card.id, {
        ...parsed,
        title: nextTitle,
        autoTitle,
        titleStyle,
        faviconUrl: parsed.hostname === card.hostname ? card.faviconUrl : null,
      }, true);
      if (media && !nextTitle) void fillMediaTitle(card.id, media);
    }
    setDuplicate(null);
    close();
  }

  function save(force = false) {
    if (!url.trim()) return;
    const parsed = normalizeURL(url);
    if (!force && parsed.url !== card.url) {
      const matches = findDuplicateLinkCards(useWorkspaceStore.getState(), parsed.url, { excludeCardId: card.id });
      if (matches.length > 0) {
        setDuplicate({ url: parsed.url, matches });
        return;
      }
    }
    commitSave();
  }

  function cancel() {
    setURL(card.url);
    setTitle(card.title);
    setTitleStyle(card.titleStyle);
    setDuplicate(null);
    close();
  }

  function locateDuplicate() {
    if (!duplicate) return;
    const live = findDuplicateLinkCards(useWorkspaceStore.getState(), duplicate.url, { excludeCardId: card.id });
    const preferred = duplicate.matches[0];
    const target = (preferred && live.find(item => item.card.id === preferred.card.id)) ?? live[0];
    if (!target) {
      setDuplicate({ url: duplicate.url, matches: [] });
      return;
    }
    cancel();
    locateExistingCard(target.card.id);
  }

  const primaryMatch = duplicate?.matches[0];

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
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget) && !duplicate) save(); }}>
    <SourceFields focus={focus} url={url} setURL={value => { setURL(value); if (duplicate) setDuplicate(null); }}
      title={title} setTitle={setTitle} style={titleStyle} save={setTitleStyle} />
    {duplicate && <div role="status" data-duplicate-link-prompt="true"
      className="grid gap-1.5 rounded-(--radius-control) border border-(--border-card) bg-(--bg-column-slot) p-2 text-meta">
      <p className="font-medium text-(--text-primary)">{primaryMatch ? '工作区已收藏相同链接' : '原收藏卡片已删除'}</p>
      <p className="truncate text-(--text-secondary)">
        {primaryMatch
          ? primaryMatch.title + ' · ' + primaryMatch.location + (duplicate.matches.length > 1 ? '（共 ' + duplicate.matches.length + ' 处）' : '')
          : '可直接继续保存，或取消修改'}
      </p>
      <div className="flex flex-wrap justify-end gap-1.5">
        {primaryMatch && <button type="button" className="editor-tool editor-save" onClick={locateDuplicate}>定位旧卡</button>}
        <button type="button" className={primaryMatch ? toolButton + ' px-2 text-meta' : 'editor-tool editor-save'}
          onClick={() => save(true)}>继续保存</button>
        <button type="button" className={toolButton + ' px-2 text-meta'} onClick={() => setDuplicate(null)}>取消</button>
      </div>
    </div>}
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
    <button type="button" className={toolButton} data-card-primary aria-label="编辑链接" data-tooltip="编辑链接" onClick={() => setEditing(true)}><Pencil size={13} /></button>
    {!showCaption && <button type="button" className={toolButton} aria-label="添加说明" data-tooltip="添加说明" onClick={() => setCaption(true)}><Captions size={13} /></button>}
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
