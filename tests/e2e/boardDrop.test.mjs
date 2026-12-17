import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let chrome, server, url, page;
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

async function waitFrames() {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
}

const mouse = (type, point, options) => page.command('Input.dispatchMouseEvent', { type, ...point, ...options });
const press = (point, modifiers = 0) => mouse('mousePressed', point, { button: 'left', buttons: 1, modifiers, clickCount: 1 });
const release = (point, modifiers = 0) => mouse('mouseReleased', point, { button: 'left', modifiers, clickCount: 1 });
const moveHeld = point => mouse('mouseMoved', point, { buttons: 1 });

async function centerOf(selector) {
  return page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) throw Error('Missing element: ' + sel);
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, selector);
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
});

afterEach(async () => { await page?.close(); });

it('highlights a board icon on card hover, drops the card into the board, and supports undo', async () => {
  const ids = await page.evaluate(() => {
    const s = window.workspace.getState();
    const noteId = s.createCard('note', { x: 90, y: 126, initialData: { html: '<p>Drag me</p>' } });
    const boardCardId = s.createCard('board', { x: 450, y: 126 });
    const targetBoardId = window.workspace.getState().cards[boardCardId].targetBoardId;
    s.updateBoard(targetBoardId, { title: 'Inbox Board' });
    return { noteId, boardCardId, targetBoardId };
  });
  await waitFrames();

  const start = await centerOf(card(ids.noteId));
  const target = await centerOf(card(ids.boardCardId) + ' [data-board-icon-target="true"]');

  await press(start);
  await moveHeld({ x: start.x + 16, y: start.y });
  await moveHeld(target);
  await waitFrames();

  // Interactive hover state: board highlights with hint pill, dragged card shrinks.
  const hoverState = await page.evaluate(({ noteId, boardCardId }) => {
    const boardEl = document.querySelector('[data-card-id="' + boardCardId + '"]');
    const noteEl = document.querySelector('[data-card-id="' + noteId + '"]');
    return {
      boardActive: boardEl?.getAttribute('data-board-drop-active'),
      hintText: boardEl?.querySelector('[data-board-drop-hint]')?.textContent,
      cardOverBoard: noteEl?.getAttribute('data-drop-over-board'),
    };
  }, ids);
  expect(hoverState).toEqual({
    boardActive: 'true',
    hintText: '移入看板',
    cardOverBoard: 'true',
  });

  await release(target);
  await waitFrames();

  // Card moved into the target board and acceptance feedback badge appeared.
  const afterDrop = await page.evaluate(({ noteId, boardCardId, targetBoardId }) => {
    const s = window.workspace.getState();
    const boardEl = document.querySelector('[data-card-id="' + boardCardId + '"]');
    return {
      noteBoardId: s.cards[noteId]?.boardId,
      accepted: boardEl?.getAttribute('data-board-drop-accepted'),
      badgeText: boardEl?.querySelector('[data-board-drop-badge]')?.textContent,
      targetCards: Object.values(s.cards).filter(c => c.boardId === targetBoardId).length,
    };
  }, ids);
  expect(afterDrop).toEqual({
    noteBoardId: ids.targetBoardId,
    accepted: 'true',
    badgeText: '+1',
    targetCards: 1,
  });

  // Undo restores the card back to Home.
  await page.evaluate(() => window.workspace.getState().undo());
  const afterUndo = await page.evaluate(noteId => window.workspace.getState().cards[noteId]?.boardId, ids.noteId);
  expect(afterUndo).toBe('home');
});

it('drops a card onto a board icon nested inside a column without inserting into the column', async () => {
  const ids = await page.evaluate(() => {
    const s = window.workspace.getState();
    const noteId = s.createCard('note', { x: 90, y: 126, initialData: { html: '<p>For nested board</p>' } });
    const colId = s.createCard('column', { x: 432, y: 108, initialData: { title: 'Projects' } });
    const boardCardId = s.createCard('board', { columnId: colId });
    const targetBoardId = window.workspace.getState().cards[boardCardId].targetBoardId;
    return { noteId, colId, boardCardId, targetBoardId };
  });
  await waitFrames();

  const start = await centerOf(card(ids.noteId));
  const iconTarget = await centerOf(card(ids.boardCardId) + ' [data-board-icon-target="true"]');

  await press(start);
  await moveHeld({ x: start.x + 12, y: start.y });
  await moveHeld(iconTarget);
  await waitFrames();

  const active = await page.evaluate(boardCardId =>
    document.querySelector('[data-card-id="' + boardCardId + '"]')?.getAttribute('data-board-drop-active'),
  ids.boardCardId);
  expect(active).toBe('true');

  await release(iconTarget);
  await waitFrames();

  const result = await page.evaluate(({ noteId }) => {
    const c = window.workspace.getState().cards[noteId];
    return { boardId: c?.boardId, columnId: c?.columnId };
  }, ids);
  expect(result).toEqual({ boardId: ids.targetBoardId, columnId: null });
});
