// The receiver uses Python's ZIP reader and Pandoc's GFM reader, independently of Paulnote.
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { preview } from 'vite';
import { expect, it } from 'vitest';
import { openChrome } from './chrome.mjs';

const run = promisify(execFile);
const offline = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
const remote = 'https://example.invalid/reference';

// Generated with a 16 × 16 canvas, PNG and MediaRecorder VP8.
const png = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAKUlEQVR4AeyTsQkAAAzCgv//bOkNDi4Krg7ByOCkIswGYAzG4DXq/+AAAAD//xTgAbwAAAAGSURBVAMAwoMgAWvW/A4AAAAASUVORK5CYII=';
const webm = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAAL2EU2bdLlNu4tTq4QVSalmU6yBbk27i1OrhBZUrmtTrIGTTbuLU6uEH0O2dVOsgdRNu4xTq4QcU7trU6yCAuTsrgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYREYlAxTYCGQ2hyb21lV0GGQ2hyb21lFlSua7yuuteBAXPFh8d0XQuAPGCDgQFV7oEBhoVWX1ZQOOCdsIEQuoEQU8CBAVWwkFWxgQFVuYECVbqBDVW7gQEfQ7Z1AQAAAAAAAgTngQCg6aG+gQAAAPACAJ0BKhAAEAAABwiFhYiZhIgBJBATrVAfwB/QEGpvcP7+67y/+U9jivo/8p+//5PdnjSmiX/5OAB1oaampO6BAaWfEAIAnQEqEAAQAAAHCIWFiJmEiAEkEABgawD+/7qDAKDPoa6BALQAsQEAABAJIADAAYH/oGAHeP7/p3k//8nuzxpTRL/8nu//Ovmuo4upvUQAdaGZppfugQGlktEBAAAQCSAAwADCwX+gAEAAAPuBAKDOoa2BAWoAsQEAABAJIADAAYH/oGAHeP7+67y/+U9jivo/8p+//5PdnjSmiX/5OAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4G0oNChroECHwCxAQAAEAkgAMABgf+gYAd4/v+neT//ye7PGlNEv/ye7/86+a6ji6m9RAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4IBaqDPoa2BAtMAsQEAABAJIADAAYH/oGAHeP7+67y/+U9jivo/8p+//5PdnjSmiX/5OAB1oZmml+6BAaWS0QEAABAJIADAAMLBf6AAQAAA+4ICH6DQoa6BA4kAsQEAABAJIADAAYH/oGAHeP7/p3k//8nuzxpTRL/8nu//Ovmuo4upvUQAdaGZppfugQGlktEBAAAQCSAAwADCwX+gAEAAAPuCAtMcU7trjbuLs4EAt4b3gQHxgdQ=';

function wav(sample) {
  const bytes = Buffer.alloc(44 + 800, sample);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(800, 40);
  return bytes.toString('base64');
}

const files = [
  { id: '../图片\\原始', name: '现场 图.png', type: 'image/png', bytes: png },
  { id: '一/录音', name: '现场 录音.wav', type: 'audio/wav', bytes: wav(128) },
  { id: '二\\录音', name: '现场 录音.wav', type: 'audio/wav', bytes: wav(129) },
  { id: 'video', name: '现场.webm', type: 'video/webm', bytes: webm },
];

