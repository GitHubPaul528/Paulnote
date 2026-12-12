import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url, ids;
const canvas = '[data-canvas-root]';
const panel = '[data-unsorted-panel]';
const pill = 'button[data-canvas-overlay]';
const preview = '[data-unsorted-placement-preview]';
const card = id => `[data-card-id="${id}"]`;
const item = id => `${panel} li:has(${card(id)})`;
const handle = id => `${item(id)} [aria-label="拖动到画布"]`;

beforeAll(async () => {
  url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  chrome = await openChrome();
}, 30000);
afterAll(async () => {
  try { await chrome?.close(); } finally { await server?.close(); }
}, 30000);
beforeEach(async () => {
  page = await chrome.page(url);
  await expect.poll(() => exists(canvas), { timeout: 10000 }).toBe(true);
  // Evaluate native imports in the browser realm where the app owns its store and IndexedDB.
  await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m => { window.placementStore = m.useWorkspaceStore })");
  const clean = await page.evaluate("import('/src/store/seed.ts').then(m => window.placementStore.getState().importBackupJSON(JSON.stringify({ app: 'paulnote', schemaVersion: 1, exportedAt: 1, snapshot: m.createSeed(), assets: [] })))");
  expect(clean.ok).toBe(true);
  const seeded = await page.evaluate("import('/tests/e2e/fixture.ts').then(m => m.seedWorkspace())");
  ids = await page.evaluate(ids => {
    const state = window.placementStore.getState();
    for (const id of [ids.image, ids.note, ids.link]) {
      state.updateCard(id, { boardId: 'unsorted', columnId: null });
    }
    const first = state.createCard('note', { columnId: ids.right, initialData: { html: 'First' } });
    const last = state.createCard('note', { columnId: ids.right, initialData: { html: 'Last' } });
    return { ...ids, first, last };
  }, seeded);
  await click(pill);
  await expect.poll(() => exists(panel)).toBe(true);
}, 20000);
afterEach(async () => { await page?.close(); });

const exists = selector => page.evaluate(selector => !!document.querySelector(selector), selector);
const click = selector => page.evaluate(selector => document.querySelector(selector).click(), selector);
const rect = selector => page.evaluate(selector => document.querySelector(selector).getBoundingClientRect().toJSON(), selector);
const readCard = id => page.evaluate(id => window.placementStore.getState().cards[id], id);
const backup = () => page.evaluate(async () => JSON.parse(await window.placementStore.getState().exportBackupJSON()));
const selection = () => page.evaluate(() => window.placementStore.getState().selectedCardIds);
const members = columnId => page.evaluate(columnId =>
  Array.from(document.querySelectorAll(`[data-column-id="${columnId}"] [data-column-child]`), el => el.dataset.columnChild), columnId);

function center(box) {
  return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
}

async function mouse(type, position, clickCount = 1) {
  const params = type === 'mouseMoved' ? { buttons: 1 } : { button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount };
  await page.command('Input.dispatchMouseEvent', { type, ...position, ...params });
}

async function key(key, modifiers = 0) {
  const params = { key, modifiers, windowsVirtualKeyCode: { Enter: 13, Escape: 27, z: 90 }[key] };
  await page.command('Input.dispatchKeyEvent', key === 'Enter'
    ? { ...params, type: 'keyDown', text: '\r' } : { ...params, type: 'rawKeyDown' });
  await page.command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}

async function startDrag(id, destination) {
  const selector = handle(id);
  await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'nearest' }), selector);
  const from = center(await rect(selector));
  await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
  await mouse('mousePressed', from);
  await mouse('mouseMoved', destination);
}

async function place(id, destination) {
  await startDrag(id, destination);
  await mouse('mouseReleased', destination);
}

it.each([0.5, 1.5])('places notes, links and images on the panned %sx canvas at the snapped pointer location', async zoom => {
  const viewport = { x: -63, y: 47, zoom };
  await page.evaluate(view => window.placementStore.getState().setViewport('home', view), viewport);
  const box = await rect(canvas);
  const original = await backup();
  for (const [index, id] of [ids.note, ids.link, ids.image].entries()) {
    const local = { x: 143 + index * 221, y: 738 - index * 19 };
    const destination = { x: box.left + local.x, y: box.top + local.y };
    const x = Math.round((local.x - viewport.x) / zoom / 18) * 18;
    const y = Math.round((local.y - viewport.y) / zoom / 18) * 18;
    await place(id, destination);
    await expect.poll(() => readCard(id)).toMatchObject({ id, boardId: 'home', columnId: null, x, y });
    const rendered = await rect(`${canvas} ${card(id)}`);
    expect(rendered.left).toBeCloseTo(box.left + viewport.x + x * zoom, 1);
    expect(rendered.top).toBeCloseTo(box.top + viewport.y + y * zoom, 1);
    await key('z', 2);
    await expect.poll(() => readCard(id)).toEqual(original.snapshot.cards[id]);
    await key('z', 10);
    await expect.poll(() => readCard(id)).toMatchObject({ boardId: 'home', x, y });
  }
  expect((await backup()).assets).toEqual(original.assets);
});

