import { CardText, fieldStyle } from './FieldFormat';
import { Captions, Film, Pencil, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { deleteAsset, getAssetObjectURL, putAsset } from '../../lib/idb';
import { classifyLocalMedia, resolveMediaEmbed, suggestedMediaTitle, type MediaEmbed } from '../../lib/mediaEmbed';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { MediaCard as MediaData } from '../../types/workspace';
import { CardFrame, field, toolButton, type CardProps } from './CardFrame';

const fileAccept = 'audio/*,video/*,.mp3,.wav,.ogg,.m4a,.mp4,.webm,.mov,.m4v,.ogv';

function keepPlayback(event: PointerEvent<HTMLElement>) {
  event.stopPropagation();
}

function kindLabel(card: MediaData, embed: MediaEmbed | null) {
  if (card.assetId) return card.mediaKind === 'video' ? '本地视频' : '本地音频';
  switch (embed?.provider) {
    case 'bilibili': return '哔哩哔哩';
    case 'youtube': return 'YouTube';
    case 'netease': return '网易云音乐';
    case 'direct': return embed.mediaKind === 'video' ? '视频直链' : '音频直链';
    default: return card.mediaKind === 'video' ? '视频' : '音频';
  }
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
    return <div className="overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]" onPointerDown={keepPlayback}>
      <video src={url} controls playsInline preload="metadata" aria-label={label} onError={() => setFailed(true)}
        className="aspect-video w-full object-contain" />
    </div>;
  }
  return <div className="px-3 pt-3" onPointerDown={keepPlayback}>
    <audio src={url} controls preload="metadata" aria-label={label} onError={() => setFailed(true)} className="w-full" />
  </div>;
}

function RemoteMedia({ embed, title }: { embed: MediaEmbed; title: string }) {
  const [failed, setFailed] = useState(false);
  const label = title.trim() || suggestedMediaTitle(embed);
  if (embed.provider === 'netease') {
    return <div className="h-[66px] overflow-hidden" onPointerDown={keepPlayback}>
      <iframe title={label} src={embed.embedUrl} className="block h-[66px] w-full border-0" loading="lazy" />
    </div>;
  }
  if (embed.mediaKind === 'audio') {
    if (failed) return <p role="status" className="px-3 py-4 text-center text-meta text-[var(--text-secondary)]">无法播放</p>;
    return <div className="px-3 pt-3" onPointerDown={keepPlayback}>
      <audio controls preload="metadata" src={embed.embedUrl} aria-label={label} onError={() => setFailed(true)} className="w-full" />
    </div>;
  }
  if (embed.provider === 'direct') {
    if (failed) return <p role="status" className="px-3 py-6 text-center text-meta text-[var(--text-secondary)]">无法播放</p>;
    return <div className="overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]" onPointerDown={keepPlayback}>
      <video controls playsInline preload="metadata" src={embed.embedUrl} aria-label={label} onError={() => setFailed(true)}
        className="aspect-video w-full object-contain" />
    </div>;
  }
  return <div className="relative aspect-video overflow-hidden rounded-t-[var(--radius-card)] bg-[var(--bg-column-slot)]" onPointerDown={keepPlayback}>
    <iframe title={label} src={embed.embedUrl} className="absolute inset-0 size-full border-0" loading="lazy" allowFullScreen
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen" />
  </div>;
}

