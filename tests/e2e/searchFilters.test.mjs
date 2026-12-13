import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url;
const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime();
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).getTime();
function dayKey(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
const dueToday = dayKey(now);
const dueLater = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));

function searchFixture() {
  const boards = {}, cards = {};
  let placed = 0;
  function card(id, boardId, type, fields) {
    const slot = placed;
    placed += 1;
    return { id, boardId, columnId: null, x: 80 + (slot % 4) * 340, y: 80 + Math.floor(slot / 4) * 300, width: 260, order: 0,
      zIndex: 1, type, createdAt: today, updatedAt: today, ...fields };
  }
  function add(id, boardId, type, fields) {
    cards[id] = card(id, boardId, type, fields);
  }
  function board(id, parentId, title) {
    boards[id] = { id, title, parentId, icon: 'folder', iconColor: 'slate',
      createdAt: yesterday, updatedAt: yesterday, viewport: { x: 0, y: 0, zoom: 1 } };
    if (parentId) add('portal-' + id, parentId, 'board', { targetBoardId: id, createdAt: yesterday });
  }
  const tag = (id, text) => ({ id, text, color: 'sage' });
  board('home', null, '首页');
  board('east', 'home', '东岸');
  board('west', 'home', '西岸');
  const image = { caption: '窗边的光', naturalWidth: 4, naturalHeight: 3 };
  add('east-sketch', 'east', 'image', { ...image, title: '草图', labels: [tag('east-label', '灵感')] });
  add('west-sketch', 'west', 'image', { ...image, title: '草图' });
  add('loose-sketch', 'unsorted', 'image', { ...image, title: '收件', labels: [tag('loose-label', '灵感')] });
  add('old-sketch', 'east', 'image', { ...image, title: '旧图', createdAt: yesterday, labels: [tag('old-label', '灵感')] });
  add('draft-sketch', 'east', 'image', { ...image, title: '草稿', labels: [tag('draft-label', '灵感草稿')] });
  add('body-note', 'east', 'note', { html: '<p>正文里出现灵感两个字</p>' });
  add('due-todo', 'west', 'todo', { title: '采购', createdAt: yesterday, items: [
    { id: 'buy', text: '买画框', done: false, dueDate: dueToday },
  ] });
  add('later-todo', 'east', 'todo', { title: '稍后', items: [
    { id: 'frame', text: '装框', done: false, dueDate: dueLater },
  ] });
  add('column', 'east', 'column', { title: '观察记录', x: 4900, y: 3200, collapsed: true, createdAt: yesterday });
  add('folded-doc', 'east', 'document', {
    title: '窗边', body: '折叠里的记录', viewMode: 'card', columnId: 'column', order: 0,
    labels: [tag('folded-label', '灵感')],
  });
  add('alien', 'home', 'note', { html: '<p>type:飞碟 仍可检索</p>', createdAt: yesterday });
  add('prose', 'east', 'document', {
    title: '观测', body: '序'.repeat(24) + '海岸线笔记' + '尾'.repeat(24), viewMode: 'card', createdAt: yesterday,
  });
  const deleted = card('deleted-sketch', 'west', 'image', { ...image, title: '草图', labels: [tag('deleted-label', '灵感')] });
  const trash = [{ id: 'trash-sketch', deletedAt: yesterday, originBoardId: 'west', originBoardTitle: '西岸',
    rootCardIds: [deleted.id], summary: deleted.title, cards: { [deleted.id]: deleted }, boards: {}, lines: {} }];
  return { app: 'paulnote', schemaVersion: 1, exportedAt: yesterday, assets: [],
    snapshot: { schemaVersion: 1, boards, cards, lines: {}, trash, updatedAt: yesterday } };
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
  await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m => { window.searchTestState = m.useWorkspaceStore.getState })");
  const imported = await page.evaluate(fixture => window.searchTestState().importBackupJSON(JSON.stringify(fixture)), searchFixture());
  expect(imported).toEqual({ ok: true });
  await page.evaluate(() => {
    window.__fetches = 0;
    const original = window.fetch.bind(window);
    window.fetch = (...args) => { window.__fetches += 1; return original(...args); };
  });
}, 30_000);
afterEach(async () => { await page?.close(); });

