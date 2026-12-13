import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url;

function dayKey(offsetDays = 0) {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  return target.getFullYear() + '-' + String(target.getMonth() + 1).padStart(2, '0') + '-' + String(target.getDate()).padStart(2, '0');
}

function buildFixture() {
  const now = new Date();
  const createdToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime();
  const createdYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12).getTime();

  const dYesterday = dayKey(-1);
  const dToday = dayKey(0);
  const dTomorrow = dayKey(1);
  const dDay7 = dayKey(7);
  const dDay8 = dayKey(8);

  const boards = {};
  const cards = {};
  function board(id, parentId, title) {
    boards[id] = {
      id,
      parentId,
      title,
      icon: 'folder',
      iconColor: 'slate',
      createdAt: createdYesterday,
      updatedAt: createdYesterday,
      viewport: { x: 0, y: 0, zoom: 1 },
    };
  }
  function card(id, boardId, type, fields) {
    return {
      id,
      boardId,
      columnId: null,
      order: 0,
      x: 80,
      y: 80,
      width: 260,
      zIndex: 1,
      type,
      createdAt: createdYesterday,
      updatedAt: createdYesterday,
      ...fields,
    };
  }
  function add(id, boardId, type, fields) {
    cards[id] = card(id, boardId, type, fields);
  }

  board('home', null, '首页');
  board('east', 'home', '东岸');
  add('portal-east', 'home', 'board', { targetBoardId: 'east', x: 760, y: 80 });

  // Home todo A: yesterday, today, duplicate names, completed, undated, invalid date
  add('todo-home-a', 'home', 'todo', {
    x: 80,
    y: 80,
    title: '首页主清单',
    items: [
      { id: 'item-overdue', text: '昨日逾期项', done: false, dueDate: dYesterday },
      { id: 'item-dup-1', text: '核对素材', done: false, dueDate: dToday },
      { id: 'item-dup-2', text: '核对素材', done: false, dueDate: dToday },
      { id: 'item-done-today', text: '已完成项', done: true, dueDate: dToday },
      { id: 'item-nodate', text: '无日期项', done: false },
      { id: 'item-invalid', text: '非法日期项', done: false, dueDate: '2026-02-30' },
    ],
  });

  // Home todo B: second card to verify per-card collapse isolation
  add('todo-home-b', 'home', 'todo', {
    x: 400,
    y: 80,
    title: '对照清单',
    items: [
      { id: 'b-done', text: '对照已完成', done: true },
      { id: 'b-open', text: '对照未完成', done: false },
    ],
  });

  // Empty todo card on home: must not show meaningless progress
  add('todo-empty', 'home', 'todo', {
    x: 80,
    y: 420,
    title: '空白清单',
    items: [],
  });

  // Document created today (to verify Search "今天" created-day filter semantics)
  add('doc-today', 'home', 'document', {
    x: 400,
    y: 420,
    createdAt: createdToday,
    updatedAt: createdToday,
    title: '今日新建文档',
    body: '正文内容',
    viewMode: 'card',
  });

  // Collapsed offscreen column on east board containing a todo with +7 and +8 items
  add('col-folded', 'east', 'column', {
    x: 4200,
    y: 2600,
    title: '归档计划',
    collapsed: true,
  });
  add('todo-east-folded', 'east', 'todo', {
    columnId: 'col-folded',
    order: 0,
    title: '远端清单',
    items: [
      { id: 'item-day7', text: '第七天任务', done: false, dueDate: dDay7 },
      { id: 'item-day8', text: '第八天任务', done: false, dueDate: dDay8 },
    ],
  });

  // Unsorted todo with tomorrow due date
  add('todo-unsorted', 'unsorted', 'todo', {
    title: '收件清单',
    items: [
      { id: 'item-tomorrow', text: '明天整理', done: false, dueDate: dTomorrow },
    ],
  });

  // Trashed todo card due today: must never appear
  const trashed = card('todo-trashed', 'home', 'todo', {
    title: '回收站清单',
    items: [
      { id: 'item-trash', text: '回收站任务', done: false, dueDate: dToday },
    ],
  });
  const trash = [{
    id: 'trash-entry-1',
    deletedAt: createdYesterday,
    originBoardId: 'home',
    originBoardTitle: '首页',
    summary: trashed.title,
    rootCardIds: [trashed.id],
    boards: {},
    cards: { [trashed.id]: trashed },
    lines: {},
  }];

  return {
    app: 'paulnote',
    schemaVersion: 1,
    exportedAt: createdYesterday,
    assets: [],
    snapshot: { schemaVersion: 1, boards, cards, lines: {}, trash, updatedAt: createdYesterday },
  };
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
  await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m => { window.todayTestState = m.useWorkspaceStore.getState })");
  const imported = await page.evaluate(fixture => window.todayTestState().importBackupJSON(JSON.stringify(fixture)), buildFixture());
  expect(imported).toEqual({ ok: true });
  await page.evaluate(() => {
    window.__fetches = 0;
    const original = window.fetch.bind(window);
    window.fetch = (...args) => { window.__fetches += 1; return original(...args); };
  });
}, 30_000);

