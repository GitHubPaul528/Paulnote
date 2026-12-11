import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { getAsset, putAsset, replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';

let store: ReturnType<typeof createWorkspaceStore>;
const state = () => store.getState();
function target(id: string) {
  const card = state().cards[id];
  if (card.type !== 'board') throw new Error('Expected a board card');
  return card.targetBoardId;
}

beforeEach(async () => {
  await replaceWorkspace(createSeed(), []);
  store = createWorkspaceStore();
  await state().hydrateFromIDB();
});
afterEach(async () => {
  await state().exportBackupJSON();
});

it('soft-deletes cards into a newest-first recycle bin and undoes the move', () => {
  const s = state();
  const first = s.createCard('note', { initialData: { html: '先删的笔记' } });
  const second = s.createCard('todo', { initialData: { title: '稍后处理' } });
  const third = s.createCard('note', { initialData: { html: '一起走' } });
  s.moveCardsToTrash([first, first, 'missing']);
  s.moveCardsToTrash([second, third]);
  expect(state().cards[first]).toBeUndefined();
  expect(state().cards[second]).toBeUndefined();
  expect(state().cards[third]).toBeUndefined();
  expect(state().trash.map(entry => entry.summary)).toEqual(['稍后处理 等 2 项', '先删的笔记']);
  expect(state().trash[0]).toMatchObject({ originBoardId: 'home', originBoardTitle: 'Home', rootCardIds: [second, third] });
  expect(state().selectedCardIds).toEqual([]);
  s.undo();
  expect(state().cards[second]).toMatchObject({ title: '稍后处理' });
  expect(state().cards[third]).toMatchObject({ html: '一起走' });
  expect(state().trash).toHaveLength(1);
  s.moveCardsToTrash([]);
  expect(state().trash).toHaveLength(1);
});

it('restores a card onto its original board', () => {
  const s = state();
  const boardCard = s.createCard('board', {});
  const boardId = target(boardCard);
  s.updateBoard(boardId, { title: '古典音乐' });
  s.navigateToBoard(boardId);
  const note = s.createCard('note', { x: 40, y: 18, initialData: { html: '旋律草稿' } });
  s.moveCardsToTrash([note]);
  const entry = state().trash[0];
  expect(entry).toMatchObject({ originBoardId: boardId, originBoardTitle: '古典音乐', summary: '旋律草稿' });
  s.navigateToBoard('home');
  s.restoreFromTrash(entry.id);
  expect(state().trash).toEqual([]);
  expect(state().cards[note]).toMatchObject({ boardId, columnId: null, html: '旋律草稿' });
  s.restoreFromTrash(entry.id);
  expect(state().cards[note].boardId).toBe(boardId);
});

it('restores onto the active board when the origin board has been deleted', () => {
  const s = state();
  const boardCard = s.createCard('board', {});
  const boardId = target(boardCard);
  const column = s.createCard('column', { boardId });
  const note = s.createCard('note', { boardId, columnId: column, initialData: { html: '离开原处' } });
  s.moveCardsToTrash([note]);
  const entryId = state().trash[0].id;
  s.navigateToBoard('home');
  s.deleteCards([boardCard]);
  expect(state().boards[boardId]).toBeUndefined();
  s.restoreFromTrash(entryId);
  expect(state().cards[note]).toMatchObject({ boardId: 'home', columnId: null, html: '离开原处' });
  expect(state().trash).toEqual([]);
});

it('restores a nested board together with its image asset', async () => {
  const s = state();
  const root = s.createCard('board', {});
  const parent = target(root);
  const nestedCard = s.createCard('board', { boardId: parent });
  const nested = target(nestedCard);
  const note = s.createCard('note', { boardId: parent, initialData: { html: '旁注' } });
  await putAsset({ id: 'shot', mimeType: 'image/png', blob: new Blob(['pixels']), width: 4, height: 4, createdAt: 1 });
  const image = s.createCard('image', {
    boardId: nested,
    initialData: { assetId: 'shot', caption: '草图', naturalWidth: 4, naturalHeight: 4 },
  });
  s.createLine(nestedCard, note);
  s.moveCardsToTrash([root]);
  expect(state().boards[parent]).toBeUndefined();
  expect(state().boards[nested]).toBeUndefined();
  expect(state().cards[image]).toBeUndefined();
  expect(state().trash[0].cards[image]).toMatchObject({ assetId: 'shot', boardId: nested });
  await s.exportBackupJSON();
  expect(await (await getAsset('shot'))!.blob.text()).toBe('pixels');

  s.restoreFromTrash(state().trash[0].id);
  expect(state().trash).toEqual([]);
  expect(state().boards[parent]).toMatchObject({ parentId: 'home' });
  expect(state().boards[nested]).toMatchObject({ parentId: parent });
  expect(state().cards[root]).toMatchObject({ boardId: 'home', type: 'board' });
  expect(state().cards[nestedCard]).toMatchObject({ boardId: parent, type: 'board' });
  expect(state().cards[image]).toMatchObject({ boardId: nested, assetId: 'shot', caption: '草图' });
  expect(state().cards[note].boardId).toBe(parent);
  expect(Object.values(state().lines)).toHaveLength(1);
  await s.exportBackupJSON();
  expect(await (await getAsset('shot'))!.blob.text()).toBe('pixels');
});

it('permanently deletes one trash entry and keeps a shared image asset', async () => {
  const s = state();
  const bytes = { mimeType: 'image/png', blob: new Blob(['gone']), width: 2, height: 2, createdAt: 1 };
  await putAsset({ ...bytes, id: 'private' });
  await putAsset({ ...bytes, blob: new Blob(['kept']), id: 'shared' });
  const doomed = s.createCard('image', { initialData: { assetId: 'private', naturalWidth: 2, naturalHeight: 2 } });
  const sharedTrash = s.createCard('image', { initialData: { assetId: 'shared', caption: '共享', naturalWidth: 2, naturalHeight: 2 } });
  const sharedLive = s.createCard('image', { initialData: { assetId: 'shared', naturalWidth: 2, naturalHeight: 2 } });
  const note = s.createCard('note', { initialData: { html: '留下' } });
  s.moveCardsToTrash([doomed]);
  s.moveCardsToTrash([sharedTrash]);
  s.moveCardsToTrash([note]);
  const doomedId = state().trash.find(entry => entry.rootCardIds.includes(doomed))!.id;
  s.permanentlyDeleteTrash(doomedId);
  s.permanentlyDeleteTrash(doomedId);
  expect(state().trash.map(entry => entry.summary)).toEqual(['留下', '共享']);
  expect(state().cards[sharedLive]).toMatchObject({ assetId: 'shared' });
  await s.exportBackupJSON();
  expect(await getAsset('private')).toBeUndefined();
  expect(await (await getAsset('shared'))!.blob.text()).toBe('kept');
});

it('empties the recycle bin without touching live cards', async () => {
  const s = state();
  const live = s.createCard('note', { initialData: { html: '还在' } });
  const gone = s.createCard('link', { initialData: { url: 'example.com' } });
  s.moveCardsToTrash([gone]);
  s.emptyTrash();
  expect(state().trash).toEqual([]);
  expect(state().cards[live]).toMatchObject({ html: '还在' });
  expect(state().cards[gone]).toBeUndefined();
  s.emptyTrash();
  expect(state().trash).toEqual([]);
  await s.exportBackupJSON();
});
