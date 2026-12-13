import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  editorText,
  editorToSourceOffset,
  extractDocumentOutline,
  loadDocumentReading,
  outlineLabel,
  parseDocumentMarkdown,
  parseReadingPosition,
  positionFromScroll,
  readingFromEditor,
  readingMetaKey,
  resolveReadingPosition,
  saveDocumentReading,
  sectionAnchor,
  settlePreviewReading,
  sourceToEditorOffset,
} from '../../src/lib/documentOutline';
import { deleteWorkspaceMeta, replaceWorkspace, setWorkspaceMeta } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

const essay = [
  '# 引言',
  '',
  '开篇。',
  '',
  '```',
  '# 代码里的标题',
  '## 总结',
  '```',
  '',
  '## 总结',
  '',
  '第一节',
  '',
  '## 总结',
  '',
  '第二节',
].join('\n');

function headings(source = essay) {
  return extractDocumentOutline(source);
}

describe('document outline', () => {
  it('lists H1–H3 in source order and drops fenced, setext-ineligible and deeper headings', () => {
    const items = headings();
    expect(items.map(item => [item.level, item.text, item.occurrence])).toEqual([
      [1, '引言', 0],
      [2, '总结', 0],
      [2, '总结', 1],
    ]);
    expect(items[1].offset).not.toBe(items[2].offset);
    for (const item of items) expect(essay.startsWith('#'.repeat(item.level) + ' ' + item.text, item.offset)).toBe(true);
    expect(headings('#### 四级\n#紧贴\n# 一级\n> # 引用里的标题\n').map(item => item.text)).toEqual(['一级']);
    expect(headings('')).toEqual([]);
    expect(headings('只有段落\n\n没有标题')).toEqual([]);
  });

  it('keeps a fenced heading out of the outline while the shared parser still retains the code', () => {
    const blocks = parseDocumentMarkdown('# 可见\n```\n# 代码里的标题\n## 总结\n```\n## 总结\n');
    expect(blocks.filter(block => block.kind === 'h').map(block => block.kind === 'h' ? block.text : '')).toEqual(['可见', '总结']);
    const code = blocks.find(block => block.kind === 'code');
    expect(code && code.kind === 'code' ? code.text : '').toContain('# 代码里的标题');
    expect(headings('# 可见\n```\n# 隐藏\n## 总结').map(item => item.text)).toEqual(['可见']);
  });

  it('distinguishes duplicate headings by their original offsets, including CRLF', () => {
    const source = '# 引言\r\n\r\n## 总结\r\n\r\n甲\r\n\r\n## 总结\r\n';
    const items = headings(source);
    expect(items.map(item => item.text)).toEqual(['引言', '总结', '总结']);
    expect(source.startsWith('## 总结', items[2].offset)).toBe(true);
    expect(items[1].offset).toBeLessThan(items[2].offset);
    expect(outlineLabel(items[0], items)).toBe('引言');
    expect(outlineLabel(items[1], items)).toBe('总结，第 1 处');
    expect(outlineLabel(items[2], items)).toBe('总结，第 2 处');
    expect(sectionAnchor(items, items[2].offset + 2)).toBe(items[2].offset);
    expect(sectionAnchor(items, 0)).toBe(items[0].offset);
  });

  it('maps CRLF source offsets to the LF caret the textarea actually uses', () => {
    const source = essay.replace(/\n/g, '\r\n');
    const second = headings(source).find(item => item.text === '总结' && item.occurrence === 1);
    if (!second) throw new Error('missing heading');
    const editor = editorText(source);
    const caret = sourceToEditorOffset(source, second.offset);
    expect(caret).toBe(editor.lastIndexOf('## 总结'));
    expect(caret).toBeLessThan(second.offset);
    expect(editor.slice(caret, caret + '## 总结'.length)).toBe('## 总结');
    expect(editorToSourceOffset(source, caret)).toBe(second.offset);
    expect(readingFromEditor(source, editor, caret)).toEqual({ anchor: second.offset, offset: second.offset });
    const typed = editor.slice(0, caret) + '增' + editor.slice(caret);
    const typedOffset = caret + 1;
    expect(readingFromEditor(source, typed, typedOffset)).toEqual({
      anchor: sectionAnchor(headings(typed), typedOffset),
      offset: typedOffset,
    });
    expect(typed.startsWith('## 总结', typedOffset)).toBe(true);
    expect(source.includes('\r\n')).toBe(true);
    const mixed = 'a\r\nb\rc';
    expect(editorText(mixed)).toBe('a\nb\nc');
    expect(sourceToEditorOffset(mixed, 5)).toBe(4);
    expect(editorToSourceOffset(mixed, 4)).toBe(5);
  });

  it('makes a scrolled section available before persistence debounce', () => {
    const second = headings()[2];
    const scrolled = positionFromScroll(essay, second.offset);
    expect(scrolled).toEqual({ anchor: second.offset, offset: second.offset });
    const jumped = positionFromScroll(essay, headings()[1].offset);
    expect(jumped.offset).toBe(headings()[1].offset);
    expect(jumped.offset).not.toBe(scrolled.offset);
  });

  it('keeps an explicit jump when the preview cannot bring that heading to the top', () => {
    const source = '# 引言\n\n## 甲\n\n## 乙\n尾';
    const items = headings(source);
    const intro = items[0];
    const earlier = items[1];
    const last = items[2];
    const chosen = positionFromScroll(source, last.offset);
    expect(settlePreviewReading(chosen, 400, 400, earlier.offset, source)).toEqual(chosen);
    expect(settlePreviewReading(chosen, 0, 0, intro.offset, source)).toEqual(chosen);
    expect(settlePreviewReading(chosen, 400, 80, earlier.offset, source)).toEqual({
      anchor: earlier.offset,
      offset: earlier.offset,
    });
    const opened = positionFromScroll(source, 0);
    const atBottom = settlePreviewReading(opened, 0, 400, earlier.offset, source);
    expect(atBottom).toEqual({ anchor: earlier.offset, offset: earlier.offset });
    expect(atBottom.offset).not.toBe(last.offset);
    expect(settlePreviewReading(chosen, null, 400, earlier.offset, source).offset).toBe(earlier.offset);
  });
});

