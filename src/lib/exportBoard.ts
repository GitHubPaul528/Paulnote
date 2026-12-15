import { highlights, textColors } from './textPalette';
import { accents, connectorColors, samples } from './palette';
import { GFM, parser as markdownParser } from '@lezer/markdown';
import { countDocumentWords } from '../components/cards/DocumentCard';
import { headingFontSize } from '../components/cards/HeadingCard';
import { formatCounts, getBoardCounts, getColumnCounts, normalizeURL } from '../store/useWorkspaceStore';
import type { BoardId, Card, ConnectorLine, ImageStroke, LineStyle, TableCard, TextStyle, WorkspaceSnapshot } from '../types/workspace';
import { resolveBoardColorStyle } from './boardIcons';
import { contrastInk, formatRgb, normalizeHex } from './colorUtils';
import type { Point, Rect } from './geometry';
import { getAsset } from './idb';
import { lineClipPath } from './lineClip';
import { buildLinePath, routeConnector, defaultCurveOffset, resolveAnchorCardId } from './lineRouting';
import { mediaLabel, resolveMediaLink } from './mediaEmbed';

type Entities = Pick<WorkspaceSnapshot, 'boards' | 'cards' | 'lines'>;

function boardContents(boardId: BoardId, entities: Entities) {
  const board = entities.boards[boardId];
  if (!board) throw new Error('Board unavailable.');
  const roots: Card[] = [];
  const children = new Map<string, Card[]>();
  for (const card of Object.values(entities.cards)) {
    if (card.boardId !== boardId) continue;
    if (card.columnId === null) roots.push(card);
    else {
      const group = children.get(card.columnId) ?? [];
      group.push(card);
      children.set(card.columnId, group);
    }
  }
  for (const group of children.values()) group.sort((a, b) => a.order - b.order);
  return { board, roots, children };
}