// Runs inside the disposable installation profile before its first offline launch.
async function seedBoard(files, remote) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('paulnote_db');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(['workspace', 'assets'], 'readwrite');
  const board = { id: 'home', parentId: null, title: '现场 记录', icon: 'folder', iconColor: 'teal',
    viewport: { x: 0, y: 0, zoom: 1 }, createdAt: 1, updatedAt: 1 };
  const cards = {};
  function card(id, data) {
    cards[id] = { id, boardId: 'home', columnId: null, order: 0, x: 0, y: Object.keys(cards).length * 80,
      width: 240, zIndex: 1, createdAt: 1, updatedAt: 1, ...data };
  }
  function photo(assetId, caption) {
    return { type: 'image', assetId, caption, naturalWidth: 16, naturalHeight: 16 };
  }
  card('doc', { type: 'document', title: '采集脚本', viewMode: 'card',
    body: '采集参数如下。\n\n```text\nsample_rate = 8000\nchannels = 1' });
  card('i1', photo(files[0].id, '第一张现场图'));
  card('i2', photo(files[0].id, '同图的第二张卡'));
  card('m1', { type: 'media', mediaKind: 'audio', url: '', assetId: files[1].id, title: '录音 A' });
  card('m2', { type: 'media', mediaKind: 'audio', url: '', assetId: files[2].id, title: '录音 B' });
  card('m3', { type: 'media', mediaKind: 'video', url: '', assetId: files[3].id, title: '视频片段' });
  card('url', { type: 'link', url: remote, title: '原始来源', hostname: 'example.invalid',
    faviconUrl: null, description: '现场笔录的备注' });
  card('tasks', { type: 'todo', title: '核对', items: [
    { id: 't1', text: '整理照片', done: true, dueDate: '2026-12-14' },
    { id: 't2', text: '复核音频', done: false },
  ] });
  card('board', { type: 'board', targetBoardId: 'child' });
  card('hidden', { ...photo('hidden', '仅子板可见'), boardId: 'child' });
  card('inbox', { ...photo('inbox', '仅收件箱可见'), boardId: 'unsorted' });
  card('deleted', photo('deleted', '仅回收站可见'));
  const trash = [{ id: 'trash', deletedAt: 2, originBoardTitle: board.title, originBoardId: 'home',
    rootCardIds: ['deleted'], summary: '删除的图片', boards: {}, cards: { deleted: cards.deleted }, lines: {} }];
  delete cards.deleted;
  tx.objectStore('workspace').put({ schemaVersion: 1,
    boards: { home: board, child: { ...board, id: 'child', title: '子看板摘要', parentId: 'home' } },
    cards, lines: {}, trash, updatedAt: 1 }, 'snapshot');
  const excluded = ['hidden', 'inbox', 'deleted'].map(id => ({ ...files[0], id }));
  for (const { id, name, type, bytes } of [...files, ...excluded]) {
    const blob = new File([Uint8Array.from(atob(bytes), char => char.charCodeAt(0))], name, { type });
    tx.objectStore('assets').put({ id, mimeType: type, blob, width: 16, height: 16, createdAt: 1 });
  }
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
  db.close();
}

// PWA.install and PWA.launch use Chrome's default profile, isolated by openChrome().
async function attach(chrome, targetId) {
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true });
  const command = (method, params) => chrome.send(method, params, sessionId);
  async function evaluate(fn, ...args) {
    const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
    const response = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
  }
  return { evaluate, command };
}

const exportDialog = 'dialog[open][aria-label="导出看板"]';
const zipFormat = 'Markdown 与附件 (.zip)';
const zipAction = '下载附件包 (.zip)';

function downloadReady(app) {
  return app.evaluate((selector, format, action) => {
    const dialog = document.querySelector(selector);
    const selected = dialog?.querySelector('input[type=radio]:checked')?.closest('label');
    const button = [...(dialog?.querySelectorAll('button') ?? [])].find(el => el.textContent.trim() === action);
    return selected?.textContent.trim() === format && !!button && !button.disabled;
  }, exportDialog, zipFormat, zipAction);
}

async function downloadFromApp(app) {
  await app.command('Page.bringToFront');
  await expect.poll(() => app.evaluate(() => document.visibilityState === 'visible' && document.hasFocus())).toBe(true);
  await app.evaluate(selector => {
    if (!document.querySelector(selector)) document.querySelector('button[aria-label="导出"]').click();
  }, exportDialog);
  await expect.poll(() => app.evaluate(selector =>
    !!document.querySelector(selector + ' fieldset:enabled'), exportDialog)).toBe(true);
  await app.evaluate((selector, format) => {
    const label = [...document.querySelectorAll(selector + ' label')].find(el => el.textContent.trim() === format);
    if (!label.querySelector('input').checked) label.click();
  }, exportDialog, zipFormat);
  await expect.poll(() => downloadReady(app)).toBe(true);
  await app.evaluate((selector, action) => {
    [...document.querySelectorAll(selector + ' button')].find(el => el.textContent.trim() === action).click();
  }, exportDialog, zipAction);
}

