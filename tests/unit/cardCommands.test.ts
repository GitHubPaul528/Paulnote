import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  canvasPasteBlocked,
  commitCardsWithAssets,
  copySelectionCommand,
  createCardCommand,
  createConnectedCard,
  deleteSelectionCommand,
  duplicateCardsCommand,
  isPlainPasteChord,
  moveToUnsortedCommand,
  pasteInternalCardsCommand,
  pastePlainTextCommand,
  readLocalViewPreferences,
  resolveClipboardRoute,
  withStagedAssets,
  writeLocalViewPreferences,
} from '../../src/lib/cardCommands';
import {
  clearCardClipboard,
  copyCardsToClipboard,
  internalClipboardHtml,
} from '../../src/lib/cardClipboard';
import { getAsset, putAsset, replaceWorkspace } from '../../src/lib/idb';
import { classifySmartPaste, commitSmartPaste } from '../../src/lib/smartPaste';
import { isTypingTarget, workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card, CardId, StoredAsset } from '../../src/types/workspace';

const state = () => useWorkspaceStore.getState();
const baseKeys = {
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  target: null,
  code: '',
};

function makeAsset(id: string, byte = 7): StoredAsset {
  return {
    id,
    mimeType: 'image/png',
    blob: new Blob([new Uint8Array([137, 80, 78, 71, byte])], { type: 'image/png' }),
    width: 100,
    height: 80,
    createdAt: Date.now(),
  };
}

function fakeTarget(matches: string[], contentEditable = 'false'): EventTarget {
  return Object.assign(new EventTarget(), {
    closest(selector: string) {
      const parts = selector.split(',').map(s => s.trim());
      if (parts.some(part => matches.includes(part))) {
        return { getAttribute: (name: string) => (name === 'contenteditable' ? contentEditable : null) };
      }
      return null;
    },
  });
}

beforeEach(async () => {
  clearCardClipboard();
  if (!state().hydrated) {
    await replaceWorkspace(createSeed(), []);
    await state().hydrateFromIDB();
  }
  const emptyBackup = JSON.stringify({
    app: 'paulnote',
    schemaVersion: 1,
    exportedAt: Date.now(),
    snapshot: createSeed(),
    assets: [],
  });
  await state().importBackupJSON(emptyBackup);
  if (state().activeBoardId !== 'home') state().navigateToBoard('home');
  state().clearSelection();
});

afterEach(() => {
  clearCardClipboard();
  vi.unstubAllGlobals();
});

it('creates every connected menu choice to the left in one undo and ignores cancelled or stale sources', () => {
  const s = state();
  const from = { x: 360, y: 90, width: 240, height: 54 };
  const point = { x: 345, y: 105 };
  const source = s.createCard('note', { x: from.x, y: from.y });
  const before = state();
  for (const type of ['note','todo','table','link','document','media','heading','color','sketch','column','board'] as const) {
    s.startConnecting(source);
    const result = createConnectedCard(type, source, from, point);
    expect(result?.ok).toBe(true);
    const [id] = state().selectedCardIds;
    const card = state().cards[id];
    expect(card.type).toBe(type);
    expect(card.x + card.width).toBeLessThan(from.x);
    expect(Object.values(state().lines)).toMatchObject([{ fromCardId: source, toCardId: id, endMarker: 'arrow' }]);
    s.undo();
    expect(state().boards).toEqual(before.boards);
    expect(state().cards).toEqual(before.cards);
    expect(state().lines).toEqual(before.lines);
  }
  s.startConnecting(null);
  expect(createConnectedCard('note', source, from, point)).toBeUndefined();
  s.startConnecting(source);
  s.updateCard(source, { boardId: 'unsorted' });
  expect(createConnectedCard('note', source, from, point)).toBeUndefined();
  expect(Object.keys(state().cards)).toEqual([source]);
  expect(state().lines).toEqual({});
});

