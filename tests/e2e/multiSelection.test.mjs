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

async function seedTenMixedCards() {
  return page.evaluate(() => {
    const s = window.fixture.useWorkspaceStore.getState();
    const existing = Object.keys(s.cards);
    if (existing.length) s.deleteCards(existing);
    const ids = [
      s.createCard('note', { x: 40, y: 40, initialData: { html: '<p>Mixed Note 1</p>', width: 220, labels: [{ id: 'l1', text: 'Alpha', color: 'blue' }] } }),
      s.createCard('todo', { x: 80, y: 70, initialData: {
        title: 'Mixed Todo 2', width: 250,
        items: [
          { id: 't1', text: 'Task A', done: false, dueDate: '2026-12-25' },
          { id: 't2', text: 'Task B', done: true },
          { id: 't3', text: 'Task C', done: false },
        ],
      } }),
      s.createCard('link', { x: 110, y: 60, initialData: { url: 'https://example.com', title: 'Example Link', hostname: 'example.com', width: 240 } }),
      s.createCard('image', { x: 150, y: 90, initialData: { caption: 'Caption 4', width: 260, naturalWidth: 400, naturalHeight: 300 } }),
      s.createCard('table', { x: 180, y: 120, initialData: { headers: ['Col1', 'Col2'], rows: [[{ text: 'R1C1' }, { text: 'R1C2' }]], width: 280 } }),
      s.createCard('column', { x: 220, y: 50, initialData: { title: 'Mixed Column 6', width: 240 } }),
      s.createCard('board', { x: 260, y: 110, initialData: { width: 144 } }),
      s.createCard('document', { x: 300, y: 80, initialData: { title: 'Mixed Doc 8', body: '# Outline', width: 240, minHeight: 140, lockedSize: true } }),
      s.createCard('heading', { x: 340, y: 140, initialData: { text: 'Mixed Heading 9', level: 2, align: 'left', width: 220 } }),
      s.createCard('color', { x: 40, y: 240, initialData: { hex: '#3B82F6', name: 'Cobalt', width: 180, lockedPosition: true } }),
    ];
    const lineId = s.createLine(ids[0], ids[1]);
    s.selectCards(ids);
    return { ids, lineId };
  });
}

