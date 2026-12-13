import { sanitizeNote } from './backup';
import { resolveMediaLink, suggestedMediaTitle, type MediaEmbed } from './mediaEmbed';
import { classifySmartPaste, pastedURL } from './smartPaste';
import { cellFromText } from './tablePaste';
import { highlights, textColors, type Highlight, type TextColor } from './textPalette';
import { fillMediaTitle } from '../store/mediaTitles';
import { normalizeURL, useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  BaseCard,
  Card,
  CardId,
  CardTransactionResult,
  CardType,
  DocumentCard,
  HeadingCard,
  LinkCard,
  MediaCard,
  NoteCard,
  TableCard,
  TableCell,
  TextStyle,
  TodoCard,
  TodoItem,
} from '../types/workspace';

export type ConvertibleTargetType = 'note' | 'document' | 'todo' | 'heading' | 'table' | 'link' | 'media';

export interface NoteInlineMarks {
  bold?: boolean;
  color?: Exclude<TextColor, 'default'>;
  hl?: Highlight;
}

export interface NoteTextRun {
  text: string;
  marks: NoteInlineMarks;
}

export interface NoteParagraph {
  /** Text with soft breaks (<br>) represented as '\n'. */
  text: string;
  hasSoftBreak: boolean;
  runs: NoteTextRun[];
  uniformStyle?: TextStyle;
  hasMixedInlineFormatting: boolean;
  hasRichFormatting: boolean;
  hasColorOrHighlight: boolean;
}

export interface ParsedTodoItems {
  items: Array<Omit<TodoItem, 'id'>>;
  hasMixedInlineFormatting: boolean;
  hasSoftBreaks: boolean;
}

export type ParsedTableResult =
  | {
    ok: true;
    format: 'markdown' | 'tsv';
    headers: string[];
    rows: TableCell[][];
    /** Cells whose links could not map 1:1 to a single href and were kept as Markdown source text. */
    linkTextCells?: number;
    /** Header cells whose line breaks were flattened to spaces. */
    headerBreaks?: number;
  }
  | { ok: false; reason: string };

export interface ConversionLossItem {
  code:
    | 'rich-text'
    | 'color-or-highlight'
    | 'multiline-flattened'
    | 'todo-done-state'
    | 'todo-due-date'
    | 'document-structure'
    | 'heading-style'
    | 'table-formatting'
    | 'local-media-asset'
    | 'table-link-text'
    | 'table-header-break'
    | 'todo-empty-items';
  message: string;
}

export interface ConversionPlanReady {
  status: 'ready';
  sourceType: CardType;
  targetType: ConvertibleTargetType;
  label: string;
  nextCard: Card;
  losses: ConversionLossItem[];
  previewText: string;
  mediaEmbed?: MediaEmbed;
}

export interface ConversionPlanBlocked {
  status: 'blocked';
  sourceType: CardType;
  targetType: ConvertibleTargetType;
  label: string;
  reason: string;
  shortReason: string;
}

export type ConversionPlan = ConversionPlanReady | ConversionPlanBlocked;

const TARGET_LABELS: Record<ConvertibleTargetType, string> = {
  note: '笔记',
  document: '文档',
  todo: '待办清单',
  heading: '大标题',
  table: '表格',
  link: '链接',
  media: '音视频',
};

const TARGET_MATRIX: Partial<Record<CardType, readonly ConvertibleTargetType[]>> = {
  note: ['document', 'todo', 'heading', 'table', 'link', 'media'],
  todo: ['note', 'document'],
  document: ['note'],
  heading: ['note'],
  table: ['note'],
  link: ['media'],
  media: ['link'],
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, name: string) => {
    if (name[0] !== '#') return NAMED_ENTITIES[name.toLowerCase()] ?? '';
    const numeric = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : '\uFFFD';
  });
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function formatStyledHtml(text: string, style?: TextStyle): string {
  const escaped = escapeHtml(text).replace(/\r\n?|\n/g, '<br>');
  if (!escaped) return '';
  let html = style?.bold ? '<strong>' + escaped + '</strong>' : escaped;
  const attrs =
    (style?.color ? ' data-color="' + style.color + '"' : '')
    + (style?.hl ? ' data-hl="' + style.hl + '"' : '');
  if (attrs) html = '<span' + attrs + '>' + html + '</span>';
  return html;
}

function cleanMarks(marks: NoteInlineMarks): TextStyle | undefined {
  const result: TextStyle = {};
  if (marks.bold) result.bold = true;
  if (marks.color) result.color = marks.color;
  if (marks.hl) result.hl = marks.hl;
  return Object.keys(result).length ? result : undefined;
}

function marksEqual(a: NoteInlineMarks, b: NoteInlineMarks): boolean {
  return Boolean(a.bold) === Boolean(b.bold) && a.color === b.color && a.hl === b.hl;
}