it('round-trips all 12 card types and lock metadata in v1 backup and rejects invalid imports without overwriting', async () => {
  const s = state();
  await putAsset(makeAsset('img-fixture-1', 1));
  await putAsset(makeAsset('media-fixture-1', 2));

  const col = s.createCard('column', { x: 0, y: 0, initialData: { title: '基准分栏', lockedPosition: true } });
  const note = s.createCard('note', { columnId: col, initialData: { html: '基准笔记', lockedSize: true } });
  const link = s.createCard('link', { x: 280, y: 0, initialData: { url: 'https://example.com/a', title: '示例' } });
  const todo = s.createCard('todo', {
    x: 280, y: 120,
    initialData: { title: '清单', items: [{ id: 't1', text: '事项一', done: false, dueDate: '2026-12-20' }] },
  });
  const image = s.createCard('image', {
    x: 560, y: 0,
    initialData: { assetId: 'img-fixture-1', caption: '配图', naturalWidth: 100, naturalHeight: 80 },
  });
  const table = s.createCard('table', {
    x: 560, y: 180,
    initialData: { headers: ['列1', '列2'], rows: [[{ text: '甲' }, { text: '乙' }]] },
  });
  const board = s.createCard('board', { x: 0, y: 240 });
  const doc = s.createCard('document', { x: 280, y: 280, initialData: { title: '长文', body: '# 标题\n正文', viewMode: 'card' } });
  const heading = s.createCard('heading', { x: 0, y: 360, initialData: { text: '分区标题', level: 2, align: 'left' } });
  const color = s.createCard('color', { x: 280, y: 420, initialData: { hex: '#436FCE', name: '钴蓝' } });
  const media = s.createCard('media', {
    x: 560, y: 360,
    initialData: { mediaKind: 'audio', url: '', assetId: 'media-fixture-1', title: '音频样例' },
  });
  const sketch = s.createCard('sketch', {
    x: 840, y: 0,
    initialData: { strokes: [{ id: 's1', color: '#222222', width: 2, points: [{ x: 0.1, y: 0.2 }] }], caption: '草图' },
  });
  const line = s.createLine(note, link, 'curved');
  expect(line).toBeTruthy();

  const types = new Set(Object.values(state().cards).map(card => card.type));
  expect(types).toEqual(new Set([
    'note', 'link', 'todo', 'image', 'table', 'board', 'column', 'document', 'heading', 'color', 'media', 'sketch',
  ]));

  const exported = await state().exportBackupJSON();
  const parsed = JSON.parse(exported);
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.snapshot.cards[col].lockedPosition).toBe(true);
  expect(parsed.snapshot.cards[note].lockedSize).toBe(true);
  expect(parsed.snapshot.cards[link].lockedPosition).toBeUndefined();

  // Corrupt one card in the backup (invalid width) and verify live workspace is untouched.
  const invalidWidth = structuredClone(parsed);
  invalidWidth.snapshot.cards[note].width = -50;
  expect(await state().importBackupJSON(JSON.stringify(invalidWidth))).toEqual({ ok: false, error: 'INVALID_JSON' });

  // Corrupt lock field type (string instead of boolean) -> rejected, live state preserved.
  const invalidLock = structuredClone(parsed);
  invalidLock.snapshot.cards[link].lockedPosition = 'yes';
  expect(await state().importBackupJSON(JSON.stringify(invalidLock))).toEqual({ ok: false, error: 'INVALID_JSON' });

  // Unknown card type -> rejected, live state preserved.
  const unknownType = structuredClone(parsed);
  unknownType.snapshot.cards[heading].type = 'unknown_future_card';
  expect(await state().importBackupJSON(JSON.stringify(unknownType))).toEqual({ ok: false, error: 'INVALID_JSON' });

  expect(Object.keys(state().cards)).toHaveLength(12);
  expect(state().cards[sketch]?.type).toBe('sketch');
  expect(state().cards[board]?.type).toBe('board');
  expect(state().cards[todo]?.type).toBe('todo');
  expect(state().cards[doc]?.type).toBe('document');
  expect(state().cards[color]?.type).toBe('color');
  expect(state().cards[image]?.type).toBe('image');
  expect(state().cards[table]?.type).toBe('table');
  expect(state().cards[media]?.type).toBe('media');
  expect(state().lines[line!]).toBeTruthy();

  // Valid round-trip succeeds cleanly.
  expect(await state().importBackupJSON(exported)).toEqual({ ok: true });
  expect(Object.keys(state().cards)).toHaveLength(12);
  expect(state().cards[col]?.lockedPosition).toBe(true);
  expect(state().cards[note]?.lockedSize).toBe(true);
  expect(state().cards[link]?.lockedPosition).toBeUndefined();
});

