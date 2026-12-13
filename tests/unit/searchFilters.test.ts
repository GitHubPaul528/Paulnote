import { describe, expect, it } from 'vitest';
import {
  clearSearchConditions, filterSearchIndex, hasSearchConditions, parseSearchQuery, toggleDateToken,
  toggleTagToken, toggleTypeToken,
} from '../../src/lib/searchFilters';
import { browseWorkspace, buildWorkspaceSearchIndex, searchWorkspace } from '../../src/lib/workspaceSearch';
import { createBoard } from '../../src/store/seed';
import type { Board, Card, DocumentCard, WorkspaceSnapshot } from '../../src/types/workspace';

const now = new Date(2026, 11, 13, 15, 4, 0);
const today = new Date(2026, 11, 13, 0, 0, 0).getTime();
const yesterday = new Date(2026, 11, 12, 23, 59, 0).getTime();
const dueToday = '2026-12-13';
const dueLater = '2026-12-20';
const base = {
  boardId: 'east', columnId: null, order: 0, x: 0, y: 0, width: 240, zIndex: 1, createdAt: today, updatedAt: today,
};
const home = { ...createBoard('home', null, '首页'), createdAt: yesterday, updatedAt: yesterday };
const east = { ...createBoard('east', 'home', '东岸'), createdAt: yesterday, updatedAt: yesterday };
const west = { ...createBoard('west', 'home', '西岸'), createdAt: yesterday, updatedAt: yesterday };
const inspiration = { id: 'inspiration', text: '灵感', color: 'sage' };
const draft = { id: 'draft', text: '灵感草稿', color: 'sage' };
const saved = { id: 'saved', text: '收藏', color: 'blue' };

function doc(id: string, title: string, body: string, boardId = 'east'): DocumentCard {
  return { ...base, id, boardId, type: 'document', title, body, viewMode: 'card' };
}

function byId<T extends { id: string }>(items: T[]): Record<string, T> {
  return Object.fromEntries(items.map(item => [item.id, item]));
}

function run(cards: Card[], query: string, scope?: string, boards: Board[] = [home, east, west]) {
  const snapshot: WorkspaceSnapshot = {
    schemaVersion: 1, updatedAt: 1, boards: byId(boards), cards: byId(cards), lines: {}, trash: [],
  };
  const before = structuredClone(snapshot);
  const entries = buildWorkspaceSearchIndex(snapshot.boards, snapshot.cards);
  const parsed = parseSearchQuery(query);
  const filtered = filterSearchIndex(entries, parsed.conditions, now);
  const hits = parsed.text
    ? searchWorkspace(filtered, parsed.text, scope)
    : hasSearchConditions(parsed.conditions) ? browseWorkspace(filtered, scope) : [];
  return { snapshot, before, entries, hits };
}

