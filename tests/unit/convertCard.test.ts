import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import {
  commitCardConversion,
  convertEmptyNoteOnUrlPaste,
  getConversionPlans,
  parseMarkdownTable,
  parseNoteBlocks,
  parseNoteToTodoItems,
  parseRegularTsv,
  planCardConversion,
} from '../../src/lib/convertCard';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { DocumentCard, HeadingCard, LinkCard, MediaCard, NoteCard, TableCard, TodoCard } from '../../src/types/workspace';

vi.mock('dompurify', () => ({
  default: {
    sanitize: (html: string) => html,
  },
}));

async function resetStore() {
  const state = useWorkspaceStore.getState();
  if (!state.hydrated) {
    await replaceWorkspace(createSeed(), []);
    await state.hydrateFromIDB();
  }
  const emptyBackup = JSON.stringify({
    app: 'paulnote',
    schemaVersion: 1,
    exportedAt: Date.now(),
    snapshot: createSeed(),
    assets: [],
  });
  await useWorkspaceStore.getState().importBackupJSON(emptyBackup);
  if (useWorkspaceStore.getState().activeBoardId !== 'home') {
    useWorkspaceStore.getState().navigateToBoard('home');
  }
  useWorkspaceStore.getState().clearSelection();
}

describe('card conversion core logic', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('parses soft line breaks without splitting todo items while splitting hard paragraphs', () => {
    const html = '<p>第一行<br>续行说明</p><p><br></p><p>- [x] 已完成任务</p><p><strong>整段加粗</strong></p>';
    const blocks = parseNoteBlocks(html);
    expect(blocks.filter(b => b.text.trim())).toHaveLength(3);

    const parsed = parseNoteToTodoItems(html);
    expect(parsed.hasSoftBreaks).toBe(true);
    expect(parsed.hasMixedInlineFormatting).toBe(false);
    expect(parsed.items).toEqual([
      { text: '第一行\n续行说明', done: false },
      { text: '已完成任务', done: true },
      { text: '整段加粗', done: false, bold: true },
    ]);
  });

  it('converts note to document, todo, and heading with accurate loss detection', () => {
    const store = useWorkspaceStore.getState();
    const noteId = store.createCard('note', {
      x: 100,
      y: 120,
      initialData: {
        html: '<p><strong>项目规划</strong></p><p>普通<span data-color="blue" data-hl="yellow">高亮片段</span></p>',
      },
    });
    const note = useWorkspaceStore.getState().cards[noteId] as NoteCard;

    const docPlan = planCardConversion(note, 'document');
    expect(docPlan.status).toBe('ready');
    if (docPlan.status === 'ready') {
      const doc = docPlan.nextCard as DocumentCard;
      expect(doc.title).toBe('项目规划');
      expect(doc.body).toBe('**项目规划**\n\n普通高亮片段');
      expect(docPlan.losses.some(l => l.code === 'color-or-highlight')).toBe(true);
    }

    const todoPlan = planCardConversion(note, 'todo');
    expect(todoPlan.status).toBe('ready');
    if (todoPlan.status === 'ready') {
      const todo = todoPlan.nextCard as TodoCard;
      expect(todo.items).toHaveLength(2);
      expect(todo.items[0]).toMatchObject({ text: '项目规划', done: false, bold: true });
      expect(todo.items[1]).toMatchObject({ text: '普通高亮片段', done: false });
      expect(todoPlan.losses.some(l => l.code === 'rich-text')).toBe(true);
    }

    const headingPlan = planCardConversion(note, 'heading');
    expect(headingPlan.status).toBe('ready');
    if (headingPlan.status === 'ready') {
      const heading = headingPlan.nextCard as HeadingCard;
      expect(heading.text).toBe('项目规划 普通高亮片段');
      expect(headingPlan.losses.map(l => l.code)).toEqual(
        expect.arrayContaining(['multiline-flattened', 'rich-text']),
      );
    }
  });

  it('converts todo back to note preserving readable completion state, due date, and inline styles', () => {
    const store = useWorkspaceStore.getState();
    const todoId = store.createCard('todo', {
      x: 80,
      y: 80,
      initialData: {
        title: '周计划',
        items: [
          { id: 't1', text: '提交报告', done: true, dueDate: '2026-12-20', bold: true },
          { id: 't2', text: '评审方案', done: false, color: 'blue' },
        ],
      },
    });
    const todo = useWorkspaceStore.getState().cards[todoId] as TodoCard;
    const plan = planCardConversion(todo, 'note');
    expect(plan.status).toBe('ready');
    if (plan.status === 'ready') {
      expect(plan.losses.map(l => l.code)).toEqual(
        expect.arrayContaining(['todo-done-state', 'todo-due-date']),
      );
      const nextNote = plan.nextCard as NoteCard;
      expect(nextNote.html).toContain('周计划');
      expect(nextNote.html).toContain('[x] 提交报告 (截止 2026-12-20)');
      expect(nextNote.html).toContain('[ ] 评审方案');
      expect(nextNote.html).toContain('data-color="blue"');
    }

    // Plain undone todo without dueDate is lossless.
    const plainTodoId = store.createCard('todo', {
      x: 120,
      y: 120,
      initialData: {
        title: '',
        items: [{ id: 't3', text: '买咖啡', done: false }],
      },
    });
    const plainPlan = planCardConversion(useWorkspaceStore.getState().cards[plainTodoId], 'note');
    expect(plainPlan.status).toBe('ready');
    if (plainPlan.status === 'ready') {
      expect(plainPlan.losses).toHaveLength(0);
    }
  });

  it('parses regular markdown and TSV tables while rejecting irregular tables', () => {
    const validMd = '| 名称 | 链接 |\n| --- | --- |\n| 官网 | [示例](https://example.com/docs) |\n| 备份 | 本地 |';
    const parsed = parseMarkdownTable(validMd);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.headers).toEqual(['名称', '链接']);
      expect(parsed.rows).toEqual([
        [{ text: '官网' }, { text: '示例', href: 'https://example.com/docs' }],
        [{ text: '备份' }, { text: '本地' }],
      ]);
    }

    const irregularMd = '| A | B | C |\n| --- | --- | --- |\n| 1 | 2 |';
    expect(parseMarkdownTable(irregularMd).ok).toBe(false);

    const noSeparatorMd = '| A | B |\n| 1 | 2 |';
    expect(parseMarkdownTable(noSeparatorMd).ok).toBe(false);

    const validTsv = '列一\t列二\n甲\t乙\n丙\t丁';
    expect(parseRegularTsv(validTsv).ok).toBe(true);

    const irregularTsv = '列一\t列二\n甲\t乙\t多出一列';
    expect(parseRegularTsv(irregularTsv).ok).toBe(false);

    // Blocked conversion performs zero writes.
    const store = useWorkspaceStore.getState();
    const noteId = store.createCard('note', {
      x: 50,
      y: 50,
      initialData: { html: irregularMd },
    });
    const { plan, result } = commitCardConversion(noteId, 'table');
    expect(plan.status).toBe('blocked');
    expect(result.ok).toBe(false);
    expect(useWorkspaceStore.getState().cards[noteId].type).toBe('note');
  });

  it('converts supported media links and rejects unsupported links or local-only media', () => {
    const store = useWorkspaceStore.getState();
    const supportedLinkId = store.createCard('link', {
      x: 100,
      y: 100,
      initialData: {
        url: 'https://www.bilibili.com/video/BV1xx411c7mD',
        title: '我的教学视频',
        autoTitle: false,
        description: '第三章重点',
      },
    });
    const mediaResult = commitCardConversion(supportedLinkId, 'media');
    expect(mediaResult.plan.status).toBe('ready');
    expect(mediaResult.result.ok).toBe(true);
    const converted = useWorkspaceStore.getState().cards[supportedLinkId] as MediaCard;
    expect(converted.type).toBe('media');
    expect(converted.mediaKind).toBe('video');
    expect(converted.title).toBe('我的教学视频');
    expect(converted.caption).toBe('第三章重点');

    // Convert back to link
    const backResult = commitCardConversion(supportedLinkId, 'link');
    expect(backResult.result.ok).toBe(true);
    const backLink = useWorkspaceStore.getState().cards[supportedLinkId] as LinkCard;
    expect(backLink.type).toBe('link');
    expect(backLink.description).toBe('第三章重点');

    // Unsupported ordinary web link -> blocked
    const plainLinkId = store.createCard('link', {
      x: 200,
      y: 100,
      initialData: { url: 'https://example.com/blog/post', title: '普通文章' },
    });
    const rejected = commitCardConversion(plainLinkId, 'media');
    expect(rejected.plan.status).toBe('blocked');
    expect(rejected.result.ok).toBe(false);
    expect(useWorkspaceStore.getState().cards[plainLinkId].type).toBe('link');

    // Local-only media -> blocked from converting to link
    const localMediaId = store.createCard('media', {
      x: 300,
      y: 100,
      initialData: { mediaKind: 'audio', url: '', assetId: 'local-audio-1', title: '本地录音' },
    });
    const localRejected = commitCardConversion(localMediaId, 'link');
    expect(localRejected.plan.status).toBe('blocked');
    expect(localRejected.result.ok).toBe(false);
    expect(useWorkspaceStore.getState().cards[localMediaId].type).toBe('media');
  });

  it('preserves ID, column order, dual locks, minHeight, styles, labels, and 2 connector lines across convert, undo, and redo', () => {
    const store = useWorkspaceStore.getState();
    const colId = store.createCard('column', { x: 120, y: 120, initialData: { title: '整理栏' } });
    const firstId = store.createCard('note', { columnId: colId, initialData: { html: '顶部卡片' } });
    const targetId = store.createCard('note', {
      columnId: colId,
      initialData: {
        html: '<p>第一条</p><p>第二条</p>',
        width: 260,
        minHeight: 180,
        tint: 'sage',
        topStripColor: 'teal',
        labels: [{ id: 'lbl-1', text: '重要', color: 'teal' }],
        lockedPosition: true,
        lockedSize: true,
      },
    });
    const thirdId = store.createCard('note', { columnId: colId, initialData: { html: '底部卡片' } });
    const peerA = store.createCard('note', { x: 520, y: 120, initialData: { html: '外部A' } });
    const peerB = store.createCard('note', { x: 520, y: 320, initialData: { html: '外部B' } });

    const lineIn = store.createLine(peerA, targetId, 'curved')!;
    const lineOut = store.createLine(targetId, peerB, 'straight')!;

    const before = useWorkspaceStore.getState().cards[targetId] as NoteCard;
    expect(before.order).toBe(1);

    const { result } = commitCardConversion(targetId, 'todo');
    expect(result.ok).toBe(true);

    const after = useWorkspaceStore.getState().cards[targetId] as TodoCard;
    expect(after).toMatchObject({
      id: targetId,
      type: 'todo',
      boardId: 'home',
      columnId: colId,
      order: 1,
      width: 260,
      minHeight: 180,
      tint: 'sage',
      topStripColor: 'teal',
      lockedPosition: true,
      lockedSize: true,
    });
    expect(after.labels).toEqual([{ id: 'lbl-1', text: '重要', color: 'teal' }]);
    expect(after.items.map(item => item.text)).toEqual(['第一条', '第二条']);

    const linesAfter = useWorkspaceStore.getState().lines;
    expect(linesAfter[lineIn]).toMatchObject({ fromCardId: peerA, toCardId: targetId });
    expect(linesAfter[lineOut]).toMatchObject({ fromCardId: targetId, toCardId: peerB });

    const siblingOrders = [firstId, targetId, thirdId].map(id => useWorkspaceStore.getState().cards[id].order);
    expect(siblingOrders).toEqual([0, 1, 2]);

    // Single undo restores the original note
    useWorkspaceStore.getState().undo();
    const undone = useWorkspaceStore.getState().cards[targetId] as NoteCard;
    expect(undone.type).toBe('note');
    expect(undone.html).toBe(before.html);
    expect(undone.order).toBe(1);
    expect(undone.lockedPosition).toBe(true);
    expect(undone.lockedSize).toBe(true);
    expect(undone.minHeight).toBe(180);
    expect(Object.keys(useWorkspaceStore.getState().lines)).toHaveLength(2);

    // Single redo restores the todo card
    useWorkspaceStore.getState().redo();
    const redone = useWorkspaceStore.getState().cards[targetId] as TodoCard;
    expect(redone.type).toBe('todo');
    expect(redone.order).toBe(1);
    expect(redone.lockedPosition).toBe(true);
    expect(redone.lockedSize).toBe(true);
    expect(redone.minHeight).toBe(180);
    expect(Object.keys(useWorkspaceStore.getState().lines)).toHaveLength(2);
  });

  it('rejects conversion when target card has already been deleted', () => {
    const { result } = commitCardConversion('non-existent-card', 'document');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('CARD_NOT_FOUND');
    }
    expect(useWorkspaceStore.getState().canUndo()).toBe(false);
  });

  it('converts empty note on single URL paste and leaves non-empty notes untouched', () => {
    const store = useWorkspaceStore.getState();
    const emptyNoteId = store.createCard('note', {
      x: 180,
      y: 220,
      initialData: {
        html: '',
        lockedPosition: true,
        lockedSize: true,
        minHeight: 120,
        labels: [{ id: 'l1', text: '资料', color: 'blue' }],
      },
    });
    const peerId = store.createCard('note', { x: 480, y: 220, initialData: { html: '关联卡' } });
    const lineId = store.createLine(emptyNoteId, peerId)!;

    // Non-URL text does not trigger empty-note URL conversion
    expect(convertEmptyNoteOnUrlPaste(emptyNoteId, '普通文本')).toBeNull();
    expect(convertEmptyNoteOnUrlPaste(emptyNoteId, '#436FCE')).toBeNull();
    expect(convertEmptyNoteOnUrlPaste(emptyNoteId, '看看 https://example.com')).toBeNull();
    expect(useWorkspaceStore.getState().cards[emptyNoteId].type).toBe('note');

    // Single URL converts in-place (in Node without DOM, hostname is used as fallback title; HTML anchor title is verified in browser E2E)
    const converted = convertEmptyNoteOnUrlPaste(
      emptyNoteId,
      'https://example.com/guide',
      undefined,
      '',
    );
    expect(converted?.ok).toBe(true);
    const link = useWorkspaceStore.getState().cards[emptyNoteId] as LinkCard;
    expect(link).toMatchObject({
      id: emptyNoteId,
      type: 'link',
      url: 'https://example.com/guide',
      hostname: 'example.com',
      lockedPosition: true,
      lockedSize: true,
      minHeight: 120,
    });
    expect(useWorkspaceStore.getState().lines[lineId]).toBeDefined();

    // Single undo returns to empty note
    useWorkspaceStore.getState().undo();
    expect(useWorkspaceStore.getState().cards[emptyNoteId].type).toBe('note');

    // Non-empty note must NOT auto-convert when pasting a single URL
    const filledNoteId = store.createCard('note', {
      x: 200,
      y: 360,
      initialData: { html: '<p>已有正文</p>' },
    });
    expect(convertEmptyNoteOnUrlPaste(filledNoteId, 'https://example.com/guide', undefined, '已有正文')).toBeNull();
    expect(useWorkspaceStore.getState().cards[filledNoteId].type).toBe('note');
  });

  it('exposes conversion options only for convertible card types', () => {
    const store = useWorkspaceStore.getState();
    const colId = store.createCard('column', { x: 0, y: 0 });
    const noteId = store.createCard('note', { x: 300, y: 0, initialData: { html: 'hello' } });
    expect(getConversionPlans(useWorkspaceStore.getState().cards[colId])).toEqual([]);
    expect(getConversionPlans(useWorkspaceStore.getState().cards[noteId]).map(p => p.targetType)).toEqual([
      'document', 'todo', 'heading', 'table', 'link', 'media',
    ]);
  });
});

