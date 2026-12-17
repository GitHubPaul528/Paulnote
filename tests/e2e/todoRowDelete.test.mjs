import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let chrome, server, url, page;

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

const mouse = (type, point, options = {}) => page.command('Input.dispatchMouseEvent', { type, ...point, ...options });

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

it('reveals todo row delete button after 200ms hover, cancels on quick leave, deletes row and supports undo', async () => {
  const { todoId, keepId, dropId } = await page.evaluate(() => {
    const s = window.workspace.getState();
    const keepId = 'item-keep';
    const dropId = 'item-drop';
    const todoId = s.createCard('todo', {
      x: 120,
      y: 120,
      initialData: {
        title: '周四12-17',
        items: [
          { id: keepId, text: '学习UE5第49节课', done: false },
          { id: dropId, text: '', done: false },
        ],
      },
    });
    return { todoId, keepId, dropId };
  });
  await waitFrames();

  const rowPoint = await centerOf('[data-todo-item="' + dropId + '"]');
  const deleteSel = '[data-todo-delete="' + dropId + '"]';
  const dueSel = '[data-todo-item="' + dropId + '"] button[title="设置截止日期"]';

  // Quick hover and leave before 200ms should NOT reveal either action icon.
  await mouse('mouseMoved', rowPoint);
  await page.evaluate(() => new Promise(r => setTimeout(r, 80)));
  expect(await page.evaluate(sel => document.querySelector(sel)?.getAttribute('data-visible'), deleteSel)).toBe('false');
  expect(await page.evaluate(sel => document.querySelector(sel)?.getAttribute('data-visible'), dueSel)).toBe('false');
  await mouse('mouseMoved', { x: 10, y: 10 });
  await page.evaluate(() => new Promise(r => setTimeout(r, 200)));
  expect(await page.evaluate(sel => document.querySelector(sel)?.getAttribute('data-visible'), deleteSel)).toBe('false');
  expect(await page.evaluate(sel => document.querySelector(sel)?.getAttribute('data-visible'), dueSel)).toBe('false');

  // Sustained hover (>= 200ms) reveals both action icons together.
  await mouse('mouseMoved', rowPoint);
  await expect.poll(
    () => page.evaluate(([d, c]) => [
      document.querySelector(d)?.getAttribute('data-visible'),
      document.querySelector(c)?.getAttribute('data-visible'),
    ], [deleteSel, dueSel]),
    { timeout: 1000 },
  ).toEqual(['true', 'true']);

  // Clicking the delete button removes only that row.
  const delPoint = await centerOf(deleteSel);
  await mouse('mousePressed', delPoint, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseReleased', delPoint, { button: 'left', clickCount: 1 });
  await waitFrames();

  const remaining = await page.evaluate(id => window.workspace.getState().cards[id].items.map(i => i.id), todoId);
  expect(remaining).toEqual([keepId]);

  // Undo restores the deleted row.
  await page.evaluate(() => window.workspace.getState().undo());
  const restored = await page.evaluate(id => window.workspace.getState().cards[id].items.map(i => i.id), todoId);
  expect(restored).toEqual([keepId, dropId]);
});

it('stops Backspace at the end of a todo item text without deleting rows or the card', async () => {
  const { todoId, firstId, secondId } = await page.evaluate(() => {
    const s = window.workspace.getState();
    const firstId = 'row-1';
    const secondId = 'row-2';
    const todoId = s.createCard('todo', {
      x: 120,
      y: 120,
      initialData: {
        title: '测试清单',
        items: [
          { id: firstId, text: '第一行保留', done: false },
          { id: secondId, text: 'ab', done: false },
        ],
      },
    });
    return { todoId, firstId, secondId };
  });
  await waitFrames();

  await page.evaluate(id => {
    const el = document.querySelector('[data-todo-item="' + id + '"] textarea');
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, secondId);

  // Hold / repeat Backspace far past the 2 characters of row-2.
  for (let i = 0; i < 10; i += 1) {
    await page.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', windowsVirtualKeyCode: 8 });
    await page.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', windowsVirtualKeyCode: 8 });
  }
  await waitFrames();

  const after = await page.evaluate(({ todoId, firstId, secondId }) => {
    const card = window.workspace.getState().cards[todoId];
    return {
      exists: !!card,
      items: card?.items.map(i => ({ id: i.id, text: i.text })),
      focused: document.activeElement === document.querySelector('[data-todo-item="' + secondId + '"] textarea'),
      firstId,
    };
  }, { todoId, firstId, secondId });

  expect(after.exists).toBe(true);
  expect(after.items).toEqual([
    { id: firstId, text: '第一行保留' },
    { id: secondId, text: '' },
  ]);
  expect(after.focused).toBe(true);
});