async function key(name, modifiers = 0) {
  const codes = { Escape: 27, Enter: 13, ArrowDown: 40, ArrowUp: 38, Backspace: 8, k: 75 };
  const params = { key: name, modifiers, windowsVirtualKeyCode: codes[name] };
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
const fingerprint = () => page.evaluate(() => {
  const state = window.searchTestState();
  return JSON.stringify({ cards: state.cards, boards: state.boards, lines: state.lines, trash: state.trash });
});
async function menu(group) {
  await page.evaluate(group => document.querySelector('[data-filter="' + group + '"]').click(), group);
  await expect.poll(() => page.evaluate(group => !!document.querySelector('dialog [role=group][aria-label="' + group + '"]'), group)).toBe(true);
}
async function press(label) {
  if (label !== '清空筛选') {
    await menu(label.startsWith('#') ? '标签' : ['整个工作区','当前看板'].includes(label) ? '范围'
      : ['今天创建','今天到期','已逾期'].includes(label) ? '日期' : '类型');
  }
  const clicked = await page.evaluate(label => {
    const button = [...document.querySelectorAll(label === '清空筛选' ? 'dialog button' : 'dialog [role=group] button')].find(el => el.textContent === label);
    button?.click();
    return Boolean(button);
  }, label);
  expect(clicked).toBe(true);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('combobox');
}
function located(cardId, container) {
  return page.evaluate((cardId, container) => {
    const target = document.querySelector(container + ' [data-card-id="' + cardId + '"]');
    if (!target) return false;
    const viewport = target.closest('[data-canvas-root], [data-unsorted-panel]').getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const center = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return target.contains(center) && box.width > 0 && box.height > 0 && box.left >= viewport.left &&
      box.right <= viewport.right && box.top >= viewport.top && box.bottom <= viewport.bottom;
  }, cardId, container);
}

it('filters the same name down to the tagged image created today, then restores it', async () => {
  const before = await fingerprint();
  await openSearch();
  await query('草图');
  await expect.poll(options).toHaveLength(2);
  expect((await options()).join('\n')).toContain('东岸');
  expect((await options()).join('\n')).toContain('西岸');
  expect((await options()).join('\n')).not.toContain('已删除');

  await query('#灵感 type:图片 今天 草图');
  await expect.poll(options).toHaveLength(1);
  expect(await activeRow()).toContain('东岸');
  expect(await activeRow()).not.toContain('西岸');
  const marked = await page.evaluate(() => {
    const mark = document.querySelector('[role=option] mark');
    if (!mark) return null;
    const style = getComputedStyle(mark);
    return { text: mark.textContent, background: style.backgroundColor, color: style.color };
  });
  expect(marked?.text).toBe('草图');
  expect(marked?.background).not.toBe('rgb(255, 255, 0)');
  expect(marked?.color).not.toBe('rgb(0, 0, 0)');

  await query('#灵感 type:图片 今天');
  await expect.poll(options).toHaveLength(2);
  expect((await options()).join('\n')).toContain('未整理');
  expect((await options()).join('\n')).not.toContain('草稿');
  expect((await options()).join('\n')).not.toContain('灵感两个字');
  await press('当前看板');
  await expect.poll(options).toHaveLength(0);
  expect(await page.evaluate(() => document.querySelector('dialog [role=status]')?.textContent)).toBe('未找到匹配内容');
  await page.evaluate(() => window.searchTestState().navigateToBoard('east'));
  await expect.poll(options).toHaveLength(1);
  expect(await activeRow()).toContain('东岸');
  await press('整个工作区');
  await expect.poll(options).toHaveLength(2);

  await press('清空筛选');
  await expect.poll(() => page.evaluate(() => document.querySelector('[role=combobox]').value)).toBe('');
  await query('#灵感');
  await press('图片');
  await press('今天创建');
  await expect.poll(() => page.evaluate(() => document.querySelector('[role=combobox]').value)).toBe('');
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-search-chip]')].map(el => el.textContent))).toEqual(['图片', '今天创建', '#灵感']);
  await expect.poll(options).toHaveLength(2);
  await press('清空筛选');
  await query('草图');
  await expect.poll(options).toHaveLength(2);

  await query('到期');
  await expect.poll(options).toHaveLength(1);
  const dueRow = (await activeRow()).split('\n');
  expect(dueRow).toContain('到期 ' + dueToday);
  expect(dueRow.filter(line => line.startsWith('到期')).length).toBe(1);
  await query('今天');
  await expect.poll(() => options().then(rows => rows.some(row => row.includes('采购')))).toBe(false);
  const later = (await options()).find(row => row.includes('稍后'));
  expect(later?.split('\n')).toContain('到期 ' + dueLater);

  await query('type:飞碟');
  await expect.poll(activeRow).toContain('仍可检索');
  await query('海岸线');
  await expect.poll(() => page.evaluate(() => document.querySelector('[role=option] mark')?.textContent)).toBe('海岸线');
  expect(await page.evaluate(() => document.querySelector('[role=option] strong, [role=option] [data-hl]') !== null)).toBe(false);

  await page.command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await menu('标签');
  const chip = await page.evaluate(() => {
    const dialog = document.querySelector('dialog').getBoundingClientRect();
    const button = [...document.querySelectorAll('[aria-label=标签] button')].find(el => el.textContent === '#灵感');
    const box = button.getBoundingClientRect();
    const tab = getComputedStyle(button);
    return { inside: box.left >= dialog.left - 1 && box.right <= dialog.right + 1 && box.width > 0,
      transition: tab.transitionProperty };
  });
  expect(chip.inside).toBe(true);
  expect(chip.transition).not.toBe('all');
  await page.evaluate(() => document.querySelector('[role=combobox]').focus());
  for (const theme of ['light', 'warm', 'dark']) {
    await page.evaluate(mode => { document.documentElement.dataset.theme = mode; }, theme);
    await query('海岸线');
    const background = await page.evaluate(() => getComputedStyle(document.querySelector('[role=option] mark')).backgroundColor);
    expect(background).not.toBe('rgb(255, 255, 0)');
  }

  expect(await fingerprint()).toBe(before);
  expect(await page.evaluate(() => window.__fetches)).toBe(0);
});

