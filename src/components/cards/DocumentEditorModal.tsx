import { FieldFormat, fieldStyle } from './FieldFormat';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  editorText,
  extractDocumentOutline,
  loadDocumentReading,
  outlineLabel,
  parseDocumentMarkdown,
  positionFromScroll,
  readingFromEditor,
  settlePreviewReading,
  resolveReadingPosition,
  saveDocumentReading,
  sourceToEditorOffset,
  type DocumentReadingPosition,
  type OutlineHeading,
} from '../../lib/documentOutline';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { DocumentCard, TextStyle } from '../../types/workspace';
import { countDocumentChars, countDocumentWords } from './DocumentCard';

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

function Lines({ lines, id }: { lines: string[]; id: string }) {
  return <>{lines.map((line, index) => <span key={id + index}>{index > 0 && <br />}{inlineNodes(line, id + index)}</span>)}</>;
}

function MarkdownPreview({ source }: { source: string }) {
  if (!source.trim()) return <p className="text-(--text-muted)">还没有正文</p>;
  return <div className="space-y-4 break-words [overflow-wrap:anywhere]">
    {parseDocumentMarkdown(source).map(block => {
      const id = 'md-' + block.offset;
      if (block.kind === 'h') {
        const Tag = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';
        const size = block.level === 1 ? 'text-[1.5rem]' : block.level === 2 ? 'text-[1.25rem]' : 'text-[1.05rem]';
        return <Tag key={id} id={'document-section-' + block.offset} data-outline-offset={block.offset} className={size + ' font-semibold leading-[1.35]'}>{inlineNodes(block.text, id)}</Tag>;
      }
      if (block.kind === 'ul') return <ul key={id} className="list-disc space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}>{inlineNodes(item, id + itemIndex)}</li>)}</ul>;
      if (block.kind === 'ol') return <ol key={id} className="list-decimal space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}>{inlineNodes(item, id + itemIndex)}</li>)}</ol>;
      if (block.kind === 'quote') return <blockquote key={id} className="border-l-2 border-(--border-card) pl-3 text-(--text-secondary)"><Lines lines={block.lines} id={id} /></blockquote>;
      if (block.kind === 'code') return <pre key={id} className="overflow-x-auto rounded-(--radius-control) bg-(--bg-column-slot) px-3 py-2 font-mono text-body leading-[1.6] whitespace-pre">{block.text}</pre>;
      return <p key={id}><Lines lines={block.lines} id={id} /></p>;
    })}
  </div>;
}

function placeReadingCaret(textarea: HTMLTextAreaElement, source: string, offset: number, focus: boolean) {
  const clamped = Math.max(0, Math.min(sourceToEditorOffset(source, offset), textarea.value.length));
  const active = document.activeElement;
  textarea.setSelectionRange(clamped, clamped);
  const style = getComputedStyle(textarea);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'anywhere';
  mirror.style.boxSizing = 'border-box';
  mirror.style.width = textarea.clientWidth + 'px';
  mirror.style.font = style.font;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.padding = style.padding;
  mirror.style.lineHeight = style.lineHeight;
  mirror.textContent = textarea.value.slice(0, clamped);
  document.body.append(mirror);
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const top = mirror.offsetHeight;
  mirror.remove();
  if (focus) textarea.focus({ preventScroll: true });
  else if (active instanceof HTMLElement && document.activeElement !== active) active.focus({ preventScroll: true });
  textarea.scrollTop = Math.max(0, top - paddingTop - textarea.clientHeight / 3);
}

function scrollPreviewTo(container: HTMLElement, offset: number) {
  const nodes = [...container.querySelectorAll<HTMLElement>('[data-outline-offset]')];
  let target: HTMLElement | null = null;
  for (const node of nodes) {
    if (Number(node.dataset.outlineOffset) <= offset) target = node;
    else break;
  }
  if (!target) {
    container.scrollTop = 0;
    return;
  }
  const delta = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  container.scrollTop = Math.max(0, container.scrollTop + delta - 4);
}

interface PreviewMark { offset: number; top: number }

