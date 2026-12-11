import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  HEADING_FRESH_MS, HeadingCard, commitHeadingText, headingAlignActions, headingAligns,
  headingChromeCss, headingContentPatch, headingFontSize, headingLevelActions, headingLevels,
  headingOpensInEdit, headingTypography, isHeadingAlign, isHeadingLevel,
} from '../../src/components/cards/HeadingCard';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card } from '../../src/types/workspace';

function asHeading(card: Card | undefined) {
  if (card?.type !== 'heading') throw new Error('expected heading');
  return card;
}

describe('heading size and alignment helpers', () => {
  it('maps H1 H2 H3 to 28 / 22 / 17 bold type with tight tracking', () => {
    expect(headingLevels).toEqual([1, 2, 3]);
    expect(headingFontSize(1)).toBe(28);
    expect(headingFontSize(2)).toBe(22);
    expect(headingFontSize(3)).toBe(17);
    expect(headingTypography(1, 'left')).toEqual({
      fontSize: '28px', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2, textAlign: 'left',
    });
    expect(headingTypography(2, 'center').textAlign).toBe('center');
    expect(headingTypography(3, 'right')).toMatchObject({ fontSize: '17px', textAlign: 'right' });
    for (const align of headingAligns) expect(headingTypography(1, align).textAlign).toBe(align);
  });

  it('exposes compact Chinese toolbar labels and rejects unknown level or align', () => {
    expect(headingLevelActions.map(action => action.label)).toEqual(['H1', 'H2', 'H3']);
    expect(headingLevelActions.map(action => action.title)).toEqual(['一级标题', '二级标题', '三级标题']);
    expect(headingAlignActions.map(action => action.label)).toEqual(['左', '中', '右']);
    expect(headingAlignActions.map(action => action.title)).toEqual(['左对齐', '居中', '右对齐']);
    expect(isHeadingLevel(1)).toBe(true);
    expect(isHeadingLevel(4)).toBe(false);
    expect(isHeadingAlign('center')).toBe(true);
    expect(isHeadingAlign('justify')).toBe(false);
    expect(typeof HeadingCard).toBe('function');
  });

  it('trims committed text and opens edit only for a fresh empty heading', () => {
    expect(commitHeadingText('  自驾环游  ')).toBe('自驾环游');
    expect(commitHeadingText('Tattoo  Lab')).toBe('Tattoo  Lab');
    expect(commitHeadingText('   ')).toBe('');
    const base = { text: '分区', level: 1 as const, align: 'left' as const };
    expect(headingContentPatch(base, { text: '  分区  ' })).toBeNull();
    expect(headingContentPatch(base, {})).toBeNull();
    expect(headingContentPatch(base, { text: '  Tattoo  ', align: 'center' })).toEqual({
      text: 'Tattoo', level: 1, align: 'center',
    });
    expect(headingContentPatch(base, { level: 3 })).toEqual({ text: '分区', level: 3, align: 'left' });
    expect(headingContentPatch(base, { level: 0, align: 'justify' })).toBeNull();
    expect(headingContentPatch(base, { text: '新标题' })).not.toBe(base);
    expect(base).toEqual({ text: '分区', level: 1, align: 'left' });
    expect(headingOpensInEdit('', 0, HEADING_FRESH_MS - 1)).toBe(true);
    expect(headingOpensInEdit('   ', 0, 100)).toBe(true);
    expect(headingOpensInEdit('', 0, HEADING_FRESH_MS)).toBe(false);
    expect(headingOpensInEdit('标题', 0, 100)).toBe(false);
    expect(headingOpensInEdit('', 2_000, 1_000)).toBe(false);
  });

  it('keeps the heading surface borderless without transition-all or hardcoded colors', () => {
    expect(headingChromeCss).toContain('background-color: transparent');
    expect(headingChromeCss).toContain('box-shadow: none');
    expect(headingChromeCss).toContain('var(--border-card-hover)');
    expect(headingChromeCss).toContain('var(--shadow-card-drag)');
    expect(headingChromeCss).toContain('prefers-reduced-motion');
    expect(headingChromeCss).not.toContain('transition-all');
    expect(headingChromeCss).not.toMatch(/transition\s*:\s*all/);
    expect(headingChromeCss).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(headingChromeCss).not.toContain('localStorage');
  });
});