async function readBundle(chrome, dir, archive) {
  const copy = join(dir, 'received.zip');
  await copyFile(archive, copy);
  const listing = await run('python3', ['-c',
    'import json,sys,zipfile; print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))', copy]);
  const names = JSON.parse(listing.stdout);
  expect(names.length).toBe(new Set(names).size);
  expect(names).toContain('assets/');
  const markdown = names.filter(name => /^[^/\\]+\.md$/.test(name));
  expect(markdown).toHaveLength(1);
  const attachments = names.filter(name => /^assets\/[^/\\]+$/.test(name));
  expect(attachments).toHaveLength(files.length);
  expect(names.length).toBe(attachments.length + 2);
  await run('python3', ['-m', 'zipfile', '-e', copy, dir]);
  const reader = join(dir, 'reader.html');
  await run('pandoc', ['-f', 'gfm', '-t', 'html5', '--standalone', markdown[0], '-o', reader], { cwd: dir });

  const page = await chrome.page('about:blank');
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', offline);
  await page.command('Page.navigate', { url: pathToFileURL(reader).href });
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('img').length)).toBe(2);
  const view = await page.evaluate(async () => {
    const images = [...document.images];
    await Promise.all(images.map(img => img.decode()));
    return {
      text: document.body.textContent,
      code: [...document.querySelectorAll('pre code')].map(el => el.textContent),
      images: images.map(img => ({ text: img.alt, url: img.src, width: img.naturalWidth })),
      links: [...document.links].map(a => ({ text: a.textContent, url: a.href })),
      tasks: [...document.querySelectorAll('input[type=checkbox]')].map(input =>
        [input.checked, input.closest('li').textContent.trim().replace(/\s+/g, ' ')]),
    };
  });
  expect(view.text).toContain('采集参数如下。');
  expect(view.code).toEqual(['sample_rate = 8000\nchannels = 1']);
  expect(view.tasks).toEqual([[true, expect.stringContaining('整理照片')], [false, '复核音频']]);
  expect(view.tasks[0][1]).toContain('2026-12-14');
  for (const text of ['2026-12-14', '现场笔录的备注', '子看板摘要']) expect(view.text).toContain(text);
  for (const text of ['仅子板可见', '仅收件箱可见', '仅回收站可见']) expect(view.text).not.toContain(text);
  expect(view.images.map(i => i.text)).toEqual(['第一张现场图', '同图的第二张卡']);
  expect(view.images.map(i => i.width)).toEqual([16, 16]);
  expect(view.images[0].url).toBe(view.images[1].url);
  const external = view.links.filter(link => link.url === remote);
  expect(external.map(link => link.text)).toEqual(['原始来源']);
  const media = view.links.filter(link => link.url !== remote);
  expect(media.map(link => link.text)).toEqual(['录音 A', '录音 B', '视频片段']);
  const refs = [view.images[0], ...media];
  expect(new Set(refs.map(ref => ref.url)).size).toBe(files.length);
  for (const [i, ref] of refs.entries()) {
    const path = fileURLToPath(ref.url);
    expect(dirname(path)).toBe(resolve(dir, 'assets'));
    expect((await readFile(path)).toString('base64')).toBe(files[i].bytes);
  }
  // The receiver separately asks Chrome's actual media decoders to open every audio/video link.
  for (const item of media) {
    const mediaType = item.text === '视频片段' ? 'video' : 'audio';
    const metadata = await page.evaluate((url, tag) => new Promise((resolve, reject) => {
      const el = document.createElement(tag);
      el.preload = 'auto';
      el.onloadeddata = () => resolve({ duration: el.duration, width: el.videoWidth });
      el.onerror = () => reject(Error('Media cannot be opened: ' + el.error?.message));
      el.src = url;
    }), item.url, mediaType);
    if (mediaType === 'video') expect(metadata.width).toBe(16);
    else expect(metadata.duration).toBeCloseTo(0.1);
  }
  await page.close();
}

