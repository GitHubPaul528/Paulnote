import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

const paragraph = '这一节用来把下一处同名标题推到预览区域之外。';
const section = Array.from({ length: 24 }, () => paragraph).join('\n\n');
const essay = [
  '# 引言',
  '',
  section,
  '',
  '```',
  '# 代码里的标题',
  '## 总结',
  '```',
  '',
  '## 总结',
  '',
  section,
  '',
  '## 总结',
  '',
  '第二处总结应该被目录单独定位。',
  '',
  section,
].join('\n');
const tail = essay.slice(0, essay.lastIndexOf('## 总结')) + '## 总结\n尾声';
const brief = '# 引言\n\n短。\n\n## 甲\n\n短。\n\n## 乙\n\n尾。';

function card(id, boardId, fields, columnId = null) {
  return {
    id, boardId, columnId, x: 48, y: 72, width: 240, order: 0, zIndex: 1,
    type: 'document', viewMode: 'card', createdAt: 1, updatedAt: 1, ...fields,
  };
}

function fixture() {
  const boards = {
    home: { id: 'home', parentId: null, title: '首页', icon: 'folder', iconColor: 'slate', createdAt: 1, updatedAt: 1, viewport: { x: 0, y: 0, zoom: 1 } },
    field: { id: 'field', parentId: 'home', title: '外勤', icon: 'folder', iconColor: 'slate', createdAt: 1, updatedAt: 1, viewport: { x: 0, y: 0, zoom: 1 } },
  };
  const cards = {
    portal: { id: 'portal', boardId: 'home', columnId: null, x: 360, y: 72, width: 200, order: 0, zIndex: 2, type: 'board', targetBoardId: 'field', createdAt: 1, updatedAt: 1 },
    col: { id: 'col', boardId: 'field', columnId: null, x: 48, y: 72, width: 280, order: 0, zIndex: 1, type: 'column', title: '记录', collapsed: false, createdAt: 1, updatedAt: 1 },
    essay: card('essay', 'home', { title: '航行笔记', body: essay, zIndex: 3 }),
    'field-doc': card('field-doc', 'field', { title: '外勤笔记', body: essay, zIndex: 2 }, 'col'),
    plain: card('plain', 'home', { title: '无目录', body: '只有段落，没有标题。\n\n再写一行。', x: 48, y: 420, zIndex: 4 }),
    untitled: card('untitled', 'home', { title: '未命名文档', body: essay, x: 48, y: 640, zIndex: 5 }),
    crlf: card('crlf', 'home', { title: '回车笔记', body: essay.replace(/\n/g, '\r\n'), x: 360, y: 420, zIndex: 6 }),
    tail: card('tail', 'home', { title: '短末节', body: tail, x: 680, y: 72, zIndex: 7 }),
    brief: card('brief', 'home', { title: '短文', body: brief, x: 680, y: 420, zIndex: 8 }),
  };
  return {
    app: 'paulnote', schemaVersion: 1, exportedAt: 1, assets: [],
    snapshot: { schemaVersion: 1, boards, cards, lines: {}, trash: [], updatedAt: 1 },
  };
}

let server, chrome, page;

beforeAll(async () => {
  const url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
  }
  chrome = await openChrome();
}, 30_000);

afterAll(async () => {
  try { await chrome?.close(); } finally { await server?.close(); }
}, 30_000);

beforeEach(async () => {
  const url = process.env.PAULNOTE_E2E_URL || server.resolvedUrls.local[0];
  page = await chrome.page(url);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20_000 }).toBe(true);
  await page.evaluate("Promise.all([import('/src/store/useWorkspaceStore.ts'), import('/src/lib/documentOutline.ts')]).then(([store, outline]) => { window.s = () => store.useWorkspaceStore.getState(); window.outline = outline; })");
  const imported = await page.evaluate(payload => window.s().importBackupJSON(JSON.stringify(payload)), fixture());
  expect(imported).toEqual({ ok: true });
}, 30_000);

afterEach(async () => { await page?.close(); });

