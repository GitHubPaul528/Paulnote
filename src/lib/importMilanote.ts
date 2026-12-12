import { prepareCard, useWorkspaceStore } from '../store/useWorkspaceStore';
import type { BoardId, Card, CardId, LinkCard, NoteCard, TableCard, TableCell, TodoItem } from '../types/workspace';
import { GRID_STEP, screenToWorld, snapToGrid } from './geometry';

type DraftItem = { type: 'heading'; text: string } | Pick<NoteCard, 'type' | 'html'> | Pick<LinkCard, 'type' | 'title' | 'url'>
  | Pick<TableCard, 'type' | 'headers' | 'rows'>
  | { type: 'todo'; title: string; items: Omit<TodoItem, 'id'>[] };

export interface ImportedBoardDraft {
  title: string;
  columns: { title: string; items: DraftItem[] }[];
  freeItems: DraftItem[];
}

export interface MilanoteParseOptions {
  mergeParagraphs?: boolean;
  retainHeadings?: boolean;
}

function emptyDraft(title?: string): ImportedBoardDraft {
  return { title: title?.trim() || 'Imported board', columns: [], freeItems: [] };
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function plain(value: string) {
  return value.replace(/\\([\\*`_\[\]|~])/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, entity: string) =>
      ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[entity] ?? '');
}

function noteLine(line: string) {
  const parts = line.split(/((?<!\\)\*\*.+?(?<!\\)\*\*)/g);
  return parts.map((part, i) => i % 2
    ? '<strong>' + escapeHtml(plain(part.slice(2, -2))) + '</strong>'
    : escapeHtml(plain(part))).join('');
}

function webUrl(value: string | null) {
  if (!value || !/^https?:\/\//i.test(value)) return undefined;
  try { new URL(value); return value; } catch { return undefined; }
}

const mdLink = /\[((?:\\.|[^\[\]\\])*)\]\((https?:\/\/(?:\([^()\s]*\)|[^()\s])+)\)/gi;

function markdownCell(value: string): TableCell {
  let href: string | undefined;
  const label = value.trim().replace(mdLink, (_, text: string, url: string) => {
    href ??= webUrl(plain(url));
    return text;
  });
  const text = plain(label.replace(/<br\s*\/?>/gi, '\n'));
  return href ? { text, href } : { text };
}

function splitRow(value: string) {
  const parts = value.trim().match(/\\.|[^\\|]+|[\\|]/g) ?? [];
  if (parts[0] === '|') parts.shift();
  if (parts.at(-1) === '|') parts.pop();
  const cells = [''];
  for (const part of parts) {
    if (part === '|') cells.push('');
    else cells[cells.length - 1] += part;
  }
  return cells.map(cell => cell.trim());
}

const taskLine = /^[-*+]\s+\[([ xX])\](?:\s+(.*)|$)/;

export function parseMilanoteMarkdown(md: string, fallbackTitle?: string, options?: MilanoteParseOptions): ImportedBoardDraft {
  const draft = emptyDraft(fallbackTitle);
  const merge = options?.mergeParagraphs === true;
  let items = draft.freeItems;
  const lines = md.split(/\r\n?|\n/).map(line => line.trim());
  let paragraph: string[] = [];
  let pending: string[] = [];
  let listBreak = false;
  function closeParagraph() {
    if (!paragraph.length) return;
    const html = '<p>' + paragraph.map(noteLine).join('<br>') + '</p>';
    paragraph = [];
    if (merge) pending.push(html);
    else items.push({ type: 'note', html });
  }
  function flushNote() {
    closeParagraph();
    listBreak = false;
    if (!pending.length) return;
    items.push({ type: 'note', html: pending.join('') });
    pending = [];
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) {
      if (merge && !listBreak) closeParagraph();
      else flushNote();
      continue;
    }
    const heading = /^(#{1,2})\s+(.+)$/.exec(line);
    if (heading) {
      flushNote();
      const title = plain(heading[2]);
      if (heading[1] === '#') {
        draft.title = title;
        if (options?.retainHeadings) {
          items = draft.freeItems;
          items.push({ type: 'heading', text: title });
        }
      }
      else { items = []; draft.columns.push({ title, items }); }
      continue;
    }
    const todoTitle = /^###\s+(.+)$/.exec(line);
    if (taskLine.test(line) || (todoTitle && taskLine.test(lines[i + 1] ?? ''))) {
      flushNote();
      if (todoTitle) i++;
      const tasks: Omit<TodoItem, 'id'>[] = [];
      do {
        const match = taskLine.exec(lines[i])!;
        const text = match[2] ?? '';
        const bold = /^\*\*(.+)\*\*$/.exec(text);
        tasks.push({ text: plain(bold?.[1] ?? text), done: match[1].toLowerCase() === 'x', ...(bold && { bold: true }) });
        i++;
      } while (taskLine.test(lines[i] ?? ''));
      i--;
      items.push({ type: 'todo', title: plain(todoTitle?.[1] ?? ''), items: tasks });
      continue;
    }
    if (line.includes('|') && lines[i + 1]?.includes('|')) {
      const headers = splitRow(line);
      const delimiter = splitRow(lines[i + 1]);
      if (delimiter.length === headers.length && delimiter.every(cell => /^:?-+:?$/.test(cell))) {
        flushNote();
        i++;
        const rows: TableCell[][] = [];
        while (lines[i + 1]?.includes('|') && !/^#|^[-*+]\s/.test(lines[i + 1])) {
          rows.push(splitRow(lines[++i]).map(markdownCell));
        }
        items.push({ type: 'table', headers: headers.map(cell => markdownCell(cell).text), rows });
        continue;
      }
    }
    const body = line.replace(/^[-*+]\s+/, '');
    const [link] = body.matchAll(mdLink);
    const standalone = link?.[0] === body;
    const url = webUrl(standalone ? plain(link[2]) : /^https?:\/\/\S+$/i.test(body) ? plain(body) : null);
    if (url) {
      flushNote();
      items.push({ type: 'link', title: standalone ? plain(link[1]) || url : url, url });
    } else {
      if (body !== line) {
        flushNote();
        listBreak = true;
      }
      paragraph.push(body);
    }
  }
  flushNote();
  return draft;
}

function htmlNote(node: Node): string {
  if (node.nodeType === 3) return escapeHtml(node.textContent ?? '');
  if (node.nodeName === 'BR') return '<br>';
  const content = Array.from(node.childNodes, htmlNote).join('');
  return /^(STRONG|B)$/.test(node.nodeName) ? '<strong>' + content + '</strong>' : content;
}

export function parseMilanoteHtml(html: string, fallbackTitle?: string, options?: MilanoteParseOptions): ImportedBoardDraft {
  // Template contents belong to an inert document, including resource-bearing elements.
  const doc = typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString('', 'text/html')
    : typeof document !== 'undefined' ? document : undefined;
  if (!doc) {
    // Without a DOM, retain readable text without interpreting input as active markup.
    const readable = html.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .replace(/<(script|style|template|iframe)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
    const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(readable)?.[1];
    const text = readable.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
      .replace(/<h1\b[^>]*>/gi, '\n# ').replace(/<h[23]\b[^>]*>/gi, '\n## ')
      .replace(/<\/(?:title|h[123]|p|li|div)>|<br\s*\/?>/gi, '\n\n').replace(/<[^>]*>/g, '');
    return parseMilanoteMarkdown(text, title ? plain(title) : fallbackTitle, options);
  }
  const template = doc.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  root.querySelectorAll('script,style,template,iframe,svg,math,noscript').forEach(node => node.remove());
  const draft = emptyDraft(root.querySelector('h1')?.textContent?.trim() || root.querySelector('title')?.textContent || fallbackTitle);
  let items = draft.freeItems;

  function note(node: Node, mergeable = false) {
    if (!node.textContent?.trim()) return;
    const html = '<p>' + htmlNote(node).trim() + '</p>';
    const last = items.at(-1);
    if (mergeable && options?.mergeParagraphs && last?.type === 'note') last.html += html;
    else items.push({ type: 'note', html });
  }

  function visit(node: Node) {
    if (node.nodeType !== 1) { if (node.nodeType === 3) note(node); return; }
    const el = node as HTMLElement;
    switch (el.tagName) {
      case 'H1':
        if (options?.retainHeadings && el.textContent.trim()) {
          items = draft.freeItems;
          items.push({ type: 'heading', text: el.textContent.trim() });
        }
        return;
      case 'TITLE': return;
      case 'H2': case 'H3':
        items = [];
        draft.columns.push({ title: el.textContent.trim(), items });
        return;
      case 'TABLE': {
        const [first, ...rest] = Array.from((el as HTMLTableElement).rows);
        if (!first) return;
        const hasHeader = first.parentElement?.tagName === 'THEAD' || Array.from(first.cells).some(cell => cell.tagName === 'TH');
        const headers = Array.from(first.cells, cell => hasHeader ? cell.textContent.trim() : '');
        const rows = (hasHeader ? rest : [first, ...rest]).map(row => Array.from(row.cells, cell => {
          const text = cell.textContent.trim();
          const href = webUrl(cell.querySelector('a[href]')?.getAttribute('href') ?? null);
          return href ? { text, href } : { text };
        }));
        items.push({ type: 'table', headers, rows });
        return;
      }
      case 'UL': case 'OL': {
        let tasks: Omit<TodoItem, 'id'>[] = [];
        for (const child of el.children) {
          const box = child.querySelector('input[type="checkbox"]');
          if (child.tagName === 'LI' && box?.closest('li') === child) {
            if (!tasks.length) items.push({ type: 'todo', title: '', items: tasks });
            tasks.push({ text: child.textContent.trim(), done: box.hasAttribute('checked') });
          } else { tasks = []; visit(child); }
        }
        return;
      }
      case 'A': {
        const url = webUrl(el.getAttribute('href'));
        if (url) items.push({ type: 'link', url, title: el.textContent.trim() || url });
        else note(el);
        return;
      }
      default:
        if (el.matches('p,li,div,section,article,strong,b,span,label') &&
            !el.querySelector('h1,h2,h3,table,a[href],ul,ol,p,div,section,article')) note(el, el.tagName === 'P');
        else el.childNodes.forEach(visit);
    }
  }
  root.childNodes.forEach(visit);
  return draft;
}

export function detectAndParseMilanote(content: string, filename = '', options?: MilanoteParseOptions) {
  const fallback = filename.replace(/\.(md|html?)$/i, '');
  const isHtml = /\.html?$/i.test(filename) || (!/\.md$/i.test(filename) &&
    /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html|html|head|meta|body|title|h[123]|table|p|div|ul|ol|a|section|article)\b/i.test(content));
  return isHtml ? parseMilanoteHtml(content, fallback, options) : parseMilanoteMarkdown(content, fallback, options);
}

function itemData(item: DraftItem) {
  return item.type === 'todo'
    ? { ...item, items: item.items.map(task => ({ ...task, id: crypto.randomUUID() })) } : item;
}

export function importIntoCanvas(draft: ImportedBoardDraft, canvas: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>, store = useWorkspaceStore) {
  const state = store.getState();
  const boardId = state.activeBoardId;
  const view = state.boards[boardId].viewport;
  const margin = Math.min(36, canvas.clientWidth / 4, canvas.clientHeight / 4);
  const bounds = {
    ...screenToWorld(margin, margin, view),
    width: (canvas.clientWidth - 2 * margin) / view.zoom,
    height: (canvas.clientHeight - 2 * margin) / view.zoom,
  };
  const roots: Card[] = [], descendants: Card[] = [];
  let contentWidth = 0;
  let x = 0, y = 0, rowHeight = 0;
  const gap = 2 * GRID_STEP;
  function nextRow() {
    if (x) y += Math.ceil(rowHeight / GRID_STEP) * GRID_STEP + gap;
    x = rowHeight = 0;
  }
  function place(card: Card, height: number) {
    if (x && x + card.width > bounds.width) nextRow();
    roots.push({ ...card, x, y });
    contentWidth = Math.max(contentWidth, x + card.width);
    x += Math.ceil(card.width / GRID_STEP) * GRID_STEP + gap;
    rowHeight = Math.max(rowHeight, height);
  }
  function estimate(item: DraftItem) {
    switch (item.type) {
      case 'heading': return 54 * Math.ceil(item.text.length / 14);
      case 'table': return (item.rows.length + 1) * 40;
      case 'todo': return 90 + item.items.reduce((h, task) => h + 28 * Math.max(1, Math.ceil(task.text.length / 10)), 0);
      case 'link': return 54 + 24 * Math.ceil(item.title.length / 12);
      case 'note': return 36 + item.html.split(/<br>|<\/p>/).reduce((h, part) => h + 22 * Math.ceil(part.length / 15), 0);
    }
  }
  for (const item of draft.freeItems) {
    if (item.type === 'heading') nextRow();
    const data = item.type === 'heading' ? { ...item, width: 324 } : itemData(item);
    place(prepareCard(item.type, boardId, null, data, 0), estimate(item));
    if (item.type === 'heading') nextRow();
  }
  nextRow();
  for (const column of draft.columns) {
    const parent = prepareCard('column', boardId, null, { title: column.title, width: 288 }, 0);
    place(parent, 108 + column.items.reduce((h, item) => h + estimate(item) + 8, 0));
    column.items.forEach((item, order) => descendants.push(
      prepareCard(item.type, boardId, parent.id, { ...itemData(item), order }, 0)));
  }
  // Center short imports. Keep the beginning of long ones near the visible top edge.
  const offset = {
    x: bounds.x + Math.max(0, (bounds.width - contentWidth) / 2),
    y: bounds.y + Math.max(0, (bounds.height - y - rowHeight) / 2),
  };
  const ids = state.pasteCardSelection({ roots, descendants, boards: [], lines: [] }, boardId, snapToGrid(offset));
  if (!ids.length) throw new Error('当前画布不可用。');
  return ids;
}

export function commitImportedBoard(draft: ImportedBoardDraft, targetParentBoardId: BoardId, store = useWorkspaceStore): BoardId {
  const { boards, createCard, updateBoard, navigateToBoard, deleteCards } = store.getState();
  const parent = boards[targetParentBoardId];
  if (!parent) throw new Error('父看板不可用。');
  const position = snapToGrid(screenToWorld(36, 36, parent.viewport));
  const siblings = Object.values(store.getState().cards)
    .filter(card => card.boardId === parent.id && card.columnId === null)
    .sort((a, b) => a.x - b.x);
  const boardWidth = 240;
  for (const sibling of siblings) {
    if (position.x + boardWidth + GRID_STEP <= sibling.x) break;
    position.x = Math.max(position.x, Math.ceil((sibling.x + sibling.width + GRID_STEP) / GRID_STEP) * GRID_STEP);
  }
  const boardCardId = createCard('board', { boardId: parent.id, ...position, initialData: { width: boardWidth } });
  try {
    const card = store.getState().cards[boardCardId];
    if (card.type !== 'board') throw new Error('无法创建导入的看板。');
    const boardId = card.targetBoardId;
    updateBoard(boardId, { title: draft.title });
    function add(item: DraftItem, columnId: CardId | null, x = 0, y = 0) {
      createCard(item.type, { boardId, columnId, x, y, initialData: itemData(item) });
    }
    const origin = 36;
    const stride = 324;
    const freeColumns = 3;
    const rowStride = 216;
    draft.columns.forEach((column, index) => {
      const columnId = createCard('column', { boardId, x: origin + stride * index, y: origin,
        initialData: { title: column.title, width: 280 } });
      for (const item of column.items) add(item, columnId);
    });
    const columnDepth = draft.columns.reduce((depth, column) => {
      const stack = column.items.length ? 96 + column.items.length * 112 : 144;
      return Math.max(depth, stack);
    }, 0);
    const freeTop = origin + (draft.columns.length ? Math.ceil(Math.max(rowStride, columnDepth) / GRID_STEP) * GRID_STEP : 0);
    draft.freeItems.forEach((item, index) => add(item, null,
      origin + stride * (index % freeColumns), freeTop + rowStride * Math.floor(index / freeColumns)));
    navigateToBoard(boardId);
    return boardId;
  } catch (error) {
    deleteCards([boardCardId]);
    throw error;
  }
}
