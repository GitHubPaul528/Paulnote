import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isPlainPasteChord, workspaceShortcut } from '../../src/hooks/useKeyboardShortcuts';
import {
  armCardClipboardStamp, cardClipboardStampArmed, clipboardCarriesInternalCards, disarmCardClipboardStamp,
  internalClipboardHtml, osClipboardHasPayload, shouldPasteInternalCards,
} from '../../src/lib/cardClipboard';
import { resolveMediaLink } from '../../src/lib/mediaEmbed';
import { classifySmartPaste, commitSmartPaste, noteHtmlFromPlain, type SmartPasteIntent } from '../../src/lib/smartPaste';
import { replaceWorkspace } from '../../src/lib/idb';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';
import type { Card, CardId } from '../../src/types/workspace';

const state = () => useWorkspaceStore.getState();
const keys = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, target: null, code: '' };
const home = { x: 36, y: 54, boardId: 'home', columnId: null };

function card(id: CardId): Card {
  const found = state().cards[id];
  if (!found) throw new Error('Missing card ' + id);
  return found;
}

function commit(intent: SmartPasteIntent) {
  return commitSmartPaste(intent, home);
}

afterEach(() => {
  disarmCardClipboardStamp();
  vi.unstubAllGlobals();
});

beforeEach(async () => {
  if (!state().hydrated) {
    await replaceWorkspace(createSeed(), []);
    await state().hydrateFromIDB();
  }
  const ids = Object.keys(state().cards);
  if (ids.length) state().deleteCards(ids);
  if (state().activeBoardId !== 'home') state().navigateToBoard('home');
  state().clearSelection();
});

it('classifies hex, rgb, urls, tasks, equal TSV, then plain text', () => {
  expect(classifySmartPaste('#436FCE')).toEqual({ kind: 'color', hex: '#436FCE' });
  expect(classifySmartPaste('  #436fce  ')).toEqual({ kind: 'color', hex: '#436FCE' });
  expect(classifySmartPaste('#36c')).toEqual({ kind: 'color', hex: '#3366CC' });
  expect(classifySmartPaste('rgb(67,111,206)')).toEqual({ kind: 'color', hex: '#436FCE' });
  expect(classifySmartPaste('RGB( 67 , 111 , 206 )')).toEqual({ kind: 'color', hex: '#436FCE' });

  const youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const video = classifySmartPaste(youtube);
  expect(video).toMatchObject({
    kind: 'media', mediaKind: 'video', title: 'YouTube 视频', autoTitle: true, width: 360,
    url: resolveMediaLink(youtube)?.sourceUrl,
  });
  const external = 'https://www.iqiyi.com/v_test.html';
  const externalIntent = classifySmartPaste(external);
  expect(externalIntent).toMatchObject({
    kind: 'media', mediaKind: 'video', autoTitle: true, width: 240, title: '爱奇艺',
    url: resolveMediaLink(external)?.sourceUrl,
  });
  expect(resolveMediaLink(external)?.provider).toBe('external');
  expect(classifySmartPaste('https://example.org/demo.mp4')).toMatchObject({
    kind: 'media', mediaKind: 'video', title: 'demo', url: 'https://example.org/demo.mp4',
  });
  expect(classifySmartPaste(' https://example.com/旅程 ')).toMatchObject({
    kind: 'link', url: 'https://example.com/旅程', title: 'example.com', autoTitle: true,
  });

  expect(classifySmartPaste('- [ ] 买菜\n- [x] 做饭\n1. [ ] 出发')).toEqual({
    kind: 'todo',
    items: [
      { text: '买菜', done: false },
      { text: '做饭', done: true },
      { text: '出发', done: false },
    ],
  });
  expect(classifySmartPaste('[ ] 只有一行')).toMatchObject({ kind: 'note' });
  expect(classifySmartPaste('- [ ] 买菜\n明天再去')).toMatchObject({ kind: 'note' });

  expect(classifySmartPaste('品名\t产地\n龙井\t杭州')).toEqual({
    kind: 'table', headers: ['品名', '产地'], rows: [['龙井', '杭州']],
  });
  expect(classifySmartPaste('姓名\t城市\n小李\t')).toEqual({
    kind: 'table', headers: ['姓名', '城市'], rows: [['小李', '']],
  });
  expect(classifySmartPaste('\t城市\n\t北京')).toEqual({
    kind: 'table', headers: ['', '城市'], rows: [['', '北京']],
  });
  expect(classifySmartPaste('  姓名\t 城市\n 小李\t北京 ')).toEqual({
    kind: 'table', headers: ['  姓名', ' 城市'], rows: [[' 小李', '北京 ']],
  });
  expect(classifySmartPaste('姓名\t城市\r\n小李\t北京')).toEqual({
    kind: 'table', headers: ['姓名', '城市'], rows: [['小李', '北京']],
  });
  expect(classifySmartPaste('姓名\t城市\n小李\t北京\n')).toEqual({
    kind: 'table', headers: ['姓名', '城市'], rows: [['小李', '北京']],
  });
  expect(classifySmartPaste('姓名\t城市\n小李')).toEqual({ kind: 'note', text: '姓名\t城市\n小李' });
  expect(classifySmartPaste('  第一行\n    第二行')).toEqual({ kind: 'note', text: '  第一行\n    第二行' });
  expect(classifySmartPaste('品名\t产地\n龙井')).toMatchObject({ kind: 'note' });
  expect(classifySmartPaste('城市, 气候\n上海, 湿润')).toMatchObject({ kind: 'note' });

  expect(classifySmartPaste('今天的品牌色是 #436FCE，用于按钮')).toEqual({
    kind: 'note', text: '今天的品牌色是 #436FCE，用于按钮',
  });
  expect(classifySmartPaste('看看 https://example.com/notes/1 的说明')).toMatchObject({ kind: 'note' });
  expect(classifySmartPaste('rgb(67,111,300)')).toEqual({ kind: 'note', text: 'rgb(67,111,300)' });
  expect(classifySmartPaste('rgb(67,111,206,1)')).toMatchObject({ kind: 'note' });
  const markup = '请看 <b>粗体</b> 与 <script>alert(1)</script>';
  expect(classifySmartPaste(markup)).toEqual({ kind: 'note', text: markup });
  expect(classifySmartPaste('   ')).toBeNull();
});

