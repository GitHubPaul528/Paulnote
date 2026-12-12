import { describe, expect, it } from 'vitest';
import { buildWorkspaceSearchIndex, searchWorkspace } from '../../src/lib/workspaceSearch';
import { createBoard } from '../../src/store/seed';
import type { Board, Card, DocumentCard, WorkspaceSnapshot } from '../../src/types/workspace';

const base = {
  boardId: 'home', columnId: null, order: 0, x: 0, y: 0, width: 240, zIndex: 1, createdAt: 0, updatedAt: 0,
};
const home = createBoard('home', null, '首页');
const link = {
  ...base, id: 'link', type: 'link', title: '资料导航', url: 'https://example.test/catalog',
  hostname: 'example.test', faviconUrl: null,
} as const;
const label = { id: 'tag', text: '待复核', color: 'sage' };

function doc(id: string, title: string, body: string, boardId = 'home'): DocumentCard {
  return { ...base, id, boardId, type: 'document', title, body, viewMode: 'card' };
}

function byId<T extends { id: string }>(items: T[]): Record<string, T> {
  return Object.fromEntries(items.map(item => [item.id, item]));
}

function index(cards: Card[], boards: Board[] = [home]) {
  return buildWorkspaceSearchIndex(byId(boards), byId(cards));
}

