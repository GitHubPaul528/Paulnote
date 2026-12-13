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

function pasteText(plain, html) {
  return page.evaluate((plain, html) => {
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    const store = window.fixture.useWorkspaceStore.getState();
    const before = new Set(Object.keys(store.cards));
    const data = new DataTransfer();
    if (plain != null) data.setData('text/plain', plain);
    if (html != null) data.setData('text/html', html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
    const next = window.fixture.useWorkspaceStore.getState();
    const added = Object.keys(next.cards).filter(id => !before.has(id));
    return {
      prevented: event.defaultPrevented,
      added,
      selected: next.selectedCardIds,
      promptText: document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '',
    };
  }, plain, html);
}

async function clickPromptButton(label) {
  const clicked = await page.evaluate(label => {
    const prompt = document.querySelector('[data-duplicate-link-prompt]');
    const btn = [...(prompt?.querySelectorAll('button') ?? [])].find(el => el.textContent?.trim() === label);
    if (!btn) return false;
    btn.click();
    return true;
  }, label);
  expect(clicked).toBe(true);
}

it('prompts on duplicate paste, preserves original URL and business params, and undoes save-anyway in one step', async () => {
  const firstUrl = 'https://example.com/guide?id=10&utm_source=newsletter';
  const first = await pasteText(firstUrl);
  expect(first.prevented).toBe(true);
  expect(first.added).toHaveLength(1);
  expect(first.promptText).toBe('');
  const firstId = first.added[0];
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.url, firstId)).toBe(firstUrl);

  // Different business parameter saves immediately without prompting
  const distinct = await pasteText('https://example.com/guide?id=11&utm_source=newsletter');
  expect(distinct.added).toHaveLength(1);
  expect(distinct.promptText).toBe('');

  // Duplicate with different tracking parameter triggers prompt without creating a card
  const dupUrl = 'https://example.com/guide?id=10&fbclid=abc123';
  const dup = await pasteText(dupUrl);
  expect(dup.prevented).toBe(true);
  expect(dup.added).toHaveLength(0);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '')).toContain('工作区已收藏相同链接');

  // Locating the existing card selects it and creates no new card
  const countBeforeLocate = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length);
  await clickPromptButton('定位旧卡');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(false);
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().selectedCardIds)).toEqual([firstId]);
  expect(await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(countBeforeLocate);

  // Save anyway creates exactly one card with its original URL and undoes in one step
  await pasteText(dupUrl);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(true);
  await clickPromptButton('继续保存');
  await expect.poll(() => page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(countBeforeLocate + 1);
  const savedCard = await page.evaluate(() => {
    const state = window.fixture.useWorkspaceStore.getState();
    return state.cards[state.selectedCardIds[0]];
  });
  expect(savedCard).toMatchObject({ type: 'link', url: dupUrl });

  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(countBeforeLocate);

  // Malformed percent-encoding in an existing unsorted card must not break normal duplicate paste
  const malformedSetup = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    const malformedId = store.createCard('link', {
      boardId: 'unsorted',
      columnId: null,
      initialData: { url: 'https://youtu.be/dQw4w9WgXcQ#t=%', title: '异常编码旧卡' },
    });
    const exampleId = store.createCard('link', {
      boardId: 'unsorted',
      columnId: null,
      initialData: { url: 'https://example.org/', title: '示例站点' },
    });
    return { malformedId, exampleId };
  });
  const afterMalformed = await pasteText('https://example.org/?utm_source=test');
  expect(afterMalformed.prevented).toBe(true);
  expect(afterMalformed.added).toHaveLength(0);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '')).toContain('示例站点');
  await clickPromptButton('取消');
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.url, malformedSetup.malformedId))
    .toBe('https://youtu.be/dQw4w9WgXcQ#t=%');

  // Forced plain-text paste and pasting inside a note editor never trigger duplicate link prompt
  const plainResult = await page.evaluate(async url => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const before = new Set(Object.keys(window.fixture.useWorkspaceStore.getState().cards));
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'v', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
    }));
    const data = new DataTransfer();
    data.setData('text/plain', url);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
    const state = window.fixture.useWorkspaceStore.getState();
    const added = Object.keys(state.cards).filter(id => !before.has(id));
    return {
      added,
      card: added[0] ? state.cards[added[0]] : null,
      hasPrompt: !!document.querySelector('[data-duplicate-link-prompt]'),
    };
  }, dupUrl);
  expect(plainResult.added).toHaveLength(1);
  expect(plainResult.card).toMatchObject({ type: 'note', html: dupUrl.replaceAll('&', '&amp;') });
  expect(plainResult.hasPrompt).toBe(false);
}, browserHookTimeout);

