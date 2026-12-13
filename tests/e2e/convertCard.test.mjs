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

async function openCardMenu(cardId) {
  await page.evaluate(id => {
    const el = document.querySelector('[data-card-id="' + id + '"]');
    if (!el) throw new Error('Card element not found: ' + id);
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: Math.round(rect.left + Math.min(40, rect.width / 2)),
      clientY: Math.round(rect.top + Math.min(20, rect.height / 2)),
      button: 2,
    }));
  }, cardId);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-context-menu]'))).toBe(true);
}

async function clickMenuItem(label) {
  const clicked = await page.evaluate(text => {
    const item = [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.getAttribute('aria-label') === text || el.textContent?.trim().startsWith(text));
    if (!item || item.disabled) return false;
    item.click();
    return true;
  }, label);
  expect(clicked).toBe(true);
}

it('converts an in-column card with 2 lines and dual locks, then verifies undo, redo, and reload', async () => {
  const setup = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    const colId = store.createCard('column', { x: 100, y: 100, initialData: { title: '转换测试栏' } });
    const topId = store.createCard('note', { columnId: colId, initialData: { html: '顶部笔记' } });
    const midId = store.createCard('note', {
      columnId: colId,
      initialData: {
        html: '<p><strong>长文首行</strong></p><p>第二段正文内容</p>',
        width: 260,
        minHeight: 180,
        tint: 'sage',
        topStripColor: 'teal',
        labels: [{ id: 'lbl-a', text: '核心', color: 'teal' }],
        lockedPosition: true,
        lockedSize: true,
      },
    });
    const botId = store.createCard('note', { columnId: colId, initialData: { html: '底部笔记' } });
    const peerA = store.createCard('note', { x: 520, y: 120, initialData: { html: '连线起点' } });
    const peerB = store.createCard('note', { x: 520, y: 320, initialData: { html: '连线终点' } });
    const lineIn = store.createLine(peerA, midId, 'curved');
    const lineOut = store.createLine(midId, peerB, 'straight');
    return { colId, topId, midId, botId, peerA, peerB, lineIn, lineOut };
  });

  await expect.poll(() => page.evaluate(id => !!document.querySelector('[data-card-id="' + id + '"]'), setup.midId)).toBe(true);

  await openCardMenu(setup.midId);
  await clickMenuItem('转换为');
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-context-menu]')?.getAttribute('aria-label'))).toBe('转换为');
  await clickMenuItem('文档');

  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, setup.midId)).toBe('document');

  const afterConvert = await page.evaluate(({ colId, topId, midId, botId, lineIn, lineOut }) => {
    const s = window.fixture.useWorkspaceStore.getState();
    const card = s.cards[midId];
    return {
      card,
      orders: [topId, midId, botId].map(id => s.cards[id]?.order),
      colIdMatches: card.columnId === colId,
      lineIn: s.lines[lineIn],
      lineOut: s.lines[lineOut],
    };
  }, setup);

  expect(afterConvert.card).toMatchObject({
    id: setup.midId,
    type: 'document',
    title: '长文首行',
    body: '**长文首行**\n\n第二段正文内容',
    order: 1,
    minHeight: 180,
    tint: 'sage',
    topStripColor: 'teal',
    lockedPosition: true,
    lockedSize: true,
  });
  expect(afterConvert.card.labels).toEqual([{ id: 'lbl-a', text: '核心', color: 'teal' }]);
  expect(afterConvert.orders).toEqual([0, 1, 2]);
  expect(afterConvert.colIdMatches).toBe(true);
  expect(afterConvert.lineIn).toMatchObject({ fromCardId: setup.peerA, toCardId: setup.midId });
  expect(afterConvert.lineOut).toMatchObject({ fromCardId: setup.midId, toCardId: setup.peerB });

  // Single undo restores the original note
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, setup.midId)).toBe('note');
  const afterUndo = await page.evaluate(({ midId, lineIn, lineOut }) => {
    const s = window.fixture.useWorkspaceStore.getState();
    return {
      html: s.cards[midId]?.html,
      order: s.cards[midId]?.order,
      lockedPosition: s.cards[midId]?.lockedPosition,
      lockedSize: s.cards[midId]?.lockedSize,
      linesOk: Boolean(s.lines[lineIn] && s.lines[lineOut]),
    };
  }, setup);
  expect(afterUndo).toMatchObject({
    html: '<p><strong>长文首行</strong></p><p>第二段正文内容</p>',
    order: 1,
    lockedPosition: true,
    lockedSize: true,
    linesOk: true,
  });

  // Single redo restores the document
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, setup.midId)).toBe('document');

  // Wait for autosave then reload and verify persistence
  await expect.poll(() => page.evaluate(() => window.fixture.useWorkspaceStore.getState().saveStatus)).toBe('saved');
  await page.command('Page.reload', {});
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), pageLoadTimeout).toBe(true);
  await page.evaluate("import('/tests/e2e/fixture.ts').then(module => { window.fixture = module; })");
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, setup.midId)).toBe('document');

  const afterReload = await page.evaluate(({ midId, colId, lineIn, lineOut }) => {
    const s = window.fixture.useWorkspaceStore.getState();
    const card = s.cards[midId];
    return {
      type: card?.type,
      title: card?.title,
      columnId: card?.columnId,
      order: card?.order,
      minHeight: card?.minHeight,
      lockedPosition: card?.lockedPosition,
      lockedSize: card?.lockedSize,
      labels: card?.labels,
      linesOk: Boolean(s.lines[lineIn] && s.lines[lineOut]),
      colIdMatch: card?.columnId === colId,
    };
  }, setup);
  expect(afterReload).toMatchObject({
    type: 'document',
    title: '长文首行',
    order: 1,
    minHeight: 180,
    lockedPosition: true,
    lockedSize: true,
    labels: [{ id: 'lbl-a', text: '核心', color: 'teal' }],
    linesOk: true,
    colIdMatch: true,
  });
});

