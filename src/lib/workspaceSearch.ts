import { cardTypeLabel } from '../components/chrome/uiCopy';
import type { Board, BoardCard, Card } from '../types/workspace';

export interface WorkspaceSearchResult {
  boardId: string;
  cardId?: string;
  title: string;
  context: string;
  snippet: string;
  /** Offsets into `snippet` for the matched text. */
  marks: Array<[number, number]>;
  /** Offsets into `title` for the matched text. */
  titleMarks: Array<[number, number]>;
  /** Todo due dates, kept off the created-day filter and the context path. */
  due?: string;
}

export interface SearchFacet {
  typeLabel: string;
  tags: string[];
  createdAt: number;
  dueDates: string[];
}

interface SearchField {
  text: string;
  folded: string;
}

export interface WorkspaceSearchEntry {
  boardId: string;
  cardId?: string;
  scopeId: string;
  title: SearchField;
  fallbackTitle: string;
  context: string;
  fields: SearchField[];
  facet: SearchFacet;
}

function field(value: string): SearchField {
  const text = value.trim().replace(/\s+/g, ' ');
  return { text, folded: text.toLocaleLowerCase() };
}

function noteBody(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html.replace(/<br\s*\/?>|<\/(?:p|div)>/gi, '$& ');
  for (const hidden of template.content.querySelectorAll('script,style,template')) hidden.remove();
  return template.content.textContent ?? '';
}

export function cardFields(card: Exclude<Card, BoardCard>): [string, ...(string | undefined)[]] {
  switch (card.type) {
    case 'note': return ['', noteBody(card.html)];
    case 'column': return [card.title];
    case 'image': return [card.title ?? '', card.caption];
    case 'link': return [card.title, card.description, card.url];
    case 'todo': return [card.title, ...card.items.map(item => item.text)];
    case 'table': return ['', ...card.headers, ...card.rows.flatMap(row => row.map(cell => cell.text))];
    case 'document': return [card.title, card.body, card.caption];
    case 'heading': return [card.text];
    case 'color': return [card.name, card.hex];
    case 'media': return [card.title, card.url, card.caption];
    case 'sketch': return [card.caption ?? ''];
  }
}

function tagTexts(labels: Card['labels']) {
  return (labels ?? []).map(label => label.text).filter(text => text.trim());
}

function dueDates(card: Card) {
  if (card.type !== 'todo') return [];
  return [...new Set(card.items.flatMap(item => item.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) ? [item.dueDate] : []))].sort();
}

function columnTitle(card: Card | undefined, cards: Record<string, Card>) {
  const column = card?.columnId ? cards[card.columnId] : undefined;
  return column?.type === 'column' ? column.title : '';
}

function compareId(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function boardPaths(boards: Record<string, Board>, cards: Record<string, Card>, entrances: Map<string, BoardCard>) {
  const siblings = new Map<string, Board[]>();
  for (const board of Object.values(boards)) {
    const key = JSON.stringify([board.parentId, board.title]);
    const group = siblings.get(key);
    if (group) group.push(board);
    else siblings.set(key, [board]);
  }
  const segments = new Map<string, string>();
  for (const group of siblings.values()) {
    group.sort((a, b) => compareId(a.id, b.id));
    group.forEach((board, i) => {
      const name = group.length > 1 ? `${board.title}（${i + 1}）` : board.title;
      segments.set(board.id, [columnTitle(entrances.get(board.id), cards), name].filter(Boolean).join(' / '));
    });
  }

  const paths = new Map<string, string>([['unsorted', '未整理']]);
  for (const board of Object.values(boards)) {
    const trail: Board[] = [];
    const seen = new Set<string>();
    let next: string | null = board.id;
    while (next && boards[next] && !paths.has(next) && !seen.has(next)) {
      seen.add(next);
      trail.push(boards[next]);
      next = boards[next].parentId;
    }
    let path = next ? paths.get(next) : '';
    for (const step of trail.reverse()) {
      path = [path, segments.get(step.id)].filter(Boolean).join(' / ');
      paths.set(step.id, path);
    }
  }
  return paths;
}

export function buildWorkspaceSearchIndex(boards: Record<string, Board>, cards: Record<string, Card>): WorkspaceSearchEntry[] {
  const entrances = new Map<string, BoardCard>();
  for (const card of Object.values(cards)) {
    if (card.type === 'board') entrances.set(card.targetBoardId, card);
  }
  const paths = boardPaths(boards, cards, entrances);
  const entries: WorkspaceSearchEntry[] = Object.values(boards).map(board => {
    const entrance = entrances.get(board.id);
    return {
      boardId: board.id,
      scopeId: entrance?.boardId ?? board.parentId ?? board.id,
      title: field(board.title),
      fallbackTitle: cardTypeLabel.board,
      context: paths.get(board.id) ?? '',
      fields: (entrance?.labels ?? []).map(label => field(label.text)),
      facet: {
        typeLabel: cardTypeLabel.board,
        tags: tagTexts(entrance?.labels),
        createdAt: board.createdAt,
        dueDates: [],
      },
    };
  });
  for (const card of Object.values(cards)) {
    if (card.type === 'board') continue;
    const [title, ...body] = cardFields(card);
    const type = cardTypeLabel[card.type];
    entries.push({
      boardId: card.boardId,
      cardId: card.id,
      scopeId: card.boardId,
      title: field(title),
      fallbackTitle: type,
      context: [paths.get(card.boardId), columnTitle(card, cards), type].filter(Boolean).join(' / '),
      fields: [...body, ...(card.labels ?? []).map(label => label.text)].flatMap(text => text ? [field(text)] : []),
      facet: { typeLabel: type, tags: tagTexts(card.labels), createdAt: card.createdAt, dueDates: dueDates(card) },
    });
  }
  return entries.sort((a, b) => compareId(a.cardId ?? a.boardId, b.cardId ?? b.boardId));
}

function mergeRanges(ranges: Array<[number, number]>) {
  const merged: Array<[number, number]> = [];
  for (const range of ranges.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const last = merged.at(-1);
    if (!last || range[0] > last[1]) merged.push([range[0], range[1]]);
    else last[1] = Math.max(last[1], range[1]);
  }
  return merged;
}

function markFolded(source: SearchField, terms: string[]) {
  if (source.folded.length !== source.text.length) return [];
  const ranges: Array<[number, number]> = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    while (from < source.folded.length) {
      const at = source.folded.indexOf(term, from);
      if (at < 0) break;
      ranges.push([at, at + term.length]);
      from = at + term.length;
    }
  }
  return mergeRanges(ranges);
}

