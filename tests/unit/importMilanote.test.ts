import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { commitImportedBoard, detectAndParseMilanote, parseMilanoteHtml, parseMilanoteMarkdown } from '../../src/lib/importMilanote';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import { createSeed } from '../../src/store/seed';
import { replaceWorkspace } from '../../src/lib/idb';

describe('Milanote import drafts', () => {
  it('preserves board, column and item order including free notes and empty columns', () => {
    const draft = parseMilanoteMarkdown('# 古典音乐\r\n简介\n第二行\n## 作曲家\n- **Bach**\n- Mozart\n## 乐章');
    expect(draft).toEqual({
      title: '古典音乐',
      freeItems: [{ type: 'note', html: '<p>简介<br>第二行</p>' }],
      columns: [
        { title: '作曲家', items: [{ type: 'note', html: '<p><strong>Bach</strong></p>' }, { type: 'note', html: '<p>Mozart</p>' }] },
        { title: '乐章', items: [] },
      ],
    });
  });

  it('escapes raw markup and preserves literal Markdown escapes in notes', () => {
    const draft = parseMilanoteMarkdown('**<Bach>** & \\*\\*literal\\*\\*');
    expect(draft.freeItems).toEqual([{ type: 'note', html: '<p><strong>&lt;Bach&gt;</strong> &amp; **literal**</p>' }]);
  });

  it('recognizes bullet, standalone and bare web links', () => {
    const draft = parseMilanoteMarkdown('- [A](https://a.test/one)\n[B](http://b.test/two)\nhttps://c.test/');
    expect(draft.freeItems).toEqual([
      { type: 'link', title: 'A', url: 'https://a.test/one' },
      { type: 'link', title: 'B', url: 'http://b.test/two' },
      { type: 'link', title: 'https://c.test/', url: 'https://c.test/' },
    ]);
  });

  it('groups consecutive checkbox lines and preserves exported titles and bold tasks', () => {
    const draft = parseMilanoteMarkdown('### Listen\n- [x] **Overture**\n- [ ] Finale\n\n- [X] Again');
    expect(draft.freeItems).toEqual([
      { type: 'todo', title: 'Listen', items: [{ text: 'Overture', done: true, bold: true }, { text: 'Finale', done: false }] },
      { type: 'todo', title: '', items: [{ text: 'Again', done: true }] },
    ]);
  });

  it('preserves GFM table cells, escaped pipes, mixed text and inline link destinations', () => {
    const draft = parseMilanoteMarkdown('Name | Source\n:--- | ---:\nA\\|B | See [score](https://a.test/Page_(music))\n| | x<br>y |\n\nEnd');
    expect(draft.freeItems).toEqual([
      { type: 'table', headers: ['Name', 'Source'], rows: [
        [{ text: 'A|B' }, { text: 'See score', href: 'https://a.test/Page_(music)' }],
        [{ text: '' }, { text: 'x\ny' }],
      ] },
      { type: 'note', html: '<p>End</p>' },
    ]);
  });

  it('handles empty input, file title fallback and extension or content detection', () => {
    expect(parseMilanoteMarkdown('  \r\n')).toEqual({ title: 'Imported board', freeItems: [], columns: [] });
    expect(detectAndParseMilanote('', '音乐.MD').title).toBe('音乐');
    for (const filename of ['test.HTM', 'test.html', undefined]) {
      const draft = detectAndParseMilanote('<title>Collection</title><h2>First</h2><p>Read</p>', filename);
      expect(draft).toMatchObject({ title: 'Collection', columns: [{ title: 'First', items: [{ type: 'note' }] }] });
    }
    expect(detectAndParseMilanote('<p>quoted</p>', 'plain.md').freeItems[0]).toMatchObject({ html: '<p>&lt;p&gt;quoted&lt;/p&gt;</p>' });
  });

  it('keeps blank-line paragraphs as separate notes unless merge is requested', () => {
    const md = '甲\n乙\n\n丙\n\n- 条目\n\n丁\n\n## 栏目\n栏内甲\n\n栏内乙\n\n- [ ] 待办\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n表后\n\nhttps://a.test/x\n\n链接后';
    expect(parseMilanoteMarkdown(md).freeItems).toEqual([
      { type: 'note', html: '<p>甲<br>乙</p>' },
      { type: 'note', html: '<p>丙</p>' },
      { type: 'note', html: '<p>条目</p>' },
      { type: 'note', html: '<p>丁</p>' },
    ]);
    const merged = detectAndParseMilanote(md, 'notes.md', { mergeParagraphs: true });
    expect(merged.freeItems).toEqual([
      { type: 'note', html: '<p>甲<br>乙</p><p>丙</p>' },
      { type: 'note', html: '<p>条目</p>' },
      { type: 'note', html: '<p>丁</p>' },
    ]);
    expect(merged.columns).toEqual([{
      title: '栏目',
      items: [
        { type: 'note', html: '<p>栏内甲</p><p>栏内乙</p>' },
        { type: 'todo', title: '', items: [{ text: '待办', done: false }] },
        { type: 'table', headers: ['A', 'B'], rows: [[{ text: '1' }, { text: '2' }]] },
        { type: 'note', html: '<p>表后</p>' },
        { type: 'link', title: 'https://a.test/x', url: 'https://a.test/x' },
        { type: 'note', html: '<p>链接后</p>' },
      ],
    }]);
  });

  it('retains readable text without a DOM and omits script and style contents', () => {
    const draft = parseMilanoteHtml('<h1>Notes</h1><script>ignored()</script><style>body{}</style><h3>Part I</h3><p>A &amp; B</p>');
    expect(draft).toEqual({ title: 'Notes', freeItems: [], columns: [{ title: 'Part I', items: [{ type: 'note', html: '<p>A &amp; B</p>' }] }] });
  });
});