it('keeps the second keyboard row through IME confirmation', async () => {
  await openSearch();
  await query('草图');
  await expect.poll(options).toHaveLength(2);
  const rows = await options();
  await key('ArrowDown');
  await expect.poll(activeRow).toBe(rows[1]);
  expect(rows[1]).toContain('西岸');
  await page.evaluate(() => document.querySelector('[role=combobox]').select());
  await page.command('Input.imeSetComposition', { text: '草图', selectionStart: 2, selectionEnd: 2 });
  await key('Enter');
  expect(await selectedIds()).toEqual([]);
  await expect.poll(activeRow).toBe(rows[1]);
  await page.evaluate(() => {
    const input = document.querySelector('[role=combobox]');
    input.dispatchEvent(new CompositionEvent('compositionend', { data: input.value, bubbles: true }));
    input.select();
  });
  await page.command('Input.insertText', { text: '草图' });
  await expect.poll(() => page.evaluate(() => document.querySelector('[role=combobox]').value)).toBe('草图');
  await expect.poll(activeRow).toBe(rows[1]);
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['west-sketch']);
  expect(await page.evaluate(() => location.hash)).toBe('#board/west');
});

it('opens the off-screen collapsed column from the second filtered row and undoes that expand', async () => {
  await openSearch();
  await query('#灵感 今天');
  await expect.poll(options).toHaveLength(3);
  const rows = await options();
  const index = rows.findIndex(row => row.includes('窗边'));
  expect(index).toBe(1);
  await key('ArrowDown');
  await expect.poll(activeRow).toBe(rows[index]);
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['folded-doc']);
  expect(await page.evaluate(() => location.hash)).toBe('#board/east');
  expect(await page.evaluate(() => window.searchTestState().cards.column.collapsed)).toBe(false);
  await expect.poll(() => located('folded-doc', '[data-canvas-root] [data-card-id="column"]')).toBe(true);
  const body = await page.evaluate(() => window.searchTestState().cards['folded-doc'].body);
  await page.evaluate(() => window.searchTestState().undo());
  expect(await page.evaluate(() => window.searchTestState().cards.column.collapsed)).toBe(true);
  expect(await page.evaluate(() => window.searchTestState().cards['folded-doc'].body)).toBe(body);
});