describe('search filters', () => {
  const image = (id: string, boardId: string, labels?: Card['labels'], createdAt = today): Card => ({
    ...base, id, boardId, type: 'image', title: '草图', caption: '窗边的光', labels, createdAt,
    assetId: 'asset', naturalWidth: 1, naturalHeight: 1,
  });

  it('round-trips spaced and escaped tags alongside separate date and type tokens', () => {
    const quoted = 'A "今天" \\ type:图片 到期 B';
    const cards: Card[] = [
      { ...doc('east', '草图', ''), labels: [{ ...saved, text: 'New York' }, { ...draft, text: quoted }] },
      { ...doc('west', '草图', 'York', 'west'), labels: [{ ...saved, text: 'New' }] },
    ];
    const city = toggleTagToken('草图', 'New York');
    expect(city).toBe('草图 #"New York"');
    expect(run(cards, city).hits.map(hit => hit.cardId)).toEqual(['east']);
    expect(toggleTagToken(city, 'new york')).toBe('草图');
    const pair = toggleTagToken(city, quoted);
    const combined = toggleTypeToken(toggleDateToken(pair, '今天'), '图片');
    expect(parseSearchQuery(combined).conditions).toEqual({
      tags: ['New York', quoted], types: ['图片'], createdToday: true, dueToday: false,
    });
    expect(toggleDateToken(toggleTypeToken(combined, '图片'), '今天')).toBe(pair);
    expect(run(cards, pair + ' 今天').hits.map(hit => hit.cardId)).toEqual(['east']);
    expect(clearSearchConditions(combined)).toBe('草图');
    expect(toggleTagToken(pair, quoted)).toBe(city);
  });

  it('keeps full HEX codes searchable and reserves quoted HEX for an exact label', () => {
    const cards: Card[] = [
      { ...base, id: 'blue', type: 'color', name: '海湾蓝', hex: '#436FCE' },
      doc('body', '文字', '#灵感'),
    ];
    expect(run(cards, '#436fce').hits.map(hit => hit.cardId)).toEqual(['blue']);
    expect(run(cards, '#灵感').hits).toEqual([]);
    cards.push({ ...doc('tagged', '标签', ''), labels: [{ ...saved, text: '436FCE' }] });
    const query = toggleTagToken('', '436FCE');
    expect(query).toBe('#"436FCE"');
    expect(run(cards, query).hits.map(hit => hit.cardId)).toEqual(['tagged']);
    expect(clearSearchConditions('#436FCE 今天 ' + query)).toBe('#436FCE');
    expect(toggleTagToken('#436FCE ' + query, '436fce')).toBe('#436FCE');
  });

  it('intersects an exact tag, type and local created day, and leaves the entities unchanged', () => {
    const cards: Card[] = [
      image('east-sketch', 'east', [inspiration]),
      image('west-sketch', 'west'),
      image('old-sketch', 'east', [inspiration], yesterday),
      { ...doc('note-like', '草图', '一段正文'), labels: [inspiration] },
      image('draft-sketch', 'east', [draft]),
      { ...doc('body-only', '正文', '这里写了灵感两个字'), labels: undefined },
      image('loose-sketch', 'unsorted', [inspiration]),
      { ...base, id: 'both', boardId: 'east', type: 'image', title: '双标签', caption: '', labels: [inspiration, saved],
        assetId: 'asset', naturalWidth: 1, naturalHeight: 1 },
      { ...base, id: 'one-tag', boardId: 'east', type: 'image', title: '单标签', caption: '', labels: [inspiration],
        assetId: 'asset', naturalWidth: 1, naturalHeight: 1 },
    ];
    const deleted = image('deleted-sketch', 'west', [inspiration]);
    const { snapshot, before, hits } = run(cards, '#灵感 type:图片 今天 草图');
    const archived = { ...snapshot, trash: [{ id: 'trash', deletedAt: 1, originBoardId: 'west', originBoardTitle: '西岸',
      summary: '草图', rootCardIds: [deleted.id], boards: {}, lines: {}, cards: byId([deleted]) }] };
    expect(buildWorkspaceSearchIndex(archived.boards, archived.cards).some(entry => entry.cardId === deleted.id)).toBe(false);
    expect(hits.map(hit => hit.cardId)).toEqual(['east-sketch', 'loose-sketch']);
    expect(hits.find(hit => hit.cardId === 'loose-sketch')?.context).toContain('未整理');
    expect(hits[0].titleMarks.length).toBeGreaterThan(0);
    expect(hits[0].title.slice(hits[0].titleMarks[0][0], hits[0].titleMarks[0][1]).toLocaleLowerCase()).toBe('草图');
    expect(run(cards, '#灵感 type:图片 type:笔记 今天').hits).toEqual([]);
    expect(run(cards, '#灵感 #收藏').hits.map(hit => hit.cardId)).toEqual(['both']);
    expect(snapshot).toEqual(before);
  });

  it('keeps unknown syntax in the full-text query and matches tags exactly', () => {
    const cards: Card[] = [
      image('east-sketch', 'east', [inspiration]),
      { ...doc('alien', '观测', 'type:飞碟 仍可检索') },
      { ...doc('tomorrow', '明天的计划', '普通正文') },
      image('draft-sketch', 'east', [draft]),
      { ...doc('cased', 'Harbor', ''), labels: [{ id: 'en', text: 'Inspiration', color: 'sage' }] },
      { ...doc('padded', '边注', ''), labels: [{ id: 'pad', text: ' 灵感 ', color: 'sage' }] },
    ];
    expect(run(cards, 'type:飞碟').hits.map(hit => hit.cardId)).toEqual(['alien']);
    expect(run(cards, '明天').hits.map(hit => hit.cardId)).toEqual(['tomorrow']);
    expect(parseSearchQuery('#').text).toBe('#');
    expect(run(cards, '#灵感').hits.map(hit => hit.cardId).sort()).toEqual(['east-sketch', 'padded']);
    expect(run(cards, '灵感').hits.map(hit => hit.cardId)).toContain('draft-sketch');
    expect(run(cards, '#灵感').hits.map(hit => hit.cardId)).not.toContain('draft-sketch');
    expect(run(cards, '#inspiration').hits.map(hit => hit.cardId)).toEqual(['cased']);
  });

  it('treats 今天 as the local created day and lists todo due dates separately', () => {
    const cards: Card[] = [
      image('east-sketch', 'east', [inspiration]),
      image('old-sketch', 'east', [inspiration], yesterday),
      { ...base, id: 'due-today', type: 'todo', title: '采购', createdAt: yesterday, items: [
        { id: 'item', text: '买画框', done: false, dueDate: dueToday },
      ] },
      { ...base, id: 'due-later', type: 'todo', title: '稍后', items: [
        { id: 'later', text: '装框', done: false, dueDate: dueLater },
      ] },
    ];
    const created = run(cards, '今天');
    expect(created.hits.map(hit => hit.cardId).sort()).toEqual(['due-later', 'east-sketch']);
    const due = run(cards, '到期');
    expect(due.hits.map(hit => hit.cardId)).toEqual(['due-today']);
    expect(due.hits[0].due).toBe('到期 ' + dueToday);
    expect(due.hits[0].context).not.toContain(dueToday);
    expect(run(cards, '今天 到期').hits).toEqual([]);
    const later = run(cards, '今天').hits.find(hit => hit.cardId === 'due-later');
    expect(later?.due).toBe('到期 ' + dueLater);
    expect(run(cards, '今天', 'east').hits.map(hit => hit.cardId)).toEqual(['due-later', 'east-sketch']);
    expect(run(cards, '今天', 'west').hits).toEqual([]);
  });

  it('restores the unfiltered order after clearing tokens and keeps plain search rank stable', () => {
    const cards: Card[] = [
      doc('b2', '指南', '查到 Port'),
      doc('partial', 'Port 的旧档案', ''),
      doc('exact', 'PORT', ''),
      doc('b1', '指南', '查到 Port'),
      image('east-sketch', 'east', [inspiration]),
      image('west-sketch', 'west'),
    ];
    const plain = run(cards, ' port ').hits.map(hit => hit.cardId);
    expect(plain.slice(0, 2)).toEqual(['exact', 'partial']);
    expect(plain.slice(2).sort()).toEqual(['b1', 'b2']);
    const filtered = run(cards, '#灵感 type:图片 草图').hits.map(hit => hit.cardId);
    expect(filtered).toEqual(['east-sketch']);
    expect(clearSearchConditions('#灵感 type:图片 今天 草图')).toBe('草图');
    const restored = run(cards, clearSearchConditions('#灵感 type:图片 今天 草图')).hits.map(hit => hit.cardId);
    expect(restored).toEqual(['east-sketch', 'west-sketch']);
    expect(toggleTagToken('草图', '灵感')).toBe('草图 #灵感');
    expect(toggleTagToken('草图 #灵感', '灵感')).toBe('草图');
    expect(toggleTypeToken('草图 type:图片', '笔记')).toBe('草图 type:笔记');
    expect(toggleDateToken('草图', '今天')).toBe('草图 今天');
    expect(toggleDateToken('草图 今天', '今天')).toBe('草图');
    const { entries } = run(cards, '');
    expect(filterSearchIndex(entries, parseSearchQuery('草图').conditions, now)).toBe(entries);
  });

  it('highlights the nearby snippet without taking over an empty filter-only browse order', () => {
    const text = '前'.repeat(20) + '晚潮记录' + '后'.repeat(20);
    const english = 'x'.repeat(20) + 'Harbor' + 'y'.repeat(20);
    const cards: Card[] = [
      doc('prose', '观测笔记', text),
      doc('log', 'log', english),
      image('east-sketch', 'east', [inspiration]),
      image('loose-sketch', 'unsorted', [inspiration]),
    ];
    const prose = run(cards, '晚潮记录').hits[0];
    expect(prose.snippet.slice(prose.marks[0][0], prose.marks[0][1])).toBe('晚潮记录');
    const log = run(cards, 'harbor').hits.find(hit => hit.cardId === 'log');
    expect(log?.snippet.slice(log.marks[0][0], log.marks[0][1])).toBe('Harbor');
    expect(run(cards, '#灵感 type:图片 今天').hits.map(hit => hit.cardId)).toEqual(['east-sketch', 'loose-sketch']);
  });
});