it('shows loss preview for todo completion/due-date conversion, cancels with zero writes, and confirms with single-step undo', async () => {
  const todoId = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return store.createCard('todo', {
      x: 180,
      y: 160,
      initialData: {
        title: '上线清单',
        items: [
          { id: 'item-1', text: '核对文档', done: true, dueDate: '2026-12-20' },
          { id: 'item-2', text: '复核备份', done: false },
        ],
      },
    });
  });

  await expect.poll(() => page.evaluate(id => !!document.querySelector('[data-card-id="' + id + '"]'), todoId)).toBe(true);

  await openCardMenu(todoId);
  await clickMenuItem('转换为');
  await clickMenuItem('笔记');

  // Loss preview must appear before any write
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-convert-preview]'))).toBe(true);
  const preview = await page.evaluate(id => {
    const panel = document.querySelector('[data-convert-preview]');
    const box = panel.closest('[data-context-menu]').getBoundingClientRect();
    return {
      text: panel.textContent,
      cardType: window.fixture.useWorkspaceStore.getState().cards[id]?.type,
      inViewport: box.left >= 8 && box.right <= window.innerWidth - 8 && box.top >= 8 && box.bottom <= window.innerHeight - 8,
    };
  }, todoId);
  expect(preview.text).toContain('已完成状态');
  expect(preview.text).toContain('截止日期');
  expect(preview.cardType).toBe('todo');
  expect(preview.inViewport).toBe(true);

  // Cancel performs zero writes
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-convert-preview] button')]
      .find(el => el.textContent?.trim() === '取消');
    btn.click();
  });
  await expect.poll(() => page.evaluate(() => !document.querySelector('[data-context-menu]'))).toBe(true);
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, todoId)).toBe('todo');

  // Re-open and confirm
  await openCardMenu(todoId);
  await clickMenuItem('转换为');
  await clickMenuItem('笔记');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-convert-preview]'))).toBe(true);
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-convert-preview] button')]
      .find(el => el.textContent?.trim() === '确认转换');
    btn.click();
  });

  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, todoId)).toBe('note');
  const noteHtml = await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.html, todoId);
  expect(noteHtml).toContain('[x] 核对文档 (截止 2026-12-20)');
  expect(noteHtml).toContain('[ ] 复核备份');

  // Single undo restores the original todo card with done & dueDate intact
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, todoId)).toBe('todo');
  const restored = await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.items, todoId);
  expect(restored[0]).toMatchObject({ text: '核对文档', done: true, dueDate: '2026-12-20' });
});

