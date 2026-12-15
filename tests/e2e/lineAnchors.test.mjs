import { expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

it('snaps both handles to reachable edge slots, reconnects, cancels and persists across reload', async () => {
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
    const [id, a, b, c] = await run(() => {
      const s = state();
      const entry = s.createCard('board', {boardId:'home'}); const boardId = state().cards[entry].targetBoardId;
      s.navigateToBoard(boardId);
      s.setViewport(boardId, { x: 32, y: 50, zoom: 0.8 });
      const note = (x,y) => s.createCard('note', { boardId,x,y,initialData: { html:'sample',width:240,minHeight:140 } });
      const a=note(80,100), b=note(700,250), c=note(500,650);
      const id = s.createLine(a,b);
      s.selectLine(id);
      return [id,a,b,c];
    });
    const tick = () => run(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const get = () => run(id => state().lines[id], id);
    const point = (selector, x=0.5, y=0.5) => run(([sel,x,y]) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x:r.left+r.width*x, y:r.top+r.height*y };
    }, [selector,x,y]);
    const drag = async (handle, target, x, y) => {
      await tick();
      const sel = '[data-line-handle="'+handle+'"]';
      const start = await point(sel);
      const end = target ? await point('[data-card-id="'+target+'"]',x,y) : {x:1050,y:600};
      const send = (type, coords, buttons) => page.command('Input.dispatchMouseEvent',
        { type, ...coords, button:'left', buttons, clickCount:1 });
      await send('mousePressed', start, 1);
      await send('mouseMoved', end, 1);
      await tick();
      const preview = await point(sel);
      if (target && target !== a) {
        expect(await run(() => !!document.querySelector('rect[data-line-target]'))).toBe(true);
        expect(await run(() => document.querySelectorAll('svg[aria-label="连线"] circle:not([data-line-handle] *)').length)).toBe(0);
        expect(await run(() => !!document.querySelector('[role=group][aria-label="连线"]'))).toBe(false);
      }
      await send('mouseReleased', end, 0);
      await tick();
      if (target && target !== a) expect(await point(sel)).toEqual(preview);
    };
    await drag('end', b, 0.25, 0.07);
    expect((await get()).endAnchor).toEqual({side:'top',ratio:expect.closeTo(0.275,3)});
    await drag('end', b, 0.02, 0.7);
    expect((await get()).endAnchor.side).toBe('left');
    await drag('start', a, 0.97, 0.4);
    expect((await get()).startAnchor.side).toBe('right');
    await drag('end', c, 0.65, 0.02);
    const line = await get();
    expect(line).toMatchObject({toCardId:c,endAnchor:{side:'top',ratio:expect.closeTo(0.65,2)}});
    await drag('end', a, 0.4, 0.3);
    await drag('end', null);
    expect(await get()).toEqual(line);
    await run(() => state().undo());
    expect((await get()).toCardId).toBe(b);
    await run(() => state().redo());
    await run(c => state().updateCard(c, {x:600,width:360}),c);
    await tick();
    const expected = await point('[data-card-id="'+c+'"]',line.endAnchor.ratio,0);
    const handle = await point('[data-line-handle=end]');
    expect(Math.hypot(handle.x-expected.x,handle.y-expected.y)).toBeLessThan(1);
    const saved = await run(async id => JSON.parse(await state().exportBackupJSON()).snapshot.lines[id],id);
    expect(saved.endAnchor).toEqual(line.endAnchor);
    await page.command('Page.reload');
    await new Promise(r => setTimeout(r,300));
    await ready();
    expect((await get()).startAnchor).toEqual(line.startAnchor);
    expect((await get()).endAnchor).toEqual(line.endAnchor);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 60000);

it('keeps faces clickable, reroutes pinned ends, avoids the controls and creates a connected card in one undo', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let chrome;
  try {
    await server.listen();
    chrome = await openChrome();
    const page = await chrome.page(server.resolvedUrls.local[0]);
    const run = page.evaluate;
    const tick = () => run(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect.poll(() => run(() => !!document.querySelector('[data-canvas-root]')), { timeout: 20000 }).toBe(true);
    await run("import('/src/store/useWorkspaceStore.ts').then(m=>{window.state=m.useWorkspaceStore.getState})");
    const [a,b,c,id] = await run(() => {
      const s = state();
      const entry = s.createCard('board', { boardId: 'home' });
      const board = state().cards[entry].targetBoardId;
      s.navigateToBoard(board);
      s.setViewport(board, { x: 0, y: 0, zoom: 1 });
      const note = (x, html) => s.createCard('note', { boardId: board, x, y: 160, initialData: { html, minHeight: 100 } });
      const a = note(50, '中心主题'), b = note(780, '分支一'), c = note(410, '分支二');
      const id = s.createLine(a,b);
      s.updateLine(id, { startAnchor: {side:'right',ratio:0.7}, endAnchor: {side:'left',ratio:0.7} });
      return [a,b,c,id];
    });
    await tick();
    const face = await run(c => {
      const rect = document.querySelector('[data-card-id="'+c+'"]').getBoundingClientRect();
      return document.elementFromPoint(rect.left+100,rect.top+68)?.closest('[data-card-id]')?.dataset.cardId;
    },c);
    expect(face).toBe(c);
    // Compare actual exported pixels, including the hit area of the intervening note.
    await run("import('/src/lib/exportBoard.ts').then(m => { window.exportBoardToPng = m.exportBoardToPng; })");
    const png = await run(async () => {
      const s = state();
      const render = async lines => {
        const blob = await exportBoardToPng(s.activeBoardId, { boards: s.boards, cards: s.cards, lines }, { scale: 1 });
        const image = await createImageBitmap(blob);
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
        ctx.drawImage(image, 0, 0);
        image.close();
        return ctx;
      };
      const base = await render({});
      const withLines = await render(s.lines);
      const changed = x => {
        const pixels = ctx => ctx.getImageData(x, 26, 32, 40).data;
        const original = pixels(base);
        return pixels(withLines).some((v,i) => v !== original[i]);
      };
      // The left edge of the board is x=50, with 24px of export padding.
      return { gap: changed(300), card: changed(480) };
    });
    expect(png).toEqual({ gap: true, card: false });
    const mouse = (type, at, buttons=0) => page.command('Input.dispatchMouseEvent',
      { type, x:at.x, y:at.y, button:'left', buttons, clickCount:1 });
    const point = selector => run(sel => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x:r.left+r.width/2,y:r.top+r.height/2 };
    }, selector);
    const click = async at => {
      await mouse('mouseMoved', at);
      await mouse('mousePressed', at, 1);
      await mouse('mouseReleased', at);
      await tick();
    };
    const card = id => '[data-card-id="'+id+'"]';
    const start = await point(card(a));
    const dest = { x: start.x + 1020, y: start.y };
    await mouse('mousePressed', start, 1);
    await mouse('mouseMoved', dest, 1);
    await tick();
    const path = () => run(() => document.querySelector('[data-line-id] path').getAttribute('d').match(/-?[\d.]+/g).map(Number));
    expect((await path())[0]).toBeGreaterThan((await path())[2]);
    await mouse('mouseReleased', dest);
    await tick();
    const coords = await path();
    expect(coords[0]).toBe(await run(a => state().cards[a].x, a));
    expect(coords[2]).toBe(1020);
    await run(([a,b,id]) => {
      state().updateCard(a,{x:70,y:16});
      state().updateCard(b,{x:355,y:134});
      state().selectLine(id);
    },[a,b,id]);
    await tick();
    const reachable = () => run(() => {
      const bar = document.querySelector('[role=group][aria-label="连线"]').getBoundingClientRect();
      const root = document.querySelector('[data-canvas-root]').getBoundingClientRect();
      return bar.left >= root.left && bar.right <= root.right && bar.top >= root.top && bar.bottom <= root.bottom &&
        [...document.querySelectorAll('[data-line-handle]')].every(el => {
          const r = el.getBoundingClientRect();
          return (bar.bottom <= r.top || bar.top >= r.bottom || bar.left >= r.right || bar.right <= r.left) &&
            el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        });
    });
    expect(await reachable()).toBe(true);
    const end = await point('[data-line-handle=end]');
    await mouse('mousePressed',end,1);
    await mouse('mouseMoved',{x:end.x+4,y:end.y-20},1);
    await tick();
    await mouse('mouseReleased',{x:end.x+4,y:end.y-20});
    await tick();
    expect(await reachable()).toBe(true);
    await run(a => state().selectCards([a]),a);
    await tick();
    const button = await point('[data-connect-from="'+a+'"]');
    const blank = {x:890,y:520};
    const menu = () => run(() => !!document.querySelector('[role=menu][aria-label="新建并连接"]'));
    await click(button);
    await click(blank);
    expect(await menu()).toBe(true);
    await page.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    await tick();
    expect(await menu()).toBe(false);
    const counts = () => run(() => {
      const s = state();
      return [s.cards,s.lines].map(group => Object.values(group).filter(v => v.boardId===s.activeBoardId).length);
    });
    expect(await counts()).toEqual([3,1]);
    const startDrag = async to => {
      await mouse('mouseMoved',button);
      await mouse('mousePressed',button,1);
      await mouse('mouseMoved',to,1);
      await tick();
    };
    await startDrag(blank);
    await page.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    await mouse('mouseReleased',blank);
    await tick();
    expect(await run(() => state().connectingFromCardId)).toBeNull();
    expect(await menu()).toBe(false);
    await run(a => state().selectCards([a]),a);
    await tick();
    const existing = await point(card(b));
    existing.x -= 100;
    existing.y += 20;
    await startDrag(existing);
    await mouse('mouseReleased',existing);
    await tick();
    expect(await counts()).toEqual([3,2]);
    expect(await run(([a,b]) => Object.values(state().lines).some(l =>
      l.fromCardId===a && l.toCardId===b && l.endAnchor?.side==='left' && Math.abs(l.endAnchor.ratio-0.68)<0.001),[a,b])).toBe(true);
    await run(a => { state().undo(); state().selectCards([a]); },a);
    await tick();
    await startDrag(blank);
    await tick();
    await mouse('mouseReleased',blank);
    await tick();
    expect(await menu()).toBe(true);
    await click(await point('[role=menuitem][aria-label="新建笔记"]'));
    expect(await counts()).toEqual([4,2]);
    expect(await run(a => {
      const s=state();
      return !s.connectingFromCardId && Object.values(s.lines).some(l =>
        l.fromCardId === a && l.toCardId === s.selectedCardIds[0] && s.cards[l.toCardId].type === 'note');
    },a)).toBe(true);
    await run(() => state().undo());
    expect(await counts()).toEqual([3,1]);
    await run(() => state().redo());
    expect(await counts()).toEqual([4,2]);
    await page.command('Emulation.setDeviceMetricsOverride',{width:390,height:780,deviceScaleFactor:1,mobile:false});
    await run(id => {
      state().setViewport(state().activeBoardId,{x:0,y:0,zoom:0.65});
      state().selectLine(id);
    },id);
    await tick();
    expect(await reachable()).toBe(true);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 60000);