it('downloads a single-board ZIP from a cold offline installed PWA and opens the extracted GFM in a separate reader', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'paulnote-export-test-'));
  const receipt = await mkdtemp(join(tmpdir(), 'paulnote-offline-reader-'));
  const dist = join(temp, 'dist');
  let chrome, server, manifestId, installed = false;
  try {
    // Vitest sets NODE_ENV=test. Build in a child process so production SW registration runs.
    const vite = fileURLToPath(new URL('../../node_modules/vite/bin/vite.js', import.meta.url));
    await run(process.execPath, [vite, 'build', '--outDir', dist, '--logLevel', 'error'],
      { env: { ...process.env, NODE_ENV: 'production' } });
    server = await preview({ build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
    manifestId = server.resolvedUrls.local[0];
    chrome = await openChrome();
    const installTarget = await chrome.send('Target.createTarget', { url: manifestId });
    const setup = await attach(chrome, installTarget.targetId);
    await expect.poll(() => setup.evaluate(() => !!document.querySelector('[data-canvas-root]') &&
      !!navigator.serviceWorker.controller), { timeout: 15000 }).toBe(true);
    await setup.evaluate(seedBoard, files, remote);
    await chrome.send('PWA.install', { manifestId, installUrlOrBundleUrl: manifestId });
    installed = true;
    await chrome.send('PWA.getOsAppState', { manifestId });
    await chrome.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
    await setup.command('ServiceWorker.enable');
    await setup.command('ServiceWorker.stopAllWorkers');
    const appPages = async () => (await chrome.send('Target.getTargets')).targetInfos
      .filter(target => target.type === 'page' && target.url.startsWith(manifestId));
    for (const { targetId } of await appPages()) await chrome.send('Target.closeTarget', { targetId });
    await expect.poll(appPages).toHaveLength(0);
    await server.close();
    server = undefined;

    const launch = await chrome.send('PWA.launch', { manifestId });
    // Recent Chrome returns a tab target for PWA.launch. Attach to its renderer page.
    await expect.poll(appPages, { timeout: 15000 }).toHaveLength(1);
    const [{ targetId }] = await appPages();
    const app = await attach(chrome, targetId);
    await app.command('Network.enable');
    await app.command('Network.emulateNetworkConditions', offline);
    const installedWindow = await chrome.send('Browser.getWindowForTarget', launch);
    const rendererWindow = await chrome.send('Browser.getWindowForTarget', { targetId });
    expect(rendererWindow.windowId).toBe(installedWindow.windowId);
    await expect.poll(() => app.evaluate(() => !!navigator.serviceWorker?.controller &&
      !!document.querySelector('[data-card-id="i1"]')), { timeout: 15000 }).toBe(true);
    expect(await app.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(true);
    const downloads = join(temp, 'downloads');
    await mkdir(downloads);
    await chrome.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await downloadFromApp(app);
    await expect.poll(() => readdir(downloads), { timeout: 10000 }).toEqual(['现场 记录.zip']);
    await readBundle(chrome, receipt, join(downloads, '现场 记录.zip'));

    await app.evaluate(async id => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('paulnote_db');
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').delete(id);
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
      db.close();
    }, files[0].id);
    await downloadFromApp(app);
    const message = () => app.evaluate(() => document.querySelector('dialog [role=alert]')?.textContent);
    await expect.poll(message).toContain('第一张现场图');
    expect(await message()).toContain('同图的第二张卡');
    await expect.poll(() => downloadReady(app)).toBe(true);
    expect(await readdir(downloads)).toEqual(['现场 记录.zip']);
    if (process.env.PAULNOTE_KEEP_EXPORT === '1') console.info('Offline reader evidence:', receipt);
  } finally {
    try {
      if (installed) await chrome.send('PWA.uninstall', { manifestId });
    } finally {
      await chrome?.close();
      await server?.close();
      await rm(temp, { recursive: true, force: true });
      if (process.env.PAULNOTE_KEEP_EXPORT !== '1') await rm(receipt, { recursive: true, force: true });
    }
  }
}, 120000);