it('shows the insertion line between siblings and restores exact order and PNG bytes across undo, redo and reload', async () => {
  const original = await backup();
  const first = await rect(card(ids.first));
  const last = await rect(card(ids.last));
  const gap = { x: center(last).x, y: Math.round((first.bottom + last.top) / 2) };
  await startDrag(ids.image, gap);
  await expect.poll(() => exists(preview)).toBe(true);
  const line = await rect(preview);
  expect(line.top).toBeGreaterThanOrEqual(first.bottom - 2);
  expect(line.bottom).toBeLessThanOrEqual(last.top + 2);
  expect(line.width).toBeGreaterThan(40);
  expect(await readCard(ids.image)).toEqual(original.snapshot.cards[ids.image]);
  await mouse('mouseReleased', gap);
  const order = [ids.first, ids.image, ids.last];
  await expect.poll(() => members(ids.right)).toEqual(order);
  const moved = await backup();
  expect(moved.snapshot.cards[ids.image]).toMatchObject({ id: ids.image, assetId: 'photo', order: 1, boardId: 'home', columnId: ids.right });
  expect(moved.assets).toEqual(original.assets);
  await key('z', 2);
  const entities = ({ boards, cards, lines, trash }) => ({ boards, cards, lines, trash });
  expect(entities((await backup()).snapshot)).toEqual(entities(original.snapshot));
  await key('z', 10);
  expect(entities((await backup()).snapshot)).toEqual(entities(moved.snapshot));
  const beforeReload = await page.evaluate(() => performance.timeOrigin);
  await page.command('Page.reload');
  await expect.poll(() => page.evaluate(() => performance.timeOrigin)).toBeGreaterThan(beforeReload);
  await expect.poll(() => members(ids.right)).toEqual(order);
  await expect.poll(() => page.evaluate(id =>
    document.querySelector(`[data-card-id="${id}"] img`)?.naturalWidth, ids.image)).toBe(96);
});

it('inserts into an empty column, places beside a folded column, and rejects nested columns', async () => {
  const drawerColumn = await page.evaluate(() => window.placementStore.getState().createCard('column', { boardId: 'unsorted' }));
  const empty = center(await rect(card(ids.left)));
  const before = await readCard(drawerColumn);
  await place(drawerColumn, empty);
  expect(await readCard(drawerColumn)).toEqual(before);
  await place(ids.note, empty);
  await expect.poll(() => members(ids.left)).toEqual([ids.note]);
  await click(card(ids.right) + ' [aria-label="折叠分栏"]');
  const folded = center(await rect(card(ids.right)));
  await place(ids.link, folded);
  await expect.poll(() => readCard(ids.link)).toMatchObject({ boardId: 'home', columnId: null });
  expect((await readCard(ids.right)).collapsed).toBe(true);
});