function escapeText(value: string) {
  return value.replace(/([\\*`_\[\]|~])/g, '\\$1').replace(/&(?=(?:#\d+|#x[\da-f]+|[a-z]\w*);)/gi, '&amp;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function inline(value: string) {
  return escapeText(value.replace(/[\r\n]+/g, ' '));
}

function decodeText(value: string) {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (_, name: string) => {
    if (name[0] !== '#') return named[name.toLowerCase()];
    const numeric = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : '�';
  });
}

// Notes persist a small HTML vocabulary. Never insert imported markup into a document.
function noteText(html: string, markdown: boolean) {
  const source = html.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|iframe|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  const tokens = source.split(/(<\/?[a-z](?:[^>"']|"[^"]*"|'[^']*')*>)/gi);
  return tokens.map((token, i) => {
    if (i % 2 === 0) {
      const value = decodeText(token);
      return markdown ? escapeText(value) : value;
    }
    if (/^<\/?(?:p|div)\b/i.test(token)) return '\n\n';
    if (/^<br\b/i.test(token)) return markdown ? '  \n' : '\n';
    if (markdown && /^<\/?(?:strong|b)\b/i.test(token)) return '**';
    return '';
  }).join('').replace(/\n{3,}/g, '\n\n').trim();
}

function destination(value: string) {
  return value.replace(/[\s()<>|\\]/gu, c => c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c));
}

function link(text: string, raw: string) {
  const { url } = normalizeURL(raw);
  try {
    if (['http:', 'https:'].includes(new URL(url).protocol)) return '[' + text + '](' + destination(url) + ')';
  } catch { /* Keep incomplete links readable. */ }
  return text;
}

function tableHeaders(table: TableCard) {
  const size = table.rows.reduce((count, row) => Math.max(count, row.length), Math.max(1, table.headers.length));
  return Array.from({ length: size }, (_, index) => table.headers[index] ?? '');
}

function markdownTable(table: TableCard) {
  const cell = (value: string) => escapeText(value).replace(/\r\n?|\n/g, '<br>');
  const row = (values: string[]) => '| ' + values.join(' | ') + ' |';
  const headers = tableHeaders(table);
  return [row(headers.map(cell)), row(headers.map(() => '---')), ...table.rows.map(cells =>
    row(headers.map((_, i) => {
      const entry = cells[i];
      if (!entry) return '';
      return entry.href ? link(cell(entry.text || entry.href), entry.href) : cell(entry.text);
    })))].join('\n');
}

const gfm = markdownParser.configure(GFM);

function bundledDocumentBody(body: string) {
  if (!body.includes('```') && !body.includes('~~~')) return body;
  // Only a top-level fence can continue into the next card. A list or quote ends on outdent.
  const source = body.replace(/\r\n?/g, '\n');
  const lastBlock = gfm.parse(source).topNode.lastChild;
  if (lastBlock?.name !== 'FencedCode') return body;
  const marks = lastBlock.getChildren('CodeMark');
  if (marks.length !== 1) return body;
  const closingFence = source.slice(marks[0].from, marks[0].to);
  return body + (/[\r\n]$/.test(body) ? '' : '\n') + closingFence;
}

export function exportBoardToMarkdown(boardId: BoardId, entities: Entities, attachmentPaths?: ReadonlyMap<string, string>) {
  const { board, roots, children } = boardContents(boardId, entities);
  function serialize(card: Card): string {
    switch (card.type) {
      case 'column': return ['## ' + inline(card.title), ...(children.get(card.id) ?? []).map(serialize)].filter(Boolean).join('\n\n');
      case 'board': {
        const title = entities.boards[card.targetBoardId].title;
        return '- 📁 **' + inline(title) + '** (' + formatCounts(getBoardCounts(card.targetBoardId, entities.cards)) + ')';
      }
      case 'note': return noteText(card.html, true);
      case 'link': {
        const entry = '- ' + link(inline(card.title.trim() || card.hostname || normalizeURL(card.url).hostname), card.url);
        return attachmentPaths && card.description?.trim() ? entry + '  \n  ' + inline(card.description) : entry;
      }
      case 'todo': return [card.title && '### ' + inline(card.title), ...card.items.map(item => {
        const text = inline(item.text);
        const date = attachmentPaths && item.dueDate ? '（截止 ' + inline(item.dueDate) + '）' : '';
        return (item.done ? '- [x] ' : '- [ ] ') + (item.bold && text ? '**' + text + '**' : text) + date;
      })].filter(Boolean).join('\n');
      case 'table': return markdownTable(card);
      case 'document': {
        const title = card.title || '未命名文档';
        if (attachmentPaths) return `### ${inline(title)}\n\n${bundledDocumentBody(card.body)}`;
        return `### ${title}\n\n${card.body}`.trim();
      }
      case 'heading': return `${'#'.repeat(card.level + 1)} ${card.text}`.trim();
      case 'color': return `- 色卡：${card.name ? card.name + ' ' : ''}\`${card.hex}\``;
      case 'media': {
        const fallback = card.mediaKind === 'video' ? '视频' : '音频';
        if (!attachmentPaths) return card.url ? `- [${card.title || card.url}](${card.url})` : `- ${card.title || fallback}`;
        const title = inline(card.title.trim() || card.url || fallback);
        const entry = card.assetId ? '[' + title + '](' + attachmentPaths.get(card.assetId) + ')'
          : card.url ? link(title, card.url) : title;
        return '- ' + entry + (card.caption?.trim() ? '  \n  ' + inline(card.caption) : '');
      }
      case 'sketch': return card.caption ? `- 手绘草图：${card.caption}` : '- 手绘草图';
      case 'image': {
        const title = inline(card.title?.trim() || '');
        const caption = inline(card.caption);
        if (!card.assetId) return [title || '图片', caption].filter(Boolean).join('\n\n');
        if (!attachmentPaths) return '![' + (title || caption) + '](image:' + destination(card.assetId) + ')' + (title && caption ? '\n\n' + caption : '');
        const image = '![' + (title || caption) + '](' + attachmentPaths.get(card.assetId) + ')';
        return caption.trim() ? image + '\n\n' + caption : image;
      }
    }
  }
  roots.sort((a, b) => a.y - b.y || a.x - b.x);
  return ['# ' + inline(board.title), ...roots.map(serialize)].filter(Boolean).join('\n\n') + '\n';
}

async function loadImage(assetId: string) {
  const asset = await getAsset(assetId);
  if (!asset) throw new Error('Image unavailable: ' + assetId);
  const image = new Image();
  // A standalone SVG data URL also keeps SVG image documents origin-clean.
  const url = asset.blob.type === 'image/svg+xml' ? await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(asset.blob);
  }) : URL.createObjectURL(asset.blob);
  try {
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error('Could not decode image: ' + assetId);
  } finally {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
}

function wrapText(ctx: CanvasRenderingContext2D, value: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of value.split(/\r\n?|\n/)) {
    let line = '';
    for (const word of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (ctx.measureText(line + word).width <= width) { line += word; continue; }
      if (line.trimEnd()) lines.push(line.trimEnd());
      line = '';
      if (!word.trim()) continue;
      for (const char of word) {
        if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** Canvas dash pattern shared with `LineItem` (`strokeDasharray="6 4"`). */
export const EXPORT_LINE_DASH = [6, 4] as const;

function isExportHex(value: string | undefined): value is string {
  return !!value && value.length === 7 && value.charCodeAt(0) === 35 && /^[0-9a-f]{6}$/i.test(value.slice(1));
}

export function resolveExportLineColor(color: string | undefined, readToken: (token: string) => string): string {
  if (isExportHex(color)) return color.toLowerCase();
  const preset = connectorColors.find(entry => entry.id === color) ?? connectorColors[0];
  return readToken(preset.token.slice(2)).trim() || preset.fallback.toLowerCase();
}

export function resolveExportLineStrokeWidth(width?: number): number {
  return width === 1.5 || width === 2.5 || width === 4 ? width : 1.5;
}

export interface ExportLinePaint {
  color: string;
  strokeWidth: number;
  dashed: boolean;
  dash: number[];
  startArrow: boolean;
  endArrow: boolean;
}

export function resolveExportLinePaint(
  line: Pick<ConnectorLine, 'color' | 'strokeWidth' | 'dashed' | 'startMarker' | 'endMarker'>,
  readToken: (token: string) => string,
): ExportLinePaint {
  const dashed = line.dashed === true;
  return {
    color: resolveExportLineColor(line.color, readToken),
    strokeWidth: resolveExportLineStrokeWidth(line.strokeWidth),
    dashed,
    dash: dashed ? [...EXPORT_LINE_DASH] : [],
    startArrow: line.startMarker === 'arrow',
    endArrow: line.endMarker === 'arrow',
  };
}

/** Start arrow matches SVG `orient="auto-start-reverse"`: the tip points back along the path. */
export function exportLineArrowAngles(start: Point, end: Point, style: LineStyle, curveOffset?: number): { start: number; end: number } {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  const offset = style === 'curved' ? curveOffset ?? defaultCurveOffset(start, end) : 0;
  const cx = start.x + dx / 2 - (length ? dy / length * offset : 0);
  const cy = start.y + dy / 2 + (length ? dx / length * offset : 0);
  return {
    start: Math.atan2(cy - start.y, cx - start.x) + Math.PI,
    end: Math.atan2(end.y - cy, end.x - cx),
  };
}

export function resolveExportBoardFill(iconColor: string, readToken: (token: string) => string): string {
  const style = resolveBoardColorStyle(iconColor);
  if (style.startsWith('#')) return style;
  const token = /^var\(--([^)]+)\)$/.exec(style)?.[1];
  if (!token) return style;
  const preset = accents.find(key => token === 'icon-' + key) ?? 'slate';
  return readToken(token).trim() || samples[preset].toLowerCase();
}

export interface ScaledAnnotationStroke {
  color: string;
  lineWidth: number;
  lineCap: 'round';
  lineJoin: 'round';
  points: Array<{ x: number; y: number }>;
  dot: boolean;
  dotRadius: number;
}

export function scaleAnnotationStrokes(strokes: ImageStroke[], boxWidth: number, boxHeight: number): ScaledAnnotationStroke[] {
  const width = Number.isFinite(boxWidth) && boxWidth > 0 ? boxWidth : 0;
  const height = Number.isFinite(boxHeight) && boxHeight > 0 ? boxHeight : 0;
  if (!width || !height) return [];
  return strokes.flatMap(stroke => {
    if (!Number.isFinite(stroke.width) || stroke.width <= 0) return [];
    const points = stroke.points
      .filter(point => Number.isFinite(point.x) && Number.isFinite(point.y))
      .map(point => ({ x: point.x * width, y: point.y * height }));
    if (!points.length) return [];
    const lineWidth = stroke.width * width;
    const dot = points.length < 2;
    return [{
      color: stroke.color,
      lineWidth,
      lineCap: 'round' as const,
      lineJoin: 'round' as const,
      points,
      dot,
      dotRadius: dot ? Math.max(lineWidth / 2, 0.003 * width) : 0,
    }];
  });
}

function paintScaledStrokes(ctx: CanvasRenderingContext2D, strokes: ScaledAnnotationStroke[]) {
  if (!strokes.length) return;
  ctx.save();
  for (const stroke of strokes) {
    ctx.lineCap = stroke.lineCap;
    ctx.lineJoin = stroke.lineJoin;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.lineWidth;
    const first = stroke.points[0];
    if (!first) continue;
    if (stroke.dot) {
      ctx.beginPath();
      ctx.arc(first.x, first.y, stroke.dotRadius, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (const point of stroke.points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function exportCardChrome(card: Pick<Card, 'type' | 'transparent'>): { framed: boolean } {
  if (card.type === 'heading') return { framed: false };
  if (card.type === 'sketch' && card.transparent === true) return { framed: false };
  return { framed: true };
}

export function exportDocumentSummary(card: { title: string; body: string; viewMode: 'icon' | 'card' }) {
  const words = countDocumentWords(card.body);
  return { viewMode: card.viewMode, title: card.title.trim() || '未命名文档', words, countLabel: words + ' 字' };
}

export function exportHeadingMetrics(level: 1 | 2 | 3, align: 'left' | 'center' | 'right') {
  const fontSize = headingFontSize(level);
  return { borderless: true as const, fontWeight: 700 as const, fontSize, align, lineHeight: fontSize * 1.2 };
}

export function exportColorSwatch(card: { hex: string; name: string }) {
  const hex = normalizeHex(card.hex);
  return {
    hex: hex ?? card.hex,
    name: card.name.trim() || '未命名颜色',
    rgb: hex ? formatRgb(hex) : '',
    ink: !hex || contrastInk(hex) === 'dark' ? 'dark' as const : 'light' as const,
  };
}

export function exportMediaBadge(card: { mediaKind: 'audio' | 'video'; url: string; assetId?: string; title: string }) {
  const embed = card.url ? resolveMediaLink(card.url) : null;
  const badge = card.assetId
    ? (card.mediaKind === 'video' ? '本地视频' : '本地音频')
    : embed ? mediaLabel(embed)
    : (card.mediaKind === 'video' ? '视频' : '音频');
  return { badge, title: card.title.trim() || (card.mediaKind === 'video' ? '视频' : '音频') };
}

type Paint = () => void;

export async function exportBoardToPng(boardId: BoardId, entities: Entities, { scale = 2 } = {}): Promise<Blob> {
  const { roots, children } = boardContents(boardId, entities);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable.');
  const ctx = context;
  const css = getComputedStyle(document.documentElement);
  const color = (name: string) => css.getPropertyValue('--' + name).trim();
  const family = css.fontFamily || 'sans-serif';
  const rects = new Map<string, Rect>();
  const frames: Paint[] = [];
  const faces: Rect[] = [];
  const images = new Map<string, HTMLImageElement>();
  const visible = roots.flatMap(card => card.type === 'column' && !card.collapsed ? children.get(card.id) ?? [] : [card]);
  for (const id of new Set(visible.flatMap(card => card.type === 'image' && card.assetId ? [card.assetId] : []))) {
    images.set(id, await loadImage(id));
  }

  function layout(card: Card, x: number, y: number, width: number): number {
    const content: Paint[] = [];
    const rect = { x, y, width, height: 0 };
    const custom = card.tint?.startsWith('#') ? card.tint : undefined;
    const tint = custom ?? (card.tint && card.tint !== 'default' ? color('tint-' + card.tint) : '');
    const accent = card.topStripColor;
    const strip = accent && (accent.startsWith('#') ? normalizeHex(accent) : color('icon-' + accent));
    const fill = tint || color(card.type === 'column' ? 'bg-column' : 'bg-card');
    const framed = exportCardChrome(card).framed;
    rects.set(card.id, rect);
    if (card.type !== 'column' || card.collapsed) faces.push(rect);
    frames.push(() => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, width, rect.height, 3);
      if (framed) {
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = color('border-card');
        ctx.stroke();
      }
      ctx.clip();
      ctx.translate(x, y);
      for (const paint of content) paint();
      if (strip) {
        ctx.fillStyle = strip;
        ctx.fillRect(0, 0, width, 3);
      }
      ctx.restore();
    });
    let top = card.type === 'heading' ? 2 : 12;
    function ink(style: TextStyle | undefined, fallback: string) {
      if (style?.hl) return color('hl-' + style.hl.split('-')[0] + '-fg');
      if (style?.color) return color(textColors[style.color].slice(2));
      return custom && framed ? color('swatch-ink-' + contrastInk(custom)) : color(fallback);
    }
    function highlight(style: TextStyle | undefined, lines: string[], left: number, baseline: number,
      limit: number, size: number, step: number, align: CanvasTextAlign = 'left') {
      if (!style?.hl) return;
      ctx.fillStyle = color(highlights[style.hl].slice(2));
      lines.forEach((line, i) => {
        const w = Math.min(limit, ctx.measureText(line).width);
        const offset = align === 'center' ? (limit - w) / 2 : align === 'right' ? limit - w : 0;
        if (w > 0) ctx.fillRect(left + offset, baseline + step * i - size, w, size + 2);
      });
    }
    function text(value: string, left = 12, token = 'text-primary', bold = false, size = 14, style?: TextStyle) {
      const font = ((style?.bold ?? bold) ? '600 ' : '') + size + 'px ' + family;
      ctx.font = font;
      const lines = wrapText(ctx, value, width - left - 12);
      const lineHeight = size + 6;
      const baseline = top + size;
      content.push(() => {
        ctx.font = font;
        highlight(style, lines, left, baseline, width - left - 12, size, lineHeight);
        ctx.fillStyle = ink(style, token);
        lines.forEach((line, i) => ctx.fillText(line, left, baseline + i * lineHeight));
      });
      top += lines.length * lineHeight;
    }
    switch (card.type) {
      case 'column':
        text(card.title, 12, 'text-primary', true, 15, card.textStyle);
        text(formatCounts(getColumnCounts(card.id, entities.cards)), 12, 'text-muted', false, 12);
        if (!card.collapsed) {
          faces.push({ ...rect, height: top });
          for (const child of children.get(card.id) ?? []) {
            top += 8;
            top += layout(child, x + 12, y + top, Math.max(1, width - 24));
          }
        }
        break;
      case 'board': {
        const target = entities.boards[card.targetBoardId];
        const iconFill = resolveExportBoardFill(target.iconColor, color);
        content.push(() => {
          ctx.fillStyle = iconFill;
          ctx.beginPath();
          ctx.roundRect(12, 12, 30, 30, 6);
          ctx.fill();
          ctx.fillStyle = color('bg-card');
          ctx.fillRect(18, 23, 18, 12);
          ctx.fillRect(18, 20, 8, 4);
        });
        text(target.title, 52, 'text-primary', true, 14, card.textStyle);
        text(formatCounts(getBoardCounts(target.id, entities.cards)), 52, 'text-muted', false, 12);
        break;
      }
      case 'note': text(noteText(card.html, false)); break;
      case 'link':
        text(card.title || card.url, 12, 'text-primary', true, 14, card.titleStyle);
        text(card.hostname || normalizeURL(card.url).hostname, 12, 'text-muted', false, 12);
        if (card.description) text(card.description, 12, 'text-secondary', false, 13, card.textStyle);
        break;
      case 'todo':
        if (card.title) text(card.title, 12, 'text-primary', true, 14, card.textStyle);
        for (const item of card.items) {
          const rowTop = top + 2;
          content.push(() => {
            ctx.strokeStyle = color(item.done ? 'accent-primary' : 'text-secondary');
            ctx.strokeRect(12, rowTop, 13, 13);
            if (item.done) {
              ctx.beginPath();
              ctx.moveTo(14, rowTop + 6); ctx.lineTo(17, rowTop + 10); ctx.lineTo(23, rowTop + 3);
              ctx.stroke();
            }
          });
          text(item.text, 32, item.done ? 'text-muted' : 'text-primary', item.bold, 14, item);
        }
        break;
      case 'image': {
        if (!card.assetId) {
          text(card.title || '图片', 12, 'text-primary', true, 14, card.titleStyle);
          if (card.caption) text(card.caption, 12, 'text-secondary', false, 13, card.textStyle);
          break;
        }
        const image = images.get(card.assetId)!;
        const height = width * image.naturalHeight / image.naturalWidth;
        const annotations = card.annotations?.length ? scaleAnnotationStrokes(card.annotations, width, height) : [];
        content.push(() => {
          ctx.drawImage(image, 0, 0, width, height);
          paintScaledStrokes(ctx, annotations);
        });
        top = height;
        if (card.title) { top += 4; text(card.title, 12, 'text-primary', true, 14, card.titleStyle); }
        if (card.caption) { top += 4; text(card.caption, 12, 'text-secondary', false, 13, card.textStyle); }
        break;
      }
      case 'table': {
        const headers = tableHeaders(card);
        const cellWidth = width / headers.length;
        top = 0;
        const rows = [headers.map((value, i) => ({ ...card.headerStyles?.[i], text: value, href: '' })), ...card.rows];
        rows.forEach((row, r) => {
          const font = (i: number) => ((row[i]?.bold ?? (r === 0)) ? '600 ' : '') + '13px ' + family;
          const cells = headers.map((_, i) => {
            ctx.font = font(i);
            return wrapText(ctx, row[i]?.text || row[i]?.href || '', cellWidth - 12);
          });
          const height = cells.reduce((h, lines) => Math.max(h, lines.length * 18 + 8), 26);
          const rowTop = top;
          content.push(() => {
            if (r === 0) { ctx.fillStyle = color('bg-table-header'); ctx.fillRect(0, rowTop, width, height); }
            cells.forEach((lines, i) => {
              const left = i * cellWidth;
              ctx.strokeStyle = color('border-table');
              ctx.strokeRect(left, rowTop, cellWidth, height);
              ctx.font = font(i);
              highlight(row[i], lines, left + 6, rowTop + 17, cellWidth - 12, 13, 18);
              ctx.fillStyle = ink(row[i], row[i]?.href ? 'text-link' : 'text-primary');
              lines.forEach((line, n) => ctx.fillText(line, left + 6, rowTop + 17 + n * 18, Math.max(1, cellWidth - 12)));
            });
          });
          top += height;
        });
        break;
      }
      case 'document': {
        const summary = exportDocumentSummary(card);
        if (summary.viewMode === 'icon') {
          content.push(() => {
            ctx.fillStyle = color('bg-column-slot') || '#f6f7f8';
            ctx.beginPath();
            ctx.roundRect(12, 12, 36, 36, 6);
            ctx.fill();
            ctx.strokeStyle = color('text-secondary') || '#57606a';
            ctx.strokeRect(22, 20, 16, 20);
            ctx.beginPath();
            ctx.moveTo(25, 26); ctx.lineTo(35, 26);
            ctx.moveTo(25, 30); ctx.lineTo(35, 30);
            ctx.moveTo(25, 34); ctx.lineTo(32, 34);
            ctx.stroke();
          });
          text(summary.title, 56, 'text-primary', true, 14, card.titleStyle);
          text(summary.countLabel, 56, 'text-muted', false, 12);
        } else {
          const preview = card.body.trim() || '双击开始写作';
          const font = '13px ' + family;
          ctx.font = font;
          const lines = wrapText(ctx, preview, Math.max(1, width - 48)).slice(0, 6);
          const previewHeight = Math.max(72, lines.length * 20 + 16);
          const previewTop = top;
          content.push(() => {
            ctx.fillStyle = color('bg-column-slot') || '#f6f7f8';
            ctx.beginPath();
            ctx.roundRect(12, previewTop, width - 24, previewHeight, 4);
            ctx.fill();
            ctx.font = font;
            ctx.fillStyle = color(card.body.trim() ? 'text-primary' : 'text-muted') || '#1f2328';
            lines.forEach((line, index) => ctx.fillText(line, 22, previewTop + 20 + index * 20));
          });
          top += previewHeight + 8;
          text(summary.title, 12, 'text-primary', true, 14, card.titleStyle);
          text(summary.countLabel, 12, 'text-muted', false, 12);
          if (card.caption?.trim()) text(card.caption, 12, 'text-secondary', false, 13, card.textStyle);
        }
        break;
      }
      case 'heading': {
        const metrics = exportHeadingMetrics(card.level, card.align);
        const font = (card.textStyle?.bold === false ? 400 : metrics.fontWeight) + ' ' + metrics.fontSize + 'px ' + family;
        ctx.font = font;
        const pad = 4;
        const lines = wrapText(ctx, card.text, Math.max(1, width - pad * 2));
        const baseline = top + metrics.fontSize;
        content.push(() => {
          ctx.font = font;
          highlight(card.textStyle, lines, pad, baseline, width - 2 * pad, metrics.fontSize, metrics.lineHeight, metrics.align);
          ctx.fillStyle = ink(card.textStyle, 'text-primary');
          ctx.textAlign = metrics.align;
          const left = metrics.align === 'center' ? width / 2 : metrics.align === 'right' ? width - pad : pad;
          lines.forEach((line, index) => ctx.fillText(line, left, baseline + index * metrics.lineHeight));
          ctx.textAlign = 'left';
        });
        top += Math.max(1, lines.length) * metrics.lineHeight;
        break;
      }
      case 'color': {
        const swatch = exportColorSwatch(card);
        const block = 88;
        const shown = normalizeHex(card.hex);
        content.push(() => {
          ctx.fillStyle = shown ?? (color('bg-column-slot') || '#f6f7f8');
          ctx.fillRect(0, 0, width, block);
          ctx.fillStyle = swatch.ink === 'light' ? (color('swatch-ink-light') || '#ffffff') : (color('swatch-ink-dark') || '#000000');
          ctx.font = '500 15px ' + family;
          ctx.textAlign = 'center';
          ctx.fillText(swatch.hex, width / 2, block / 2 + 5);
          ctx.textAlign = 'left';
        });
        top = block + 8;
        text(swatch.name, 12, 'text-primary', true, 14, card.textStyle);
        if (swatch.rgb) text(swatch.rgb, 12, 'text-muted', false, 12);
        break;
      }
      case 'media': {
        const meta = exportMediaBadge(card);
        const font = '600 11px ' + family;
        ctx.font = font;
        const badgeWidth = ctx.measureText(meta.badge).width + 16;
        content.push(() => {
          ctx.font = font;
          ctx.fillStyle = color('bg-hover') || '#f3f4f6';
          ctx.beginPath();
          ctx.roundRect(12, 12, badgeWidth, 20, 10);
          ctx.fill();
          ctx.fillStyle = color('text-secondary') || '#57606a';
          ctx.fillText(meta.badge, 20, 26);
        });
        top = 40;
        text(meta.title, 12, 'text-primary', true, 14, card.titleStyle);
        if (card.caption?.trim()) text(card.caption, 12, 'text-secondary', false, 13, card.textStyle);
        break;
      }
      case 'sketch': {
        const surfaceHeight = Math.max(96, Math.round(width * 0.7));
        const strokes = scaleAnnotationStrokes(card.strokes, width, surfaceHeight);
        content.push(() => paintScaledStrokes(ctx, strokes));
        top = surfaceHeight;
        if (card.caption?.trim()) { top += 8; text(card.caption, 12, 'text-secondary', false, 13, card.textStyle); }
        break;
      }
    }
    const bottomPad = card.type === 'heading' ? 4
      : card.type === 'table' || (card.type === 'image' && card.assetId && !card.title && !card.caption) || (card.type === 'sketch' && !card.caption?.trim()) ? 0
      : 12;
    rect.height = Math.max(card.type === 'heading' ? 20 : 24, top + bottomPad);
    return rect.height;
  }

  roots.sort((a, b) => a.zIndex - b.zIndex).forEach(card => layout(card, card.x, card.y, card.width));
  const bounds = [...rects.values()];
  const connectors: Paint[] = [];
  for (const line of Object.values(entities.lines)) {
    if (line.boardId !== boardId) continue;
    const from = rects.get(resolveAnchorCardId(line.fromCardId, entities.cards));
    const to = rects.get(resolveAnchorCardId(line.toCardId, entities.cards));
    if (!from || !to) continue;
    const { start, end } = routeConnector(line, entities.cards, from, to);
    const { d, midpoint } = buildLinePath(start, end, line.style, line.curveOffset);
    // A quadratic stays inside the hull of its endpoints and control point.
    bounds.push({ x: 2 * midpoint.x - (start.x + end.x) / 2, y: 2 * midpoint.y - (start.y + end.y) / 2, width: 0, height: 0 });
    ctx.font = '12px ' + family;
    const labelWidth = line.label ? ctx.measureText(line.label).width + 12 : 0;
    if (labelWidth) bounds.push({ x: midpoint.x - labelWidth / 2, y: midpoint.y - 10, width: labelWidth, height: 20 });
    const linePaint = resolveExportLinePaint(line, color);
    const arrowAngles = exportLineArrowAngles(start, end, line.style, line.curveOffset);
    connectors.push(() => {
      ctx.strokeStyle = ctx.fillStyle = linePaint.color;
      ctx.lineWidth = linePaint.strokeWidth;
      ctx.setLineDash(linePaint.dashed ? [...EXPORT_LINE_DASH] : []);
      ctx.stroke(new Path2D(d));
      ctx.setLineDash([]);
      const arrowHead = (point: Point, angle: number) => {
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(-8, -3); ctx.lineTo(-8, 3); ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      if (linePaint.endArrow) arrowHead(end, arrowAngles.end);
      if (linePaint.startArrow) arrowHead(start, arrowAngles.start);
      if (line.label) {
        ctx.fillStyle = color('bg-card');
        ctx.fillRect(midpoint.x - labelWidth / 2, midpoint.y - 10, labelWidth, 20);
        ctx.fillStyle = color('text-secondary');
        ctx.font = '12px ' + family;
        ctx.fillText(line.label, midpoint.x - labelWidth / 2 + 6, midpoint.y + 4);
      }
    });
  }
  if (!bounds.length) bounds.push({ x: 0, y: 0, width: 240, height: 120 });
  const left = Math.floor(bounds.reduce((a, r) => Math.min(a, r.x), Infinity)) - 24;
  const top = Math.floor(bounds.reduce((a, r) => Math.min(a, r.y), Infinity)) - 24;
  const width = Math.ceil(bounds.reduce((a, r) => Math.max(a, r.x + r.width), -Infinity) - left + 24);
  const height = Math.ceil(bounds.reduce((a, r) => Math.max(a, r.y + r.height), -Infinity) - top + 24);
  const pixelsWide = Math.ceil(width * scale), pixelsHigh = Math.ceil(height * scale);
  if (!(scale > 0 && pixelsWide > 0 && pixelsHigh > 0 && pixelsWide <= 32767 && pixelsHigh <= 32767 && pixelsWide * pixelsHigh <= 64_000_000)) {
    throw new Error('Board is too large for a PNG at this resolution. Move cards closer together and try again.');
  }
  canvas.width = pixelsWide;
  canvas.height = pixelsHigh;
  ctx.scale(scale, scale);
  ctx.fillStyle = color('bg-canvas');
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = color('bg-canvas-dot');
  ctx.beginPath();
  for (let x = ((-left % 18) + 18) % 18; x < width; x += 18) {
    for (let y = ((-top % 18) + 18) % 18; y < height; y += 18) {
      ctx.moveTo(x + 1, y); ctx.arc(x, y, 1, 0, 2 * Math.PI);
    }
  }
  ctx.fill();
  ctx.translate(-left, -top);
  for (const paint of frames) paint();
  if (connectors.length) {
    ctx.save();
    ctx.clip(new Path2D(lineClipPath({ x: left, y: top, width, height }, faces)));
    for (const paint of connectors) paint();
    ctx.restore();
  }
  try {
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('Could not encode this board as PNG.')), 'image/png'));
  } finally {
    canvas.width = canvas.height = 1;
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-');
  document.body.append(anchor);
  try { anchor.click(); } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