async function offlineSearch(withHexTag = false) {
  const fixture = searchFixture();
  const { cards } = fixture.snapshot;
  const label = text => ({ id: text, text, color: 'sage' });
  cards['east-sketch'].labels.push(label('New York'), label('A "B"'));
  cards['west-sketch'].labels = [label('New')];
  cards['west-sketch'].caption = 'York';
  cards.blue = { ...cards.alien, id: 'blue', type: 'color', name: '海湾蓝', hex: '#436FCE' };
  if (withHexTag) cards.prose.labels = [label('436FCE')];
  expect(await page.evaluate(data => window.searchTestState().importBackupJSON(JSON.stringify(data)), fixture)).toEqual({ ok: true });
  await page.command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await openSearch();
}
const inputValue = () => page.evaluate(() => document.querySelector('[role=combobox]').value);
const selectedTags = () => page.evaluate(() => [...document.querySelectorAll('[data-search-chip^="#"]')].map(el => el.textContent));

it('selects and removes complete labels without leaking fragments into text', async () => {
  await offlineSearch();
  await query('草图');
  await press('#New York');
  await expect.poll(options).toHaveLength(1);
  expect(await activeRow()).toContain('东岸');
  expect(await selectedTags()).toEqual(['#New York']);
  await press('#New York');
  expect(await inputValue()).toBe('草图');
  expect(await selectedTags()).toEqual([]);
  await press('#New York');
  await press('#A "B"');
  await press('今天创建');
  await press('图片');
  expect((await selectedTags()).sort()).toEqual(['#A "B"', '#New York']);
  expect(await options()).toHaveLength(1);
  expect(await activeRow()).toContain('东岸');
  await press('清空筛选');
  expect(await inputValue()).toBe('草图');
  expect(await selectedTags()).toEqual([]);
  expect(await options()).toHaveLength(2);
});

it('finds an untagged color offline by its full HEX value', async () => {
  await offlineSearch();
  await query('#436FCE');
  await expect.poll(activeRow).toContain('海湾蓝');
  expect(await selectedTags()).toEqual([]);
  expect(await page.evaluate(() => document.querySelector('[role=option] mark').textContent)).toBe('#436FCE');
});

it('distinguishes a clicked HEX label from the color code', async () => {
  await offlineSearch(true);
  await query('#436FCE');
  await expect.poll(activeRow).toContain('海湾蓝');
  await query('');
  await press('#436FCE');
  expect(await inputValue()).toBe('');
  expect(await options()).toHaveLength(1);
  expect(await activeRow()).toContain('观测');
  expect(await selectedTags()).toEqual(['#436FCE']);
});

it('keeps keyboard selection, input and close hit-testable at 360 by 480', async () => {
  await page.command('Emulation.setDeviceMetricsOverride', { width: 360, height: 480, deviceScaleFactor: 1, mobile: true });
  await offlineSearch();
  const top = () => page.evaluate(() => document.querySelector('[role=combobox]').getBoundingClientRect().top);
  const initial = await top();
  const visible = () => page.evaluate(() => {
    const dialog = document.querySelector('dialog');
    const bounds = dialog.getBoundingClientRect();
    return ['[role=combobox]', '[aria-label=关闭]', '[role=option][aria-selected=true]'].every(selector => {
      const el = dialog.querySelector(selector);
      const box = el.getBoundingClientRect();
      return box.top >= bounds.top && box.bottom <= bounds.bottom &&
        el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    });
  });
  await query('草图');
  await expect.poll(options).toHaveLength(2);
  for (const [direction, board] of [['ArrowDown', '西岸'], ['ArrowUp', '东岸'], ['ArrowDown', '西岸']]) {
    await key(direction);
    await expect.poll(activeRow).toContain(board);
    await expect.poll(visible).toBe(true);
    expect(await top()).toBe(initial);
  }
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['west-sketch']);
  expect(await page.evaluate(() => location.hash)).toBe('#board/west');
});