function MediaCaption({ card, onClose }: { card: MediaData; onClose: () => void }) {
  const raw = card.caption ?? '';
  const saved = raw.trim();
  const [editing, setEditing] = useState(!saved);
  if (!editing) {
    if (!saved) return null;
    return <div style={fieldStyle(card.textStyle)} title="双击编辑说明"
      className="block w-full cursor-grab select-none text-left text-body break-words whitespace-pre-wrap text-[var(--text-secondary)]"
      onDoubleClick={event => { event.stopPropagation(); setEditing(true); }}>{saved}</div>;
  }
  return <CardText card={card}>
    <textarea style={fieldStyle(card.textStyle)} aria-label="说明" rows={2} autoFocus defaultValue={saved} placeholder="说明"
      className={field + ' resize-none text-body text-[var(--text-secondary)]'}
      onBlur={event => {
        const next = event.target.value.trim();
        if (next !== raw) useWorkspaceStore.getState().updateCard(card.id, { caption: next || undefined });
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

function SourceForm({ initialUrl, initialTitle, titleRef, busy, error, canCancel, onEmbed, onPick, onCancel, onDirty }: {
  initialUrl: string;
  initialTitle: string;
  titleRef: { current: string };
  busy: boolean;
  error: string | null;
  canCancel: boolean;
  onEmbed: (url: string, title: string) => void;
  onPick: () => void;
  onCancel: () => void;
  onDirty: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState(initialTitle);
  titleRef.current = title;
  return <div className="grid">
    <div className="flex cursor-grab select-none items-center gap-1.5 border-b border-[var(--border-card)] px-3 py-1.5 text-ui font-medium text-[var(--text-secondary)]">
      <Film size={13} aria-hidden="true" />
      <span>音视频</span>
    </div>
    <form className="grid min-w-0 gap-2 p-3" onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229 || busy) return;
      event.stopPropagation();
      if (canCancel) onCancel();
      else if (event.target instanceof HTMLElement) event.target.blur();
    }} onSubmit={event => { event.preventDefault(); onEmbed(url, title); }}>
    <input data-card-primary autoFocus={canCancel} aria-label="媒体链接" placeholder="粘贴音频或视频链接" title="粘贴 B 站、YouTube、网易云或音视频直链" inputMode="url" autoComplete="off" spellCheck={false}
      className="dialog-input" value={url} onChange={event => { setUrl(event.target.value); onDirty(); }} />
    <input aria-label="标题" placeholder="标题" className="dialog-input" value={title}
      onChange={event => setTitle(event.target.value)} />
    {error && <p role="alert" className="text-meta text-[var(--accent-danger)]">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={toolButton + ' gap-1 px-1.5 text-ui disabled:opacity-40'} disabled={busy} onClick={onPick}>
        <Upload size={13} />上传本地音频/视频
      </button>
      <span className="flex gap-1">
        {canCancel && <button type="button" className={toolButton + ' px-2 text-ui'} onClick={onCancel}>取消</button>}
        <button className="editor-tool editor-save" disabled={busy}>嵌入</button>
      </span>
    </div>
    </form>
  </div>;
}

function Playback({ card, embed }: { card: MediaData; embed: MediaEmbed | null }) {
  const [editingTitle, setEditingTitle] = useState(false);
  const saved = card.title.trim();
  return <>
    {card.assetId ? <LocalMedia key={card.assetId} assetId={card.assetId} kind={card.mediaKind} title={card.title} /> :
      embed ? <RemoteMedia key={embed.embedUrl} embed={embed} title={card.title} /> : null}
    <div className="grid min-w-0 cursor-grab select-none gap-1 px-3 py-2">
      <p className="text-meta text-[var(--text-muted)]">{kindLabel(card, embed)}</p>
      {editingTitle ? <input aria-label="标题" autoFocus defaultValue={card.title}
        className={field + ' cursor-text select-text text-heading font-semibold'}
        onPointerDown={event => event.stopPropagation()}
        onBlur={event => {
          const next = event.target.value.trim();
          if (next !== card.title) useWorkspaceStore.getState().updateCard(card.id, { title: next });
          setEditingTitle(false);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.currentTarget.value = card.title; event.currentTarget.blur(); }
        }} /> :
        <div title="双击编辑标题"
          className={'block w-full min-w-0 truncate text-left text-heading ' +
            (saved ? 'font-semibold' : 'font-normal text-[var(--text-muted)]')}
          onDoubleClick={event => { event.stopPropagation(); setEditingTitle(true); }}>{saved || '添加标题'}</div>}
      {embed && <a className="w-fit max-w-full truncate text-ui text-[var(--text-link)] underline underline-offset-2"
        href={embed.sourceUrl} target="_blank" rel="noopener noreferrer">打开原链接</a>}
    </div>
  </>;
}

export function MediaCard({ card, ...frame }: CardProps<MediaData>) {
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef(card.title);
  const embed = card.url ? resolveMediaEmbed(card.url) : null;
  const playable = Boolean(card.assetId) || Boolean(embed);
  const [editing, setEditing] = useState(false);
  const [captionOn, setCaptionOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const showForm = editing || !playable;
  const showCaption = captionOn || Boolean(card.caption?.trim());

  function saveLink(raw: string, title: string) {
    const resolved = resolveMediaEmbed(raw);
    if (!resolved) { setError('无法识别该链接'); return; }
    useWorkspaceStore.getState().updateCard(card.id, {
      url: resolved.sourceUrl,
      mediaKind: resolved.mediaKind,
      title: title.trim() || suggestedMediaTitle(resolved),
      assetId: undefined,
      ...(resolved.mediaKind === 'video' && card.width <= 240 ? { width: 360 } : {}),
    });
    setError(null);
    setEditing(false);
  }

  async function upload(file: File) {
    if (busy) return;
    const kind = classifyLocalMedia(file.name, file.type);
    if (!kind) { setError('请选择音频或视频文件'); return; }
    const assetId = crypto.randomUUID();
    setBusy(true);
    setError(null);
    try {
      await putAsset({ id: assetId, mimeType: kind.mimeType, blob: file, width: 0, height: 0, createdAt: Date.now() });
      const typed = (showForm ? titleRef.current : card.title).trim();
      useWorkspaceStore.getState().updateCard(card.id, {
        assetId,
        mediaKind: kind.mediaKind,
        url: '',
        title: typed || fileStem(file.name) || '本地媒体',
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

  return <CardFrame card={card} {...frame} actions={!showForm && <>
    <button type="button" className={toolButton} data-card-primary aria-label="更换链接" title="更换链接" onClick={() => { setError(null); setEditing(true); }}>
      <Pencil size={13} />
    </button>
    <button type="button" className={toolButton} aria-label="上传本地音频/视频" title="上传本地音频/视频" disabled={busy}
      onClick={() => fileRef.current?.click()}>
      <Upload size={13} />
    </button>
    {!showCaption && <button type="button" className={toolButton} aria-label="添加说明" title="添加说明" onClick={() => setCaptionOn(true)}>
      <Captions size={13} />
    </button>}
  </>}>
    {showForm ? <SourceForm key={card.url + '\n' + String(editing)} initialUrl={card.url} initialTitle={card.title} titleRef={titleRef}
      busy={busy} error={error} canCancel={playable} onEmbed={saveLink} onPick={() => fileRef.current?.click()}
      onCancel={() => { setError(null); setEditing(false); }} onDirty={() => setError(null)} /> :
      <>
        <Playback card={card} embed={embed} />
        {error && <p role="alert" className="px-3 pb-2 text-meta text-[var(--accent-danger)]">{error}</p>}
      </>}
    {showCaption && <div className="border-t border-[var(--border-card)] px-3 py-2">
      <MediaCaption card={card} onClose={() => setCaptionOn(false)} />
    </div>}
    <input ref={fileRef} type="file" accept={fileAccept} className="hidden" tabIndex={-1} aria-hidden="true" onChange={onFile} />
  </CardFrame>;
}
