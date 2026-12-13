import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { isPlainPasteChord, isStyleCopyChord } from '../../src/hooks/useKeyboardShortcuts';
import { replaceWorkspace } from '../../src/lib/idb';
import { alignCards, arrangeCards, distributeCards, type CardRect } from '../../src/lib/layout';
import {
  applyBatchStyleToSelection,
  buildCompatibleStylePatch,
  captureCardStyle,
  clearCopiedCardStyle,
  commonStyleCapabilities,
  consumeStylePasteHandled,
  copyStyleFromSelection,
  getCopiedCardStyle,
  hasCopiedCardStyle,
  markStylePasteHandled,
  pasteStyleToSelection,
} from '../../src/lib/styleClipboard';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card, CardTransactionOp } from '../../src/types/workspace';

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function assertNoOverlaps(rects: Array<{ id: string; x: number; y: number; width: number; height: number }>) {
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      expect(overlaps(rects[i], rects[j]), `${rects[i].id} overlaps ${rects[j].id}`).toBe(false);
    }
  }
}

async function resetWorkspace() {
  clearCopiedCardStyle();
  const seed = createSeed();
  const empty = {
    ...seed,
    boards: { home: seed.boards.home },
    cards: {},
    lines: {},
    trash: [],
  };
  await replaceWorkspace(empty, []);
  const store = useWorkspaceStore.getState();
  await store.hydrateFromIDB();
  const backup = JSON.stringify({
    app: 'paulnote',
    schemaVersion: 1,
    exportedAt: Date.now(),
    snapshot: empty,
    assets: [],
  });
  const imported = await store.importBackupJSON(backup);
  expect(imported).toEqual({ ok: true });
}