function readMeta(key) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('paulnote_db');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction('workspace', 'readonly').objectStore('workspace').get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    };
  });
}

function writeMeta(key, value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('paulnote_db');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('workspace', 'readwrite');
      tx.objectStore('workspace').put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error);
    };
  });
}

const ready = () => page.evaluate(() => document.querySelector('dialog[open]')?.getAttribute('data-reading-ready') === 'true');
const caret = () => page.evaluate(() => document.querySelector('dialog[open] textarea')?.selectionStart ?? -1);
const canUndo = () => page.evaluate(() => window.s().canUndo());
const wait = milliseconds => page.evaluate(milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)), milliseconds);

async function openDoc(id) {
  await expect.poll(() => page.evaluate(cardId => !!document.querySelector('[data-card-id="' + cardId + '"] [data-document-view]'), id), { timeout: 10_000 }).toBe(true);
  await page.evaluate(cardId => {
    const target = document.querySelector('[data-card-id="' + cardId + '"] [data-document-view]');
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  }, id);
  await expect.poll(() => page.evaluate(() => !!document.querySelector('dialog[open]')), { timeout: 10_000 }).toBe(true);
  await expect.poll(ready, { timeout: 10_000 }).toBe(true);
}

async function closeDoc() {
  await page.evaluate(() => document.querySelector('dialog[open] [aria-label="关闭"]').click());
  await expect.poll(() => page.evaluate(() => !document.querySelector('dialog[open]'))).toBe(true);
}

async function clickLabel(label) {
  await page.evaluate(name => {
    const target = document.querySelector('dialog[open] [aria-label="' + name + '"]');
    if (!target) throw new Error('Missing ' + name);
    target.click();
  }, label);
}

async function clickText(text) {
  await page.evaluate(name => {
    const target = [...document.querySelectorAll('dialog[open] button')].find(button => button.textContent.trim() === name);
    if (!target) throw new Error('Missing ' + name);
    target.click();
  }, text);
}

async function outlineLabels() {
  return page.evaluate(() => [...document.querySelectorAll('dialog[open] [data-document-outline] [data-outline-offset]')].map(item => item.getAttribute('aria-label')));
}

async function headingOffset(id, text, occurrence) {
  const items = await page.evaluate(cardId => window.outline.extractDocumentOutline(window.s().cards[cardId].body), id);
  return items.find(item => item.text === text && item.occurrence === occurrence).offset;
}

async function secondOffset() {
  const items = await page.evaluate(() => window.outline.extractDocumentOutline(window.s().cards.essay.body));
  return items.find(item => item.text === '总结' && item.occurrence === 1).offset;
}

