import { describe, expect, it } from 'vitest';
import { edgePanDelta } from '../../src/hooks/useCardDrag';
import { computeSnapPosition, findBoardDropTarget, findColumnDropTarget, isOverTrashZone, type BoardDropRect, type ColumnDropRect } from '../../src/lib/dnd';

const column: ColumnDropRect = {
  columnId: 'ideas', rect: { x: 100, y: 50, width: 160, height: 270 }, collapsed: false,
  children: [
    { id: 'a', rect: { x: 112, y: 98, width: 136, height: 40 } },
    { id: 'b', rect: { x: 112, y: 146, width: 136, height: 80 } },
    { id: 'c', rect: { x: 112, y: 234, width: 136, height: 48 } },
  ],
};

describe('column insertion in client coordinates', () => {
  it.each([[60, 0], [117, 0], [118, 1], [185, 1], [186, 2], [258, 3], [320, 3]])(
    'at y=%i inserts into slot %i', (y, index) => {
      expect(findColumnDropTarget(145, y, 'note', 'new', [column])).toEqual({ columnId: 'ideas', insertIndex: index });
    });

  it('ignores the moving child when reordering in either direction', () => {
    expect(findColumnDropTarget(145, 285, 'board', 'a', [column])?.insertIndex).toBe(2);
    expect(findColumnDropTarget(145, 110, 'board', 'c', [column])?.insertIndex).toBe(0);
    expect(findColumnDropTarget(145, 180, 'board', 'b', [column])?.insertIndex).toBe(1);
  });

  it('accepts the first child in an empty column', () => {
    expect(findColumnDropTarget(145, 100, 'image', 'i', [{ ...column, children: [] }])?.insertIndex).toBe(0);
  });

  it('picks the frontmost column and ignores hidden slots in a collapsed column', () => {
    const front = { ...column, columnId: 'front' };
    expect(findColumnDropTarget(145, 100, 'table', 't', [front, column])?.columnId).toBe('front');
    expect(findColumnDropTarget(145, 100, 'todo', 't', [{ ...front, collapsed: true }, column])).toBeNull();
  });

  it('rejects columns and positions outside the target', () => {
    expect(findColumnDropTarget(145, 100, 'column', 'other', [column])).toBeNull();
    expect(findColumnDropTarget(99, 100, 'link', 'l', [column])).toBeNull();
    expect(findColumnDropTarget(145, 321, 'link', 'l', [column])).toBeNull();
  });
});

describe('trash zone', () => {
  it('includes the boundary and ignores missing, hidden or missed zones', () => {
    expect(isOverTrashZone(100, 50, column.rect)).toBe(true);
    expect(isOverTrashZone(260, 320, column.rect)).toBe(true);
    expect(isOverTrashZone(261, 320, column.rect)).toBe(false);
    expect(isOverTrashZone(100, 50, { ...column.rect, width: 0 })).toBe(false);
    expect(isOverTrashZone(100, 50, null)).toBe(false);
  });
});

describe('free-card alignment', () => {
  it('finds the closest top and left guides independently', () => {
    const guides = [{ x: 12, y: 150 }, { x: 24, y: -16 }, { x: 20, y: -11 }];
    expect(computeSnapPosition(18, -10, guides)).toEqual({ x: 20, y: -11 });
  });

  it('includes the threshold and preserves unsnapped coordinates', () => {
    expect(computeSnapPosition(94, 86, [{ x: 100, y: 100 }])).toEqual({ x: 100, y: 86 });
    expect(computeSnapPosition(94, 86, [{ x: 100, y: 100 }], 3)).toEqual({ x: 94, y: 86 });
    expect(computeSnapPosition(94, 86, [])).toEqual({ x: 94, y: 86 });
  });
});

describe('drag edge auto-pan', () => {
  const box = { left: 100, right: 900, top: 60, bottom: 660 };

  it('stays still inside the safe interior and whenever hovering trash', () => {
    expect(edgePanDelta({ x: 500, y: 360 }, box, false)).toEqual({ x: 0, y: 0 });
    expect(edgePanDelta({ x: 50, y: 650 }, box, true)).toEqual({ x: 0, y: 0 });
  });

  it('pans away from the edge when dragging near or beyond all four sides', () => {
    expect(edgePanDelta({ x: 80, y: 360 }, box, false)).toEqual({ x: 18, y: 0 });
    expect(edgePanDelta({ x: 920, y: 360 }, box, false)).toEqual({ x: -18, y: 0 });
    expect(edgePanDelta({ x: 500, y: 20 }, box, false)).toEqual({ x: 0, y: 18 });
    expect(edgePanDelta({ x: 500, y: 700 }, box, false)).toEqual({ x: 0, y: -18 });
    const gentle = edgePanDelta({ x: 130, y: 360 }, box, false);
    expect(gentle.x).toBeGreaterThan(0);
    expect(gentle.x).toBeLessThan(18);
  });
});

describe('board drop target hit-testing', () => {
  const boards: BoardDropRect[] = [
    { cardId: 'b-front', targetBoardId: 'board-front', rect: { x: 200, y: 100, width: 144, height: 112 } },
    { cardId: 'b-back', targetBoardId: 'board-back', rect: { x: 240, y: 120, width: 144, height: 112 } },
  ];

  it('picks the frontmost eligible board under the pointer', () => {
    expect(findBoardDropTarget(260, 140, ['note-1'], boards)).toEqual({
      cardId: 'b-front',
      targetBoardId: 'board-front',
    });
  });

  it('skips boards being dragged or blocked by ancestry rules', () => {
    expect(findBoardDropTarget(260, 140, ['b-front'], boards)).toEqual({
      cardId: 'b-back',
      targetBoardId: 'board-back',
    });
    expect(findBoardDropTarget(260, 140, ['note-1'], boards, new Set(['board-front']))).toEqual({
      cardId: 'b-back',
      targetBoardId: 'board-back',
    });
  });

  it('returns null outside board bounds', () => {
    expect(findBoardDropTarget(199, 140, ['note-1'], boards)).toBeNull();
    expect(findBoardDropTarget(260, 233, ['note-1'], boards)).toBeNull();
  });
});
