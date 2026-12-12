import { cardTypeLabel } from '../components/chrome/uiCopy';
import type { Board, BoardCard, Card } from '../types/workspace';

export interface WorkspaceSearchResult {
  boardId: string;
  cardId?: string;
  title: string;
  context: string;
  snippet: string;
}

interface SearchField {
  text: string;
  folded: string;
}

interface IndexEntry {
  boardId: string;
  cardId?: string;
  scopeId: string;
  title: SearchField;
  fallbackTitle: string;
  context: string;
  fields: SearchField[];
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

export function buildWorkspaceSearchIndex(boards: Record<string, Board>, cards: Record<string, Card>): IndexEntry[] {
  const entrances = new Map<string, BoardCard>();
  for (const card of Object.values(cards)) {
    if (card.type === 'board') entrances.set(card.targetBoardId, card);
  }
  const paths = boardPaths(boards, cards, entrances);
  const entries: IndexEntry[] = Object.values(boards).map(board => {
    const entrance = entrances.get(board.id);
    return {
      boardId: board.id,
      scopeId: entrance?.boardId ?? board.parentId ?? board.id,
      title: field(board.title),
      fallbackTitle: cardTypeLabel.board,
      context: paths.get(board.id) ?? '',
      fields: (entrance?.labels ?? []).map(label => field(label.text)),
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
    });
  }
  return entries.sort((a, b) => compareId(a.cardId ?? a.boardId, b.cardId ?? b.boardId));
}

// Keep the hit near the beginning, even when the matched field is several pages long.
function excerpt(source: SearchField, at: number) {
  const start = Math.max(0, at - 14);
  const end = start + 76;
  return (start ? '…' : '') + source.text.slice(start, end) + (end < source.text.length ? '…' : '');
}

function matchSnippet(entry: IndexEntry, phrase: string, words: string[]) {
  // If the title accounts for only part of the query, show where the rest matched.
  const missing = words.filter(word => !entry.title.folded.includes(word));
  const terms = [phrase, ...(missing.length ? missing : words)];
  for (const term of terms) {
    for (const source of entry.fields) {
      const at = source.folded.indexOf(term);
      if (at >= 0) return excerpt(source, at);
    }
  }
  const term = terms.find(term => entry.title.folded.includes(term));
  return term && entry.title.text.length > 36 ? excerpt(entry.title, entry.title.folded.indexOf(term)) : '';
}

export function searchWorkspace(index: IndexEntry[], query: string, currentBoardId?: string): WorkspaceSearchResult[] {
  const phrase = field(query).folded;
  if (!phrase) return [];
  const words = phrase.split(' ');
  const ranked: WorkspaceSearchResult[][] = [[], [], []];
  for (const entry of index) {
    if (currentBoardId !== undefined && entry.scopeId !== currentBoardId) continue;
    const title = entry.title.folded;
    if (!words.every(word => title.includes(word) || entry.fields.some(value => value.folded.includes(word)))) continue;
    const rank = title === phrase ? 0 : words.every(word => title.includes(word)) ? 1 : 2;
    ranked[rank].push({
      boardId: entry.boardId,
      cardId: entry.cardId,
      title: entry.title.text || entry.fallbackTitle,
      context: entry.context,
      snippet: matchSnippet(entry, phrase, words),
    });
  }
  return ranked.flat();
}