function readAttr(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function finalizeParagraph(runs: NoteTextRun[], rawSoftBreaks: number): NoteParagraph {
  // Strip trailing sentinel <br> emitted by contentEditable at the end of a block.
  const trimmedRuns = runs.map(run => ({ ...run }));
  let softBreaks = rawSoftBreaks;
  while (trimmedRuns.length > 0) {
    const last = trimmedRuns[trimmedRuns.length - 1];
    if (last.text === '\n' && softBreaks > 0) {
      trimmedRuns.pop();
      softBreaks -= 1;
    } else {
      break;
    }
  }
  const text = trimmedRuns.map(run => run.text).join('');
  const nonEmptyRuns = trimmedRuns.filter(run => run.text.trim().length > 0);
  let hasRichFormatting = false;
  let hasColorOrHighlight = false;
  let hasMixedInlineFormatting = false;
  let uniformStyle: TextStyle | undefined;

  if (nonEmptyRuns.length > 0) {
    const first = nonEmptyRuns[0].marks;
    let allSame = true;
    for (const run of nonEmptyRuns) {
      if (run.marks.bold || run.marks.color || run.marks.hl) hasRichFormatting = true;
      if (run.marks.color || run.marks.hl) hasColorOrHighlight = true;
      if (!marksEqual(first, run.marks)) allSame = false;
    }
    if (allSame) {
      uniformStyle = cleanMarks(first);
    } else {
      hasMixedInlineFormatting = true;
    }
  }

  return {
    text,
    hasSoftBreak: softBreaks > 0 && text.includes('\n'),
    runs: trimmedRuns,
    uniformStyle,
    hasMixedInlineFormatting,
    hasRichFormatting,
    hasColorOrHighlight,
  };
}

/**
 * Parse sanitized Note HTML into structured paragraphs.
 * Hard boundaries (<p>, <div>, literal '\n' in text nodes) split paragraphs;
 * <br> represents a soft line break within the same paragraph.
 */
export function parseNoteBlocks(html: string): NoteParagraph[] {
  const safe = (typeof window !== 'undefined' ? sanitizeNote(html) : html)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|iframe|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  if (!safe) return [];
  const tokens = safe.split(/(<\/?[a-z][^>]*>)/gi);
  const paragraphs: NoteParagraph[] = [];
  let currentRuns: NoteTextRun[] = [];
  let currentSoftBreaks = 0;
  let hasOpenContent = false;
  const markStack: NoteInlineMarks[] = [{}];

  const currentMarks = () => markStack[markStack.length - 1];

  const flushParagraph = () => {
    if (!hasOpenContent) return;
    paragraphs.push(finalizeParagraph(currentRuns, currentSoftBreaks));
    currentRuns = [];
    currentSoftBreaks = 0;
    hasOpenContent = false;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (i % 2 === 0) {
      const decoded = decodeEntities(token).replace(/\r\n?/g, '\n');
      const lines = decoded.split('\n');
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        if (lineIndex > 0) flushParagraph();
        const segment = lines[lineIndex];
        if (segment.length > 0) {
          hasOpenContent = true;
          currentRuns.push({ text: segment, marks: { ...currentMarks() } });
        }
      }
      continue;
    }

    const lower = token.toLowerCase();
    if (/^<(?:p|div)\b/.test(lower)) {
      flushParagraph();
      hasOpenContent = true;
    } else if (/^<\/(?:p|div)\b/.test(lower)) {
      flushParagraph();
    } else if (/^<br\b/.test(lower)) {
      hasOpenContent = true;
      currentSoftBreaks += 1;
      currentRuns.push({ text: '\n', marks: { ...currentMarks() } });
    } else if (/^<(?:strong|b)\b/.test(lower)) {
      markStack.push({ ...currentMarks(), bold: true });
    } else if (/^<\/(?:strong|b)\b/.test(lower)) {
      if (markStack.length > 1) markStack.pop();
    } else if (/^<span\b/.test(lower)) {
      const next: NoteInlineMarks = { ...currentMarks() };
      const color = readAttr(token, 'data-color');
      const hl = readAttr(token, 'data-hl');
      if (color && color !== 'default' && Object.hasOwn(textColors, color)) {
        next.color = color as Exclude<TextColor, 'default'>;
      }
      if (hl && Object.hasOwn(highlights, hl)) {
        next.hl = hl as Highlight;
      }
      markStack.push(next);
    } else if (/^<\/span\b/.test(lower)) {
      if (markStack.length > 1) markStack.pop();
    }
  }
  flushParagraph();
  return paragraphs;
}

export function notePlainText(html: string): string {
  return parseNoteBlocks(html).map(p => p.text).join('\n');
}

export function isNoteEmpty(html: string): boolean {
  return notePlainText(html).trim().length === 0;
}

/**
 * Split note content into Todo items.
 * Hard paragraph breaks split items; soft line breaks (<br>) stay within the same item.
 * Shared helper for both in-place conversion and drag-in append flows.
 */
export function parseNoteToTodoItems(html: string): ParsedTodoItems {
  const blocks = parseNoteBlocks(html).filter(block => block.text.trim().length > 0);
  let hasMixedInlineFormatting = false;
  let hasSoftBreaks = false;
  const items: Array<Omit<TodoItem, 'id'>> = [];

  for (const block of blocks) {
    if (block.hasMixedInlineFormatting) hasMixedInlineFormatting = true;
    if (block.hasSoftBreak) hasSoftBreaks = true;
    const raw = block.text.trim();
    // Explicit checkboxes accept optional symbol or numeric list markers, while plain numeric
    // prefixes without a checkbox (e.g. "2026. 年度计划", "1. 第一章") stay in the item text.
    const taskMatch = /^(?:(?:[-*+•]|\d+[.)、])\s+)?\[([ xX])\](?:\s+(.*)|$)/s.exec(raw);
    let done = false;
    let text = raw;
    if (taskMatch) {
      done = taskMatch[1] !== ' ';
      text = (taskMatch[2] ?? '').trim();
    } else {
      const bulletMatch = /^[-*+•]\s+(.*)$/s.exec(raw);
      if (bulletMatch) {
        text = bulletMatch[1].trim();
      }
    }
    const item: Omit<TodoItem, 'id'> = {
      text,
      done,
      ...(block.uniformStyle ? block.uniformStyle : {}),
    };
    items.push(item);
  }

  return { items, hasMixedInlineFormatting, hasSoftBreaks };
}

function splitMarkdownRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return null;
  const parts = trimmed.match(/\\.|[^\\|]+|[\\|]/g) ?? [];
  if (parts[0] === '|') parts.shift();
  if (parts.at(-1) === '|') parts.pop();
  const cells = [''];
  for (const part of parts) {
    if (part === '|') cells.push('');
    else cells[cells.length - 1] += part;
  }
  return cells.map(cell => cell.trim());
}

const MD_LINK_RE = /\[((?:\\.|[^\[\]\\])*)\]\((https?:\/\/(?:\([^()\s]*\)|[^()\s])+)\)/gi;

function unescapeMarkdownCell(value: string): string {
  return value.replace(/\\([\\*`_\[\]|~])/g, '$1');
}

function validWebHref(raw: string): string | undefined {
  try {
    const parsed = new URL(unescapeMarkdownCell(raw));
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    // Fall through: callers keep the original source text.
  }
  return undefined;
}

/**
 * A table cell holds at most one href. Map a Markdown link to it only when the cell has
 * exactly one link and that address is valid. Otherwise keep the whole Markdown source
 * as readable text so no address is dropped, and report it for the loss preview.
 */
function parseMarkdownCell(raw: string): { cell: TableCell; linkAsText: boolean } {
  const source = raw.trim().replace(/<br\s*\/?>/gi, '\n');
  const matches = [...source.matchAll(MD_LINK_RE)];
  if (matches.length === 0) {
    return { cell: cellFromText(unescapeMarkdownCell(source)), linkAsText: false };
  }
  const href = matches.length === 1 ? validWebHref(matches[0][2]) : undefined;
  if (!href) {
    return { cell: { text: source }, linkAsText: true };
  }
  const label = unescapeMarkdownCell(matches[0][1]);
  const text = unescapeMarkdownCell(source.replace(matches[0][0], () => label || href));
  return { cell: { text, href }, linkAsText: false };
}

/**
 * Parse a regular Markdown pipe table.
 * Rejects missing separator rows, fewer than 2 columns, trailing non-table lines,
 * or any row whose column count differs from the header.
 */
export function parseMarkdownTable(text: string): ParsedTableResult {
  const normalized = text.replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  let start = 0;
  let end = rawLines.length;
  while (start < end && !rawLines[start].trim()) start += 1;
  while (end > start && !rawLines[end - 1].trim()) end -= 1;
  const lines = rawLines.slice(start, end);

  if (lines.length < 2) {
    return { ok: false, reason: '仅支持包含表头与分隔行的规则 Markdown 表格' };
  }
  if (lines.some(line => !line.trim())) {
    return { ok: false, reason: '表格中存在空行或非表格正文，请仅保留规则表格内容' };
  }

  const headers = splitMarkdownRow(lines[0]);
  const separator = splitMarkdownRow(lines[1]);
  if (!headers || !separator) {
    return { ok: false, reason: '当前内容不是规则 Markdown 表格' };
  }
  if (headers.length < 2 || headers.length > 30) {
    return { ok: false, reason: '表格列数需在 2 至 30 列之间' };
  }
  if (separator.length !== headers.length) {
    return {
      ok: false,
      reason: `分隔行列数不一致（分隔行 ${separator.length} 列，表头 ${headers.length} 列）`,
    };
  }
  if (!separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
    return { ok: false, reason: '缺少有效的 Markdown 表格分隔行（如 | --- | --- |）' };
  }

  const bodyLines = lines.slice(2);
  if (bodyLines.length > 200) {
    return { ok: false, reason: '表格行数超过上限（最多 200 行）' };
  }

  const rows: TableCell[][] = [];
  let linkTextCells = 0;
  for (let i = 0; i < bodyLines.length; i += 1) {
    const cells = splitMarkdownRow(bodyLines[i]);
    if (!cells) {
      return { ok: false, reason: `第 ${i + 1} 行数据不是有效的表格行` };
    }
    if (cells.length !== headers.length) {
      return {
        ok: false,
        reason: `表格列数不一致（第 ${i + 1} 行有 ${cells.length} 列，表头为 ${headers.length} 列）`,
      };
    }
    rows.push(cells.map(cell => {
      const parsed = parseMarkdownCell(cell);
      if (parsed.linkAsText) linkTextCells += 1;
      return parsed.cell;
    }));
  }

  const headerBreaks = headers.filter(cell => /<br\s*\/?>/i.test(cell)).length;
  return {
    ok: true,
    format: 'markdown',
    headers: headers.map(cell => unescapeMarkdownCell(cell.replace(/<br\s*\/?>/gi, ' '))),
    rows,
    linkTextCells,
    headerBreaks,
  };
}

/**
 * Parse a regular tab-separated table (2+ columns, 2+ rows, uniform width).
 * Shared helper for both in-place conversion and drag-in table row append flows.
 */
export function parseRegularTsv(text: string): ParsedTableResult {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!normalized.includes('\t') || !normalized.includes('\n')) {
    return { ok: false, reason: '当前内容不是规则制表符表格' };
  }
  const lines = normalized.split('\n');
  if (lines.length < 2 || lines.length > 201) {
    return { ok: false, reason: '表格行数需在 2 至 200 行之间' };
  }
  const split = lines.map(line => line.split('\t'));
  const width = split[0].length;
  if (width < 2 || width > 30) {
    return { ok: false, reason: '表格列数需在 2 至 30 列之间' };
  }
  for (let i = 1; i < split.length; i += 1) {
    if (split[i].length !== width) {
      return {
        ok: false,
        reason: `表格列数不一致（第 ${i} 行有 ${split[i].length} 列，表头为 ${width} 列）`,
      };
    }
  }
  return {
    ok: true,
    format: 'tsv',
    headers: split[0],
    rows: split.slice(1).map(row => row.map(cell => cellFromText(cell))),
  };
}

export function parseRegularTableFromNote(html: string): ParsedTableResult {
  const text = notePlainText(html);
  if (text.includes('|')) {
    return parseMarkdownTable(text);
  }
  if (text.includes('\t')) {
    return parseRegularTsv(text);
  }
  return { ok: false, reason: '仅支持列数一致的规则 Markdown 表格或制表符表格' };
}

function noteHtmlToMarkdown(html: string): { markdown: string; title: string; hasColorOrHighlight: boolean } {
  const blocks = parseNoteBlocks(html);
  let hasColorOrHighlight = false;
  const paragraphStrings: string[] = [];

  for (const block of blocks) {
    if (block.hasColorOrHighlight) hasColorOrHighlight = true;
    const body = block.runs
      .map(run => {
        if (!run.text) return '';
        if (run.text === '\n') return '\n';
        return run.marks.bold ? '**' + run.text + '**' : run.text;
      })
      .join('');
    if (body.trim().length > 0) {
      paragraphStrings.push(body);
    }
  }

  const firstPlain = blocks.find(block => block.text.trim().length > 0)?.text.split('\n')[0]?.trim() ?? '';
  const strippedTitle = firstPlain.replace(/^#{1,6}\s+/, '').trim();
  const title = strippedTitle.length > 40 ? strippedTitle.slice(0, 40).trim() : strippedTitle;

  return {
    markdown: paragraphStrings.join('\n\n'),
    title,
    hasColorOrHighlight,
  };
}

function preserveBaseCard(card: Card, targetType: ConvertibleTargetType): Omit<BaseCard, 'type'> {
  const base: Omit<BaseCard, 'type'> = {
    id: card.id,
    boardId: card.boardId,
    columnId: card.columnId,
    order: card.order,
    x: card.x,
    y: card.y,
    width: card.width,
    zIndex: card.zIndex,
    createdAt: card.createdAt,
    updatedAt: Date.now(),
  };
  if (card.minHeight !== undefined) base.minHeight = card.minHeight;
  if (card.tint !== undefined) base.tint = card.tint;
  if (card.topStripColor !== undefined) base.topStripColor = card.topStripColor;
  if (card.labels !== undefined) base.labels = card.labels.map(label => ({ ...label }));
  if (card.lockedPosition !== undefined) base.lockedPosition = card.lockedPosition;
  if (card.lockedSize !== undefined) base.lockedSize = card.lockedSize;
  if (targetType === 'note' && card.transparent !== undefined) base.transparent = card.transparent;
  return base;
}

function makePreviewSnippet(text: string): string {
  const compact = text.trim();
  if (!compact) return '（空内容）';
  return compact.length > 160 ? compact.slice(0, 160) + '…' : compact;
}

function planFromNote(card: NoteCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  const blocks = parseNoteBlocks(card.html);
  const nonEmptyBlocks = blocks.filter(block => block.text.trim().length > 0);
  const plain = notePlainText(card.html);
  const anyRich = blocks.some(block => block.hasRichFormatting);
  const anyColorOrHl = blocks.some(block => block.hasColorOrHighlight);

  switch (targetType) {
    case 'document': {
      const { markdown, title, hasColorOrHighlight } = noteHtmlToMarkdown(card.html);
      const losses: ConversionLossItem[] = [];
      if (hasColorOrHighlight) {
        losses.push({
          code: 'color-or-highlight',
          message: '笔记中的文字颜色或高亮底色无法在长文档 Markdown 中保留，已保留正文与加粗格式。',
        });
      }
      const nextCard: DocumentCard = {
        ...preserveBaseCard(card, 'document'),
        type: 'document',
        title,
        body: markdown,
        viewMode: 'card',
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'document',
        label,
        nextCard,
        losses,
        previewText: makePreviewSnippet(markdown || title),
      };
    }
    case 'todo': {
      const parsed = parseNoteToTodoItems(card.html);
      const losses: ConversionLossItem[] = [];
      if (parsed.hasMixedInlineFormatting) {
        losses.push({
          code: 'rich-text',
          message: '部分局部富文本格式（如句内加粗、字色或高亮）无法在待办条目中逐字保留，将保留可读文本。',
        });
      }
      const items: TodoItem[] = parsed.items.map(item => ({
        id: crypto.randomUUID(),
        ...item,
      }));
      const nextCard: TodoCard = {
        ...preserveBaseCard(card, 'todo'),
        type: 'todo',
        title: '',
        items,
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'todo',
        label,
        nextCard,
        losses,
        previewText: makePreviewSnippet(items.map(item => (item.done ? '[x] ' : '[ ] ') + item.text).join('\n')),
      };
    }
    case 'heading': {
      const losses: ConversionLossItem[] = [];
      const hasMultiline = nonEmptyBlocks.length > 1 || nonEmptyBlocks.some(block => block.hasSoftBreak);
      if (hasMultiline) {
        losses.push({
          code: 'multiline-flattened',
          message: '多段或跨行内容将合并为单行大标题，原换行将被替换为空格。',
        });
      }
      const uniform = nonEmptyBlocks.length === 1 && !nonEmptyBlocks[0].hasMixedInlineFormatting
        ? nonEmptyBlocks[0].uniformStyle
        : undefined;
      const hasUnpreservedRich = nonEmptyBlocks.length > 1
        ? anyRich
        : Boolean(nonEmptyBlocks[0]?.hasMixedInlineFormatting);
      if (hasUnpreservedRich) {
        losses.push({
          code: 'rich-text',
          message: '局部富文本格式将简化为大标题整体样式，正文内容保留。',
        });
      }
      const headingText = nonEmptyBlocks
        .map(block => block.text.replace(/\s*\n\s*/g, ' ').trim())
        .filter(Boolean)
        .join(' ');
      const headingStyle: TextStyle | undefined = uniform && (uniform.color || uniform.hl)
        ? {
          ...(uniform.color ? { color: uniform.color } : {}),
          ...(uniform.hl ? { hl: uniform.hl } : {}),
        }
        : undefined;
      const nextCard: HeadingCard = {
        ...preserveBaseCard(card, 'heading'),
        type: 'heading',
        text: headingText,
        level: 1,
        align: 'left',
        ...(headingStyle ? { textStyle: headingStyle } : {}),
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'heading',
        label,
        nextCard,
        losses,
        previewText: makePreviewSnippet(headingText),
      };
    }
    case 'table': {
      const parsed = parseRegularTableFromNote(card.html);
      if (!parsed.ok) {
        return {
          status: 'blocked',
          sourceType: 'note',
          targetType: 'table',
          label,
          reason: parsed.reason,
          shortReason: parsed.reason.includes('列数不一致') ? '列数不一致' : '非规则表格',
        };
      }
      const losses: ConversionLossItem[] = [];
      if (anyRich) {
        losses.push({
          code: 'rich-text',
          message: '笔记中的局部富文本格式（加粗、字色或高亮）不会迁移到表格单元格，将保留单元格文字与链接。',
        });
      }
      if (parsed.linkTextCells) {
        losses.push({
          code: 'table-link-text',
          message: `${parsed.linkTextCells} 个单元格含多个或无效的链接，表格单元格只能关联一个地址，将保留完整 Markdown 原文（含全部网址），不生成可点击链接。`,
        });
      }
      if (parsed.headerBreaks) {
        losses.push({
          code: 'table-header-break',
          message: `${parsed.headerBreaks} 个表头内的换行将合并为空格。`,
        });
      }
      const nextCard: TableCard = {
        ...preserveBaseCard(card, 'table'),
        type: 'table',
        headers: parsed.headers,
        rows: parsed.rows,
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'table',
        label,
        nextCard,
        losses,
        previewText: makePreviewSnippet(
          `${parsed.headers.join(' | ')}（共 ${parsed.headers.length} 列 ${parsed.rows.length} 行）`,
        ),
      };
    }
    case 'link': {
      const url = pastedURL(plain);
      if (!url) {
        return {
          status: 'blocked',
          sourceType: 'note',
          targetType: 'link',
          label,
          reason: '仅支持将单个完整 http(s) 网址的笔记转换为链接卡片',
          shortReason: '非单个网址',
        };
      }
      const normalized = normalizeURL(url);
      const losses: ConversionLossItem[] = [];
      if (anyColorOrHl || anyRich) {
        losses.push({
          code: 'rich-text',
          message: '笔记中的富文本格式不会保留，将按标准链接卡片展示。',
        });
      }
      const nextCard: LinkCard = {
        ...preserveBaseCard(card, 'link'),
        type: 'link',
        url: normalized.url,
        hostname: normalized.hostname,
        title: normalized.hostname,
        autoTitle: true,
        faviconUrl: null,
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'link',
        label,
        nextCard,
        losses,
        previewText: normalized.url,
      };
    }
    case 'media': {
      const url = pastedURL(plain);
      const embed = url ? resolveMediaLink(url) : null;
      if (!embed) {
        return {
          status: 'blocked',
          sourceType: 'note',
          targetType: 'media',
          label,
          reason: '当前笔记内容不是已支持的音视频链接',
          shortReason: '非有效媒体',
        };
      }
      const losses: ConversionLossItem[] = [];
      if (anyColorOrHl || anyRich) {
        losses.push({
          code: 'rich-text',
          message: '笔记中的富文本格式不会保留，将按音视频卡片展示。',
        });
      }
      const nextCard: MediaCard = {
        ...preserveBaseCard(card, 'media'),
        type: 'media',
        mediaKind: embed.mediaKind,
        url: embed.sourceUrl,
        title: suggestedMediaTitle(embed),
        autoTitle: true,
      };
      return {
        status: 'ready',
        sourceType: 'note',
        targetType: 'media',
        label,
        nextCard,
        losses,
        previewText: embed.sourceUrl,
        mediaEmbed: embed,
      };
    }
    default:
      return {
        status: 'blocked',
        sourceType: 'note',
        targetType,
        label,
        reason: '不支持此目标类型转换',
        shortReason: '不支持',
      };
  }
}

function planFromTodo(card: TodoCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  const doneCount = card.items.filter(item => item.done).length;
  const dueCount = card.items.filter(item => Boolean(item.dueDate)).length;
  const styledCount = card.items.filter(item => Boolean(item.color || item.hl)).length;

  if (targetType === 'note') {
    const losses: ConversionLossItem[] = [];
    if (doneCount > 0) {
      losses.push({
        code: 'todo-done-state',
        message: `已完成状态（共 ${doneCount} 项）将保留为可读文本标记 [x]，不再是可勾选复选框。`,
      });
    }
    if (dueCount > 0) {
      losses.push({
        code: 'todo-due-date',
        message: `清单截止日期（共 ${dueCount} 项）将保留为可读文本，不再参与待办日期筛选。`,
      });
    }
    const paragraphs: string[] = [];
    const plainLines: string[] = [];
    let skippedEmpty = 0;
    if (card.title.trim()) {
      paragraphs.push('<p>' + formatStyledHtml(card.title.trim(), { ...card.textStyle, bold: true }) + '</p>');
      plainLines.push(card.title.trim());
    }
    for (const item of card.items) {
      const prefix = doneCount > 0 ? (item.done ? '[x]' : '[ ]') : '';
      const suffix = item.dueDate ? `(截止 ${item.dueDate})` : '';
      const lineText = [prefix, item.text, suffix].filter(Boolean).join(' ');
      if (!lineText.trim()) {
        skippedEmpty += 1;
        continue;
      }
      const style: TextStyle | undefined = (item.bold || item.color || item.hl)
        ? {
          ...(item.bold ? { bold: true } : {}),
          ...(item.color ? { color: item.color } : {}),
          ...(item.hl ? { hl: item.hl } : {}),
        }
        : undefined;
      paragraphs.push('<p>' + formatStyledHtml(lineText, style) + '</p>');
      plainLines.push(lineText);
    }
    if (skippedEmpty > 0) {
      losses.push({
        code: 'todo-empty-items',
        message: `空白未完成条目（共 ${skippedEmpty} 项）没有可读内容，转为笔记后将不再保留。`,
      });
    }
    const nextCard: NoteCard = {
      ...preserveBaseCard(card, 'note'),
      type: 'note',
      html: paragraphs.join(''),
    };
    return {
      status: 'ready',
      sourceType: 'todo',
      targetType: 'note',
      label,
      nextCard,
      losses,
      previewText: makePreviewSnippet(plainLines.join('\n')),
    };
  }

  if (targetType === 'document') {
    const losses: ConversionLossItem[] = [];
    if (dueCount > 0) {
      losses.push({
        code: 'todo-due-date',
        message: `清单截止日期（共 ${dueCount} 项）将保留为可读文本，不再参与待办日期筛选。`,
      });
    }
    if (styledCount > 0) {
      losses.push({
        code: 'color-or-highlight',
        message: '待办条目的字色或高亮无法在长文档 Markdown 中保留，已保留文字与加粗。',
      });
    }
    // Keep every item, including blank ones, so completion state is never dropped.
    const lines = card.items.map(item => {
      const text = item.bold && item.text.trim() ? `**${item.text}**` : item.text;
      const suffix = item.dueDate ? `(截止 ${item.dueDate})` : '';
      return [`- [${item.done ? 'x' : ' '}]`, text, suffix].filter(Boolean).join(' ');
    });
    const body = lines.join('\n');
    const nextCard: DocumentCard = {
      ...preserveBaseCard(card, 'document'),
      type: 'document',
      title: card.title,
      ...(card.textStyle ? { titleStyle: card.textStyle } : {}),
      body,
      viewMode: 'card',
    };
    return {
      status: 'ready',
      sourceType: 'todo',
      targetType: 'document',
      label,
      nextCard,
      losses,
      previewText: makePreviewSnippet(body || card.title),
    };
  }

  return {
    status: 'blocked',
    sourceType: 'todo',
    targetType,
    label,
    reason: '不支持此目标类型转换',
    shortReason: '不支持',
  };
}

function markdownLineToNoteHtml(line: string): string {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts
    .map((part, index) => (index % 2 === 1
      ? '<strong>' + escapeHtml(part.slice(2, -2)) + '</strong>'
      : escapeHtml(part)))
    .join('');
}

function planFromDocument(card: DocumentCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  if (targetType !== 'note') {
    return {
      status: 'blocked',
      sourceType: 'document',
      targetType,
      label,
      reason: '不支持此目标类型转换',
      shortReason: '不支持',
    };
  }
  const losses: ConversionLossItem[] = [];
  const hasMarkdownSyntax = /(?:^|\n)(?:#{1,6}\s|```|>\s|\|.+\||[-*+]\s|\d+\.\s)|\[[^\]]+\]\([^)]+\)/.test(card.body);
  if (hasMarkdownSyntax || card.caption?.trim() || card.viewMode === 'icon') {
    losses.push({
      code: 'document-structure',
      message: '长文档的目录标题、Markdown 结构或备注将以可读正文并入笔记，不再提供文档大纲视图。',
    });
  }
  const paragraphs: string[] = [];
  const plainParts: string[] = [];
  if (card.title.trim()) {
    paragraphs.push('<p>' + formatStyledHtml(card.title.trim(), { ...card.titleStyle, bold: true }) + '</p>');
    plainParts.push(card.title.trim());
  }
  const bodyBlocks = card.body.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of bodyBlocks) {
    if (!block.trim()) continue;
    const htmlLines = block.split('\n').map(markdownLineToNoteHtml).join('<br>');
    paragraphs.push('<p>' + htmlLines + '</p>');
    plainParts.push(block);
  }
  if (card.caption?.trim()) {
    paragraphs.push('<p>' + formatStyledHtml(card.caption.trim(), card.textStyle) + '</p>');
    plainParts.push(card.caption.trim());
  }
  const nextCard: NoteCard = {
    ...preserveBaseCard(card, 'note'),
    type: 'note',
    html: paragraphs.join(''),
  };
  return {
    status: 'ready',
    sourceType: 'document',
    targetType: 'note',
    label,
    nextCard,
    losses,
    previewText: makePreviewSnippet(plainParts.join('\n\n')),
  };
}

