import { wav, webm } from './mediaFixtures.mjs';
import { accents, samples, connectorColors } from '../../src/lib/palette';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from 'vite';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
afterAll(async () => { try { await chrome?.close(); } finally { await server?.close(); } }, browserHookTimeout);
beforeEach(async () => {
  page = await chrome.page(url);
  await page.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), pageLoadTimeout).toBe(true);
}, browserHookTimeout);
afterEach(async () => { await page?.close(); });

// Export flushes pending saves and reads the snapshot back from IndexedDB.
const persisted = () => page.evaluate(async () => JSON.parse(await window.fixture.exportBackup()).snapshot);

async function reloadWorkspace() {
  const previousLoad = await page.evaluate(() => performance.timeOrigin);
  await page.command('Page.reload');
  await expect.poll(() => page.evaluate(previous =>
    performance.timeOrigin > previous && !!document.querySelector('[data-canvas-root]'), previousLoad), pageLoadTimeout).toBe(true);
}

it('opens the starter showcase on first launch and keeps the saved workspace on reload', async () => {
  const readSaved = () => page.evaluate("import('/src/lib/idb.ts').then(db => db.getWorkspaceMeta('snapshot'))");
  const snapshot = await readSaved();
  expect(Object.keys(snapshot.boards).sort()).toEqual(['home', 'starter-board-mood', 'starter-board-writing']);
  expect(snapshot.cards['starter-note-intro']).toMatchObject({ type: 'note', boardId: 'home', columnId: 'starter-col' });
  expect(Object.values(snapshot.cards).filter(c => c.boardId === 'unsorted').map(c => c.id)).toEqual(['starter-unsorted-note']);
  const lineIds = ['starter-line-1', 'starter-line-2', 'starter-line-3'];
  expect(Object.keys(snapshot.lines).sort()).toEqual(lineIds);
  const displayed = () => page.evaluate(() => ({
    hasColumnNote: !!document.querySelector('[data-card-id="starter-col"] [data-card-id="starter-note-intro"]'),
    lines: [...document.querySelectorAll('[data-line-id]')].map(el => el.dataset.lineId).sort(),
    drawer: document.querySelector('button[data-canvas-overlay]')?.textContent,
  }));
  const home = { hasColumnNote: true, lines: lineIds, drawer: '未整理（1 张卡片）' };
  await expect.poll(displayed).toEqual(home);
  await reloadWorkspace();
  await expect.poll(displayed).toEqual(home);
  expect(await readSaved()).toEqual(snapshot);
}, browserHookTimeout);