it('jumps the caret and preview to the second duplicate heading without history or a title write', async () => {
  await openDoc('essay');
  expect(await outlineLabels()).toEqual(['引言', '总结，第 1 处', '总结，第 2 处']);
  const wide = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const area = dialog.querySelector('textarea');
    return { sidebar: !!dialog.querySelector('[data-document-outline="sidebar"]'), gap: dialog.clientWidth - area.clientWidth };
  });
  expect(wide.sidebar).toBe(true);
  expect(wide.gap).toBeGreaterThan(180);

  const offset = await secondOffset();
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(offset);
  expect(await canUndo()).toBe(false);
  await clickText('预览');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-document-preview]'))).toBe(true);
  const preview = await page.evaluate(target => {
    const scroller = document.querySelector('[data-document-preview]');
    const heading = scroller?.querySelector('[data-outline-offset="' + target + '"]');
    if (!scroller || !heading) return { missing: true, hasScroller: !!scroller };
    const delta = heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    return {
      delta, scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight,
      fenced: [...scroller.querySelectorAll('[data-outline-offset]')].some(item => item.textContent.includes('代码里的标题')),
    };
  }, offset);
  expect(preview.fenced, JSON.stringify(preview)).toBe(false);
  expect(preview.scrollTop, JSON.stringify(preview)).toBeGreaterThan(80);
  expect(preview.delta, JSON.stringify(preview)).toBeGreaterThanOrEqual(-2);
  expect(preview.delta, JSON.stringify(preview)).toBeLessThanOrEqual(16);
  expect(await canUndo()).toBe(false);
  await clickText('编辑');
  await expect.poll(caret).toBe(offset);
  expect(await canUndo()).toBe(false);

  await clickLabel('收起目录');
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-document-outline]'))).toBe(false);
  expect(await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    return dialog.clientWidth - dialog.querySelector('textarea').clientWidth;
  })).toBeLessThan(80);
  await clickLabel('目录');
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-document-outline]')?.getAttribute('data-document-outline'))).toBe('sidebar');

  const stored = await page.evaluate(() => window.s().cards.essay);
  const exported = await page.evaluate(() => window.s().exportBackupJSON());
  expect(exported).not.toContain('documentReading');
  expect(JSON.parse(exported).snapshot.cards.essay).toEqual(stored);
  expect(stored).toMatchObject({ title: '航行笔记', body: essay, updatedAt: 1 });

  await page.evaluate(() => {
    const area = document.querySelector('dialog[open] textarea');
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  });
  await page.command('Input.insertText', { text: '增' });
  await expect.poll(() => page.evaluate(() => window.s().cards.essay.body.endsWith('增'))).toBe(true);
  expect(await canUndo()).toBe(true);
  await clickLabel('总结，第 2 处');
  await clickText('预览');
  await clickText('编辑');
  expect(await canUndo()).toBe(true);
  await page.evaluate(() => window.s().undo());
  expect(await page.evaluate(() => window.s().cards.essay.body.endsWith('增'))).toBe(false);
  expect(await canUndo()).toBe(false);
}, 40_000);

it('keeps two documents on different boards after reload and leaves an untitled title untouched', async () => {
  await openDoc('essay');
  const second = await secondOffset();
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(second);
  await closeDoc();
  await expect.poll(() => page.evaluate(readMeta, 'documentReading:essay')).toMatchObject({ anchor: second, offset: second });

  await openDoc('untitled');
  expect(await page.evaluate(() => document.querySelector('dialog[open] [aria-label="文档标题"]').value)).toBe('');
  const first = (await page.evaluate(() => window.outline.extractDocumentOutline(window.s().cards.untitled.body)))
    .find(item => item.text === '总结' && item.occurrence === 0).offset;
  await clickLabel('总结，第 1 处');
  await expect.poll(caret).toBe(first);
  expect(await page.evaluate(() => document.querySelector('[aria-label="文档标题"]').value)).toBe('');
  await closeDoc();
  expect(await page.evaluate(() => window.s().cards.untitled)).toMatchObject({ title: '未命名文档', body: essay, updatedAt: 1 });

  await page.evaluate(() => window.s().navigateToBoard('field'));
  await openDoc('field-doc');
  await clickLabel('总结，第 1 处');
  await expect.poll(caret).toBe(first);
  await closeDoc();
  await expect.poll(() => page.evaluate(readMeta, 'documentReading:field-doc')).toMatchObject({ anchor: first, offset: first });

  await page.command('Page.reload', { ignoreCache: true });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20_000 }).toBe(true);
  await page.evaluate("Promise.all([import('/src/store/useWorkspaceStore.ts'), import('/src/lib/documentOutline.ts')]).then(([store, outline]) => { window.s = () => store.useWorkspaceStore.getState(); window.outline = outline; })");
  await expect.poll(() => page.evaluate(() => window.s().hydrated)).toBe(true);
  await page.evaluate(() => window.s().navigateToBoard('home'));

  await openDoc('essay');
  await expect.poll(caret).toBe(second);
  await closeDoc();
  await page.evaluate(() => window.s().navigateToBoard('field'));
  await openDoc('field-doc');
  await expect.poll(caret).toBe(first);
  expect(await page.evaluate(readMeta, 'documentReading:essay')).toMatchObject({ offset: second });
  expect(await page.evaluate(readMeta, 'documentReading:field-doc')).toMatchObject({ offset: first });
}, 40_000);

