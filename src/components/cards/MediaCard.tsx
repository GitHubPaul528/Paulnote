import { CardCaption, SourceFields } from './CardFields';
import { FieldFormat, fieldStyle } from './FieldFormat';
import { ArrowUpRight, AudioLines, Captions, Film, MousePointer2, Pencil, Upload } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { deleteAsset, getAssetObjectURL, putAsset } from '../../lib/idb';
import { classifyLocalMedia, mediaLabel, resolveMediaLink, suggestedMediaTitle, type MediaEmbed } from '../../lib/mediaEmbed';
import { cancelMediaTitleLookup, fillMediaTitle } from '../../store/mediaTitles';
import { findDuplicateLinkCards, linkIdentityKey, locateExistingCard, type DuplicateLinkMatch } from '../../lib/linkIdentity';
import { sharedTitle } from '../../lib/mediaTitle';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { MediaCard as MediaData } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';

const fileAccept = 'audio/*,video/*,.mp3,.wav,.ogg,.m4a,.mp4,.webm,.mov,.m4v,.ogv';

function kindLabel(card: MediaData, embed: MediaEmbed | null) {
  if (card.assetId) return card.mediaKind === 'video' ? '本地视频' : '本地音频';
  return embed ? mediaLabel(embed) : card.mediaKind === 'video' ? '视频' : '音频';
}

function fileStem(name: string) {
  return name.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '').trim() ?? '';
}

function LocalMedia({ assetId, kind, title }: { assetId: string; kind: MediaData['mediaKind']; title: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    getAssetObjectURL(assetId).then(
      value => { if (current) setUrl(value); },
      () => { if (current) setUrl(null); },
    );
    return () => { current = false; };
  }, [assetId]);
  const label = title.trim() || (kind === 'video' ? '本地视频' : '本地音频');
  if (!url || failed) {
    // Keep the player's footprint during loading so placeholder sizes don't
    // trigger a permanent card offset when restoring a board.
    const size = kind === 'video' ? 'aspect-video w-full' : 'h-[66px]';
    return <p role="status" className={'grid place-items-center px-3 text-center text-meta text-[var(--text-secondary)] ' + size}>
      {url === undefined ? '正在加载…' : '无法播放本地文件'}
    </p>;
  }
  if (kind === 'video') {
    return <div className="overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]">
      <video src={url} controls playsInline preload="metadata" aria-label={label} onError={() => setFailed(true)}
        className="block aspect-video w-full object-contain" />
    </div>;
  }
  return <div className="px-3 pt-3">
    <audio src={url} controls preload="metadata" aria-label={label} onError={() => setFailed(true)} className="block w-full" />
  </div>;
}

