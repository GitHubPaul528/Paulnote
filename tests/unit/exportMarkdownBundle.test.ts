import 'fake-indexeddb/auto';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBoardToMarkdown } from '../../src/lib/exportBoard';
import { exportMarkdownBundle } from '../../src/lib/exportMarkdownBundle';
import { replaceWorkspace } from '../../src/lib/idb';
import type { Board, Card, ImageCard, MediaCard, StoredAsset, WorkspaceSnapshot } from '../../src/types/workspace';

const home: Board = {
  id: 'home', title: '现场 记录', parentId: null, icon: 'book', iconColor: 'sage',
  viewport: { x: 0, y: 0, zoom: 1 }, createdAt: 0, updatedAt: 0,
};
const base = { boardId: 'home', columnId: null, order: 0, x: 0, y: 0, width: 200, zIndex: 1, createdAt: 0, updatedAt: 0 };
function photo(id: string, assetId: string, caption: string): ImageCard & { assetId: string } {
  return { ...base, type: 'image', id, assetId, caption, naturalWidth: 1, naturalHeight: 1 };
}
function recording(id: string, assetId: string, mediaKind: 'audio' | 'video', title: string): MediaCard {
  return { ...base, type: 'media', id, assetId, mediaKind, url: '', title };
}
function snapshot(cards: Card[]): WorkspaceSnapshot {
  return {
    schemaVersion: 1, updatedAt: 0, boards: { home }, lines: {},
    cards: Object.fromEntries(cards.map(card => [card.id, card])),
  };
}
function asset(id: string, mimeType: string, bytes: number[] | Uint8Array, filename?: string): StoredAsset {
  const parts = [Uint8Array.from(bytes)];
  const blob = filename ? new File(parts, filename, { type: mimeType }) : new Blob(parts, { type: mimeType });
  return { id, mimeType, blob, width: 1, height: 1, createdAt: 0 };
}
async function extract(state: WorkspaceSnapshot) {
  const blob = await exportMarkdownBundle('home', state);
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return { files, md: strFromU8(files['board.md']) };
}

afterEach(() => vi.unstubAllGlobals());

