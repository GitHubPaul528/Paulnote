import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openChrome } from './chrome.mjs';

const syncFile = 'paulnote-workspace.paulnote.json';
const current = '当前目录';
const archive = '旧项目';
const panel = '#panel-backup';
const folderPanel = panel + ' section[aria-labelledby="local-folder-sync-title"]';
let server, chrome, page, url, downloadDir;

// Only the native picker, permission prompt and injected I/O fault are simulated.
// Chrome's origin-private file system provides cloneable handles, real files,
// transactional writable streams and persistent bytes across page reloads.
function installPicker(fileName) {
  window.showSaveFilePicker = undefined;
  async function directory(name) {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(name, { create: true });
  }
  window.showDirectoryPicker = () => directory(sessionStorage.pickedFolder);
  window.folderFixture = {
    openedWriters: 0,
    async write(name, text) {
      const dir = await directory(name);
      const file = await dir.getFileHandle(fileName, { create: true });
      const stream = await file.createWritable();
      await stream.write(text);
      await stream.close();
    },
    async read(name) {
      const dir = await directory(name);
      const file = await dir.getFileHandle(fileName);
      return (await file.getFile()).text();
    },
  };
  const query = FileSystemHandle.prototype.queryPermission;
  FileSystemHandle.prototype.queryPermission = function (options) {
    if (sessionStorage.fixturePermission) return Promise.resolve(sessionStorage.fixturePermission);
    return query.call(this, options);
  };
  FileSystemHandle.prototype.requestPermission = async function () {
    sessionStorage.fixturePermission = 'granted';
    return 'granted';
  };
  const create = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    const stream = await create.apply(this, args);
    window.folderFixture.openedWriters++;
    if (window.failWrite) {
      window.failWrite = false;
      const write = stream.write.bind(stream);
      stream.write = async () => {
        await write('incomplete');
        throw new DOMException('合成写入中断', 'NotReadableError');
      };
    }
    return stream;
  };
}

beforeAll(async () => {
  url = process.env.PAULNOTE_E2E_URL;
  if (!url) {
    server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    await server.listen();
    url = server.resolvedUrls.local[0];
  }
  chrome = await openChrome();
});
afterAll(async () => { try { await chrome?.close(); } finally { await server?.close(); } }, 45000);
beforeEach(async () => {
  page = await chrome.page('about:blank');
  downloadDir = join(chrome.profile, page.browserContextId);
  await mkdir(downloadDir);
  await chrome.send('Browser.setDownloadBehavior', {
    behavior: 'allowAndName', downloadPath: downloadDir, browserContextId: page.browserContextId,
  });
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + installPicker.toString() + ')(' + JSON.stringify(syncFile) + ')',
  });
  await page.command('Page.navigate', { url });
  await openBackup();
  expect(await page.evaluate(() => typeof window.folderFixture)).toBe('object');
}, 45000);
afterEach(async () => { await page?.close(); });

function project(title) {
  const home = { id: 'home', parentId: null, title, icon: 'asset:icon', iconColor: 'blue',
    viewport: { x: 0, y: 0, zoom: 1 }, createdAt: 1, updatedAt: 1 };
  const base = { boardId: 'home', columnId: null, order: 0, x: 10, y: 10, width: 160,
    zIndex: 1, createdAt: 1, updatedAt: 1 };
  const image = { ...base, type: 'image', id: 'photo', assetId: 'photo', naturalWidth: 1, naturalHeight: 1, caption: '' };
  const audio = { ...base, type: 'media', mediaKind: 'audio', id: 'audio', assetId: 'audio', url: '', title };
  const video = { ...audio, id: 'video', mediaKind: 'video', assetId: 'video' };
  const remote = { ...base, type: 'media', mediaKind: 'video', id: 'url-video', url: '/synthetic-clip', title };
  const removed = { ...home, id: 'removed', parentId: 'home', icon: 'asset:deleted-icon' };
  const inTrash = {
    portal: { ...base, id: 'portal', type: 'board', targetBoardId: removed.id },
    image: { ...image, boardId: removed.id, id: 'image', assetId: 'deleted-photo' },
    audio: { ...audio, boardId: removed.id, assetId: 'deleted-audio' },
    video: { ...audio, boardId: removed.id, mediaKind: 'video', id: 'video', assetId: 'deleted-video' },
  };
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==';
  const assets = [
    ['icon', 'image/png', png], ['photo', 'image/png', png],
    ['deleted-icon', 'image/png', png], ['deleted-photo', 'image/png', png],
    ['audio', 'audio/wav', Buffer.from('RIFF synthetic audio ' + title).toString('base64')],
    ['video', 'video/mp4', Buffer.from('live video ' + title).toString('base64')],
    ['deleted-audio', 'audio/wav', Buffer.from('deleted audio ' + title).toString('base64')],
    ['deleted-video', 'video/mp4', Buffer.from('synthetic video ' + title).toString('base64')],
  ].map(([id, mimeType, bytes]) => ({ id, mimeType, width: 1, height: 1, dataUrl: 'data:' + mimeType + ';base64,' + bytes }));
  return { app: 'paulnote', schemaVersion: 1, exportedAt: 1, assets,
    snapshot: { schemaVersion: 1, updatedAt: 1, boards: { home }, cards: { photo: image, audio, video, 'url-video': remote }, lines: {},
      trash: [{ id: 'deleted', deletedAt: 2, originBoardId: 'home', originBoardTitle: title,
        summary: '子看板', rootCardIds: ['portal'], boards: { removed }, cards: inTrash, lines: {} }] } };
}

