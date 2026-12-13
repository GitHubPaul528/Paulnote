import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url;

function searchFixture() {
  const boards = {}, cards = {};
  function card(id, boardId, type, fields) {
    return { id, boardId, columnId: null, x: 100, y: 80, width: 260, order: 0,
      zIndex: 1, type, createdAt: 1, updatedAt: 1, ...fields };
  }
  function add(id, boardId, type, fields) {
    cards[id] = card(id, boardId, type, fields);
  }
  function board(id, parentId, title, labels) {
    boards[id] = { id, title, parentId, icon: 'folder', iconColor: 'slate',
      createdAt: 1, updatedAt: 1, viewport: { x: 0, y: 0, zoom: 1 } };
    if (parentId) add('portal-' + id, parentId, 'board', { targetBoardId: id, labels });
  }
  board('home', null, '首页');
  board('north', 'home', '归档', [{ id: 'north-label', text: '甲组', color: 'blue' }]);
  board('south', 'home', '归档');
  board('older', 'north', '往年');

  const body = '潮'.repeat(1198) + '昨海雾初散渔船归港' + '湾'.repeat(600);
  const documentCard = { title: '航行日志', body, viewMode: 'icon' };
  add('column', 'north', 'column', { title: '观察记录', x: 4900, y: 3200, collapsed: true });
  for (let i = 0; i < 12; i++) {
    add('preceding-' + i, 'north', 'note', { columnId: 'column', order: i, html: '<p>既往观察</p>' });
  }
  add('in-column', 'north', 'document', { ...documentCard, order: 12, columnId: 'column' });
  add('second-log', 'south', 'document', documentCard);
  add('older-log', 'older', 'document', documentCard);
  add('a-loose-log', 'unsorted', 'document', documentCard);
  // Force the old root card below the drawer fold.
  for (let i = 0; i < 20; i++) {
    add('unsorted-' + i, 'unsorted', 'note', { html: '<p>新收资料</p>', updatedAt: 2 + i });
  }
  const link = { title: '灯塔', url: 'https://example.invalid/coast', hostname: 'example.invalid', faviconUrl: null };
  add('legacy-link', 'home', 'link', link);
  add('annotated-link', 'home', 'link', { ...link, title: '航线图',
    description: '旧'.repeat(400) + '请看北港暗礁方位' + '记'.repeat(200) });
  add('rich-note', 'home', 'note', { html: '<p>海风 &amp; <strong>灯光</strong></p>' });
  const deleted = card('removed-log', 'home', 'document', { ...documentCard, title: '已弃航线' });
  const trash = [{ id: 'trash-log', deletedAt: 5, originBoardId: 'home', originBoardTitle: '首页',
    rootCardIds: [deleted.id], summary: deleted.title, cards: { [deleted.id]: deleted }, boards: {}, lines: {} }];
  return { app: 'paulnote', schemaVersion: 1, exportedAt: 5, assets: [],
    snapshot: { schemaVersion: 1, boards, cards, lines: {}, trash, updatedAt: 5 } };
}

beforeAll(async () => {
  url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  chrome = await openChrome();
}, 30_000);
afterAll(async () => {
  try { await chrome?.close(); } finally { await server?.close(); }
}, 30_000);
beforeEach(async () => {
  page = await chrome.page(url);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20_000 }).toBe(true);
  // Send the browser import as source so Vitest does not rewrite it into an SSR import.
  await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m => { window.searchTestState = m.useWorkspaceStore.getState })");
  const imported = await page.evaluate(fixture => window.searchTestState().importBackupJSON(JSON.stringify(fixture)), searchFixture());
  expect(imported).toEqual({ ok: true });
}, 30_000);
afterEach(async () => { await page?.close(); });

async function key(key, modifiers = 0) {
  const codes = { Enter: 13, ArrowDown: 40, ArrowUp: 38, Backspace: 8, k: 75 };
  const params = { key, modifiers, windowsVirtualKeyCode: codes[key] };
  await page.command('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' });
  await page.command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}