describe('reading position', () => {
  const items = headings();
  const second = items[2];

  it('rejects unreadable metadata and clamps a deleted or shortened document', () => {
    expect(resolveReadingPosition(essay, { anchor: second.offset, offset: second.offset + 2 })).toEqual({
      anchor: second.offset,
      offset: second.offset + 2,
    });
    const shortened = '# 引言\n\n只剩开头';
    const deleted = resolveReadingPosition(shortened, { anchor: second.offset, offset: second.offset + 2 });
    expect(deleted.offset).toBeLessThanOrEqual(shortened.length);
    expect([0, ...headings(shortened).map(item => item.offset)]).toContain(deleted.anchor);
    const clipped = resolveReadingPosition(shortened, { anchor: 0, offset: 8000 });
    expect(clipped).toEqual({ anchor: 0, offset: shortened.length });
    for (const stored of [null, undefined, 'bad', [], { anchor: -1, offset: 1 }, { anchor: 1.5, offset: 2 }, { offset: 3 }, { anchor: 1 }]) {
      expect(resolveReadingPosition(essay, stored)).toEqual({ anchor: 0, offset: 0 });
    }
    expect(parseReadingPosition({ anchor: 4, offset: 9, extra: true })).toEqual({ anchor: 4, offset: 9 });
    expect(essay).toContain('## 总结');
  });

  let store: ReturnType<typeof createWorkspaceStore>;
  const state = () => store.getState();

  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await state().hydrateFromIDB();
  });

  afterEach(async () => {
    await state().exportBackupJSON();
  });

  it('stores an anchor and offset per document without touching the card, history or backup', async () => {
    const first = state().createCard('document', { x: 40, y: 40, initialData: { title: '未命名文档', body: essay } });
    const secondId = state().createCard('document', { x: 80, y: 80, initialData: { title: '另一篇', body: '# 甲\n' } });
    const before = state().cards[first];
    expect(state().canUndo()).toBe(true);

    await saveDocumentReading(first, { anchor: second.offset, offset: second.offset + 2 });
    await saveDocumentReading(secondId, { anchor: 0, offset: 1 });
    expect(await loadDocumentReading(first)).toEqual({ anchor: second.offset, offset: second.offset + 2 });
    expect(await loadDocumentReading(secondId)).toEqual({ anchor: 0, offset: 1 });
    expect(state().cards[first]).toEqual(before);
    expect(state().cards[first]).toMatchObject({ title: '未命名文档', body: essay });
    expect(state().canUndo()).toBe(true);
    state().undo();
    expect(state().cards[secondId]).toBeUndefined();
    state().undo();
    expect(state().cards[first]).toBeUndefined();
    expect(await loadDocumentReading(first)).toEqual({ anchor: second.offset, offset: second.offset + 2 });

    state().redo();
    state().redo();
    const exported = await state().exportBackupJSON();
    expect(exported).not.toContain('documentReading');
    expect(JSON.parse(exported).snapshot.cards[first]).toMatchObject({ title: '未命名文档', body: essay });
    await state().importBackupJSON(exported);
    expect(await loadDocumentReading(first)).toEqual({ anchor: second.offset, offset: second.offset + 2 });
    expect(await loadDocumentReading(secondId)).toEqual({ anchor: 0, offset: 1 });

    await deleteWorkspaceMeta(readingMetaKey(first));
    await state().importBackupJSON(exported);
    expect(await loadDocumentReading(first)).toBeUndefined();
    await setWorkspaceMeta(readingMetaKey(secondId), { anchor: '坏', offset: 3 });
    expect(resolveReadingPosition('# 甲\n', await loadDocumentReading(secondId))).toEqual({ anchor: 0, offset: 0 });
    await saveDocumentReading(secondId, { anchor: -1, offset: 1 });
    expect(await loadDocumentReading(secondId)).toEqual({ anchor: '坏', offset: 3 });
  });
});
