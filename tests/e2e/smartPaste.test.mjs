import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

let server, chrome, page, url;
const browserHookTimeout = 30_000;
const pageLoadTimeout = { timeout: 20_000 };
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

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
  await page.evaluate("import('/tests/e2e/fixture.ts').then(module => { window.fixture = module; return module.seedWorkspace(); })");
}, browserHookTimeout);
afterEach(async () => { await page?.close(); });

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
    const selectedId = next.selectedCardIds[0];
    return {
      prevented: event.defaultPrevented,
      added,
      selected: next.selectedCardIds,
      card: selectedId ? next.cards[selectedId] : null,
    };
  }, plain, html);
}

function idsOf(type) {
  return page.evaluate(type => Object.values(window.fixture.useWorkspaceStore.getState().cards)
    .filter(card => card.type === type).map(card => card.id), type);
}

async function undo() {
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
}

it('turns one clipboard sample into one card and restores it in one undo', async () => {
  const samples = [
    ['#436FCE', { type: 'color', hex: '#436FCE', name: '' }],
    ['rgb(67,111,206)', { type: 'color', hex: '#436FCE', name: '' }],
    ['今天的品牌色是 #436FCE，用于按钮', { type: 'note', html: '今天的品牌色是 #436FCE，用于按钮' }],
    ['看看 https://example.com/notes/1 的说明', { type: 'note', html: '看看 https://example.com/notes/1 的说明' }],
    ['品名\t产地\n龙井\t杭州', { type: 'table', headers: ['品名', '产地'], rows: [[{ text: '龙井' }, { text: '杭州' }]] }],
    ['姓名\t城市\n小李\t', { type: 'table', headers: ['姓名', '城市'], rows: [[{ text: '小李' }, { text: '' }]] }],
    ['  缩进的第一行\n    第二行', { type: 'note', html: '  缩进的第一行\n    第二行' }],
    ['rgb(67,111,300)', { type: 'note', html: 'rgb(67,111,300)' }],
    ['- [ ] 买菜\n- [x] 做饭', { type: 'todo', title: '', items: [{ text: '买菜', done: false }, { text: '做饭', done: true }] }],
    ['https://example.com/notes/1', { type: 'link', hostname: 'example.com' }],
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', { type: 'media', mediaKind: 'video', title: 'YouTube 视频' }],
    ['https://www.iqiyi.com/v_test.html', { type: 'media', mediaKind: 'video', title: '爱奇艺' }],
  ];
  for (const [text, expected] of samples) {
    const before = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length);
    const result = await pasteText(text);
    expect(result.prevented).toBe(true);
    expect(result.added).toHaveLength(1);
    expect(result.selected).toEqual(result.added);
    expect(result.card).toMatchObject(expected);
    expect(await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(before + 1);
    if (String(text).includes('iqiyi.com')) {
      const external = await page.evaluate(id => {
        const node = document.querySelector('[data-card-id="' + id + '"]');
        const link = node?.querySelector('a[aria-label="打开原链接"]');
        return { href: link?.getAttribute('href') ?? '', iframes: node?.querySelectorAll('iframe').length ?? -1 };
      }, result.added[0]);
      expect(external.href).toBe(result.card.url);
      expect(external.iframes).toBe(0);
    }
    await undo();
    await expect.poll(() => page.evaluate(id => !window.fixture.useWorkspaceStore.getState().cards[id], result.added[0])).toBe(true);
  }

  const markup = '请看 <b>粗体</b> 与 <script>alert(1)</script>';
  const htmlNote = await pasteText(markup);
  expect(htmlNote.card).toMatchObject({ type: 'note' });
  expect(htmlNote.card.html).not.toContain('<script');
  expect(htmlNote.card.html).toContain('粗体');
  const rendered = await page.evaluate(id => {
    const note = document.querySelector('[data-card-id="' + id + '"] [aria-label="笔记"]');
    return { text: note?.textContent ?? '', scripts: note?.querySelectorAll('script, img').length ?? -1 };
  }, htmlNote.added[0]);
  expect(rendered.text).toContain('<script>alert(1)</script>');
  expect(rendered.text).toContain('<b>粗体</b>');
  expect(rendered.scripts).toBe(0);
}, browserHookTimeout);