it('forces plain text and escapes markup instead of parsing it', () => {
  expect(classifySmartPaste('#436FCE', { plain: true })).toEqual({ kind: 'note', text: '#436FCE' });
  expect(classifySmartPaste('  #436FCE', { plain: true })).toEqual({ kind: 'note', text: '  #436FCE' });
  expect(classifySmartPaste('https://example.com/a', { plain: true })).toEqual({ kind: 'note', text: 'https://example.com/a' });
  const markup = '请看 <img src=x onerror=alert(1)>';
  expect(noteHtmlFromPlain(markup)).toBe('请看 &lt;img src=x onerror=alert(1)&gt;');
  expect(noteHtmlFromPlain(markup)).not.toContain('<img');
  expect(noteHtmlFromPlain('第一行\n第二行')).toBe('第一行\n第二行');
});

it('keeps Shift+V out of the normal shortcut map', () => {
  expect(workspaceShortcut({ ...keys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true })).toBeUndefined();
  expect(isPlainPasteChord({ ...keys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true })).toBe(true);
  expect(isPlainPasteChord({ ...keys, key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true })).toBe(true);
  expect(isPlainPasteChord({ ...keys, key: 'v', code: 'KeyV', metaKey: true })).toBe(false);
  expect(isPlainPasteChord({ ...keys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true, isComposing: true })).toBe(false);
  expect(isPlainPasteChord({ ...keys, key: 'v', code: 'KeyV', metaKey: true, shiftKey: true, keyCode: 229 })).toBe(false);
});

it('prefers a new system clipboard over an older internal card copy', () => {
  expect(osClipboardHasPayload([], '一行外部文字')).toBe(false);
  const stamp = internalClipboardHtml('column');
  expect(clipboardCarriesInternalCards(stamp)).toBe(true);
  expect(clipboardCarriesInternalCards('&lt;!--paulnote-cards--&gt;')).toBe(false);
  expect(shouldPasteInternalCards(true, [], '一行外部文字', '')).toBe(false);
  expect(shouldPasteInternalCards(true, [], '#436FCE', '')).toBe(false);
  expect(shouldPasteInternalCards(true, [], 'https://example.com/a', '')).toBe(false);
  expect(shouldPasteInternalCards(true, [], 'https://example.com/a', stamp)).toBe(true);
  expect(shouldPasteInternalCards(true, [], '', '')).toBe(true);
  expect(shouldPasteInternalCards(true, ['image/png'], '', stamp)).toBe(false);
  expect(shouldPasteInternalCards(false, [], '', stamp)).toBe(false);
});