it('locates duplicates across sub-boards, collapsed columns, and unsorted drawer while excluding trash and re-verifying stale prompts', async () => {
  const setup = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    const boardCardId = store.createCard('board', { x: 40, y: 40 });
    const targetBoardId = window.fixture.useWorkspaceStore.getState().cards[boardCardId].targetBoardId;
    store.updateBoard(targetBoardId, { title: '资料板' });
    const colId = store.createCard('column', {
      boardId: targetBoardId,
      x: 80,
      y: 80,
      initialData: { title: '参考资料', collapsed: true },
    });
    const colLinkId = store.createCard('link', {
      boardId: targetBoardId,
      columnId: colId,
      initialData: { url: 'https://www.bilibili.com/video/BV1GJ411x7h7?p=1&spm_id_from=333', title: '教学视频' },
    });
    const unsortedId = store.createCard('media', {
      boardId: 'unsorted',
      columnId: null,
      initialData: { url: 'https://youtu.be/dQw4w9WgXcQ', mediaKind: 'video', title: '未整理视频' },
    });
    const trashedId = store.createCard('link', {
      boardId: 'home',
      x: 200,
      y: 200,
      initialData: { url: 'https://example.com/trashed-item?id=5', title: '回收站旧链' },
    });
    store.moveCardsToTrash([trashedId]);
    return { targetBoardId, colId, colLinkId, unsortedId };
  });

  // Trashed URL is excluded and pastes directly
  const trashedPaste = await pasteText('https://example.com/trashed-item?id=5');
  expect(trashedPaste.added).toHaveLength(1);
  expect(trashedPaste.promptText).toBe('');

  // Different Bilibili part (p=2) does not merge with p=1
  const part2 = await pasteText('https://www.bilibili.com/video/BV1GJ411x7h7?p=2');
  expect(part2.added).toHaveLength(1);
  expect(part2.promptText).toBe('');

  // Cross-board collapsed column match locates cleanly
  const bilibiliDup = await pasteText('https://m.bilibili.com/video/BV1GJ411x7h7/?vd_source=xyz');
  expect(bilibiliDup.added).toHaveLength(0);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '')).toContain('资料板 / 参考资料');
  await clickPromptButton('定位旧卡');
  await expect.poll(() => page.evaluate(() => window.fixture.useWorkspaceStore.getState().activeBoardId)).toBe(setup.targetBoardId);
  expect(await page.evaluate(colId => window.fixture.useWorkspaceStore.getState().cards[colId]?.collapsed, setup.colId)).toBe(false);
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().selectedCardIds)).toEqual([setup.colLinkId]);

  // Switch back to home and test Unsorted drawer location
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().navigateToBoard('home'));
  const unsortedDup = await pasteText('https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=track');
  expect(unsortedDup.added).toHaveLength(0);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '')).toContain('未整理');
  await clickPromptButton('定位旧卡');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-unsorted-panel]'))).toBe(true);
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().selectedCardIds)).toEqual([setup.unsortedId]);

  // Switching boards dismisses an open prompt
  await pasteText('https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(true);
  await page.evaluate(boardId => window.fixture.useWorkspaceStore.getState().navigateToBoard(boardId), setup.targetBoardId);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(false);

  // Deleting the old card while prompt is open updates the prompt instead of failing
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().navigateToBoard('home'));
  await pasteText('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(true);
  await page.evaluate(id => window.fixture.useWorkspaceStore.getState().deleteCards([id]), setup.unsortedId);
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-duplicate-link-prompt]')?.textContent ?? '')).toContain('原收藏卡片已删除');
  await clickPromptButton('继续保存');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-duplicate-link-prompt]'))).toBe(false);
}, browserHookTimeout);