it('forces plain text with command and control shift+v', async () => {
  for (const modifiers of [{ metaKey: true }, { ctrlKey: true }]) {
    const before = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length);
    const result = await page.evaluate(async modifiers => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const before = new Set(Object.keys(window.fixture.useWorkspaceStore.getState().cards));
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'v', code: 'KeyV', bubbles: true, cancelable: true, ...modifiers, shiftKey: true,
      }));
      const data = new DataTransfer();
      data.setData('text/plain', '#436FCE');
      data.setData('text/html', '<span style="color:#436FCE">#436FCE</span>');
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
      if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
      document.body.dispatchEvent(event);
      await new Promise(resolve => setTimeout(resolve, 30));
      const next = window.fixture.useWorkspaceStore.getState();
      const added = Object.keys(next.cards).filter(id => !before.has(id));
      return { added, card: added.length === 1 ? next.cards[added[0]] : null };
    }, modifiers);
    expect(result.added).toHaveLength(1);
    expect(result.card).toMatchObject({ type: 'note', html: '#436FCE' });
    expect(await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).length)).toBe(before + 1);
    await undo();
  }
}, browserHookTimeout);

it('keeps the first card visible at 75% and 150% zoom and undoes only that card', async () => {
  for (const zoom of [0.75, 1.5]) {
    await page.evaluate(zoom => {
      const store = window.fixture.useWorkspaceStore.getState();
      store.setViewport(store.activeBoardId, { x: 140, y: -90, zoom });
    }, zoom);
    const result = await pasteText('缩放后的第一张');
    expect(result.added).toHaveLength(1);
    await expect.poll(() => page.evaluate(id => {
      const canvas = document.querySelector('[data-canvas-root]')?.getBoundingClientRect();
      const card = document.querySelector('[data-card-id="' + id + '"]')?.getBoundingClientRect();
      if (!canvas || !card || !(card.width > 0)) return false;
      return card.bottom > canvas.top && card.top < canvas.bottom && card.right > canvas.left && card.left < canvas.right;
    }, result.added[0])).toBe(true);
    await undo();
    const after = await page.evaluate(id => {
      const store = window.fixture.useWorkspaceStore.getState();
      return { zoom: store.boards[store.activeBoardId].viewport.zoom, gone: !store.cards[id] };
    }, result.added[0]);
    expect(after.zoom).toBe(zoom);
    expect(after.gone).toBe(true);
  }
}, browserHookTimeout);