it('commits multi-card transactions atomically in one undo step and rolls back completely on mid-batch failure', () => {
  const s = state();
  const anchor = s.createCard('note', { x: 0, y: 0, initialData: { html: '初始' } });
  const beforeCards = state().cards;
  const beforeLines = state().lines;
  const beforeSelected = state().selectedCardIds;

  // Mid-batch failure: op 0 creates a note, op 1 creates a line, op 2 has an invalid negative width.
  const failed = s.commitCardTransaction([
    { op: 'create', id: 'tx-note-1', cardType: 'note', x: 100, y: 100, initialData: { html: '半批卡' } },
    { op: 'createLine', fromCardId: anchor, toCardId: 'tx-note-1' },
    { op: 'create', id: 'tx-bad-2', cardType: 'color', x: 200, y: 100, initialData: { hex: 'not-a-hex' } },
  ]);
  expect(failed.ok).toBe(false);
  if (!failed.ok) {
    expect(failed.failedIndex).toBe(2);
    expect(failed.error).toBe('INVALID_CARD');
  }
  expect(state().cards).toBe(beforeCards);
  expect(state().lines).toBe(beforeLines);
  expect(state().selectedCardIds).toBe(beforeSelected);
  expect(state().cards['tx-note-1']).toBeUndefined();
  expect(Object.keys(state().lines)).toHaveLength(0);

  // Success batch: create two cards + connect them + replace first note into document in one undo step.
  const ok = s.commitCardTransaction([
    { op: 'create', id: 'tx-a', cardType: 'note', x: 120, y: 40, initialData: { html: '甲' } },
    { op: 'create', id: 'tx-b', cardType: 'link', x: 420, y: 40, initialData: { url: 'example.com', title: '乙' } },
    { op: 'createLine', fromCardId: 'tx-a', toCardId: 'tx-b', style: 'curved' },
  ], { selectCardIds: 'created' });
  expect(ok.ok).toBe(true);
  if (ok.ok) {
    expect(ok.createdCardIds).toEqual(['tx-a', 'tx-b']);
    expect(ok.createdLineIds).toHaveLength(1);
  }
  expect(state().selectedCardIds).toEqual(['tx-a', 'tx-b']);
  expect(state().cards['tx-b']).toMatchObject({ type: 'link', url: 'https://example.com', hostname: 'example.com' });

  // Single undo reverts both cards and the line.
  s.undo();
  expect(state().cards['tx-a']).toBeUndefined();
  expect(state().cards['tx-b']).toBeUndefined();
  expect(Object.keys(state().lines)).toHaveLength(0);
  expect(state().cards[anchor]).toBeTruthy();

  // Single redo restores all of them.
  s.redo();
  expect(state().cards['tx-a']).toBeTruthy();
  expect(state().cards['tx-b']).toBeTruthy();
  expect(Object.keys(state().lines)).toHaveLength(1);

  // In-place card type replacement preserves id and connected line in one undo step.
  const existing = state().cards['tx-a'];
  const replaced = s.commitCardTransaction([{
    op: 'replace',
    cardId: 'tx-a',
    nextCard: {
      ...existing,
      type: 'document',
      title: '转换后的长文',
      body: '甲',
      viewMode: 'card',
    } as Card,
  }]);
  expect(replaced.ok).toBe(true);
  expect(state().cards['tx-a']?.type).toBe('document');
  expect(Object.values(state().lines)[0]?.fromCardId).toBe('tx-a');
  s.undo();
  expect(state().cards['tx-a']?.type).toBe('note');
});

