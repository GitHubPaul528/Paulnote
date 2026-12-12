import { putAsset } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';

export async function seedWorkspace() {
  const s = useWorkspaceStore.getState();
  // Replace the first-launch showcase in this test's isolated browser context.
  const empty = await s.importBackupJSON(JSON.stringify({
    app: 'paulnote', schemaVersion: 1, exportedAt: 1, snapshot: createSeed(), assets: [],
  }));
  if (!empty.ok) throw new Error('Could not initialize test workspace: ' + empty.error);
  const left = s.createCard('column', { x: 25, y: 85, initialData: { title: 'Reading' } });
  const right = s.createCard('column', { x: 400, y: 85, initialData: { title: 'Fieldwork' } });
  const note = s.createCard('note', { columnId: left, initialData: { html: '<p>Bird <strong>migration</strong></p>' } });
  const link = s.createCard('link', { columnId: right, initialData: { title: 'Atlas', url: location.origin + '/atlas', faviconUrl: 'data:,' } });
  const line = s.createLine(note, link);
  const todo = s.createCard('todo', { x: 800, y: 60, initialData: { title: 'Supplies', items: [{ id: 't1', text: 'Binoculars', done: true }] } });
  const table = s.createCard('table', { x: 800, y: 210, initialData: { headers: ['Station'], rows: [[{ text: 'Observatory' }]] } });
  const board = s.createCard('board', { x: 60, y: 400 });
  const portal = useWorkspaceStore.getState().cards[board];
  if (portal.type !== 'board') throw new Error('Missing board');
  const nested = portal.targetBoardId;
  s.updateBoard(nested, { title: 'Expedition' });
  const folder = s.createCard('column', { boardId: nested, x: 2100, initialData: { collapsed: true, title: 'Winter' } });
  const hidden = s.createCard('note', { boardId: nested, columnId: folder, initialData: { html: '<p>Alpine <strong>swifts</strong></p>' } });
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 64;
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(Error('PNG failed'))));
  await putAsset({ id: 'photo', blob, mimeType: blob.type, width: 96, height: 64, createdAt: 1 });
  const image = s.createCard('image', { x: 460, y: 400, initialData: { assetId: 'photo', caption: 'Wetlands', naturalWidth: 96, naturalHeight: 64, width: 160 } });
  return { left, right, note, link, line, todo, table, board, nested, hidden, folder, image };
}

export const selectedCards = () => useWorkspaceStore.getState().selectedCardIds;
export const exportBackup = () => useWorkspaceStore.getState().exportBackupJSON();

// Resolve through Vite's current module graph, including after hot updates.
export { useWorkspaceStore, putAsset };
export { getCopiedCards } from '../../src/lib/cardClipboard';
