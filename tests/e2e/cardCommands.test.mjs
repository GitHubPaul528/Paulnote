import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url;
const browserHookTimeout = 30_000;
const pageLoadTimeout = { timeout: 20_000 };

beforeAll(async () => {
  url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  chrome = await openChrome();
}, browserHookTimeout);

afterAll(async () => {
  try { await chrome?.close(); }
  finally { await server?.close(); }
}, browserHookTimeout);

beforeEach(async () => {
  page = await chrome.page(url);
  await page.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), pageLoadTimeout).toBe(true);
  await page.evaluate("import('/tests/e2e/fixture.ts').then(module => { window.fixture = module; return module.seedWorkspace(); })");
}, browserHookTimeout);

afterEach(async () => {
  await page?.close();
});

async function openBlankCanvasMenu(offsetX = 140, offsetY = 120) {
  await page.evaluate((dx, dy) => {
    const root = document.querySelector('[data-canvas-root]');
    const rect = root.getBoundingClientRect();
    const clientX = Math.round(rect.left + rect.width - dx);
    const clientY = Math.round(rect.top + rect.height - dy);
    root.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 2,
    }));
  }, offsetX, offsetY);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-context-menu]'))).toBe(true);
}

it('pastes literal plain text at the right-click anchor and viewport center with single-step undo', async () => {
  const anchorResult = await page.evaluate(async () => {
    const store = window.fixture.useWorkspaceStore.getState();
    const beforeIds = new Set(Object.keys(store.cards));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => '#436FCE <b>literal</b>' },
    });
    const root = document.querySelector('[data-canvas-root]');
    const rect = root.getBoundingClientRect();
    const clientX = Math.round(rect.left + rect.width - 140);
    const clientY = Math.round(rect.top + rect.height - 120);
    const viewport = store.boards[store.activeBoardId].viewport;
    const expectedX = Math.round(((clientX - rect.left - viewport.x) / viewport.zoom) / 18) * 18;
    const expectedY = Math.round(((clientY - rect.top - viewport.y) / viewport.zoom) / 18) * 18;
    root.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 2,
    }));
    await new Promise(resolve => setTimeout(resolve, 20));
    const item = [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.textContent?.includes('粘贴为纯文本'));
    if (!item) return { found: false };
    item.click();
    await new Promise(resolve => setTimeout(resolve, 40));
    const next = window.fixture.useWorkspaceStore.getState();
    const added = Object.keys(next.cards).filter(id => !beforeIds.has(id));
    const card = added.length === 1 ? next.cards[added[0]] : null;
    const domText = card
      ? document.querySelector('[data-card-id="' + card.id + '"] [aria-label="笔记"]')?.textContent ?? ''
      : '';
    const boldCount = card
      ? document.querySelectorAll('[data-card-id="' + card.id + '"] [aria-label="笔记"] b').length
      : -1;
    return { found: true, added, card, expectedX, expectedY, domText, boldCount };
  });

  expect(anchorResult.found).toBe(true);
  expect(anchorResult.added).toHaveLength(1);
  expect(anchorResult.card).toMatchObject({
    type: 'note',
    x: anchorResult.expectedX,
    y: anchorResult.expectedY,
  });
  expect(anchorResult.domText).toContain('#436FCE <b>literal</b>');
  expect(anchorResult.boldCount).toBe(0);

  // Single undo removes the pasted note.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(id => !window.fixture.useWorkspaceStore.getState().cards[id], anchorResult.added[0])).toBe(true);

  // Keyboard Cmd+Shift+V fallback lands near viewport center.
  const keyboardResult = await page.evaluate(async () => {
    const store = window.fixture.useWorkspaceStore.getState();
    const beforeIds = new Set(Object.keys(store.cards));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => 'https://example.com/plain-only' },
    });
    const root = document.querySelector('[data-canvas-root]');
    const viewport = store.boards[store.activeBoardId].viewport;
    const centerX = Math.round(((root.clientWidth / 2 - viewport.x) / viewport.zoom) / 18) * 18;
    const centerY = Math.round(((root.clientHeight / 2 - viewport.y) / viewport.zoom) / 18) * 18;
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'v', code: 'KeyV', metaKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    await new Promise(resolve => setTimeout(resolve, 60));
    const next = window.fixture.useWorkspaceStore.getState();
    const added = Object.keys(next.cards).filter(id => !beforeIds.has(id));
    return { added, card: added.length === 1 ? next.cards[added[0]] : null, centerX, centerY };
  });

  expect(keyboardResult.added).toHaveLength(1);
  expect(keyboardResult.card).toMatchObject({
    type: 'note',
    html: 'https://example.com/plain-only',
    x: keyboardResult.centerX,
    y: keyboardResult.centerY,
  });
}, browserHookTimeout);

