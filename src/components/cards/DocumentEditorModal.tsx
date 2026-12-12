import { FieldFormat, fieldStyle } from './FieldFormat';
import { X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { DocumentCard, TextStyle } from '../../types/workspace';
import { countDocumentChars, countDocumentWords } from './DocumentCard';

type Block =
  | { kind: 'h'; level: 1 | 2 | 3; text: string }
  | { kind: 'p'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'code'; text: string };

const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

function inlineNodes(source: string, key: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = new RegExp(INLINE.source, 'g');
  let last = 0;
  let index = 0;
  for (const match of source.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(source.slice(last, start));
    const id = key + '-' + index++;
    if (match[1] !== undefined) nodes.push(<code key={id} className="rounded-sm bg-(--bg-column-slot) px-1 font-mono text-[0.92em]">{match[1]}</code>);
    else if (match[2] !== undefined) nodes.push(<strong key={id}>{match[2]}</strong>);
    else if (match[3] !== undefined) nodes.push(<em key={id}>{match[3]}</em>);
    else if (match[4] && match[5]) nodes.push(<a key={id} href={match[5]} target="_blank" rel="noreferrer noopener" className="text-(--text-link) underline underline-offset-2">{match[4]}</a>);
    last = start + match[0].length;
  }
  if (last < source.length) nodes.push(source.slice(last));
  return nodes;
}

function structural(line: string) {
  return line.startsWith('```') || line.startsWith('>') || /^(#{1,3})[ \t]+/.test(line) || /^[-*][ \t]+/.test(line) || /^\d+[.)][ \t]+/.test(line);
}

function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (line.startsWith('```')) {
      const collected: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) collected.push(lines[i++]);
      if (i < lines.length) i += 1;
      blocks.push({ kind: 'code', text: collected.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})[ \t]+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      blocks.push({ kind: 'h', level: level === 1 || level === 2 || level === 3 ? level : 1, text: heading[2] });
      i += 1;
      continue;
    }
    if (/^[-*][ \t]+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*][ \t]+/.test(lines[i])) items.push(lines[i++].replace(/^[-*][ \t]+/, ''));
      blocks.push({ kind: 'ul', items });
      continue;
    }
    if (/^\d+[.)][ \t]+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)][ \t]+/.test(lines[i])) items.push(lines[i++].replace(/^\d+[.)][ \t]+/, ''));
      blocks.push({ kind: 'ol', items });
      continue;
    }
    if (line.startsWith('>')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) quote.push(lines[i++].replace(/^>[ \t]?/, ''));
      blocks.push({ kind: 'quote', lines: quote });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !structural(lines[i])) paragraph.push(lines[i++]);
    blocks.push({ kind: 'p', lines: paragraph });
  }
  return blocks;
}

function Lines({ lines, id }: { lines: string[]; id: string }) {
  return <>{lines.map((line, index) => <span key={id + index}>{index > 0 && <br />}{inlineNodes(line, id + index)}</span>)}</>;
}

function MarkdownPreview({ source }: { source: string }) {
  if (!source.trim()) return <p className="text-(--text-muted)">还没有正文</p>;
  return <div className="space-y-4 break-words [overflow-wrap:anywhere]">
    {parseMarkdown(source).map((block, index) => {
      const id = 'md-' + index;
      if (block.kind === 'h') {
        const Tag = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';
        const size = block.level === 1 ? 'text-[1.5rem]' : block.level === 2 ? 'text-[1.25rem]' : 'text-[1.05rem]';
        return <Tag key={id} className={size + ' font-semibold leading-[1.35]'}>{inlineNodes(block.text, id)}</Tag>;
      }
      if (block.kind === 'ul') return <ul key={id} className="list-disc space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}>{inlineNodes(item, id + itemIndex)}</li>)}</ul>;
      if (block.kind === 'ol') return <ol key={id} className="list-decimal space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}>{inlineNodes(item, id + itemIndex)}</li>)}</ol>;
      if (block.kind === 'quote') return <blockquote key={id} className="border-l-2 border-(--border-card) pl-3 text-(--text-secondary)"><Lines lines={block.lines} id={id} /></blockquote>;
      if (block.kind === 'code') return <pre key={id} className="overflow-x-auto rounded-(--radius-control) bg-(--bg-column-slot) px-3 py-2 font-mono text-body leading-[1.6] whitespace-pre">{block.text}</pre>;
      return <p key={id}><Lines lines={block.lines} id={id} /></p>;
    })}
  </div>;
}

