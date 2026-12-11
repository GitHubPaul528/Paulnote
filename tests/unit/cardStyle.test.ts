import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { accentValue, addCardLabel, cardSurface, clearedStrip, removeCardLabel, tintFill } from '../../src/components/cards/CardStylePopover';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

function mustAdd(...args: Parameters<typeof addCardLabel>) {
  const labels = addCardLabel(...args);
  if (!labels) throw new Error('expected a label');
  return labels;
}

describe('card style helpers', () => {
  it('adds a trimmed label and removes it without mutating the source', () => {
    const added = mustAdd(undefined, ' 重要 ', 'rose', 'label-a');
    expect(added).toEqual([{ id: 'label-a', text: '重要', color: 'rose' }]);
    const removed = removeCardLabel(added, 'label-a');
    expect(removed).toEqual([]);
    expect(added).toHaveLength(1);
    expect(removeCardLabel(added, 'missing')).toEqual(added);
  });

  it('dedupes labels by trimmed text and rejects blank, overlong, or unusable colors', () => {
    const once = mustAdd(undefined, '草稿', 'amber', 'label-a');
    expect(addCardLabel(once, ' 草稿 ', 'blue', 'label-b')).toBe(once);
    expect(addCardLabel(undefined, '   ', 'rose')).toBeNull();
    expect(addCardLabel(undefined, 'x'.repeat(41), 'rose')).toBeNull();
    expect(addCardLabel(undefined, '待定', clearedStrip)).toBeNull();
    expect(addCardLabel(undefined, '灵感', '#A1B2C3', 'label-c')).toEqual([{ id: 'label-c', text: '灵感', color: '#A1B2C3' }]);
  });

  it('resolves tint fills and top-strip colors from tokens', () => {
    expect(tintFill('sand')).toContain('--tint-sand');
    expect(tintFill('default')).toBeUndefined();
    expect(tintFill(undefined)).toBeUndefined();
    expect(cardSurface(undefined)).toBe('var(--bg-card)');
    expect(accentValue('rose')).toBe('var(--icon-rose)');
    expect(accentValue('#A1B2C3')).toBe('#A1B2C3');
    expect(accentValue(clearedStrip)).toBeUndefined();
    expect(accentValue(undefined)).toBeUndefined();
  });
});

describe('card style persistence', () => {
  let store: ReturnType<typeof createWorkspaceStore>;
  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
  });
  afterEach(async () => {
    await store.getState().exportBackupJSON();
  });

  it('persists transparent mode, top strip, tint and labels through the store', async () => {
    const note = store.getState().createCard('note', { initialData: { html: '标题' } });
    const labels = mustAdd(undefined, '重要', 'rose', 'label-important');
    expect(addCardLabel(labels, '重要', 'blue', 'label-dup')).toBe(labels);
    store.getState().updateCard(note, { transparent: true, topStripColor: 'rose', tint: 'sand', labels: labels ?? [] });
    const column = store.getState().createCard('column', {});
    store.getState().updateCard(column, { tint: 'sage', topStripColor: 'blue' });
    const saved = JSON.parse(await store.getState().exportBackupJSON());
    expect(saved.snapshot.cards[note]).toMatchObject({ transparent: true, topStripColor: 'rose', tint: 'sand', labels });
    expect(saved.snapshot.cards[column]).toMatchObject({ tint: 'sage', topStripColor: 'blue' });

    store.getState().updateCard(note, { transparent: false, topStripColor: clearedStrip, labels: removeCardLabel(labels, 'label-important') });
    const cleared = JSON.parse(await store.getState().exportBackupJSON());
    expect(cleared.snapshot.cards[note]).toMatchObject({ transparent: false, topStripColor: clearedStrip, labels: [] });
    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    expect(reopened.getState().cards[note]).toMatchObject({ transparent: false, topStripColor: clearedStrip, labels: [] });
    expect(reopened.getState().cards[column]).toMatchObject({ tint: 'sage', topStripColor: 'blue' });
  });
});