function planFromHeading(card: HeadingCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  if (targetType !== 'note') {
    return {
      status: 'blocked',
      sourceType: 'heading',
      targetType,
      label,
      reason: '不支持此目标类型转换',
      shortReason: '不支持',
    };
  }
  const losses: ConversionLossItem[] = [];
  if (card.align !== 'left' || card.level !== 1) {
    losses.push({
      code: 'heading-style',
      message: '大标题字号层级与对齐方式不会保留，将转为加粗笔记文本。',
    });
  }
  const html = card.text.trim()
    ? '<p>' + formatStyledHtml(card.text, { bold: true, color: card.textStyle?.color, hl: card.textStyle?.hl }) + '</p>'
    : '';
  const nextCard: NoteCard = {
    ...preserveBaseCard(card, 'note'),
    type: 'note',
    html,
  };
  return {
    status: 'ready',
    sourceType: 'heading',
    targetType: 'note',
    label,
    nextCard,
    losses,
    previewText: makePreviewSnippet(card.text),
  };
}

function escapePipeCell(value: string): string {
  return value.replaceAll('|', '\\|').replace(/\r\n?|\n/g, '<br>');
}

function planFromTable(card: TableCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  if (targetType !== 'note') {
    return {
      status: 'blocked',
      sourceType: 'table',
      targetType,
      label,
      reason: '不支持此目标类型转换',
      shortReason: '不支持',
    };
  }
  const colCount = Math.max(
    card.headers.length,
    ...card.rows.map(row => row.length),
  );
  const headers = Array.from({ length: colCount }, (_, i) => escapePipeCell(card.headers[i] ?? ''));
  const mdLines = [
    '| ' + headers.join(' | ') + ' |',
    '| ' + headers.map(() => '---').join(' | ') + ' |',
    ...card.rows.map(row => {
      const cells = Array.from({ length: colCount }, (_, i) => {
        const cell = row[i];
        if (!cell) return '';
        const text = escapePipeCell(cell.text);
        return cell.href ? `[${text || cell.href}](${cell.href})` : text;
      });
      return '| ' + cells.join(' | ') + ' |';
    }),
  ];
  const hasCellFormatting = Boolean(
    card.columnWidths?.length
    || card.headerStyles?.some(style => style.bold || style.color || style.hl)
    || card.rows.some(row => row.some(cell => cell.bold || cell.color || cell.hl || cell.href)),
  );
  const losses: ConversionLossItem[] = [];
  if (hasCellFormatting) {
    losses.push({
      code: 'table-formatting',
      message: '表格列宽与单元格样式将转为 Markdown 表格纯文本，单元格链接保留为 Markdown 链接文本。',
    });
  }
  const html = mdLines.map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  const nextCard: NoteCard = {
    ...preserveBaseCard(card, 'note'),
    type: 'note',
    html,
  };
  return {
    status: 'ready',
    sourceType: 'table',
    targetType: 'note',
    label,
    nextCard,
    losses,
    previewText: makePreviewSnippet(mdLines.join('\n')),
  };
}