it('returns to a valid range when the section is gone, the text is shorter, or the metadata cannot be read', async () => {
  await page.evaluate(writeMeta, 'documentReading:essay', { anchor: '缺失', offset: false });
  await openDoc('essay');
  await expect.poll(caret).toBe(0);
  expect(await page.evaluate(() => window.s().cards.essay.body)).toBe(essay);
  await closeDoc();

  const shortened = '# 引言\n\n只剩开头';
  await page.evaluate(writeMeta, 'documentReading:essay', { anchor: 5000, offset: 8000 });
  await page.evaluate(next => window.s().updateCard('essay', { body: next }), shortened);
  await openDoc('essay');
  const placed = await caret();
  expect(placed).toBeGreaterThanOrEqual(0);
  expect(placed).toBeLessThanOrEqual(shortened.length);
  expect(await page.evaluate(() => window.s().cards.essay.body)).toBe(shortened);
  const undoBefore = await canUndo();
  await clickText('预览');
  await clickText('编辑');
  expect(await canUndo()).toBe(undoBefore);
  await closeDoc();

  await page.evaluate(() => {
    const source = '# 引言\n\n## 总结\n\n' + '甲'.repeat(80) + '\n\n## 总结\n\n乙';
    const second = window.outline.extractDocumentOutline(source).find(item => item.occurrence === 1);
    window.__section = second.offset;
    return window.s().updateCard('plain', { body: source });
  });
  await openDoc('plain');
  const target = await page.evaluate(() => window.__section);
  await clickLabel('总结，第 2 处');
  await closeDoc();
  await page.evaluate(() => window.s().updateCard('plain', { body: '# 引言\n\n原小节已删除' }));
  await openDoc('plain');
  const recovered = await caret();
  const length = '# 引言\n\n原小节已删除'.length;
  expect(recovered).toBeGreaterThanOrEqual(0);
  expect(recovered).toBeLessThanOrEqual(length);
  expect(await page.evaluate(() => window.s().cards.plain.body)).toBe('# 引言\n\n原小节已删除');
  expect(target).toBeGreaterThan(length);
}, 40_000);

it('uses an overlay on a narrow window, skips an empty outline, and still jumps offline', async () => {
  await openDoc('plain');
  const empty = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]');
    const area = dialog.querySelector('textarea');
    return {
      outline: !!dialog.querySelector('[data-document-outline], [aria-label="目录"]'),
      gap: dialog.clientWidth - area.clientWidth,
    };
  });
  expect(empty.outline).toBe(false);
  expect(empty.gap).toBeLessThan(80);
  await closeDoc();

  await page.command('Emulation.setDeviceMetricsOverride', { width: 420, height: 780, deviceScaleFactor: 1, mobile: false });
  await openDoc('essay');
  expect(await page.evaluate(() => !!document.querySelector('[data-document-outline="sidebar"]'))).toBe(false);
  await clickLabel('目录');
  const overlay = await page.evaluate(() => {
    const layer = document.querySelector('[data-document-outline="overlay"]');
    const area = document.querySelector('dialog[open] textarea');
    const dialog = document.querySelector('dialog[open]');
    if (!layer || !area) return null;
    const box = layer.getBoundingClientRect();
    const editor = area.getBoundingClientRect();
    const modal = dialog.getBoundingClientRect();
    return {
      overlaps: box.left < editor.right && box.right > editor.left && box.top < editor.bottom,
      sidebar: !!dialog.querySelector('[data-document-outline="sidebar"]'),
      fits: modal.left >= 0 && modal.right <= innerWidth && dialog.scrollWidth <= dialog.clientWidth + 1,
    };
  });
  expect(overlay).toEqual({ overlaps: true, sidebar: false, fits: true });
  const offset = await secondOffset();
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(offset);
  await clickLabel('收起目录');
  await expect.poll(() => page.evaluate(() => !document.querySelector('[data-document-outline]'))).toBe(true);
  await page.command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-document-outline="sidebar"]') !== null)).toBe(true);

  const colors = {};
  for (const theme of ['light', 'warm', 'dark']) {
    await page.evaluate(mode => { document.documentElement.dataset.theme = mode; }, theme);
    colors[theme] = await page.evaluate(() => getComputedStyle(document.querySelector('[data-document-outline="sidebar"]')).backgroundColor);
  }
  expect(new Set(Object.values(colors)).size).toBe(3);
  await page.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('[aria-label="总结，第 2 处"]')).transitionDuration)).toBe('0s');
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(offset);

  for (const zoom of [0.25, 1, 2]) {
    await page.evaluate(value => window.s().setViewport('home', { x: 0, y: 0, zoom: value }), zoom);
    await clickLabel('总结，第 2 处');
    await expect.poll(caret).toBe(offset);
  }

  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await clickLabel('总结，第 1 处');
  const first = (await page.evaluate(() => window.outline.extractDocumentOutline(window.s().cards.essay.body))).find(item => item.occurrence === 0 && item.text === '总结').offset;
  await expect.poll(caret).toBe(first);
  await closeDoc();
  await expect.poll(() => page.evaluate(readMeta, 'documentReading:essay')).toMatchObject({ anchor: first, offset: first });
  expect(await page.evaluate(() => window.s().cards.essay)).toMatchObject({ title: '航行笔记', body: essay, updatedAt: 1 });
}, 40_000);

