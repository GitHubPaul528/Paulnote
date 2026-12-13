import { cellFromText } from './tablePaste';
import { normalizeHex } from './colorUtils';
import { screenToWorld, snapToGrid } from './geometry';
import { resolveMediaLink, suggestedMediaTitle, type MediaEmbed } from './mediaEmbed';
import { clipboardTitle, sharedTitle } from './mediaTitle';
import { fillMediaTitle } from '../store/mediaTitles';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export interface SmartPastePlacement {
  x: number;
  y: number;
  boardId: string;
  columnId: string | null;
}

export type SmartPasteIntent =
  | { kind: 'color'; hex: string }
  | { kind: 'media'; url: string; mediaKind: 'audio' | 'video'; title: string; autoTitle: boolean; width: number }
  | { kind: 'link'; url: string; title: string; autoTitle: boolean }
  | { kind: 'todo'; items: { text: string; done: boolean }[] }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'note'; text: string };

/** A single complete http(s) address. Surrounding words keep the text a note. */
export function pastedURL(text: string): string | null {
  const trimmed = text.trim();
  if (!/^https?:\/\//i.test(trimmed) || /\s/.test(trimmed)) return null;
  try { return new URL(trimmed).hostname ? trimmed : null; }
  catch { return null; }
}

/** Escape clipboard text so a later HTML sanitizer cannot treat it as markup. */
export function noteHtmlFromPlain(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function completeHex(text: string) {
  if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(text)) return null;
  return normalizeHex(text);
}

function completeRgb(text: string) {
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(text);
  if (!match) return null;
  const channels = [match[1], match[2], match[3]].map(value => Number(value));
  if (channels.some(channel => channel > 255)) return null;
  return '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function taskItems(text: string) {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 500) return null;
  const items: { text: string; done: boolean }[] = [];
  for (const line of lines) {
    const match = /^(?:(?:[-*+•]|\d+[.)、])\s+)?\[([ xX])\]\s*(.*)$/.exec(line);
    if (!match) return null;
    items.push({ done: match[1] !== ' ', text: match[2] });
  }
  return items;
}

function pasteTextBody(text: string) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
}

function equalTsv(text: string) {
  if (!text.includes('\t') || !text.includes('\n')) return null;
  const rows = text.split('\n').map(row => row.split('\t'));
  if (rows.length < 2 || rows.length > 200) return null;
  const width = rows[0].length;
  if (width < 2 || width > 30 || rows.some(row => row.length !== width)) return null;
  return rows;
}

function safeClipboardTitle(html: string | undefined, url: string) {
  if (!html || typeof document === 'undefined') return '';
  return clipboardTitle(html, url);
}

function mediaFrameWidth(embed: MediaEmbed) {
  if (embed.provider === 'external') return 240;
  if (embed.mediaKind === 'video' && !embed.portrait) return 360;
  if (embed.mediaKind === 'audio' && embed.provider !== 'direct') return 320;
  return 240;
}

function mediaFields(raw: string, html: string | undefined, embed: MediaEmbed) {
  const copied = safeClipboardTitle(html, embed.sourceUrl);
  const shared = sharedTitle(raw);
  const manual = copied || shared;
  return {
    url: embed.sourceUrl,
    mediaKind: embed.mediaKind,
    title: manual || suggestedMediaTitle(embed),
    autoTitle: !manual,
    width: mediaFrameWidth(embed),
  };
}

/**
 * Classify clipboard text only. Callers write the workspace once.
 * Order: full HEX, valid RGB, one playable URL, one ordinary URL,
 * an all-task multiline list, an equal-column TSV, then a note.
 * `plain` skips recognition so ⌘/Ctrl+Shift+V stays text.
 */
export function classifySmartPaste(text: string, options?: { plain?: boolean; html?: string }): SmartPasteIntent | null {
  const body = pasteTextBody(text);
  if (!body.trim()) return null;
  if (options?.plain) return { kind: 'note', text: body };
  const trimmed = body.trim();
  const hex = completeHex(trimmed) ?? completeRgb(trimmed);
  if (hex) return { kind: 'color', hex };
  const url = pastedURL(trimmed);
  if (url) {
    const embed = resolveMediaLink(url);
    if (embed) return { kind: 'media', ...mediaFields(trimmed, options?.html, embed) };
    const href = new URL(url).href;
    const title = safeClipboardTitle(options?.html, href);
    return { kind: 'link', url, title: title || new URL(href).hostname, autoTitle: !title };
  }
  const items = taskItems(trimmed);
  if (items) return { kind: 'todo', items };
  const grid = equalTsv(body);
  if (grid) return { kind: 'table', headers: grid[0], rows: grid.slice(1) };
  return { kind: 'note', text: body };
}

/** One history entry. Selection follows only when the card lands on the open board. */
export function commitSmartPaste(intent: SmartPasteIntent, placement: SmartPastePlacement) {
  const state = useWorkspaceStore.getState();
  const base = { boardId: placement.boardId, columnId: placement.columnId, x: placement.x, y: placement.y };
  const id = intent.kind === 'color'
    ? state.createCard('color', { ...base, initialData: { hex: intent.hex, name: '' } })
    : intent.kind === 'media'
      ? state.createCard('media', { ...base, initialData: {
        url: intent.url, mediaKind: intent.mediaKind, title: intent.title, autoTitle: intent.autoTitle, width: intent.width,
      } })
      : intent.kind === 'link'
        ? state.createCard('link', { ...base, initialData: { url: intent.url, title: intent.title, autoTitle: intent.autoTitle } })
        : intent.kind === 'todo'
          ? state.createCard('todo', { ...base, initialData: {
            title: '',
            items: intent.items.map(item => ({ id: crypto.randomUUID(), text: item.text, done: item.done })),
          } })
          : intent.kind === 'table'
            ? state.createCard('table', { ...base, initialData: {
              headers: intent.headers,
              rows: intent.rows.map(row => row.map(text => cellFromText(text))),
              width: Math.max(240, intent.headers.length * 140),
            } })
            : state.createCard('note', { ...base, initialData: { html: noteHtmlFromPlain(intent.text) } });
  const next = useWorkspaceStore.getState();
  if (next.activeBoardId === placement.boardId) next.selectCards([id]);
  if (intent.kind === 'media' && intent.autoTitle) {
    const embed = resolveMediaLink(intent.url);
    if (embed) void fillMediaTitle(id, embed);
  }
  return id;
}

export function canvasCenterPlacement(): SmartPastePlacement | null {
  const root = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-canvas-root="true"]');
  if (!root) return null;
  const state = useWorkspaceStore.getState();
  const viewport = state.boards[state.activeBoardId]?.viewport ?? { x: 0, y: 0, zoom: 1 };
  return {
    ...snapToGrid(screenToWorld(root.clientWidth / 2, root.clientHeight / 2, viewport)),
    boardId: state.activeBoardId,
    columnId: null,
  };
}

let plainArmed = false;

export function armPlainTextPaste() {
  plainArmed = true;
}

export function plainTextPastePending() {
  return plainArmed;
}

export function takePlainTextPaste() {
  const armed = plainArmed;
  plainArmed = false;
  return armed;
}