it('rolls back staged IndexedDB assets when a batch transaction fails and preserves live assets', async () => {
  const existingAsset = makeAsset('live-asset-keep', 9);
  await putAsset(existingAsset);
  const keptCard = state().createCard('image', {
    x: 0, y: 0,
    initialData: { assetId: existingAsset.id, naturalWidth: 100, naturalHeight: 80 },
  });

  const failed = await commitCardsWithAssets(
    [makeAsset('staged-orphan-1', 3), makeAsset('staged-orphan-2', 4)],
    ([firstId, secondId]) => [
      { op: 'create', cardType: 'image', x: 100, y: 0, initialData: { assetId: firstId, naturalWidth: 100, naturalHeight: 80 } },
      { op: 'create', cardType: 'image', x: 200, y: 0, initialData: { assetId: secondId, naturalWidth: -1, naturalHeight: 80 } },
    ],
  );
  expect(failed.ok).toBe(false);
  expect(await getAsset('staged-orphan-1')).toBeUndefined();
  expect(await getAsset('staged-orphan-2')).toBeUndefined();
  expect(await getAsset(existingAsset.id)).toBeTruthy();
  expect(Object.keys(state().cards)).toEqual([keptCard]);

  // Throwing inside withStagedAssets also cleans up staged assets.
  await expect(withStagedAssets(async scope => {
    await scope.stage(makeAsset('staged-throw-1', 5));
    throw new Error('simulated failure');
  })).rejects.toThrow('simulated failure');
  expect(await getAsset('staged-throw-1')).toBeUndefined();
});

it('never overwrites existing, history-referenced, previously staged, or same-batch duplicate asset ids', async () => {
  const lastByte = async (id: string) => {
    const found = await getAsset(id);
    if (!found) return undefined;
    const bytes = new Uint8Array(await found.blob.arrayBuffer());
    return bytes[bytes.length - 1];
  };

  // 1. Live-referenced asset must not be overwritten when a batch stages the same ID.
  await putAsset(makeAsset('same', 9));
  const liveImg = state().createCard('image', {
    x: 0, y: 0,
    initialData: { assetId: 'same', naturalWidth: 100, naturalHeight: 80 },
  });
  const undoBefore = state().canUndo();
  const conflictLive = await commitCardsWithAssets([makeAsset('same', 5)], () => []);
  expect(conflictLive.ok).toBe(false);
  if (!conflictLive.ok) expect(conflictLive.error).toBe('ASSET_CONFLICT');
  expect(await lastByte('same')).toBe(9);
  expect(state().canUndo()).toBe(undoBefore);
  expect(state().cards[liveImg]).toBeTruthy();

  // 2. History-only referenced asset (deleted and flushed out of IDB into history archive) must not be reused.
  await putAsset(makeAsset('hist-only', 8));
  const histImg = state().createCard('image', {
    x: 120, y: 0,
    initialData: { assetId: 'hist-only', naturalWidth: 100, naturalHeight: 80 },
  });
  await state().exportBackupJSON();
  state().deleteCards([histImg]);
  await state().exportBackupJSON();
  expect(await getAsset('hist-only')).toBeUndefined();
  const conflictHistory = await commitCardsWithAssets(
    [makeAsset('hist-batch-fresh', 2), makeAsset('hist-only', 3)],
    () => [],
  );
  expect(conflictHistory.ok).toBe(false);
  if (!conflictHistory.ok) expect(conflictHistory.error).toBe('ASSET_CONFLICT');
  expect(await getAsset('hist-batch-fresh')).toBeUndefined();
  expect(await getAsset('hist-only')).toBeUndefined();
  state().undo();
  expect(state().cards[histImg]).toBeTruthy();
  await state().exportBackupJSON();
  expect(await lastByte('hist-only')).toBe(8);

  // 3. Same-batch duplicate ID rolls back the newly inserted first copy.
  const conflictDup = await commitCardsWithAssets(
    [makeAsset('dup-new', 1), makeAsset('dup-new', 2)],
    () => [],
  );
  expect(conflictDup.ok).toBe(false);
  if (!conflictDup.ok) expect(conflictDup.error).toBe('ASSET_CONFLICT');
  expect(await getAsset('dup-new')).toBeUndefined();

  // 4. Previously staged unreferenced asset in IDB stays intact while newly inserted batch siblings roll back.
  await putAsset(makeAsset('prev-staged', 7));
  const conflictPrev = await commitCardsWithAssets(
    [makeAsset('batch-fresh-only', 4), makeAsset('prev-staged', 6)],
    () => [],
  );
  expect(conflictPrev.ok).toBe(false);
  if (!conflictPrev.ok) expect(conflictPrev.error).toBe('ASSET_CONFLICT');
  expect(await getAsset('batch-fresh-only')).toBeUndefined();
  expect(await lastByte('prev-staged')).toBe(7);
});