function planFromLink(card: LinkCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  if (targetType !== 'media') {
    return {
      status: 'blocked',
      sourceType: 'link',
      targetType,
      label,
      reason: '不支持此目标类型转换',
      shortReason: '不支持',
    };
  }
  const embed = resolveMediaLink(card.url);
  if (!embed) {
    return {
      status: 'blocked',
      sourceType: 'link',
      targetType: 'media',
      label,
      reason: '当前链接不是已支持的音视频平台或直链，无法转换为音视频卡片',
      shortReason: '非有效媒体',
    };
  }
  const manualTitle = card.title.trim() && card.title.trim() !== card.hostname && !card.autoTitle
    ? card.title.trim()
    : '';
  const nextCard: MediaCard = {
    ...preserveBaseCard(card, 'media'),
    type: 'media',
    mediaKind: embed.mediaKind,
    url: embed.sourceUrl,
    title: manualTitle || suggestedMediaTitle(embed),
    autoTitle: !manualTitle,
    ...(card.titleStyle ? { titleStyle: card.titleStyle } : {}),
    ...(card.description ? { caption: card.description } : {}),
    ...(card.textStyle ? { textStyle: card.textStyle } : {}),
  };
  return {
    status: 'ready',
    sourceType: 'link',
    targetType: 'media',
    label,
    nextCard,
    losses: [],
    previewText: embed.sourceUrl,
    mediaEmbed: embed,
  };
}