it('leaves workspace, selected cards and trash untouched after Escape, capture loss, outside release, overlay or trash drop', async () => {
  await page.evaluate(id => window.placementStore.getState().selectCards([id]), ids.todo);
  const before = await backup();
  const valid = { x: 350, y: 784 };
  for (const mode of ['Escape', 'capture loss', 'outside', 'overlay', 'trash']) {
    const destination = mode === 'trash' ? center(await rect('[data-trash-zone]'))
      : mode === 'overlay' ? center(await rect(pill)) : mode === 'outside' ? { x: 570, y: 8 } : valid;
    if (mode === 'capture loss') {
      await page.command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
      await page.evaluate(() => window.addEventListener('gotpointercapture', e => {
        window.capturedPointerId = e.pointerId;
      }, { once: true }));
      const touch = (type, point) => page.command('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
      await touch('touchStart', center(await rect(handle(ids.note))));
      await touch('touchMove', destination);
      await expect.poll(() => exists(preview)).toBe(true);
      await page.evaluate(selector => {
        const el = document.querySelector(selector);
        if (!el.hasPointerCapture(window.capturedPointerId)) throw Error('Missing pointer capture');
        el.releasePointerCapture(window.capturedPointerId);
      }, handle(ids.note));
      await touch('touchMove', { x: destination.x + 5, y: destination.y });
      await expect.poll(() => exists(preview)).toBe(false);
      await touch('touchEnd');
      await page.command('Emulation.setTouchEmulationEnabled', { enabled: false });
    } else {
      await startDrag(ids.note, destination);
      if (mode === 'Escape') {
        await expect.poll(() => exists(preview)).toBe(true);
        await key('Escape');
        await expect.poll(() => exists(preview)).toBe(false);
      }
      await mouse('mouseReleased', destination);
    }
    expect((await backup()).snapshot, mode).toEqual(before.snapshot);
    expect(await selection(), mode).toEqual([ids.todo]);
  }
});

it('uses the same inbox in nested boards and rejects moving a portal into itself or its descendant', async () => {
  const child = await page.evaluate(id => window.placementStore.getState().createCard('board', { boardId: id }), ids.nested);
  const descendant = (await readCard(child)).targetBoardId;
  await page.evaluate(id => window.placementStore.getState().updateCard(id, { boardId: 'unsorted' }), ids.board);
  for (const [portal, boardId] of [[ids.board, ids.nested], [child, descendant]]) {
    await page.evaluate(selector => document.querySelector(selector).focus(), card(portal));
    await key('Enter');
    await expect.poll(() => page.evaluate(() => window.placementStore.getState().activeBoardId)).toBe(boardId);
    expect(await exists(handle(ids.image))).toBe(true);
    const before = await backup();
    await place(ids.board, { x: 370, y: 620 });
    expect((await backup()).snapshot).toEqual(before.snapshot);
  }
  await place(ids.image, { x: 370, y: 620 });
  expect(await readCard(ids.image)).toMatchObject({ boardId: descendant, columnId: null });
  // The existing keyboard action still places a different card at the current viewport center.
  const quick = item(ids.note) + ' [aria-label="移至当前看板"]';
  await page.evaluate(s => document.querySelector(s).focus(), quick);
  await key('Enter');
  const box = await rect(canvas);
  const note = await readCard(ids.note);
  expect(note).toMatchObject({ boardId: descendant, columnId: null,
    x: Math.round((Math.round(box.width / 2 / 18) * 18 - note.width / 2) / 18) * 18,
    y: Math.round(box.height / 2 / 18) * 18 });
});

it('search reveals and scrolls to the selected child of a folded inbox column', async () => {
  const target = await page.evaluate(() => {
    const state = window.placementStore.getState();
    const columnId = state.createCard('column', { boardId: 'unsorted', initialData: { collapsed: true } });
    for (let i = 0; i < 30; i++) state.createCard('note', { boardId: 'unsorted', columnId });
    const id = state.createCard('note', { boardId: 'unsorted', columnId, initialData: { html: 'Needle in the inbox' } });
    return { columnId, id };
  });
  await click(pill);
  expect(await exists(panel)).toBe(false);
  await click('header [aria-label="搜索"]');
  await expect.poll(() => page.evaluate(() => document.activeElement?.type)).toBe('search');
  await page.command('Input.insertText', { text: 'Needle in the inbox' });
  await key('Enter');
  await expect.poll(selection).toEqual([target.id]);
  expect((await readCard(target.columnId)).collapsed).toBe(false);
  await expect.poll(() => page.evaluate(id => {
    const box = document.querySelector(`[data-unsorted-panel] [data-card-id="${id}"]`)?.getBoundingClientRect();
    const top = document.querySelector('[data-unsorted-panel] header')?.getBoundingClientRect().bottom;
    return box && box.top >= top && box.bottom <= innerHeight;
  }, target.id)).toBe(true);
});

it('keeps drawer editing, links, double-click creation, file drop and canvas-to-drawer drag available', async () => {
  async function doubleClick(position) {
    for (const count of [1, 2]) {
      await mouse('mousePressed', position, count);
      await mouse('mouseReleased', position, count);
    }
  }
  const drawer = await rect(panel);
  const noteCount = () => page.evaluate(() => document.querySelectorAll('[data-unsorted-panel] [data-card-type=note]').length);
  expect(await noteCount()).toBe(1);
  await doubleClick({ x: drawer.left + 40, y: drawer.bottom - 40 });
  await expect.poll(noteCount).toBe(2);
  await doubleClick(center(await rect(card(ids.note) + ' [aria-label="笔记"]')));
  await expect.poll(() => exists(card(ids.note) + ' [contenteditable=true]')).toBe(true);
  await page.command('Input.insertText', { text: 'Drawer edit' });
  await key('Escape');
  expect((await readCard(ids.note)).html).toContain('Drawer edit');

  const link = center(await rect(card(ids.link) + ' a[href]'));
  // Observe the real anchor click without opening an unrelated browser tab.
  await page.evaluate(id => {
    const anchor = document.querySelector(`[data-card-id="${id}"] a[href]`);
    anchor.addEventListener('click', event => { window.clickedInboxLink = anchor.href; event.preventDefault(); }, { once: true });
  }, ids.link);
  await mouse('mousePressed', link);
  await mouse('mouseReleased', link);
  expect(await page.evaluate(() => window.clickedInboxLink)).toEqual((await readCard(ids.link)).url);

  await page.evaluate(async () => {
    const dataTransfer = new DataTransfer();
    const png = await new Promise(resolve => document.createElement('canvas').toBlob(resolve, 'image/png'));
    dataTransfer.items.add(new File([png], 'drawer.png', { type: 'image/png' }));
    document.querySelector('[data-unsorted-panel]').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-unsorted-panel] [data-card-type=image]').length)).toBe(2);

  const from = await rect(card(ids.todo));
  const to = { x: drawer.left + 30, y: drawer.bottom - 80 };
  await mouse('mousePressed', { x: center(from).x, y: from.top + 3 });
  await mouse('mouseMoved', to);
  await mouse('mouseReleased', to);
  await expect.poll(() => readCard(ids.todo)).toMatchObject({ boardId: 'unsorted', columnId: null });
});