// Douyin renders a fixed 324 × 720 panel at the top left even in a larger
// viewport. Scale that panel, leaving the canvas zoom and drag layer alone.
function DouyinPlayer({ src, title }: { src: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useLayoutEffect(() => {
    const player = frame.current!;
    const observer = new ResizeObserver(([entry]) => {
      player.style.transform = 'scale(' + entry.contentRect.width / 324 + ')';
    });
    observer.observe(player.parentElement!);
    return () => observer.disconnect();
  }, []);
  return <div className="relative aspect-[324/720] w-full overflow-hidden rounded-t-[var(--radius-card)] bg-black">
    <iframe ref={frame} title={title} src={src} width={324} height={720} scrolling="no"
      className="absolute left-0 top-0 origin-top-left border-0" loading="lazy" allowFullScreen
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" />
  </div>;
}

function RemoteMedia({ embed, title }: { embed: MediaEmbed; title: string }) {
  const [failed, setFailed] = useState(false);
  const label = title.trim() || suggestedMediaTitle(embed);
  if (embed.provider === 'douyin') return <DouyinPlayer src={embed.embedUrl} title={label} />;
  if (embed.mediaKind === 'audio' && embed.provider !== 'direct') {
    return <div className="overflow-hidden" style={{ height: embed.height }}>
      <iframe title={label} src={embed.embedUrl} allow="encrypted-media; autoplay" className="block size-full border-0" loading="lazy" />
    </div>;
  }
  if (embed.mediaKind === 'audio') {
    if (failed) return <p role="status" className="px-3 py-4 text-center text-meta text-[var(--text-secondary)]">无法播放</p>;
    return <div className="px-3 pt-3">
      <audio controls preload="metadata" src={embed.embedUrl} aria-label={label} onError={() => setFailed(true)} className="block w-full" />
    </div>;
  }
  if (embed.provider === 'direct') {
    if (failed) return <p role="status" className="px-3 py-6 text-center text-meta text-[var(--text-secondary)]">无法播放</p>;
    return <div className="overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]">
      <video controls playsInline preload="metadata" src={embed.embedUrl} aria-label={label} onError={() => setFailed(true)}
        className="block aspect-video w-full object-contain" />
    </div>;
  }
  return <div className={(embed.portrait ? 'aspect-[9/16] max-h-[560px]' : 'aspect-video') + ' relative w-full overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]'}>
    <iframe title={label} src={embed.embedUrl} className="absolute inset-0 size-full border-0" loading="lazy" allowFullScreen
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" />
  </div>;
}

type MediaTitle = Pick<MediaData, 'title' | 'titleStyle'>;

interface PendingMediaDuplicate {
  raw: string;
  title: MediaTitle;
  url: string;
  matches: DuplicateLinkMatch[];
}

function SourceForm({
  initialUrl, initialTitle, titleRef, busy, error, duplicate, canCancel,
  onEmbed, onLocateDuplicate, onConfirmDuplicate, onDismissDuplicate, onPick, onCancel, onDirty,
}: {
  initialUrl: string;
  initialTitle: MediaTitle;
  titleRef: { current: MediaTitle };
  busy: boolean;
  error: string | null;
  duplicate: PendingMediaDuplicate | null;
  canCancel: boolean;
  onEmbed: (url: string, title: MediaTitle) => void;
  onLocateDuplicate: () => void;
  onConfirmDuplicate: () => void;
  onDismissDuplicate: () => void;
  onPick: () => void;
  onCancel: () => void;
  onDirty: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState(initialTitle.title);
  const [titleStyle, setTitleStyle] = useState(initialTitle.titleStyle);
  const external = resolveMediaLink(url)?.provider === 'external';
  const primaryMatch = duplicate?.matches[0];
  titleRef.current = { title, titleStyle };
  return <div className="@container grid grid-cols-1">
    <form className="grid min-w-0 grid-cols-1 gap-2 p-2 @min-[180px]:p-3" onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229 || busy) return;
      event.stopPropagation();
      if (canCancel) onCancel();
      else if (event.target instanceof HTMLElement) event.target.blur();
    }} onSubmit={event => { event.preventDefault(); onEmbed(url, { title, titleStyle }); }}>
      <SourceFields media focus={canCancel} url={url} setURL={value => { setUrl(value); onDirty(); }}
        title={title} setTitle={setTitle} style={titleStyle} save={setTitleStyle} />
      {error && <p role="alert" className="text-meta text-[var(--accent-danger)]">{error}</p>}
      {duplicate && <div role="status" data-duplicate-link-prompt="true"
        className="grid gap-1.5 rounded-(--radius-control) border border-(--border-card) bg-(--bg-column-slot) p-2 text-meta">
        <p className="font-medium text-(--text-primary)">{primaryMatch ? '工作区已收藏相同链接' : '原收藏卡片已删除'}</p>
        <p className="truncate text-(--text-secondary)">
          {primaryMatch
            ? primaryMatch.title + ' · ' + primaryMatch.location + (duplicate.matches.length > 1 ? '（共 ' + duplicate.matches.length + ' 处）' : '')
            : '可直接继续保存，或取消修改'}
        </p>
        <div className="flex flex-wrap justify-end gap-1.5">
          {primaryMatch && <button type="button" className="editor-tool editor-save" onClick={onLocateDuplicate}>定位旧卡</button>}
          <button type="button" className={primaryMatch ? toolButton + ' px-2 text-meta' : 'editor-tool editor-save'}
            onClick={onConfirmDuplicate}>继续保存</button>
          <button type="button" className={toolButton + ' px-2 text-meta'} onClick={onDismissDuplicate}>取消</button>
        </div>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={toolButton + ' gap-1 px-1.5 text-caption disabled:opacity-40'} aria-label="上传本地音频/视频" disabled={busy} onClick={onPick}>
          <Upload size={13} /><span>上传<span className="hidden @min-[165px]:inline">文件</span></span>
        </button>
        <span className="flex flex-wrap gap-1">
          {canCancel && <button type="button" className={toolButton + ' px-2 text-ui'} onClick={onCancel}>取消</button>}
          <button className="editor-tool editor-save" disabled={busy || !url.trim()}>{external ? '保存链接' : '嵌入'}</button>
        </span>
      </div>
    </form>
  </div>;
}