it('keeps incompatible date filters out of the picker and restores the search after Today', async () => {
  await openSearch();
  await press('表格');
  await menu('日期');
  expect(await page.evaluate(() => [...document.querySelectorAll('dialog [role=group] button:disabled')].map(b => b.textContent))).toEqual(['今天到期','已逾期']);
  await key('Escape');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('dialog[open] [data-search-chip]') && !document.querySelector('dialog [role=group]'))).toBe(true);
  await page.evaluate(() => document.querySelector('[aria-label=移除表格]').click());
  await press('今天到期');
  await menu('类型');
  expect(await page.evaluate(() => [...document.querySelectorAll('dialog [role=group] button:enabled')].map(b => b.textContent))).toEqual(['待办']);
  await page.evaluate(() => document.querySelector('[role=combobox]').focus());
  await query('采购');
  await page.evaluate(() => document.querySelector('[data-search-tab=today]').click());
  await page.evaluate(() => document.querySelector('[data-search-tab=search]').click());
  await expect.poll(activeRow).toContain('采购');
  expect(await inputValue()).toBe('采购');
  await key('Enter');
  await expect.poll(selectedIds).toEqual(['due-todo']);
  await openSearch();
  await expect.poll(activeRow).toContain('采购');
  expect(await page.evaluate(() => document.querySelector('dialog').innerText)).toContain('最近访问');
});

it('shows only unfinished overdue tasks from valid local dates', async () => {
  const fixture = searchFixture();
  const dueDate = dayKey(new Date(yesterday));
  fixture.snapshot.cards['due-todo'].items.push({ id: 'late', text: '未完成', done: false, dueDate });
  fixture.snapshot.cards['later-todo'].items.push({ id: 'finished', text: '完成', done: true, dueDate },
    { id: 'invalid', text: '非法日期', done: false, dueDate: '2020-02-30' });
  expect(await page.evaluate(data => window.searchTestState().importBackupJSON(JSON.stringify(data)), fixture)).toEqual({ ok: true });
  await openSearch();
  await press('已逾期');
  await expect.poll(options).toEqual([expect.stringContaining('采购')]);
  expect(await inputValue()).toBe('');
});

it('keeps dialog, footer and list geometry stable while switching filter menus', async () => {
  await openSearch();
  const geometry = () => page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const list = dialog.querySelector('[role=listbox]');
    const box = el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height];
    };
    return { dialog: box(dialog), footer: box(dialog.querySelector('footer')),
      list: box(list), scroll: list.scrollTop, row: box(list.firstElementChild) };
  });
  for (const [width, height] of [[1280, 800], [360, 480]]) {
    await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page.evaluate(() => document.querySelector('[role=combobox]').focus());
    await key('ArrowUp');
    const initial = await geometry();
    for (const group of ['类型', '日期', '标签', '范围', '类型']) {
      await menu(group);
      expect(await geometry()).toEqual(initial);
    }
    await key('Escape');
    expect(await geometry()).toEqual(initial);
    await page.evaluate(() => document.querySelector('[role=combobox]').focus());
    await query('草图');
    await expect.poll(options).toHaveLength(2);
    expect((await geometry()).dialog).toEqual(initial.dialog);
    await menu('日期');
    expect((await geometry()).footer).toEqual(initial.footer);
    await page.evaluate(() => document.querySelector('[role=combobox]').focus());
    await query('');
  }
});