afterEach(async () => {
  await page?.close();
});

async function key(name, modifiers = 0) {
  const codes = { Enter: 13, ArrowDown: 40, ArrowUp: 38, Escape: 27, k: 75, z: 90, ' ': 32 };
  const params = { key: name, modifiers, windowsVirtualKeyCode: codes[name] };
  await page.command('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' });
  await page.command('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}

async function openTodayTab() {
  await key('k', 2);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-search-tab="today"]'))).toBe(true);
  await page.evaluate(() => document.querySelector('[data-search-tab="today"]').click());
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[aria-label="今日待办列表"]'))).toBe(true);
}

async function resize(width, height) {
  await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
}

it('aggregates overdue, today, and 7-day open tasks across boards and unsorted while excluding day+8, done, invalid, and trash', async () => {
  await openTodayTab();
  const buckets = await page.evaluate(() => {
    const read = name => [...document.querySelectorAll(`[data-today-bucket="${name}"] [role="option"]`)].map(el => ({
      cardId: el.dataset.todayTaskCard,
      itemId: el.dataset.todayTaskItem,
      text: el.innerText,
    }));
    return { overdue: read('overdue'), today: read('today'), upcoming7: read('upcoming7') };
  });

  expect(buckets.overdue.map(x => [x.cardId, x.itemId])).toEqual([
    ['todo-home-a', 'item-overdue'],
  ]);
  expect(buckets.today.map(x => [x.cardId, x.itemId])).toEqual([
    ['todo-home-a', 'item-dup-1'],
    ['todo-home-a', 'item-dup-2'],
  ]);
  expect(buckets.upcoming7.map(x => [x.cardId, x.itemId])).toEqual([
    ['todo-unsorted', 'item-tomorrow'],
    ['todo-east-folded', 'item-day7'],
  ]);

  const allText = await page.evaluate(() => document.querySelector('[aria-label="今日待办列表"]').innerText);
  expect(allText).not.toContain('第八天任务');
  expect(allText).not.toContain('已完成项');
  expect(allText).not.toContain('无日期项');
  expect(allText).not.toContain('非法日期项');
  expect(allText).not.toContain('回收站任务');
  expect(await page.evaluate(() => window.__fetches)).toBe(0);
});

it('toggles only the matching duplicate-named item, syncs with undo and card edits, and jumps into collapsed columns and unsorted', async () => {
  await openTodayTab();

  // Toggle only the second duplicate-named item (item-dup-2).
  await page.evaluate(() => {
    const row = document.querySelector('[data-today-task-card="todo-home-a"][data-today-task-item="item-dup-2"]');
    row.querySelector('input[type="checkbox"]').click();
  });

  await expect.poll(() => page.evaluate(() => {
    const items = window.todayTestState().cards['todo-home-a'].items;
    return [
      items.find(i => i.id === 'item-dup-1').done,
      items.find(i => i.id === 'item-dup-2').done,
    ];
  })).toEqual([false, true]);

  // Close modal, undo via Cmd/Ctrl+Z, and confirm item-dup-2 returns to TodayTasks.
  await key('Escape');
  await expect.poll(() => page.evaluate(() => !document.querySelector('dialog[open]'))).toBe(true);
  await key('z', 2);
  await expect.poll(() => page.evaluate(() =>
    window.todayTestState().cards['todo-home-a'].items.find(i => i.id === 'item-dup-2').done
  )).toBe(false);

  // Edit the original card text directly and confirm TodayTasks reflects it immediately.
  await page.evaluate(() => {
    const state = window.todayTestState();
    const card = state.cards['todo-home-a'];
    state.updateCard(card.id, {
      items: card.items.map(i => (i.id === 'item-dup-2' ? { ...i, text: '核对素材（已改名）' } : i)),
    });
  });

  await openTodayTab();
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('[data-today-task-item="item-dup-2"]')?.innerText ?? ''
  )).toContain('核对素材（已改名）');

  // Jump to the task inside the collapsed offscreen column on east board.
  await page.evaluate(() => {
    document.querySelector('[data-today-task-card="todo-east-folded"][data-today-task-item="item-day7"]').click();
  });
  await expect.poll(() => page.evaluate(() => !document.querySelector('dialog[open]'))).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const state = window.todayTestState();
    const col = state.cards['col-folded'];
    const target = document.querySelector('[data-card-id="todo-east-folded"]');
    const view = document.querySelector('[data-canvas-root]')?.getBoundingClientRect();
    const box = target?.getBoundingClientRect();
    return {
      boardId: state.activeBoardId,
      collapsed: col.collapsed,
      selected: state.selectedCardIds,
      visible: !!(view && box && box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom),
    };
  })).toEqual({
    boardId: 'east',
    collapsed: false,
    selected: ['todo-east-folded'],
    visible: true,
  });

  // Jump to the Unsorted task and verify the Unsorted drawer opens and selects it.
  await openTodayTab();
  await page.evaluate(() => {
    document.querySelector('[data-today-task-card="todo-unsorted"][data-today-task-item="item-tomorrow"]').click();
  });
  await expect.poll(() => page.evaluate(() => ({
    drawerOpen: !!document.querySelector('[data-unsorted-panel] [data-card-id="todo-unsorted"]'),
    selected: window.todayTestState().selectedCardIds,
  }))).toEqual({
    drawerOpen: true,
    selected: ['todo-unsorted'],
  });
});