describe('heading card store', () => {
  let store: ReturnType<typeof createWorkspaceStore>;
  beforeEach(async () => {
    await replaceWorkspace(createSeed(), []);
    store = createWorkspaceStore();
    await store.getState().hydrateFromIDB();
  });
  afterEach(async () => {
    await store.getState().exportBackupJSON();
  });

  it('creates a heading and updates level, align and text', async () => {
    const created = store.getState().createCard('heading', {});
    expect(asHeading(store.getState().cards[created])).toMatchObject({
      type: 'heading', text: '', level: 1, align: 'left', width: 240,
    });
    expect(headingFontSize(asHeading(store.getState().cards[created]).level)).toBe(28);
    expect(headingOpensInEdit('', store.getState().cards[created].createdAt)).toBe(true);

    store.getState().updateCard(created, { text: '自驾环游' });
    store.getState().updateCard(created, { level: 2 });
    store.getState().updateCard(created, { align: 'center' });
    expect(asHeading(store.getState().cards[created])).toMatchObject({
      text: '自驾环游', level: 2, align: 'center',
    });
    expect(headingTypography(2, 'center')).toMatchObject({ fontSize: '22px', textAlign: 'center', fontWeight: 700 });

    store.getState().updateCard(created, { text: '不会写入', level: 4 as 1, align: 'justify' as 'left' });
    expect(asHeading(store.getState().cards[created])).toMatchObject({
      text: '自驾环游', level: 2, align: 'center',
    });

    const placed = store.getState().createCard('heading', {
      x: 48, y: 96, initialData: { text: 'Tattoo', level: 3, align: 'right', width: 420 },
    });
    expect(asHeading(store.getState().cards[placed])).toMatchObject({
      text: 'Tattoo', level: 3, align: 'right', width: 420, x: 48, y: 96,
    });

    const saved = JSON.parse(await store.getState().exportBackupJSON()) as {
      snapshot: { cards: Record<string, { text?: string; level?: number; align?: string }> };
    };
    expect(saved.snapshot.cards[created]).toMatchObject({ text: '自驾环游', level: 2, align: 'center' });
    expect(saved.snapshot.cards[placed]).toMatchObject({ text: 'Tattoo', level: 3, align: 'right' });
    const reopened = createWorkspaceStore();
    await reopened.getState().hydrateFromIDB();
    expect(reopened.getState().cards[created]).toMatchObject({ type: 'heading', text: '自驾环游', level: 2, align: 'center' });
    expect(reopened.getState().cards[placed]).toMatchObject({ type: 'heading', text: 'Tattoo', level: 3, align: 'right' });
    await reopened.getState().exportBackupJSON();
  });

  it('undoes and redoes a combined level, align and text edit', () => {
    const id = store.getState().createCard('heading', { initialData: { text: '初稿', level: 1, align: 'left' } });
    store.getState().updateCard(id, { text: '定稿', level: 3, align: 'right' });
    expect(asHeading(store.getState().cards[id])).toMatchObject({ text: '定稿', level: 3, align: 'right' });
    store.getState().undo();
    expect(asHeading(store.getState().cards[id])).toMatchObject({ text: '初稿', level: 1, align: 'left' });
    store.getState().redo();
    expect(asHeading(store.getState().cards[id])).toMatchObject({ text: '定稿', level: 3, align: 'right' });
    expect(headingFontSize(asHeading(store.getState().cards[id]).level)).toBe(17);
  });

  it('places a heading inside a column and keeps sibling fields when one changes', () => {
    const column = store.getState().createCard('column', {});
    const id = store.getState().createCard('heading', {
      columnId: column, initialData: { text: '栏内标题', level: 2, align: 'center' },
    });
    expect(asHeading(store.getState().cards[id])).toMatchObject({
      columnId: column, text: '栏内标题', level: 2, align: 'center',
    });
    store.getState().updateCard(id, { text: '已更新', align: 'left' });
    expect(asHeading(store.getState().cards[id])).toMatchObject({
      columnId: column, text: '已更新', level: 2, align: 'left',
    });
  });
});
