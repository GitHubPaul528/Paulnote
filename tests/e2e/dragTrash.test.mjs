import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let chrome, server, url, page, ids;
const rail = '[data-trash-zone]';
const drawer = 'dialog[open][aria-label="回收站"]';
const card = id => '[data-card-id="' + id + '"]';

beforeAll(async () => {
  url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  chrome = await openChrome();
});
afterAll(async () => {
  try { await chrome?.close(); } finally { await server?.close(); }
}, 30_000);

async function connect() {
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 10_000 }).toBe(true);
  await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m => { window.workspace = m.useWorkspaceStore; })");
}
beforeEach(async () => {
  page = await chrome.page(url);
  await page.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await connect();
  await page.evaluate(`import('/src/store/seed.ts').then(async ({ createSeed }) => {
    const result = await window.workspace.getState().importBackupJSON(JSON.stringify({
      app: 'paulnote', schemaVersion: 1, exportedAt: 1, snapshot: createSeed(), assets: [],
    }));
    if (!result.ok) throw Error(result.error);
  })`);
  ids = await page.evaluate("import('/tests/e2e/fixture.ts').then(m => m.seedWorkspace())");
  await page.evaluate(({ board, image, left, todo, table }) => {
    const state = window.workspace.getState();
    state.moveCardToColumn(image, left, 1);
    state.moveCardToColumn(board, left, 2);
    if (!state.createLine(todo, table)) throw Error('Could not connect the two selected cards');
  }, ids);
  // Let Chrome paint the seeded card positions before native pointer capture.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
});
afterEach(async () => { await page?.close(); });

const snapshot = () => page.evaluate(() => {
  const { cards, boards, lines, trash } = window.workspace.getState();
  return { cards, boards, lines, trash };
});
const waitForSave = () => expect.poll(() => page.evaluate(() => window.workspace.getState().saveStatus)).toBe('saved');
const mouse = (type, point, options) => page.command('Input.dispatchMouseEvent', { type, ...point, ...options });
const press = (point, modifiers = 0) => mouse('mousePressed', point, { button: 'left', buttons: 1, modifiers, clickCount: 1 });
const release = (point, modifiers = 0) => mouse('mouseReleased', point, { button: 'left', modifiers, clickCount: 1 });
const moveHeld = point => mouse('mouseMoved', point, { buttons: 1 });

async function point(selector, offsetY, label) {
  return page.evaluate((selector, offsetY, label) => {
    const element = [...document.querySelectorAll(selector)].find(el => !label || el.textContent.startsWith(label));
    if (!element) throw Error('Missing ' + selector + ' ' + (label ?? ''));
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + (offsetY ?? rect.height / 2) };
  }, selector, offsetY, label);
}
async function click(point, modifiers = 0) {
  await press(point, modifiers);
  await release(point, modifiers);
}
async function key(key, windowsVirtualKeyCode) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.command('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode });
  }
}
async function observeRelease() {
  await page.evaluate(() => {
    let moves = 0;
    window.addEventListener('pointerdown', event => {
      window.captureOwner = () => event.isTrusted && event.target.hasPointerCapture(event.pointerId)
        ? event.target.closest('[data-card-id]')?.dataset.cardId : null;
    }, { once: true, capture: true });
    const count = event => { if (event.buttons === 1) moves++; };
    window.addEventListener('pointermove', count, true);
    window.addEventListener('pointerup', event => {
      window.removeEventListener('pointermove', count, true);
      window.lastDrop = {
        trusted: event.isTrusted, moves,
        marked: [...document.querySelectorAll('[data-dragging="true"]')].map(node => node.dataset.cardId).sort(),
      };
    }, { capture: true, once: true });
  });
}
async function waitForDragFrame(id) {
  // Wait for the drag preview and its paint before asserting or releasing.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
  const marked = card(id) + '[data-dragging="true"]';
  await expect.poll(() => page.evaluate(selector => !!document.querySelector(selector), marked)).toBe(true);
}

