import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { build, createServer } from 'vite';
import { openChrome } from './chrome.mjs';

it('opens and edits every built-in scene on the offline workspace canvas', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let chrome;
  try {
    await server.listen();
    chrome = await openChrome();
    const page = await chrome.page(server.resolvedUrls.local[0]);
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['https://*'] });
    const run = page.evaluate;
    const ready = async () => {
      await expect
        .poll(() => run(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20000 })
        .toBe(true);
      await run("import('/src/store/useWorkspaceStore.ts').then(m=>{window.state=m.useWorkspaceStore.getState})");
      await run(async () => {
        window.tick = () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        window.chooseScene = async (id, mode = 0) => {
          document.querySelector('[data-scene="' + id + '"] button').click();
          await tick();
          const preview = document.querySelector('[data-scene-preview]');
          if (!preview?.querySelector('[data-card-id]')) throw Error('missing native preview ' + id);
          if (mode) {
            document.querySelector('[data-mode=structure]').click();
            await tick();
            if (preview.isConnected || document.querySelector('[data-scene-preview] img')) throw Error('structure');
          }
          document.querySelector('[data-create-scene]').click();
        };
        window.openLibrary = async () => {
          Array.from(document.querySelectorAll('button'))
            .find((b) => b.textContent === '模板库')
            .click();
          await tick();
        };
      });
    };
    await ready();
    await run("import('/src/lib/boardSnapshot.ts').then(m=>{window.snapshot=m})");
    await run(
      "import('/src/store/seed.ts').then(m=>state().importBackupJSON(JSON.stringify({app:'paulnote',schemaVersion:1,exportedAt:1,snapshot:m.createSeed(),assets:[]})))",
    );
    await page.command('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.command('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    expect(
      await run(async () => {
        await tick();
        const layouts = document.querySelector('[aria-label="快捷布局"]');
        const bar = layouts.parentElement;
        if (layouts.querySelectorAll('button').length !== 4 || bar.scrollWidth > bar.clientWidth) throw Error('toolbar overflow ' + bar.scrollWidth + '/' + bar.clientWidth);
        const before = state().cards;
        const icon = layouts.querySelector('[aria-label="任务看板"]');
        icon.focus();
        await new Promise(resolve => setTimeout(resolve, 260));
        if (!document.querySelector('[role=tooltip] svg') || state().cards !== before) throw Error('focus preview');
        icon.blur();
        await openLibrary();
        const dialog = document.querySelector('dialog[open]');
        for (const theme of ['light', 'warm', 'dark']) {
          document.documentElement.dataset.theme = theme;
          await tick();
          if (dialog.scrollWidth > dialog.clientWidth || dialog.getBoundingClientRect().right > 375) return false;
        }
        const groups = [...dialog.querySelectorAll('section')];
        if (groups.map(g => g.getAttribute('aria-label')).join() !== '生活,创作,学习,工作') return false;
        if (groups.some(g => g.querySelectorAll('article').length !== 4)) return false;
        const frame = () => JSON.stringify(dialog.getBoundingClientRect());
        const original = frame();
        const input = dialog.querySelector('input');
        const search = async value => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await tick();
          if (frame() !== original) throw Error('dialog shifted during search');
        };
        await search('没有这套模板');
        if (!dialog.querySelector('[role=status]') || dialog.querySelector('section')) return false;
        await search('京都');
        if (dialog.querySelectorAll('section').length !== 1) return false;
        dialog.querySelector('[data-scene=kyoto] button').click();
        await tick();
        if (frame() !== original) return false;
        dialog.querySelector('[aria-label="返回模板库"]').click();
        await tick();
        if (frame() !== original || dialog.querySelector('input').value !== '京都') return false;
        return dialog.querySelectorAll('article').length === 1 && !!dialog.querySelector('[data-scene="kyoto"]');
      }),
    ).toBe(true);
    await page.command('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Escape',
      code: 'Escape',
      windowsVirtualKeyCode: 27,
    });
    await run(() => tick());
    expect(await run(() => !!document.querySelector('dialog[open]'))).toBe(false);
    await page.command('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 980,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await run(() => openLibrary());
    for (const [width, height] of [[1024, 700], [1366, 768], [1440, 980]]) {
      await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      expect(await run(async () => {
        await tick();
        const list = document.querySelector('dialog[open] section').parentElement;
        return list.scrollHeight <= list.clientHeight && list.scrollWidth <= list.clientWidth;
      })).toBe(true);
    }
    await run(async () => {
      document.querySelector('dialog[open]').close();
      await tick();
    });
    const ids = await run(async () => {
      state().navigateToBoard('home');
      await tick();
      const before = await state().exportBackupJSON();
      await openLibrary();
      const ids = [...document.querySelectorAll('[data-scene]')].map((el) => el.dataset.scene);
      document.querySelector('[data-scene=kyoto] button').click();
      await tick();
      document.querySelector('[data-mode=structure]').click();
      await tick();
      document.querySelector('[aria-label="返回模板库"]').click();
      await tick();
      document.querySelector('dialog[open]').close();
      await tick();
      if (
        JSON.stringify(JSON.parse(before).snapshot) !==
        JSON.stringify(JSON.parse(await state().exportBackupJSON()).snapshot)
      )
        throw Error('cancel changed snapshot');
      performance.clearResourceTimings();
      window.sceneStart = performance.now();
      return ids;
    });
    expect(ids).toHaveLength(16);
    const network = (offline) =>
      page.command('Network.emulateNetworkConditions', {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await network(true);
    const records = [];
    for (const id of ids) {
      await run(
        async (id, theme) => {
          document.documentElement.dataset.theme = theme;
          state().navigateToBoard('home');
          await tick();
          await openLibrary();
          await chooseScene(id);
          for (let i = 0; i < 90 && state().activeBoardId === 'home'; i++) await tick();
          await tick();
          await Promise.all(
            [...document.querySelectorAll('[data-card-type="image"] img')].map((img) => img.decode()),
          );
        },
        id,
        ['light', 'warm', 'dark'][records.length % 3],
      );
      if (id === 'kyoto') {
        expect(
          await run(async () => {
            const { json } = await snapshot.exportBoardScene(state(), state().activeBoardId, {
              id: 'c1',
              name: 'test',
              category: '生活',
              revision: 1,
              sort: 1,
            });
            return JSON.parse(json).cards[0].id;
          }),
        ).not.toBe('c1');
      }
      if (process.env.SCENE_CAPTURE) {
        const shot = await page.command('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
        await writeFile(process.env.SCENE_CAPTURE + '/' + id + '.jpg', Buffer.from(shot.data, 'base64'));
      }
      if (['books', 'movies'].includes(id)) {
        for (const cross of [true, false]) {
          const drag = await run((cross) => {
            const columns = document.querySelectorAll('[data-column-id]');
            const source = columns[0].querySelector('[data-column-child]');
            const a = source.getBoundingClientRect();
            const target = columns[cross ? 1 : 0];
            const b = target.querySelectorAll('[data-column-child]')[cross ? 0 : 1].getBoundingClientRect();
            return {
              id: source.dataset.columnChild,
              from: columns[0].dataset.columnId,
              to: target.dataset.columnId,
              start: { x: a.left + 34, y: a.top + 25 },
              end: { x: b.left + 50, y: b.bottom - 6 },
            };
          }, cross);
          const send = (type, point, buttons) =>
            page.command('Input.dispatchMouseEvent', { type, ...point, buttons, button: 'left', clickCount: 1 });
          await send('mousePressed', drag.start, 1);
          await send('mouseMoved', drag.end, 1);
          await run(() => tick());
          await send('mouseReleased', drag.end, 0);
          await run(() => tick());
          expect(await run((id) => [state().cards[id].columnId, state().cards[id].order], drag.id)).toEqual([
            drag.to,
            1,
          ]);
          await run(async () => {
            state().undo();
            await tick();
          });
          expect(await run((id) => [state().cards[id].columnId, state().cards[id].order], drag.id)).toEqual([
            drag.from,
            0,
          ]);
        }
      }
      const record = await run(async (id) => {
        const check = (ok, msg) => {
          if (!ok) throw Error(id + ' ' + msg);
        };
        const cards = () => Object.values(state().cards).filter((c) => c.boardId === state().activeBoardId);
        const create = async (mode) => {
          state().navigateToBoard('home');
          await tick();
          await openLibrary();
          await chooseScene(id, mode);
          for (let i = 0; i < 90 && state().activeBoardId === 'home'; i++) await tick();
          check(state().activeBoardId !== 'home', 'creation');
          check(document.querySelectorAll('[aria-label="快捷布局"] button').length === 4, 'sub-board layouts');
          await tick();
          return state().activeBoardId;
        };
        const board = state().activeBoardId;
        check(board !== 'home', 'creation');
        state().undo();
        check(!state().boards[board] && state().activeBoardId === 'home', 'undo');
        state().redo();
        await tick();
        check(state().activeBoardId === board, 'redo');
        const element = (c) => document.querySelector('[data-card-id="' + c.id + '"]');
        const checkLayout = () => {
          const rects = cards()
            .filter((c) => !c.columnId)
            .map((c) => element(c).getBoundingClientRect());
          for (const [i, r] of rects.entries())
            for (const b of rects.slice(i + 1))
              check(
                r.right <= b.left || b.right <= r.left || r.bottom <= b.top || b.bottom <= r.top,
                'overlap ' + i + ' ' + JSON.stringify([r, b]),
              );
        };
        checkLayout();
        const edit = async (note) => {
          const el = element(note).querySelector('[aria-label="笔记"]');
          el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
          await tick();
          check(el.isContentEditable, 'editor');
          for (const text of ['记录', '', '新内容' + id]) {
            el.textContent = text;
            el.dispatchEvent(new InputEvent('input', { bubbles: true }));
            await tick();
            check(
              text ? state().cards[note.id].html.includes(text) : !state().cards[note.id].html.includes('记录'),
              'input',
            );
          }
          el.blur();
          await tick();
        };
        const note = cards().find((c) => c.type === 'note');
        if (note.columnId) {
          const dest = cards().find((c) => c.type === 'column' && c.id !== note.columnId);
          state().selectCards([note.id]);
          await tick();
          const menu = document.querySelector('[aria-label="移动到分栏"]');
          menu.value = dest.id;
          menu.dispatchEvent(new Event('change', { bubbles: true }));
          check(state().cards[note.id].columnId === dest.id, 'move');
          state().undo();
          check(state().cards[note.id].columnId === note.columnId, 'move undo');
          await tick();
        }
        await edit(note);
        const second = await create(0);
        check(second !== board && !cards().some((c) => c.html?.includes('新内容')), 'isolation');
        const image = cards().find((c) => c.assetId);
        if (image) {
          const original = Object.values(state().cards).find((c) => c.boardId === board && c.assetId);
          check(original.assetId !== image.assetId, 'asset identity');
          state().selectCards([image.id]);
          await tick();
          const input = document.querySelector('[aria-label="选择替换图片"]');
          const transfer = new DataTransfer();
          const blob = await new Promise((resolve) => document.createElement('canvas').toBlob(resolve));
          transfer.items.add(new File([blob], 'new.png', { type: blob.type }));
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          for (let i = 0; i < 30 && state().cards[image.id].assetId === image.assetId; i++) await tick();
          check(
            state().cards[image.id].assetId !== image.assetId &&
              state().cards[image.id].caption === image.caption &&
              state().cards[original.id].assetId === original.assetId,
            'replace',
          );
          state().undo();
          check(state().cards[image.id].assetId === image.assetId, 'replace undo');
          state().redo();
        }
        state().deleteCards([cards().find((c) => c.type === 'note').id]);
        check(!!state().cards[note.id], 'delete');
        const empty = await create(1);
        checkLayout();
        check(
          !cards().some(
            (c) =>
              c.columnId || c.html || c.body || c.items?.length || c.assetId || c.annotations?.length ||
              c.rows?.flat().some((cell) => cell.text || cell.href),
          ),
          'structure',
        );
        let blank = cards().find((c) => c.type === 'note');
        if (!blank) {
          const newId = state().createCard('note', { columnId: cards()[0].id });
          await tick();
          blank = state().cards[newId];
        }
        await edit(blank);
        state().setViewport(empty, { x: 10, y: 12, zoom: 0.75 });
        await tick();
        check(document.querySelector('[data-canvas-world]').style.transform.includes('0.75'), 'zoom');
        const images = Object.values(state().cards)
          .filter((c) => [board, second].includes(c.boardId) && c.assetId)
          .map(({ id, boardId, caption, naturalWidth, naturalHeight, annotations }) => ({
            id, boardId, caption, naturalWidth, naturalHeight, annotations,
          }));
        return { board, second, empty, images, notes: [note.id, blank.id], id };
      }, id);
      records.push(record);
      console.log('canvas', id);
    }
    expect(
      await run(async () => {
        const backup = await state().exportBackupJSON();
        return (await state().importBackupJSON(backup)).ok;
      }),
    ).toBe(true);
    expect(
      await run(() =>
        performance
          .getEntriesByType('resource')
          .filter(
            (e) =>
              e.startTime >= window.sceneStart &&
              /^https?:/.test(e.name) &&
              e.name !== location.origin + '/icons/icon.svg',
          )
          .map((e) => e.name),
      ),
    ).toEqual([]);
    await network(false);
    await page.command('Page.reload');
    await new Promise((resolve) => setTimeout(resolve, 500));
    await ready();
    expect(
      await run(async (rows) => {
        for (const row of rows) {
          if (!row.notes.every((id) => state().cards[id]?.html.includes('新内容' + row.id))) return false;
          for (const board of [row.board, row.second, row.empty]) {
            state().navigateToBoard(board);
            await tick();
            if (state().activeBoardId !== board || !document.querySelector('[data-card-id]')) return false;
            for (const image of row.images.filter((c) => c.boardId === board)) {
              const restored = state().cards[image.id];
              if (!restored?.assetId || restored.boardId !== board || restored.caption !== image.caption) return false;
              if (JSON.stringify(restored.annotations) !== JSON.stringify(image.annotations)) return false;
              const selector = '[data-card-id="' + image.id + '"] img';
              for (let i = 0; i < 30 && !document.querySelector(selector); i++) await tick();
              const img = document.querySelector(selector);
              await img.decode();
              if (img.naturalWidth !== image.naturalWidth || img.naturalHeight !== image.naturalHeight) return false;
            }
          }
        }
        return true;
      }, records),
    ).toBe(true);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 150000);

it('isolates undecodable and wrong-size JPEGs in development and rejects both during production build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scene-check-'));
  let server, chrome;
  try {
    chrome = await openChrome();
    const page = await chrome.page('about:blank');
    const small = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 10;
      return canvas.toDataURL('image/jpeg');
    });
    const broken =
      'data:image/jpeg;base64,' + Buffer.from('ffd8ff313233343536373839ffd9', 'hex').toString('base64');
    const fixtures = { kyoto: small, film: broken };
    const dir = join(root, 'src/templates');
    await mkdir(join(dir, 'assets'), { recursive: true });
    await mkdir(join(dir, 'boards'));
    await writeFile(join(root, 'index.html'), '<!doctype html>');
    await copyFile('src/templates/assets/film-study.jpg', join(dir, 'assets', 'film-study.jpg'));
    for (const [key, data] of Object.entries(fixtures)) {
      const cover = 'gallery-' + key + '.jpg';
      await copyFile('src/templates/assets/' + cover, join(dir, 'assets', cover));
      await copyFile('src/templates/boards/' + key + '.json', join(dir, 'boards', key + '.json'));
      await writeFile(join(dir, 'assets', key + '.jpg'), Buffer.from(data.split(',')[1], 'base64'));
    }
    const failures = [
      /kyoto\.json assets\.cover\.file \(kyoto\.jpg\) cards\.0\.naturalWidth\/naturalHeight .*960×640.*10×10/,
      /film\.json assets\.cover\.file \(film\.jpg\) 图片无法解码/,
    ];
    const message = await build({
      root,
      configFile: resolve('vite.config.ts'),
      logLevel: 'silent',
      build: { write: false },
    }).then(
      () => '',
      (error) => error.message,
    );
    for (const failure of failures) expect(message).toMatch(failure);

    server = await createServer({
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'error',
      plugins: [
        {
          name: 'invalid-image-fixtures',
          enforce: 'pre',
          transform(_code, id) {
            for (const [key, data] of Object.entries(fixtures)) {
              if (id.endsWith('/' + key + '.jpg?scene')) return 'export default ' + JSON.stringify(data);
            }
          },
        },
      ],
    });
    await server.listen();
    await page.command('Network.enable');
    await page.command('Network.setBlockedURLs', { urls: ['https://*'] });
    await page.command('Page.navigate', { url: server.resolvedUrls.local[0] });
    await expect
      .poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20000 })
      .toBe(true);
    await page.evaluate(() =>
      Array.from(document.querySelectorAll('button'))
        .find((b) => b.textContent === '模板库')
        .click(),
    );
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-scene]').length)).toBe(14);
    const errors = await page.evaluate(() => document.querySelector('dialog[open]').textContent);
    for (const failure of failures) expect(errors).toMatch(failure);
    await page.evaluate(() => document.querySelector('[data-scene="coast"] button').click());
    await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-create-scene]:enabled'))).toBe(true);
    await page.evaluate(() => document.querySelector('[data-create-scene]').click());
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            !document.querySelector('dialog[open]') &&
            document.querySelectorAll('[data-card-type="color"]').length === 3,
        ),
      )
      .toBe(true);
  } finally {
    await chrome?.close();
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

it('appends each shortcut below measured content without changing the old cards or jumping sideways', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let chrome;
  try {
    await server.listen();
    chrome = await openChrome();
    const page = await chrome.page(server.resolvedUrls.local[0]);
    await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), {timeout:20000}).toBe(true);
    await page.evaluate("import('/src/store/useWorkspaceStore.ts').then(m=>{window.state=m.useWorkspaceStore.getState})");
    const counts = await page.evaluate(async () => {
      const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const entry = state().createCard('board', {boardId:'home'}); const id = state().cards[entry].targetBoardId;
      state().navigateToBoard(id);
      state().setViewport(id, { x: 12, y: 43, zoom: 0.8 });
      state().createCard('note', {boardId:id, x:50, y:30, initialData:{html:'original',minHeight:312}});
      await tick();
      const roots = () => [...document.querySelectorAll('[data-canvas-world] > [data-card-id]')];
      const counts = [];
      for (const button of document.querySelectorAll('[aria-label="快捷布局"] button')) {
        const old = roots();
        const bottom = Math.max(...old.map(n => n.offsetTop+n.offsetHeight));
        const before = state().cards;
        button.click();
        await tick();
        const added = roots().filter(n => !before[n.dataset.cardId]);
        if (!added.every(n => n.offsetTop >= bottom + 46)) throw Error('overlapping layout');
        if (!old.every(n => before[n.dataset.cardId] === state().cards[n.dataset.cardId])) throw Error('changed original cards');
        const view = state().boards[id].viewport;
        if (view.x !== 12 || view.zoom !== 0.8 || bottom * view.zoom + view.y < 0) throw Error('lost context');
        if (document.querySelector('[data-canvas-world] [contenteditable=true]')) throw Error('unexpected editor focus');
        for (const el of added) {
          const card = state().cards[el.dataset.cardId];
          if (card.type === 'column') {
            const child = Object.values(state().cards).find(c => c.columnId === card.id);
            if (!card.textStyle?.bold || child?.tint !== card.tint + '-soft') throw Error('missing tonal inset');
            const note = el.querySelector('[data-card-id="' + child.id + '"]');
            const fill = getComputedStyle(note).backgroundColor;
            const token = getComputedStyle(note).getPropertyValue('--tint-' + child.tint).trim();
            const rgb = token.match(/[a-f0-9]{2}/gi)?.map(hex => parseInt(hex, 16));
            if (!rgb || fill !== 'rgb(' + rgb.join(', ') + ')' || fill === getComputedStyle(el).backgroundColor) throw Error('missing soft fill');
          } else {
            if (!/data-(hl|color)=/.test(card.html)) throw Error('lost stored text style');
            const title = el.querySelector('span[style] strong');
            if (!title || !/^(中心主题|分支[一二三四])$/.test(title.textContent)) throw Error('lost formatted title');
          }
        }
        counts.push(added.length);
      }
      return counts;
    });
    expect(counts).toEqual([2,3,4,5]);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 60000);