it('enforces position and size locks in replace transactions while allowing content conversion and explicit unlock', () => {
  const s = state();
  const bothLocked = s.createCard('note', {
    x: 10, y: 20,
    initialData: { html: '双锁笔记', width: 240, minHeight: 120, lockedPosition: true, lockedSize: true },
  });
  const posOnly = s.createCard('note', {
    x: 300, y: 20,
    initialData: { html: '仅锁位置', width: 240, lockedPosition: true },
  });
  const sizeOnly = s.createCard('note', {
    x: 600, y: 20,
    initialData: { html: '仅锁尺寸', width: 240, minHeight: 100, lockedSize: true },
  });

  // Counter-example: double-locked note replaced with moved x & resized width fails atomically with CARD_LOCKED.
  const orig = state().cards[bothLocked];
  const beforeCards = state().cards;
  const blockedBoth = s.commitCardTransaction([
    { op: 'create', id: 'should-not-exist', cardType: 'note', x: 0, y: 0, initialData: { html: '半批' } },
    { op: 'replace', cardId: bothLocked, nextCard: { ...orig, x: 123, width: 450 } },
  ]);
  expect(blockedBoth.ok).toBe(false);
  if (!blockedBoth.ok) {
    expect(blockedBoth.error).toBe('CARD_LOCKED');
    expect(blockedBoth.failedIndex).toBe(1);
  }
  expect(state().cards).toBe(beforeCards);
  expect(state().cards['should-not-exist']).toBeUndefined();

  // Omitting lock fields on nextCard must not bypass position lock or size lock.
  const origPos = state().cards[posOnly];
  const { lockedPosition: _lp, ...posWithoutFlag } = origPos;
  const blockedPos = s.commitCardTransaction([
    { op: 'replace', cardId: posOnly, nextCard: { ...posWithoutFlag, x: 350 } as Card },
  ]);
  expect(blockedPos.ok).toBe(false);
  if (!blockedPos.ok) expect(blockedPos.error).toBe('CARD_LOCKED');
  // Position-only lock still allows size change.
  const resizedPosOnly = s.commitCardTransaction([
    { op: 'replace', cardId: posOnly, nextCard: { ...posWithoutFlag, width: 320 } as Card },
  ]);
  expect(resizedPosOnly.ok).toBe(true);
  expect(state().cards[posOnly]).toMatchObject({ x: 300, width: 320, lockedPosition: true });

  const origSize = state().cards[sizeOnly];
  const { lockedSize: _ls, ...sizeWithoutFlag } = origSize;
  const blockedSize = s.commitCardTransaction([
    { op: 'replace', cardId: sizeOnly, nextCard: { ...sizeWithoutFlag, width: 400 } as Card },
  ]);
  expect(blockedSize.ok).toBe(false);
  if (!blockedSize.ok) expect(blockedSize.error).toBe('CARD_LOCKED');
  // Size-only lock still allows position change.
  const movedSizeOnly = s.commitCardTransaction([
    { op: 'replace', cardId: sizeOnly, nextCard: { ...sizeWithoutFlag, x: 640 } as Card },
  ]);
  expect(movedSizeOnly.ok).toBe(true);
  expect(state().cards[sizeOnly]).toMatchObject({ x: 640, width: 240, minHeight: 100, lockedSize: true });

  // Normal content conversion (note -> document) without changing geometry succeeds and preserves locks.
  const { lockedPosition: _a, lockedSize: _b, ...bothWithoutFlags } = state().cards[bothLocked];
  const converted = s.commitCardTransaction([{
    op: 'replace',
    cardId: bothLocked,
    nextCard: {
      ...bothWithoutFlags,
      type: 'document',
      title: '转换后的文档',
      body: '双锁笔记',
      viewMode: 'card',
    } as Card,
  }]);
  expect(converted.ok).toBe(true);
  expect(state().cards[bothLocked]).toMatchObject({
    type: 'document',
    x: 10,
    y: 20,
    width: 240,
    minHeight: 120,
    lockedPosition: true,
    lockedSize: true,
  });

  // Explicit unlock in replace allows geometry changes.
  const unlocked = s.commitCardTransaction([{
    op: 'replace',
    cardId: bothLocked,
    nextCard: {
      ...state().cards[bothLocked],
      x: 123,
      width: 450,
      lockedPosition: false,
      lockedSize: false,
    },
  }]);
  expect(unlocked.ok).toBe(true);
  expect(state().cards[bothLocked]).toMatchObject({
    x: 123,
    width: 450,
    lockedPosition: false,
    lockedSize: false,
  });
});

