import { useLayoutEffect, useRef, useState } from 'react';
import { sanitizeNote } from '../../lib/backup';
import { convertEmptyNoteOnUrlPaste } from '../../lib/convertCard';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import type { NoteCard as Note } from '../../types/workspace';
import { CardFrame, type CardProps } from './CardFrame';
import { highlights, NoteFormatBar, textColors, type FormatState, type Format, type Highlight, type TextColor } from './NoteFormatBar';

const closing: Record<string, string> = {
  '(': ')', '[': ']', '{': '}', '（': '）', '【': '】', '《': '》', '「': '」', '“': '”', '‘': '’',
};

interface Marks { bold?: boolean; color?: TextColor; hl?: Highlight }

export function formatNoteText(text: string, { bold, color, hl }: Marks = {}) {
  let html = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  if (!html) return '';
  if (bold) html = '<strong>' + html + '</strong>';
  const attrs = (color && color !== 'default' ? ' data-color="' + color + '"' : '') + (hl ? ' data-hl="' + hl + '"' : '');
  return attrs ? '<span' + attrs + '>' + html + '</span>' : html;
}

// Native editing commands use CSS colors. Translate them at the editor boundary
// so the persisted document contains only the portable token names.
function readPalette(editor: HTMLElement) {
  const tokens = getComputedStyle(editor);
  const probe = document.createElement('span');
  const colors = new Map<string, TextColor>();
  const backgrounds = new Map<string, Highlight>();
  for (const [name, token] of Object.entries(textColors)) {
    probe.style.color = tokens.getPropertyValue(token).trim();
    colors.set(probe.style.color, name as TextColor);
  }
  for (const [name, token] of Object.entries(highlights)) {
    probe.style.color = tokens.getPropertyValue(token).trim();
    backgrounds.set(probe.style.color, name as Highlight);
  }
  return { colors, backgrounds };
}

function editableHTML(html: string, editor: HTMLElement) {
  const template = document.createElement('template');
  template.innerHTML = sanitizeNote(html);
  const tokens = getComputedStyle(editor);
  for (const span of template.content.querySelectorAll('span')) {
    const color = span.dataset.color as TextColor;
    const hl = span.dataset.hl as Highlight;
    if (Object.hasOwn(textColors, color)) span.style.color = tokens.getPropertyValue(textColors[color]).trim();
    if (Object.hasOwn(highlights, hl)) {
      span.style.backgroundColor = tokens.getPropertyValue(highlights[hl]).trim();
      span.dataset.ink = hl;
    }
    span.removeAttribute('data-color');
    span.removeAttribute('data-hl');
  }
  return template.innerHTML;
}

function serializeEditor(editor: HTMLElement, palette: ReturnType<typeof readPalette>) {
  function serialize(node: Node, inherited: Marks): string {
    if (node.nodeType === Node.TEXT_NODE) return formatNoteText(node.textContent ?? '', inherited);
    if (!(node instanceof HTMLElement)) return '';
    if (node.tagName === 'BR') return '<br>';
    const marks = { ...inherited };
    const weight = node.style.fontWeight;
    if (weight) marks.bold = weight === 'bold' || Number(weight) >= 600;
    else if (node.matches('strong,b')) marks.bold = true;
    const color = node.style.color;
    if (color) marks.color = palette.colors.get(color);
    const bg = node.style.backgroundColor;
    if (bg) marks.hl = palette.backgrounds.get(bg);
    if (bg && marks.hl) node.dataset.ink = marks.hl;
    else if (node.hasAttribute('data-ink')) node.removeAttribute('data-ink');
    const body = Array.from(node.childNodes, child => serialize(child, marks)).join('');
    return node.matches('div,p') ? '<p>' + body + '</p>' : body;
  }
  return Array.from(editor.childNodes, child => serialize(child, {})).join('');
}

function selectedStyle(range: Range, editor: HTMLElement, palette: ReturnType<typeof readPalette>): FormatState {
  function read(node: Node): FormatState {
    const parent = node instanceof HTMLElement ? node : node.parentElement;
    let color: TextColor | undefined;
    let hl: Highlight | undefined;
    for (let el = parent; el && el !== editor; el = el.parentElement) {
      color ??= palette.colors.get(el.style.color);
      hl ??= palette.backgrounds.get(el.style.backgroundColor);
    }
    return { bold: range.collapsed ? document.queryCommandState('bold') :
      Number(getComputedStyle(parent ?? editor).fontWeight) >= 600, color: color ?? 'default', hl };
  }
  const root = range.commonAncestorContainer;
  if (range.collapsed || root.nodeType === Node.TEXT_NODE) return read(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let state: FormatState | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent || !range.intersectsNode(node)) continue;
    if (node === range.startContainer && range.startOffset === node.textContent.length) continue;
    if (node === range.endContainer && range.endOffset === 0) continue;
    const marks = read(node);
    if (!state) state = marks;
    else {
      if (marks.bold !== state.bold) state.bold = 'mixed';
      if (marks.color !== state.color) state.color = 'mixed';
      if (marks.hl !== state.hl) state.hl = 'mixed';
    }
  }
  return state ?? read(root);
}

