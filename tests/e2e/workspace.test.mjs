import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from 'vite';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openChrome } from './chrome.mjs';

describe('Paulnote in Chrome', () => {
  let server, chrome, page, url, ids;
  beforeAll(async () => {
    url = process.env.PAULNOTE_E2E_URL;
    if (!url) {
      server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
      await server.listen();
      url = server.resolvedUrls.local[0];
    }
    chrome = await openChrome();
  });
  afterAll(async () => { try { await chrome?.close(); } finally { await server?.close(); } });
  beforeEach(async () => {
    page = await chrome.page(url);
    await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]'))).toBe(true);
    ids = await page.evaluate("import('/tests/e2e/fixture.ts').then(module => { window.fixture = module; return module.seedWorkspace(); })");
  });
  afterEach(async () => { await page?.close(); });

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
    const params = { key, modifiers, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Escape: 27, Enter: 13 }[key] };
    await page.command('Input.dispatchKeyEvent', key === 'Enter'
      ? { ...params, type: 'keyDown', text: '\r' } : { ...params, type: 'rawKeyDown' });
    await page.command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
  }
  async function type(selector, text) {
    await page.evaluate(selector => { const el = document.querySelector(selector); el.focus(); el.select(); }, selector);
    await page.command('Input.insertText', { text });
  }
  async function pickFile(path, selector = 'dialog input[type=file]') {
    const doc = await page.command('DOM.getDocument');
    const { nodeId } = await page.command('DOM.querySelector', { nodeId: doc.root.nodeId, selector });
    await page.command('DOM.setFileInputFiles', { nodeId, files: [path] });
  }
  const unsortedPanel = '[data-unsorted-panel]';
  const panelText = () => page.evaluate(() => document.querySelector('[data-unsorted-panel]')?.textContent ?? '');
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
    await mouse({ type: 'mousePressed', ...start, button: 'left', clickCount: 1 });
    await mouse({ type: 'mouseMoved', x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, buttons: 1 });
    await mouse({ type: 'mouseMoved', ...end, buttons: 1 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true))));
    await mouse({ type: 'mouseReleased', ...end, button: 'left', clickCount: 1 });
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
    await drag(await point(card(ids.todo), 0.5, 3), await point(header, 0.1, 4));
    await expect.poll(() => find(card(ids.right) + ' ' + card(ids.todo))).toBe(true);
    expect(await page.evaluate(s => document.querySelector(s).textContent, header)).toContain('2 张卡片');
    expect(await page.evaluate(s => document.querySelector(s).dataset.columnChild,
      card(ids.right) + ' [data-column-child]')).toBe(ids.todo);
    const bottom = await page.evaluate(s => {
      const box = document.querySelector(s).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.bottom - 2 };
    }, card(ids.right));
    await drag(await point(card(ids.todo), 0.5, 3), bottom);
    await expect.poll(() => page.evaluate(s => document.querySelector(s).dataset.columnChild,
      card(ids.right) + ' [data-column-child]')).toBe(ids.link);
    await drag(await point(card(ids.todo), 0.5, 3), { x: 950, y: 450 });
    await expect.poll(() => find('[data-canvas-world] > ' + card(ids.todo))).toBe(true);
    expect(await page.evaluate(s => document.querySelector(s).textContent, header)).toContain('1 张卡片');
  });

  it('moves a multi-selection together, connects cards and deletes the group via Trash', async () => {
    await click(card(ids.note) + ' [aria-label="连接箭头"]');
    await click(card(ids.image));
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-line-id]').length)).toBe(2);
    const first = await point(card(ids.todo), 0.5, 5);
    await drag(first, first);
    const second = await point(card(ids.image), 0.5, 6);
    await drag(second, { x: second.x + 60, y: second.y + 35 }, 8);
    expect(await page.evaluate(() => window.fixture.selectedCards().sort())).toEqual([ids.todo, ids.image].sort());
    const moved = await point(card(ids.todo), 0.5, 5);
    // Free-card drags snap to the 18px dot grid. From the image at (460, 400),
    // a +60,+35 pointer move lands on (522, 432): deltas 62 and 32.
    expect(moved.x - first.x).toBe(62);
    expect(moved.y - first.y).toBe(32);
    await drag(moved, await point('[data-trash-zone]', 0.5, 10));
    await expect.poll(() => find(card(ids.todo))).toBe(false);
    expect(await find(card(ids.image))).toBe(false);
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-line-id]').length)).toBe(1);
  });

  it('accepts local images through the drawer, external drop and clipboard while offline', async () => {
    const data = await page.evaluate(async () => JSON.parse(await window.fixture.exportBackup()).assets[0].dataUrl);
    const path = join(chrome.profile, 'local-photo.png');
    await writeFile(path, Buffer.from(data.split(',')[1], 'base64'));
    await page.command('Network.enable');
    await page.command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await click('button[data-canvas-overlay]');
    await expect.poll(() => find(unsortedPanel)).toBe(true);
    expect(await unsortedPill()).toContain('未整理（');
    await pickFile(path, '[data-unsorted-panel] input[type=file]');
    await expect.poll(() => find('[data-unsorted-panel] li img')).toBe(true);
    await click('[data-unsorted-panel] [aria-label="移至当前看板"]');
    await click('[data-unsorted-panel] [aria-label="关闭"]');
    await expect.poll(() => find(unsortedPanel)).toBe(false);
    for (const kind of ['drop', 'paste']) {
      await page.evaluate((data, kind) => {
        const bytes = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], 'input.png', { type: 'image/png' }));
        const root = document.querySelector('[data-canvas-root]');
        root.focus();
        const target = root.querySelector('[data-canvas-world]');
        const event = kind === 'drop' ? new DragEvent('drop', { dataTransfer: transfer, clientX: 200, clientY: 400, bubbles: true, cancelable: true })
          : new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
      }, data, kind);
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-card-type=image] img')].filter(img => img.naturalWidth === 96).length))
        .toBe(kind === 'drop' ? 3 : 4);
    }
  });

  it('navigates nested boards, bookmarks and both directions of browser history', async () => {
    const position = await point(card(ids.board), 0.12, 10);
    for (const count of [1, 2]) {
      await page.command('Input.dispatchMouseEvent', { type: 'mousePressed', ...position, button: 'left', clickCount: count });
      await page.command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...position, button: 'left', clickCount: count });
    }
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
    await page.command('Page.reload');
    await expect.poll(() => find(card(ids.folder))).toBe(true);
  });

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

  it('adds a drawer note and link, finds an unsorted result, soft-deletes to trash and moves into the current board', async () => {
    expect(await unsortedPill()).toContain('未整理（0 张卡片）');
    await click('button[data-canvas-overlay]');
    await expect.poll(() => find(unsortedPanel)).toBe(true);
    await expect.poll(panelText).toContain('未整理（0 张卡片）');
    await panelButton('笔记');
    await type('[data-unsorted-panel] textarea', 'Pocket <draft>');
    await panelButton('添加笔记');
    await panelButton('链接');
    await type('[data-unsorted-panel] textarea', 'localhost/field');
    await panelButton('添加链接');
    await expect.poll(panelText).toContain('Pocket <draft>');
    await expect.poll(unsortedPill).toContain('未整理（2 张卡片）');
    await page.evaluate(() => {
      const item = [...document.querySelectorAll('[data-unsorted-panel] li')].find(el => el.textContent.includes('localhost'));
      if (!item) throw Error('Missing unsorted link');
      item.querySelector('[aria-label="删除"]').click();
    });
    await expect.poll(panelText).toContain('未整理（1 张卡片）');
    await expect.poll(unsortedPill).toContain('未整理（1 张卡片）');
    await click('[aria-label="打开回收站（1）"]');
    await expect.poll(dialogText).toContain('来自：未整理');
    await click('dialog [aria-label="关闭"]');
    await expect.poll(() => find(dialog)).toBe(false);
    await click('[data-unsorted-panel] [aria-label="关闭"]');
    await expect.poll(() => find(unsortedPanel)).toBe(false);
    await key('k', 2);
    await type(searchInput, 'pocket');
    await expect.poll(dialogText).toContain('未整理');
    await key('Enter');
    await expect.poll(() => find(dialog)).toBe(false);
    await expect.poll(() => find(unsortedPanel)).toBe(true);
    await expect.poll(panelText).toContain('未整理（1 张卡片）');
    await expect.poll(panelText).toContain('Pocket <draft>');
    await click('[data-unsorted-panel] [aria-label="移至当前看板"]');
    await expect.poll(panelText).toContain('没有未整理的卡片');
    await expect.poll(unsortedPill).toContain('未整理（0 张卡片）');
    await click('[data-unsorted-panel] [aria-label="关闭"]');
    await expect.poll(() => find(unsortedPanel)).toBe(false);
    expect(await page.evaluate(() => document.querySelector('[data-canvas-world]').textContent)).toContain('Pocket <draft>');
  });

  it('downloads and restores all entities and PNG bytes after clearing, and rejects bad imports', async () => {
    const dir = join(chrome.profile, 'downloads');
    await mkdir(dir, { recursive: true });
    await chrome.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, browserContextId: page.browserContextId });
    await click('[aria-label="备份"]');
    await button('导出备份文件 (.paulnote.json)');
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
    await pickFile(temp);
    expect(await find(card(ids.left))).toBe(true);
    await button('取消');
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