async function scrollHeadingFlush(offset) {
  await page.evaluate(target => {
    const scroller = document.querySelector('[data-document-preview]');
    const heading = scroller.querySelector('[data-outline-offset="' + target + '"]');
    const delta = heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop += delta;
  }, offset);
}

it('keeps a scrolled section when edit is clicked before the persistence debounce', async () => {
  await openDoc('essay');
  const offset = await secondOffset();
  const first = (await page.evaluate(() => window.outline.extractDocumentOutline(window.s().cards.essay.body))).find(item => item.text === '总结' && item.occurrence === 0).offset;
  expect(await canUndo()).toBe(false);
  await clickText('预览');
  await wait(150);
  await scrollHeadingFlush(offset);
  await wait(48);
  await clickText('编辑');
  await wait(300);
  expect(await caret()).toBe(offset);
  expect(await canUndo()).toBe(false);

  await clickText('预览');
  await wait(150);
  await scrollHeadingFlush(first);
  await closeDoc();
  await expect.poll(() => page.evaluate(readMeta, 'documentReading:essay')).toMatchObject({ anchor: first, offset: first });
  await openDoc('essay');
  await expect.poll(caret).toBe(first);

  await clickLabel('总结，第 1 处');
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(offset);
  expect(await canUndo()).toBe(false);
  expect(await page.evaluate(() => window.s().cards.essay)).toMatchObject({ title: '航行笔记', body: essay, updatedAt: 1 });
}, 40_000);