// Cross-origin players consume pointer events. Keep the actual player mounted
// so switching between dragging and playback does not reset playback position.
function Player({ card, embed }: { card: MediaData; embed: MediaEmbed | null }) {
  const [active, setActive] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setActive(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.stopPropagation();
      setActive(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [active]);

  return <div ref={root} className="@container relative min-w-0 select-none" data-media-player>
    <div inert={!active} onPointerDown={event => event.stopPropagation()}>
      {card.assetId ? <LocalMedia assetId={card.assetId} kind={card.mediaKind} title={card.title} /> :
        embed ? <RemoteMedia embed={embed} title={card.title} /> : null}
    </div>
    {!active && <button type="button" data-drag-handle="true" aria-label="操作播放器"
      title="拖动卡片，单击操作播放器"
      className="group/player absolute inset-0 flex touch-none cursor-grab items-start justify-start p-2 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-(--accent-primary)"
      onClick={event => {
        if (event.shiftKey || event.metaKey || event.ctrlKey) return;
        setActive(true);
        if (!event.detail) requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('video,audio,iframe')?.focus());
      }}>
      <span className="tool-popover pointer-events-none hidden @min-[155px]:inline-flex items-center gap-1 px-2 py-1 text-meta opacity-0 group-hover/player:opacity-100 group-focus-visible/player:opacity-100 group-active/player:opacity-0">
        <MousePointer2 size={12} />操作播放器
      </span>
    </button>}
  </div>;
}

function Playback({ card, embed }: { card: MediaData; embed: MediaEmbed | null }) {
  const [editingTitle, setEditingTitle] = useState(false);
  const saved = card.title.trim();
  const sourceOnly = embed && (!saved || (card.autoTitle === undefined && saved === suggestedMediaTitle(embed) && embed.provider !== 'direct'));
  const source = kindLabel(card, embed);
  const Icon = card.mediaKind === 'video' ? Film : AudioLines;
  return <>
    {embed?.provider !== 'external' && <Player key={card.assetId ?? embed?.embedUrl} card={card} embed={embed} />}
    <div className="@container flex min-w-0 touch-none cursor-grab select-none items-center px-2 py-2 active:cursor-grabbing">
      <Icon size={16} className="mx-1 mr-2.5 hidden shrink-0 text-(--text-secondary) @min-[164px]:block" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
        {editingTitle ? <FieldFormat scope="标题" style={card.titleStyle} strong
          save={titleStyle => useWorkspaceStore.getState().updateCard(card.id, { titleStyle })}>
          <input aria-label="标题" autoFocus defaultValue={sourceOnly ? '' : card.title} style={fieldStyle(card.titleStyle)}
            className={field + ' cursor-text select-text card-title'}
            onPointerDown={event => event.stopPropagation()}
            onBlur={event => {
              const next = event.target.value.trim();
              if (next !== card.title && (next || !sourceOnly)) {
                cancelMediaTitleLookup(card.id);
                useWorkspaceStore.getState().updateCard(card.id, { title: next, autoTitle: false });
              }
              setEditingTitle(false);
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
              if (event.key === 'Escape') { event.currentTarget.value = card.title; event.currentTarget.blur(); }
            }} />
        </FieldFormat> :
          <div title="双击编辑标题" style={saved ? fieldStyle(card.titleStyle) : undefined}
            className={'min-w-0 truncate text-left @min-[164px]:line-clamp-2 @min-[164px]:whitespace-normal [overflow-wrap:anywhere] ' +
              (sourceOnly ? 'text-meta text-(--text-muted)' : saved ? 'card-title' : 'card-hint')}
            onDoubleClick={event => { event.stopPropagation(); setEditingTitle(true); }}><span className="field-mark">{sourceOnly ? source : saved || '添加标题'}</span></div>}
        {((!sourceOnly && saved !== source) || editingTitle) && <span className="truncate text-meta text-(--text-muted)">{source}</span>}
      </div>
      {embed && <a className={toolButton + ' shrink-0 @min-[164px]:ml-2'} aria-label="打开原链接" title="打开原链接"
        draggable={false} href={embed.sourceUrl} target="_blank" rel="noopener noreferrer">
        <ArrowUpRight size={16} aria-hidden="true" />
      </a>}
    </div>
  </>;
}