it('places new template entries beside real columns without covering earlier boards', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let chrome;
  try {
    await server.listen();
    chrome = await openChrome();
    const page = await chrome.page(server.resolvedUrls.local[0]);
    const run = page.evaluate;
    const ready = async () => {
      await expect.poll(() => run(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20000 }).toBe(true);
      await run("import('/src/store/useWorkspaceStore.ts').then(m=>{window.state=m.useWorkspaceStore.getState})");
    };
    await ready();
    const parent = await run(() => {
      const s = state();
      const root = s.createCard('board', { boardId: 'home' });
      const boardId = state().cards[root].targetBoardId;
      s.navigateToBoard(boardId);
      s.setViewport(boardId, { x: 114, y: -65, zoom: 1.19 });
      const first = s.createCard('board', { boardId, x: -54, y: 90 });
      s.updateBoard(state().cards[first].targetBoardId, { title: '原有看板' });
      for (let i = 0; i < 3; i++) {
        const columnId = s.createCard('column', { boardId, x: 162 + i * 306, y: 126,
          initialData: { title: '分类 ' + (i + 1), width: 275 } });
        for (let j = 0; j < 6; j++) s.createCard('board', { boardId, columnId });
      }
      return boardId;
    });
    const tick = () => run(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const create = async (id, structure) => {
      await tick();
      await run(() => [...document.querySelectorAll('button')].find(b => b.textContent === '模板库').click());
      await tick();
      await run(id => document.querySelector('[data-scene="'+id+'"] button').click(), id);
      await tick();
      if (structure) { await run(() => document.querySelector('[data-mode=structure]').click()); await tick(); }
      await run(() => document.querySelector('[data-create-scene]').click());
      await expect.poll(() => run(() => state().activeBoardId), { timeout: 12000 }).not.toBe(parent);
      await run(parent => state().navigateToBoard(parent), parent);
      await tick();
    };
    const inspect = () => run(() => {
      const root = document.querySelector('[data-canvas-root]');
      const canvas = root.getBoundingClientRect();
      const elements = [...root.querySelectorAll('[data-canvas-world] > [data-card-id]')];
      const boards = elements.filter(el => el.dataset.cardType === 'board');
      const obstacles = [...elements, root.querySelector('[data-minimap]')];
      for (const el of boards) {
        const r = el.getBoundingClientRect();
        if (r.left < canvas.left || r.top < canvas.top || r.bottom > canvas.bottom || r.right > canvas.right)
          throw Error('entry outside parent viewport');
        for (const other of obstacles) {
          if (el === other) continue;
          const b = other.getBoundingClientRect();
          if (r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom)
            throw Error('entry covered by ' + other.dataset.cardType);
        }
      }
      return boards.map(el => {
        const { x, y } = state().cards[el.dataset.cardId];
        return [x, y];
      }).sort((a,b) => a[1] - b[1]);
    });
    await create('live', false);
    await create('meeting', true);
    const positions = await inspect();
    expect(positions).toEqual([[-54,90],[-54,270],[-54,450]]);
    await run(() => state().exportBackupJSON());
    await page.command('Page.reload');
    await expect.poll(() => run(() => !!document.querySelector('[data-canvas-world] > [data-column-id]'))).toBe(true);
    await ready();
    expect(await inspect()).toEqual(positions);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 60000);