// Keep the hit near the beginning, even when the matched field is several pages long.
function excerpt(source: SearchField, at: number, term: string) {
  const start = Math.max(0, at - 14);
  const end = start + 76;
  const prefix = start ? '…' : '';
  const body = source.text.slice(start, end);
  const text = prefix + body + (end < source.text.length ? '…' : '');
  const markAt = prefix.length + (at - start);
  const markEnd = Math.min(prefix.length + body.length, markAt + term.length);
  const marks: Array<[number, number]> = source.folded.length === source.text.length && markEnd > markAt ? [[markAt, markEnd]] : [];
  return { text, marks };
}

function matchSnippet(entry: WorkspaceSearchEntry, phrase: string, words: string[]) {
  // If the title accounts for only part of the query, show where the rest matched.
  const missing = words.filter(word => !entry.title.folded.includes(word));
  const terms = [phrase, ...(missing.length ? missing : words)];
  for (const term of terms) {
    for (const source of entry.fields) {
      const at = source.folded.indexOf(term);
      if (at >= 0) return excerpt(source, at, term);
    }
  }
  const term = terms.find(term => entry.title.folded.includes(term));
  return term && entry.title.text.length > 36 ? excerpt(entry.title, entry.title.folded.indexOf(term), term) : { text: '', marks: [] };
}

function inScope(entry: WorkspaceSearchEntry, currentBoardId?: string) {
  return currentBoardId === undefined || entry.scopeId === currentBoardId;
}

function present(entry: WorkspaceSearchEntry, snippet: string, marks: Array<[number, number]>, titleMarks: Array<[number, number]>): WorkspaceSearchResult {
  const due = entry.facet.dueDates.length ? '到期 ' + entry.facet.dueDates.join('、') : undefined;
  return {
    boardId: entry.boardId,
    cardId: entry.cardId,
    title: entry.title.text || entry.fallbackTitle,
    context: entry.context,
    snippet,
    marks,
    titleMarks,
    ...(due ? { due } : {}),
  };
}

export function browseWorkspace(index: WorkspaceSearchEntry[], currentBoardId?: string): WorkspaceSearchResult[] {
  return index.filter(entry => inScope(entry, currentBoardId)).map(entry => present(entry, '', [], []));
}

export function searchWorkspace(index: WorkspaceSearchEntry[], query: string, currentBoardId?: string): WorkspaceSearchResult[] {
  const phrase = field(query).folded;
  if (!phrase) return [];
  const words = phrase.split(' ');
  const ranked: WorkspaceSearchResult[][] = [[], [], []];
  for (const entry of index) {
    if (!inScope(entry, currentBoardId)) continue;
    const title = entry.title.folded;
    if (!words.every(word => title.includes(word) || entry.fields.some(value => value.folded.includes(word)))) continue;
    const rank = title === phrase ? 0 : words.every(word => title.includes(word)) ? 1 : 2;
    const snippet = matchSnippet(entry, phrase, words);
    const shown = entry.title.text ? entry.title : field(entry.fallbackTitle);
    ranked[rank].push(present(entry, snippet.text, snippet.marks, markFolded(shown, [phrase, ...words])));
  }
  return ranked.flat();
}
