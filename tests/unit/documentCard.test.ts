import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countDocumentChars, countDocumentWords, nextDocumentViewMode } from '../../src/components/cards/DocumentCard';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

describe('countDocumentWords', () => {
  it('counts empty text and punctuation as zero', () => {
    expect(countDocumentWords('')).toBe(0);
    expect(countDocumentWords(' \n\t')).toBe(0);
    expect(countDocumentWords('，。！? —')).toBe(0);
    expect(countDocumentChars('')).toBe(0);
  });

  it('counts English words, keeping contractions and hyphenated words intact', () => {
    expect(countDocumentWords('hello')).toBe(1);
    expect(countDocumentWords('hello world')).toBe(2);
    expect(countDocumentWords('The quick brown fox.')).toBe(4);
    expect(countDocumentWords("it's well-known")).toBe(2);
    expect(countDocumentWords('café résumé')).toBe(2);
  });

  it('counts each Chinese character and ignores Chinese punctuation', () => {
    expect(countDocumentWords('你好世界')).toBe(4);
    expect(countDocumentWords('你好，世界。')).toBe(4);
    expect(countDocumentWords('ひらがな')).toBe(4);
    expect(countDocumentWords('한글')).toBe(2);
  });

  it('counts mixed CJK and English without requiring a space', () => {
    expect(countDocumentWords('Hello 世界')).toBe(3);
    expect(countDocumentWords('Hello世界')).toBe(3);
    expect(countDocumentWords('写一篇Milanote风格的长文档')).toBe(10);
    expect(countDocumentWords('第3章')).toBe(3);
    expect(countDocumentChars('你好')).toBe(2);
    expect(countDocumentChars('a b')).toBe(3);
  });
});

describe('document view mode', () => {
  it('toggles between icon and card', () => {
    expect(nextDocumentViewMode('icon')).toBe('card');
    expect(nextDocumentViewMode('card')).toBe('icon');
    expect(nextDocumentViewMode(nextDocumentViewMode('card'))).toBe('card');
  });
});

describe('document card store', () => {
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

  it('creates, updates, toggles view mode, and deletes a document', () => {
    const id = state().createCard('document', { x: 36, y: 72 });
    expect(state().cards[id]).toMatchObject({
      type: 'document', title: '未命名文档', body: '', viewMode: 'card', x: 36, y: 72,
    });

    const body = 'Hello 世界';
    state().updateCard(id, { title: '写作草稿', body, caption: '第一章' });
    const created = state().cards[id];
    if (created?.type !== 'document') throw new Error('expected a document card');
    expect(created).toMatchObject({ title: '写作草稿', body, caption: '第一章', viewMode: 'card' });
    expect(countDocumentWords(created.body)).toBe(3);

    state().updateCard(id, { viewMode: nextDocumentViewMode(created.viewMode) });
    expect(state().cards[id]).toMatchObject({ viewMode: 'icon', title: '写作草稿' });
    state().updateCard(id, { viewMode: nextDocumentViewMode('icon') });
    expect(state().cards[id]).toMatchObject({ viewMode: 'card' });

    state().deleteCards([id]);
    expect(state().cards[id]).toBeUndefined();
    state().undo();
    expect(state().cards[id]).toMatchObject({ type: 'document', title: '写作草稿', body, viewMode: 'card' });
  });
});