it('writes one card per intent and undoes that card in one step', async () => {
  const kept = state().createCard('note', { x: 0, y: 0, initialData: { html: '原笔记' } });
  const color = commit(classifySmartPaste('#436FCE')!);
  expect(card(color)).toMatchObject({ type: 'color', hex: '#436FCE', name: '', boardId: 'home', x: 36, y: 54 });
  expect(state().selectedCardIds).toEqual([color]);
  state().undo();
  expect(state().cards[color]).toBeUndefined();
  expect(card(kept)).toMatchObject({ html: '原笔记' });
  state().redo();
  expect(card(color).type).toBe('color');

  state().undo();
  const todo = commit(classifySmartPaste('- [ ] 买菜\n- [x] 做饭')!);
  const todoCard = card(todo);
  if (todoCard.type !== 'todo') throw new Error('Expected a checklist');
  expect(todoCard.items.map(({ text, done }) => ({ text, done }))).toEqual([
    { text: '买菜', done: false },
    { text: '做饭', done: true },
  ]);
  expect(new Set(todoCard.items.map(item => item.id)).size).toBe(2);
  state().undo();

  const table = commit(classifySmartPaste('品名\t产地\n龙井\t杭州')!);
  expect(card(table)).toMatchObject({
    type: 'table', headers: ['品名', '产地'], rows: [[{ text: '龙井' }, { text: '杭州' }]],
  });
  state().undo();

  const note = commit(classifySmartPaste('今天的品牌色是 #436FCE，用于按钮')!);
  expect(card(note)).toMatchObject({ type: 'note', html: '今天的品牌色是 #436FCE，用于按钮' });
  const backup = JSON.parse(await state().exportBackupJSON());
  expect(backup.snapshot.cards[note]).toMatchObject({ type: 'note', html: '今天的品牌色是 #436FCE，用于按钮' });
  expect(backup.snapshot.cards[kept]).toMatchObject({ html: '原笔记' });

  const portal = state().createCard('board', { x: 400, y: 400 });
  const child = card(portal);
  if (child.type !== 'board') throw new Error('Expected a board');
  const moved = commitSmartPaste(classifySmartPaste('跨板纯文本')!, {
    x: 18, y: 18, boardId: child.targetBoardId, columnId: null,
  });
  expect(card(moved)).toMatchObject({ type: 'note', boardId: child.targetBoardId, html: '跨板纯文本' });
  expect(state().activeBoardId).toBe('home');
  expect(state().selectedCardIds).not.toContain(moved);
  state().undo();
  expect(state().cards[moved]).toBeUndefined();
  expect(state().cards[portal]).toBeTruthy();
});

it('keeps a card-copy stamp armed until after the keydown microtask', async () => {
  armCardClipboardStamp();
  await Promise.resolve();
  expect(cardClipboardStampArmed()).toBe(true);
  disarmCardClipboardStamp();
  expect(cardClipboardStampArmed()).toBe(false);
  armCardClipboardStamp();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(cardClipboardStampArmed()).toBe(false);
});

function holdTitleLookup() {
  let release: (response: Response) => void = () => {};
  const gate = new Promise<Response>(resolve => { release = resolve; });
  const fetcher = vi.fn((_url: string) => gate);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', fetcher);
  return {
    fetcher,
    async release(title: string) {
      release(Response.json({ title }));
      await new Promise(resolve => setTimeout(resolve, 0));
    },
  };
}

const youtubeShort = 'https://youtu.be/dQw4w9WgXcQ';