describe('conversion keeps original content or previews the loss', () => {
  beforeEach(async () => {
    await resetStore();
  });

  const multiLinkTable = '<p>| A | B |</p><p>| --- | --- |</p><p>| [甲](https://a.example) [乙](https://b.example) | C |</p>';

  it('keeps every address when a markdown table cell has several links and previews the change', () => {
    const parsed = parseMarkdownTable('| A | B |\n| --- | --- |\n| [甲](https://a.example) [乙](https://b.example) | C |');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0][0].text).toContain('https://a.example');
    expect(parsed.rows[0][0].text).toContain('https://b.example');
    expect(parsed.rows[0][0].href).toBeUndefined();
    expect(parsed.linkTextCells).toBe(1);

    // A single valid link still maps to a clickable cell.
    const single = parseMarkdownTable('| A | B |\n| --- | --- |\n| 见 [甲](https://a.example) 说明 | C |');
    expect(single.ok && single.rows[0][0]).toEqual({ text: '见 甲 说明', href: 'https://a.example/' });

    const store = useWorkspaceStore.getState();
    const noteId = store.createCard('note', { x: 40, y: 40, initialData: { html: multiLinkTable } });
    const plan = planCardConversion(useWorkspaceStore.getState().cards[noteId], 'table');
    expect(plan.status).toBe('ready');
    if (plan.status !== 'ready') return;
    expect(plan.losses.map(loss => loss.code)).toContain('table-link-text');

    const { result } = commitCardConversion(noteId, 'table');
    expect(result.ok).toBe(true);
    const cell = (useWorkspaceStore.getState().cards[noteId] as TableCard).rows[0][0];
    expect(cell.text).toBe('[甲](https://a.example) [乙](https://b.example)');
    useWorkspaceStore.getState().undo();
    expect((useWorkspaceStore.getState().cards[noteId] as NoteCard).html).toBe(multiLinkTable);
  });

  it('keeps a link whose address cannot be parsed as readable source text', () => {
    const parsed = parseMarkdownTable('| A | B |\n| --- | --- |\n| [坏](https://exa%zzmple) | C |');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0][0]).toEqual({ text: '[坏](https://exa%zzmple)' });
    expect(parsed.linkTextCells).toBe(1);
  });

  it('keeps meaningful numeric prefixes such as years when converting a note to a checklist', () => {
    const html = '<p>2026. 年度计划</p><p>2027. 年度预算</p><p>1. 第一章</p><p>- [x] 已完成<br>续行</p><p>* 普通项</p>';
    const parsed = parseNoteToTodoItems(html);
    expect(parsed.items.map(item => [item.text, item.done])).toEqual([
      ['2026. 年度计划', false],
      ['2027. 年度预算', false],
      ['1. 第一章', false],
      ['已完成\n续行', true],
      ['普通项', false],
    ]);

    const store = useWorkspaceStore.getState();
    const noteId = store.createCard('note', { x: 40, y: 40, initialData: { html: '<p>2026. 年度计划</p><p>2027. 年度预算</p>' } });
    const plan = planCardConversion(useWorkspaceStore.getState().cards[noteId], 'todo');
    expect(plan.status === 'ready' && plan.losses).toEqual([]);
    expect(commitCardConversion(noteId, 'todo').result.ok).toBe(true);
    expect((useWorkspaceStore.getState().cards[noteId] as TodoCard).items.map(item => item.text))
      .toEqual(['2026. 年度计划', '2027. 年度预算']);
    useWorkspaceStore.getState().undo();
    expect(useWorkspaceStore.getState().cards[noteId].type).toBe('note');
  });

  it('keeps completed blank items and their state when converting a checklist to a document', () => {
    const store = useWorkspaceStore.getState();
    const todoId = store.createCard('todo', {
      x: 40, y: 40,
      initialData: { title: '', items: [
        { id: 'a', text: '', done: true },
        { id: 'b', text: '待办', done: false },
      ] },
    });
    const plan = planCardConversion(useWorkspaceStore.getState().cards[todoId], 'document');
    expect(plan.status).toBe('ready');
    if (plan.status !== 'ready') return;
    expect((plan.nextCard as DocumentCard).body).toBe('- [x]\n- [ ] 待办');
    expect(commitCardConversion(todoId, 'document').result.ok).toBe(true);
    useWorkspaceStore.getState().undo();
    const restored = useWorkspaceStore.getState().cards[todoId] as TodoCard;
    expect(restored.items).toEqual([
      { id: 'a', text: '', done: true },
      { id: 'b', text: '待办', done: false },
    ]);

    // Blank, dated and ordinary items mixed together.
    const mixedId = store.createCard('todo', {
      x: 300, y: 40,
      initialData: { title: '混合', items: [
        { id: 'c', text: '', done: true },
        { id: 'd', text: '', done: true, dueDate: '2026-12-20' },
        { id: 'e', text: '', done: false },
        { id: 'f', text: '普通', done: false },
      ] },
    });
    const mixed = planCardConversion(useWorkspaceStore.getState().cards[mixedId], 'document');
    expect(mixed.status).toBe('ready');
    if (mixed.status !== 'ready') return;
    expect((mixed.nextCard as DocumentCard).body).toBe('- [x]\n- [x] (截止 2026-12-20)\n- [ ]\n- [ ] 普通');
    expect(mixed.losses.map(loss => loss.code)).toEqual(['todo-due-date']);

    // Checklist to note keeps completed blanks and previews any dropped blank.
    const toNote = planCardConversion(useWorkspaceStore.getState().cards[mixedId], 'note');
    expect(toNote.status === 'ready' && (toNote.nextCard as NoteCard).html).toContain('[x] (截止 2026-12-20)');
    const blankOnlyId = store.createCard('todo', {
      x: 600, y: 40,
      initialData: { title: '', items: [{ id: 'g', text: '', done: false }, { id: 'h', text: '写', done: false }] },
    });
    const blankPlan = planCardConversion(useWorkspaceStore.getState().cards[blankOnlyId], 'note');
    expect(blankPlan.status === 'ready' && blankPlan.losses.map(loss => loss.code)).toEqual(['todo-empty-items']);
  });

  it('recognizes numbered checkbox tasks while keeping plain numeric prefixes and soft breaks', () => {
    const html = '<p>1. [x] 完成验收</p><p>2) [X] 已归档<br>附复核记录</p><p>3、 [ ] 待发布</p><p>2026. 年度计划</p><p>1. 第一章</p>';
    const parsed = parseNoteToTodoItems(html);
    expect(parsed.hasSoftBreaks).toBe(true);
    expect(parsed.items.map(item => [item.text, item.done])).toEqual([
      ['完成验收', true],
      ['已归档\n附复核记录', true],
      ['待发布', false],
      ['2026. 年度计划', false],
      ['1. 第一章', false],
    ]);

    const store = useWorkspaceStore.getState();
    const numberedHtml = '<p>1. [x] 完成验收</p><p>2) [X] 已归档</p><p>3、 [ ] 待发布</p>';
    const noteId = store.createCard('note', { x: 40, y: 40, initialData: { html: numberedHtml } });
    const plan = planCardConversion(useWorkspaceStore.getState().cards[noteId], 'todo');
    expect(plan.status === 'ready' && plan.losses).toEqual([]);
    expect(commitCardConversion(noteId, 'todo').result.ok).toBe(true);
    const todo = useWorkspaceStore.getState().cards[noteId] as TodoCard;
    expect(todo.items.map(item => item.done)).toEqual([true, true, false]);
    expect(todo.items.map(item => item.text)).toEqual(['完成验收', '已归档', '待发布']);
    useWorkspaceStore.getState().undo();
    expect((useWorkspaceStore.getState().cards[noteId] as NoteCard).html).toBe(numberedHtml);
  });
});
