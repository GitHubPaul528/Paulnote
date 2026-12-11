import { describe, expect, it } from 'vitest';
import { computeMinimapTransform } from '../../src/components/canvas/Minimap';
import { buildBoardTree } from '../../src/components/chrome/BoardTreePopover';
import { screenToWorld, worldToScreen, type Rect } from '../../src/lib/geometry';
import { computeContentBounds } from '../../src/lib/layout';
import { createBoard } from '../../src/store/seed';
import type { Card } from '../../src/types/workspace';

const view: Rect = { x: -200, y: 100, width: 800, height: 600 };
const bounds = computeContentBounds([
  { id: 'left', x: -1200, y: 250, width: 100, height: 80 },
  { id: 'right', x: 400, y: -300, width: 300, height: 900 },
]);

describe('minimap projection', () => {
  it('centers the visible world on an empty board and preserves its aspect ratio', () => {
    const transform = computeMinimapTransform(null, view, 180, 120);
    expect(worldToScreen(200, 400, transform)).toEqual({ x: 90, y: 60 });
    const corner = worldToScreen(view.x, view.y, transform);
    expect(corner.x).toBeGreaterThan(0);
    expect(corner.y).toBeGreaterThan(0);
    expect((90 - corner.x) / (60 - corner.y)).toBeCloseTo(800 / 600);
  });

  it('fits the extremes of multiple cards including the height of a tall column', () => {
    const transform = computeMinimapTransform(bounds, view, 180, 120);
    const first = worldToScreen(-1200, -300, transform);
    const last = worldToScreen(700, 700, transform);
    expect(first.x).toBeCloseTo(6);
    expect(last.x).toBeCloseTo(174);
    expect(first.y).toBeGreaterThan(0);
    expect(last.y).toBeLessThan(120);
    expect(first.y + last.y).toBeCloseTo(120);
  });

  it('keeps both the viewport and the content visible after panning beyond the cards', () => {
    const outside = { ...view, x: 5000, y: -9000 };
    const transform = computeMinimapTransform(bounds, outside, 180, 120);
    for (const [x, y] of [[-1200, 600], [700, -300], [5000, -9000], [5800, -8400]]) {
      const point = worldToScreen(x, y, transform);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(180);
      expect(point.y).toBeLessThanOrEqual(120);
    }
  });

  it('maps a click on an off-center card back to its world center at non-unit canvas zoom', () => {
    const transform = computeMinimapTransform(bounds, view, 180, 120);
    const click = worldToScreen(-1150, 290, transform);
    const target = screenToWorld(click.x, click.y, transform);
    expect(target.x).toBeCloseTo(-1150);
    expect(target.y).toBeCloseTo(290);
    const zoom = 1.5;
    const centered = { x: 600 - target.x * zoom, y: 450 - target.y * zoom, zoom };
    expect(worldToScreen(-1150, 290, centered).x).toBeCloseTo(600);
    expect(worldToScreen(-1150, 290, centered).y).toBeCloseTo(450);
  });
});

describe('board directory', () => {
  const boards = {
    home: createBoard('home', null, 'Home'),
    b: createBoard('b', 'home', 'Project 10'),
    a: createBoard('a', 'home', 'Project 2'),
    nested: createBoard('nested', 'a', 'Nested'),
  };

  it('builds a sorted, multi-level tree from board parents', () => {
    const root = buildBoardTree(boards, {})!;
    expect(root.board.id).toBe('home');
    expect(root.children.map(child => child.board.id)).toEqual(['a', 'b']);
    expect(root.children[0].children.map(child => child.board.id)).toEqual(['nested']);
    expect(root.children[1].children).toEqual([]);
  });

  it('breaks a cycle through Home and excludes unreachable boards', () => {
    const root = buildBoardTree({ ...boards, home: { ...boards.home, parentId: 'nested' },
      loop: createBoard('loop', 'loop', 'Loop'), orphan: createBoard('orphan', 'missing', 'Orphan') }, {})!;
    expect(root.children.map(child => child.board.id)).toEqual(['a', 'b']);
    expect(root.children[0].children[0].children).toEqual([]);
    expect(buildBoardTree({}, {})).toBeNull();
  });

  it('counts board cards, column contents and ordinary cards on their owning board only', () => {
    const base = { boardId: 'home', columnId: null, order: 0, x: 0, y: 0, width: 200, zIndex: 1, createdAt: 0, updatedAt: 0 };
    const cards: Record<string, Card> = {
      col: { ...base, id: 'col', type: 'column', title: 'Column', collapsed: true },
      child: { ...base, id: 'child', type: 'board', columnId: 'col', targetBoardId: 'a' },
      second: { ...base, id: 'second', type: 'board', targetBoardId: 'b' },
      nested: { ...base, id: 'nested', boardId: 'a', type: 'board', targetBoardId: 'nested' },
      note: { ...base, id: 'note', type: 'note', columnId: 'col', html: '' },
    };
    const root = buildBoardTree(boards, cards)!;
    expect(root.count).toBe('2 boards, 2 cards');
    expect(root.children[0].count).toBe('1 board');
    expect(root.children[0].children[0].count).toBe('0 cards');
    expect(buildBoardTree(boards, { ...cards, note: { ...cards.note, columnId: null, boardId: 'a' } })!.children[0].count)
      .toBe('1 board, 1 card');
  });
});