it('enforces position and size locks while keeping legacy cards unlocked and local view prefs isolated', async () => {
  const s = state();
  const legacy = s.createCard('note', { x: 10, y: 20, initialData: { html: '旧卡', width: 240 } });
  const lockedPos = s.createCard('note', {
    x: 100, y: 100,
    initialData: { html: '锁定位置', width: 240, lockedPosition: true },
  });
  const unlockedOverlap = s.createCard('note', {
    x: 100, y: 100,
    initialData: { html: '重叠卡', width: 240 },
  });
  const lockedSize = s.createCard('note', {
    x: 360, y: 100,
    initialData: { html: '锁定尺寸', width: 240, lockedSize: true },
  });
  const col = s.createCard('column', { x: 640, y: 100 });

  // Legacy card moves and resizes freely.
  s.moveCards([{ id: legacy, x: 40, y: 60 }]);
  s.updateCard(legacy, { width: 300 });
  expect(state().cards[legacy]).toMatchObject({ x: 40, y: 60, width: 300 });

  // Position-locked card ignores moveCards, moveCardToColumn, and overlap shift, while unlocked overlapping card shifts.
  s.moveCards([{ id: lockedPos, x: 220, y: 220 }]);
  expect(state().cards[lockedPos]).toMatchObject({ x: 100, y: 100 });
  s.moveCardToColumn(lockedPos, col, 0);
  expect(state().cards[lockedPos]?.columnId).toBeNull();
  s.resolveCardOverlaps([
    { id: unlockedOverlap, x: 100, y: 100, width: 240, height: 120 },
    { id: lockedPos, x: 100, y: 100, width: 240, height: 120 },
  ]);
  expect(state().cards[lockedPos]).toMatchObject({ x: 100, y: 100 });
  expect(state().cards[unlockedOverlap]?.x).toBeGreaterThan(100);

  // Content edits remain allowed on locked cards.
  s.updateCard(lockedPos, { html: '位置锁定时仍可编辑' });
  expect(state().cards[lockedPos]).toMatchObject({ html: '位置锁定时仍可编辑' });

  // Size-locked card blocks width/minHeight changes but allows content edit and explicit unlock.
  s.updateCard(lockedSize, { width: 420 });
  expect(state().cards[lockedSize]?.width).toBe(240);
  const txBlocked = s.commitCardTransaction([{ op: 'update', cardId: lockedSize, patch: { width: 420 } }]);
  expect(txBlocked.ok).toBe(false);
  if (!txBlocked.ok) expect(txBlocked.error).toBe('CARD_LOCKED');
  s.updateCard(lockedSize, { html: '尺寸锁定时可改正文' });
  expect(state().cards[lockedSize]).toMatchObject({ html: '尺寸锁定时可改正文', width: 240 });
  s.updateCard(lockedSize, { lockedSize: false, width: 420 });
  expect(state().cards[lockedSize]).toMatchObject({ lockedSize: false, width: 420 });

  // Local view preferences stay in IndexedDB metadata, outside undo history and JSON backup.
  const canUndoBefore = state().canUndo();
  await writeLocalViewPreferences({ focusMode: true, lowZoomDetail: 'auto' });
  expect(await readLocalViewPreferences()).toEqual({ focusMode: true, lowZoomDetail: 'auto' });
  expect(state().canUndo()).toBe(canUndoBefore);
  const backupJson = await state().exportBackupJSON();
  expect(backupJson).not.toContain('localViewPreferences');
  expect(backupJson).not.toContain('focusMode');
});