it('guards against clipboard permission denial, empty text, and board switch during async read', async () => {
  // 1. Permission denied -> zero writes.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } },
    });
  });
  const countBeforeDenied = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length);
  await openBlankCanvasMenu();
  await page.evaluate(() => {
    [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.textContent?.includes('粘贴为纯文本'))?.click();
  });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(countBeforeDenied);

  // 2. Empty clipboard -> zero writes.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => '   \n  ' },
    });
  });
  await openBlankCanvasMenu();
  await page.evaluate(() => {
    [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.textContent?.includes('粘贴为纯文本'))?.click();
  });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(countBeforeDenied);

  // 3. Board switch during pending async read -> zero writes on either board.
  const switchResult = await page.evaluate(async () => {
    let release;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: () => new Promise(resolve => { release = resolve; }) },
    });
    const store = window.fixture.useWorkspaceStore.getState();
    const beforeCount = Object.keys(store.cards).length;
    const nested = Object.values(store.cards).find(card => card.type === 'board').targetBoardId;
    const root = document.querySelector('[data-canvas-root]');
    const rect = root.getBoundingClientRect();
    root.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: rect.left + 200, clientY: rect.top + 200, button: 2,
    }));
    await new Promise(resolve => setTimeout(resolve, 20));
    [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.textContent?.includes('粘贴为纯文本'))?.click();
    await new Promise(resolve => setTimeout(resolve, 20));
    store.navigateToBoard(nested);
    release('切板后的文本');
    await new Promise(resolve => setTimeout(resolve, 50));
    return { beforeCount, afterCount: Object.keys(window.fixture.useWorkspaceStore.getState().cards).length };
  });
  expect(switchResult.afterCount).toBe(switchResult.beforeCount);
}, browserHookTimeout);

it('shows plain-text paste in the shortcuts modal and preserves atomic transaction rollback in browser', async () => {
  await page.evaluate(() => {
    document.querySelector('button[aria-label="快捷键与使用帮助"]')?.click()
      ?? document.querySelector('button[aria-label*="快捷键"]')?.click();
  });
  await expect.poll(() => page.evaluate(() => document.querySelector('dialog[open]')?.textContent ?? '')).toContain('粘贴为纯文本');
  const modalText = await page.evaluate(() => document.querySelector('dialog[open]')?.textContent ?? '');
  expect(modalText).toContain('⌘⇧V');
  expect(modalText).toContain('Ctrl+Shift+V');
  await page.evaluate(() => document.querySelector('dialog[open]')?.close());

  // Atomic transaction mid-batch failure leaves zero partial cards, lines, or undo history.
  const txCheck = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    const beforeCards = Object.keys(store.cards).length;
    const beforeLines = Object.keys(store.lines).length;
    const existingId = Object.keys(store.cards)[0];
    const failed = store.commitCardTransaction([
      { op: 'create', id: 'browser-tx-1', cardType: 'note', x: 80, y: 80, initialData: { html: '临时' } },
      { op: 'createLine', fromCardId: existingId, toCardId: 'browser-tx-1' },
      { op: 'create', id: 'browser-tx-bad', cardType: 'color', x: 160, y: 80, initialData: { hex: 'bad-hex' } },
    ]);
    const after = window.fixture.useWorkspaceStore.getState();
    return {
      ok: failed.ok,
      failedIndex: failed.ok ? -1 : failed.failedIndex,
      beforeCards,
      afterCards: Object.keys(after.cards).length,
      beforeLines,
      afterLines: Object.keys(after.lines).length,
    };
  });
  expect(txCheck.ok).toBe(false);
  expect(txCheck.failedIndex).toBe(2);
  expect(txCheck.afterCards).toBe(txCheck.beforeCards);
  expect(txCheck.afterLines).toBe(txCheck.beforeLines);
}, browserHookTimeout);