describe('portable single-board Markdown bundle', () => {
  it('keeps an empty image title and caption without requesting a missing file', async () => {
    const state = snapshot([{ ...base, type: 'image', id: 'slot', title: '海边', caption: '等待照片',
      naturalWidth: 0, naturalHeight: 0 }]);
    const { files, md } = await extract(state);
    expect(md).toContain('海边\n\n等待照片');
    expect(md).not.toContain('undefined');
    expect(Object.keys(files).filter(path => path.startsWith('assets/'))).toEqual(['assets/']);
  });

  it.each([
    { name: 'backticks with a language', body: '```ts\nconst answer = 42;  ', closer: /^\r?\n {0,3}`{3,}[ \t]*$/ },
    { name: 'a long tilde fence with code resembling closers',
      body: '说明\r\n  ~~~~text\r\n~~~\r\n`````\r\n~~~~ more\r\n最后一行', closer: /^\r?\n {0,3}~{4,}[ \t]*$/ },
  ])('closes $name at the document boundary only in the ZIP', async ({ body, closer }) => {
    const state = snapshot([
      { ...base, id: 'document', type: 'document', title: '示例', body, viewMode: 'card' },
      { ...photo('next', 'scene', '现场'), y: 100 },
    ]);
    await replaceWorkspace(state, [asset('scene', 'image/png', [137, 80, 78, 71])]);

    const { md } = await extract(state);
    const documentStart = '# 现场 记录\n\n### 示例\n\n' + body;
    const [document, image] = md.split('\n\n![现场]');
    expect(document.startsWith(documentStart)).toBe(true);
    expect(document.slice(documentStart.length)).toMatch(closer);
    expect(image).toBe('(assets/1.png)\n\n现场\n');
    expect(exportBoardToMarkdown('home', state)).toBe(documentStart.trimEnd() + '\n\n![现场](image:scene)\n');
  });

  it.each([
    { name: 'a closed fence with a longer closing run', body: '  ````md\n```\n~~~\n``` literal\n   `````' },
    { name: 'inline and indented code', body: '行内 ```code```\n\n    ~~~text\n    code\n\n正文' },
    { name: 'backticks inside a backtick info string', body: '```not`a fence\n正文' },
    { name: 'a fence contained in a list item', body: '- example\n\n  ~~~ts\n  const x = 1' },
    { name: 'a fence contained in a quote', body: '> ```ts\n> const x = 1' },
    { name: 'fence characters inside an HTML block', body: '<pre>\n```js\nconst x = 1\n</pre>\n' },
  ])('leaves $name intact in a bundled document', async ({ body }) => {
    const state = snapshot([{ ...base, id: 'd', type: 'document', title: '示例', body, viewMode: 'icon' }]);
    expect((await extract(state)).md).toBe('# 现场 记录\n\n### 示例\n\n' + body + '\n');
  });

  it('resolves every local reference to its original bytes, deduplicates by ID and preserves colliding names', async () => {
    const first = photo('first', '../a/../同 名?#.png', '同 名 (现场).png');
    first.annotations = [{ id: 'stroke', width: 0.1, color: '#ff0000', points: [{ x: 0.2, y: 0.4 }] }];
    const shared = { ...first, id: 'shared', caption: '另一处引用', columnId: 'col' };
    const second = photo('second', '..\\a\\..\\同 名?#.png', first.caption);
    const audio = recording('recording', '音/频', 'audio', '口述 记录');
    const video = recording('clip', '视\\频', 'video', '现场 #1');
    const state = snapshot([
      first, { ...base, id: 'col', type: 'column', title: '折叠分组', collapsed: true, y: 1 }, shared,
      { ...second, y: 2 }, { ...audio, y: 3 }, { ...video, y: 4 },
    ]);
    state.boards.home = { ...home, title: '../记录\\外业' };
    const sources = [
      asset(first.assetId, 'image/png', [137, 80, 0, 255], '同 名 (现场).png'),
      asset(second.assetId, 'image/png', [137, 80, 255, 0], '同 名 (现场).png'),
      asset(audio.assetId!, 'audio/mpeg', [73, 68, 51, 0, 255]),
      asset(video.assetId!, 'video/mp4', [0, 0, 0, 24, 102, 116, 121, 112]),
    ];
    await replaceWorkspace(state, sources);
    const { files, md } = await extract(state);
    const entries = Object.keys(files).sort();
    expect(entries).toHaveLength(6); // board.md + assets/ + four original files
    expect(entries).toContain('assets/');
    expect(md).toContain('## 折叠分组');
    expect(md).not.toMatch(/image:|blob:|data:/);
    const references = [...md.matchAll(/(!?)\[([^\]]+)\]\(([^)]+)\)/g)];
    expect(references.map(([, prefix, label]) => [prefix, label])).toEqual([
      ['!', first.caption], ['!', shared.caption], ['!', second.caption], ['', audio.title], ['', video.title],
    ]);
    const paths = references.map(([, , , destination]) => {
      const path = decodeURIComponent(destination.replace(/^<|>$/g, '')).replace(/^\.\//, '');
      expect(path).toMatch(/^assets\/[^/\\:*?"<>|\x00-\x1f]+$/u);
      expect(path.split('/')[1]).not.toMatch(/^\.{1,2}$|[. ]$/);
      return path;
    });
    expect(paths[0]).toBe(paths[1]);
    expect(paths.map(path => path.slice(path.lastIndexOf('.')))).toEqual(['.png', '.png', '.png', '.mp3', '.mp4']);
    expect(new Set(paths.map(path => path.normalize('NFC').toLowerCase())).size).toBe(4);
    const expected = [sources[0], sources[0], sources[1], sources[2], sources[3]];
    for (const [index, path] of paths.entries()) {
      expect(files[path]).toEqual(new Uint8Array(await expected[index].blob.arrayBuffer()));
    }
    const secondExport = await extract(state);
    expect(Object.keys(secondExport.files).sort()).toEqual(entries);
    expect(secondExport.md).toBe(md);
  });

  it('keeps sub-board summaries, link notes and dated todos without accessing the network or bundling private files', async () => {
    const trashPhoto = photo('deleted', 'recycled', '回收站私图');
    const state = snapshot([
      { ...base, id: 'folder', type: 'board', targetBoardId: 'sub' },
      { ...photo('private', 'private', '子板私图'), boardId: 'sub' },
      { ...photo('drawer', 'drawer', '未整理私图'), boardId: 'unsorted' },
      { ...base, id: 'link', type: 'link', title: '勘查地图', url: 'https://maps.invalid/route', hostname: 'maps.invalid',
        faviconUrl: 'https://maps.invalid/favicon.ico', description: '按备注走西门' },
      { ...base, id: 'remote', type: 'media', mediaKind: 'audio', title: '线上访谈', url: 'https://media.invalid/interview.mp3' },
      { ...base, id: 'todo', type: 'todo', title: '核查', items: [
        { id: '1', text: '记录温度', done: true, dueDate: '2026-12-15' },
        { id: '2', text: '记录湿度', done: false },
      ] },
    ]);
    state.boards.sub = { ...home, id: 'sub', parentId: 'home', title: '子板摘要' };
    state.trash = [{ id: 'trash', originBoardId: 'home', originBoardTitle: home.title, deletedAt: 1,
      summary: '已删除', rootCardIds: [trashPhoto.id], boards: {}, cards: { deleted: trashPhoto }, lines: {} }];
    await replaceWorkspace(state, ['private', 'drawer', 'recycled', 'unreferenced'].map(id => asset(id, 'image/png', [42])));
    const network = vi.fn(() => { throw new Error('unexpected network access'); });
    vi.stubGlobal('fetch', network);
    const { files, md } = await extract(state);
    expect(Object.keys(files).sort()).toEqual(['assets/', 'board.md']);
    expect(md).toContain('**子板摘要**');
    expect(md).toContain('[勘查地图](https://maps.invalid/route)');
    expect(md).toContain('按备注走西门');
    expect(md).toContain('[线上访谈](https://media.invalid/interview.mp3)');
    expect(md).not.toMatch(/!\[线上访谈|子板私图|未整理私图|回收站私图|favicon\.ico/);
    expect(md).toMatch(/- \[x\] 记录温度[^\n]*2026-12-15/);
    expect(md).toContain('- [ ] 记录湿度');
    expect(network).not.toHaveBeenCalled();
  });

  it('identifies each affected card when only some required blobs are missing', async () => {
    const state = snapshot([
      photo('good', 'present', '有效附件'),
      photo('lost-a', 'absent', '缺失封面'), photo('lost-b', 'absent', '缺失缩图'),
      recording('lost-c', 'absent-audio', 'audio', '缺失录音'),
      photo('empty', 'empty-image', '零字节图片'),
    ]);
    await replaceWorkspace(state, [asset('present', 'image/png', [1]), asset('empty-image', 'image/png', [])]);
    const result = exportMarkdownBundle('home', state);
    for (const caption of ['缺失封面', '缺失缩图', '缺失录音', '零字节图片']) {
      await expect(result).rejects.toThrow(caption);
    }
  });

  it('exports a heading and an empty assets directory for an empty board', async () => {
    const state = snapshot([]);
    await replaceWorkspace(state, []);
    const { files, md } = await extract(state);
    expect(Object.keys(files).sort()).toEqual(['assets/', 'board.md']);
    expect(md.trimEnd()).toBe('# 现场 记录');
  });

  it('round-trips a video spanning several archive chunks including its final partial chunk', async () => {
    const state = snapshot([recording('large', 'large-video', 'video', '长镜头')]);
    const bytes = Uint8Array.from({ length: 2 * 1024 * 1024 + 17 }, (_, i) => i % 251);
    const video = asset('large-video', 'video/mp4', bytes);
    await replaceWorkspace(state, [video]);
    const { files } = await extract(state);
    const videoEntry = Object.keys(files).find(path => path.endsWith('.mp4'))!;
    const restored = files[videoEntry];
    expect(restored.byteLength).toBe(bytes.byteLength);
    expect(restored.every((byte, i) => byte === bytes[i])).toBe(true);
  });
});
