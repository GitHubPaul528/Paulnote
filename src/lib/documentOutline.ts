import { getWorkspaceMeta, setWorkspaceMeta } from './idb';

export type DocumentBlock =
  | { kind: 'h'; level: 1 | 2 | 3; text: string; offset: number; occurrence: number }
  | { kind: 'p'; lines: string[]; offset: number }
  | { kind: 'ul'; items: string[]; offset: number }
  | { kind: 'ol'; items: string[]; offset: number }
  | { kind: 'quote'; lines: string[]; offset: number }
  | { kind: 'code'; text: string; offset: number };

export interface OutlineHeading {
  level: 1 | 2 | 3;
  text: string;
  /** Start of the heading line in the original source, so duplicates stay distinct. */
  offset: number;
  /** Zero-based index among headings with the same source text. */
  occurrence: number;
}

export interface DocumentReadingPosition {
  /** Source offset of the heading for this section. Zero means before the first heading. */
  anchor: number;
  /** Caret or section offset in the original source. */
  offset: number;
}

interface SourceLine {
  text: string;
  offset: number;
}

function structural(line: string) {
  return line.startsWith('```') || line.startsWith('>') || /^(#{1,3})[ \t]+/.test(line) || /^[-*][ \t]+/.test(line) || /^\d+[.)][ \t]+/.test(line);
}

/** Line starts in the original string. CRLF remains two source characters; the editor maps those separately. */
export function documentLines(source: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let offset = 0;
  while (offset <= source.length) {
    let end = offset;
    while (end < source.length && source[end] !== '\n' && source[end] !== '\r') end += 1;
    lines.push({ text: source.slice(offset, end), offset });
    if (end >= source.length) break;
    offset = end + (source[end] === '\r' && source[end + 1] === '\n' ? 2 : 1);
    if (offset === source.length) {
      lines.push({ text: '', offset });
      break;
    }
  }
  return lines;
}

/** Same block rules as the long-document preview: H1–H3 only, fenced lines are not headings. */
export function parseDocumentMarkdown(source: string): DocumentBlock[] {
  const lines = documentLines(source);
  const blocks: DocumentBlock[] = [];
  const seen = new Map<string, number>();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.text.trim()) { i += 1; continue; }
    if (line.text.startsWith('```')) {
      const collected: string[] = [];
      const offset = line.offset;
      i += 1;
      while (i < lines.length && !lines[i].text.startsWith('```')) collected.push(lines[i++].text);
      if (i < lines.length) i += 1;
      blocks.push({ kind: 'code', text: collected.join('\n'), offset });
      continue;
    }
    const heading = /^(#{1,3})[ \t]+(.*)$/.exec(line.text);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const occurrence = seen.get(text) ?? 0;
      seen.set(text, occurrence + 1);
      blocks.push({
        kind: 'h',
        level: level === 2 ? 2 : level === 3 ? 3 : 1,
        text,
        offset: line.offset,
        occurrence,
      });
      i += 1;
      continue;
    }
    if (/^[-*][ \t]+/.test(line.text)) {
      const items: string[] = [];
      const offset = line.offset;
      while (i < lines.length && /^[-*][ \t]+/.test(lines[i].text)) items.push(lines[i++].text.replace(/^[-*][ \t]+/, ''));
      blocks.push({ kind: 'ul', items, offset });
      continue;
    }
    if (/^\d+[.)][ \t]+/.test(line.text)) {
      const items: string[] = [];
      const offset = line.offset;
      while (i < lines.length && /^\d+[.)][ \t]+/.test(lines[i].text)) items.push(lines[i++].text.replace(/^\d+[.)][ \t]+/, ''));
      blocks.push({ kind: 'ol', items, offset });
      continue;
    }
    if (line.text.startsWith('>')) {
      const quote: string[] = [];
      const offset = line.offset;
      while (i < lines.length && lines[i].text.startsWith('>')) quote.push(lines[i++].text.replace(/^>[ \t]?/, ''));
      blocks.push({ kind: 'quote', lines: quote, offset });
      continue;
    }
    const paragraph: string[] = [];
    const offset = line.offset;
    while (i < lines.length && lines[i].text.trim() && !structural(lines[i].text)) paragraph.push(lines[i++].text);
    blocks.push({ kind: 'p', lines: paragraph, offset });
  }
  return blocks;
}

export function extractDocumentOutline(source: string): OutlineHeading[] {
  return parseDocumentMarkdown(source).flatMap(block => block.kind === 'h'
    ? [{ level: block.level, text: block.text, offset: block.offset, occurrence: block.occurrence }]
    : []);
}