/** Content Y of each heading, so a later scroll can be read from scrollTop alone. */
function measurePreview(container: HTMLElement): PreviewMark[] {
  const origin = container.getBoundingClientRect().top - container.scrollTop;
  const marks: PreviewMark[] = [];
  for (const node of container.querySelectorAll<HTMLElement>('[data-outline-offset]')) {
    const offset = Number(node.dataset.outlineOffset);
    if (Number.isFinite(offset)) marks.push({ offset, top: node.getBoundingClientRect().top - origin });
  }
  return marks;
}

function sectionFromMarks(scrollTop: number, marks: readonly PreviewMark[]) {
  const edge = scrollTop + 8;
  let offset = 0;
  for (const mark of marks) {
    if (mark.top <= edge) offset = mark.offset;
    else break;
  }
  return offset;
}

const modeButton = 'option-tab';
const quietButton = 'inline-flex h-8 cursor-pointer items-center rounded-(--radius-control) px-2.5 text-ui text-(--text-secondary) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary) aria-expanded:bg-(--accent-primary-soft) aria-expanded:text-(--text-primary)';

function OutlineBar({ onClose }: { onClose: () => void }) {
  return <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
    <p className="text-meta text-(--text-muted)">目录</p>
    <button type="button" aria-label="收起目录" className="grid size-7 cursor-pointer place-items-center rounded-(--radius-control) text-(--text-muted) hover:bg-(--bg-hover) hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-(--accent-primary)" onClick={onClose}>
      <X size={14} />
    </button>
  </div>;
}

function OutlineList({ entries, anchor, onJump }: { entries: OutlineHeading[]; anchor: number; onJump: (offset: number) => void }) {
  return <nav aria-label="文档目录" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
    <ol className="flex flex-col gap-0.5">
      {entries.map(entry => {
        const current = entry.offset === anchor;
        const pad = entry.level === 1 ? 'pl-2' : entry.level === 2 ? 'pl-5' : 'pl-8';
        return <li key={entry.offset}>
          <button type="button" data-outline-offset={entry.offset} data-outline-occurrence={entry.occurrence}
            aria-current={current ? 'location' : undefined}
            aria-label={outlineLabel(entry, entries)}
            className={'w-full cursor-pointer truncate rounded-(--radius-control) py-1.5 pr-2 text-left text-ui hover:bg-(--bg-hover) focus-visible:outline-2 focus-visible:outline-(--accent-primary) ' +
              pad + (current ? ' bg-(--accent-primary-soft) text-(--text-primary)' : ' text-(--text-secondary)')}
            onClick={() => onJump(entry.offset)}>
            {entry.text.trim() || '空标题'}
          </button>
        </li>;
      })}
    </ol>
  </nav>;
}