it('shows exactly one unified toolbar across mixed selections and all four canvas edges, and arranges 10 cards without overlap with single-step undo', async () => {
  const { ids, lineId } = await seedTenMixedCards();

  // Verify only one toolbar is visible (multi-select toolbar) and zero per-card toolbars are visible.
  await expect.poll(() => page.evaluate(() => {
    const multi = document.querySelectorAll('[data-multi-select-toolbar]');
    const visiblePerCard = [...document.querySelectorAll('[data-card-toolbar]')].filter(el => {
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
    });
    return { multiCount: multi.length, visiblePerCardCount: visiblePerCard.length };
  })).toEqual({ multiCount: 1, visiblePerCardCount: 0 });

  // Verify toolbar stays inside canvas bounds across 4 edges, zooms (25%, 100%, 200%), and 3 themes.
  const edgeChecks = await page.evaluate(() => {
    const root = document.querySelector('[data-canvas-root]');
    const store = window.fixture.useWorkspaceStore.getState();
    const scenarios = [
      { theme: 'light', x: -1200, y: -900, zoom: 1 },
      { theme: 'warm', x: 900, y: -900, zoom: 0.25 },
      { theme: 'dark', x: -1200, y: 700, zoom: 2 },
      { theme: 'light', x: 900, y: 700, zoom: 1 },
    ];
    const results = [];
    for (const sc of scenarios) {
      document.documentElement.dataset.theme = sc.theme;
      store.setViewport(store.activeBoardId, { x: sc.x, y: sc.y, zoom: sc.zoom });
      const bounds = root.getBoundingClientRect();
      const bar = document.querySelector('[data-multi-select-toolbar]');
      const box = bar.getBoundingClientRect();
      const visiblePerCard = [...document.querySelectorAll('[data-card-toolbar]')].filter(el => {
        const style = getComputedStyle(el);
        return style.display !== 'none' && Number(style.opacity) > 0;
      }).length;
      results.push({
        inside: box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom,
        visiblePerCard,
      });
    }
    store.setViewport(store.activeBoardId, { x: 0, y: 0, zoom: 1 });
    return results;
  });
  for (const check of edgeChecks) {
    expect(check).toEqual({ inside: true, visiblePerCard: 0 });
  }

  // Record exact state before grid arrange.
  const beforeGrid = await page.evaluate(cardIds => {
    const s = window.fixture.useWorkspaceStore.getState();
    return {
      cards: Object.fromEntries(cardIds.map(id => [id, structuredClone(s.cards[id])])),
      lines: structuredClone(s.lines),
    };
  }, ids);

  // Test row, column, and grid arrangement; verify zero overlaps & locked card rules.
  for (const label of ['横排整理', '竖排整理', '网格整理']) {
    await page.evaluate(name => {
      document.querySelector(`[data-multi-select-toolbar] button[aria-label="${name}"]`).click();
    }, label);

    const check = await page.evaluate(cardIds => {
      const s = window.fixture.useWorkspaceStore.getState();
      const boxes = cardIds.map(id => {
        const el = document.querySelector(`[data-canvas-world] > [data-card-id="${CSS.escape(id)}"]`);
        const rect = el.getBoundingClientRect();
        return { id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      });
      const collisions = [];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
            collisions.push([a.id, b.id]);
          }
        }
      }
      return {
        collisions,
        lockedPos: { x: s.cards[cardIds[9]].x, y: s.cards[cardIds[9]].y },
        lockedSize: { width: s.cards[cardIds[7]].width, minHeight: s.cards[cardIds[7]].minHeight },
      };
    }, ids);

    expect(check.collisions, `Collisions after ${label}`).toEqual([]);
    expect(check.lockedPos).toEqual({ x: 40, y: 240 });
    expect(check.lockedSize).toEqual({ width: 240, minHeight: 140 });
  }

  // Undo 3 times (grid -> column -> row -> initial) — verify each is a single undo step and final matches initial exactly.
  for (let step = 0; step < 3; step += 1) {
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
    });
  }

  const afterUndo = await page.evaluate(cardIds => {
    const s = window.fixture.useWorkspaceStore.getState();
    return {
      cards: Object.fromEntries(cardIds.map(id => [id, s.cards[id]])),
      lines: s.lines,
    };
  }, ids);

  expect(afterUndo.cards).toEqual(beforeGrid.cards);
  expect(afterUndo.lines).toEqual(beforeGrid.lines);
  expect(afterUndo.lines[lineId]).toBeTruthy();
});