export function outlineLabel(entry: OutlineHeading, entries: readonly OutlineHeading[]): string {
  const text = entry.text.trim() || '空标题';
  const duplicated = entries.some(other => other.offset !== entry.offset && other.text === entry.text);
  return duplicated ? text + '，第 ' + (entry.occurrence + 1) + ' 处' : text;
}

/**
 * Textarea values normalize newlines to LF: CRLF drops the CR, and a lone CR becomes LF.
 * Outline offsets stay in the original source. These two functions convert caret positions.
 */
export function editorText(source: string) {
  return source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function sourceToEditorOffset(source: string, offset: number) {
  const end = Math.max(0, Math.min(offset, source.length));
  let editor = 0;
  for (let index = 0; index < end; index += 1) {
    if (source[index] === '\r' && source[index + 1] === '\n') continue;
    editor += 1;
  }
  return editor;
}

export function editorToSourceOffset(source: string, editorOffset: number) {
  const target = Math.max(0, editorOffset);
  let editor = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (editor === target) return index;
    if (source[index] === '\r' && source[index + 1] === '\n') continue;
    editor += 1;
  }
  return source.length;
}

/** Caret from a textarea, mapped back onto the stored source when the value is only newline-normalized. */
export function readingFromEditor(source: string, editorValue: string, editorOffset: number): DocumentReadingPosition {
  const sameText = editorValue === editorText(source);
  const basis = sameText ? source : editorValue;
  const offset = sameText
    ? editorToSourceOffset(source, editorOffset)
    : Math.max(0, Math.min(editorOffset, editorValue.length));
  return { anchor: sectionAnchor(extractDocumentOutline(basis), offset), offset };
}

/** Scroll updates the in-memory position immediately. Persistence is the caller's debounce. */
export function positionFromScroll(source: string, offset: number): DocumentReadingPosition {
  const clamped = Math.max(0, Math.min(Number.isFinite(offset) ? Math.trunc(offset) : 0, source.length));
  return { anchor: sectionAnchor(extractDocumentOutline(source), clamped), offset: clamped };
}

/**
 * A jump stays put while the preview is still at the scroll it was placed at.
 * A short last section may be unable to reach the top; being at the bottom does not itself select that section.
 * Once the reader scrolls, the heading at the top of the viewport takes over.
 */
export function settlePreviewReading(
  chosen: DocumentReadingPosition,
  placedScrollTop: number | null,
  scrollTop: number,
  visibleOffset: number,
  source: string,
): DocumentReadingPosition {
  if (placedScrollTop !== null && Math.abs(scrollTop - placedScrollTop) <= 1) return chosen;
  return positionFromScroll(source, visibleOffset);
}

/** Heading that contains this source offset, or zero when the offset is above the first heading. */
export function sectionAnchor(outline: readonly OutlineHeading[], offset: number): number {
  let anchor = 0;
  for (const item of outline) {
    if (item.offset <= offset) anchor = item.offset;
    else break;
  }
  return anchor;
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

export function parseReadingPosition(value: unknown): DocumentReadingPosition | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as { anchor?: unknown; offset?: unknown };
  if (!isIndex(record.anchor) || !isIndex(record.offset)) return null;
  return { anchor: record.anchor, offset: record.offset };
}

/**
 * Keeps a stored caret inside the current document.
 * A deleted heading falls back to the section that now contains the clamped offset.
 * Unreadable metadata starts at the top.
 */
export function resolveReadingPosition(source: string, stored: unknown): DocumentReadingPosition {
  const parsed = parseReadingPosition(stored);
  if (!parsed) return { anchor: 0, offset: 0 };
  const length = source.length;
  const outline = extractDocumentOutline(source);
  const heading = outline.find(item => item.offset === parsed.anchor);
  if (!heading) {
    const offset = Math.min(length, parsed.offset);
    return { anchor: sectionAnchor(outline, offset), offset };
  }
  const next = outline.find(item => item.offset > heading.offset);
  const sectionEnd = next ? next.offset : length;
  let offset = Math.min(parsed.offset, length);
  if (offset < heading.offset || offset > sectionEnd) offset = Math.min(heading.offset, length);
  return { anchor: heading.offset, offset };
}

export function readingMetaKey(documentId: string) {
  return 'documentReading:' + documentId;
}

export async function loadDocumentReading(documentId: string): Promise<unknown> {
  try {
    return await getWorkspaceMeta(readingMetaKey(documentId));
  } catch {
    return undefined;
  }
}

/** Local preference only. Callers must not write this into the card, backup snapshot, or undo stack. */
export async function saveDocumentReading(documentId: string, position: DocumentReadingPosition): Promise<void> {
  const parsed = parseReadingPosition(position);
  if (!parsed) return;
  try {
    await setWorkspaceMeta(readingMetaKey(documentId), parsed);
  } catch {
    // The open document stays usable when local preference storage fails.
  }
}