it('converts regular markdown tables and supported media links while blocking irregular tables and invalid media', async () => {
  const ids = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return {
      goodTable: store.createCard('note', {
        x: 80, y: 80,
        initialData: { html: '| 项目 | 状态 |\n| --- | --- |\n| 导入 | 完成 |' },
      }),
      badTable: store.createCard('note', {
        x: 380, y: 80,
        initialData: { html: '| A | B | C |\n| --- | --- | --- |\n| 1 | 2 |' },
      }),
      mediaLink: store.createCard('link', {
        x: 80, y: 300,
        initialData: { url: 'https://www.bilibili.com/video/BV1xx411c7mD', title: '手工标题', autoTitle: false },
      }),
      plainLink: store.createCard('link', {
        x: 380, y: 300,
        initialData: { url: 'https://example.com/article', title: '普通网页' },
      }),
    };
  });

  // Regular table succeeds
  await openCardMenu(ids.goodTable);
  await clickMenuItem('转换为');
  await clickMenuItem('表格');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.goodTable)).toBe('table');
  const tableData = await page.evaluate(id => {
    const c = window.fixture.useWorkspaceStore.getState().cards[id];
    return { headers: c.headers, rows: c.rows };
  }, ids.goodTable);
  expect(tableData).toEqual({ headers: ['项目', '状态'], rows: [[{ text: '导入' }, { text: '完成' }]] });

  // Irregular table is disabled in menu
  await openCardMenu(ids.badTable);
  await clickMenuItem('转换为');
  const badTableState = await page.evaluate(() => {
    const item = [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.getAttribute('aria-label') === '表格');
    return { disabled: item?.disabled, text: item?.textContent };
  });
  expect(badTableState.disabled).toBe(true);
  expect(badTableState.text).toContain('列数不一致');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

  // Supported media link converts to MediaCard
  await openCardMenu(ids.mediaLink);
  await clickMenuItem('转换为');
  await clickMenuItem('音视频');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.mediaLink)).toBe('media');
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.title, ids.mediaLink)).toBe('手工标题');

  // Ordinary link cannot convert to MediaCard
  await openCardMenu(ids.plainLink);
  await clickMenuItem('转换为');
  const plainLinkState = await page.evaluate(() => {
    const item = [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
      .find(el => el.getAttribute('aria-label') === '音视频');
    return { disabled: item?.disabled, text: item?.textContent };
  });
  expect(plainLinkState.disabled).toBe(true);
  expect(plainLinkState.text).toContain('非有效媒体');
});

it('auto-converts an empty note on single URL paste after double-click, while keeping non-empty notes as text', async () => {
  const ids = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return {
      emptyId: store.createCard('note', { x: 140, y: 140, initialData: { html: '' } }),
      filledId: store.createCard('note', { x: 460, y: 140, initialData: { html: '<p>已有正文</p>' } }),
    };
  });

  await expect.poll(() => page.evaluate(id => !!document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]'), ids.emptyId)).toBe(true);

  // Double-click empty note and paste a single URL
  await page.evaluate(id => {
    const primary = document.querySelector('[data-card-id="' + id + '"] [data-card-primary]');
    primary.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
  }, ids.emptyId);
  await expect.poll(() => page.evaluate(id => document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]')?.getAttribute('contenteditable'), ids.emptyId)).toBe('true');

  await page.evaluate(id => {
    const editor = document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]');
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://example.com/handbook');
    dt.setData('text/html', '<a href="https://example.com/handbook">开发手册</a>');
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, ids.emptyId);

  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.emptyId)).toBe('link');
  const converted = await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id], ids.emptyId);
  expect(converted).toMatchObject({
    id: ids.emptyId,
    type: 'link',
    url: 'https://example.com/handbook',
    title: '开发手册',
  });

  // Single undo returns to empty note
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.emptyId)).toBe('note');

  // Non-empty note must NOT auto-convert when pasting a single URL
  await page.evaluate(id => {
    const primary = document.querySelector('[data-card-id="' + id + '"] [data-card-primary]');
    primary.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }));
  }, ids.filledId);
  await expect.poll(() => page.evaluate(id => document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]')?.getAttribute('contenteditable'), ids.filledId)).toBe('true');

  await page.evaluate(id => {
    const editor = document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]');
    const dt = new DataTransfer();
    dt.setData('text/plain', 'https://example.com/should-stay-text');
    editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, ids.filledId);

  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.html, ids.filledId)).toContain('https://example.com/should-stay-text');
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.filledId)).toBe('note');
});

async function undoOnce() {
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
}

async function previewButton(text) {
  await page.evaluate(label => {
    [...document.querySelectorAll('[data-convert-preview] button')]
      .find(el => el.textContent?.trim() === label).click();
  }, text);
}

const cardState = id => page.evaluate(cardId => JSON.stringify(window.fixture.useWorkspaceStore.getState().cards[cardId]), id);