describe('multi-selection arrangement and lock rules', () => {
  it('arranges varying-size cards in row, column, and grid without overlaps', () => {
    const varied: CardRect[] = [
      { id: 'c1', x: 100, y: 80, width: 240, height: 64 },
      { id: 'c2', x: 120, y: 90, width: 160, height: 320 },
      { id: 'c3', x: 90, y: 110, width: 380, height: 140 },
      { id: 'c4', x: 200, y: 150, width: 144, height: 96 },
      { id: 'c5', x: 140, y: 200, width: 280, height: 220 },
      { id: 'c6', x: 260, y: 70, width: 210, height: 84 },
    ];
    const byId = new Map(varied.map(r => [r.id, r]));

    for (const mode of ['row', 'column', 'grid'] as const) {
      const updates = arrangeCards(varied, mode, { gap: 18 });
      expect(updates).toHaveLength(varied.length);
      const placed = updates.map(u => {
        const orig = byId.get(u.id)!;
        return { id: u.id, x: u.x, y: u.y, width: orig.width, height: orig.height };
      });
      assertNoOverlaps(placed);
    }
  });

  it('keeps position-locked cards fixed as anchors and avoids colliding with them', () => {
    const rects: CardRect[] = [
      { id: 'locked', x: 40, y: 40, width: 220, height: 120, lockedPosition: true },
      { id: 'free-a', x: 100, y: 60, width: 180, height: 90 },
      { id: 'free-b', x: 120, y: 140, width: 200, height: 160 },
      { id: 'free-c', x: 180, y: 80, width: 150, height: 80, lockedSize: true },
    ];
    const byId = new Map(rects.map(r => [r.id, r]));

    // Align and distribute never emit updates for position-locked cards.
    expect(alignCards(rects, 'left').map(u => u.id)).not.toContain('locked');
    expect(distributeCards(rects, 'horizontal').map(u => u.id)).not.toContain('locked');

    for (const mode of ['row', 'column', 'grid'] as const) {
      const updates = arrangeCards(rects, mode, { gap: 18 });
      expect(updates.map(u => u.id)).not.toContain('locked');
      expect(updates.map(u => u.id)).toContain('free-c');
      const finalPositions = new Map(updates.map(u => [u.id, u]));
      const placed = rects.map(r => {
        const moved = finalPositions.get(r.id);
        return { id: r.id, x: moved ? moved.x : r.x, y: moved ? moved.y : r.y, width: r.width, height: r.height };
      });
      assertNoOverlaps(placed);
    }

    // All locked -> no-op.
    const allLocked = rects.map(r => ({ ...r, lockedPosition: true }));
    expect(alignCards(allLocked, 'top')).toEqual([]);
    expect(distributeCards(allLocked, 'vertical')).toEqual([]);
    expect(arrangeCards(allLocked, 'grid')).toEqual([]);
    expect(byId.get('locked')?.x).toBe(40);
  });

  it('distributes unlocked cards per fixed-anchor segment around interior locked cards without overlaps', () => {
    // Already evenly spaced between outer bound (0) and locked interior anchor (300): no-op.
    const evenHoriz: CardRect[] = [
      { id: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', x: 150, y: 0, width: 100, height: 100 },
      { id: 'c', x: 300, y: 0, width: 100, height: 100, lockedPosition: true },
      { id: 'd', x: 900, y: 0, width: 100, height: 100 },
    ];
    expect(distributeCards(evenHoriz, 'horizontal')).toEqual([]);

    const evenVert: CardRect[] = [
      { id: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', x: 0, y: 150, width: 100, height: 100 },
      { id: 'c', x: 0, y: 300, width: 100, height: 100, lockedPosition: true },
      { id: 'd', x: 0, y: 900, width: 100, height: 100 },
    ];
    expect(distributeCards(evenVert, 'vertical')).toEqual([]);

    // Non-evenly-spaced interior card (120 -> 150) distributes cleanly without moving locked anchor.
    const unevenHoriz = evenHoriz.map(r => r.id === 'b' ? { ...r, x: 120 } : r);
    expect(distributeCards(unevenHoriz, 'horizontal')).toEqual([{ id: 'b', x: 150, y: 0 }]);

    const unevenVert = evenVert.map(r => r.id === 'b' ? { ...r, y: 120 } : r);
    expect(distributeCards(unevenVert, 'vertical')).toEqual([{ id: 'b', x: 0, y: 150 }]);

    // Tight segment where interior card cannot fit between anchors without overlap: preserve original positions.
    const tightHoriz: CardRect[] = [
      { id: 'a', x: 0, y: 0, width: 100, height: 100 },
      { id: 'b', x: 105, y: 0, width: 100, height: 100 },
      { id: 'c', x: 190, y: 0, width: 100, height: 100, lockedPosition: true },
      { id: 'd', x: 900, y: 0, width: 100, height: 100 },
    ];
    expect(distributeCards(tightHoriz, 'horizontal')).toEqual([]);

    // Unlocked selection preserves global equal-gap distribution.
    const unlockedHoriz = unevenHoriz.map(r => ({ ...r, lockedPosition: false }));
    expect(distributeCards(unlockedHoriz, 'horizontal')).toEqual([
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 300, y: 0 },
      { id: 'c', x: 600, y: 0 },
      { id: 'd', x: 900, y: 0 },
    ]);
  });
});

describe('session style clipboard and batch styling', () => {
  beforeEach(async () => {
    await resetWorkspace();
  });

  it('exposes only common style capabilities for mixed selections', () => {
    const s = useWorkspaceStore.getState();
    const noteId = s.createCard('note', { x: 0, y: 0 });
    const sketchId = s.createCard('sketch', { x: 100, y: 0 });
    const todoId = s.createCard('todo', { x: 200, y: 0 });
    const boardId = s.createCard('board', { x: 300, y: 0 });
    const h1Id = s.createCard('heading', { x: 400, y: 0 });
    const h2Id = s.createCard('heading', { x: 500, y: 0 });
    const cards = useWorkspaceStore.getState().cards;
    const note = cards[noteId];
    const sketch = cards[sketchId];
    const todo = cards[todoId];
    const board = cards[boardId];
    const h1 = cards[h1Id];
    const h2 = cards[h2Id];

    expect(commonStyleCapabilities([note, sketch])).toMatchObject({ surface: true, transparent: true, heading: false });
    expect(commonStyleCapabilities([note, todo])).toMatchObject({ surface: true, transparent: false, heading: false });
    expect(commonStyleCapabilities([note, board])).toMatchObject({ surface: false, transparent: false, heading: false });
    expect(commonStyleCapabilities([h1, h2])).toMatchObject({ surface: true, transparent: false, heading: true });
  });

  it('copies only compatible visual attributes without copying content, dates, labels, or assets', () => {
    const s = useWorkspaceStore.getState();
    const noteId = s.createCard('note', {
      x: 20, y: 20,
      initialData: {
        html: 'Original note body',
        tint: 'sage',
        topStripColor: 'teal',
        transparent: true,
        labels: [{ id: 'lbl-1', text: 'TagA', color: 'rose' }],
      },
    });
    const todoId = s.createCard('todo', {
      x: 300, y: 20,
      initialData: {
        title: 'Sprint tasks',
        items: [{ id: 't1', text: 'Ship', done: false, dueDate: '2026-12-20' }],
        labels: [{ id: 'lbl-2', text: 'KeepMe', color: 'blue' }],
        lockedPosition: true,
        lockedSize: true,
        width: 280,
      },
    });
    const sketchId = s.createCard('sketch', { x: 600, y: 20 });
    const boardId = s.createCard('board', { x: 900, y: 20 });
    const colorId = s.createCard('color', { x: 1100, y: 20, initialData: { hex: '#336699', name: 'Ocean' } });

    const snapshot = copyStyleFromSelection([noteId]);
    expect(snapshot).toEqual({
      sourceType: 'note',
      tint: 'sage',
      topStripColor: 'teal',
      transparent: true,
    });
    expect(hasCopiedCardStyle()).toBe(true);
    expect(getCopiedCardStyle()).toEqual(snapshot);

    // Incompatible board returns null patch.
    expect(buildCompatibleStylePatch(useWorkspaceStore.getState().cards[boardId], snapshot!)).toBeNull();

    const result = pasteStyleToSelection([todoId, sketchId, boardId, colorId]);
    expect(result?.ok).toBe(true);

    const after = useWorkspaceStore.getState().cards;
    const afterTodo = after[todoId];
    expect(afterTodo.type === 'todo' && afterTodo.title).toBe('Sprint tasks');
    expect(afterTodo.type === 'todo' && afterTodo.items[0].dueDate).toBe('2026-12-20');
    expect(afterTodo.labels).toEqual([{ id: 'lbl-2', text: 'KeepMe', color: 'blue' }]);
    expect(afterTodo.tint).toBe('sage');
    expect(afterTodo.topStripColor).toBe('teal');
    expect(afterTodo.transparent).toBeUndefined();
    expect(afterTodo.width).toBe(280);
    expect(afterTodo.lockedPosition).toBe(true);
    expect(afterTodo.lockedSize).toBe(true);

    expect(after[sketchId]).toMatchObject({ tint: 'sage', topStripColor: 'teal', transparent: true });
    expect(after[boardId].tint).toBeUndefined();
    expect(after[colorId]).toMatchObject({ tint: 'sage', topStripColor: 'teal', hex: '#336699', name: 'Ocean' });
  });

  it('commits 10 mixed cards batch layout and batch style in one undo step each without losing size, labels, lines, or content', async () => {
    const s = useWorkspaceStore.getState();
    const ids = [
      s.createCard('note', { x: 10, y: 10, initialData: { html: 'Note 1', width: 240, labels: [{ id: 'l1', text: 'N', color: 'blue' }] } }),
      s.createCard('todo', { x: 30, y: 20, initialData: { title: 'Todo 2', width: 260, items: [{ id: 'i1', text: 'Item', done: false, dueDate: '2026-12-24' }] } }),
      s.createCard('link', { x: 50, y: 30, initialData: { url: 'https://example.com', title: 'Example', hostname: 'example.com', width: 250 } }),
      s.createCard('image', { x: 70, y: 40, initialData: { caption: 'Photo', width: 300, naturalWidth: 600, naturalHeight: 400 } }),
      s.createCard('table', { x: 90, y: 50, initialData: { headers: ['A', 'B'], rows: [[{ text: '1' }, { text: '2' }]], width: 320 } }),
      s.createCard('column', { x: 110, y: 60, initialData: { title: 'Col 6', width: 280 } }),
      s.createCard('board', { x: 130, y: 70, initialData: { width: 144 } }),
      s.createCard('document', { x: 150, y: 80, initialData: { title: 'Doc 8', body: '# Hello', width: 240, lockedSize: true, minHeight: 160 } }),
      s.createCard('heading', { x: 170, y: 90, initialData: { text: 'Heading 9', level: 2, align: 'left', width: 240 } }),
      s.createCard('color', { x: 190, y: 100, initialData: { hex: '#E11D48', name: 'Rose', width: 180, lockedPosition: true } }),
    ];
    const lineId = s.createLine(ids[0], ids[1]);
    expect(lineId).toBeTruthy();

    const snapshotBeforeLayout = structuredClone(useWorkspaceStore.getState().cards);
    const linesBeforeLayout = structuredClone(useWorkspaceStore.getState().lines);

    const rects: CardRect[] = ids.map((id, idx) => {
      const card = useWorkspaceStore.getState().cards[id];
      return {
        id,
        x: card.x,
        y: card.y,
        width: card.width,
        height: 80 + (idx % 4) * 55,
        lockedPosition: card.lockedPosition,
        lockedSize: card.lockedSize,
      };
    });

    const updates = arrangeCards(rects, 'grid', { gap: 18 });
    expect(updates).toHaveLength(9); // color card is position-locked
    const ops: CardTransactionOp[] = updates.map(u => ({ op: 'update', cardId: u.id, patch: { x: u.x, y: u.y } }));
    const tx = useWorkspaceStore.getState().commitCardTransaction(ops);
    expect(tx.ok).toBe(true);

    // Locked card stayed put; size-locked card moved but kept width & minHeight.
    expect(useWorkspaceStore.getState().cards[ids[9]]).toMatchObject({ x: 190, y: 100 });
    expect(useWorkspaceStore.getState().cards[ids[7]]).toMatchObject({ width: 240, minHeight: 160 });

    // Single undo restores all 10 cards and lines exactly.
    useWorkspaceStore.getState().undo();
    for (const id of ids) {
      expect(useWorkspaceStore.getState().cards[id]).toEqual(snapshotBeforeLayout[id]);
    }
    expect(useWorkspaceStore.getState().lines).toEqual(linesBeforeLayout);

    // Batch style application on all 9 surface-compatible cards + 1 board (skipped) in one undo step.
    const styleTx = applyBatchStyleToSelection(ids, (card: Card) =>
      card.type === 'board' ? null : { tint: 'sky', topStripColor: 'blue' },
    );
    expect(styleTx?.ok).toBe(true);
    expect(useWorkspaceStore.getState().cards[ids[0]]).toMatchObject({ tint: 'sky', topStripColor: 'blue' });
    expect(useWorkspaceStore.getState().cards[ids[6]].tint).toBeUndefined();

    // Backup round-trip preserves applied styles and locks.
    const exported = await useWorkspaceStore.getState().exportBackupJSON();
    expect(JSON.parse(exported).snapshot.cards[ids[0]].tint).toBe('sky');
    expect(JSON.parse(exported).snapshot.cards[ids[9]].lockedPosition).toBe(true);

    // Single undo restores all 10 cards' styles cleanly.
    useWorkspaceStore.getState().undo();
    for (const id of ids) {
      expect(useWorkspaceStore.getState().cards[id]).toEqual(snapshotBeforeLayout[id]);
    }
    expect(useWorkspaceStore.getState().lines).toEqual(linesBeforeLayout);
  });
});

describe('style shortcut guards', () => {
  it('recognizes style copy and paste chords while respecting IME and Alt modifiers', () => {
    const base = { ctrlKey: false, metaKey: false, shiftKey: true, altKey: false, isComposing: false, target: null };
    expect(isStyleCopyChord({ ...base, key: 'C', code: 'KeyC', metaKey: true })).toBe(true);
    expect(isStyleCopyChord({ ...base, key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(isStyleCopyChord({ ...base, key: 'C', code: 'KeyC', metaKey: true, isComposing: true })).toBe(false);
    expect(isStyleCopyChord({ ...base, key: 'C', code: 'KeyC', metaKey: true, keyCode: 229 })).toBe(false);
    expect(isStyleCopyChord({ ...base, key: 'C', code: 'KeyC', metaKey: true, altKey: true })).toBe(false);
    expect(isStyleCopyChord({ ...base, key: 'c', code: 'KeyC', metaKey: true, shiftKey: false })).toBe(false);

    expect(isPlainPasteChord({ ...base, key: 'V', code: 'KeyV', metaKey: true })).toBe(true);
    expect(isPlainPasteChord({ ...base, key: 'v', code: 'KeyV', ctrlKey: true, isComposing: true })).toBe(false);

    markStylePasteHandled();
    expect(consumeStylePasteHandled()).toBe(true);
    expect(consumeStylePasteHandled()).toBe(false);
  });
});
