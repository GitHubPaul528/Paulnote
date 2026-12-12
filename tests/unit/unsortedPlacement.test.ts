import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { ColumnDropRect } from '../../src/lib/dnd';
import { commitUnsortedPlacement, resolveUnsortedPlacement } from '../../src/lib/unsortedPlacement';
import { createBoard } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { BoardCard, Card, ColumnCard, ImageCard, NoteCard } from '../../src/types/workspace';

const base = {
  boardId: 'unsorted', columnId: null, x: 10, y: 50, width: 240,
  order: 0, zIndex: 1, createdAt: 1, updatedAt: 1,
};
const note: NoteCard = { ...base, id: 'note', type: 'note', html: '摘录' };
const image: ImageCard = { ...base, type: 'image', id: 'photo', caption: '参考图', assetId: 'photo-blob',
  naturalWidth: 120, naturalHeight: 80 };
const portal: BoardCard = { ...base, type: 'board', id: 'portal', targetBoardId: 'child' };
const column: ColumnCard = { ...base, type: 'column', id: 'column', boardId: 'child', title: '资料', collapsed: false };
const hit: ColumnDropRect = {
  columnId: column.id, collapsed: false, rect: { x: 200, y: 80, width: 240, height: 350 },
  children: [
    { id: 'first', rect: { x: 210, y: 120, width: 220, height: 40 } },
    { id: 'last', rect: { x: 210, y: 170, width: 220, height: 90 } },
  ],
};

function fixture(zoom = 1, extraCards: Card[] = []) {
  const child = createBoard('child', 'unsorted', '目标');
  child.viewport = { x: -39, y: 53, zoom };
  const first = { ...note, boardId: 'child', columnId: column.id, id: 'first' };
  const last = { ...first, id: 'last', order: 1 };
  const cards = Object.fromEntries([note, image, portal, column, first, last, ...extraCards].map(card => [card.id, card]));
  return {
    state: { activeBoardId: 'child', cards, boards: {
      home: createBoard('home', null, '首页'), child,
      grandchild: createBoard('grandchild', 'child', '下级'),
    } },
    cardId: note.id, client: { x: 282, y: 180 },
    canvasRect: { x: 66, y: 44, width: 620, height: 400 }, hitColumn: null,
  };
}

describe('drawer placement on the visible canvas', () => {
  it.each([[0.5, 504, 162], [1.5, 162, 54]])('snaps at zoom %s after removing canvas and pan offsets', (zoom, x, y) => {
    expect(resolveUnsortedPlacement(fixture(zoom))).toEqual({ kind: 'canvas', boardId: 'child', x, y });
  });

  it('uses the exact world coordinates when grid snapping is bypassed', () => {
    expect(resolveUnsortedPlacement({ ...fixture(0.5), bypassSnap: true }))
      .toEqual({ kind: 'canvas', boardId: 'child', x: 510, y: 166 });
  });

  it('inserts between the visible children, or at zero in an empty column', () => {
    const args = { ...fixture(1.5), cardId: image.id };
    expect(resolveUnsortedPlacement({ ...args, hitColumn: hit }))
      .toEqual({ kind: 'column', boardId: 'child', columnId: column.id, insertIndex: 1 });
    expect(resolveUnsortedPlacement({ ...args, hitColumn: { ...hit, children: [] } }))
      .toEqual({ kind: 'column', boardId: 'child', columnId: column.id, insertIndex: 0 });
  });

  it('places a card on the canvas over a collapsed column, and refuses to nest any column', () => {
    const sourceColumn: ColumnCard = { ...column, id: 'source', boardId: 'unsorted' };
    const args = fixture(1, [sourceColumn, { ...column, collapsed: true }]);
    const collapsedHit = { ...hit, collapsed: true };
    expect(resolveUnsortedPlacement({ ...args, hitColumn: collapsedHit })).toEqual(resolveUnsortedPlacement(args));
    expect(resolveUnsortedPlacement({ ...args, cardId: sourceColumn.id, hitColumn: collapsedHit })).toBeNull();
    expect(resolveUnsortedPlacement({ ...fixture(1, [sourceColumn]), cardId: sourceColumn.id, hitColumn: hit })).toBeNull();
  });

  it('rejects canvas misses, stale sources and column hits belonging to another board', () => {
    const args = fixture();
    expect(resolveUnsortedPlacement({ ...args, client: { x: 65, y: 100 } })).toBeNull();
    expect(resolveUnsortedPlacement({ ...args, client: { x: 100, y: 444 } })).toBeNull();
    expect(resolveUnsortedPlacement({ ...args, cardId: column.id })).toBeNull();
    expect(resolveUnsortedPlacement({ ...args, cardId: 'deleted' })).toBeNull();
    expect(resolveUnsortedPlacement({ ...args, state: { ...args.state, activeBoardId: 'home' }, hitColumn: hit })).toBeNull();
  });

  it.each(['child', 'grandchild'])('rejects a board and any containing column over %s', activeBoardId => {
    const args = fixture();
    expect(resolveUnsortedPlacement({ ...args, state: { ...args.state, activeBoardId }, cardId: portal.id })).toBeNull();
    const inboxColumn: ColumnCard = { ...column, id: 'source', boardId: 'unsorted' };
    const nested = fixture(1, [inboxColumn, { ...portal, columnId: inboxColumn.id }]);
    expect(resolveUnsortedPlacement({ ...nested, state: { ...nested.state, activeBoardId }, cardId: inboxColumn.id })).toBeNull();
    expect(resolveUnsortedPlacement({ ...nested, cardId: portal.id })).toBeNull();
    expect(resolveUnsortedPlacement({ ...nested, state: { ...nested.state, activeBoardId: 'home' }, cardId: inboxColumn.id }))
      .toMatchObject({ kind: 'canvas', boardId: 'home' });
  });
});