it('maps a CRLF document onto the LF caret without rewriting the source', async () => {
  const source = essay.replace(/\n/g, '\r\n');
  await openDoc('crlf');
  const marks = await page.evaluate(() => {
    const body = window.s().cards.crlf.body;
    const sourceOffset = window.outline.extractDocumentOutline(body).find(item => item.text === '总结' && item.occurrence === 1).offset;
    return { sourceOffset, editorOffset: window.outline.sourceToEditorOffset(body, sourceOffset) };
  });
  expect(marks.editorOffset).toBeLessThan(marks.sourceOffset);
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(marks.editorOffset);
  const jumped = await page.evaluate(() => {
    const area = document.querySelector('dialog[open] textarea');
    const body = window.s().cards.crlf.body;
    return { last: area.value.lastIndexOf('## 总结'), crlf: body.includes('\r\n'), updatedAt: window.s().cards.crlf.updatedAt };
  });
  expect(jumped.last).toBe(marks.editorOffset);
  expect(jumped.crlf).toBe(true);
  expect(jumped.updatedAt).toBe(1);
  expect(await canUndo()).toBe(false);
  expect(await page.evaluate(() => window.s().cards.crlf.body)).toBe(source);

  await clickText('预览');
  await expect.poll(() => page.evaluate(target => {
    const scroller = document.querySelector('[data-document-preview]');
    const heading = scroller?.querySelector('[data-outline-offset="' + target + '"]');
    if (!heading) return false;
    const delta = heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    return delta >= -2 && delta <= 16;
  }, marks.sourceOffset)).toBe(true);

  await clickText('编辑');
  await expect.poll(caret).toBe(marks.editorOffset);
  await closeDoc();
  await openDoc('crlf');
  await expect.poll(caret).toBe(marks.editorOffset);
  expect(await page.evaluate(() => window.s().cards.crlf.body)).toBe(source);
  expect(await canUndo()).toBe(false);

  await page.evaluate(target => {
    const area = document.querySelector('dialog[open] textarea');
    area.focus();
    area.setSelectionRange(target, target);
  }, marks.editorOffset);
  await page.command('Input.insertText', { text: '增' });
  await expect.poll(() => page.evaluate(() => {
    const area = document.querySelector('dialog[open] textarea');
    return area.value.slice(area.selectionStart - 1, area.selectionStart + 5);
  })).toBe('增## 总结');
  const typed = await page.evaluate(() => document.querySelector('dialog[open] textarea').selectionStart);
  expect(typed).toBeGreaterThan(0);
  expect(typed).not.toBe(marks.sourceOffset);
  expect(await page.evaluate(() => window.s().cards.crlf.body.includes('增'))).toBe(true);
  expect(await canUndo()).toBe(true);
  await closeDoc();
  await openDoc('crlf');
  await expect.poll(() => page.evaluate(() => {
    const area = document.querySelector('dialog[open] textarea');
    return area.value.slice(area.selectionStart - 1, area.selectionStart + 5);
  })).toBe('增## 总结');
  await page.evaluate(() => window.s().undo());
  expect(await page.evaluate(() => window.s().cards.crlf.body)).toBe(source);
  expect(await canUndo()).toBe(false);
}, 40_000);

it('keeps a short final section when preview cannot scroll that heading to the top', async () => {
  await openDoc('tail');
  const second = await headingOffset('tail', '总结', 1);
  const first = await headingOffset('tail', '总结', 0);
  expect(second).toBe(1189);
  expect(first).toBeLessThan(second);
  await clickLabel('总结，第 2 处');
  await expect.poll(caret).toBe(second);
  expect(await canUndo()).toBe(false);
  await clickText('预览');
  await wait(150);
  await clickText('编辑');
  await wait(150);
  expect(await caret()).toBe(second);

  await clickText('预览');
  await wait(150);
  await closeDoc();
  await expect.poll(() => page.evaluate(readMeta, 'documentReading:tail')).toMatchObject({ anchor: second, offset: second });
  await openDoc('tail');
  await expect.poll(caret).toBe(second);
  expect(await page.evaluate(() => window.s().cards.tail.body)).toBe(tail);
  expect(await canUndo()).toBe(false);

  await clickText('预览');
  await wait(150);
  await scrollHeadingFlush(first);
  await clickText('编辑');
  await wait(150);
  expect(await caret()).toBe(first);
  expect(await canUndo()).toBe(false);
  expect(await page.evaluate(() => window.s().cards.tail.body)).toBe(tail);
}, 40_000);

it('keeps the chosen section when the whole note fits on one screen', async () => {
  await openDoc('brief');
  const offset = await headingOffset('brief', '乙', 0);
  await clickLabel('乙');
  await expect.poll(caret).toBe(offset);
  expect(await canUndo()).toBe(false);
  await clickText('预览');
  await wait(150);
  const fits = await page.evaluate(() => {
    const scroller = document.querySelector('[data-document-preview]');
    return scroller.scrollHeight <= scroller.clientHeight + 1;
  });
  expect(fits).toBe(true);
  await clickText('编辑');
  await wait(150);
  expect(await caret()).toBe(offset);
  await clickText('预览');
  await wait(150);
  await closeDoc();
  await openDoc('brief');
  await expect.poll(caret).toBe(offset);
  expect(await canUndo()).toBe(false);
  expect(await page.evaluate(() => window.s().cards.brief.body)).toBe(brief);
}, 40_000);
