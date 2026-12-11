import { afterEach, describe, expect, it, vi } from 'vitest';
import { boardAncestry } from '../../src/components/chrome/TopBar';
import { canvasActions, canvasPoint, fittedViewport, zoomPresets } from '../../src/hooks/useCanvasViewport';
import { pastedURL } from '../../src/hooks/useExternalDrop';
import { workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';
import { screenToWorld } from '../../src/lib/geometry';
import { createBoard } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';

const keyboard = { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, isComposing: false, target: null };
afterEach(() => vi.restoreAllMocks());

describe('workspace shortcuts', () => {
  it.each(['input', 'textarea', '[role="textbox"]', '[contenteditable]'])('protects %s and its descendants', selector => {
    const target = Object.assign(new EventTarget(), {
      closest: (selectors: string) => selectors.split(', ').includes(selector) ? { getAttribute: () => 'true' } : null,
    });
    for (const key of ['z', 'k', 'y', 'a', 'Delete', 'Backspace', ' ']) {
      expect(workspaceShortcut({ ...keyboard, key, ctrlKey: key.length === 1 && key !== ' ', target })).toBeUndefined();
    }
    expect(workspaceShortcut({ ...keyboard, key: 'Escape', target })).toBe('clear');
    expect(workspaceShortcut({ ...keyboard, key: 'd', metaKey: true, ctrlKey: false, target })).toBeUndefined();
    const cardTarget = Object.assign(new EventTarget(), {
      closest: (selectors: string) => selectors === '[data-card-id]' || selectors.split(', ').includes(selector)
        ? { getAttribute: () => 'true' } : null,
    });
    expect(workspaceShortcut({ ...keyboard, key: 'd', metaKey: true, ctrlKey: false, target: cardTarget })).toBe('duplicate');
    expect(workspaceShortcut({ ...keyboard, key: 'd', ctrlKey: true, target: cardTarget })).toBe('duplicate');
  });
  it('preserves IME composition and maps platform shortcuts', () => {
    expect(workspaceShortcut(keyboard)).toBe('undo');
    expect(workspaceShortcut({ ...keyboard, key: 'Z', metaKey: true, ctrlKey: false, shiftKey: true })).toBe('redo');
    expect(workspaceShortcut({ ...keyboard, key: 'y' })).toBe('redo');
    expect(workspaceShortcut({ ...keyboard, key: 'k' })).toBe('search');
    expect(workspaceShortcut({ ...keyboard, key: 'a' })).toBe('selectAll');
    expect(workspaceShortcut({ ...keyboard, key: 'A', metaKey: true, ctrlKey: false })).toBe('selectAll');
    expect(workspaceShortcut({ ...keyboard, key: 'a', shiftKey: true })).toBeUndefined();
    expect(workspaceShortcut({ ...keyboard, isComposing: true })).toBeUndefined();
    expect(workspaceShortcut({ ...keyboard, key: 'Backspace', ctrlKey: false })).toBe('delete');
    expect(workspaceShortcut({ ...keyboard, key: ' ', code: 'Space', ctrlKey: false })).toBe('pan');
  });
});

describe('viewport controls', () => {
  it('anchors presets and clamped zoom to the viewport center after a pan', () => {
    let board = createBoard('home', null, 'Home');
    board.viewport = { x: -110, y: 25, zoom: 0.8 };
    const state = useWorkspaceStore.getState();
    vi.spyOn(useWorkspaceStore, 'getState').mockImplementation(() => ({
      ...state, boards: { home: board }, setViewport: (_, viewport) => { board = { ...board, viewport }; },
    }));
    const root = { clientWidth: 800, clientHeight: 480, getBoundingClientRect: () => ({ left: 68, top: 88 }) } as HTMLDivElement;
    const actions = canvasActions({ current: root });
    const center = actions.getViewportCenterWorld();
    expect(canvasPoint(root, 468, 328)).toEqual(center);
    expect(zoomPresets).toEqual([0.25, 0.5, 0.75, 1, 1.5]);
    for (const zoom of [0.01, ...zoomPresets, 3]) {
      actions.setZoom(zoom);
      expect(board.viewport.zoom).toBe(Math.max(0.2, Math.min(2, zoom)));
      expect(actions.getViewportCenterWorld()).toEqual(center);
    }
    actions.resetZoom();
    actions.zoomIn();
    expect(board.viewport.zoom).toBe(1.25);
    actions.zoomOut();
    expect(board.viewport.zoom).toBe(1);
  });
  it('fits negative world bounds to the available area with padding', () => {
    const view = fittedViewport({ x: -300, y: 80, width: 800, height: 200 }, 464, 450);
    expect(view.zoom).toBe(0.5);
    expect(screenToWorld(232, 225, view)).toEqual({ x: 100, y: 180 });
    expect(fittedViewport({ x: 8, y: 5, width: 0, height: 0 }, 500, 300).zoom).toBe(2);
  });
});

it('derives full breadcrumb ancestry from parent ids', () => {
  const boards = { home: createBoard('home', null, 'Home'), b: createBoard('b', 'home', 'Travel'), c: createBoard('c', 'b', 'Maps') };
  expect(boardAncestry(boards, 'c').map(b => b.title)).toEqual(['Home', 'Travel', 'Maps']);
  expect(boardAncestry(boards, 'unknown')).toEqual([]);
});

it('only accepts a single complete HTTP(S) address from the clipboard', () => {
  expect(pastedURL(' https://example.com/旅程 ')).toBe('https://example.com/旅程');
  expect(pastedURL('http://localhost:4000/a?b=c')).toBe('http://localhost:4000/a?b=c');
  for (const invalid of ['example.com', 'file:///tmp/test', 'https://', 'two words', 'https://a.test\nhttps://b.test']) {
    expect(pastedURL(invalid)).toBeNull();
  }
});