describe('committing an import', () => {
  it('creates a nested board on the requested parent, lays out and orders its contents, persists and supports undo', async () => {
    await replaceWorkspace(createSeed(), []);
    const store = createWorkspaceStore();
    const state = store.getState;
    await state().hydrateFromIDB();
    const parentCardId = state().createCard('board', {});
    const parentCard = state().cards[parentCardId];
    if (parentCard.type !== 'board') throw new Error('Expected a parent board.');
    const before = state();
    const draft = parseMilanoteMarkdown('# Music\nhttps://free.test\n## First\n- [x] A\n- [ ] B\n[Score](https://score.test)\n## Empty');
    const boardId = commitImportedBoard(draft, parentCard.targetBoardId, store);
    expect(state().boards[boardId]).toMatchObject({ title: 'Music', parentId: parentCard.targetBoardId });
    expect(state().activeBoardId).toBe(boardId);
    const contents = Object.values(state().cards).filter(card => card.boardId === boardId);
    const columns = contents.filter(card => card.type === 'column');
    expect(columns.map(column => column.title)).toEqual(['First', 'Empty']);
    expect(columns[1].x - columns[0].x).toBe(324);
    expect(columns[1].y).toBe(columns[0].y);
    for (const card of contents.filter(c => c.columnId === null)) {
      expect(card.x % 18).toBe(0);
      expect(card.y % 18).toBe(0);
    }
    const children = contents.filter(card => card.columnId === columns[0].id);
    expect(children.map(card => [card.type, card.order])).toEqual([['todo', 0], ['link', 1]]);
    const todo = children[0];
    if (todo.type !== 'todo') throw new Error('Expected a todo card.');
    expect(new Set(todo.items.map(item => item.id)).size).toBe(2);
    expect(contents.find(card => card.type === 'link' && !card.columnId)).toMatchObject({ hostname: 'free.test' });
    await state().exportBackupJSON();
    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    expect(reopened.getState().cards).toEqual(state().cards);
    while (state().boards[boardId] && state().canUndo()) state().undo();
    expect(state().boards).toEqual(before.boards);
    expect(state().cards).toEqual(before.cards);
    await state().exportBackupJSON();
  });

  it('wraps five or more free cards onto a 3-column grid below imported columns', async () => {
    await replaceWorkspace(createSeed(), []);
    const store = createWorkspaceStore();
    const state = store.getState;
    await state().hydrateFromIDB();
    const notes = ['https://one.test', 'https://two.test', 'https://three.test', 'https://four.test', 'https://five.test', 'https://six.test'].join('\n\n');
    const open = commitImportedBoard(parseMilanoteMarkdown('# Grid\n\n' + notes), 'home', store);
    const loose = Object.values(state().cards).filter(card => card.boardId === open && card.columnId === null)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    expect(loose.map(card => [card.x, card.y])).toEqual([
      [36, 36], [360, 36], [684, 36],
      [36, 252], [360, 252], [684, 252],
    ]);

    const nested = commitImportedBoard(parseMilanoteMarkdown('# Grid\n\n' + notes + '\n\n## Lane\nhttps://inside.test'), 'home', store);
    const contents = Object.values(state().cards).filter(card => card.boardId === nested);
    const column = contents.find(card => card.type === 'column');
    const free = contents.filter(card => card.columnId === null && card.type !== 'column')
      .sort((a, b) => a.y - b.y || a.x - b.x);
    expect(column).toMatchObject({ x: 36, y: 36 });
    expect(free.map(card => [card.x, card.y])).toEqual([
      [36, 252], [360, 252], [684, 252],
      [36, 468], [360, 468], [684, 468],
    ]);
    expect(free.every(card => column && card.y >= column.y + 216)).toBe(true);
    await state().exportBackupJSON();
  });

  it('removes a partially populated import if a store action fails', async () => {
    await replaceWorkspace(createSeed(), []);
    const store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
    const before = store.getState();
    const createCard = before.createCard;
    store.setState({ createCard: vi.fn((type, options) => {
      if (type === 'link') throw new Error('Could not add card');
      return createCard(type, options);
    }) });
    expect(() => commitImportedBoard(parseMilanoteMarkdown('## A\nhttps://a.test'), 'home', store)).toThrow('Could not add card');
    expect(store.getState()).toMatchObject({ boards: before.boards, cards: before.cards, activeBoardId: 'home' });
    expect(Object.keys(store.getState().boards)).toEqual(['home']);
    expect(Object.keys(store.getState().cards)).toEqual([]);
    await store.getState().exportBackupJSON();
  });
});
