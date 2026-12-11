import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import type { PaulnoteBackupFile } from '../../src/types/workspace';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import { createSeed } from '../../src/store/seed';
import { importBackupJSON } from '../../src/lib/backup';
import { getAsset, getAssetObjectURL, putAsset, replaceWorkspace } from '../../src/lib/idb';

function file(): PaulnoteBackupFile {
  return { app: 'paulnote', schemaVersion: 1, exportedAt: 10, snapshot: createSeed(), assets: [] };
}

it('seeds the empty database once and preserves a renamed Home on reload', async () => {
  const store = createWorkspaceStore();
  await store.getState().hydrateFromIDB();
  expect(store.getState().boards.home.title).toBe('Home');
  store.getState().updateBoard('home', { title: '工作台' });
  await store.getState().exportBackupJSON();
  const reopened = createWorkspaceStore();
  await reopened.getState().hydrateFromIDB();
  expect(reopened.getState().boards.home.title).toBe('工作台');
});

it('round-trips nested entities and a multi-chunk binary image through a full replacement', async () => {
  const s = createWorkspaceStore().getState();
  await s.hydrateFromIDB();
  const board = s.createCard('board', {});
  const col = s.createCard('column', {});
  const bytes = Uint8Array.from({ length: 80001 }, (_, i) => i % 256);
  await putAsset({ id: 'binary', blob: new Blob([bytes]), mimeType: 'image/png', width: 20, height: 40, createdAt: 1 });
  await putAsset({ id: 'staged', blob: new Blob(['draft']), mimeType: 'image/png', width: 1, height: 1, createdAt: 2 });
  const image = s.createCard('image', { columnId: col, initialData: { assetId: 'binary' } });
  s.createLine(image, board);
  const json = await s.exportBackupJSON();
  const exported: PaulnoteBackupFile = JSON.parse(json);
  expect(exported.assets.map(asset => asset.id)).toEqual(['binary', 'staged']);
  expect(exported.assets[0].dataUrl).toBe('data:image/png;base64,' + btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')));
  await replaceWorkspace(createSeed(), []);
  expect(await getAsset('binary')).toBeUndefined();
  const reopened = createWorkspaceStore();
  await reopened.getState().hydrateFromIDB();
  reopened.getState().createCard('note', { initialData: { html: 'pending save' } });
  expect(await reopened.getState().importBackupJSON(json)).toEqual({ ok: true });
  expect(reopened.getState().canUndo()).toBe(false);
  const back = JSON.parse(await reopened.getState().exportBackupJSON());
  expect(back.snapshot).toEqual(exported.snapshot);
  expect(back.assets).toEqual(exported.assets);
  expect(new Uint8Array(await (await getAsset('binary'))!.blob.arrayBuffer())).toEqual(bytes);
  expect(await getAssetObjectURL('binary')).toBeTruthy();
});

it.each([
  ['{', 'INVALID_JSON'],
  ['null', 'INVALID_JSON'],
  [JSON.stringify({ ...file(), schemaVersion: 2 }), 'UNSUPPORTED_SCHEMA'],
  [JSON.stringify({ ...file(), snapshot: { ...createSeed(), schemaVersion: 2 } }), 'UNSUPPORTED_SCHEMA'],
  [JSON.stringify({ ...file(), snapshot: { ...createSeed(), boards: {} } }), 'MISSING_ROOT_BOARD'],
  [JSON.stringify({ ...file(), assets: 'invalid' }), 'INVALID_JSON'],
])('reports the validation error %#', (json, error) => {
  expect(importBackupJSON(json)).toEqual({ ok: false, error });
});

it('rejects malformed entities, cycles, missing assets and invalid binary data before replacing anything', async () => {
  const store = createWorkspaceStore();
  const s = store.getState();
  await s.hydrateFromIDB();
  await s.importBackupJSON(JSON.stringify(file()));
  const col = s.createCard('column', {});
  const board = s.createCard('board', { columnId: col });
  const card = store.getState().cards[board];
  if (card.type !== 'board') throw new Error();
  const child = card.targetBoardId;
  await putAsset({ id: 'pic', width: 1, height: 1, mimeType: 'image/png', blob: new Blob(['bytes']), createdAt: 1 });
  const image = s.createCard('image', { initialData: { assetId: 'pic' } });
  const line = s.createLine(image, board)!;
  const original = await s.exportBackupJSON();
  const corrupt: Array<(backup: PaulnoteBackupFile) => void> = [
    b => { b.snapshot.cards[col].columnId = col; },
    b => { b.snapshot.lines[line].toCardId = image; },
    b => { b.snapshot.cards[board].columnId = null; b.snapshot.cards[board].boardId = child; b.snapshot.boards[child].parentId = child; },
    b => { b.snapshot.boards.home.viewport.zoom = 0; },
    b => { b.snapshot.cards[col].id = 'different'; },
    b => { b.assets = []; },
    b => { b.assets.push(b.assets[0]); },
    b => { b.assets[0].dataUrl = 'data:image/png;base64,%%'; },
  ];
  for (const mutate of corrupt) {
    const damaged = JSON.parse(original);
    mutate(damaged);
    expect(await s.importBackupJSON(JSON.stringify(damaged))).toEqual({ ok: false, error: 'INVALID_JSON' });
  }
  const after = JSON.parse(await s.exportBackupJSON());
  expect(after.snapshot).toEqual(JSON.parse(original).snapshot);
  expect(after.assets).toEqual(JSON.parse(original).assets);
});

it('rolls back the snapshot and asset store together if replacement fails', async () => {
  const original = createSeed();
  original.boards.home.title = 'Keep me';
  const asset = { id: 'keep', width: 1, height: 1, mimeType: 'image/png', createdAt: 1, blob: new Blob(['original']) };
  await replaceWorkspace(original, [asset]);
  const duplicate = { ...asset, id: 'duplicate' };
  await expect(replaceWorkspace(createSeed(), [duplicate, duplicate])).rejects.toThrow();
  const reopened = createWorkspaceStore();
  await reopened.getState().hydrateFromIDB();
  expect(reopened.getState().boards.home.title).toBe('Keep me');
  expect(await (await getAsset('keep'))!.blob.text()).toBe('original');
  expect(await getAsset('duplicate')).toBeUndefined();
});