it('does not create a canvas card from an editor, table cell, dialog, or IME composition', async () => {
  const untouched = async (action) => {
    const before = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).sort());
    await action();
    const after = await page.evaluate(() => Object.keys(window.fixture.useWorkspaceStore.getState().cards).sort());
    expect(after).toEqual(before);
  };

  await untouched(() => page.evaluate(() => {
    const field = document.querySelector('[aria-label="第 1 项"]');
    field.focus();
    const data = new DataTransfer();
    data.setData('text/plain', '#436FCE');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    field.dispatchEvent(event);
  }));

  await page.evaluate(() => {
    document.querySelector('[data-card-type="note"] [data-card-primary]')
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => document.querySelector('[data-card-type="note"] [aria-label="笔记"]')?.getAttribute('contenteditable'))).toBe('true');
  await untouched(() => page.evaluate(() => {
    const editor = document.querySelector('[data-card-type="note"] [aria-label="笔记"]');
    editor.focus();
    const data = new DataTransfer();
    data.setData('text/plain', '编辑器内的句子');
    data.setData('text/html', '<p>编辑器内的句子</p>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    editor.dispatchEvent(event);
  }));

  await untouched(() => page.evaluate(() => {
    const cell = document.querySelector('[aria-label="表头 1"]');
    cell.focus();
    const data = new DataTransfer();
    data.setData('text/plain', '品名\t产地\n龙井\t杭州');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    cell.dispatchEvent(event);
  }));

  await page.evaluate(() => document.querySelector('button[aria-label="搜索"]').click());
  await expect.poll(() => page.evaluate(() => !!document.querySelector('dialog[open] input'))).toBe(true);
  await untouched(() => page.evaluate(() => {
    const input = document.querySelector('dialog[open] input');
    input.focus();
    const data = new DataTransfer();
    data.setData('text/plain', 'https://example.com/dialog');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    input.dispatchEvent(event);
  }));

  await untouched(() => page.evaluate(() => {
    const field = document.querySelector('[aria-label="清单标题"]');
    field.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'v', code: 'KeyV', metaKey: true, shiftKey: true, isComposing: true, bubbles: true, cancelable: true,
    }));
    const data = new DataTransfer();
    data.setData('text/plain', '#436FCE');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    field.dispatchEvent(event);
  }));

  await page.evaluate(() => document.querySelector('dialog[open]')?.close());
}, browserHookTimeout);

function watchCopies() {
  return page.evaluate(() => {
    window.__copies = [];
    window.addEventListener('copy', event => {
      window.__copies.push({
        prevented: event.defaultPrevented,
        html: event.clipboardData?.getData('text/html') ?? '',
        plain: event.clipboardData?.getData('text/plain') ?? '',
        phase: event.eventPhase,
      });
    });
  });
}

function copyCommand() {
  return page.command('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 4, commands: ['Copy'],
  });
}

it('stamps a column on the browser copy command after older system text', async () => {
  const prior = await pasteText('旧系统文字');
  expect(prior.card).toMatchObject({ type: 'note', html: '旧系统文字' });
  await undo();
  await watchCopies();
  await page.evaluate(() => {
    const store = window.fixture.useWorkspaceStore.getState();
    const column = Object.values(store.cards).find(card => card.type === 'column' && card.title === 'Reading');
    store.selectCards([column.id]);
    window.getSelection()?.removeAllRanges();
  });
  await copyCommand();
  const copied = await page.evaluate(() => window.__copies.at(-1) ?? null);
  expect(copied?.phase).not.toBe(1);
  expect(copied?.prevented).toBe(true);
  expect(copied?.html).toContain('<!--paulnote-cards-->');
  expect(copied?.plain).toContain('column');

  const pasted = await page.evaluate(captured => {
    const store = window.fixture.useWorkspaceStore.getState();
    const nested = Object.values(store.cards).find(card => card.type === 'board').targetBoardId;
    store.navigateToBoard(nested);
    const payload = captured?.html?.includes('<!--paulnote-cards-->')
      ? captured
      : { plain: '旧系统文字', html: '' };
    const before = new Set(Object.keys(window.fixture.useWorkspaceStore.getState().cards));
    const data = new DataTransfer();
    data.setData('text/plain', payload.plain ?? '');
    if (payload.html) data.setData('text/html', payload.html);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
    const next = window.fixture.useWorkspaceStore.getState();
    const added = Object.keys(next.cards).filter(id => !before.has(id)).map(cardId => next.cards[cardId]);
    const column = added.find(card => card.type === 'column');
    return {
      type: column?.type ?? '',
      title: column?.title ?? '',
      boardId: column?.boardId ?? '',
      nested,
      added: added.map(card => card.type),
    };
  }, copied);
  expect(pasted.type).toBe('column');
  expect(pasted.title).toBe('Reading');
  expect(pasted.boardId).toBe(pasted.nested);

  const external = await pasteText('新的外部文字');
  expect(external.card).toMatchObject({ type: 'note', html: '新的外部文字' });
}, browserHookTimeout);