it('shows only shared style attributes in batch popover and copies/pastes compatible styles with keyboard & menu without hijacking plain paste or editors', async () => {
  const { ids } = await seedTenMixedCards();

  // 1. Mixed selection with a board card: batch style popover hides surface rows, shows copy/paste fallback.
  const mixedPopover = await page.evaluate(([noteId, boardId]) => {
    const s = window.fixture.useWorkspaceStore.getState();
    s.selectCards([noteId, boardId]);
    return true;
  }, [ids[0], ids[6]]);
  expect(mixedPopover).toBe(true);

  await page.evaluate(() => {
    document.querySelector('[data-multi-select-toolbar] button[aria-label="批量样式"]').click();
  });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[role="dialog"][aria-label="批量样式"]'))).toBe(true);
  const mixedDialogCheck = await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="批量样式"]');
    const box = dlg.getBoundingClientRect();
    return {
      hasPaperGroup: !!dlg.querySelector('[aria-label="背景底色"]'),
      hasCopyBtn: dlg.textContent.includes('复制样式'),
      inViewport: box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight,
    };
  });
  expect(mixedDialogCheck).toEqual({ hasPaperGroup: false, hasCopyBtn: true, inViewport: true });

  // Close popover with Escape without clearing selection.
  await page.evaluate(() => {
    const dlg = document.querySelector('[role="dialog"][aria-label="批量样式"]');
    dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => !document.querySelector('[role="dialog"][aria-label="批量样式"]'))).toBe(true);

  // 2. Style a note card, copy style via Ctrl+Shift+C, select all 10 cards, paste style via Ctrl+Shift+V.
  const styleResult = await page.evaluate(cardIds => {
    const s = window.fixture.useWorkspaceStore.getState();
    s.updateCard(cardIds[0], { tint: 'sage', topStripColor: 'teal', transparent: true });
    const countBefore = Object.keys(window.fixture.useWorkspaceStore.getState().cards).length;
    s.selectCards([cardIds[0]]);

    // Copy style via shortcut.
    const copyEv = new KeyboardEvent('keydown', { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(copyEv);

    // Select all 10 mixed cards.
    s.selectCards(cardIds);
    const pasteEv = new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(pasteEv);

    // Simulate a trailing synthetic paste event right after keydown — must NOT create a new card!
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Should not create card');
    const syntheticPaste = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    document.dispatchEvent(syntheticPaste);

    const after = window.fixture.useWorkspaceStore.getState().cards;
    return {
      copyPrevented: copyEv.defaultPrevented,
      pastePrevented: pasteEv.defaultPrevented,
      syntheticPastePrevented: syntheticPaste.defaultPrevented,
      countBefore,
      countAfter: Object.keys(after).length,
      todoTint: after[cardIds[1]].tint,
      todoStrip: after[cardIds[1]].topStripColor,
      todoTransparent: after[cardIds[1]].transparent,
      todoDueDate: after[cardIds[1]].type === 'todo' ? after[cardIds[1]].items[0].dueDate : null,
      boardTint: after[cardIds[6]].tint,
      colorHex: after[cardIds[9]].type === 'color' ? after[cardIds[9]].hex : null,
      colorTint: after[cardIds[9]].tint,
    };
  }, ids);

  expect(styleResult).toEqual({
    copyPrevented: true,
    pastePrevented: true,
    syntheticPastePrevented: true,
    countBefore: 10,
    countAfter: 10,
    todoTint: 'sage',
    todoStrip: 'teal',
    todoTransparent: undefined,
    todoDueDate: '2026-12-25',
    boardTint: undefined,
    colorHex: '#3B82F6',
    colorTint: 'sage',
  });

  // Single undo reverts all 10 cards' styles cleanly.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  const afterStyleUndo = await page.evaluate(cardIds => {
    const after = window.fixture.useWorkspaceStore.getState().cards;
    return {
      todoTint: after[cardIds[1]].tint,
      colorTint: after[cardIds[9]].tint,
    };
  }, ids);
  expect(afterStyleUndo).toEqual({ todoTint: undefined, colorTint: undefined });

  // 3. Counter-examples: empty selection does NOT hijack Ctrl+Shift+C, and blank-canvas Ctrl+Shift+V still pastes plain text.
  const counterExamples = await page.evaluate(async () => {
    const s = window.fixture.useWorkspaceStore.getState();
    s.clearSelection();

    // Browser-reserved Ctrl+Shift+C on empty selection must NOT be prevented.
    const emptyCopy = new KeyboardEvent('keydown', { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(emptyCopy);

    // Editor focus must NOT be intercepted by Ctrl+Shift+V.
    const editor = document.createElement('textarea');
    document.body.append(editor);
    editor.focus();
    const editorPaste = new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    editor.dispatchEvent(editorPaste);
    editor.remove();

    // Blank canvas Ctrl+Shift+V still runs forced plain-text paste (creates 1 note card).
    const beforeCount = Object.keys(window.fixture.useWorkspaceStore.getState().cards).length;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: async () => 'https://example.com/plain-text-kept' },
    });
    const blankPaste = new KeyboardEvent('keydown', { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(blankPaste);
    await new Promise(resolve => setTimeout(resolve, 60));
    const afterCards = window.fixture.useWorkspaceStore.getState().cards;
    const afterCount = Object.keys(afterCards).length;
    const created = Object.values(afterCards).find(c => c.type === 'note' && c.html.includes('plain-text-kept'));

    return {
      emptyCopyPrevented: emptyCopy.defaultPrevented,
      editorPastePrevented: editorPaste.defaultPrevented,
      blankPastePrevented: blankPaste.defaultPrevented,
      addedCount: afterCount - beforeCount,
      createdType: created?.type ?? null,
    };
  });

  expect(counterExamples).toEqual({
    emptyCopyPrevented: false,
    editorPastePrevented: false,
    blankPastePrevented: false,
    addedCount: 1,
    createdType: 'note',
  });
});