it('keeps every link address, numeric prefix and completed blank item through the context menu', async () => {
  const ids = await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    return {
      table: store.createCard('note', {
        x: 80, y: 80,
        initialData: { html: '<p>| A | B |</p><p>| --- | --- |</p><p>| [甲](https://a.example) [乙](https://b.example) | C |</p>' },
      }),
      years: store.createCard('note', {
        x: 420, y: 80,
        initialData: { html: '<p>2026. 年度计划</p><p>2027. 年度预算</p>' },
      }),
      blank: store.createCard('todo', {
        x: 80, y: 340,
        initialData: { title: '', items: [{ id: 'b1', text: '', done: true }, { id: 'b2', text: '待办', done: false }] },
      }),
      mixed: store.createCard('todo', {
        x: 420, y: 340,
        initialData: { title: '混合', items: [
          { id: 'm1', text: '', done: true },
          { id: 'm2', text: '', done: true, dueDate: '2026-12-20' },
          { id: 'm3', text: '普通', done: false },
        ] },
      }),
    };
  });
  for (const id of Object.values(ids)) {
    await expect.poll(() => page.evaluate(cardId => !!document.querySelector('[data-card-id="' + cardId + '"]'), id)).toBe(true);
  }

  // 1. Several links in one cell: preview first, cancel writes nothing, confirm keeps both addresses.
  const tableBefore = await cardState(ids.table);
  await openCardMenu(ids.table);
  await clickMenuItem('转换为');
  const tableHint = await page.evaluate(() => [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')]
    .find(el => el.getAttribute('aria-label') === '表格')?.textContent);
  expect(tableHint).toContain('需确认');
  await clickMenuItem('表格');
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-convert-preview]')?.textContent ?? '')).toContain('多个或无效的链接');
  await previewButton('取消');
  await expect.poll(() => page.evaluate(() => !document.querySelector('[data-context-menu]'))).toBe(true);
  expect(await cardState(ids.table)).toBe(tableBefore);
  // Cancel adds no history entry: one undo after confirming must return straight to the note.

  await openCardMenu(ids.table);
  await clickMenuItem('转换为');
  await clickMenuItem('表格');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-convert-preview]'))).toBe(true);
  await previewButton('确认转换');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.table)).toBe('table');
  const cell = await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id].rows[0][0], ids.table);
  expect(cell.text).toContain('https://a.example');
  expect(cell.text).toContain('https://b.example');
  await undoOnce();
  await expect.poll(() => cardState(ids.table)).toBe(tableBefore);

  // 2. Year prefixes are content, so the checklist keeps them without a preview.
  await openCardMenu(ids.years);
  await clickMenuItem('转换为');
  await clickMenuItem('待办清单');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.years)).toBe('todo');
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id].items.map(item => item.text), ids.years))
    .toEqual(['2026. 年度计划', '2027. 年度预算']);
  await undoOnce();
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.html, ids.years))
    .toBe('<p>2026. 年度计划</p><p>2027. 年度预算</p>');

  // 3. A completed blank item keeps its state in the document.
  const blankBefore = await cardState(ids.blank);
  await openCardMenu(ids.blank);
  await clickMenuItem('转换为');
  await clickMenuItem('文档');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, ids.blank)).toBe('document');
  expect(await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id].body, ids.blank)).toBe('- [x]\n- [ ] 待办');
  await undoOnce();
  await expect.poll(() => cardState(ids.blank)).toBe(blankBefore);

  // Blank, dated and ordinary items mixed: the date needs a preview, cancel writes nothing.
  const mixedBefore = await cardState(ids.mixed);
  await openCardMenu(ids.mixed);
  await clickMenuItem('转换为');
  await clickMenuItem('文档');
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-convert-preview]')?.textContent ?? '')).toContain('截止日期');
  await previewButton('取消');
  await expect.poll(() => page.evaluate(() => !document.querySelector('[data-context-menu]'))).toBe(true);
  expect(await cardState(ids.mixed)).toBe(mixedBefore);

  await openCardMenu(ids.mixed);
  await clickMenuItem('转换为');
  await clickMenuItem('文档');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-convert-preview]'))).toBe(true);
  await previewButton('确认转换');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.body, ids.mixed))
    .toBe('- [x]\n- [x] (截止 2026-12-20)\n- [ ] 普通');
  await undoOnce();
  await expect.poll(() => cardState(ids.mixed)).toBe(mixedBefore);
});

it('converts numbered checkbox lines with completion state while preserving numeric prefixes and soft breaks', async () => {
  const html = '<p>1. [x] 完成验收</p><p>2) [X] 已归档<br>补充说明</p><p>3、 [ ] 待发布</p><p>2026. 年度计划</p><p>1. 第一章</p>';
  const noteId = await page.evaluate(content => {
    return window.fixture.useWorkspaceStore.getState().createCard('note', {
      x: 160, y: 120,
      initialData: { html: content },
    });
  }, html);
  await expect.poll(() => page.evaluate(id => !!document.querySelector('[data-card-id="' + id + '"]'), noteId)).toBe(true);
  const before = await cardState(noteId);

  await openCardMenu(noteId);
  await clickMenuItem('转换为');
  await clickMenuItem('待办清单');
  await expect.poll(() => page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id]?.type, noteId)).toBe('todo');
  const items = await page.evaluate(id => window.fixture.useWorkspaceStore.getState().cards[id].items.map(item => ({
    text: item.text,
    done: item.done,
  })), noteId);
  expect(items).toEqual([
    { text: '完成验收', done: true },
    { text: '已归档\n补充说明', done: true },
    { text: '待发布', done: false },
    { text: '2026. 年度计划', done: false },
    { text: '1. 第一章', done: false },
  ]);

  await undoOnce();
  await expect.poll(() => cardState(noteId)).toBe(before);
});