function planFromMedia(card: MediaCard, targetType: ConvertibleTargetType): ConversionPlan {
  const label = TARGET_LABELS[targetType];
  if (targetType !== 'link') {
    return {
      status: 'blocked',
      sourceType: 'media',
      targetType,
      label,
      reason: '不支持此目标类型转换',
      shortReason: '不支持',
    };
  }
  const url = pastedURL(card.url);
  if (!url) {
    return {
      status: 'blocked',
      sourceType: 'media',
      targetType: 'link',
      label,
      reason: card.assetId ? '本地音视频文件没有可转换的网页链接' : '当前音视频没有有效的网页链接',
      shortReason: card.assetId ? '仅本地文件' : '无有效链接',
    };
  }
  const losses: ConversionLossItem[] = [];
  if (card.assetId) {
    losses.push({
      code: 'local-media-asset',
      message: '转换为链接卡片后将不再关联本地音视频附件，仅保留网页链接。',
    });
  }
  const normalized = normalizeURL(url);
  const nextCard: LinkCard = {
    ...preserveBaseCard(card, 'link'),
    type: 'link',
    url: normalized.url,
    hostname: normalized.hostname,
    faviconUrl: null,
    title: card.title || normalized.hostname,
    ...(card.autoTitle !== undefined ? { autoTitle: card.autoTitle } : {}),
    ...(card.titleStyle ? { titleStyle: card.titleStyle } : {}),
    ...(card.caption ? { description: card.caption } : {}),
    ...(card.textStyle ? { textStyle: card.textStyle } : {}),
  };
  return {
    status: 'ready',
    sourceType: 'media',
    targetType: 'link',
    label,
    nextCard,
    losses,
    previewText: normalized.url,
  };
}