describe('Paulnote in Chrome', () => {
  let ids;
  beforeEach(async () => {
    ids = await page.evaluate("import('/tests/e2e/fixture.ts').then(module => { window.fixture = module; return module.seedWorkspace(); })");
    // Let Chrome paint the replacement board before sending native pointer input.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
  });

  const find = selector => page.evaluate(selector => !!document.querySelector(selector), selector);
  const card = id => '[data-card-id="' + id + '"]';
  const dialog = 'dialog[open]';
  const searchInput = 'input[type=search]';
  const click = selector => page.evaluate(selector => {
    const target = document.querySelector(selector);
    if (!target) throw Error('Missing ' + selector);
    target.click();
  }, selector);
  const button = text => page.evaluate(text => {
    const target = [...document.querySelectorAll('dialog[open] button')].find(el => el.textContent.trim() === text);
    if (!target) throw Error('Missing dialog action ' + text);
    target.click();
  }, text);
  const dialogText = () => page.evaluate(() => document.querySelector('dialog[open]')?.textContent);
  async function key(key, modifiers = 0) {
    const params = { key, modifiers, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, Enter: 13, Backspace: 8, Tab: 9 }[key] };
    await page.command('Input.dispatchKeyEvent', key === 'Enter'
      ? { ...params, type: 'keyDown', text: '\r' } : { ...params, type: 'rawKeyDown' });
    await page.command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
  }
  async function type(selector, text) {
    await page.evaluate(selector => {
      const el = document.querySelector(selector);
      el.focus();
      if (el.isContentEditable) window.getSelection().selectAllChildren(el);
      else el.select();
    }, selector);
    await page.command('Input.insertText', { text });
  }
  async function pickFile(path, selector = 'dialog input[type=file]') {
    const doc = await page.command('DOM.getDocument');
    const { nodeId } = await page.command('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
    await page.command('DOM.setFileInputFiles', { nodeId, files: [path] });
  }
  const unsortedPanel = '[data-unsorted-panel]';
  const unsortedPill = () => page.evaluate(() => [...document.querySelectorAll('button')].find(el => el.textContent?.includes('未整理（'))?.textContent ?? '');
  const panelButton = text => page.evaluate(text => {
    const root = document.querySelector('[data-unsorted-panel]');
    const target = [...(root?.querySelectorAll('button') ?? [])].find(el => el.textContent.trim() === text);
    if (!target) throw Error('Missing panel action ' + text);
    target.click();
  }, text);
  async function point(selector, xFraction, yOffset) {
    return page.evaluate((selector, xFraction, yOffset) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.x + rect.width * xFraction, y: rect.y + yOffset };
    }, selector, xFraction, yOffset);
  }
  async function drag(start, end, modifiers = 0) {
    const mouse = params => page.command('Input.dispatchMouseEvent', { ...params, modifiers });
    await mouse({ type: 'mouseMoved', ...start });
    await mouse({ type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1 });
    await mouse({ type: 'mouseMoved', x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, button: 'left', buttons: 1 });
    await mouse({ type: 'mouseMoved', ...end, button: 'left', buttons: 1 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
    await mouse({ type: 'mouseReleased', ...end, button: 'left', clickCount: 1 });
  }
  async function doubleClick(position) {
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position });
    for (const clickCount of [1, 2]) {
      const event = { ...position, button: 'left', clickCount };
      await page.command('Input.dispatchMouseEvent', { ...event, type: 'mousePressed', buttons: 1 });
      await page.command('Input.dispatchMouseEvent', { ...event, type: 'mouseReleased', buttons: 0 });
    }
  }

  it('renders seven card types, routes cross-column arrows and updates counts during drag and collapse', async () => {
    expect(await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-card-type]')].map(el => el.dataset.cardType))].sort()))
      .toEqual(['board', 'column', 'image', 'link', 'note', 'table', 'todo']);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-canvas-root]')).backgroundImage)).toContain('radial-gradient');
    const arrow = '[data-line-id="' + ids.line + '"] path[marker-end]';
    const path = () => page.evaluate(selector => document.querySelector(selector)?.getAttribute('d'), arrow);
    await expect.poll(path).toMatch(/^M/);
    const original = await path();
    await click(card(ids.left) + ' [aria-label="折叠分栏"]');
    expect(await find(card(ids.note))).toBe(false);
    await expect.poll(path).not.toBe(original);
    expect(await path()).toMatch(/^M/);
    await click(card(ids.left) + ' [aria-label="展开分栏"]');
    await expect.poll(path).toBe(original);
    const header = card(ids.right) + ' header';
    const children = () => page.evaluate(s => [...document.querySelectorAll(s)].map(el => el.dataset.columnChild),
      card(ids.right) + ' [data-column-child]');
    expect(await children()).toEqual([ids.link]);
    await drag(await point(card(ids.todo), 0.5, 3), await point(header, 0.1, 4));
    await expect.poll(children).toEqual([ids.todo, ids.link]);
    expect(await page.evaluate(s => document.querySelector(s).textContent, header)).toContain('2 张卡片');
    const bottom = await page.evaluate(s => {
      const box = document.querySelector(s).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.bottom - 2 };
    }, card(ids.right));
    await drag(await point(card(ids.todo), 0.5, 3), bottom);
    await expect.poll(children).toEqual([ids.link, ids.todo]);
    const reordered = await persisted();
    expect(reordered.cards[ids.link]).toMatchObject({ columnId: ids.right, order: 0 });
    expect(reordered.cards[ids.todo]).toMatchObject({ columnId: ids.right, order: 1 });
    await drag(await point(card(ids.todo), 0.5, 3), { x: 950, y: 450 });
    await expect.poll(() => find('[data-canvas-world] > ' + card(ids.todo))).toBe(true);
    expect(await children()).toEqual([ids.link]);
    expect(await page.evaluate(s => document.querySelector(s).textContent, header)).toContain('1 张卡片');
    const detached = await persisted();
    expect(detached.cards[ids.todo]).toMatchObject({ boardId: 'home', columnId: null });
    expect(detached.cards[ids.note].columnId).toBe(ids.left);
    expect(detached.lines[ids.line]).toMatchObject({ fromCardId: ids.note, toCardId: ids.link });
  });

  it.each([
    ['todo', '清单标题', 54], ['todo', '第 1 项', 54],
    ['table', '表头 1', 216], ['table', '第 1 行第 1 列', 216],
  ])('drags a %s by %s without selecting text and snaps only on release', async (kind, label, y) => {
    const root = card(ids[kind]);
    const field = root + ' [aria-label="' + label + '"]';
    const start = await point(field, 0.03, 10);
    const origin = await point(root, 0, 0);
    await drag(start, start);
    expect(await find(field + ':focus')).toBe(false);
    expect(await page.evaluate(() => window.fixture.selectedCards())).toEqual([ids[kind]]);
    const mouse = params => page.command('Input.dispatchMouseEvent', { button: 'left', ...params });
    await mouse({ type: 'mousePressed', ...start, buttons: 1, clickCount: 1 });
    for (const dx of [7, 11, 41]) {
      await mouse({ type: 'mouseMoved', x: start.x + dx, y: start.y, buttons: 1 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
      expect(await point(root, 0, 0)).toEqual({ x: origin.x + dx, y: origin.y });
      expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
    }
    await mouse({ type: 'mouseReleased', x: start.x + 41, y: start.y, clickCount: 1 });
    expect((await persisted()).cards[ids[kind]]).toMatchObject({ x: 846, y });
    expect(await find(field + ':focus')).toBe(false);
  });

  it.each([
    ['video', 'https://www.bilibili.com/video/BV1GJ411x7h7'],
    ['audio', 'https://music.163.com/song?id=186016'],
    ['audio', 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'],
    ['video', ''],
    ['audio', ''],
  ])('drags a %s player smoothly before playback and preserves the player %s', async (mediaKind, url) => {
    // Keep third-party frames offline. Test the card's pointer boundary, not the provider.
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['*bilibili.com/*', '*163.com/*', '*spotify.com/*'] });
    const bytes = url ? '' : mediaKind === 'audio' ? wav(128) : webm;
    const id = await page.evaluate(async (mediaKind, url, bytes) => {
      const assetId = url ? undefined : 'local-' + mediaKind;
      if (assetId) {
        const { putAsset } = window.fixture;
        const mimeType = mediaKind === 'audio' ? 'audio/wav' : 'video/webm';
        const blob = new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], { type: mimeType });
        await putAsset({ id: assetId, blob, mimeType, createdAt: Date.now(), width: 0, height: 0 });
      }
      return window.fixture.useWorkspaceStore.getState().createCard('media', { x: 810, y: 378,
        initialData: { mediaKind, url, assetId, width: 320, title: '旅行片段' } });
    }, mediaKind, url, bytes);
    const root = card(id);
    const player = root + ' ' + (url ? 'iframe' : mediaKind);
    const handle = root + ' [data-drag-handle]';
    await expect.poll(() => find(player)).toBe(true);
    await page.evaluate(sel => { document.querySelector(sel).dataset.original = 'yes'; }, player);
    const start = await point(handle, 0.55, 30);
    const origin = await point(root, 0, 0);
    const mouse = data => page.command('Input.dispatchMouseEvent', { button: 'left', ...data });
    await mouse({ type: 'mousePressed', ...start, buttons: 1, clickCount: 1 });
    for (const dx of [7, 13, 41]) {
      await mouse({ type: 'mouseMoved', x: start.x + dx, y: start.y, buttons: 1 });
      await expect.poll(() => point(root, 0, 0)).toEqual({ x: origin.x + dx, y: origin.y });
    }
    await mouse({ type: 'mouseReleased', x: start.x + 41, y: start.y, clickCount: 1 });
    expect((await persisted()).cards[id]).toMatchObject({ x: 846, y: 378 });
    expect(await find(handle)).toBe(true);
    const pos = await point(handle, 0.55, 30);
    await drag(pos, pos);
    await expect.poll(() => find(handle)).toBe(false);
    expect(await page.evaluate(sel => {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + 18) === el;
    }, player)).toBe(true);
    const title = root + ' [title="双击编辑标题"]';
    const footer = await point(title, 0.3, 10);
    await drag(footer, { x: footer.x, y: footer.y + 42 });
    expect(await find(handle)).toBe(true);
    expect((await persisted()).cards[id].y).toBe(414);
    expect(await find(player + '[data-original=yes]')).toBe(true);
    await doubleClick(await point(title, 0.3, 10));
    const input = root + ' [aria-label="标题"]:focus';
    expect(await find(input)).toBe(true);
    await page.evaluate(selector => document.querySelector(selector).select(), input);
    const bar = '[aria-label="标题格式"]';
    await expect.poll(() => find(bar)).toBe(true);
    for (const name of ['加粗', '文字颜色：强调蓝', '背景高亮：黄色']) {
      const button = await point(bar + ' [aria-label="' + name + '"]', 0.5, 10);
      await drag(button, button);
      expect(await find(input)).toBe(true);
    }
    await expect.poll(() => page.evaluate(sel => {
      const el = document.querySelector(sel);
      const w = parseFloat(getComputedStyle(el).backgroundSize);
      return w > 0 && w < el.clientWidth;
    }, input)).toBe(true);
    await key('Enter');
    const saved = (await persisted()).cards[id];
    expect(saved.titleStyle).toMatchObject({ bold: false, color: 'blue', hl: 'yellow' });
    expect(saved.textStyle).toBeUndefined();
    expect(await page.evaluate(sel => getComputedStyle(document.querySelector(sel)).fontWeight, title)).toBe('400');
    expect(await page.evaluate(sel => {
      const el = document.querySelector(sel);
      const mark = el.querySelector('.field-mark');
      return mark.offsetWidth < el.clientWidth && getComputedStyle(mark).backgroundColor !== 'rgba(0, 0, 0, 0)'
        && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)';
    }, title)).toBe(true);
  });

  async function blueTitle(selector) {
    await page.evaluate(sel => {
      const input = document.querySelector(sel);
      input.focus();
      input.select();
    }, selector);
    const blue = '[aria-label="标题格式"] [aria-label="文字颜色：强调蓝"]';
    await expect.poll(() => find(blue), { message: selector }).toBe(true);
    const pos = await point(blue, 0.5, 10);
    await drag(pos, pos);
    expect(await find(selector + ':focus')).toBe(true);
    expect(await find(blue + '[aria-pressed=true]')).toBe(true);
  }

  it('formats swatch, board, link and document titles separately from descriptions', async () => {
    const [swatch, doc] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      return [s.createCard('color', { x: 740, y: 460, initialData: { name: '湖蓝' } }),
        s.createCard('document', { x: 260, y: 600, initialData: { title: '野外观察' } })];
    });
    await activate(swatch);
    await blueTitle(card(swatch) + ' [aria-label="色名"]');
    await key('Enter');
    await doubleClick(await point(card(ids.board) + ' [data-board-title]', 0.5, 9));
    await blueTitle(card(ids.board) + ' [aria-label="看板标题"]');
    await key('Enter');
    await activate(ids.link);
    await blueTitle(card(ids.link) + ' [aria-label="链接标题"]');
    await key('Enter');
    await activate(doc);
    await blueTitle('dialog[open] [aria-label="文档标题"]');
    await click('dialog[open] [aria-label="关闭"]');
    const { cards } = await persisted();
    for (const id of [swatch, ids.board]) expect(cards[id].textStyle).toMatchObject({ color: 'blue' });
    for (const id of [ids.link, doc]) {
      expect(cards[id].titleStyle).toMatchObject({ color: 'blue' });
      expect(cards[id].textStyle).toBeUndefined();
    }
  });

  it('shows only populated photo metadata and collapses the footer after clearing it', async () => {
    const root = card(ids.image);
    const title = root + ' [aria-label="图片标题"]';
    const caption = root + ' [aria-label="图片说明"]';
    const add = root + ' [aria-label="添加标题或说明"]';
    const blank = await point('[data-canvas-root]', 0.9, 460);
    expect(await find(title)).toBe(false);
    expect(await find(caption)).toBe(true);
    await doubleClick(await point(caption, 0.3, 10));
    await page.evaluate(sel => document.querySelector(sel).select(), caption);
    await key('Backspace');
    expect(await find(caption + ':focus')).toBe(true);
    await drag(blank, blank);
    await expect.poll(() => find(caption)).toBe(false);
    const extraHeight = () => page.evaluate(sel => {
      const el = document.querySelector(sel);
      return el.clientHeight - el.querySelector('img').offsetHeight;
    }, root);
    await expect.poll(extraHeight).toBe(0);
    await click(add);
    await expect.poll(() => find(title + ':focus')).toBe(true);
    await type(title, '池塘');
    await key('Enter');
    expect(await find(caption)).toBe(false);
    expect(await find(title)).toBe(true);
    await click(add);
    await expect.poll(() => find(caption + ':focus')).toBe(true);
    await type(caption, '冬日');
    await key('Enter');
    expect(await find(add)).toBe(false);
    expect((await persisted()).cards[ids.image]).toMatchObject({ title: '池塘', caption: '冬日' });
  });

  it('drops an empty photo, formats its title and attaches a file to the same card after reload', async () => {
    const before = JSON.parse(await page.evaluate(() => window.fixture.exportBackup()));
    const data = before.assets.find(asset => asset.id === before.snapshot.cards[ids.image].assetId).dataUrl;
    const path = join(chrome.profile, 'title-test.png');
    await writeFile(path, Buffer.from(data.split(',')[1], 'base64'));
    const start = await page.evaluate(() => {
      const button = [...document.querySelectorAll('[aria-label="看板工具"] button')].find(b => b.textContent.trim() === '图片');
      const box = button.getBoundingClientRect();
      window.picks = 0;
      document.addEventListener('click', e => {
        if (e.target.matches('input[type=file]')) { window.picks++; e.preventDefault(); }
      }, true);
      return { x: box.left + 10, y: box.top + 10 };
    });
    await drag(start, await point('[data-canvas-root]', 0.59, 460));
    const [id] = await page.evaluate(() => window.fixture.selectedCards());
    const root = card(id);
    const upload = root + ' [aria-label="上传图片"]';
    await expect.poll(() => find(upload)).toBe(true);
    expect(await page.evaluate(() => window.picks)).toBe(0);
    const title = root + ' [aria-label="图片标题"]';
    await doubleClick(await point(title, 0.4, 10));
    expect(await find(title + ':focus')).toBe(true);
    await type(title, '旅行封面');
    await blueTitle(title);
    await key('Enter');
    await doubleClick(await point(upload, 0.5, 40));
    expect(await page.evaluate(() => window.picks)).toBe(1);
    const empty = (await persisted()).cards[id];
    expect(empty.assetId).toBeUndefined();
    expect(empty).toMatchObject({ title: '旅行封面', titleStyle: { color: 'blue' } });
    await reloadWorkspace();
    await expect.poll(() => find(upload)).toBe(true);
    await page.evaluate("import('/tests/e2e/fixture.ts').then(m => { window.fixture = m; })");
    await pickFile(path, root + ' input[type=file]');
    await expect.poll(() => page.evaluate(sel => document.querySelector(sel)?.naturalWidth, root + ' img')).toBe(96);
    const after = await persisted();
    expect(Object.keys(after.cards)).toHaveLength(Object.keys(before.snapshot.cards).length + 1);
    expect(after.cards[id]).toMatchObject({ x: empty.x, y: empty.y, title: '旅行封面', titleStyle: { color: 'blue' }, naturalWidth: 96 });
    expect(after.cards[id].assetId).toBeTruthy();
  });

  it('reverses both canvas modes with Space and remembers the default after reload', async () => {
    const pressed = label => find('[aria-label="画布操作"] [aria-label="' + label + '"][aria-pressed=true]');
    const space = type => page.command('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    const view = () => page.evaluate(() => window.fixture.useWorkspaceStore.getState().boards.home.viewport);
    const start = await point(card(ids.todo), 0, 0);
    const a = { x: start.x - 25, y: start.y - 25 };
    const b = { x: start.x + 50, y: start.y + 50 };
    expect(await pressed('框选')).toBe(true);
    await drag(a, b);
    expect(await page.evaluate(() => window.fixture.selectedCards())).toContain(ids.todo);
    await space('rawKeyDown');
    await expect.poll(() => pressed('拖动画布')).toBe(true);
    await drag(a, b);
    await space('keyUp');
    expect(await view()).toMatchObject({ x: 75, y: 75 });
    await expect.poll(() => pressed('框选')).toBe(true);
    await click('[aria-label="画布操作"] [aria-label="拖动画布"]');
    await drag(b, a);
    expect(await view()).toMatchObject({ x: 0, y: 0 });
    await page.evaluate(() => window.fixture.useWorkspaceStore.getState().clearSelection());
    await space('rawKeyDown');
    await expect.poll(() => pressed('框选')).toBe(true);
    await drag(a, b);
    await space('keyUp');
    expect(await view()).toMatchObject({ x: 0, y: 0 });
    expect(await page.evaluate(() => window.fixture.selectedCards())).toContain(ids.todo);
    await expect.poll(() => pressed('拖动画布')).toBe(true);
    await reloadWorkspace();
    await expect.poll(() => pressed('拖动画布')).toBe(true);
  });

  it('saves media immediately, preserves manual edits and keeps retrieved titles offline', async () => {
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['*youtube.com/*', '*spotify.com/*', '*douyin.com/*'] });
    const ids = await page.evaluate(() => {
      window.requests = [];
      window.fetch = url => new Promise(resolve => window.requests.push({ url, resolve }));
      const state = window.fixture.useWorkspaceStore.getState();
      return ['media', 'media', 'link'].map((kind, index) => state.createCard(kind, { x: 100 + 360 * index, y: 400 }));
    });
    const [first, second, link] = ids.map(card);
    await type(first + ' [aria-label="媒体链接"]', 'https://youtu.be/dQw4w9WgXcQ');
    await key('Enter');
    await expect.poll(() => find(first + ' iframe')).toBe(true);
    const title = first + ' [title="双击编辑标题"]';
    await doubleClick(await point(title, 0.2, 8));
    await type(first + ' input[aria-label="标题"]', '我的演出');
    await key('Enter');
    await type(second + ' [aria-label="媒体链接"]', 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
    await key('Enter');
    await type(link + ' [aria-label="链接地址"]', 'https://www.douyin.com/video/7356906132482428172');
    await key('Enter');
    await page.evaluate(() => {
      for (const { url, resolve } of window.requests) {
        resolve(url.includes('douyin') ? new Response('<meta property="og:title" content="旅行片段"><title>抖音</title>', {
          headers: { 'Content-Type': 'text/html' },
        }) : Response.json({ title: url.includes('spotify') ? '太聪明' : '迟到的标题' }));
      }
    });
    const names = () => page.evaluate(ids => ids.map(id => window.fixture.useWorkspaceStore.getState().cards[id]?.title), ids);
    const expected = ['我的演出', '太聪明', '旅行片段'];
    await expect.poll(names).toEqual(expected);
    await persisted();
    await reloadWorkspace();
    await expect.poll(() => page.evaluate(selectors => selectors.map(sel =>
      document.querySelector(sel + ' .card-title')?.textContent), [first, second, link])).toEqual(expected);
  });

  it('saves a shared short link without loading an iframe across reloads', async () => {
    const id = await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { value: false });
      return window.fixture.useWorkspaceStore.getState().createCard('media', { x: 750, y: 420 });
    });
    const root = card(id);
    const field = root + ' [aria-label="媒体链接"]';
    await expect.poll(() => find(field)).toBe(true);
    await type(field, '分享 https://v.douyin.com/abc123/ 打开抖音');
    expect(await page.evaluate(sel => document.querySelector(sel).textContent, root + ' .editor-save')).toBe('保存链接');
    await key('Enter');
    await expect.poll(() => find(root + ' a[href="https://v.douyin.com/abc123/"]')).toBe(true);
    await persisted();
    await reloadWorkspace();
    await expect.poll(() => find(root + ' a[href="https://v.douyin.com/abc123/"]')).toBe(true);
    expect(await find(root + ' iframe')).toBe(false);
  });

  it.each(['link', 'file'])('formats a media title before attaching a %s', async source => {
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['*bilibili.com/*'] });
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('media', { x: 750, y: 420 }));
    const root = card(id);
    const title = root + ' input[aria-label="标题"]';
    await expect.poll(() => find(title)).toBe(true);
    await type(title, '片段');
    await page.evaluate(sel => document.querySelector(sel).select(), title);
    const blue = '[aria-label="标题格式"] [aria-label="文字颜色：强调蓝"]';
    await expect.poll(() => find(blue)).toBe(true);
    const pos = await point(blue, 0.5, 10);
    await drag(pos, pos);
    expect(await find(title + ':focus')).toBe(true);
    if (source === 'link') {
      await type(root + ' [aria-label="媒体链接"]', 'https://www.bilibili.com/video/BV1GJ411x7h7');
      await key('Enter');
    } else {
      await page.evaluate((sel, bytes) => {
        const input = document.querySelector(sel);
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], 'sample.wav', { type: 'audio/wav' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, root + ' input[type=file]', wav(128));
    }
    await expect.poll(() => find(root + ' [data-media-player]')).toBe(true);
    expect((await persisted()).cards[id]).toMatchObject({ title: '片段', titleStyle: { color: 'blue' } });
    await reloadWorkspace();
    await expect.poll(() => find(root + ' [title="双击编辑标题"][style*="color"]')).toBe(true);
  });

  it('keeps ordinary card titles and captions at consistent type sizes', async () => {
    await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      s.createCard('document', { x: 160, y: 640, initialData: { viewMode: 'card', caption: '备注' } });
      s.createCard('color', { x: 460, y: 640, initialData: { name: '颜色' } });
    });
    await expect.poll(() => page.evaluate(() => {
      const styles = {};
      for (const el of document.querySelectorAll('[data-card-id] .card-title')) {
        const css = getComputedStyle(el);
        styles[el.closest('[data-card-id]').dataset.cardType] = [css.fontSize, css.fontWeight, css.lineHeight];
      }
      return styles;
    })).toMatchObject(Object.fromEntries(['document', 'link', 'todo', 'color'].map(k => [k, ['14px', '600', '20px']])));
    expect(await page.evaluate(() => [...new Set([...document.querySelectorAll('.card-caption')].map(el => getComputedStyle(el).fontSize))])).toEqual(['13px']);
  });

  it('fits the Douyin viewport without reloading or applying canvas zoom twice', async () => {
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['*douyin.com/*'] });
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('media', {
      x: 300, y: 120, initialData: { width: 240, mediaKind: 'video', url: 'https://www.douyin.com/video/7356906132482428172' },
    }));
    const sel = card(id) + ' iframe';
    await expect.poll(() => find(sel)).toBe(true);
    await page.evaluate(selector => {
      const iframe = document.querySelector(selector);
      iframe.dataset.original = 'yes';
      iframe.srcdoc = '<body style="margin:0"><main style="width:324px;height:720px"></main></body>';
    }, sel);
    for (const [width, zoom] of [[240, 1], [540, 0.75], [288, 1.5]]) {
      await page.evaluate((id, width, zoom) => {
        const s = window.fixture.useWorkspaceStore.getState();
        s.updateCard(id, { width });
        s.setViewport('home', { x: 0, y: 0, zoom });
      }, id, width, zoom);
      await expect.poll(() => page.evaluate(selector => {
        const player = document.querySelector(selector);
        const frame = player.getBoundingClientRect();
        const box = player.parentElement.getBoundingClientRect();
        const panel = player.contentDocument?.querySelector('main');
        return panel && panel.offsetWidth === player.clientWidth && panel.offsetHeight === player.clientHeight
          && player.dataset.original === 'yes' && player.scrolling === 'no'
          && Math.abs(frame.left - box.left) < 1 && Math.abs(frame.top - box.top) < 1
          && Math.abs(frame.width - box.width) < 1 && Math.abs(frame.height - box.height) < 1;
      }, sel)).toBe(true);
    }
  });

  it('fits legacy media, extreme resizing and long titles in narrow columns', async () => {
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['*bilibili.com/*'] });
    const [free, nested] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      const initialData = { mediaKind: 'video', url: 'https://www.bilibili.com/video/BV1GJ411x7h7',
        title: '旅途'.repeat(30) + 'a'.repeat(100), width: 96, minHeight: 600 };
      const columnId = s.createCard('column', { x: 700, y: 450, initialData: { width: 120 } });
      return [s.createCard('media', { x: 220, y: 350, initialData }), s.createCard('media', { columnId, initialData })];
    });
    const measure = id => page.evaluate(sel => {
      const frame = document.querySelector(sel);
      const title = frame.querySelector('[title="双击编辑标题"]');
      const player = frame.querySelector('[data-media-player]');
      return [frame.offsetWidth, frame.offsetHeight - player.offsetHeight, title.offsetHeight, title.parentElement.scrollWidth - title.parentElement.clientWidth];
    }, card(id));
    await expect.poll(() => find(card(nested))).toBe(true);
    expect((await measure(free))[0]).toBe(240);
    expect((await measure(free))[1]).toBeLessThan(90);
    expect((await measure(nested)).slice(2)).toEqual([20, 0]);
    for (const dx of [90, -250]) {
      const start = await point(card(free) + ' [data-corner]', 0.5, 8);
      await drag(start, { x: start.x + dx, y: start.y + 180 });
      const saved = (await persisted()).cards[free];
      expect(saved.width).toBe(dx > 0 ? 324 : 240);
      expect(saved.minHeight).toBeUndefined();
      expect((await measure(free))[1]).toBeLessThan(90);
    }
  });

  it('keeps card actions inside the canvas at the edges across zoom levels', async () => {
    const heading = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('heading', {
      x: 460, y: 520, initialData: { width: 96, text: '标题' },
    }));
    for (const id of [heading, ids.board, ids.left, ids.table, ids.todo, ids.image, ids.link]) {
      for (const [zoom, right] of [[1.5, false], [0.75, true]]) {
        await page.evaluate((id, zoom, right) => {
          const s = window.fixture.useWorkspaceStore.getState();
          const item = s.cards[id];
          const parent = item.columnId ? s.cards[item.columnId] : item;
          s.selectCards([id]);
          s.setViewport(s.activeBoardId, { zoom, y: 2 - parent.y * zoom,
            x: (right ? document.querySelector('[data-canvas-root]').clientWidth - 60 : 2) - parent.x * zoom });
        }, id, zoom, right);
        await expect.poll(() => page.evaluate(sel => {
          const bounds = document.querySelector('[data-canvas-root]').getBoundingClientRect();
          const el = document.querySelector(sel + ' [data-card-toolbar]');
          const box = el.getBoundingClientRect();
          return (getComputedStyle(el).opacity === '1' && box.left >= bounds.left && box.right <= bounds.right &&
            box.top >= bounds.top && box.bottom <= bounds.bottom) || [el.closest('[data-card-id]').dataset.cardType, getComputedStyle(el).opacity, box.left, box.top, box.right, box.bottom];
        }, card(id)), { message: id + ' zoom ' + zoom }).toBe(true);
      }
    }
  });

  it('uses the same pressed ink and surface for drawing tools and widths across themes', async () => {
    await click('[title="在画布上自由涂鸦"]');
    const bar = '[aria-label="涂鸦工具"]';
    await expect.poll(() => find(bar)).toBe(true);
    for (const [theme, tool, width] of [['light', '画笔', '中'], ['warm', '选择', '细'], ['dark', '橡皮', '粗']]) {
      await page.evaluate((selector, theme, tool, width) => {
        document.documentElement.dataset.theme = theme;
        const buttons = [...document.querySelectorAll(selector + ' button')];
        for (const label of [width, tool]) buttons.find(b => b.textContent.trim() === label).click();
      }, bar, theme, tool, width);
      await expect.poll(() => page.evaluate(selector => {
        const probe = document.createElement('span');
        probe.style.cssText = 'color:var(--accent-primary);background:var(--accent-primary-soft)';
        document.body.append(probe);
        const expected = getComputedStyle(probe);
        const active = [...document.querySelectorAll(selector + ' [aria-pressed=true]')].filter(b => b.textContent.trim()).map(b => {
          const css = getComputedStyle(b);
          return [b.textContent.trim(), css.color === expected.color, css.backgroundColor === expected.backgroundColor];
        });
        probe.remove();
        return active;
      }, bar)).toEqual([[tool, true, true], [width, true, true]]);
    }
  });

  it('fits a new table to the frame during resize and keeps custom column proportions', async () => {
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('table', { x: 750, y: 380 }));
    const root = card(id);
    const corner = root + ' [data-corner]';
    await expect.poll(() => find(corner)).toBe(true);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    const measure = () => page.evaluate(selector => {
      const frame = document.querySelector(selector);
      const table = frame.querySelector('table');
      const scroll = table.parentElement;
      return {
        width: frame.offsetWidth, height: frame.offsetHeight,
        overflow: scroll.scrollWidth - scroll.clientWidth,
        gap: frame.clientHeight - table.offsetHeight,
        columns: Array.from(table.rows[0].cells, cell => cell.getBoundingClientRect().width),
        rows: Array.from(table.rows, row => row.getBoundingClientRect().height),
      };
    }, root);
    const initial = await measure();
    expect(initial).toMatchObject({ width: 324, overflow: 0, gap: 0 });
    expect(initial.columns).toHaveLength(3);
    expect(initial.rows).toHaveLength(4);
    const divider = await point(root + ' [role=separator]', 0.5, 10);
    await drag(divider, { x: divider.x + 54, y: divider.y });
    await expect.poll(measure).toMatchObject({ width: 378, overflow: 0 });
    const custom = await measure();
    const start = await point(corner, 0.5, 8);
    const end = { x: start.x + 144, y: start.y + 144 };
    const mouse = params => page.command('Input.dispatchMouseEvent', { button: 'left', ...params });
    await mouse({ type: 'mousePressed', ...start, buttons: 1, clickCount: 1 });
    await mouse({ type: 'mouseMoved', ...end, buttons: 1 });
    await expect.poll(measure).toMatchObject({ width: 522, overflow: 0, gap: 0 });
    const expanded = await measure();
    expect(expanded.height).toBeGreaterThan(custom.height + 130);
    expanded.rows.slice(1).forEach((height, i) => expect(height).toBeGreaterThan(custom.rows[i + 1] + 20));
    expanded.columns.forEach((width, i) => {
      expect(width / (expanded.width - 2)).toBeCloseTo(custom.columns[i] / (custom.width - 2), 3);
    });
    await mouse({ type: 'mouseReleased', ...end, clickCount: 1 });
    await expect.poll(measure).toEqual(expanded);
    const smaller = await point(corner, 0.5, 8);
    await drag(smaller, { x: smaller.x - 198, y: smaller.y - 90 });
    await expect.poll(measure).toMatchObject({ width: 324, overflow: 0, gap: 0 });
    const shrunk = await measure();
    shrunk.rows.slice(1).forEach((height, i) => expect(height).toBeLessThan(expanded.rows[i + 1]));
    await key('z', 4);
    await expect.poll(measure).toEqual(expanded);
    await doubleClick(await point(root + ' td', 0.5, 8));
    expect(await find(root + ' td input:focus')).toBe(true);
    await key('Escape');
    const scaledDivider = await point(root + ' [role=separator]', 0.5, 10);
    await drag(scaledDivider, { x: scaledDivider.x + 30, y: scaledDivider.y });
    await expect.poll(measure).toMatchObject({ width: 552, overflow: 0, gap: 0 });
    expect((await measure()).columns[0]).toBeCloseTo(expanded.columns[0] + 30, 0);
    await doubleClick(await point(root + ' [role=separator]', 0.5, 10));
    await expect.poll(async () => (await measure()).columns[0]).toBeCloseTo(550 / 3, 1);
    const reset = await point(corner, 0.5, 8);
    await drag(reset, { x: reset.x - 480, y: reset.y - 180 });
    await expect.poll(measure).toMatchObject({ width: 170, height: initial.height, overflow: 0, gap: 0 });
  });

  it('edits a table on double click and preserves multiline paste, links and column resizing', async () => {
    const root = card(ids.table);
    const header = root + ' [aria-label="表头 1"]';
    const cell = root + ' [aria-label="第 1 行第 1 列"]';
    await doubleClick(await point(header, 0.08, 10));
    expect(await find(header + ':focus')).toBe(true);
    await page.evaluate(() => document.activeElement.select());
    await page.command('Input.insertText', { text: '地点' });
    await key('Escape');
    expect(await find(header + ':focus')).toBe(false);
    const start = await point(cell, 0.01, 10);
    await doubleClick(start);
    expect(await find(cell + ':focus')).toBe(true);
    await drag(start, { x: start.x + 40, y: start.y });
    expect(await page.evaluate(() => document.activeElement.selectionEnd - document.activeElement.selectionStart)).toBeGreaterThan(0);
    const accepted = await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', '"甲\n乙"\thttps://example.com/\n丙\t丁');
      const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(paste);
      return paste.defaultPrevented;
    });
    expect(accepted).toBe(true);
    await expect.poll(() => find(root + ' td a[href="https://example.com/"]')).toBe(true);
    expect((await persisted()).cards[ids.table]).toMatchObject({ x: 800, y: 210, headers: ['地点', ''],
      rows: [[{ text: '甲\n乙' }, { href: 'https://example.com/' }], [{ text: '丙' }, { text: '丁' }]] });
    const multi = await point(cell, 0.1, 10);
    await doubleClick(multi);
    expect(await find(cell + ':focus')).toBe(true);
    await key('Escape');
    await drag(multi, { x: multi.x + 44, y: multi.y });
    expect((await persisted()).cards[ids.table]).toMatchObject({ x: 846, y: 216 });
    const resize = await point(root + ' [role=separator]', 0.5, 9);
    await drag(resize, { x: resize.x + 30, y: resize.y });
    expect((await persisted()).cards[ids.table]).toMatchObject({ x: 846, y: 216, width: 354, columnWidths: [191, 161] });
    await click(root + ' [aria-label="编辑链接 第 1 行第 2 列"]');
    expect(await find(root + ' form input:focus')).toBe(true);
    await key('Escape');
    expect(await find(root + ' form')).toBe(false);
  });

  it('edits todo text on double click, keeps native selection and resumes dragging after Escape', async () => {
    const root = card(ids.todo);
    const item = root + ' textarea';
    const start = await point(item, 0.02, 9);
    const end = { x: start.x + 38, y: start.y };
    await doubleClick(start);
    expect(await find(item + ':focus')).toBe(true);
    await drag(start, end);
    expect(await page.evaluate(() => document.activeElement.selectionEnd - document.activeElement.selectionStart)).toBeGreaterThan(0);
    expect((await persisted()).cards[ids.todo]).toMatchObject({ x: 800, y: 60 });
    await key('Enter');
    expect(await find(root + ' [aria-label="第 2 项"]:focus')).toBe(true);
    await key('Backspace');
    expect(await find(root + ' [aria-label="第 2 项"]:focus')).toBe(true);
    await key('Escape');
    expect(await find(root + ' [aria-label="第 2 项"]:focus')).toBe(false);
    await drag(start, end, 1);
    expect((await persisted()).cards[ids.todo]).toMatchObject({ x: 838, y: 60 });
  });

  it('dismisses the due date on canvas and card presses without clearing a chosen date', async () => {
    const root = card(ids.todo);
    const trigger = root + ' button[aria-haspopup="dialog"][title="设置截止日期"]';
    const picker = root + ' input[type=date]';
    const press = async pos => drag(pos, pos);
    await press(await point(trigger, 0.5, 10));
    expect(await find(picker)).toBe(true);
    await press({ x: 1160, y: 560 });
    expect(await find(picker)).toBe(false);
    expect((await persisted()).cards[ids.todo].items[0].dueDate).toBeUndefined();
    await press(await point(trigger, 0.5, 10));
    await press(await point(root + ' [role=dialog] button', 0.5, 12));
    const date = (await persisted()).cards[ids.todo].items[0].dueDate;
    expect(date).toBeTruthy();
    if (!await find(picker)) await press(await point(trigger, 0.5, 10));
    expect(await find(picker)).toBe(true);
    await press(await point(root + ' [aria-label="清单标题"]', 0.1, 10));
    expect(await find(picker)).toBe(false);
    expect((await persisted()).cards[ids.todo].items[0].dueDate).toBe(date);
  });

  it('keeps todo controls clickable and drags wrapped text into a column after blur', async () => {
    const root = card(ids.todo);
    const field = label => root + ' [aria-label="' + label + '"]';
    await doubleClick(await point(field('清单标题'), 0.1, 10));
    expect(await find(field('清单标题') + ':focus')).toBe(true);
    expect(await find(field('加粗第 1 项'))).toBe(false);
    for (const label of ['完成第 1 项', '设置第 1 项截止日期']) {
      const pos = await point(field(label), 0.5, 8);
      await drag(pos, pos);
    }
    expect(await find(root + ' input[type=date]:focus')).toBe(true);
    await key('Escape');
    const item = field('第 1 项');
    await doubleClick(await point(item, 0.1, 10));
    expect(await find(item + ':focus')).toBe(true);
    await key('b', 4);
    await expect.poll(() => page.evaluate(sel => getComputedStyle(document.querySelector(sel)).fontWeight, item)).toBe('700');
    await page.command('Input.insertText', { text: '长待办自动换行'.repeat(8) });
    await expect.poll(() => page.evaluate(s => document.querySelector(s).clientHeight, item)).toBeGreaterThan(40);
    const blank = { x: 1160, y: 560 };
    await drag(blank, blank);
    expect(await find(item + ':focus')).toBe(false);
    await drag(await point(item, 0.1, 31), await point(card(ids.right) + ' header', 0.1, 4));
    expect((await persisted()).cards[ids.todo]).toMatchObject({
      columnId: ids.right, items: [{ done: false, bold: true, text: expect.stringContaining('长待办') }],
    });
  });

  it('offsets the raised card by one world grid step on a zoomed drop, with one undo and redo', async () => {
    const [moving, fixed] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      s.setViewport('home', { x: 0, y: 0, zoom: 0.75 });
      return [720, 1080].map(x => s.createCard('todo', { x, y: 540, initialData: { title: 'Task ' + x } }));
    });
    const coords = async () => {
      const { cards } = await persisted();
      return [moving, fixed].map(id => [cards[id].x, cards[id].y]);
    };
    const title = id => card(id) + ' [aria-label="清单标题"]';
    // Wait for the zoom transform to be painted before sampling either pointer coordinate.
    await expect.poll(() => page.evaluate(selector => document.querySelector(selector)?.getBoundingClientRect().width,
      card(moving))).toBe(180);
    const original = [[720, 540], [1080, 540]];
    const offset = [[1098, 558], [1080, 540]];
    expect(await coords()).toEqual(original);
    await drag(await point(title(moving), 0.1, 8), await point(title(fixed), 0.1, 8));
    await expect.poll(coords).toEqual(offset);
    await key('z', 2);
    await expect.poll(coords).toEqual(original);
    await key('z', 10);
    await expect.poll(coords).toEqual(offset);
    await reloadWorkspace();
    await expect.poll(() => page.evaluate(selector => document.querySelector(selector)?.getBoundingClientRect().width,
      card(fixed))).toBe(180);
    const corner = await point(card(fixed), 0, 0);
    expect(await point(card(moving), 0, 0)).toEqual({ x: corner.x + 13.5, y: corner.y + 13.5 });
  });

  it('reserves occupied positions on creation and rechecks when content heights become equal', async () => {
    const [bottom, next, upper, tall] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      const pos = { x: 790, y: 455 };
      return [s.createCard('todo', pos), s.createCard('todo', { x: 808, y: 473 }), s.createCard('todo', pos),
        s.createCard('todo', { ...pos, initialData: { items: [{ id: 'row', text: 'Read', done: false }] } })];
    });
    const coords = async () => {
      const { cards } = await persisted();
      return [bottom, next, upper, tall].map(id => [cards[id].x, cards[id].y]);
    };
    await expect.poll(coords).toEqual([[790, 455], [808, 473], [826, 491], [790, 455]]);
    await page.evaluate(id => window.fixture.useWorkspaceStore.getState().updateCard(id, { items: [] }), tall);
    await expect.poll(coords).toEqual([[790, 455], [808, 473], [826, 491], [844, 509]]);
  });

  it('moves a multi-selection together, connects cards and deletes the group via Trash', async () => {
    const before = await persisted();
    const lineIds = () => page.evaluate(() => [...document.querySelectorAll('[data-line-id]')].map(el => el.dataset.lineId).sort());
    expect(await lineIds()).toEqual([ids.line]);
    await click(card(ids.note) + ' [aria-label="连接箭头"]');
    await click(card(ids.image));
    await expect.poll(lineIds).toHaveLength(Object.keys(before.lines).length + 1);
    const added = (await lineIds()).filter(id => id !== ids.line);
    expect(added).toHaveLength(1);
    const connected = await persisted();
    expect(connected.lines[added[0]]).toMatchObject({ boardId: 'home', fromCardId: ids.note, toCardId: ids.image });
    const first = await point(card(ids.todo), 0.5, 5);
    await drag(first, first);
    const second = await point(card(ids.image), 0.5, 6);
    await drag(second, { x: second.x + 60, y: second.y + 35 }, 8);
    const selected = [ids.todo, ids.image].sort();
    expect(await page.evaluate(() => [...window.fixture.selectedCards()].sort())).toEqual(selected);
    const moved = await point(card(ids.todo), 0.5, 5);
    // Free-card drags snap to the 18px dot grid. From the image at (460, 400),
    // a +60,+35 pointer move lands on (522, 432): deltas 62 and 32.
    expect(moved.x - first.x).toBe(62);
    expect(moved.y - first.y).toBe(32);
    const movedGroup = await persisted();
    for (const id of selected) {
      expect(movedGroup.cards[id]).toMatchObject({ x: before.cards[id].x + 62, y: before.cards[id].y + 32 });
    }
    await drag(moved, await point('[data-trash-zone]', 0.5, 10));
    await expect.poll(() => find(card(ids.todo))).toBe(false);
    expect(await find(card(ids.image))).toBe(false);
    await expect.poll(lineIds).toEqual([ids.line]);
    const after = await persisted();
    expect(Object.keys(after.cards).sort()).toEqual(Object.keys(before.cards).filter(id => !selected.includes(id)).sort());
    expect(after.lines).toEqual(before.lines);
    expect(after.trash).toHaveLength(before.trash.length + 1);
    const [entry] = after.trash;
    expect(entry.originBoardId).toBe('home');
    expect([...entry.rootCardIds].sort()).toEqual(selected);
    expect(Object.keys(entry.cards).sort()).toEqual(selected);
    expect(entry.lines).toEqual({ [added[0]]: connected.lines[added[0]] });
  });

  it('accepts local images through the drawer, external drop and clipboard while offline', async () => {
    const backup = () => page.evaluate(async () => JSON.parse(await window.fixture.exportBackup()));
    const before = await backup();
    const sourceAsset = before.assets.find(asset => asset.id === before.snapshot.cards[ids.image].assetId);
    const data = sourceAsset.dataUrl;
    const path = join(chrome.profile, 'local-photo.png');
    await writeFile(path, Buffer.from(data.split(',')[1], 'base64'));
    const canvas = '[data-canvas-world]';
    const decodedIds = scope => page.evaluate(scope => [...document.querySelectorAll(scope + ' [data-card-type=image]')]
      .filter(el => {
        const img = el.querySelector('img');
        return img?.naturalWidth === 96 && img.naturalHeight === 64;
      })
      .map(el => el.dataset.cardId).sort(), scope);
    async function dropFile(position) {
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await page.command('Input.dispatchDragEvent', {
          type, ...position, data: { items: [], files: [path], dragOperationsMask: 1 },
        });
      }
    }
    async function addedImage(scope, previousIds) {
      await expect.poll(() => decodedIds(scope)).toHaveLength(previousIds.length + 1);
      const current = await decodedIds(scope);
      const added = current.filter(id => !previousIds.includes(id));
      expect(added).toHaveLength(1);
      expect(current).toEqual([...previousIds, ...added].sort());
      return added[0];
    }

    await page.command('Network.enable');
    await page.command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect.poll(() => decodedIds(canvas)).toEqual([ids.image]);
    await click('button[data-canvas-overlay]');
    await expect.poll(() => find(unsortedPanel)).toBe(true);
    await dropFile(await point(unsortedPanel, 0.5, 150));
    const drawerId = await addedImage(unsortedPanel, []);
    expect((await persisted()).cards[drawerId]).toMatchObject({ boardId: 'unsorted', type: 'image' });
    await click(unsortedPanel + ' li:has(' + card(drawerId) + ') [aria-label="移至当前看板"]');
    await expect.poll(() => decodedIds(canvas)).toEqual([ids.image, drawerId].sort());
    expect(await find(unsortedPanel + ' ' + card(drawerId))).toBe(false);
    await panelButton('关闭');
    await expect.poll(() => find(unsortedPanel)).toBe(false);

    await dropFile(await point('[data-canvas-root]', 0.8, 600));
    const droppedId = await addedImage(canvas, [ids.image, drawerId]);
    await page.evaluate(data => {
      const bytes = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], 'clipboard.png', { type: 'image/png' }));
      const root = document.querySelector('[data-canvas-root]');
      root.focus();
      root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, data);
    const pastedId = await addedImage(canvas, [ids.image, drawerId, droppedId]);
    const addedIds = [drawerId, droppedId, pastedId];
    const after = await backup();
    expect(Object.keys(after.snapshot.cards).sort()).toEqual([...Object.keys(before.snapshot.cards), ...addedIds].sort());
    for (const id of addedIds) {
      const image = after.snapshot.cards[id];
      expect(image).toMatchObject({ id, type: 'image', boardId: 'home', columnId: null, naturalWidth: 96, naturalHeight: 64 });
      expect(after.assets.find(asset => asset.id === image.assetId)).toMatchObject({ mimeType: 'image/png', dataUrl: data });
    }
  });

  async function activate(id) {
    await page.evaluate(id => {
      document.activeElement.blur();
      window.fixture.useWorkspaceStore.getState().selectCards([id]);
    }, id);
    await key('Enter');
  }

  it('opens selected cards without hijacking fields, cancels link edits and navigates table cells', async () => {
    await activate(ids.link);
    const url = card(ids.link) + ' [aria-label="链接地址"]';
    expect(await find(url + ':focus')).toBe(true);
    const before = (await persisted()).cards[ids.link].url;
    await type(url, 'discard.test');
    await key('Escape');
    expect((await persisted()).cards[ids.link].url).toBe(before);
    expect(await find(url)).toBe(false);
    await activate(ids.table);
    expect(await find(card(ids.table) + ' th input:focus')).toBe(true);
    await key('Tab');
    expect(await find(card(ids.table) + ' td input:focus')).toBe(true);
    await key('Enter', 8);
    expect(await find(card(ids.table) + ' th input:focus')).toBe(true);
    await key('Enter');
    expect(await find(card(ids.table) + ' td input:focus')).toBe(true);
    await key('Escape');
    await activate(ids.left);
    expect(await find('[aria-label="分栏标题"]:focus')).toBe(true);
  });

  it('opens an untitled document ready to type and preserves authored titles', async () => {
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('document', { x: 650, y: 460 }));
    const root = card(id) + ' [data-document-view]';
    const title = 'dialog[open] [aria-label="文档标题"]';
    const open = async () => {
      await doubleClick(await point(root, 0.5, 30));
      await expect.poll(() => find(title + ':focus')).toBe(true);
      return page.evaluate(selector => {
        const input = document.querySelector(selector);
        return [input.value, getComputedStyle(input, '::placeholder').opacity];
      }, title);
    };
    expect(await open()).toEqual(['', '0']);
    await type('dialog[open] [aria-label="正文"]', '正文草稿');
    await key('Escape');
    expect((await persisted()).cards[id]).toMatchObject({ title: '未命名文档', body: '正文草稿' });
    expect(await open()).toEqual(['', '0']);
    await page.command('Input.insertText', { text: '项目计划' });
    await key('Escape');
    expect((await open())[0]).toBe('项目计划');
    await key('Escape');
  });

  it('activates titles, samples, media, documents, sketches, images and nested boards', async () => {
    const created = await page.evaluate(() => {
      const state = window.fixture.useWorkspaceStore.getState();
      return Object.fromEntries(['heading', 'color', 'media', 'document', 'sketch'].map((type, i) =>
        [type, state.createCard(type, { x: 350 + i * 40, y: 500, initialData: type === 'heading' ? { text: 'Heading' } : {} })]));
    });
    for (const type of ['heading', 'color', 'media']) {
      await activate(created[type]);
      expect(await find(card(created[type]) + ' input:focus')).toBe(true);
      await key('Escape');
    }
    for (const id of [created.document, created.sketch, ids.image]) {
      await activate(id);
      await expect.poll(() => find('dialog[open]')).toBe(true);
      await click('dialog[open] [aria-label="关闭"]');
      await expect.poll(() => find('dialog[open]')).toBe(false);
    }
    await activate(ids.board);
    await expect.poll(() => page.evaluate(() => window.fixture.useWorkspaceStore.getState().activeBoardId)).toBe(ids.nested);
  });

  it('shows one single-line toolbar when hovering a multi-selected sketch', async () => {
    const [a, b] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      const ids = [800, 1100].map(x => s.createCard('sketch', { x, y: 480 }));
      s.updateCard(ids[1], { width: 96 });
      s.selectCards(ids);
      return ids;
    });
    for (const id of [a, b]) {
      await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await point(card(id), 0.5, 40) });
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-card-type=sketch] [data-card-toolbar]')]
        .filter(el => getComputedStyle(el).opacity === '1')
        .map(el => [el.closest('[data-card-id]').dataset.cardId,
          [...el.querySelectorAll('button')].every(btn => btn.scrollHeight <= btn.clientHeight)]))).toEqual([[id, true]]);
    }
  });

  it('marks the current heading size and alignment with a soft fill in each theme', async () => {
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('heading', {
      x: 460, y: 520, initialData: { text: '标题', level: 3, align: 'left' },
    }));
    const root = card(id);
    for (const [theme, level, align] of [['light', '三级标题', '左对齐'], ['warm', '二级标题', '居中'], ['dark', '一级标题', '右对齐']]) {
      await page.evaluate(mode => { document.documentElement.dataset.theme = mode; }, theme);
      for (const label of [level, align]) await click(root + ' button[aria-label="' + label + '"]');
      await expect.poll(() => page.evaluate(selector => {
        const probe = document.createElement('span');
        probe.style.cssText = 'color:var(--accent-primary);background:var(--accent-primary-soft)';
        document.body.append(probe);
        const expected = getComputedStyle(probe);
        const active = [...document.querySelectorAll(selector + ' [role=group] button[aria-pressed=true]')].map(button => {
          const css = getComputedStyle(button);
          return [button.ariaLabel, css.color === expected.color, css.backgroundColor === expected.backgroundColor, css.boxShadow];
        });
        probe.remove();
        return active;
      }, root)).toEqual([[level, true, true, 'none'], [align, true, true, 'none']]);
    }
  });

  it('reflects note color and highlight and clears just the selected text', async () => {
    await activate(ids.note);
    await page.evaluate(root => {
      const text = document.querySelector(root + ' [contenteditable=true] p').firstChild;
      getSelection().setBaseAndExtent(text, 0, text, 4);
    }, card(ids.note));
    for (const label of ['文字颜色：强调蓝', '背景高亮：黄色']) {
      const selector = '[aria-label="' + label + '"]';
      const pos = await point(selector, 0.5, 10);
      await drag(pos, pos);
      await expect.poll(() => find(selector + '[aria-pressed=true]')).toBe(true);
    }
    const html = async () => (await persisted()).cards[ids.note].html;
    expect(await html()).toContain('data-color="blue" data-hl="yellow"');
    await click('[aria-label="清除格式"]');
    expect(await html()).toBe('<p>Bird <strong>migration</strong></p>');
  });

  it('formats native fields without losing focus or changing their plain text', async () => {
    for (const [id, label, scope] of [[ids.todo, '第 1 项', '整项'], [ids.table, '第 1 行第 1 列', '整格'],
      [ids.table, '表头 1', '整格'], [ids.image, '图片说明', '说明']]) {
      const input = card(id) + ' [aria-label="' + label + '"]';
      await page.evaluate(selector => {
        const el = document.querySelector(selector);
        el.focus();
        el.select();
      }, input);
      const toolbar = '[aria-label="' + scope + '格式"]';
      await expect.poll(() => find(toolbar), { message: input }).toBe(true);
      for (const name of ['加粗', '文字颜色：链接红', '背景高亮：青色']) {
        const action = toolbar + ' [aria-label="' + name + '"]';
        const pos = await point(action, 0.5, 10);
        await drag(pos, pos);
        expect(await find(input + ':focus')).toBe(true);
        expect(await find(action + '[aria-pressed=true]')).toBe(true);
      }
      await key('Escape');
      await expect.poll(() => find(toolbar)).toBe(false);
    }
    await doubleClick(await point(card(ids.left) + ' header', 0.5, 10));
    await page.evaluate(() => document.querySelector('[aria-label="分栏标题"]').select());
    await expect.poll(() => find('[aria-label="标题格式"]')).toBe(true);
    await click('[aria-label="文字颜色：强调蓝"]');
    await key('Enter');
    const { cards } = await persisted();
    expect(cards[ids.left].textStyle).toEqual({ color: 'blue' });
    const style = { bold: true, color: 'crimson', hl: 'cyan' };
    expect(cards[ids.todo].items[0]).toMatchObject({ ...style, text: 'Binoculars', done: true });
    expect(cards[ids.table].rows[0][0]).toMatchObject({ ...style, text: 'Observatory' });
    expect(cards[ids.table].headerStyles[0]).toEqual(style);
    expect(cards[ids.image].textStyle).toEqual(style);
  });

  it('reflects bold at the caret, across mixed text and after toolbar and shortcut toggles', async () => {
    await activate(ids.note);
    const root = card(ids.note);
    const button = root + ' [aria-label="加粗"]';
    const pressed = () => page.evaluate(sel => document.querySelector(sel).getAttribute('aria-pressed'), button);
    const select = mode => page.evaluate((root, mode) => {
      const p = document.querySelector(root + ' [contenteditable=true] p');
      const selection = window.getSelection();
      if (mode === 'mixed') selection.selectAllChildren(p);
      else selection.collapse(mode === 'strong' ? p.querySelector('strong').firstChild : p.firstChild, 1);
    }, root, mode);
    await select('plain');
    await expect.poll(pressed).toBe('false');
    await select('strong');
    await expect.poll(pressed).toBe('true');
    await select('mixed');
    await expect.poll(pressed).toBe('mixed');
    await select('plain');
    await expect.poll(pressed).toBe('false');
    await key('b', 2);
    await expect.poll(pressed).toBe('true');
    await click(button);
    await expect.poll(pressed).toBe('false');
  });

  it('wraps selected rich text, inserts dates and preserves formatting through a theme change', async () => {
    await activate(ids.note);
    const edit = card(ids.note) + ' [contenteditable=true]';
    expect(await find(edit + ':focus')).toBe(true);
    await page.evaluate(s => window.getSelection().selectAllChildren(document.querySelector(s + ' p')), edit);
    await key('(');
    const html = async () => (await persisted()).cards[ids.note].html;
    expect(await html()).toContain('(Bird <strong>migration</strong>)');
    await page.command('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ';', code: 'Semicolon', modifiers: 2 });
    expect(await html()).toMatch(/\d{4}-\d{2}-\d{2}/);
    await page.evaluate(s => window.getSelection().selectAllChildren(document.querySelector(s + ' strong')), edit);
    await key('h', 10);
    expect(await html()).toContain('data-hl="yellow"');
    await key('h', 10);
    expect(await html()).not.toContain('data-hl="yellow"');
    await key('h', 10);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await key('Escape');
    expect(await html()).toContain('data-hl="yellow"');
  });

  it('pastes a checklist in one edit and respects native composition', async () => {
    await activate(ids.todo);
    await key('Enter');
    await page.evaluate(() => {
      const field = document.activeElement;
      field.select();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '- [x] 订票\n- [ ] 出发\n3. 返程');
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    const items = async () => (await persisted()).cards[ids.todo].items;
    expect(await items()).toMatchObject([{ text: '订票', done: true }, { text: '出发', done: false }, { text: '返程', done: false }]);
    await key('Enter', 2);
    expect((await items())[2].done).toBe(true);
    await page.evaluate(() => document.activeElement.setSelectionRange(1, 1));
    await key('Enter');
    expect((await items()).map(i => i.text)).toEqual(['订票', '出发', '返', '程']);
    await key('Escape');
    await key('z', 2);
    expect((await items()).map(i => i.text)).toEqual(['订票', '出发', '返程']);
  });

  it('keeps text, highlights and connectors legible in all three themes', async () => {
    const problems = await page.evaluate((accents, samples, connectorColors) => {
      const root = document.documentElement;
      const css = getComputedStyle(root);
      const read = name => css.getPropertyValue('--' + name).trim();
      const issues = [];
      function luminance(name) {
        const [r, g, b] = read(name).slice(1).match(/../g).map(value => {
          const c = parseInt(value, 16) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function contrast(a, b, minimum) {
        const x = luminance(a), y = luminance(b);
        const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        if (!(ratio >= minimum)) issues.push([root.dataset.theme, a, b, ratio]);
      }
      for (const mode of ['light', 'warm', 'dark']) {
        root.dataset.theme = mode;
        for (const tint of ['slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve']) {
          for (const ink of ['primary', 'secondary', 'heading-accent', 'link']) {
            for (const step of ['', '-1', '-2', '-3', '-4', '-5', '-6', '-7', '-8']) contrast('text-' + ink + step, 'tint-' + tint, 4.5);
          }
        }
        // Visual separation targets for the backgrounds, independent of text contrast.
        contrast('hl-cyan-bg', 'tint-teal', 1.2);
        if (mode === 'dark') contrast('hl-black-bg', 'bg-card', 2);
        for (const key of ['black', 'yellow', 'cyan']) {
          for (const step of ['', '-1', '-2', '-3', '-4', '-5', '-6', '-7', '-8']) contrast('hl-' + key + '-bg' + step, 'hl-' + key + '-fg', 4.5);
        }
        for (const key of accents) {
          const token = 'icon-' + key;
          contrast(token, 'bg-card', 3);
          if (mode === 'light') contrast(token, luminance(token) > 0.179 ? 'swatch-ink-dark' : 'swatch-ink-light', 4.5);
          if (mode === 'light' && read('icon-' + key).toUpperCase() !== samples[key]) issues.push(key);
        }
        for (const { token, fallback } of connectorColors) {
          contrast(token.slice(2), 'bg-canvas', 3);
          if (mode === 'light' && read(token.slice(2)).toUpperCase() !== fallback) issues.push(token);
        }
      }
      return issues;
    }, accents, samples, connectorColors);
    expect(problems).toEqual([]);
  });

  async function hoverShade(label, number) {
    const selector = '[aria-label="' + label + '"]';
    const shade = '[aria-label="' + label + ' · ' + number + '"]';
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await point(selector, 0.5, 10) });
    await expect.poll(() => find(shade), { message: label }).toBe(true);
    expect(await page.evaluate(selector => {
      const group = document.querySelector(selector).parentElement;
      const rect = group.getBoundingClientRect();
      return [group.childElementCount, rect.left >= 0 && rect.right <= innerWidth, group.scrollWidth <= group.clientWidth];
    }, shade)).toEqual([8, true, true]);
    const pos = await point(shade, 0.5, 12);
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...pos });
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 210)));
    expect(await find(shade)).toBe(true);
    await drag(pos, pos);
    await expect.poll(() => find(shade)).toBe(false);
  }

  it('opens nearby shades on long press without applying the main color and on ArrowDown', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    const main = '[aria-label="顶部色条：野玫瑰"]';
    const shade = '[aria-label="顶部色条：野玫瑰 · 3"]';
    const touch = async (selector, hold) => {
      const pos = await point(selector, 0.5, 12);
      await page.command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pos] });
      if (hold) await expect.poll(() => find(shade), { timeout: 2000 }).toBe(true);
      await page.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await page.command('Emulation.setTouchEmulationEnabled', { enabled: true });
    await touch(main, true);
    expect((await persisted()).cards[ids.note].topStripColor).toBeUndefined();
    await touch(shade, false);
    await expect.poll(async () => (await persisted()).cards[ids.note].topStripColor).toBe('#F36A61');
    await page.evaluate(selector => document.querySelector(selector).focus(), main);
    await key('ArrowDown');
    await expect.poll(() => find('[aria-label="顶部色条：野玫瑰 · 1"]:focus')).toBe(true);
    await key('Escape');
    expect(await find(main + ':focus')).toBe(true);
  });

  it('shows the card label hint promptly and cancels short hovers', async () => {
    const toolbar = card(ids.note) + ' [data-card-toolbar] ';
    const labels = toolbar + '[aria-label="卡片标签"]';
    const hover = position => page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position });
    await page.evaluate(id => window.fixture.useWorkspaceStore.getState().selectCards([id]), ids.note);
    await expect.poll(() => page.evaluate(sel => document.querySelector(sel).getBoundingClientRect().top, labels)).toBeGreaterThan(0);
    const center = await point(labels, 0.5, 12);
    const away = { x: 1, y: 1 };
    await hover(center);
    await hover(away);
    await new Promise(resolve => setTimeout(resolve, 260));
    expect(await find('[role=tooltip]')).toBe(false);
    await hover(center);
    expect(await find('[role=tooltip]')).toBe(false);
    await expect.poll(() => page.evaluate(() => document.querySelector('[role=tooltip]')?.textContent),
      { interval: 20, timeout: 450 }).toBe('卡片标签');
    expect(await find(labels + '[title]')).toBe(false);
    await hover(await point(toolbar + '[aria-label="复制样式"]', 0.5, 12));
    await expect.poll(() => page.evaluate(() => document.querySelector('[role=tooltip]')?.textContent)).toContain('Ctrl+Shift+C');
    await hover(away);
    expect(await find('[role=tooltip]')).toBe(false);
  });

  it('uses nearby shades in labels and swatch cards', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片标签"]');
    await page.command('Input.insertText', { text: '珊瑚色' });
    await hoverShade('标签颜色：野玫瑰', 1);
    await key('Enter');
    expect((await persisted()).cards[ids.note].labels[0].color).toBe('#FA9994');
    await key('Escape');
    const id = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('color', { x: 680, y: 410 }));
    await click(card(id) + ' button[aria-label="卡片样式"]');
    await hoverShade('色卡颜色：野玫瑰', 7);
    expect((await persisted()).cards[id].hex).toBe('#92264D');
  });

  it('uses nearby shades for sketch pens and photo annotations in modal dialogs', async () => {
    const sketch = await page.evaluate(() => window.fixture.useWorkspaceStore.getState().createCard('sketch', { x: 670, y: 400 }));
    for (const id of [sketch, ids.image]) {
      await activate(id);
      await expect.poll(() => find('dialog[open]')).toBe(true);
      if (id === ids.image) await click('dialog[open] button[aria-label="图上标注"]');
      await hoverShade('红', 5);
      const area = id === ids.image ? '[aria-label="标注区域"]' : '[aria-label="绘制区域"]';
      await drag(await point(area, 0.3, 70), await point(area, 0.7, 100));
      await expect.poll(() => find('dialog[open] path[stroke="#C53350"]')).toBe(true);
      if (id === ids.image) await click('dialog[open] [aria-label="放弃"]');
      await click('dialog[open] [aria-label="关闭"]');
      await expect.poll(() => find('dialog[open]')).toBe(false);
    }
  });

  it('uses nearby shades for freehand canvas strokes', async () => {
    await click('[title="在画布上自由涂鸦"]');
    await hoverShade('蓝', 3);
    await drag({ x: 540, y: 440 }, { x: 695, y: 555 });
    expect(await find('[aria-label="涂鸦画布"] path[stroke="#488FEC"]')).toBe(true);
  });

  it('offers nearby shades without committing on hover and keeps the main palette open', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    const main = '[aria-label="顶部色条：野玫瑰"]';
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await point(main, 0.5, 12) });
    const panel = '[aria-label="顶部色条：野玫瑰相近色"]';
    await expect.poll(() => find(panel)).toBe(true);
    expect((await persisted()).cards[ids.note].topStripColor).toBeUndefined();
    await key('Escape');
    expect(await find(panel)).toBe(false);
    expect(await find(main)).toBe(true);
    await page.command('Emulation.setDeviceMetricsOverride', { width: 280, height: 490, deviceScaleFactor: 1, mobile: false });
    await expect.poll(async () => (await point(main, 0.5, 12)).x < 280).toBe(true);
    await hoverShade('背景底色：樱粉', 1);
    const paper = (await persisted()).cards[ids.note].tint;
    expect(paper).toMatch(/^#[0-9a-f]{6}$/i);
    await hoverShade('顶部色条：野玫瑰', 8);
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: paper, topStripColor: '#711E42' });
    await hoverShade('配套颜色：海湾蓝', 3);
    expect((await persisted()).cards[ids.note].topStripColor).toBe('#488FEC');
    await click(main);
    expect((await persisted()).cards[ids.note].topStripColor).toBe('rose');
  });

  it('applies nearby shades to the note selection and to a table field', async () => {
    await activate(ids.note);
    await page.evaluate(root => {
      const text = document.querySelector(root + ' [contenteditable=true] p').firstChild;
      getSelection().setBaseAndExtent(text, 0, text, 4);
    }, card(ids.note));
    await hoverShade('文字颜色：链接红', 8);
    await hoverShade('背景高亮：黄色', 6);
    expect((await persisted()).cards[ids.note].html).toContain('data-color="crimson-8" data-hl="yellow-7"');
    await key('Escape');
    await page.evaluate(selector => {
      const el = document.querySelector(selector);
      el.focus();
      el.select();
    }, card(ids.table) + ' [aria-label="表头 1"]');
    await expect.poll(() => find('[aria-label="整格格式"]')).toBe(true);
    await hoverShade('文字颜色：强调蓝', 3);
    expect((await persisted()).cards[ids.table].headerStyles[0].color).toBe('blue-2');
  });

  it('offers nearby shades for board icons and connector arrows', async () => {
    await click(card(ids.board) + ' [aria-label="更换图标与颜色"]');
    await hoverShade('野玫瑰', 7);
    expect((await persisted()).boards[ids.nested].iconColor).toBe('#92264D');
    await key('Escape');
    await page.evaluate(id => window.fixture.useWorkspaceStore.getState().selectLine(id), ids.line);
    await hoverShade('玫红', 3);
    expect((await persisted()).lines[ids.line].color).toBe('#F36A61');
    expect(await find('marker[id$="-F36A61"] path[fill="#F36A61"]')).toBe(true);
  });

  it('saves the selected paper, strip and label independently', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    expect(await page.evaluate(() => [...document.querySelectorAll('[role=dialog] [role=group] p[title]')]
      .map(el => el.textContent))).toEqual(['底色', '色条', '组合']);
    await click('[aria-label="背景底色：薄荷青"]');
    await click('[aria-label="顶部色条：鸢尾紫"]');
    expect(await find('[aria-label="标签文字"]')).toBe(false);
    await click(card(ids.note) + ' button[aria-label="卡片标签"]');
    await page.command('Input.insertText', { text: '调色' });
    await click('[aria-label="标签颜色：松石青"]');
    expect(await find('[aria-label="标签文字"]:focus')).toBe(true);
    await key('Enter');
    expect((await persisted()).cards[ids.note]).toMatchObject({
      tint: 'teal', topStripColor: 'plum', labels: [{ text: '调色', color: 'teal' }],
    });
  });

  it('reuses workspace labels across boards and removes only the current assignment', async () => {
    await page.evaluate(id => {
      window.fixture.useWorkspaceStore.getState().updateCard(id, { labels: [{ id: 'source', text: 'Design', color: '#127A84' }] });
    }, ids.hidden);
    for (const id of [ids.board, ids.left, ids.todo]) {
      await click(card(id) + ' button[aria-label="卡片标签"]');
      expect(await find('[aria-label="添加标签：重要"]')).toBe(false);
      await page.command('Input.insertText', { text: 'design' });
      await key('Enter');
      const labels = (await persisted()).cards[id].labels;
      expect(labels).toMatchObject([{ text: 'Design', color: '#127A84' }]);
      expect(labels[0].id).not.toBe('source');
      await page.command('Input.insertText', { text: 'Design' });
      await key('Enter');
      expect((await persisted()).cards[id].labels).toHaveLength(1);
      await click('button[aria-label="移除标签：Design"]');
      expect((await persisted()).cards[id].labels).toEqual([]);
      await key('Escape');
    }
    expect((await persisted()).cards[ids.hidden].labels[0].id).toBe('source');
  });

  it('aligns custom color controls and saves independent and paired paper colors', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    const pick = (label, value) => page.evaluate((label, value) => {
      const input = document.querySelector('input[aria-label="自定义' + label + '"]');
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.blur();
      return input.getBoundingClientRect().left;
    }, label, value);
    const x = await pick('背景底色', '#132435');
    expect(await pick('顶部色条', '#abc123')).toBe(x);
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: '#132435', topStripColor: '#abc123' });
    await expect.poll(() => page.evaluate(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [style.backgroundColor, style.color];
    }, card(ids.note))).toEqual(['rgb(19, 36, 53)', 'rgb(255, 255, 255)']);
    expect(await pick('底色与色条', '#0000ff')).toBe(x);
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: '#d1d1ff', topStripColor: '#0000ff' });
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    await key('z', 2);
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: '#132435', topStripColor: '#abc123' });
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    await click('[aria-label="重置"]');
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: 'default', topStripColor: 'none' });
  });

  it('applies a matching paper and strip as one undoable change', async () => {
    await click(card(ids.note) + ' button[aria-label="卡片样式"]');
    await click('[aria-label="配套颜色：海湾蓝"]');
    expect((await persisted()).cards[ids.note]).toMatchObject({ tint: 'sky', topStripColor: 'blue' });
    await key('Escape');
    await key('z', 2);
    const restored = (await persisted()).cards[ids.note];
    expect(restored.tint).toBeUndefined();
    expect(restored.topStripColor).toBeUndefined();
  });

  it('keeps the styled card visible and fits the color panel on narrow screens', async () => {
    await click(card(ids.left) + ' button[aria-label="分栏样式"]');
    const fits = () => page.evaluate(id => {
      const panel = document.querySelector('[role=dialog]');
      const box = panel.getBoundingClientRect();
      const card = document.querySelector('[data-card-id="' + id + '"]').getBoundingClientRect();
      return { beside: box.left >= card.right, fits: box.left >= 0 && box.right <= innerWidth && panel.scrollWidth === panel.clientWidth };
    }, ids.left);
    expect(await fits()).toEqual({ beside: true, fits: true });
    await page.command('Emulation.setDeviceMetricsOverride', { width: 320, height: 460, deviceScaleFactor: 1, mobile: false });
    await expect.poll(fits).toMatchObject({ fits: true });
  });

  it('keeps workspace dialogs and their close controls usable on a narrow screen', async () => {
    const resize = (width, height) => page.command('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
    const fits = () => page.evaluate(() => {
      const modal = document.querySelector('dialog[open]');
      if (!modal) return false;
      const box = modal.getBoundingClientRect();
      const close = modal.querySelector('[aria-label="关闭"]');
      const rect = close.getBoundingClientRect();
      return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth &&
        [...modal.querySelectorAll(':scope > div, :scope > header')].every(el => el.scrollWidth <= el.clientWidth) &&
        close.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    });
    for (const action of ['搜索', '备份', '导出', '快捷键']) {
      await click('header [aria-label="' + action + '"]');
      await expect.poll(() => find(dialog)).toBe(true);
      await resize(360, 480);
      await expect.poll(fits, { message: action }).toBe(true);
      if (action === '搜索') {
        const top = () => page.evaluate(() => document.querySelector('dialog[open] input').getBoundingClientRect().top);
        const initial = await top();
        await page.command('Input.insertText', { text: 'Bird' });
        await expect.poll(() => find(dialog + ' [role=option]')).toBe(true);
        expect(await top()).toBe(initial);
      }
      if (action === '备份') await click('#tab-milanote');
      await page.evaluate(() => {
        const content = document.querySelector('dialog[open] > div');
        content.scrollTop = content.scrollHeight;
      });
      await expect.poll(fits, { message: action }).toBe(true);
      await click(dialog + ' [aria-label="关闭"]');
      await expect.poll(() => find(dialog)).toBe(false);
      await resize(1440, 980);
    }
  });

  it('uses consistent type for menus, card titles, body text, counts and dialog headings', async () => {
    const metrics = selector => page.evaluate(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [style.fontSize, style.lineHeight, style.fontWeight];
    }, selector);
    expect(await metrics('header [aria-label="导出"]')).toEqual(['14px', '20px', '400']);
    expect(await metrics('[aria-label="看板工具"] button')).toEqual(['12px', '16px', '500']);
    expect(await metrics(card(ids.left) + ' header [title="双击重命名分栏"]')).toEqual(['16px', '22px', '600']);
    expect(await metrics(card(ids.left) + ' header .tabular-nums')).toEqual(['12px', '16px', '400']);
    expect(await metrics(card(ids.todo) + ' [aria-label="清单标题"]')).toEqual(['14px', '20px', '600']);
    for (const selector of [card(ids.note) + ' [aria-label="笔记"]', card(ids.todo) + ' textarea', card(ids.table) + ' td input']) {
      expect(await metrics(selector)).toEqual(['14px', '22px', '400']);
    }
    await click('header [aria-label="搜索"]');
    await expect.poll(() => find(dialog + ' [role=combobox]:focus')).toBe(true);
    expect(await find(dialog + ' h2')).toBe(false);
    await key('Escape');
    await expect.poll(() => find(dialog)).toBe(false);
    await click('header [aria-label="备份"]');
    await expect.poll(() => find(dialog + ' h2')).toBe(true);
    expect(await metrics(dialog + ' h2')).toEqual(['18px', '26px', '600']);
  });

  it('navigates the canvas context menu by row and creates at the original right-click point', async () => {
    const menu = '[data-context-menu]';
    const focus = () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
    const position = await point('[data-canvas-root]', 0.92, 720);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.command('Input.dispatchMouseEvent', { type, ...position, button: 'right', clickCount: 1 });
    }
    await expect.poll(focus).toBe('新建笔记');
    const layout = await page.evaluate(selector => {
      const menu = document.querySelector(selector);
      const box = menu.getBoundingClientRect();
      return {
        right: box.right, bottom: box.bottom,
        items: menu.querySelectorAll('[role=menuitem]').length,
        outline: getComputedStyle(document.activeElement).outlineStyle,
      };
    }, menu);
    expect(layout).toMatchObject({ items: 14, outline: 'none' });
    expect(layout.right).toBeLessThan(position.x);
    expect(layout.bottom).toBeLessThan(position.y);
    await key('ArrowRight');
    expect(await focus()).toBe('新建待办');
    expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).toBe('solid');
    await key('ArrowDown');
    expect(await focus()).toBe('新建文档');
    await key('ArrowLeft');
    await key('ArrowDown');
    await key('ArrowDown');
    expect(await focus()).toBe('新建分栏');
    await key('ArrowRight');
    expect(await focus()).toBe('新建子看板');
    await key('ArrowDown');
    expect(await focus()).toBe('粘贴为纯文本');
    await key('ArrowDown');
    expect(await focus()).toBe('适配画布');
    await key('Home');
    await key('ArrowRight');
    await key('Enter');
    expect(await find(menu)).toBe(false);
    const created = await page.evaluate(() => {
      const state = window.fixture.useWorkspaceStore.getState();
      const root = document.querySelector('[data-canvas-root]').getBoundingClientRect();
      const card = state.cards[state.selectedCardIds[0]];
      return { type: card.type, x: card.x + root.left, y: card.y + root.top };
    });
    expect(created.type).toBe('todo');
    expect(Math.abs(created.x - position.x)).toBeLessThanOrEqual(9);
    expect(Math.abs(created.y - position.y)).toBeLessThanOrEqual(9);
  });

  it('keeps the card context menu accessible in a short window and shows only local shortcuts', async () => {
    const header = await point(card(ids.left) + ' header', 0.5, 10);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.command('Input.dispatchMouseEvent', { type, ...header, button: 'right', clickCount: 1 });
    }
    await expect.poll(() => find('[data-context-menu] kbd')).toBe(true);
    const { keys, mac } = await page.evaluate(() => {
      const keys = [...document.querySelectorAll('[data-context-menu] kbd')].map(el => el.textContent);
      return { keys, mac: /Mac/.test(navigator.platform) };
    });
    expect(keys).toEqual(mac ? ['⌘D', '⌘C', '⌫'] : ['Ctrl+D', 'Ctrl+C', 'Del']);
    await page.command('Emulation.setDeviceMetricsOverride', { width: 360, height: 260, deviceScaleFactor: 1, mobile: false });
    await expect.poll(() => page.evaluate(() => document.querySelector('[data-context-menu]')?.offsetHeight)).toBe(244);
    await key('End');
    await expect.poll(() => page.evaluate(() => {
      const item = document.activeElement;
      const box = item.closest('[data-context-menu]')?.getBoundingClientRect();
      return item.ariaLabel === '删除' && box && box.left >= 8 && box.right <= innerWidth - 8 &&
        box.top >= 8 && box.bottom <= innerHeight - 8 && item.getBoundingClientRect().bottom <= box.bottom;
    })).toBe(true);
    await key('Escape');
    expect(await find('[data-context-menu]')).toBe(false);
  });

  it('reveals fully covered cards after a real drag, previews without mutation and persists a reversible raise', async () => {
    const [small, other, cover] = await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      return [
        s.createCard('todo', { x: 830, y: 475, initialData: { title: '集合地点', width: 165 } }),
        s.createCard('note', { x: 835, y: 600, initialData: { html: '录音设备', width: 175 } }),
        s.createCard('note', { x: 198, y: 594, initialData: { html: '采集安排', width: 396, minHeight: 270 } }),
      ];
    });
    const trigger = '[data-cover-id="' + cover + '"] > button';
    const panel = '[aria-label="被遮挡的卡片"]';
    const count = () => page.evaluate(s => document.querySelector(s)?.textContent, trigger);
    const row = panel + ' button:last-child';
    await expect.poll(() => find(card(cover))).toBe(true);
    const start = await point(card(cover), 0.1, 8);
    await drag(start, { x: start.x + 612, y: start.y - 144 });
    await expect.poll(count).toBe('下方 2 张');
    const before = await persisted();
    const press = async selector => {
      const pos = await point(selector, 0.5, 12);
      await drag(pos, pos);
    };
    await press(trigger);
    await expect.poll(() => find(row)).toBe(true);
    expect(await page.evaluate(s => document.querySelector(s).textContent, row)).toContain('集合地点');
    await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await point(row, 0.5, 12) });
    await expect.poll(() => find(card(small) + '[data-layer-preview]')).toBe(true);
    const z = id => page.evaluate(s => Number(getComputedStyle(document.querySelector(s)).zIndex), card(id));
    await expect.poll(() => z(small)).toBeGreaterThan(await z(cover));
    expect((await persisted()).cards).toEqual(before.cards);
    await key('Escape');
    await expect.poll(() => find(panel)).toBe(false);
    await expect.poll(() => z(small)).toBeLessThan(await z(cover));
    await press(trigger);
    await press(row);
    await expect.poll(count).toBe('下方 1 张');
    expect(await page.evaluate(() => window.fixture.selectedCards())).toEqual([small]);
    const after = await persisted();
    expect(after.cards[small]).toMatchObject({ x: 830, y: 475 });
    expect(after.cards[small].zIndex).toBeGreaterThan(after.cards[cover].zIndex);
    expect(after.cards[other]).toEqual(before.cards[other]);
    await key('z', 2);
    await expect.poll(count).toBe('下方 2 张');
    expect((await persisted()).cards).toEqual(before.cards);
    await key('z', 10);
    await expect.poll(count).toBe('下方 1 张');
    await persisted();
    await reloadWorkspace();
    await expect.poll(count).toBe('下方 1 张');
    const pos = await point(card(cover), 0.7, 100);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.command('Input.dispatchMouseEvent', { type, ...pos, button: 'right', clickCount: 1 });
    }
    await page.evaluate(() => [...document.querySelectorAll('[role=menuitem]')].find(e => e.textContent === '下方 1 张').click());
    await expect.poll(() => find(row)).toBe(true);
    await press(row);
    await expect.poll(() => find(trigger)).toBe(false);
    await expect.poll(() => z(other)).toBeGreaterThan(await z(cover));
  }, browserHookTimeout);

  it.each(['command', 'control', 'menu'])('duplicates a whole column via %s without changing the clipboard', async mode => {
    const todo = await point(card(ids.todo), 0.5, 3);
    await drag(todo, todo);
    await key('c', 4);
    const header = await point(card(ids.left) + ' header', 0.25, 7);
    if (mode === 'menu') {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.command('Input.dispatchMouseEvent', { type, ...header, button: 'right', clickCount: 1 });
      }
      await page.evaluate(() => [...document.querySelectorAll('[role=menuitem]')].find(e => e.textContent.startsWith('创建副本')).click());
    } else {
      await drag(header, header);
      await key('d', mode === 'command' ? 4 : 2);
    }
    const [copy] = await page.evaluate(() => window.fixture.selectedCards());
    expect(copy).not.toBe(ids.left);
    const after = await persisted();
    expect(after.cards[copy]).toMatchObject({ type: 'column', title: 'Reading', x: 49, y: 109 });
    expect(Object.values(after.cards).filter(c => c.columnId === copy)).toMatchObject([
      { type: 'note', html: after.cards[ids.note].html },
    ]);
    expect(await page.evaluate(() => window.fixture.getCopiedCards().map(c => c.id))).toEqual([ids.todo]);
    await key('z', 2);
    await expect.poll(() => find(card(copy))).toBe(false);
    expect(await find(card(ids.left))).toBe(true);
  });

  it.each(['keyboard', 'menu'])('pastes a whole column into the current panned, zoomed view via %s', async mode => {
    const header = await point(card(ids.left) + ' header', 0.1, 5);
    async function choose(position, label) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await page.command('Input.dispatchMouseEvent', { type, ...position, button: 'right', clickCount: 1 });
      }
      await expect.poll(() => page.evaluate(label => {
        const action = [...document.querySelectorAll('[role=menuitem]')].find(el => el.textContent.startsWith(label));
        if (!action || action.disabled) return false;
        action.click();
        return true;
      }, label)).toBe(true);
    }
    if (mode === 'keyboard') {
      await drag(header, header);
      expect(await page.evaluate(() => window.fixture.selectedCards())).toEqual([ids.left]);
      await key('c', 4);
    } else await choose(header, '复制卡片');

    await doubleClick(await point(card(ids.board), 0.12, 10));
    await expect.poll(() => find(card(ids.folder))).toBe(true);
    await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      s.setViewport(s.activeBoardId, { x: -5800, y: 2400, zoom: 1.5 });
    });
    await expect.poll(() => page.evaluate(() => {
      const transform = new DOMMatrix(getComputedStyle(document.querySelector('[data-canvas-world]')).transform);
      return [transform.a, transform.e, transform.f];
    })).toEqual([1.5, -5800, 2400]);
    const canvas = await page.evaluate(() => document.querySelector('[data-canvas-root]').getBoundingClientRect().toJSON());
    if (mode === 'keyboard') {
      await key('v', 4);
      await page.evaluate(() => {
        const data = new DataTransfer();
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      });
    } else await choose({ x: canvas.right - 30, y: canvas.top + canvas.height / 2 }, '粘贴卡片');

    const [id] = await page.evaluate(() => window.fixture.selectedCards());
    expect(id).toBeTruthy();
    const rect = () => page.evaluate(selector => document.querySelector(selector)?.getBoundingClientRect().toJSON(), card(id));
    await expect.poll(() => find(card(id) + ' [data-column-child] [data-card-type=note]')).toBe(true);
    const box = await rect();
    expect(box.left).toBeGreaterThan(canvas.left);
    expect(box.right).toBeLessThan(canvas.right);
    expect(box.top).toBeGreaterThan(canvas.top);
    expect(box.bottom).toBeLessThan(canvas.bottom);
    if (mode === 'keyboard') {
      expect(Math.abs(box.left + box.width / 2 - canvas.left - canvas.width / 2)).toBeLessThan(1);
      expect(Math.abs(box.top + box.height / 2 - canvas.top - canvas.height / 2)).toBeLessThan(1);
    } else {
      expect(canvas.right - box.right).toBeCloseTo(32, 0);
      expect(Math.abs(box.top - canvas.top - canvas.height / 2)).toBeLessThan(1);
    }
    const after = await persisted();
    expect(after.cards[id]).toMatchObject({ boardId: ids.nested, type: 'column', title: 'Reading' });
    expect(Object.values(after.cards).filter(c => c.columnId === id)).toMatchObject([
      { type: 'note', boardId: ids.nested, html: after.cards[ids.note].html },
    ]);
    expect(after.cards[ids.note].columnId).toBe(ids.left);
    expect(Object.values(after.lines)).toHaveLength(1);
    await key('z', 2);
    await expect.poll(() => find(card(id))).toBe(false);
    expect(Object.values((await persisted()).cards).some(c => c.columnId === id)).toBe(false);
    await key('z', 10);
    await expect.poll(() => find(card(id))).toBe(true);
    await persisted();
    await reloadWorkspace();
    await expect.poll(() => find(card(id) + ' [data-column-child]')).toBe(true);
  }, browserHookTimeout);

  it('renames nested boards on title double click and opens from the rest of the row', async () => {
    const root = card(ids.board);
    const iconMetrics = () => page.evaluate(selector => {
      const icon = document.querySelector(selector + ' [aria-label="更换图标与颜色"]');
      return [icon.offsetWidth, icon.offsetHeight, getComputedStyle(icon).borderRadius,
        icon.querySelector('svg').getAttribute('width')];
    }, root);
    const freeIcon = await iconMetrics();
    expect(freeIcon).toEqual([64, 64, '14px', '30']);
    const column = await page.evaluate(({ board, nested }) => {
      const store = window.fixture.useWorkspaceStore.getState();
      const id = store.createCard('column', { x: 710, y: 410, initialData: { width: 294, title: '个人' } });
      store.moveCardToColumn(board, id, 0);
      store.updateBoard(nested, { title: '铁路与城市计划' });
      return id;
    }, ids);
    const title = root + ' [data-board-title]';
    const edit = root + ' [aria-label="看板标题"]';
    await expect.poll(() => find(card(column) + ' ' + title)).toBe(true);
    expect(await page.evaluate((selector, parent) => {
      const el = document.querySelector(selector);
      const header = document.querySelector(parent + ' header');
      return [getComputedStyle(el).fontSize, el.clientHeight, el.scrollWidth <= el.clientWidth,
        header.querySelector('.tabular-nums').getBoundingClientRect().top >=
          header.querySelector('[title="双击重命名分栏"]').getBoundingClientRect().bottom,
        el.closest('article').offsetHeight];
    }, title, card(column))).toEqual(['14px', 20, true, true, 80]);
    expect(await iconMetrics()).toEqual(freeIcon);
    for (const [name, keyName] of [['不保存', 'Escape'], ['城市轨道交通规划记录', 'Enter']]) {
      await doubleClick(await point(title, 0.5, 9));
      expect(await find(edit + ':focus')).toBe(true);
      await page.command('Input.insertText', { text: name });
      await key(keyName);
      expect((await persisted()).boards[ids.nested].title).toBe(keyName === 'Escape' ? '铁路与城市计划' : name);
    }
    await doubleClick(await point(title, 0.4, 9));
    await page.command('Input.insertText', { text: '新城市轨道交通规划记录' });
    const outside = { x: 1100, y: 480 };
    await drag(outside, outside);
    expect((await persisted()).boards[ids.nested].title).toBe('新城市轨道交通规划记录');
    await page.evaluate(id => window.fixture.useWorkspaceStore.getState().updateCard(id, { width: 150 }), column);
    await expect.poll(() => page.evaluate(selector => {
      const el = document.querySelector(selector);
      const row = el.closest('article');
      const icon = row.querySelector('[data-drag-handle]');
      return [el.clientHeight, row.scrollWidth <= row.clientWidth,
        el.getBoundingClientRect().top >= icon.getBoundingClientRect().bottom];
    }, title)).toEqual([40, true, true]);
    expect(await iconMetrics()).toEqual(freeIcon);
    await drag(await point(title, 0.4, 9), await point(card(ids.right) + ' header', 0.12, 5));
    await expect.poll(() => find(card(ids.right) + ' ' + title)).toBe(true);
    expect(await find(edit)).toBe(false);
    await doubleClick(await point(root, 0.95, 8));
    await expect.poll(() => find(card(ids.folder))).toBe(true);
  });

  it('navigates nested boards, bookmarks and both directions of browser history', async () => {
    const position = await point(card(ids.board), 0.12, 10);
    expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.closest('[data-card-id]')?.dataset.cardId, position)).toBe(ids.board);
    await doubleClick(position);
    const hash = () => page.evaluate(() => location.hash);
    await expect.poll(hash).toBe('#board/' + ids.nested);
    await click('nav button[title="首页"]');
    await expect.poll(hash).toBe('#board/home');
    await page.evaluate(() => history.back());
    await expect.poll(() => find(card(ids.folder))).toBe(true);
    await page.evaluate(() => history.forward());
    await expect.poll(() => find(card(ids.board))).toBe(true);
    await page.evaluate(() => window.fixture.exportBackup());
    await page.command('Page.navigate', { url: new URL('#board/' + ids.nested, url).href });
    await expect.poll(() => find(card(ids.folder))).toBe(true);
    await reloadWorkspace();
    await expect.poll(() => find(card(ids.folder))).toBe(true);
    expect(await hash()).toBe('#board/' + ids.nested);
  }, browserHookTimeout);

  it('searches all content types, reveals a collapsed off-screen note and selects it', async () => {
    await key('k', 4);
    await expect.poll(() => page.evaluate(() => document.activeElement?.type)).toBe('search');
    for (const [term, context] of [['reading', '分栏'], ['ATLAS', '链接'], ['binoculars', '待办'], ['station', '表格'],
      ['Observatory', '表格'], ['wetlands', '图片'], ['Expedition', 'Home / Expedition'], ['bird migration', '笔记'],
      ['ALPINE SWIFTS', 'Home / Expedition / Winter']]) {
      await type(searchInput, term);
      await expect.poll(dialogText).toContain(context);
    }
    await key('Enter');
    await expect.poll(() => find(dialog)).toBe(false);
    expect(await find(card(ids.hidden))).toBe(true);
    await expect.poll(() => page.evaluate(async id => {
      const selected = window.fixture.selectedCards();
      const r = document.querySelector('[data-card-id="' + id + '"]').getBoundingClientRect();
      return selected.includes(id) && r.left >= 0 && r.right <= innerWidth;
    }, ids.hidden)).toBe(true);
    await click('header [aria-label="搜索"]');
    await key('Escape');
    await expect.poll(() => find(dialog)).toBe(false);
  });

  it('keeps the first drawer toolbar below the header and clickable after scrolling', async () => {
    await page.evaluate(() => {
      const state = window.fixture.useWorkspaceStore.getState();
      for (let i = 0; i < 15; i++) state.createCard('note', { boardId: 'unsorted', initialData: { html: '草稿 ' + i } });
    });
    await click('button[data-canvas-overlay]');
    const first = unsortedPanel + ' li:first-child [data-card-type="note"]';
    await expect.poll(() => find(first)).toBe(true);
    const hover = async () => page.command('Input.dispatchMouseEvent', {
      type: 'mouseMoved', ...await point(first, 0.25, 36),
    });
    const toolbar = () => page.evaluate(selector => {
      const card = document.querySelector(selector);
      const actions = card.querySelector('[aria-label="复制副本"]').parentElement;
      const header = document.querySelector('[data-unsorted-panel] > header');
      return {
        visible: actions.getBoundingClientRect().top >= header.getBoundingClientRect().bottom,
        above: actions.getBoundingClientRect().bottom <= card.getBoundingClientRect().top + 1,
        clickable: [...actions.querySelectorAll('button')].every(button => {
          const box = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }),
      };
    }, first);
    await hover();
    await expect.poll(toolbar).toEqual({ visible: true, above: true, clickable: true });
    await page.evaluate(() => { document.querySelector('[data-unsorted-panel] ul').parentElement.scrollTop = 24; });
    await hover();
    await expect.poll(toolbar).toEqual({ visible: true, above: false, clickable: true });
    const copy = await point(first + ' [aria-label="复制副本"]', 0.5, 12);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await page.command('Input.dispatchMouseEvent', { type, ...copy, button: 'left', clickCount: 1 });
    }
    await expect.poll(unsortedPill).toBe('未整理（16 张卡片）');
  });

  it('adds a drawer note and link, finds an unsorted result, soft-deletes to trash and moves into the current board', async () => {
    const toggle = 'button[data-canvas-overlay]';
    const inDrawer = type => page.evaluate(type => Array.from(
      document.querySelectorAll('[data-unsorted-panel] [data-card-type="' + type + '"]'),
      el => el.dataset.cardId,
    ), type);
    const initial = await persisted();
    expect(await unsortedPill()).toBe('未整理（0 张卡片）');
    await click(toggle);
    await expect.poll(() => find(unsortedPanel)).toBe(true);

    const blank = await point(unsortedPanel, 0.5, 320);
    await doubleClick(blank);
    await expect.poll(() => inDrawer('note')).toHaveLength(1);
    const [noteId] = await inDrawer('note');
    const noteText = 'Pocket <draft>';
    await type(card(noteId) + ' [contenteditable="true"]', noteText);
    await key('Escape');

    const linkTool = await page.evaluate(() => {
      const tool = [...document.querySelectorAll('[aria-label="看板工具"] button')].find(el => el.textContent.trim() === '链接');
      if (!tool) throw Error('Missing 链接 tool');
      const rect = tool.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.bottom - 10 };
    });
    await drag(linkTool, blank);
    await expect.poll(() => inDrawer('link')).toHaveLength(1);
    const [linkId] = await inDrawer('link');
    const href = await page.evaluate(() => location.origin + '/field');
    await type(card(linkId) + ' [aria-label="链接地址"]', href);
    await type(card(linkId) + ' [aria-label="链接标题"]', 'Field guide');
    await key('Enter');
    await expect.poll(() => find(card(linkId) + ' a[href="' + href + '"]')).toBe(true);
    expect(await unsortedPill()).toBe('未整理（2 张卡片）');
    const added = await persisted();
    expect(Object.keys(added.cards).filter(id => !initial.cards[id]).sort()).toEqual([noteId, linkId].sort());
    expect(added.cards[noteId]).toMatchObject({ type: 'note', boardId: 'unsorted', html: 'Pocket &lt;draft&gt;' });
    expect(added.cards[linkId]).toMatchObject({ type: 'link', boardId: 'unsorted', url: href, title: 'Field guide' });

    await click(card(linkId) + ' [aria-label="删除"]');
    await expect.poll(unsortedPill).toBe('未整理（1 张卡片）');
    await click('[aria-label="打开回收站（1）"]');
    await expect.poll(dialogText).toContain('来自：未整理');
    expect(await dialogText()).toContain('Field guide');
    await click('dialog [aria-label="关闭"]');
    await click(toggle);
    await expect.poll(() => find(unsortedPanel)).toBe(false);
    await key('k', 2);
    await type(searchInput, 'pocket');
    await expect.poll(dialogText).toContain('未整理');
    await key('Enter');
    await expect.poll(() => find(dialog)).toBe(false);
    await expect.poll(() => inDrawer('note')).toEqual([noteId]);
    expect(await page.evaluate(() => window.fixture.selectedCards())).toEqual([noteId]);
    await click(unsortedPanel + ' li:has(' + card(noteId) + ') [aria-label="移至当前看板"]');
    await expect.poll(unsortedPill).toBe('未整理（0 张卡片）');
    await expect.poll(() => find('[data-canvas-world] > ' + card(noteId))).toBe(true);
    expect(await page.evaluate(s => document.querySelector(s).textContent, card(noteId) + ' [aria-label="笔记"]')).toBe(noteText);
    const saved = await persisted();
    expect(Object.keys(saved.cards).sort()).toEqual([...Object.keys(initial.cards), noteId].sort());
    expect(saved.cards[noteId]).toMatchObject({ boardId: 'home', columnId: null, html: added.cards[noteId].html });
    expect(saved.trash).toHaveLength(initial.trash.length + 1);
    expect(saved.trash[0]).toMatchObject({ originBoardId: 'unsorted', rootCardIds: [linkId], cards: { [linkId]: added.cards[linkId] } });
  });

  it('keeps the import action fixed across destinations, preview changes and scrolling', async () => {
    for (const [width, height] of [[1280, 800], [360, 480]]) {
      await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await click('header [aria-label="备份"]');
      await click('#tab-milanote');
      const position = () => page.evaluate(() => {
        const button = document.querySelector('#panel-milanote [type=submit]');
        const { x, y, width, height } = button.getBoundingClientRect();
        return { x, y, width, height, label: button.textContent,
          visible: button.contains(document.elementFromPoint(x + width / 2, y + height / 2)) };
      });
      const initial = await position();
      expect(initial).toMatchObject({ visible: true, label: '导入' });
      await button('新建看板');
      expect(await position()).toEqual(initial);
      await type('#panel-milanote textarea', '# 春游\n\n出发前');
      await type('#panel-milanote input:not([type])', '自定义看板');
      await button('当前画布');
      expect(await find('#panel-milanote input[readonly]')).toBe(true);
      expect(await position()).toEqual(initial);
      await button('新建看板');
      expect(await page.evaluate(() => document.querySelector('#panel-milanote input:not([type])').value)).toBe('自定义看板');
      expect(await position()).toEqual(initial);
      await click('dialog [aria-label="关闭"]');
    }
  });

  it('imports Markdown into the visible viewport as one undoable edit or a separate board', async () => {
    await page.evaluate(() => window.fixture.useWorkspaceStore.getState().setViewport('home', { x: -3100, y: 1800, zoom: 0.75 }));
    const before = await persisted();
    await click('header [aria-label="备份"]');
    await click('#tab-milanote');
    const source = '# 春游\n\n出发前\n\n## 清单\n- [x] 买票\n- [ ] 订房';
    await type('#panel-milanote textarea', source);
    await button('导入');
    await expect.poll(() => find(dialog)).toBe(false);
    const result = await persisted();
    expect(result.boards).toEqual(before.boards);
    const inserted = Object.values(result.cards).filter(c => !before.cards[c.id]);
    expect(inserted.map(c => c.type).sort()).toEqual(['column', 'heading', 'note', 'todo']);
    const column = inserted.find(c => c.type === 'column');
    expect(inserted.find(c => c.type === 'todo')).toMatchObject({ columnId: column.id, items: [{ done: true }, { done: false }] });
    for (const item of inserted.filter(c => !c.columnId)) {
      const pos = await point(card(item.id), 0.5, 10);
      expect(pos.x).toBeGreaterThan(68);
      expect(pos.x).toBeLessThan(1440);
      expect(pos.y).toBeGreaterThan(48);
      expect(pos.y).toBeLessThan(980);
    }
    await key('z', 2);
    expect((await persisted()).cards).toEqual(before.cards);
    await click('header [aria-label="备份"]');
    await click('#tab-milanote');
    const file = join(chrome.profile, 'trip.md');
    await writeFile(file, source);
    await pickFile(file, '#panel-milanote input[type=file]');
    await button('新建看板');
    await expect.poll(() => page.evaluate(() => document.querySelector('#panel-milanote input:not([type])')?.value)).toBe('春游');
    await button('导入');
    await expect.poll(() => find(dialog)).toBe(false);
    expect(Object.keys((await persisted()).boards)).toHaveLength(Object.keys(before.boards).length + 1);
  });

  it('separates workspace restore from backup and document import without moving the tabs', async () => {
    await click('header [aria-label="备份"]');
    const bounds = () => page.evaluate(() => ['dialog[open]', '#tab-backup', '#tab-restore', '#tab-milanote'].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return [x, y, width, height];
    }));
    const initial = await bounds();
    expect(await find('#panel-backup input[type=file]')).toBe(false);
    await page.evaluate(() => document.querySelector('#tab-backup').focus());
    for (const [direction, id] of [['ArrowRight','restore'], ['ArrowRight','milanote'], ['ArrowRight','backup'], ['ArrowLeft','milanote'], ['Home','backup']]) {
      await key(direction);
      await expect.poll(() => find('#tab-' + id + '[aria-selected=true]:focus')).toBe(true);
      expect(await bounds()).toEqual(initial);
      expect(await find('#panel-' + id + ':not([hidden])')).toBe(true);
      if (id === 'restore') expect(await page.evaluate(() => document.querySelector('#panel-restore').innerText)).toContain('全部被替换');
    }
  });

  it('keeps export formats aligned and pairs the backup and export labels', async () => {
    for (const [width, height] of [[1280, 800], [360, 480], [416, 360]]) {
      await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const labels = await page.evaluate(() => ['备份', '导出'].map(name => {
        const label = document.querySelector('header button[aria-label="' + name + '"] span');
        return label.getBoundingClientRect().width ? label.textContent : '';
      }));
      expect(labels).toEqual(width >= 1024 ? ['备份', '导出'] : ['', '']);
      await click('header [aria-label="导出"]');
      const geometry = () => page.evaluate(() => {
        const root = document.querySelector('dialog[open]');
        const box = el => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [x, y, width, height];
        };
        const button = root.querySelector('footer button:last-child');
        const rect = button.getBoundingClientRect();
        return { dialog: box(root), tabs: [...root.querySelectorAll('fieldset label')].map(box),
          action: box(button), visible: rect.bottom <= innerHeight && button.contains(document.elementFromPoint(
            rect.left + rect.width / 2, rect.top + rect.height / 2)), overflow: root.scrollWidth - root.clientWidth };
      });
      const initial = await geometry();
      expect(initial.visible).toBe(true);
      expect(initial.overflow).toBe(0);
      for (const [index, text] of [[2, '.zip'], [3, 'PNG'], [1, '.md'], [3, 'PNG'], [2, '.zip']]) {
        await click('dialog[open] fieldset label:nth-of-type(' + index + ') input');
        await expect.poll(() => page.evaluate(() => document.querySelector('dialog footer button:last-child').textContent)).toContain(text);
        expect(await geometry()).toEqual(initial);
      }
      await click('dialog[open] [aria-label="关闭"]');
    }
  });

  it('shows the ZIP explanation without an extra disclosure step', async () => {
    await click('header [aria-label="导出"]');
    await click('dialog[open] fieldset label:nth-of-type(2) input');
    expect(await find('dialog details')).toBe(false);
    expect(await page.evaluate(() => document.querySelector('dialog[open]').innerText)).toContain('assets 文件夹');
  });

  it('keeps the trash actions outside the scrollport for 50 deleted items', async () => {
    await page.command('Emulation.setDeviceMetricsOverride', { width: 416, height: 360, deviceScaleFactor: 1, mobile: false });
    await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      for (let i = 0; i < 50; i++) s.moveCardsToTrash([s.createCard('note', { initialData: { html: 'Note ' + i } })]);
    });
    await click('[aria-label^="打开回收站"]');
    const geometry = () => page.evaluate(() => {
      const list = document.querySelector('dialog[open] ul');
      const actions = list.previousElementSibling.getBoundingClientRect();
      return { y: actions.top, gap: list.getBoundingClientRect().top - actions.bottom, scroll: list.scrollTop };
    });
    const initial = await geometry();
    await page.evaluate(() => { document.querySelector('dialog[open] ul').scrollTop = 137; });
    expect(await geometry()).toEqual({ y: initial.y, gap: 0, scroll: 137 });
    await button('清空回收站');
    expect((await geometry()).gap).toBe(0);
    await button('取消');
    expect(await geometry()).toEqual({ y: initial.y, gap: 0, scroll: 137 });
  });

  it('previews deleted sketches and requires confirmation before permanent removal', async () => {
    await page.evaluate(() => {
      const s = window.fixture.useWorkspaceStore.getState();
      const id = s.createCard('sketch', { initialData: { strokes: [{ id: 's', color: 'blue', width: 0.03, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] } });
      s.moveCardsToTrash([id]);
    });
    await click('[aria-label^="打开回收站"]');
    expect(await find('dialog li span svg path[stroke="blue"]')).toBe(true);
    await click('dialog li [aria-label="彻底删除"]');
    expect((await persisted()).trash).toHaveLength(1);
    await button('取消');
    await click('dialog li [aria-label="彻底删除"]');
    await button('彻底删除');
    expect((await persisted()).trash).toHaveLength(0);
    await expect.poll(dialogText).toContain('回收站为空');
  });

  it('downloads and restores all entities and PNG bytes after clearing, and rejects bad imports', async () => {
    const dir = join(chrome.profile, 'downloads');
    await mkdir(dir, { recursive: true });
    await chrome.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, browserContextId: page.browserContextId });
    await click('[aria-label="备份"]');
    await page.evaluate(() => { window.showSaveFilePicker = undefined; });
    await button('备份到本机');
    const backupName = () => readdir(dir).then(files => files.find(f => /^paulnote-backup-\d{4}-\d{2}-\d{2}\.paulnote\.json$/.test(f)));
    await expect.poll(backupName).toBeTruthy();
    const path = join(dir, await backupName());
    const original = JSON.parse(await readFile(path, 'utf8'));
    expect(original.assets[0].dataUrl).toMatch(/^data:image\/png;base64,/);
    const blank = structuredClone(original);
    blank.snapshot.boards = { home: blank.snapshot.boards.home };
    blank.snapshot.cards = {}; blank.snapshot.lines = {}; blank.assets = [];
    const temp = join(dir, 'input.json');
    await writeFile(temp, JSON.stringify(blank));
    await expect.poll(() => find('#tab-restore:enabled')).toBe(true);
    await click('#tab-restore');
    await pickFile(temp);
    expect(await find(card(ids.left))).toBe(true);
    await button('取消');
    expect(await find(card(ids.left))).toBe(true);
    await pickFile(temp);
    await click('#tab-backup');
    await click('#tab-restore');
    expect(await page.evaluate(() => document.querySelector('#panel-restore').innerText)).not.toContain('替换工作区');
    expect(await find(card(ids.left))).toBe(true);
    await pickFile(temp);
    await button('替换工作区');
    await expect.poll(() => find('[data-card-id]')).toBe(false);
    await pickFile(path);
    await button('替换工作区');
    await expect.poll(dialogText).toContain('工作区已恢复');
    const restored = await page.evaluate(async () => JSON.parse(await window.fixture.exportBackup()));
    expect(restored.snapshot).toEqual(original.snapshot);
    expect(restored.assets).toEqual(original.assets);
    await expect.poll(() => page.evaluate(() => document.querySelector('[data-card-type=image] img')?.naturalWidth)).toBe(96);
    for (const [content, message] of [['{', '不是有效的 Paulnote 备份'], ['{"app":"paulnote","schemaVersion":9}', '不受支持的版本'],
      ['{"app":"paulnote","schemaVersion":1,"snapshot":{"boards":{}}}', '缺少首页']]) {
      await writeFile(temp, content);
      await pickFile(temp);
      await button('替换工作区');
      await expect.poll(dialogText).toContain(message);
      expect(await find(card(ids.left))).toBe(true);
    }
  });
});