const modeButton = 'option-tab';

export function DocumentEditorModal({ card, onClose }: { card: DocumentCard; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const dirty = useRef(false);
  const closed = useRef(false);
  const closeRef = useRef<() => void>(() => {});
  const [preview, setPreview] = useState(false);
  const [titleEdited, setTitleEdited] = useState(false);
  // Existing documents can store the default label as their actual title.
  const titleValue = !titleEdited && card.title === '未命名文档' ? '' : card.title;
  const words = countDocumentWords(card.body);
  const chars = countDocumentChars(card.body);

  function save(patch: { title?: string; body?: string; titleStyle?: TextStyle }) {
    dirty.current = true;
    useWorkspaceStore.getState().updateCard(card.id, patch, false);
  }

  function close() {
    if (closed.current) return;
    closed.current = true;
    if (dirty.current) useWorkspaceStore.getState().updateCard(card.id, { title: card.title, body: card.body }, true);
    onClose();
  }
  closeRef.current = close;

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();
    function onKey(event: KeyboardEvent) {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        closeRef.current();
      }
    }
    dialog.addEventListener('keydown', onKey);
    return () => {
      dialog.removeEventListener('keydown', onKey);
      dialog.close();
    };
  }, []);

  const dialog = <dialog ref={ref} aria-label="编辑长文档"
    className="dialog-surface fixed inset-0 m-auto h-[86dvh] w-[calc(100vw-2rem)] max-w-3xl"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) close();
    }}
    onPointerDown={event => event.stopPropagation()}
    onDoubleClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault();
        close();
      }
    }}
    onKeyUp={event => event.stopPropagation()}
    onPaste={event => event.stopPropagation()}>
    <header className="flex shrink-0 flex-wrap items-start gap-3 border-b border-(--border-chrome) px-5 py-5 sm:px-8 sm:py-6">
      <div className="min-w-0 flex-1 basis-52">
        <FieldFormat scope="标题" strong style={card.titleStyle} save={titleStyle => save({ titleStyle })}>
          <input style={fieldStyle(card.titleStyle)} data-dialog-focus aria-label="文档标题" placeholder="未命名文档" autoComplete="off" value={titleValue}
            className="w-full min-w-0 bg-transparent text-[1.75rem] font-semibold leading-[1.25] tracking-[-0.02em] outline-none placeholder:text-(--text-muted) focus:placeholder:opacity-0 focus-visible:shadow-[inset_0_-1px_var(--accent-primary)]"
            onChange={event => {
              setTitleEdited(true);
              save({ title: event.target.value });
            }} />
        </FieldFormat>
        <p className="mt-1 text-meta text-(--text-muted) tabular-nums">{words} 字 · {chars} 字符</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <div role="group" aria-label="写作模式" className="option-strip">
          <button type="button" aria-pressed={!preview} className={modeButton} onClick={() => setPreview(false)}>编辑</button>
          <button type="button" aria-pressed={preview} className={modeButton} onClick={() => setPreview(true)}>预览</button>
        </div>
        <button type="button" aria-label="关闭" title="关闭" className="dialog-close" onClick={close}><X size={16} /></button>
      </div>
    </header>
    {preview
      ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 text-heading sm:px-8 leading-[1.75]"><MarkdownPreview source={card.body} /></div>
      : <textarea aria-label="正文" placeholder="从这里开始写作" value={card.body}
        className="min-h-0 w-full flex-1 resize-none bg-transparent px-5 py-6 text-heading sm:px-8 leading-[1.75] outline-none placeholder:text-(--text-muted)"
        onChange={event => save({ body: event.target.value })} />}
  </dialog>;

  return typeof document === 'undefined' ? null : createPortal(dialog, document.body);
}