export function NoteCard({ card, ...frame }: CardProps<Note>) {
  const editor = useRef<HTMLDivElement>(null);
  const lastHTML = useRef<string | null>(null);
  const palette = useRef<ReturnType<typeof readPalette> | null>(null);
  const range = useRef<Range | null>(null);
  const clickPoint = useRef<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(() => !card.columnId && !card.html && Date.now() - card.createdAt < 1500);
  const [focused, setFocused] = useState(false);
  const [marks, setMarks] = useState<FormatState>({});

  useLayoutEffect(() => {
    if (editing && editor.current && document.activeElement !== editor.current) {
      const el = editor.current;
      el.focus({ preventScroll: true });
      const point = clickPoint.current;
      clickPoint.current = null;
      const caret = point && document.caretRangeFromPoint?.(point.x, point.y);
      const selection = window.getSelection();
      if (caret && el.contains(caret.startContainer)) selection?.collapse(caret.startContainer, caret.startOffset);
      else {
        selection?.selectAllChildren(el);
        selection?.collapseToEnd();
      }
    }
  }, [editing]);

  useLayoutEffect(() => {
    const el = editor.current!;
    palette.current ??= readPalette(el);
    if (card.html !== lastHTML.current) {
      el.innerHTML = editableHTML(card.html, el);
      lastHTML.current = card.html;
      range.current = null;
    }
  }, [card.html, card.id]);

  // Native editing uses resolved RGB values. Refresh those when switching themes.
  useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      const el = editor.current;
      if (!el || !palette.current) return;
      const before = palette.current;
      const tokens = getComputedStyle(el);
      for (const span of el.querySelectorAll<HTMLElement>('[style]')) {
        const color = before.colors.get(span.style.color);
        const hl = before.backgrounds.get(span.style.backgroundColor);
        if (color) span.style.color = tokens.getPropertyValue(textColors[color]).trim();
        if (hl) span.style.backgroundColor = tokens.getPropertyValue(highlights[hl]).trim();
      }
      palette.current = readPalette(el);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  function save() {
    if (!editor.current || !palette.current) return;
    if (useWorkspaceStore.getState().cards[card.id]?.type !== 'note') return;
    const html = serializeEditor(editor.current, palette.current);
    if (html !== lastHTML.current) {
      lastHTML.current = html;
      useWorkspaceStore.getState().updateCard(card.id, { html });
    }
  }

  function rememberRange() {
    const selection = window.getSelection();
    if (selection?.rangeCount && editor.current?.contains(selection.anchorNode) &&
      editor.current.contains(selection.focusNode)) {
      range.current = selection.getRangeAt(0).cloneRange();
      const next = selectedStyle(range.current, editor.current, palette.current!);
      setMarks(prev => prev.bold === next.bold && prev.color === next.color && prev.hl === next.hl ? prev : next);
    }
  }

  useLayoutEffect(() => {
    if (!focused) return;
    rememberRange();
    document.addEventListener('selectionchange', rememberRange);
    return () => document.removeEventListener('selectionchange', rememberRange);
  }, [focused]);

  function apply(format: Format) {
    const el = editor.current!;
    const selection = window.getSelection();
    el.focus();
    // Replacing an unchanged caret clears the browser's pending bold style.
    if (range.current && selection && !el.contains(selection.anchorNode) && el.contains(range.current.commonAncestorContainer)) {
      selection.removeAllRanges();
      selection.addRange(range.current);
    }
    document.execCommand('styleWithCSS', false, 'true');
    if (format.kind === 'clear') document.execCommand('removeFormat');
    else if (format.kind === 'bold') document.execCommand('bold');
    else {
      const token = format.kind === 'color' ? textColors[format.value] :
        format.value === 'none' ? null : highlights[format.value];
      document.execCommand(format.kind === 'color' ? 'foreColor' : 'hiliteColor', false,
        token ? getComputedStyle(el).getPropertyValue(token).trim() : 'transparent');
    }
    rememberRange();
    save();
  }

  return <CardFrame card={card} {...frame}>
    <div data-card-primary className="relative p-3"
      onDoubleClick={event => {
        if (editing) return;
        event.stopPropagation();
        clickPoint.current = event.detail ? { x: event.clientX, y: event.clientY } : null;
        setEditing(true);
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) { save(); setFocused(false); setEditing(false); }
      }}>
      <div ref={editor} role={editing ? 'textbox' : undefined} aria-label="笔记" aria-multiline={editing ? 'true' : undefined}
        contentEditable={editing} suppressContentEditableWarning
        data-placeholder="输入笔记"
        className={(editing ? 'cursor-text select-text ' : 'cursor-grab select-none ') + 'min-h-8 whitespace-pre-wrap break-words outline-none empty:before:text-(--text-muted) empty:before:content-[attr(data-placeholder)] [&_[data-ink^=black]]:text-[var(--hl-black-fg)]! [&_[data-ink^=cyan]]:text-[var(--hl-cyan-fg)]! [&_[data-ink^=yellow]]:text-[var(--hl-yellow-fg)]! [&_[data-ink]]:rounded-sm'}
        onFocus={() => setFocused(true)} onInput={save} onSelect={rememberRange} onKeyUp={rememberRange} onMouseUp={rememberRange}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          const mod = event.metaKey || event.ctrlKey;
          if (mod && !event.altKey && event.code === 'Backslash') {
            event.preventDefault();
            rememberRange();
            apply({ kind: 'clear' });
            return;
          }
          if (mod && !event.altKey && event.code === 'Semicolon') {
            event.preventDefault();
            const now = new Date();
            const parts = event.shiftKey ? [now.getHours(), now.getMinutes()] : [now.getFullYear(), now.getMonth() + 1, now.getDate()];
            document.execCommand('insertText', false, parts.map(n => String(n).padStart(2, '0')).join(event.shiftKey ? ':' : '-'));
            return;
          }
          const selection = window.getSelection();
          if (selection?.rangeCount && !selection.isCollapsed && event.currentTarget.contains(selection.getRangeAt(0).commonAncestorContainer)) {
            const selected = selection.getRangeAt(0);
            if (mod && !event.altKey && event.shiftKey && event.key.toLowerCase() === 'h') {
              event.preventDefault();
              rememberRange();
              const node = selected.commonAncestorContainer;
              const parent = node instanceof Element ? node : node.parentElement;
              apply({ kind: 'highlight', value: parent?.closest('[data-ink^="yellow"]') ? 'none' : 'yellow' });
              return;
            }
            if (!mod && !event.altKey && Object.hasOwn(closing, event.key) && !selection.toString().includes('\n')) {
              event.preventDefault();
              if (selected.startContainer === selected.endContainer && selected.startContainer.nodeType === Node.TEXT_NODE) {
                document.execCommand('insertText', false, event.key + selected.toString() + closing[event.key]);
                return;
              }
              const wrap = document.createElement('span');
              wrap.append(event.key, selected.cloneContents(), closing[event.key]);
              document.execCommand('insertHTML', false, wrap.innerHTML);
              return;
            }
          }
          if (event.key === 'Escape') {
            event.stopPropagation();
            save();
            setFocused(false);
            setEditing(false);
            editor.current?.blur();
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
            event.preventDefault();
            rememberRange();
            apply({ kind: 'bold' });
          }
        }}
        onCopy={event => {
          const selection = window.getSelection();
          if (!selection?.rangeCount || selection.isCollapsed) return;
          const selected = selection.getRangeAt(0);
          if (!event.currentTarget.contains(selected.commonAncestorContainer)) return;
          // cloneContents alone omits format wrappers around a partial text selection.
          const fragment = document.createElement('section');
          let content: Node = selected.cloneContents();
          let parent = selected.commonAncestorContainer.nodeType === Node.TEXT_NODE
            ? selected.commonAncestorContainer.parentElement : selected.commonAncestorContainer as Element;
          while (parent && parent !== event.currentTarget) {
            const wrapper = parent.cloneNode(false);
            wrapper.appendChild(content);
            content = wrapper;
            parent = parent.parentElement;
          }
          fragment.appendChild(content);
          event.preventDefault();
          event.clipboardData.setData('text/plain', selection.toString());
          event.clipboardData.setData('text/html', serializeEditor(fragment, palette.current!));
        }}
        onPaste={event => {
          event.preventDefault();
          event.stopPropagation();
          const plain = event.clipboardData.getData('text/plain');
          const html = event.clipboardData.getData('text/html');
          const hasFiles = (event.clipboardData.files?.length ?? 0) > 0;
          if (!hasFiles && plain) {
            const converted = convertEmptyNoteOnUrlPaste(card.id, plain, html, event.currentTarget.textContent ?? '');
            if (converted?.ok) {
              setFocused(false);
              setEditing(false);
              return;
            }
          }
          if (html) document.execCommand('insertHTML', false, editableHTML(html.replace(/<(\/?)b>/gi, '<$1strong>'), event.currentTarget));
          else document.execCommand('insertText', false, plain);
          save();
        }}
        onDrop={event => event.preventDefault()} />
      {focused && <NoteFormatBar anchor={editor.current?.parentElement} {...marks} apply={apply} />}
    </div>
  </CardFrame>;
}