it('auto-updates buckets across local day wake/rollover without reloading', async () => {
  await openTodayTab();

  // Advance the page clock by +1 local day and dispatch a wake event (focus).
  await page.evaluate(() => {
    const RealDate = Date;
    const offset = 24 * 60 * 60 * 1000;
    class ShiftedDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(RealDate.now() + offset);
        else super(...args);
      }
      static now() {
        return RealDate.now() + offset;
      }
    }
    window.Date = ShiftedDate;
    window.dispatchEvent(new Event('focus'));
  });

  await expect.poll(() => page.evaluate(() => {
    const ids = name => [...document.querySelectorAll(`[data-today-bucket="${name}"] [role="option"]`)].map(el => el.dataset.todayTaskItem);
    return { overdue: ids('overdue'), today: ids('today'), upcoming7: ids('upcoming7') };
  })).toEqual({
    overdue: ['item-overdue', 'item-dup-1', 'item-dup-2'],
    today: ['item-tomorrow'],
    upcoming7: ['item-day7', 'item-day8'],
  });
});

it('shows todo progress, hides empty progress, persists per-card completed collapse without mutating backup or history, and has no duplicate bold button', async () => {
  // Empty checklist shows no progress and no collapse button.
  expect(await page.evaluate(() => ({
    progress: !!document.querySelector('[data-card-id="todo-empty"] [data-todo-progress]'),
    collapse: !!document.querySelector('[data-card-id="todo-empty"] [data-todo-collapse]'),
  }))).toEqual({ progress: false, collapse: false });

  // Non-empty checklist shows accurate completed/total (1/6) and zero duplicate bold buttons.
  const initialCardA = await page.evaluate(() => {
    const root = document.querySelector('[data-card-id="todo-home-a"]');
    const progress = root.querySelector('[data-todo-progress]');
    const bar = root.querySelector('[role="progressbar"]');
    const boldButtons = [...root.querySelectorAll('button')].filter(btn => /加粗|bold/i.test(btn.getAttribute('aria-label') || btn.title || btn.textContent || ''));
    return {
      text: progress?.innerText.trim(),
      now: bar?.getAttribute('aria-valuenow'),
      max: bar?.getAttribute('aria-valuemax'),
      visibleItems: root.querySelectorAll('li').length,
      boldButtons: boldButtons.length,
    };
  });
  expect(initialCardA).toEqual({ text: '1/6', now: '1', max: '6', visibleItems: 6, boldButtons: 0 });

  // Snapshot and undo history before collapsing completed items on Card A.
  const before = await page.evaluate(() => {
    const state = window.todayTestState();
    return {
      snapshot: JSON.stringify({ boards: state.boards, cards: state.cards, lines: state.lines, trash: state.trash }),
      canUndo: state.canUndo,
    };
  });

  // Collapse completed items on Card A only.
  await page.evaluate(() => {
    document.querySelector('[data-card-id="todo-home-a"] [data-todo-collapse]').click();
  });

  await expect.poll(() => page.evaluate(() => ({
    aItems: document.querySelectorAll('[data-card-id="todo-home-a"] li').length,
    aExpanded: document.querySelector('[data-card-id="todo-home-a"] [data-todo-collapse]')?.getAttribute('aria-expanded'),
    bItems: document.querySelectorAll('[data-card-id="todo-home-b"] li').length,
    bExpanded: document.querySelector('[data-card-id="todo-home-b"] [data-todo-collapse]')?.getAttribute('aria-expanded'),
  }))).toEqual({
    aItems: 5,
    aExpanded: 'false',
    bItems: 2,
    bExpanded: 'true',
  });

  // Collapsing does not touch card snapshot or undo history.
  const after = await page.evaluate(() => {
    const state = window.todayTestState();
    return {
      snapshot: JSON.stringify({ boards: state.boards, cards: state.cards, lines: state.lines, trash: state.trash }),
      canUndo: state.canUndo,
    };
  });
  expect(after).toEqual(before);

  // Reload page: Card A stays collapsed, Card B stays expanded.
  await page.command('Page.reload', {});
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-card-id="todo-home-a"]')), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => ({
    aItems: document.querySelectorAll('[data-card-id="todo-home-a"] li').length,
    aExpanded: document.querySelector('[data-card-id="todo-home-a"] [data-todo-collapse]')?.getAttribute('aria-expanded'),
    bItems: document.querySelectorAll('[data-card-id="todo-home-b"] li').length,
    bExpanded: document.querySelector('[data-card-id="todo-home-b"] [data-todo-collapse]')?.getAttribute('aria-expanded'),
  }))).toEqual({
    aItems: 5,
    aExpanded: 'false',
    bItems: 2,
    bExpanded: 'true',
  });
});