export function planCardConversion(card: Card, targetType: ConvertibleTargetType): ConversionPlan {
  switch (card.type) {
    case 'note': return planFromNote(card, targetType);
    case 'todo': return planFromTodo(card, targetType);
    case 'document': return planFromDocument(card, targetType);
    case 'heading': return planFromHeading(card, targetType);
    case 'table': return planFromTable(card, targetType);
    case 'link': return planFromLink(card, targetType);
    case 'media': return planFromMedia(card, targetType);
    default:
      return {
        status: 'blocked',
        sourceType: card.type,
        targetType,
        label: TARGET_LABELS[targetType],
        reason: '当前卡片类型不支持原位转换',
        shortReason: '不支持',
      };
  }
}

export function getConversionPlans(card: Card): ConversionPlan[] {
  const targets = TARGET_MATRIX[card.type];
  if (!targets?.length) return [];
  return targets.map(targetType => planCardConversion(card, targetType));
}

export function commitCardConversion(
  cardId: CardId,
  targetType: ConvertibleTargetType,
): { plan: ConversionPlan; result: CardTransactionResult } {
  const state = useWorkspaceStore.getState();
  const liveCard = state.cards[cardId];
  if (!liveCard) {
    const blocked: ConversionPlanBlocked = {
      status: 'blocked',
      sourceType: 'note',
      targetType,
      label: TARGET_LABELS[targetType],
      reason: '目标卡片不存在或已被删除',
      shortReason: '目标已删',
    };
    return {
      plan: blocked,
      result: {
        ok: false,
        error: 'CARD_NOT_FOUND',
        failedIndex: 0,
        message: 'Card not found: ' + cardId,
      },
    };
  }
  const plan = planCardConversion(liveCard, targetType);
  if (plan.status === 'blocked') {
    return {
      plan,
      result: {
        ok: false,
        error: 'INVALID_CARD',
        failedIndex: 0,
        message: plan.reason,
      },
    };
  }
  const result = state.commitCardTransaction(
    [{ op: 'replace', cardId, nextCard: plan.nextCard }],
    { selectCardIds: [cardId] },
  );
  if (result.ok && plan.nextCard.type === 'media' && plan.nextCard.autoTitle && plan.mediaEmbed) {
    void fillMediaTitle(cardId, plan.mediaEmbed);
  }
  return { plan, result };
}

