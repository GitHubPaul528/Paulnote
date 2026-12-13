import { expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

it('pins either handle inside a card, reconnects, cancels and persists across reload', async () => {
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
      await send('mouseReleased', end, 0);
      await tick();
      if (target && target !== a) expect(await point(sel)).toEqual(preview);
    };
    await drag('end', b, 0.25, 0.07);
    expect((await get()).endAnchor).toEqual({side:'top',ratio:expect.closeTo(0.25,2)});
    await drag('end', b, 0.96, 0.7);
    expect((await get()).endAnchor.side).toBe('right');
    await drag('start', a, 0.04, 0.4);
    expect((await get()).startAnchor.side).toBe('left');
    await drag('end', c, 0.65, 0.92);
    const line = await get();
    expect(line).toMatchObject({toCardId:c,endAnchor:{side:'bottom',ratio:expect.closeTo(0.65,2)}});
    await drag('end', a, 0.4, 0.3);
    await drag('end', null);
    expect(await get()).toEqual(line);
    await run(() => state().undo());
    expect((await get()).toCardId).toBe(b);
    await run(() => state().redo());
    await run(c => state().updateCard(c, {x:600,width:360}),c);
    await tick();
    const expected = await point('[data-card-id="'+c+'"]',line.endAnchor.ratio,1);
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
