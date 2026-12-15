import 'fake-indexeddb/auto';
import { expect, it, beforeEach } from 'vitest';
import { catalog, coverURL, prepareBoardScene, exportBoardScene } from '../../src/lib/boardSnapshot';
import { discoverScenes, discoverVerifiedScenes, parseScene } from '../../src/lib/boardScenes';
import { createWorkspaceStore } from '../../src/store/useWorkspaceStore';
import { placeBoardEntry } from '../../src/lib/boardScenePlacement';
import { createSeed } from '../../src/store/seed';
import { readBackupData, replaceWorkspace, putAsset } from '../../src/lib/idb';

const images = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../src/templates/assets/*.jpg', { eager: true, import: 'default', query: '?scene' }),
  ).map(([file, url]) => [file.split('/').pop()!, url]),
);
const find = (id: string) => catalog.scenes.find((s) => s.id === id)!;
let store: ReturnType<typeof createWorkspaceStore>;
beforeEach(async () => {
  await replaceWorkspace(createSeed(), []);
  store = createWorkspaceStore();
  await store.getState().hydrateFromIDB();
});

it('discovers independent files and isolates invalid entries', () => {
  expect(catalog.errors).toEqual([]);
  expect(catalog.scenes).toHaveLength(16);
  expect(new Set(catalog.scenes.map((s) => s.category)).size).toBe(4);
  expect(
    catalog.scenes
      .filter((s) => s.cards.some((c) => c.type === 'column'))
      .map((s) => s.id)
      .sort(),
  ).toEqual(['books', 'movies', 'week']);
  const s = find('writing');
  const note = s.cards.find((card) => card.type === 'note')!;
  const extra = { ...s, id: 'extra', board: { ...s.board, id: 'extra' }, cards: [], sort: -1 };
  const files = { 'writing.json': JSON.stringify(s), 'extra.json': JSON.stringify(extra), 'broken.json': '{' };
  const result = discoverScenes(files, images);
  expect(result.scenes.map((s) => s.id)).toEqual(['extra', 'writing']);
  expect(result.errors[0]).toContain('broken.json');
  expect(
    discoverScenes({ ...files, 'extra.json': JSON.stringify({ ...extra, enabled: false }) }, images).scenes,
  ).toEqual([s]);
  expect(discoverScenes({ 'writing.json': files['writing.json'] }, images).scenes).toEqual([s]);
  for (const patch of [
    { schemaVersion: 2 },
    { assets: { cover: { file: '../writing.jpg', alt: '' } } },
    { assets: {} },
    { cards: [s.cards[0], s.cards[0]] },
    { cards: [{ ...s.cards[0], width: -1 }] },
    { cards: [{ ...note, html: '<img onerror="bad">' }] },
    { cards: [{ ...note, columnId: note.id }] },
    { cards: [{ ...note, type: 'board', targetBoardId: s.id }] },
    { cards: Array(501).fill(s.cards[0]) },
    {
      lines: [
        { id: 'l', boardId: s.id, fromCardId: 'c1', toCardId: 'missing', style: 'straight', endMarker: 'arrow' },
      ],
    },
  ]) {
    expect(() => parseScene(JSON.stringify({ ...s, ...patch }), 'writing.json', images)).toThrow();
  }
  expect(() => parseScene(files['writing.json'], 'writing.json', {})).toThrow(/assets.cover.file/);
});

it('keeps every gallery cover separate from the board image assets', async () => {
  const covers = new Set<string>();
  for (const scene of catalog.scenes) {
    const cover = coverURL(scene);
    expect(cover).toMatch(/^data:image\/jpeg;base64,/);
    covers.add(cover!);
    const files = new Set<string>();
    for (const card of scene.cards) {
      if (card.type !== 'image' || !card.assetId) continue;
      const file = scene.assets[card.assetId].file;
      expect(images[file]).not.toBe(cover);
      files.add(file);
    }
    const plan = await prepareBoardScene(scene, 'copy', 'home');
    expect(plan.assets).toHaveLength(files.size);
  }
  expect(covers.size).toBe(catalog.scenes.length);
});

it('rolls back duplicate asset writes, invalid plans and stale parents without touching history', async () => {
  const plan = await prepareBoardScene(find('kyoto'), 'copy', 'home');
  const state = store.getState();
  expect((await readBackupData()).assets).toEqual([]);
  for (const invalid of [
    { ...plan, assets: [] },
    { ...plan, entry: { ...plan.entry, boardId: 'missing' } },
    { ...plan, cards: [...plan.cards, plan.cards[0]] },
  ]) {
    expect((await state.commitBoardScene(invalid)).ok).toBe(false);
  }
  await putAsset(plan.assets[0]);
  const before = await readBackupData();
  expect((await state.commitBoardScene(plan)).ok).toBe(false);
  expect(await readBackupData()).toEqual(before);
  expect(store.getState()).toBe(state);
  expect(state.canUndo()).toBe(false);
});

it('serializes writes and archives images across nested undo and redo', async () => {
  const state = store.getState();
  const parent = await prepareBoardScene(find('books'), 'copy', 'home');
  const child = await prepareBoardScene(find('kyoto'), 'copy', parent.board.id);
  expect(
    (await Promise.all([state.commitBoardScene(parent), state.commitBoardScene(child)])).map((r) => r.ok),
  ).toEqual([true, true]);
  expect((await state.commitBoardScene(child)).ok).toBe(false);
  expect((await readBackupData()).assets).toHaveLength(1);
  state.undo();
  expect(store.getState().activeBoardId).toBe(parent.board.id);
  await state.exportBackupJSON();
  expect((await readBackupData()).assets).toHaveLength(0);
  state.redo();
  await state.exportBackupJSON();
  expect((await readBackupData()).assets[0].id).toBe(child.assets[0].id);
  expect(store.getState().activeBoardId).toBe(child.board.id);
});

it('round trips a maintenance snapshot with local ids, geometry and line endpoints', async () => {
  const s = structuredClone(find('week'));
  s.lines.push({
    id: 'line',
    boardId: s.id,
    fromCardId: 'c1',
    toCardId: 'c2',
    style: 'straight',
    endMarker: 'arrow',
    createdAt: 0,
    updatedAt: 0,
  });
  const plan = await prepareBoardScene(s, 'copy', 'home');
  expect((await store.getState().commitBoardScene(plan)).ok).toBe(true);
  const { json, resources } = await exportBoardScene(store.getState(), plan.board.id, {
    id: 'sample',
    name: s.name,
    sort: 1,
    category: s.category,
    revision: 2,
  });
  expect(resources).toEqual({});
  expect(json).not.toMatch(/parentId|createdAt|updatedAt|history|trash/);
  expect(json).not.toContain(plan.board.id);
  const copy = await prepareBoardScene(parseScene(json, 'sample.json', {}), 'copy', 'home');
  expect(copy.cards.map((c) => [c.type, c.x, c.y, c.width, c.order])).toEqual(
    plan.cards.map((c) => [c.type, c.x, c.y, c.width, c.order]),
  );
  expect(copy.cards[1].columnId).toBe(copy.cards[0].id);
  expect(copy.lines[0].toCardId).toBe(copy.cards[1].id);
  expect(copy.lines[0].id).not.toBe(plan.lines[0].id);
});

it('exports only referenced image bytes and reopens a renamed revision without changing earlier copies', async () => {
  const s = find('kyoto');
  const plan = await prepareBoardScene(s, 'copy', 'home');
  const state = store.getState();
  expect((await state.commitBoardScene(plan)).ok).toBe(true);
  const { json, resources } = await exportBoardScene(store.getState(), plan.board.id, {
    id: 'travel',
    name: s.name,
    category: s.category,
    revision: 2,
    sort: 1,
  });
  expect(Object.keys(resources)).toEqual(['travel-image1.jpg']);
  expect(json).not.toContain(plan.assets[0].id);
  const urls = { 'travel-image1.jpg': images['kyoto.jpg'] };
  const next = parseScene(json, 'travel.json', urls);
  next.board.title = '新版';
  const copy = await prepareBoardScene(next, 'copy', 'home', urls);
  expect(copy.assets[0].id).not.toBe(plan.assets[0].id);
  expect(copy.board.title).toBe('新版');
  expect(store.getState().boards[plan.board.id].title).toBe(s.board.title);
  expect(await resources['travel-image1.jpg'].arrayBuffer()).toEqual(await copy.assets[0].blob.arrayBuffer());
});

it.each(['c1', 'item1', 'line0', 'image1'])(
  'reserves the board id %s across all exported entities',
  async (id) => {
    const scene = structuredClone(find('kyoto'));
    const column = find('week').cards[0];
    scene.cards.push({ ...column, boardId: scene.id, id: 'group' });
    const todo = scene.cards.find((c) => c.type === 'todo')!;
    todo.columnId = 'group';
    todo.order = 0;
    const photo = scene.cards.find((c) => c.type === 'image')!;
    photo.labels = [{ id: 'label', text: '图', color: 'blue' }];
    photo.annotations = [{ id: 'stroke', color: 'blue', width: 2, points: [{ x: 0, y: 0 }] }];
    scene.lines.push({
      id: 'link',
      boardId: scene.id,
      fromCardId: photo.id,
      toCardId: todo.id,
      style: 'straight',
      endMarker: 'arrow',
      createdAt: 0,
      updatedAt: 0,
    });
    const plan = await prepareBoardScene(scene, 'copy', 'home');
    expect((await store.getState().commitBoardScene(plan)).ok).toBe(true);
    const metadata = { id, name: 'test', category: scene.category, revision: 1, sort: 1 };
    const dump = () => exportBoardScene(store.getState(), plan.board.id, metadata);
    const { json, resources } = await dump();
    expect((await dump()).json).toBe(json);
    expect(json).not.toMatch(/parentId|createdAt|updatedAt|history|trash|home/);
    const identifiers = (cards: typeof plan.cards) =>
      cards.flatMap((c) => [
        c.id,
        ...(c.labels ?? []).map((l) => l.id),
        ...(c.type === 'todo' ? c.items : c.type === 'image' ? (c.annotations ?? []) : []).map((v) => v.id),
      ]);
    for (const old of [
      plan.board.id,
      plan.entry.id,
      plan.lines[0].id,
      plan.assets[0].id,
      ...identifiers(plan.cards),
    ]) {
      expect(json).not.toContain(old);
    }
    const files = Object.keys(resources);
    expect(files).toHaveLength(1);
    const bytes = new Uint8Array(await resources[files[0]].arrayBuffer());
    const urls = {
      [files[0]]: 'data:image/jpeg;base64,' + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')),
    };
    const parsed = parseScene(json, id + '.json', urls);
    const local = [id, parsed.lines[0].id, ...Object.keys(parsed.assets), ...identifiers(parsed.cards)];
    expect(new Set(local).size).toBe(local.length);
    const copy = await prepareBoardScene(parsed, 'copy', 'home', urls);
    const task = copy.cards.find((c) => c.type === 'todo')!;
    const image = copy.cards.find((c) => c.type === 'image')!;
    expect(task.columnId).toBe(copy.cards.find((c) => c.type === 'column')!.id);
    expect(task.items.map((t) => t.text)).toEqual(todo.items.map((t) => t.text));
    expect(copy.lines[0]).toMatchObject({ fromCardId: image.id, toCardId: task.id });
    expect(image.assetId).toBe(copy.assets[0].id);
    expect(image.labels?.[0].text).toBe('图');
    expect(image.annotations?.[0].points).toEqual(photo.annotations[0].points);
    expect((await store.getState().commitBoardScene(copy)).ok).toBe(true);
  },
);

it('checks every reference to shared JPEG bytes and keeps healthy templates available', async () => {
  const original = find('kyoto');
  const card = original.cards.find((c) => c.type === 'image')!;
  const other = {
    ...original,
    id: 'other',
    board: { ...original.board, id: 'other' },
    cards: [
      { ...card, boardId: 'other' },
      { ...card, boardId: 'other', id: 'extra', naturalHeight: 1 },
    ],
  };
  let decodes = 0;
  const result = await discoverVerifiedScenes(
    {
      'kyoto.json': JSON.stringify(original),
      'other.json': JSON.stringify(other),
      'bad.json': '{',
      'large.json': ' '.repeat(2000001),
    },
    images,
    async () => {
      decodes++;
      return { width: card.naturalWidth, height: card.naturalHeight };
    },
  );
  expect(decodes).toBe(2); // One gallery cover and one shared board photo.
  expect(result.scenes).toEqual([original]);
  expect(result.errors.join('\n')).toMatch(/other\.json.*kyoto\.jpg.*cards\.1\.naturalWidth\/naturalHeight/);
  expect(result.errors.join('\n')).toContain('bad.json');
  expect(result.errors.join('\n')).toContain('large.json Error: JSON 超出容量');
});

it('uses measured columns and continues the free board stack at 119% zoom', async () => {
  const s = store.getState();
  const viewport = { x: 111, y: -93, zoom: 1.19 };
  s.setViewport('home', viewport);
  const first = s.createCard('board', { x: -54, y: 126 });
  const column = s.createCard('column', { x: 154, y: 90, initialData: { width: 300 } });
  const oldCards = store.getState().cards;
  const measure = () => ({
    width: 700, height: 850, sizes: new Map([
      [first, { width: 144, height: 128 }], [column, { width: 300, height: 750 }],
    ]),
  });
  for (const mode of ['copy', 'structure'] as const) {
    const plan = await prepareBoardScene(find('books'), mode, 'home');
    s.navigateToBoard('home');
    expect((await s.commitBoardScene(plan, measure)).ok).toBe(true);
    const now = store.getState();
    expect(now.cards[plan.entry.id]).toMatchObject({ x: -54, y: mode === 'copy' ? 306 : 486, width: 144 });
    expect(now.boards.home.viewport).toEqual(viewport);
    expect(now.cards[column]).toEqual(oldCards[column]);
    expect(now.cards[first]).toEqual(oldCards[first]);
    expect(now.boards[plan.board.id].viewport).toEqual(plan.board.viewport);
  }
});

it('extends a packed parent only as needed, and restores its viewport with undo and redo', async () => {
  const s = store.getState();
  const blocker = s.createCard('note', { x: -200, y: -120, initialData: { width: 1000 } });
  const sizes = new Map([[blocker, { width: 1000, height: 1200 }]]);
  const plan = await prepareBoardScene(find('books'), 'structure', 'home');
  const view = store.getState().boards.home.viewport;
  const result = await s.commitBoardScene(plan, () => ({ width: 680, height: 600, sizes }));
  expect(result.ok).toBe(true);
  const { x, y } = store.getState().cards[plan.entry.id];
  const moved = store.getState().boards.home.viewport;
  expect(x).toBeGreaterThanOrEqual(818);
  expect(x + moved.x + 144).toBeLessThanOrEqual(680 - 24);
  expect(y + moved.y).toBeGreaterThanOrEqual(60);
  expect(moved.zoom).toBe(view.zoom);
  expect(moved.y).toBe(view.y);
  s.undo();
  expect(store.getState().boards.home.viewport).toEqual(view);
  expect(store.getState().cards[plan.entry.id]).toBeUndefined();
  s.redo();
  expect(store.getState().boards.home.viewport).toEqual(moved);
  expect(store.getState().cards[plan.entry.id]).toMatchObject({ x, y });
});

it('never uses the template preview as a measurement or commits against a changed parent', async () => {
  const s = store.getState();
  const plan = await prepareBoardScene(find('week'), 'structure', 'home');
  const child = s.createCard('board', {});
  const tile = store.getState().cards[child];
  if (tile.type !== 'board') throw Error('missing child');
  s.navigateToBoard(tile.targetBoardId);
  const before = store.getState();
  let called = false;
  const result = await s.commitBoardScene(plan, () => {
    called = true;
    return { width: 800, height: 600, sizes: new Map() };
  });
  expect(called).toBe(false);
  expect(result.ok).toBe(false);
  expect(store.getState().boards).toBe(before.boards);
  expect(store.getState().cards).toBe(before.cards);
});

it('uses actual height below the first row and leaves the minimap clear', () => {
  const s = store.getState();
  const column = s.createCard('column', { x: 0, y: 0, initialData: { width: 330 } });
  const note = s.createCard('note', { x: 350, y: 0, initialData: { width: 500 } });
  const siblings = Object.values(store.getState().cards);
  const sizes = new Map([[column, { width: 330, height: 650 }], [note, { width: 500, height: 340 }]]);
  const view = { x: 0, y: 0, zoom: 1 };
  const canvas = { width: 640, height: 620, sizes };
  const open = placeBoardEntry(view, siblings, canvas);
  expect(open.x).toBeGreaterThanOrEqual(348);
  expect(open.y).toBeGreaterThanOrEqual(358);
  expect(open.viewport).toBe(view);
  const packed = placeBoardEntry(view, siblings, { ...canvas, map: { x: 440, y: 462 } });
  expect(packed.x).toBeGreaterThanOrEqual(348);
  expect(packed.y).toBeGreaterThanOrEqual(358);
  expect(packed.y + packed.viewport.y + 150).toBeLessThan(462);
  expect(packed.viewport.zoom).toBe(1);
});

it('packs across the available width before wrapping at fractional zoom', () => {
  const s = store.getState();
  const view = { x: -140, y: 75, zoom: 0.8 };
  const canvas = { width: 520, height: 600, sizes: new Map() };
  const entries = Array.from({ length: 4 }, () => {
    const slot = placeBoardEntry(view, Object.values(store.getState().cards), canvas);
    s.createCard('board', { x: slot.x, y: slot.y });
    return slot;
  });
  const [first, second, third, fourth] = entries;
  expect([second.x, third.x]).toEqual([first.x + 180, first.x + 360]);
  expect([second.y, third.y]).toEqual([first.y, first.y]);
  expect(fourth.x).toBe(first.x);
  expect(fourth.y).toBe(first.y + 180);
  expect(fourth.viewport).toBe(view);
});