const a = project('A');
const b = project('B');
const jsonA = JSON.stringify(a);
const folderRead = name => page.evaluate(name => window.folderFixture.read(name), name);
const folderWrite = (name, text) => page.evaluate((name, text) => window.folderFixture.write(name, text), name, text);
const folderText = () => page.evaluate(selector => document.querySelector(selector)?.innerText ?? '', folderPanel);
const openedWriters = () => page.evaluate(() => window.folderFixture.openedWriters);

async function button(name, scope = panel, clicks = 1) {
  await expect.poll(() => page.evaluate((name, scope, clicks) => {
    const target = [...document.querySelectorAll(scope + ' button')].find(el =>
      (el.getAttribute('aria-label') || el.textContent.trim()) === name && el.checkVisibility() && !el.matches(':disabled'));
    if (!target) return false;
    for (let i = 0; i < clicks; i++) target.click();
    return true;
  }, name, scope, clicks), { message: '可用操作 ' + name, timeout: 12000 }).toBe(true);
}
const openBackup = () => button('备份', 'body');
const closeBackup = () => button('关闭', 'dialog[open]');
async function pick(name, label = '关联本地文件夹') {
  await page.evaluate(name => { sessionStorage.pickedFolder = name; }, name);
  await button(label, folderPanel);
}
async function upload(backup) {
  const file = join(downloadDir, 'input.json');
  await writeFile(file, JSON.stringify(backup));
  await button('恢复备份', 'dialog[open]');
  const { root } = await page.command('DOM.getDocument');
  const { nodeId } = await page.command('DOM.querySelector', { nodeId: root.nodeId, selector: '#panel-restore input[type=file]' });
  await page.command('DOM.setFileInputFiles', { nodeId, files: [file] });
  await button('替换工作区', '#panel-restore');
}
async function loadLocalProject() {
  await upload(b);
  await expect.poll(() => page.evaluate(() => document.querySelector('#panel-restore [role=status]')?.textContent)).toContain('工作区已恢复');
  await button('本地备份', 'dialog[open]');
}
async function download() {
  const previous = new Set(await readdir(downloadDir));
  const location = () => page.evaluate(() => {
    const target = [...document.querySelectorAll('#panel-backup button')].find(el => el.textContent.includes('备份到本机'));
    if (!target || target.matches(':disabled')) return null;
    target.scrollIntoView({ block: 'nearest' });
    const box = target.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await expect.poll(location).toBeTruthy();
  const point = await location();
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.command('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  // Each completed Chrome download has its own GUID, even with the same suggested name.
  const newFile = () => readdir(downloadDir).then(files => files.find(name => /^[0-9a-f-]{36}$/i.test(name) && !previous.has(name)));
  await expect.poll(newFile, { timeout: 12000 }).toBeTruthy();
  return JSON.parse(await readFile(join(downloadDir, await newFile()), 'utf8'));
}
function checkContent(actual, expected) {
  expect(actual.snapshot).toEqual(expected.snapshot);
  const sorted = file => [...file.assets].sort((left, right) => left.id.localeCompare(right.id));
  expect(sorted(actual)).toEqual(sorted(expected));
}
async function reload() {
  await page.evaluate(() => { window.beforeReload = true; });
  await page.command('Page.reload');
  await expect.poll(() => page.evaluate(() => !window.beforeReload && !!document.querySelector('[data-canvas-root]')), { timeout: 12000 }).toBe(true);
  await openBackup();
}

async function previewArchiveWithCurrentBound() {
  await loadLocalProject();
  await pick(current);
  await expect.poll(folderText).toContain('立即同步');
  const original = await folderRead(current);
  checkContent(JSON.parse(original), b);
  await folderWrite(archive, jsonA);
  await pick(archive, '更换文件夹');
  await expect.poll(folderText).toContain('从文件恢复');
  return original;
}

it('resumes paused edits automatically after cancellation and preserves both projects through reload', async () => {
  const original = await previewArchiveWithCurrentBound();
  const preview = await folderText();
  expect(preview).toMatch(/1\s*个看板/);
  expect(preview).toMatch(/4\s*张卡片/);
  expect(preview).toMatch(/\d{2}:\d{2}/);
  checkContent(await download(), b);
  await closeBackup();
  await button('笔记', 'aside');
  await new Promise(resolve => setTimeout(resolve, 2900)); // Let the production debounce elapse.
  expect(await folderRead(archive)).toBe(jsonA);
  expect(await folderRead(current)).toBe(original);
  await openBackup();
  await button('取消', folderPanel);
  await expect.poll(folderText).toContain(current);
  await expect.poll(async () => Object.keys(JSON.parse(await folderRead(current)).snapshot.cards).length,
    { timeout: 7000, message: '取消后自动补写等待期间新增的笔记' }).toBe(5);
  const edited = await download();
  checkContent(JSON.parse(await folderRead(current)), edited);
  expect(await folderRead(archive)).toBe(jsonA);
  await pick(archive, '更换文件夹');
  await expect.poll(folderText).toContain('从文件恢复');
  await reload();
  expect(await folderRead(archive)).toBe(jsonA);
  checkContent(await download(), edited);
}, 30000);

it('opens no writer on cancellation when there were no edits', async () => {
  const original = await previewArchiveWithCurrentBound();
  const before = await openedWriters();
  await button('取消', folderPanel);
  await expect.poll(folderText).toContain('立即同步');
  await new Promise(resolve => setTimeout(resolve, 3500));
  expect(await openedWriters()).toBe(before);
  expect(await folderRead(current)).toBe(original);
  expect(await folderRead(archive)).toBe(jsonA);
}, 20000);

it('previews the externally changed original folder on cancellation without overwriting either file', async () => {
  const original = await previewArchiveWithCurrentBound();
  await closeBackup();
  await button('笔记', 'aside');
  const external = original.replace('"title":"B"', '"title":"C"');
  expect(external).not.toBe(original);
  expect(Buffer.byteLength(external)).toBe(Buffer.byteLength(original));
  await folderWrite(current, external);
  const before = await openedWriters();
  await openBackup();
  const edited = await download();
  expect(Object.keys(edited.snapshot.cards)).toHaveLength(5);
  await button('取消', folderPanel);
  await expect.poll(folderText, { timeout: 7000 }).toContain(current + ' / ' + syncFile);
  expect(await folderText()).toContain('从文件恢复');
  expect(await folderText()).toContain('用当前工作区替换文件');
  await new Promise(resolve => setTimeout(resolve, 3500));
  expect(await openedWriters()).toBe(before);
  expect(await folderRead(current)).toBe(external);
  expect(await folderRead(archive)).toBe(jsonA);
  checkContent(await download(), edited);
}, 30000);

it('restores the selected project with its live and deleted attachments after confirming', async () => {
  await loadLocalProject();
  await folderWrite(archive, jsonA);
  await pick(archive);
  await button('从文件恢复', folderPanel, 2);
  expect(await folderText()).toMatch(/替换.*(本机|工作区)/);
  checkContent(await download(), b);
  expect(await folderRead(archive)).toBe(jsonA);
  await button('替换工作区', folderPanel, 2);
  await expect.poll(folderText).toContain('立即同步');
  checkContent(await download(), a);
  await reload();
  checkContent(await download(), a);
}, 20000);

it('rechecks a same-size edit at confirmation and protects the old bytes on a write fault', async () => {
  await loadLocalProject();
  await folderWrite(archive, jsonA);
  await pick(archive);
  await button('用当前工作区替换文件', folderPanel);
  expect(await folderText()).toContain(archive);
  expect(await folderText()).toContain(syncFile);
  const revised = jsonA.replace('"title":"A"', '"title":"C"');
  expect(Buffer.byteLength(revised)).toBe(Buffer.byteLength(jsonA));
  await folderWrite(archive, revised);
  await button('确认替换文件', folderPanel);
  await expect.poll(folderText).toContain('用当前工作区替换文件');
  expect(await folderRead(archive)).toBe(revised);
  await button('用当前工作区替换文件', folderPanel);
  await button('确认替换文件', folderPanel, 2);
  await expect.poll(folderText).toContain('立即同步');
  const beforeFailure = await folderRead(archive);
  checkContent(JSON.parse(beforeFailure), b);
  await page.evaluate(() => { window.failWrite = true; });
  await button('立即同步', folderPanel);
  await expect.poll(() => page.evaluate(selector => document.querySelector(selector + ' [role=alert]')?.textContent, folderPanel)).toBeTruthy();
  expect(await folderRead(archive)).toBe(beforeFailure);
  checkContent(await download(), b);
  await button('重试同步', folderPanel);
  await expect.poll(() => folderRead(archive)).not.toBe(beforeFailure);
  checkContent(JSON.parse(await folderRead(archive)), b);
}, 20000);

it('detects external edits on the automatic timer and rechecks the file on reauthorization', async () => {
  await loadLocalProject();
  await pick(current);
  await expect.poll(folderText).toContain('立即同步');
  await closeBackup();
  await folderWrite(current, jsonA);
  await button('笔记', 'aside');
  await button('查看备份', 'body');
  await expect.poll(folderText).toContain('从文件恢复');
  expect(await folderRead(current)).toBe(jsonA);
  await page.evaluate(() => { sessionStorage.fixturePermission = 'prompt'; });
  await reload();
  await button('恢复同步授权', folderPanel);
  await expect.poll(folderText).toContain('从文件恢复');
  expect(await folderRead(current)).toBe(jsonA);
  expect(Object.keys((await download()).snapshot.cards)).toHaveLength(5);
}, 20000);

it('reviews an existing pre-fingerprint directory grant on startup', async () => {
  await loadLocalProject();
  await folderWrite(archive, jsonA);
  await page.evaluate(async name => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name);
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('paulnote_db', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put(dir, 'localSyncDirHandle');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }, archive);
  await reload();
  await expect.poll(folderText).toContain('从文件恢复');
  expect(await folderText()).not.toContain('立即同步');
  checkContent(await download(), b);
  await closeBackup();
  await button('笔记', 'aside');
  await new Promise(resolve => setTimeout(resolve, 2900));
  expect(await folderRead(archive)).toBe(jsonA);
  await button('查看备份', 'body');
  await expect.poll(folderText).toContain('从文件恢复');
}, 30000);

it('rejects each missing live or trashed attachment through both UI paths', async () => {
  await loadLocalProject();
  const alert = selector => page.evaluate(selector => document.querySelector(selector + ' [role=alert]')?.textContent ?? '', selector);
  for (const { id } of a.assets) {
    const missing = { ...a, assets: a.assets.filter(asset => asset.id !== id) };
    await upload(missing);
    await expect.poll(() => alert('#panel-restore'), { message: '手动导入应拒绝缺件 ' + id }).toContain('备份');
    await button('本地备份', 'dialog[open]');
    checkContent(await download(), b);
    await folderWrite(archive, JSON.stringify(missing));
    await pick(archive);
    await expect.poll(() => alert(folderPanel), { message: '目录恢复应拒绝缺件 ' + id }).toContain('备份');
    expect(await folderRead(archive)).toBe(JSON.stringify(missing));
    checkContent(await download(), b);
    await folderWrite(archive, jsonA);
    expect(await folderText(), id).toContain('重新读取');
    await button('重新读取', folderPanel);
    await expect.poll(folderText).toContain('从文件恢复');
    await button('取消', folderPanel);
  }
}, 90000);