describe('atomic placement in the workspace store', () => {
  const read = useWorkspaceStore.getState;

  it('inserts the same attachment as the second item, then undoes and redoes the complete move', () => {
    const args = fixture();
    useWorkspaceStore.setState({ ...args.state, hydrated: true, selectedCardIds: ['last'] });
    const before = read().cards;
    const slot = resolveUnsortedPlacement({ ...args, cardId: image.id, hitColumn: hit });
    if (!slot) throw new Error('Expected an insertion slot');
    expect(commitUnsortedPlacement(image.id, slot)).toBe(true);
    const after = read().cards;
    expect(after[image.id]).toMatchObject({ id: image.id, boardId: 'child', columnId: column.id, order: 1, assetId: 'photo-blob' });
    expect(after.last.order).toBe(2);
    expect(read().selectedCardIds).toEqual([image.id]);
    read().undo();
    expect(read().cards).toEqual(before);
    read().redo();
    expect(read().cards).toEqual(after);
  });

  it('leaves a selected card and all entities unchanged when the store rejects a cycle', () => {
    const args = fixture();
    useWorkspaceStore.setState({ ...args.state, hydrated: true, selectedCardIds: [note.id] });
    expect(commitUnsortedPlacement(portal.id, { kind: 'canvas', boardId: 'child', x: 18, y: 0 })).toBe(false);
    expect(read().cards).toBe(args.state.cards);
    expect(read().selectedCardIds).toEqual([note.id]);
  });

  it('moves a whole drawer column with its attachment and nested board in a single undo step', () => {
    const source: ColumnCard = { ...column, id: 'source', boardId: 'unsorted' };
    const args = fixture(1, [source, { ...image, columnId: source.id }, { ...portal, columnId: source.id, order: 1 }]);
    useWorkspaceStore.setState({ ...args.state, activeBoardId: 'home', hydrated: true });
    const destination = resolveUnsortedPlacement({ ...args, state: read(), cardId: source.id });
    if (!destination) throw new Error('Expected a canvas placement');
    expect(commitUnsortedPlacement(source.id, destination)).toBe(true);
    expect(read().cards[image.id]).toMatchObject({ boardId: 'home', columnId: source.id, assetId: image.assetId, order: 0 });
    expect(read().cards[portal.id]).toMatchObject({ boardId: 'home', columnId: source.id, order: 1 });
    expect(read().boards.child.parentId).toBe('home');
    read().undo();
    expect(read().cards).toEqual(args.state.cards);
    expect(read().boards).toEqual(args.state.boards);
  });

  it('discards a stale target after navigation and raises a canvas drop above its siblings', () => {
    const args = fixture();
    useWorkspaceStore.setState({ ...args.state, hydrated: true, selectedCardIds: ['last'] });
    const canvas = resolveUnsortedPlacement(args);
    if (!canvas) throw new Error('Expected a canvas placement');
    read().navigateToBoard('home');
    expect(commitUnsortedPlacement(note.id, canvas)).toBe(false);
    expect(read().cards).toBe(args.state.cards);
    read().navigateToBoard('child');
    expect(commitUnsortedPlacement(note.id, canvas)).toBe(true);
    expect(read().cards[note.id]).toMatchObject({ x: 252, y: 90, zIndex: 2, boardId: 'child', columnId: null });
    read().undo();
    expect(read().cards).toEqual(args.state.cards);
  });
});