/**
 * Reuse smartPaste's URL/media recognizer when pasting a single URL into an empty NoteCard.
 * Non-empty notes return null and keep normal text pasting.
 */
export function convertEmptyNoteOnUrlPaste(
  cardId: CardId,
  pastedText: string,
  pastedHtml?: string,
  currentEditorText?: string,
): CardTransactionResult | null {
  const state = useWorkspaceStore.getState();
  const liveCard = state.cards[cardId];
  if (!liveCard || liveCard.type !== 'note') return null;
  if (!isNoteEmpty(liveCard.html)) return null;
  if (currentEditorText !== undefined && currentEditorText.trim().length > 0) return null;

  const intent = classifySmartPaste(pastedText, { html: pastedHtml });
  if (!intent || (intent.kind !== 'link' && intent.kind !== 'media')) return null;

  const base = preserveBaseCard(liveCard, intent.kind);
  let nextCard: LinkCard | MediaCard;
  let embed: MediaEmbed | null = null;

  if (intent.kind === 'media') {
    embed = resolveMediaLink(intent.url);
    if (!embed) return null;
    nextCard = {
      ...base,
      type: 'media',
      mediaKind: intent.mediaKind,
      url: intent.url,
      title: intent.title,
      autoTitle: intent.autoTitle,
    };
  } else {
    const normalized = normalizeURL(intent.url);
    nextCard = {
      ...base,
      type: 'link',
      url: normalized.url,
      hostname: normalized.hostname,
      faviconUrl: null,
      title: intent.title,
      autoTitle: intent.autoTitle,
    };
  }

  const result = state.commitCardTransaction(
    [{ op: 'replace', cardId, nextCard }],
    { selectCardIds: [cardId] },
  );
  if (result.ok && intent.kind === 'media' && intent.autoTitle && embed) {
    void fillMediaTitle(cardId, embed);
  }
  return result;
}