it('preserves search created-today and due-today semantics and keeps keyboard-selected item visible at 360x480', async () => {
  // Verify Search tab "今天" filters created-today (doc-today) while "到期" filters due-today (todo-home-a).
  await key('k', 2);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('combobox');

  await page.evaluate(() => document.querySelector('[data-filter=日期]').click());
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('dialog button')].find(el => el.textContent === '今天创建');
    btn?.click();
  });
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('dialog [role="option"]')].map(el => el.innerText)
  )).toEqual([expect.stringContaining('今日新建文档')]);

  await page.evaluate(() => {
    const clear = [...document.querySelectorAll('dialog button')].find(el => el.textContent === '清空筛选');
    clear?.click();
  });
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('dialog [data-search-chip]').length)).toBe(0);

  await page.evaluate(() => document.querySelector('[data-filter=日期]').click());
  await page.evaluate(() => {
    const due = [...document.querySelectorAll('dialog button')].find(el => el.textContent === '今天到期');
    due?.click();
  });
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('dialog [role="option"]')].map(el => el.innerText)
  )).toEqual([expect.stringContaining('首页主清单')]);

  // Switch to 360x480 and verify keyboard selection in TodayTasks stays visible and hittable.
  await resize(360, 480);
  await page.evaluate(() => document.querySelector('[data-search-tab="today"]').click());
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[aria-label="今日待办列表"]'))).toBe(true);

  for (let step = 0; step < 4; step += 1) await key('ArrowDown');

  const visibility = await page.evaluate(() => {
    const modal = document.querySelector('dialog[open]');
    const list = document.querySelector('[aria-label="今日待办列表"]');
    const active = list?.querySelector('[role="option"][aria-selected="true"]');
    if (!modal || !list || !active) return null;
    const m = modal.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
    return {
      itemId: active.dataset.todayTaskItem,
      inList: a.top >= l.top - 1 && a.bottom <= l.bottom + 1,
      inDialog: a.top >= m.top && a.bottom <= m.bottom,
      noOverflow: modal.scrollWidth <= modal.clientWidth,
      hittable: !!(hit && active.contains(hit)),
    };
  });
  expect(visibility).toEqual({
    itemId: 'item-day7',
    inList: true,
    inDialog: true,
    noOverflow: true,
    hittable: true,
  });

  // Press Enter at 360x480 to jump straight to item-day7's card.
  await key('Enter');
  await expect.poll(() => page.evaluate(() => !document.querySelector('dialog[open]'))).toBe(true);
  expect(await page.evaluate(() => window.todayTestState().activeBoardId)).toBe('east');
  expect(await page.evaluate(() => window.todayTestState().selectedCardIds)).toEqual(['todo-east-folded']);
});