describe('workspace search', () => {
  it('uses board IDs to scope sibling boards with identical titles and bodies', () => {
    const shared = '清晨的第一班车';
    const boards = [home, createBoard('east', 'home', '行程'), createBoard('west', 'home', '行程'),
      createBoard('next', 'east', '下一站')];
    const cards: Card[] = [
      { ...base, id: 'east-entry', type: 'board', targetBoardId: 'east' },
      { ...base, id: 'west-entry', type: 'board', targetBoardId: 'west' },
      { ...base, id: 'next-entry', boardId: 'east', type: 'board', targetBoardId: 'next' },
      { ...base, id: 'column', boardId: 'east', type: 'column', title: '手记', collapsed: true },
      { ...doc('east-doc', '日志', shared, 'east'), columnId: 'column' },
      doc('west-doc', '日志', shared, 'west'), doc('nested', '日志', shared, 'next'),
      doc('drawer', '日志', shared, 'unsorted'),
    ];
    const deleted = doc('deleted', '日志', shared, 'west');
    const snapshot: WorkspaceSnapshot = {
      schemaVersion: 1, updatedAt: 1, boards: byId(boards), cards: byId(cards), lines: {},
      trash: [{ id: 'trash', deletedAt: 1, originBoardId: 'west', originBoardTitle: '行程',
        summary: '日志', rootCardIds: [deleted.id], boards: {}, lines: {}, cards: byId([deleted]) }],
    };
    const before = structuredClone(snapshot);
    const entries = buildWorkspaceSearchIndex(snapshot.boards, snapshot.cards);
    expect(searchWorkspace(entries, shared).map(hit => hit.cardId).sort())
      .toEqual(['drawer', 'east-doc', 'nested', 'west-doc']);
    const east = searchWorkspace(entries, shared, 'east');
    expect(east).toHaveLength(1);
    expect(east[0]).toMatchObject({ boardId: 'east', cardId: 'east-doc', context: expect.stringContaining('手记') });
    expect(searchWorkspace(entries, shared, 'west').map(hit => hit.cardId)).toEqual(['west-doc']);
    expect(searchWorkspace(entries, shared, 'home')).toEqual([]);
    const siblings = searchWorkspace(entries, '行程', 'home');
    expect(siblings.map(hit => hit.boardId).sort()).toEqual(['east', 'west']);
    expect(new Set(siblings.map(hit => hit.context)).size).toBe(2);
    expect(searchWorkspace(entries, shared).find(hit => hit.cardId === 'drawer')?.context).toContain('未整理');
    expect(snapshot).toEqual(before);
  });

  it('returns a single board destination for its title, entry label, or both', () => {
    const entries = index([
      { ...base, id: 'entry', type: 'board', targetBoardId: 'folder', labels: [label] },
    ], [home, createBoard('folder', 'home', '项目规划')]);
    for (const query of ['项目规划', '待复核', '复核 规划']) {
      const hits = searchWorkspace(entries, query, 'home');
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ boardId: 'folder', title: '项目规划' });
      expect(hits[0].cardId).toBeUndefined();
    }
  });

  it('shows nearby text for deep Chinese matches in a document and a link description', () => {
    const text = '前'.repeat(1199) + '晚潮记录' + '后'.repeat(1200);
    const entries = index([doc('prose', '观测笔记', text), { ...link, description: text }]);
    const hits = searchWorkspace(entries, '晚潮记录');
    expect(hits.map(hit => hit.cardId).sort()).toEqual(['link', 'prose']);
    for (const hit of hits) {
      expect(hit.snippet).toContain('前晚潮记录后');
      expect(hit.snippet.length).toBeLessThan(200);
      expect(hit.context).toContain(home.title);
      expect(hit.title).toBe(hit.cardId === 'link' ? link.title : '观测笔记');
    }
  });

  it('ranks exact titles before partial titles, then body matches, with repeatable ties', () => {
    const cards = [
      doc('b2', '指南', '查到 Port'), doc('partial', 'Port 的旧档案', ''), doc('exact', 'PORT', ''),
      doc('b1', '指南', '查到 Port'),
    ];
    const hits = searchWorkspace(index(cards), ' port ').map(hit => hit.cardId);
    expect(hits.slice(0, 2)).toEqual(['exact', 'partial']);
    expect(hits.slice(2).sort()).toEqual(['b1', 'b2']);
    expect(searchWorkspace(index([...cards].reverse()), 'PORT').map(hit => hit.cardId)).toEqual(hits);
  });

  it('requires every word, across title, body and labels, without case or word-order sensitivity', () => {
    const entries = index([{ ...doc('match', 'Harbor', '航海日志'), labels: [label] }, doc('partial', 'HARBOR', '日志')]);
    expect(searchWorkspace(entries, '  复核\t航海   HARBOR  ').map(hit => hit.cardId)).toEqual(['match']);
    for (const query of ['harbor 雪山', '  ', '']) expect(searchWorkspace(entries, query)).toEqual([]);
  });

  it('preserves searchable fields from v1 cards without labels or link descriptions', () => {
    const cards: Card[] = [
      link, { ...doc('doc', '摘录', '散文'), caption: '作家手稿' },
      { ...base, type: 'column', id: 'column', title: '工作区列', collapsed: false },
      { ...base, type: 'image', id: 'image', caption: '雨后山川', assetId: 'asset', naturalWidth: 1, naturalHeight: 1 },
      { ...base, type: 'todo', id: 'todo', title: '清单', items: [{ id: 't', text: '整理行囊', done: false }] },
      { ...base, type: 'table', id: 'table', headers: ['来源'], rows: [[{ text: '地方志' }]] },
      { ...base, type: 'heading', id: 'heading', text: '第一篇章', level: 1, align: 'left' },
      { ...base, type: 'color', id: 'color', name: '苍青', hex: '#115599' },
      { ...base, type: 'media', id: 'media', title: '环境音', mediaKind: 'audio', url: 'sounds.test', caption: '潮汐' },
      { ...base, type: 'sketch', id: 'sketch', strokes: [], caption: '街角速写' },
    ];
    const entries = index(cards);
    const queries = {
      link: ['资料导航', 'EXAMPLE.TEST'], doc: ['摘录', '散文', '作家手稿'], column: ['工作区列'], image: ['雨后山川'],
      todo: ['清单', '整理行囊'], table: ['来源', '地方志'], heading: ['第一篇章'], color: ['苍青', '#115599'],
      media: ['环境音', 'sounds.test', '潮汐'], sketch: ['街角速写'],
    };
    for (const [id, terms] of Object.entries(queries)) {
      for (const term of terms) expect(searchWorkspace(entries, term).map(hit => hit.cardId)).toEqual([id]);
    }
  });
});