async function openSearch(modifier = 2) {
  await key('k', modifier);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('combobox');
}
async function query(text) {
  await page.evaluate(() => document.querySelector('[role=combobox]').select());
  if (text) await page.command('Input.insertText', { text });
  else await key('Backspace');
}
const options = () => page.evaluate(() => Array.from(document.querySelectorAll('[role=option]'), el => el.innerText));
const activeRow = () => page.evaluate(() => {
  const row = document.querySelector('[role=option][aria-selected=true]');
  const id = document.querySelector('[role=combobox]')?.getAttribute('aria-activedescendant');
  return row && row.id === id ? row.innerText : null;
});
const selectedIds = () => page.evaluate(() => window.searchTestState().selectedCardIds);
const cards = () => page.evaluate(() => window.searchTestState().cards);
async function clickResult(text) {
  const point = await page.evaluate(text => {
    const option = [...document.querySelectorAll('[role=option]')].find(row => row.innerText.includes(text));
    if (!option) throw Error('Missing result containing ' + text);
    option.scrollIntoView({ block: 'nearest' });
    const box = option.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, text);
  await page.command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await expect.poll(activeRow).toContain(text);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.command('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}
async function scope(label) {
  await page.evaluate(() => document.querySelector('[data-filter=范围]').click());
  await page.evaluate(label => {
    const button = Array.from(document.querySelectorAll('dialog [role=group] button')).find(el => el.textContent === label);
    button.click();
  }, label);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('combobox');
}
function located(cardId, container) {
  return page.evaluate((cardId, container) => {
    const target = document.querySelector(container + ' [data-card-id="' + cardId + '"]');
    if (!target) return false;
    const viewport = target.closest('[data-canvas-root], [data-unsorted-panel]').getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return target.contains(center) && r.width > 0 && r.height > 0 && r.left >= viewport.left &&
      r.right <= viewport.right && r.top >= viewport.top && r.bottom <= viewport.bottom;
  }, cardId, container);
}

it('distinguishes same-name boards, finds portal labels and scopes identical text without editing cards', async () => {
  const before = await cards();
  await openSearch(4);
  await query('归档');
  await expect.poll(options).toHaveLength(2);
  const names = await options();
  expect(names[0]).not.toBe(names[1]);
  await query('甲组');
  await expect.poll(options).toHaveLength(1);
  await key('Enter');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#board/north');

  await openSearch();
  await query('海雾初散');
  await expect.poll(options).toHaveLength(4);
  for (const row of await options()) {
    expect(row).toContain('昨海雾初散渔船归港');
    expect(row.length).toBeLessThan(250);
  }
  expect((await options()).join('\n')).toContain('未整理');
  await scope('当前看板');
  await expect.poll(options).toHaveLength(1);
  expect(await activeRow()).toMatch(/归档.*观察记录/s);
  await scope('整个工作区');
  await expect.poll(options).toHaveLength(4);
  await query('已弃航线');
  await expect.poll(options).toHaveLength(0);
  expect(await cards()).toEqual(before);
});

it('shows link remarks and rich text as plain snippets, with legacy v1 links still searchable', async () => {
  await openSearch();
  await query('灯光');
  await expect.poll(activeRow).toContain('海风 & 灯光');
  expect(await page.evaluate(() => document.querySelector('[role=option] strong, [role=option] [data-hl]') !== null)).toBe(false);
  await query('灯塔');
  await expect.poll(activeRow).toContain('灯塔');
  await query('北港暗礁');
  await expect.poll(activeRow).toContain('请看北港暗礁方位');
  const row = await activeRow();
  expect(row).toContain('首页');
  expect(row.length).toBeLessThan(250);
  await clickResult('北港暗礁');
  await expect.poll(selectedIds).toEqual(['annotated-link']);
});

it('keeps keyboard selection usable through IME Enter, shrinking, clearing and an empty result', async () => {
  await openSearch();
  await query('海雾初散');
  await expect.poll(options).toHaveLength(4);
  const rows = await options();
  await key('ArrowDown');
  await expect.poll(activeRow).toBe(rows[1]);
  await key('ArrowUp');
  await expect.poll(activeRow).toBe(rows[0]);
  await page.evaluate(() => document.activeElement.select());
  await page.command('Input.imeSetComposition', { text: '海雾初散', selectionStart: 4, selectionEnd: 4 });
  await key('Enter');
  await expect.poll(options).toHaveLength(4);
  expect(await selectedIds()).toEqual([]);
  await page.command('Input.insertText', { text: '海雾初散' });
  await key('ArrowDown');
  await expect.poll(activeRow).toBe(rows[1]);
  await query('灯塔');
  await expect.poll(activeRow).toContain('灯塔');
  await query('不存在的条目');
  await key('ArrowDown');
  await key('Enter');
  expect(await page.evaluate(() => document.querySelector('dialog [role=status]')?.textContent)).toBe('未找到匹配内容');
  await query('');
  const recent = await options();
  expect(recent.length).toBeGreaterThan(0);
  await key('ArrowUp');
  await expect.poll(activeRow).toBe(recent.at(-1));
  await query('灯塔');
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['legacy-link']);
});

it('opens the active off-screen column child by keyboard and scrolls to a clicked unsorted root card', async () => {
  await openSearch();
  await query('海雾初散');
  await expect.poll(options).toHaveLength(4);
  const rows = await options();
  const index = rows.findIndex(row => row.includes('观察记录'));
  expect(index).toBe(1);
  await key('ArrowDown');
  await expect.poll(activeRow).toBe(rows[index]);
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['in-column']);
  expect(await page.evaluate(() => location.hash)).toBe('#board/north');
  expect((await cards()).column.collapsed).toBe(false);
  await expect.poll(() => located('in-column', '[data-canvas-root] [data-card-id="column"]')).toBe(true);

  await openSearch();
  await query('海雾初散');
  await expect.poll(options).toHaveLength(4);
  await clickResult('未整理');
  await expect.poll(selectedIds).toEqual(['a-loose-log']);
  await expect.poll(() => located('a-loose-log', '[data-unsorted-panel]')).toBe(true);
  expect(await page.evaluate(() => location.hash)).toBe('#board/north');
});
