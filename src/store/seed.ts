import type { Board, WorkspaceSnapshot } from '../types/workspace';

export function createBoard(id: string, parentId: string | null, title: string): Board {
  const now = Date.now();
  return { id, parentId, title, icon: 'folder', iconColor: 'slate', viewport: { x: 0, y: 0, zoom: 1 }, createdAt: now, updatedAt: now };
}

export function createSeed(): WorkspaceSnapshot {
  return { schemaVersion: 1, boards: { home: createBoard('home', null, 'Home') }, cards: {}, lines: {}, updatedAt: Date.now() };
}