async function checkRecovery(before, roots, removed) {
  const after = await snapshot();
  expect(Object.keys(after.cards).sort()).toEqual(Object.keys(before.cards).filter(id => !removed.includes(id)).sort());
  expect(after.trash).toHaveLength(1);
  const [entry] = after.trash;
  expect([...entry.rootCardIds].sort()).toEqual([...roots].sort());
  expect(Object.keys(entry.cards).sort()).toEqual([...removed].sort());
  for (const id of removed) expect(entry.cards[id]).toEqual(before.cards[id]);
  const removedBoards = removed.filter(id => before.cards[id].type === 'board').map(id => before.cards[id].targetBoardId);
  expect(Object.keys(entry.boards).sort()).toEqual(removedBoards.sort());
  expect(Object.keys(after.boards).sort()).toEqual(Object.keys(before.boards).filter(id => !removedBoards.includes(id)).sort());
  const removedLines = Object.values(before.lines).filter(line => removed.includes(line.fromCardId) || removed.includes(line.toCardId));
  expect(Object.values(entry.lines)).toEqual(removedLines);
  for (const line of removedLines) expect(after.lines[line.id]).toBeUndefined();

  // Let the normal debounced save finish without flushing it through export.
  await waitForSave();
  await page.command('Page.reload');
  await expect.poll(() => page.evaluate(() => !window.workspace && !!document.querySelector('[data-canvas-root]')), { timeout: 10_000 }).toBe(true);
  await connect();
  expect(await snapshot()).toEqual(after);
  await click(await point(rail));
  const restoreAction = () => point(drawer + ' button', null, '还原');
  await expect.poll(async () => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent, await restoreAction())).toBe('还原');
  await click(await restoreAction());
  await waitForSave();
  const restored = await snapshot();
  expect(restored.trash).toEqual([]);
  expect(restored.boards).toEqual(before.boards);
  expect(restored.lines).toEqual(before.lines);
  expect(Object.keys(restored.cards).sort()).toEqual(Object.keys(before.cards).sort());
  for (const [id, { updatedAt, ...card }] of Object.entries(before.cards)) {
    expect(restored.cards[id]).toMatchObject(card);
  }
}

it('trashes both selected linked cards in one painted drag and restores their IDs and line after reload', async () => {
  const first = await point(card(ids.todo), 3);
  const second = await point(card(ids.table), 3);
  await click(first);
  await click(second, 8);
  expect(await page.evaluate(() => window.workspace.getState().selectedCardIds)).toEqual([ids.todo, ids.table]);
  const before = await snapshot();
  const end = await point(rail);
  // Move back from the second card before pressing, as in the Escape drag case.
  await mouse('mouseMoved', first);
  await observeRelease();
  await press(first);
  expect(await page.evaluate(() => window.captureOwner())).toBe(ids.todo);
  await moveHeld(end);
  await waitForDragFrame(ids.todo);
  await release(end);
  expect(await page.evaluate(() => window.lastDrop)).toEqual({
    trusted: true, moves: 1, marked: [ids.todo, ids.table].sort(),
  });
  await checkRecovery(before, [ids.todo, ids.table], [ids.todo, ids.table]);
});

it('restores a column, its image and nested board after a captured release with no intervening move or painted drag', async () => {
  const imageBytes = () => page.evaluate("import('/src/lib/idb.ts').then(async db => Array.from(new Uint8Array(await (await db.getAsset('photo')).blob.arrayBuffer())))");
  const originalPNG = await imageBytes();
  expect(originalPNG.slice(0, 8)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

  await click(await point(card(ids.image), 2));
  const start = await point(card(ids.left) + ' header', 4);
  const end = await point(rail);
  const before = await snapshot();
  await observeRelease();
  await press(start, 8);
  expect(await page.evaluate(() => window.captureOwner())).toBe(ids.left);
  expect(await page.evaluate(() => window.workspace.getState().selectedCardIds)).toEqual([ids.image, ids.left]);
  await release(end, 8);
  expect(await page.evaluate(() => window.lastDrop)).toEqual({ trusted: true, moves: 0, marked: [] });
  await checkRecovery(before, [ids.left], [ids.left, ids.note, ids.image, ids.board, ids.folder, ids.hidden]);
  expect(await imageBytes()).toEqual(originalPNG);
  await expect.poll(() => page.evaluate(selector => document.querySelector(selector)?.naturalWidth,
    card(ids.left) + ' ' + card(ids.image) + ' img')).toBe(96);
});

it.each(['keyboard', 'context menu', 'rail button'])('restores the card after deletion from the %s', async method => {
  const start = await point(card(ids.todo), 3);
  const before = await snapshot();
  if (method === 'context menu') {
    await mouse('mousePressed', start, { button: 'right', buttons: 2, clickCount: 1 });
    await mouse('mouseReleased', start, { button: 'right', clickCount: 1 });
    await click(await point('[role=menuitem]', null, '删除'));
  } else {
    await click(start);
    if (method === 'keyboard') await key('Delete', 46);
    else await click(await point(rail));
  }
  await checkRecovery(before, [ids.todo], [ids.todo]);
});

it.each(['Escape', 'pointercancel'])('cancels an active drag over the trash via %s', async method => {
  const start = await point(card(ids.left) + ' header', 4);
  const end = await point(rail);
  const before = await snapshot();
  if (method === 'Escape') {
    await mouse('mouseMoved', start);
    await press(start);
    await moveHeld(end);
  } else {
    await page.command('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await page.command('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] });
  }
  await waitForDragFrame(ids.left);
  if (method === 'Escape') {
    await key('Escape', 27);
    await release(end);
  } else {
    await page.evaluate(() => window.addEventListener('pointercancel', event => {
      window.touchCancelled = event.isTrusted && event.pointerType === 'touch';
    }, { once: true }));
    await page.command('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    expect(await page.evaluate(() => window.touchCancelled)).toBe(true);
  }
  expect(await page.evaluate(() => !!document.querySelector('[data-dragging="true"]'))).toBe(false);
  expect(await snapshot()).toEqual(before);
});