it('does not stamp a copy that starts in an editor', async () => {
  await page.evaluate(() => {
    window.__editorCopy = null;
    document.addEventListener('copy', event => {
      window.__editorCopy = {
        prevented: event.defaultPrevented,
        html: event.clipboardData?.getData('text/html') ?? '',
      };
    }, true);
    document.querySelector('[data-card-type="note"] [data-card-primary]')
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => document.querySelector('[aria-label="笔记"]')?.getAttribute('contenteditable'))).toBe('true');
  await page.evaluate(() => {
    const editor = document.querySelector('[aria-label="笔记"]');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await watchCopies();
  await copyCommand();
  const during = await page.evaluate(() => window.__editorCopy);
  expect(during?.prevented).toBe(false);
  expect(during?.html ?? '').not.toContain('<!--paulnote-cards-->');
  const copied = await page.evaluate(() => window.__copies.at(-1) ?? null);
  expect(copied?.plain).toBe('Bird migration');
  expect(copied?.html ?? '').not.toContain('<!--paulnote-cards-->');
}, browserHookTimeout);

it('keeps multi-image paste, places a card on another board, and exports it without a network request', async () => {
  const images = await page.evaluate(async encoded => {
    const before = Object.values(window.fixture.useWorkspaceStore.getState().cards).filter(card => card.type === 'image').map(card => card.id);
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'one.png', { type: 'image/png' }));
    data.items.add(new File([bytes], 'two.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
    const started = performance.now();
    while (performance.now() - started < 4000) {
      const images = Object.values(window.fixture.useWorkspaceStore.getState().cards).filter(card => card.type === 'image');
      if (images.length >= before.length + 2) {
        return { before, added: images.filter(card => !before.includes(card.id)).map(card => card.id) };
      }
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return { before, added: [] };
  }, png);
  expect(images.added).toHaveLength(2);
  expect(images.before.every(id => images.added.includes(id))).toBe(false);

  const placed = await page.evaluate(() => {
    let fetches = 0;
    const original = window.fetch;
    window.fetch = (...args) => { fetches += 1; return original(...args); };
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
    const store = window.fixture.useWorkspaceStore.getState();
    const nested = Object.values(store.cards).find(card => card.type === 'board').targetBoardId;
    store.navigateToBoard(nested);
    const data = new DataTransfer();
    data.setData('text/plain', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, 'clipboardData', { value: data });
    document.body.dispatchEvent(event);
    const card = window.fixture.useWorkspaceStore.getState().cards[window.fixture.useWorkspaceStore.getState().selectedCardIds[0]];
    return { fetches, boardId: card?.boardId, nested, type: card?.type, url: card?.url };
  });
  expect(placed.fetches).toBe(0);
  expect(placed.boardId).toBe(placed.nested);
  expect(placed.type).toBe('media');
  expect(placed.url).toContain('youtube.com/watch?v=dQw4w9WgXcQ');

  const backup = await page.evaluate(async () => JSON.parse(await window.fixture.exportBackup()));
  const saved = Object.values(backup.snapshot.cards).find(card => card.type === 'media' && card.boardId !== 'home');
  expect(saved).toMatchObject({ type: 'media', title: 'YouTube 视频' });
  expect(backup.snapshot.cards[images.before[0]]).toMatchObject({ type: 'image' });
}, browserHookTimeout);

function holdTitles() {
  return page.evaluate(() => {
    window.__fetches = [];
    window.fetch = url => {
      window.__fetches.push(String(url));
      return new Promise(resolve => { window.__releaseTitle = resolve; });
    };
  });
}

function releaseTitle(title) {
  return page.evaluate(async name => {
    window.__releaseTitle(new Response(JSON.stringify({ title: name }), { headers: { 'content-type': 'application/json' } }));
    await new Promise(resolve => setTimeout(resolve, 0));
  }, title);
}

it('backfills a simulated online title and skips the request offline', async () => {
  await holdTitles();
  const pasted = await pasteText('https://youtu.be/dQw4w9WgXcQ');
  expect(pasted.card).toMatchObject({ type: 'media', title: 'YouTube 视频', autoTitle: true });
  const requested = await page.evaluate(() => window.__fetches);
  expect(requested).toHaveLength(1);
  expect(requested[0]).toContain('https://www.youtube.com/oembed');
  const id = pasted.added[0];
  await page.evaluate(() => {
    window.fixture.useWorkspaceStore.getState().createCard('note', { x: 12, y: 240, initialData: { html: '穿插笔记' } });
  });
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().undo());
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().canRedo())).toBe(true);
  await releaseTitle('模拟作品');
  await expect.poll(() => page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId]?.title, id)).toBe('模拟作品');
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().canRedo())).toBe(true);
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().redo());
  const redone = await page.evaluate(cardId => {
    const store = window.fixture.useWorkspaceStore.getState();
    const note = Object.values(store.cards).find(card => card.type === 'note' && card.html === '穿插笔记');
    return { title: store.cards[cardId]?.title, note: note?.html ?? '' };
  }, id);
  expect(redone).toEqual({ title: '模拟作品', note: '穿插笔记' });
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().undo());
  expect(await page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId]?.title, id)).toBe('模拟作品');

  await holdTitles();
  const named = await pasteText('https://youtu.be/SampleId002', '<a href="https://youtu.be/SampleId002">夜曲</a>');
  expect(named.card).toMatchObject({ type: 'media', title: '夜曲', autoTitle: false });
  expect(await page.evaluate(() => window.__fetches)).toEqual([]);

  await holdTitles();
  const manual = await pasteText('https://youtu.be/SampleId003');
  await page.evaluate(cardId => {
    window.fixture.useWorkspaceStore.getState().updateCard(cardId, { title: '手改标题', autoTitle: false });
  }, manual.added[0]);
  await releaseTitle('另一首');
  expect(await page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId].title, manual.added[0])).toBe('手改标题');

  await holdTitles();
  const swapped = await pasteText('https://youtu.be/SampleId004');
  await page.evaluate(cardId => {
    window.fixture.useWorkspaceStore.getState().updateCard(cardId, {
      url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'YouTube 视频', autoTitle: true,
    });
  }, swapped.added[0]);
  await releaseTitle('旧来源');
  expect(await page.evaluate(cardId => {
    const card = window.fixture.useWorkspaceStore.getState().cards[cardId];
    return { title: card.title, url: card.url };
  }, swapped.added[0])).toEqual({ title: 'YouTube 视频', url: 'https://www.youtube.com/watch?v=abcdefghijk' });
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().undo());
  expect(await page.evaluate(cardId => {
    const card = window.fixture.useWorkspaceStore.getState().cards[cardId];
    return { title: card?.title, url: card?.url };
  }, swapped.added[0])).toEqual({ title: '旧来源', url: 'https://youtu.be/SampleId004' });

  await holdTitles();
  const removed = await pasteText('https://youtu.be/SampleId005');
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().undo());
  expect(await page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId], removed.added[0])).toBeUndefined();
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().canRedo())).toBe(true);
  await releaseTitle('不应复活');
  expect(await page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId], removed.added[0])).toBeUndefined();
  expect(await page.evaluate(() => window.fixture.useWorkspaceStore.getState().canRedo())).toBe(true);
  await page.evaluate(() => window.fixture.useWorkspaceStore.getState().redo());
  expect(await page.evaluate(cardId => window.fixture.useWorkspaceStore.getState().cards[cardId]?.title, removed.added[0])).toBe('不应复活');

  await page.evaluate(() => {
    window.__fetches = [];
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
  });
  const offline = await pasteText('https://youtu.be/SampleId006');
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(offline.card).toMatchObject({ type: 'media', title: 'YouTube 视频' });
  expect(await page.evaluate(() => window.__fetches)).toEqual([]);
}, browserHookTimeout);