it('resolves input priority and clipboard ownership across Mac and Windows without conflicts', () => {
  const editor = fakeTarget(['[contenteditable]'], 'true');
  const input = fakeTarget(['input']);
  const cardInput = fakeTarget(['input', '[data-card-id]']);

  // IME composition blocks everything on both Mac and Windows.
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', metaKey: true, isComposing: true })).toBeUndefined();
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', ctrlKey: true, keyCode: 229 })).toBeUndefined();
  expect(isPlainPasteChord({ ...baseKeys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true, isComposing: true })).toBe(false);
  expect(isPlainPasteChord({ ...baseKeys, key: 'v', code: 'KeyV', ctrlKey: true, shiftKey: true, keyCode: 229 })).toBe(false);

  // Typing targets block canvas shortcuts except Escape and card-internal duplicate.
  expect(isTypingTarget(editor)).toBe(true);
  expect(isTypingTarget(input)).toBe(true);
  expect(canvasPasteBlocked(editor)).toBe(true);
  expect(workspaceShortcut({ ...baseKeys, key: ' ', code: 'Space', target: editor })).toBeUndefined();
  expect(workspaceShortcut({ ...baseKeys, key: 'Escape', code: 'Escape', target: editor })).toBe('clear');
  expect(workspaceShortcut({ ...baseKeys, key: 'd', code: 'KeyD', metaKey: true, target: cardInput })).toBe('duplicate');
  expect(workspaceShortcut({ ...baseKeys, key: 'd', code: 'KeyD', ctrlKey: true, target: cardInput })).toBe('duplicate');
  expect(workspaceShortcut({ ...baseKeys, key: 'd', code: 'KeyD', ctrlKey: true, target: input })).toBeUndefined();

  // Space inversion and Mac/Windows shortcut parity on blank canvas.
  expect(workspaceShortcut({ ...baseKeys, key: ' ', code: 'Space' })).toBe('pan');
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', metaKey: true })).toBe('undo');
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', ctrlKey: true })).toBe('undo');
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true })).toBe('redo');
  expect(workspaceShortcut({ ...baseKeys, key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe('redo');
  expect(workspaceShortcut({ ...baseKeys, key: 'y', code: 'KeyY', ctrlKey: true })).toBe('redo');
  expect(isPlainPasteChord({ ...baseKeys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true })).toBe(true);
  expect(isPlainPasteChord({ ...baseKeys, key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true })).toBe(true);

  // Clipboard ownership pairwise resolution.
  const stamp = internalClipboardHtml('note');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: true, fileTypes: ['image/png'], text: '#436FCE', html: stamp })).toBe('plain-text');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: true, fileTypes: [], text: '   ', html: stamp })).toBe('none');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: false, fileTypes: ['image/png'], text: '', html: stamp })).toBe('image-files');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: false, fileTypes: [], text: 'note', html: stamp })).toBe('internal-cards');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: false, fileTypes: [], text: '外部新复制文本', html: '' })).toBe('smart-paste');
  expect(resolveClipboardRoute({ hasInternalCards: true, plain: false, fileTypes: [], text: '', html: '' })).toBe('internal-cards');
  expect(resolveClipboardRoute({ hasInternalCards: false, plain: false, fileTypes: [], text: '', html: '' })).toBe('none');
});