export function MediaCard({ card, ...frame }: CardProps<MediaData>) {
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<MediaTitle>({ title: card.title, titleStyle: card.titleStyle });
  const embed = card.url ? resolveMediaLink(card.url) : null;
  const playable = Boolean(card.assetId) || Boolean(embed);
  const [editing, setEditing] = useState(false);
  const [captionOn, setCaptionOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<PendingMediaDuplicate | null>(null);
  const [busy, setBusy] = useState(false);
  const showForm = editing || !playable;
  const showCaption = captionOn || Boolean(card.caption?.trim());

  function saveLink(raw: string, { title, titleStyle }: MediaTitle, force = false) {
    const resolved = resolveMediaLink(raw);
    if (!resolved) { setError('无法识别该链接'); setDuplicate(null); return; }
    if (!force && resolved.sourceUrl !== card.url) {
      const matches = findDuplicateLinkCards(useWorkspaceStore.getState(), resolved.sourceUrl, { excludeCardId: card.id });
      if (matches.length > 0) {
        setDuplicate({ raw, title: { title, titleStyle }, url: resolved.sourceUrl, matches });
        setError(null);
        return;
      }
    }
    const unchanged = title === card.title;
    const sameIdentity = card.url !== ''
      && linkIdentityKey(resolved.sourceUrl) !== null
      && linkIdentityKey(resolved.sourceUrl) === linkIdentityKey(card.url);
    const previousDefault = embed && card.autoTitle === undefined && title === suggestedMediaTitle(embed);
    const replace = unchanged && (previousDefault || (card.autoTitle && card.url !== resolved.sourceUrl && !sameIdentity));
    const manual = replace ? '' : title.trim();
    const inferred = sharedTitle(raw) || (resolved.provider === 'direct' ? suggestedMediaTitle(resolved) : '');
    const nextTitle = manual || inferred;
    const autoTitle = !manual || (unchanged && card.autoTitle === true);
    cancelMediaTitleLookup(card.id);
    useWorkspaceStore.getState().updateCard(card.id, {
      url: resolved.sourceUrl,
      mediaKind: resolved.mediaKind,
      title: nextTitle,
      autoTitle,
      titleStyle,
      assetId: undefined,
      ...(resolved.provider !== 'external' && card.width <= 240 && (
        resolved.mediaKind === 'video' && !resolved.portrait ? { width: 360 }
        : resolved.mediaKind === 'audio' && resolved.provider !== 'direct' ? { width: 320 } : {}
      )),
    }, true);
    setError(null);
    setDuplicate(null);
    setEditing(false);
    if (!nextTitle) void fillMediaTitle(card.id, resolved);
  }

  function locateDuplicate() {
    if (!duplicate) return;
    const live = findDuplicateLinkCards(useWorkspaceStore.getState(), duplicate.url, { excludeCardId: card.id });
    const preferred = duplicate.matches[0];
    const target = (preferred && live.find(item => item.card.id === preferred.card.id)) ?? live[0];
    if (!target) {
      setDuplicate({ ...duplicate, matches: [] });
      return;
    }
    setError(null);
    setDuplicate(null);
    setEditing(false);
    locateExistingCard(target.card.id);
  }

  async function upload(file: File) {
    if (busy) return;
    const kind = classifyLocalMedia(file.name, file.type);
    if (!kind) { setError('请选择音频或视频文件'); return; }
    const assetId = crypto.randomUUID();
    setBusy(true);
    setError(null);
    setDuplicate(null);
    try {
      await putAsset({ id: assetId, mimeType: kind.mimeType, blob: file, width: 0, height: 0, createdAt: Date.now() });
      const { title, titleStyle } = showForm ? titleRef.current : card;
      cancelMediaTitleLookup(card.id);
      useWorkspaceStore.getState().updateCard(card.id, {
        assetId,
        mediaKind: kind.mediaKind,
        url: '',
        titleStyle,
        title: title.trim() || fileStem(file.name) || '本地媒体',
        autoTitle: false,
        ...(kind.mediaKind === 'video' && card.width <= 240 ? { width: 360 } : {}),
      });
      const saved = useWorkspaceStore.getState().cards[card.id];
      if (!saved || saved.type !== 'media' || saved.assetId !== assetId) {
        await deleteAsset(assetId);
        setError('上传失败，请重试');
        return;
      }
      setEditing(false);
    } catch {
      await deleteAsset(assetId).catch(() => {});
      setError('上传失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void upload(file);
  }

  // Older cards may have a very narrow width or an arbitrary saved height.
  // Preserve their data while fitting the frame to the actual player and caption.
  const fitted = { ...card, width: Math.max(240, card.width), minHeight: undefined };
  return <CardFrame card={fitted} minResizeWidth={240} {...frame} actions={!showForm && <>
    <button type="button" className={toolButton} data-card-primary aria-label="更换链接" data-tooltip="更换链接" onClick={() => { setError(null); setDuplicate(null); setEditing(true); }}>
      <Pencil size={13} />
    </button>
    <button type="button" className={toolButton} aria-label="上传本地音频/视频" data-tooltip="上传本地音频/视频" disabled={busy}
      onClick={() => fileRef.current?.click()}>
      <Upload size={13} />
    </button>
    {!showCaption && <button type="button" className={toolButton} aria-label="添加说明" data-tooltip="添加说明" onClick={() => setCaptionOn(true)}>
      <Captions size={13} />
    </button>}
  </>}>
    {showForm ? <SourceForm key={card.url + '\n' + String(editing)} initialUrl={card.url} initialTitle={card} titleRef={titleRef}
      busy={busy} error={error} duplicate={duplicate} canCancel={playable}
      onEmbed={(raw, next) => saveLink(raw, next, false)}
      onLocateDuplicate={locateDuplicate}
      onConfirmDuplicate={() => { if (duplicate) saveLink(duplicate.raw, duplicate.title, true); }}
      onDismissDuplicate={() => setDuplicate(null)}
      onPick={() => fileRef.current?.click()}
      onCancel={() => { setError(null); setDuplicate(null); setEditing(false); }}
      onDirty={() => { setError(null); setDuplicate(null); }} /> :
      <>
        <Playback card={card} embed={embed} />
        {error && <p role="alert" className="px-3 pb-2 text-meta text-[var(--accent-danger)]">{error}</p>}
      </>}
    {showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
      <CardCaption card={card} onClose={() => setCaptionOn(false)} />
    </div>}
    <input ref={fileRef} type="file" accept={fileAccept} className="hidden" tabIndex={-1} aria-hidden="true" onChange={onFile} />
  </CardFrame>;
}