it('checks duplicates in LinkCard and MediaCard forms, preserves title/notes offline, and blocks late title overwrite', async () => {
  const existingId = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return store.createCard('link', {
      boardId: 'home',
      x: 40,
      y: 40,
      initialData: {
        url: 'https://example.com/article?id=77',
        title: '已有文章',
        description: '原始备注内容',
      },
    });
  });

  // Manual entry in a new LinkCard detects duplicate and can locate existing card
  const draftLinkId = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return store.createCard('link', { boardId: 'home', x: 340, y: 40 });
  });
  await page.evaluate((id, duplicateUrl) => {
    const card = document.querySelector('[data-card-id="' + id + '"]');
    const input = card?.querySelector('input[aria-label="链接地址"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, duplicateUrl);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    card?.querySelector('form')?.requestSubmit();
  }, draftLinkId, 'https://example.com/article?id=77&utm_medium=copy');

  await expect.poll(() => page.evaluate(id =>
    document.querySelector('[data-card-id="' + id + '"] [data-duplicate-link-prompt]')?.textContent ?? '',
  draftLinkId)).toContain('已有文章');

  await page.evaluate(id => {
    const prompt = document.querySelector('[data-card-id="' + id + '"] [data-duplicate-link-prompt]');
    const btn = [...(prompt?.querySelectorAll('button') ?? [])].find(el => el.textContent?.trim() === '定位旧卡');
    btn?.click();
  }, draftLinkId);
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().selectedCardIds)).toEqual([existingId]);
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.url, draftLinkId)).toBe('');

  // Putting a URL in LinkCard title keeps it as text without changing source URL or triggering duplicate prompt
  const titleWithUrl = '参考 https://example.com/article?id=77';
  await page.evaluate((id, nextTitle) => {
    const store = window.fixture.useWorkspaceStore.getState();
    store.updateCard(id, { url: 'https://example.com/other?id=88', title: '原标题' });
  }, draftLinkId, titleWithUrl);
  await page.evaluate(id => {
    document.querySelector('[data-card-id="' + id + '"] button[aria-label="编辑链接"]')?.click();
  }, draftLinkId);
  await page.evaluate((id, nextTitle) => {
    const card = document.querySelector('[data-card-id="' + id + '"]');
    const titleInput = card?.querySelector('input[aria-label="链接标题"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(titleInput, nextTitle);
    titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    card?.querySelector('form')?.requestSubmit();
  }, draftLinkId, titleWithUrl);
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.title, draftLinkId)).toBe(titleWithUrl);
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.url, draftLinkId)).toBe('https://example.com/other?id=88');

  // Offline media card preserves last successful title, original URL, and caption with zero fetch calls
  const offlineResult = await page.evaluate(async () => {
    let fetchCalls = 0;
    const origFetch = window.fetch;
    window.fetch = (...args) => { fetchCalls += 1; return origFetch(...args); };
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    try {
      const store = window.fixture.useWorkspaceStore.getState();
      const id = store.createCard('media', {
        boardId: 'home',
        x: 60,
        y: 260,
        initialData: {
          url: 'https://youtu.be/dQw4w9WgXcQ?t=15',
          mediaKind: 'video',
          title: '最近成功标题',
          autoTitle: true,
          caption: '离线保留备注',
        },
      });
      await new Promise(resolve => setTimeout(resolve, 30));
      const card = window.fixture.useWorkspaceStore.getState().cards[id];
      const backupJson = await store.exportBackupJSON();
      const restored = await store.importBackupJSON(backupJson);
      const afterRestore = window.fixture.useWorkspaceStore.getState().cards[id];
      return { fetchCalls, card, restored, afterRestore };
    } finally {
      window.fetch = origFetch;
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    }
  });
  expect(offlineResult.fetchCalls).toBe(0);
  expect(offlineResult.card).toMatchObject({
    url: 'https://youtu.be/dQw4w9WgXcQ?t=15',
    title: '最近成功标题',
    caption: '离线保留备注',
  });
  expect(offlineResult.restored).toEqual({ ok: true });
  expect(offlineResult.afterRestore).toMatchObject({
    url: 'https://youtu.be/dQw4w9WgXcQ?t=15',
    title: '最近成功标题',
    caption: '离线保留备注',
  });

  // Offline paste distinguishes different private/auth query values on known media platforms without network calls
  const privateOffline = await page.evaluate(async () => {
    let fetchCalls = 0;
    const origFetch = window.fetch;
    window.fetch = (...args) => { fetchCalls += 1; return origFetch(...args); };
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    try {
      const store = window.fixture.useWorkspaceStore.getState();
      store.createCard('link', {
        boardId: 'home',
        x: 380,
        y: 260,
        initialData: {
          url: 'https://player.vimeo.com/video/12345678?access_token=sampleA',
          title: '私有视频 A',
        },
      });
      const dispatchPaste = raw => {
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
        const before = new Set(Object.keys(window.fixture.useWorkspaceStore.getState().cards));
        const data = new DataTransfer();
        data.setData('text/plain', raw);
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
        if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
        document.body.dispatchEvent(event);
        const next = window.fixture.useWorkspaceStore.getState();
        const added = Object.keys(next.cards).filter(id => !before.has(id));
        return {
          added,
          card: added[0] ? next.cards[added[0]] : null,
          hasPrompt: !!document.querySelector('[data-duplicate-link-prompt]'),
        };
      };
      const distinct = dispatchPaste('https://player.vimeo.com/video/12345678?access_token=sampleB');
      await new Promise(resolve => setTimeout(resolve, 20));
      const sameWithTracking = dispatchPaste('https://player.vimeo.com/video/12345678?access_token=sampleA&utm_source=share');
      await new Promise(resolve => setTimeout(resolve, 20));
      const promptVisibleAfterSame = !!document.querySelector('[data-duplicate-link-prompt]');
      return { fetchCalls, distinct, sameWithTracking, promptVisibleAfterSame };
    } finally {
      window.fetch = origFetch;
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    }
  });
  expect(privateOffline.fetchCalls).toBe(0);
  expect(privateOffline.distinct.added).toHaveLength(1);
  expect(privateOffline.distinct.hasPrompt).toBe(false);
  expect(privateOffline.distinct.card).toMatchObject({
    url: 'https://player.vimeo.com/video/12345678?access_token=sampleB',
  });
  expect(privateOffline.sameWithTracking.added).toHaveLength(0);
  expect(privateOffline.promptVisibleAfterSame).toBe(true);
}, browserHookTimeout);
