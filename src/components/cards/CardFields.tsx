import { clipboardTitle } from '../../lib/mediaTitle';
import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Card, TextStyle } from '../../types/workspace';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { field } from './CardFrame';
import { CardText, FieldFormat, fieldStyle } from './FieldFormat';

export function CardPrompt({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return <span className="card-hint pointer-events-none flex flex-col items-center justify-center gap-1.5 text-center">
    <Icon size={18} strokeWidth={1.5} aria-hidden="true" />{children}
  </span>;
}

export function SourceFields({ media = false, focus, url, setURL, title, setTitle, style, save }: {
  media?: boolean; focus: boolean; url: string; setURL: (value: string) => void;
  title: string; setTitle: (value: string) => void; style?: TextStyle; save: (style: TextStyle) => void;
}) {
  return <>
    <input data-card-primary autoFocus={focus} aria-label={media ? '媒体链接' : '链接地址'}
      placeholder={media ? '粘贴音视频链接' : '粘贴网页链接'}
      title={media ? '粘贴 B 站、YouTube、网易云或音视频直链' : undefined}
      onPaste={event => {
        const { selectionStart, selectionEnd } = event.currentTarget;
        if (title || selectionStart !== 0 || selectionEnd !== url.length) return;
        const pasted = event.clipboardData.getData('text/plain').trim();
        const name = clipboardTitle(event.clipboardData.getData('text/html'), pasted);
        if (name) setTitle(name);
      }}
      inputMode="url" autoComplete="off" spellCheck={false}
      className="dialog-input" value={url} onChange={event => setURL(event.target.value)} />
    <FieldFormat scope="标题" style={style} strong save={save}>
      <input aria-label={media ? '标题' : '链接标题'} placeholder="标题（可选）" className="dialog-input card-title"
        style={fieldStyle(style)} value={title} onChange={event => setTitle(event.target.value)} />
    </FieldFormat>
  </>;
}

export function CardCaption({ card, onClose }: {
  card: Extract<Card, { type: 'media' | 'link' | 'sketch' }>; onClose: () => void;
}) {
  const raw = (card.type === 'link' ? card.description : card.caption) ?? '';
  const saved = raw.trim();
  const [editing, setEditing] = useState(!saved);
  if (!editing) {
    if (!saved) return null;
    return <div style={fieldStyle(card.textStyle)} title="双击编辑说明" tabIndex={0}
      className="block w-full cursor-grab select-none text-left card-caption break-words whitespace-pre-wrap"
      onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); setEditing(true); } }}
      onDoubleClick={event => { event.stopPropagation(); setEditing(true); }}><span className="field-mark">{saved}</span></div>;
  }
  return <CardText card={card}>
    <textarea style={fieldStyle(card.textStyle)} aria-label="说明" rows={2} autoFocus defaultValue={saved} placeholder="添加说明"
      className={field + ' resize-none card-caption'}
      onBlur={event => {
        const next = event.target.value.trim();
        if (next !== raw) useWorkspaceStore.getState().updateCard(card.id,
          card.type === 'link' ? { description: next || undefined } : { caption: next || undefined });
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