it('distributes horizontally and vertically around an interior position-locked anchor via toolbar without overlap or no-op history', async () => {
  async function runAxisCheck(axis) {
    const horizontal = axis === 'horizontal';
    const buttonLabel = horizontal ? '水平等距' : '垂直等距';
    const coord = horizontal ? 'x' : 'y';

    // Seed 4 100x100 cards: [0, 150, 300(locked), 900] cleanly via backup import so undo stack starts empty.
    const ids = await page.evaluate(async isHoriz => {
      const s = window.fixture.useWorkspaceStore.getState();
      const now = Date.now();
      const home = s.boards.home;
      const coords = [0, 150, 300, 900];
      const cardIds = ['dist-a', 'dist-b', 'dist-c', 'dist-d'];
      const cards = {};
      cardIds.forEach((id, i) => {
        cards[id] = {
          id,
          boardId: 'home',
          columnId: null,
          order: 0,
          type: 'note',
          x: isHoriz ? coords[i] : 0,
          y: isHoriz ? 0 : coords[i],
          width: 100,
          minHeight: 100,
          zIndex: i + 1,
          html: '',
          ...(i === 2 ? { lockedPosition: true } : {}),
          createdAt: now,
          updatedAt: now,
        };
      });
      const backup = JSON.stringify({
        app: 'paulnote',
        schemaVersion: 1,
        exportedAt: now,
        snapshot: { schemaVersion: 1, boards: { home }, cards, lines: {}, trash: [], updatedAt: now },
        assets: [],
      });
      await s.importBackupJSON(backup);
      window.fixture.useWorkspaceStore.getState().selectCards(cardIds);
      return cardIds;
    }, horizontal);

    await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-multi-select-toolbar]'))).toBe(true);

    // 1. Already evenly spaced between outer bound (0) and locked anchor (300): clicking distribute must be a no-op with zero history.
    await page.evaluate(label => {
      document.querySelector(`[data-multi-select-toolbar] button[aria-label="${label}"]`).click();
    }, buttonLabel);

    const afterEven = await page.evaluate((cardIds, key) => {
      const s = window.fixture.useWorkspaceStore.getState();
      return {
        positions: cardIds.map(id => s.cards[id][key]),
        canUndo: s.canUndo(),
      };
    }, ids, coord);
    expect(afterEven).toEqual({ positions: [0, 150, 300, 900], canUndo: false });

    // 2. Move second card to 120 (non-evenly spaced), click distribute -> moves to 150, locked stays at 300, zero overlap, single-step undo back to 120.
    await page.evaluate((id, key) => {
      window.fixture.useWorkspaceStore.getState().updateCard(id, { [key]: 120 });
    }, ids[1], coord);

    await page.evaluate(label => {
      document.querySelector(`[data-multi-select-toolbar] button[aria-label="${label}"]`).click();
    }, buttonLabel);

    const afterUneven = await page.evaluate((cardIds, key) => {
      const s = window.fixture.useWorkspaceStore.getState();
      const boxes = cardIds.map(id => {
        const el = document.querySelector(`[data-canvas-world] > [data-card-id="${CSS.escape(id)}"]`);
        const rect = el.getBoundingClientRect();
        return { id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      });
      const collisions = [];
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
            collisions.push([a.id, b.id]);
          }
        }
      }
      return {
        positions: cardIds.map(id => Math.round(s.cards[id][key])),
        collisions,
      };
    }, ids, coord);

    expect(afterUneven).toEqual({ positions: [0, 150, 300, 900], collisions: [] });

    // Single undo restores card 2 back to 120 while locked anchor remains at 300.
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const afterUndo = await page.evaluate((cardIds, key) => {
      const s = window.fixture.useWorkspaceStore.getState();
      return cardIds.map(id => Math.round(s.cards[id][key]));
    }, ids, coord);
    expect(afterUndo).toEqual([0, 120, 300, 900]);
  }

  await runAxisCheck('horizontal');
  await runAxisCheck('vertical');
});