it('handles plain-text paste at anchor, permission denial, empty text, board switch during async read, and shared commands', async () => {
  const s = state();
  const portal = s.createCard('board', { x: 400, y: 0 });
  const portalCard = state().cards[portal];
  if (portalCard?.type !== 'board') throw new Error('Expected board card');
  const childBoardId = portalCard.targetBoardId;

  // Permission denied -> zero writes.
  const denied = await pastePlainTextCommand({
    boardId: 'home',
    anchorWorldPoint: { x: 75, y: 95 },
    readText: async () => { throw new DOMException('Denied', 'NotAllowedError'); },
  });
  expect(denied).toEqual({ ok: false, reason: 'PERMISSION_DENIED' });
  expect(Object.keys(state().cards)).toEqual([portal]);

  // Empty clipboard -> zero writes.
  const empty = await pastePlainTextCommand({
    boardId: 'home',
    anchorWorldPoint: { x: 75, y: 95 },
    readText: async () => '   \n  ',
  });
  expect(empty).toEqual({ ok: false, reason: 'EMPTY' });
  expect(Object.keys(state().cards)).toEqual([portal]);

  // Async board switch while readText is pending -> aborts with zero writes on either board.
  let resolveText: (value: string) => void = () => {};
  const pending = pastePlainTextCommand({
    boardId: 'home',
    anchorWorldPoint: { x: 75, y: 95 },
    readText: () => new Promise<string>(resolve => { resolveText = resolve; }),
  });
  s.navigateToBoard(childBoardId);
  resolveText('#436FCE');
  expect(await pending).toEqual({ ok: false, reason: 'BOARD_CHANGED' });
  expect(Object.keys(state().cards)).toEqual([portal]);

  // Back on home: right-click anchor snaps to grid and forces literal plain text (no color card).
  s.navigateToBoard('home');
  const pasted = await pastePlainTextCommand({
    boardId: 'home',
    anchorWorldPoint: { x: 73, y: 91 },
    readText: async () => '#436FCE',
  });
  expect(pasted.ok).toBe(true);
  if (pasted.ok) {
    const created = state().cards[pasted.cardId];
    expect(created).toMatchObject({
      type: 'note',
      boardId: 'home',
      x: pasted.placement.x,
      y: pasted.placement.y,
      html: '#436FCE',
    });
    expect(state().selectedCardIds).toEqual([pasted.cardId]);
    s.undo();
    expect(state().cards[pasted.cardId]).toBeUndefined();
  }

  // Unified command helpers: create, copy, paste, duplicate, moveToUnsorted, delete.
  const createdId = createCardCommand('note', { x: 18, y: 36 });
  expect(copySelectionCommand([createdId])).toBe(true);
  const pastedIds = pasteInternalCardsCommand({ boardId: childBoardId, anchorWorldPoint: { x: 120, y: 140 } });
  expect(pastedIds).toHaveLength(1);
  const dupIds = duplicateCardsCommand([createdId]);
  expect(dupIds).toHaveLength(1);
  const moved = moveToUnsortedCommand(dupIds);
  expect(moved.ok).toBe(true);
  expect(state().cards[dupIds[0]]?.boardId).toBe('unsorted');
  deleteSelectionCommand([createdId]);
  expect(state().cards[createdId]).toBeUndefined();
  expect(state().trash.length).toBeGreaterThan(0);

  // Preserve online media title backfill with single undo step.
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ title: '回填标题' })));
  const mediaId: CardId = commitSmartPaste(
    classifySmartPaste('https://youtu.be/dQw4w9WgXcQ')!,
    { x: 36, y: 36, boardId: 'home', columnId: null },
  );
  await vi.waitFor(() => expect(state().cards[mediaId]).toMatchObject({ title: '回填标题' }));
  s.undo();
  expect(state().cards[mediaId]).toBeUndefined();
  copyCardsToClipboard([]);
});