export function DocumentEditorModal({ card, onClose }: { card: DocumentCard; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const closed = useRef(false);
  const closeRef = useRef<() => void>(() => {});
  const positionRef = useRef<DocumentReadingPosition>({ anchor: 0, offset: 0 });
  const readyRef = useRef(false);
  const movedRef = useRef(false);
  const suspend = useRef(false);
  const jump = useRef<{ offset: number; focus: boolean } | null>(null);
  const sourceRef = useRef(card.body);
  const previewMarks = useRef<PreviewMark[]>([]);
  const placedScroll = useRef<number | null>(null);
  const typedCaret = useRef<number | null>(null);
  const narrowRef = useRef(true);
  sourceRef.current = card.body;
  const [preview, setPreview] = useState(false);
  const [titleEdited, setTitleEdited] = useState(false);
  const [ready, setReady] = useState(false);
  const [jumpEpoch, setJumpEpoch] = useState(0);
  const [position, setPosition] = useState<DocumentReadingPosition>({ anchor: 0, offset: 0 });
  const [narrow, setNarrow] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(false);
  // Existing documents can store the default label as their actual title.
  const titleValue = !titleEdited && card.title === '未命名文档' ? '' : card.title;
  const words = countDocumentWords(card.body);
  const chars = countDocumentChars(card.body);
  const entries = extractDocumentOutline(card.body);
  const showSidebar = entries.length > 0 && outlineOpen && !narrow;
  const showOverlay = entries.length > 0 && outlineOpen && narrow;

  function save(patch: { title?: string; body?: string; titleStyle?: TextStyle }) {
    dirty.current = true;
    useWorkspaceStore.getState().updateCard(card.id, patch, false);
  }

  function close() {
    if (closed.current) return;
    closed.current = true;
    if (preview) adoptPreviewReading();
    if (readyRef.current) void saveDocumentReading(card.id, positionRef.current);
    if (dirty.current) useWorkspaceStore.getState().updateCard(card.id, { title: card.title, body: card.body }, true);
    onClose();
  }
  closeRef.current = close;

  function remember(next: DocumentReadingPosition) {
    if (positionRef.current.anchor === next.anchor && positionRef.current.offset === next.offset) return;
    positionRef.current = next;
    setPosition(next);
  }

  function rememberSource(source: string, offset: number) {
    remember(positionFromScroll(source, offset));
  }

  function adoptPreviewReading() {
    const scroller = previewRef.current;
    const marks = previewMarks.current;
    if (!scroller || !marks.length) return;
    const next = settlePreviewReading(
      positionRef.current,
      placedScroll.current,
      scroller.scrollTop,
      sectionFromMarks(scroller.scrollTop, marks),
      sourceRef.current,
    );
    positionRef.current = next;
    setPosition(next);
  }

  function jumpTo(offset: number) {
    typedCaret.current = null;
    const next = positionFromScroll(card.body, offset);
    movedRef.current = true;
    positionRef.current = next;
    setPosition(next);
    jump.current = { offset: next.offset, focus: !preview };
    setJumpEpoch(epoch => epoch + 1);
    void saveDocumentReading(card.id, next);
  }

  function showMode(nextPreview: boolean) {
    typedCaret.current = null;
    if (preview && !nextPreview) adoptPreviewReading();
    setPreview(nextPreview);
    jump.current = { offset: positionRef.current.offset, focus: false };
    setJumpEpoch(epoch => epoch + 1);
  }

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus();
    const applyWidth = () => {
      const isNarrow = dialog.getBoundingClientRect().width < 720;
      setNarrow(isNarrow);
      if (isNarrow && !narrowRef.current) setOutlineOpen(false);
      if (!isNarrow && narrowRef.current) setOutlineOpen(true);
      narrowRef.current = isNarrow;
    };
    applyWidth();
    const observer = new ResizeObserver(applyWidth);
    observer.observe(dialog);
    function onKey(event: KeyboardEvent) {
      event.stopPropagation();
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault();
        closeRef.current();
      }
    }
    dialog.addEventListener('keydown', onKey);
    return () => {
      observer.disconnect();
      dialog.removeEventListener('keydown', onKey);
      dialog.close();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const id = card.id;
    // Restore against the body at open. Later edits update the caret in place and must not reload.
    const source = card.body;
    movedRef.current = false;
    readyRef.current = false;
    setReady(false);
    void loadDocumentReading(id).then(stored => {
      if (cancelled) return;
      readyRef.current = true;
      setReady(true);
      if (movedRef.current) return;
      const next = resolveReadingPosition(source, stored);
      positionRef.current = next;
      setPosition(next);
      jump.current = { offset: next.offset, focus: false };
      setJumpEpoch(epoch => epoch + 1);
    });
    return () => {
      cancelled = true;
      if (readyRef.current) void saveDocumentReading(id, positionRef.current);
      readyRef.current = false;
    };
    // Body is read once per document so later keystrokes do not reload storage and move the caret.
  }, [card.id]);

  useEffect(() => {
    if (!ready) return;
    const id = card.id;
    const handle = window.setTimeout(() => { void saveDocumentReading(id, positionRef.current); }, 200);
    return () => window.clearTimeout(handle);
  }, [ready, card.id, position]);

  useLayoutEffect(() => {
    const pending = jump.current;
    if (!ready || !pending) return;
    suspend.current = true;
    if (preview) {
      if (previewRef.current) {
        scrollPreviewTo(previewRef.current, pending.offset);
        placedScroll.current = previewRef.current.scrollTop;
      }
    } else if (bodyRef.current) placeReadingCaret(bodyRef.current, sourceRef.current, pending.offset, pending.focus);
    jump.current = null;
    const timer = window.setTimeout(() => { suspend.current = false; }, 50);
    return () => {
      window.clearTimeout(timer);
      suspend.current = false;
    };
  }, [ready, jumpEpoch, preview]);

  useLayoutEffect(() => {
    const scroller = previewRef.current;
    if (!preview || !scroller) return;
    const node = scroller;
    previewMarks.current = measurePreview(node);
    function onScroll() {
      if (suspend.current || !readyRef.current || jump.current) return;
      const placed = placedScroll.current;
      if (placed !== null && Math.abs(node.scrollTop - placed) <= 1) return;
      placedScroll.current = null;
      const marks = previewMarks.current;
      if (marks.length) rememberSource(sourceRef.current, sectionFromMarks(node.scrollTop, marks));
    }
    node.addEventListener('scroll', onScroll);
    const observer = new ResizeObserver(() => { previewMarks.current = measurePreview(node); });
    observer.observe(node);
    return () => {
      node.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [preview, ready, card.body]);

  useLayoutEffect(() => {
    const caret = typedCaret.current;
    const area = bodyRef.current;
    if (caret === null || preview || jump.current || !area) return;
    const clamped = Math.max(0, Math.min(caret, area.value.length));
    if (area.selectionStart === clamped && area.selectionEnd === clamped) return;
    area.setSelectionRange(clamped, clamped);
  }, [card.body, preview, jumpEpoch]);

  const dialog = <dialog ref={ref} aria-label="编辑长文档" data-reading-ready={ready ? 'true' : 'false'}
    className={'dialog-surface fixed inset-0 m-auto h-[86dvh] w-[calc(100vw-2rem)] ' + (showSidebar ? 'max-w-5xl' : 'max-w-3xl')}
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
        {entries.length > 0 && <button type="button" className={quietButton} aria-label="目录" aria-expanded={showSidebar || showOverlay} onClick={() => setOutlineOpen(open => !open)}>目录</button>}
        <div role="group" aria-label="写作模式" className="option-strip">
          <button type="button" aria-pressed={!preview} className={modeButton} onClick={() => showMode(false)}>编辑</button>
          <button type="button" aria-pressed={preview} className={modeButton} onClick={() => showMode(true)}>预览</button>
        </div>
        <button type="button" aria-label="关闭" title="关闭" className="dialog-close" onClick={close}><X size={16} /></button>
      </div>
    </header>
    <div className="flex min-h-0 flex-1">
      {showSidebar && <aside data-document-outline="sidebar" className="flex min-h-0 w-52 shrink-0 flex-col border-r border-(--border-chrome) bg-(--bg-column-slot)">
        <OutlineBar onClose={() => setOutlineOpen(false)} />
        <OutlineList entries={entries} anchor={position.anchor} onJump={jumpTo} />
      </aside>}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {showOverlay && <div data-document-outline="overlay" className="tool-popover absolute top-3 left-3 z-20 flex max-h-[min(70%,24rem)] w-56 max-w-[calc(100%-1.5rem)] flex-col">
          <OutlineBar onClose={() => setOutlineOpen(false)} />
          <OutlineList entries={entries} anchor={position.anchor} onJump={jumpTo} />
        </div>}
        {preview
          ? <div ref={previewRef} data-document-preview className="min-h-0 flex-1 overflow-y-auto px-5 py-6 text-heading sm:px-8 leading-[1.75]"><MarkdownPreview source={card.body} /></div>
          : <textarea ref={bodyRef} aria-label="正文" placeholder="从这里开始写作" value={editorText(card.body)}
            className="min-h-0 w-full flex-1 resize-none bg-transparent px-5 py-6 text-heading sm:px-8 leading-[1.75] outline-none placeholder:text-(--text-muted)"
            onChange={event => {
              const editorValue = event.target.value;
              const caret = event.target.selectionStart ?? editorValue.length;
              typedCaret.current = caret;
              // The DOM drops CR from CRLF. Opening or jumping must not rewrite that source.
              if (editorValue !== editorText(card.body)) save({ body: editorValue });
              movedRef.current = true;
              remember(readingFromEditor(card.body, editorValue, caret));
            }}
            onSelect={event => {
              if (suspend.current || !readyRef.current) return;
              remember(readingFromEditor(card.body, event.currentTarget.value, event.currentTarget.selectionStart ?? 0));
            }} />}
      </div>
    </div>
  </dialog>;

  return typeof document === 'undefined' ? null : createPortal(dialog, document.body);
}