it('backfills a simulated online title without another undo step', async () => {
  const marker = state().createCard('note', { x: 0, y: 0, initialData: { html: '锚点' } });
  const lookup = holdTitleLookup();
  const id = commit(classifySmartPaste(youtubeShort)!);
  expect(card(id)).toMatchObject({ type: 'media', title: 'YouTube 视频', autoTitle: true, url: youtubeShort });
  expect(lookup.fetcher).toHaveBeenCalledTimes(1);
  expect(String(lookup.fetcher.mock.calls[0][0])).toContain('https://www.youtube.com/oembed');
  const placeholder = state().cards[id];
  if (placeholder?.type !== 'media') throw new Error('Expected media');
  await lookup.release('夜曲');
  await vi.waitFor(() => expect(card(id)).toMatchObject({ title: '夜曲' }));
  expect(placeholder.title).toBe('YouTube 视频');
  expect(state().cards[id]).not.toBe(placeholder);
  state().undo();
  expect(state().cards[id]).toBeUndefined();
  expect(card(marker)).toMatchObject({ type: 'note', html: '锚点' });
  expect(state().canRedo()).toBe(true);
  state().redo();
  expect(card(id)).toMatchObject({ title: '夜曲', url: youtubeShort });
});

it('keeps the fallback offline and does not request a title', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('navigator', { onLine: false });
  const id = commit(classifySmartPaste(youtubeShort)!);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetcher).not.toHaveBeenCalled();
  expect(card(id)).toMatchObject({ type: 'media', title: 'YouTube 视频', autoTitle: true });
});

it('keeps a clipboard title and does not replace it from the network', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('navigator', { onLine: true });
  const detected = classifySmartPaste(youtubeShort);
  if (detected?.kind !== 'media') throw new Error('Expected media');
  const id = commit({ ...detected, title: '夜曲', autoTitle: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(fetcher).not.toHaveBeenCalled();
  expect(card(id)).toMatchObject({ title: '夜曲', autoTitle: false });
});

it('keeps the suggested title when the lookup fails', async () => {
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
  const id = commit(classifySmartPaste(youtubeShort)!);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(card(id)).toMatchObject({ title: 'YouTube 视频' });
});

it('ignores a late title after a hand edit, a source change, or an undo', async () => {
  const hand = holdTitleLookup();
  const handId = commit(classifySmartPaste(youtubeShort)!);
  state().updateCard(handId, { title: '手改标题', autoTitle: false });
  await hand.release('夜曲');
  expect(card(handId)).toMatchObject({ title: '手改标题', autoTitle: false });

  const source = holdTitleLookup();
  const sourceId = commit(classifySmartPaste(youtubeShort)!);
  state().updateCard(sourceId, {
    url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'YouTube 视频', autoTitle: true,
  });
  await source.release('夜曲');
  expect(card(sourceId)).toMatchObject({ title: 'YouTube 视频', url: 'https://www.youtube.com/watch?v=abcdefghijk' });
  state().undo();
  expect(card(sourceId)).toMatchObject({ title: '夜曲', url: youtubeShort });

  const undone = holdTitleLookup();
  const undoneId = commit(classifySmartPaste(youtubeShort)!);
  state().undo();
  expect(state().cards[undoneId]).toBeUndefined();
  expect(state().canRedo()).toBe(true);
  await undone.release('夜曲');
  expect(state().cards[undoneId]).toBeUndefined();
  expect(state().canRedo()).toBe(true);
  state().redo();
  expect(card(undoneId)).toMatchObject({ title: '夜曲', url: youtubeShort });
});

it('lets an interleaved edit undo and redo around a late title', async () => {
  const lookup = holdTitleLookup();
  const id = commit(classifySmartPaste(youtubeShort)!);
  const note = state().createCard('note', { x: 0, y: 80, initialData: { html: '穿插笔记' } });
  state().undo();
  expect(state().cards[note]).toBeUndefined();
  expect(state().canRedo()).toBe(true);
  expect(card(id)).toMatchObject({ title: 'YouTube 视频' });
  await lookup.release('夜曲');
  await vi.waitFor(() => expect(card(id)).toMatchObject({ title: '夜曲' }));
  expect(state().canRedo()).toBe(true);
  state().redo();
  expect(card(note)).toMatchObject({ type: 'note', html: '穿插笔记' });
  expect(card(id)).toMatchObject({ title: '夜曲' });
  state().undo();
  expect(state().cards[note]).toBeUndefined();
  expect(card(id)).toMatchObject({ title: '夜曲' });
});
