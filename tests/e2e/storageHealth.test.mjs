import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createServer } from 'vite';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openChrome } from './chrome.mjs';

const syncFile = 'paulnote-workspace.paulnote.json';
const panel = '#panel-backup';
const folderPanel = panel + ' section[aria-labelledby="local-folder-sync-title"]';
let server, chrome, page, url, downloadDir;

function installFixtures(fileName) {
  async function directory(name) {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(name, { create: true });
  }
  window.showDirectoryPicker = () => directory(sessionStorage.pickedFolder);
  window.healthFixture = {
    openedWriters: 0,
    requestPermissionCalls: 0,
    saveMode: 'ok',
    saveFileName: 'synthetic-export.paulnote.json',
    savedText: '',
    abortedWrites: 0,
    async readFolder(name) {
      const dir = await directory(name);
      const file = await dir.getFileHandle(fileName);
      return (await file.getFile()).text();
    },
  };

  window.showSaveFilePicker = async () => {
    const mode = window.healthFixture.saveMode;
    if (mode === 'cancel') throw new DOMException('User cancelled', 'AbortError');
    if (mode === 'deny') throw new DOMException('Permission denied', 'NotAllowedError');
    return {
      name: window.healthFixture.saveFileName,
      async createWritable() {
        let pending = '';
        return {
          async write(data) {
            pending = String(data);
            if (mode === 'fail-write') throw new Error('合成磁盘空间不足');
          },
          async close() {
            if (mode === 'fail-close') throw new Error('合成磁盘落盘失败');
            window.healthFixture.savedText = pending;
          },
          async abort() {
            window.healthFixture.abortedWrites += 1;
          },
        };
      },
    };
  };

  const query = FileSystemHandle.prototype.queryPermission;
  FileSystemHandle.prototype.queryPermission = function (options) {
    if (sessionStorage.fixturePermission) return Promise.resolve(sessionStorage.fixturePermission);
    return query.call(this, options);
  };
  FileSystemHandle.prototype.requestPermission = async function () {
    window.healthFixture.requestPermissionCalls += 1;
    sessionStorage.fixturePermission = 'granted';
    return 'granted';
  };
  const create = FileSystemFileHandle.prototype.createWritable;
  FileSystemFileHandle.prototype.createWritable = async function (...args) {
    const stream = await create.apply(this, args);
    window.healthFixture.openedWriters += 1;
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

function makeSharedBlobBackup() {
  const sharedBytes = Buffer.alloc(4096, 65).toString('base64');
  const home = {
    id: 'home', parentId: null, title: '健康检查看板', icon: 'asset:shared-blob', iconColor: 'blue',
    viewport: { x: 0, y: 0, zoom: 1 }, createdAt: 1000, updatedAt: 1_700_000_000_000,
  };
  const base = { boardId: 'home', columnId: null, order: 0, x: 40, y: 40, width: 180, zIndex: 1, createdAt: 1000, updatedAt: 1000 };
  return {
    app: 'paulnote',
    schemaVersion: 1,
    exportedAt: 1_700_000_000_000,
    snapshot: {
      schemaVersion: 1,
      updatedAt: 1_700_000_000_000,
      boards: { home },
      cards: {
        img1: { ...base, id: 'img1', type: 'image', assetId: 'shared-blob', caption: '图一', naturalWidth: 64, naturalHeight: 64 },
        img2: { ...base, id: 'img2', x: 260, order: 1, zIndex: 2, type: 'image', assetId: 'shared-blob', caption: '图二', naturalWidth: 64, naturalHeight: 64 },
        img3: { ...base, id: 'img3', x: 480, order: 2, zIndex: 3, type: 'image', assetId: 'shared-blob', caption: '图三', naturalWidth: 64, naturalHeight: 64 },
      },
      lines: {},
      trash: [],
    },
    assets: [
      { id: 'shared-blob', mimeType: 'image/png', width: 64, height: 64, dataUrl: 'data:image/png;base64,' + sharedBytes },
    ],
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

afterAll(async () => {
  try { await chrome?.close(); } finally { await server?.close(); }
}, 45000);

beforeEach(async () => {
  page = await chrome.page('about:blank');
  downloadDir = join(chrome.profile, page.browserContextId);
  await mkdir(downloadDir);
  await chrome.send('Browser.setDownloadBehavior', {
    behavior: 'allowAndName', downloadPath: downloadDir, browserContextId: page.browserContextId,
  });
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: '(' + installFixtures.toString() + ')(' + JSON.stringify(syncFile) + ')',
  });
  await page.command('Page.navigate', { url });
  await expect.poll(() => page.evaluate(() => !!document.querySelector('[data-canvas-root]')), { timeout: 12000 }).toBe(true);
}, 45000);

afterEach(async () => { await page?.close(); });

async function button(name, scope = 'body') {
  await expect.poll(() => page.evaluate((name, scope) => {
    const target = [...document.querySelectorAll(scope + ' button')].find(el =>
      (el.getAttribute('aria-label') || el.textContent.trim()) === name && el.checkVisibility() && !el.matches(':disabled'));
    if (!target) return false;
    target.click();
    return true;
  }, name, scope), { message: '可用按钮 ' + name, timeout: 12000 }).toBe(true);
}

const openBackup = () => button('备份', 'body');
const closeBackup = () => button('关闭', 'dialog[open]');

async function testIdText(id) {
  return page.evaluate(id => document.querySelector(`[data-testid="${id}"]`)?.innerText?.trim() ?? '', id);
}

async function uploadBackup(backup) {
  const file = join(downloadDir, 'seed.paulnote.json');
  await writeFile(file, JSON.stringify(backup));
  await button('恢复备份', 'dialog[open]');
  const { root } = await page.command('DOM.getDocument');
  const { nodeId } = await page.command('DOM.querySelector', { nodeId: root.nodeId, selector: '#panel-restore input[type=file]' });
  await page.command('DOM.setFileInputFiles', { nodeId, files: [file] });
  await button('替换工作区', '#panel-restore');
  await expect.poll(() => page.evaluate(() => document.querySelector('#panel-restore [role=status]')?.textContent ?? '')).toContain('工作区已恢复');
  await button('本地备份', 'dialog[open]');
}

async function triggerBrowserDownload() {
  await page.evaluate(() => { window.showSaveFilePicker = undefined; });
  const previous = new Set(await readdir(downloadDir));
  await button('备份到本机', panel);
  const newFile = () => readdir(downloadDir).then(files => files.find(name => /^[0-9a-f-]{36}$/i.test(name) && !previous.has(name)));
  await expect.poll(newFile, { timeout: 12000 }).toBeTruthy();
  return JSON.parse(await readFile(join(downloadDir, await newFile()), 'utf8'));
}

it('deduplicates shared Blob usage, shows unknown quota instead of zero, and never treats browser download as confirmed backup', async () => {
  // Seed a legacy download timestamp and remove navigator.storage.estimate before opening backup modal.
  await page.evaluate(async () => {
    Object.defineProperty(navigator, 'storage', { value: {}, configurable: true });
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('paulnote_db', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('workspace', 'readwrite');
        tx.objectStore('workspace').put(1_700_000_010_000, 'lastManualBackupAt');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  });

  await openBackup();
  await uploadBackup(makeSharedBlobBackup());

  await expect.poll(() => testIdText('attachment-usage-value')).toContain('4 KB');
  const attachmentText = await testIdText('attachment-usage-value');
  expect(attachmentText).toContain('1 个附件');
  expect(attachmentText).toContain('已去重');
  expect(attachmentText).not.toContain('12 KB');
  expect(attachmentText).not.toContain('16 KB');

  const quotaText = await testIdText('browser-quota-value');
  expect(quotaText).toContain('未知');
  expect(quotaText).not.toMatch(/0\s*B/);
  expect(quotaText).not.toContain('0%');

  expect(await testIdText('browser-save-status')).toContain('已保存到浏览器');
  expect(await testIdText('external-backup-status')).toContain('从未完成外部备份');
  expect(await testIdText('unconfirmed-download-status')).toContain('未确认落盘');

  for (const [width, height] of [[1280, 800], [1024, 720], [712, 768], [712, 680]]) {
    await page.command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const layout = await page.evaluate(() => {
      const panel = document.querySelector('#panel-backup');
      const last = panel.querySelector('[data-testid="unconfirmed-download-status"]');
      const dialog = panel.closest('dialog');
      return {
        horizontal: panel.scrollWidth - panel.clientWidth,
        vertical: panel.scrollHeight - panel.clientHeight,
        outer: panel.parentElement.parentElement.scrollHeight - panel.parentElement.parentElement.clientHeight,
        visible: last.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom &&
          dialog.getBoundingClientRect().bottom <= innerHeight,
      };
    });
    expect(layout).toEqual({ horizontal: 0, vertical: 0, outer: 0, visible: true });
  }

  // Initiating a browser download must still leave confirmed external backup as never backed up.
  const downloaded = await triggerBrowserDownload();
  expect(downloaded.app).toBe('paulnote');
  expect(await page.evaluate(() => document.querySelector('#panel-backup [role=status]')?.textContent ?? '')).toContain('无法确认是否落盘');
  expect(await testIdText('external-backup-status')).toContain('从未完成外部备份');
  expect(await testIdText('unconfirmed-download-status')).toContain('未确认落盘');
}, 30000);

it('confirms direct file export, preserves last confirmed time on cancel/deny/write-fail, and keeps status across edits and undo', async () => {
  await openBackup();
  await expect.poll(() => testIdText('external-backup-status')).toContain('从未完成外部备份');

  expect(await page.evaluate(() => [...document.querySelectorAll('#panel-backup [aria-label="手动备份"] button')].map(b => b.textContent))).toEqual(['备份到本机']);
  const before = await readdir(downloadDir);
  // Cancelled export before any backup keeps "从未完成外部备份".
  await page.evaluate(() => { window.healthFixture.saveMode = 'cancel'; });
  await button('备份到本机', panel);
  await expect.poll(() => page.evaluate(() => document.querySelector('#panel-backup [role=status]')?.textContent ?? '')).toContain('已取消导出');
  expect(await testIdText('external-backup-status')).toContain('从未完成外部备份');

  // Confirmed file export updates last confirmed external backup.
  await page.evaluate(() => { window.healthFixture.saveMode = 'ok'; });
  await button('备份到本机', panel);
  await expect.poll(() => testIdText('external-backup-status')).toContain('synthetic-export.paulnote.json');
  const confirmedStatus = await testIdText('external-backup-status');
  expect(JSON.parse(await page.evaluate(() => window.healthFixture.savedText)).app).toBe('paulnote');

  // Cancel, permission denied, and disk write failure must not alter the confirmed timestamp or target.
  for (const mode of ['cancel', 'deny', 'fail-write']) {
    await page.evaluate(next => { window.healthFixture.saveMode = next; }, mode);
    await button('备份到本机', panel);
    if (mode === 'cancel') {
      await expect.poll(() => page.evaluate(() => document.querySelector('#panel-backup [role=status]')?.textContent ?? '')).toContain('已取消导出');
    } else {
      await expect.poll(() => page.evaluate(() => document.querySelector('#panel-backup [role=alert]')?.textContent ?? '')).toBeTruthy();
    }
    expect(await testIdText('external-backup-status')).toBe(confirmedStatus);
  }
  expect(await page.evaluate(() => window.healthFixture.abortedWrites)).toBe(1);
  expect(await readdir(downloadDir)).toEqual(before);
  expect(await testIdText('unconfirmed-download-status')).toBe('');

  // Editing a card and undoing on canvas must not clear confirmed external backup status.
  await closeBackup();
  await button('笔记', 'aside');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true })));
  await openBackup();
  await expect.poll(() => testIdText('external-backup-status')).toContain('synthetic-export.paulnote.json');
}, 30000);

it('detects revoked folder permission without auto-requesting permission and preserves lastSyncedAt on write failure', async () => {
  await openBackup();
  await page.evaluate(() => { sessionStorage.pickedFolder = '健康同步目录'; });
  await button('关联本地文件夹', folderPanel);
  await expect.poll(() => testIdText('external-backup-status')).toContain('健康同步目录');
  await expect.poll(() => testIdText('external-target-status')).toContain('已关联本地文件夹');

  const confirmedStatus = await testIdText('external-backup-status');
  const writersAfterConnect = await page.evaluate(() => window.healthFixture.openedWriters);

  // Revoke permission externally and reopen modal: must detect via queryPermission without calling requestPermission or opening a writer.
  await closeBackup();
  await page.evaluate(() => { sessionStorage.fixturePermission = 'prompt'; });
  await openBackup();

  await expect.poll(() => testIdText('external-target-status')).toContain('权限已撤销或需重新授权');
  expect(await page.evaluate(() => window.healthFixture.requestPermissionCalls)).toBe(0);
  expect(await page.evaluate(() => window.healthFixture.openedWriters)).toBe(writersAfterConnect);
  expect(await testIdText('external-backup-status')).toBe(confirmedStatus);

  // Restore permission (re-authorization reviews existing file per safety rule) and confirm replace, then inject disk write failure.
  await button('恢复同步授权', folderPanel);
  await expect.poll(() => testIdText('external-target-status')).toContain('待确认文件夹中的已有备份');
  await button('用当前工作区替换文件', folderPanel);
  await button('确认替换文件', folderPanel);
  await expect.poll(() => testIdText('external-target-status'), { timeout: 10000 }).toContain('已关联本地文件夹');
  const beforeFailStatus = await testIdText('external-backup-status');

  await page.evaluate(() => { window.failWrite = true; });
  await button('立即同步', folderPanel);
  await expect.poll(() => page.evaluate(sel => document.querySelector(sel + ' [role=alert]')?.textContent ?? '', folderPanel)).toBeTruthy();
  await expect.poll(() => testIdText('external-target-status')).toContain('写入失败');
  expect(await testIdText('external-backup-status')).toBe(beforeFailStatus);
}, 30000);

it('works offline for viewing storage health and manual export, and renders cleanly across all three themes', async () => {
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  });
  await page.evaluate(() => { window.dispatchEvent(new Event('offline')); });

  await openBackup();
  await expect.poll(() => testIdText('offline-backup-note')).toContain('离线');
  await expect.poll(() => testIdText('storage-usage-section')).toContain('空间占用估算');

  const downloaded = await triggerBrowserDownload();
  expect(downloaded.app).toBe('paulnote');

  // Verify light, warm, and dark themes render with no horizontal overflow inside the dialog.
  for (const theme of ['light', 'warm', 'dark']) {
    await page.evaluate(next => { document.documentElement.dataset.theme = next; }, theme);
    const layout = await page.evaluate(() => {
      const dialog = document.querySelector('dialog[open]');
      const usage = document.querySelector('[data-testid="storage-usage-section"]');
      const health = document.querySelector('[data-testid="backup-health-section"]');
      return {
        usageVisible: !!usage?.checkVisibility(),
        healthVisible: !!health?.checkVisibility(),
        overflow: dialog ? dialog.scrollWidth - dialog.clientWidth : 999,
      };
    });
    expect(layout.usageVisible).toBe(true);
    expect(layout.healthVisible).toBe(true);
    expect(layout.overflow).toBeLessThanOrEqual(1);
  }
}, 30000);

it('preserves folder A confirmed backup when switching to folder B fails, across reopen, cancel, and retry', async () => {
  await openBackup();
  await page.evaluate(() => { sessionStorage.pickedFolder = '合成A'; });
  await button('关联本地文件夹', folderPanel);
  await expect.poll(() => testIdText('external-backup-status')).toContain('合成A');
  await expect.poll(() => testIdText('external-target-status')).toContain('已关联本地文件夹「合成A」');

  const confirmedA = await testIdText('external-backup-status');
  const contentA = await page.evaluate(() => window.healthFixture.readFolder('合成A'));
  expect(JSON.parse(contentA).app).toBe('paulnote');

  // Switch to empty folder B with write failure injected.
  await page.evaluate(() => {
    sessionStorage.pickedFolder = '合成B';
    window.failWrite = true;
  });
  await button('更换文件夹', folderPanel);
  await expect.poll(() => page.evaluate(sel => document.querySelector(sel + ' [role=alert]')?.textContent ?? '', folderPanel)).toBeTruthy();

  expect(await testIdText('external-backup-status')).toBe(confirmedA);
  expect(await testIdText('external-target-status')).toContain('文件夹写入失败「合成B」');
  expect(await testIdText('external-target-status')).not.toContain('正在检查');

  const writersAfterFail = await page.evaluate(() => window.healthFixture.openedWriters);

  // Close and reopen modal: must still show A's confirmed backup and B's write-error without auto-requesting permission or writing.
  await closeBackup();
  await openBackup();
  await expect.poll(() => testIdText('external-backup-status')).toBe(confirmedA);
  await expect.poll(() => testIdText('external-target-status')).toContain('文件夹写入失败「合成B」');
  expect(await page.evaluate(() => window.healthFixture.requestPermissionCalls)).toBe(0);
  expect(await page.evaluate(() => window.healthFixture.openedWriters)).toBe(writersAfterFail);

  // Cancel switching to B: returns cleanly to A with original file untouched.
  await button('取消', folderPanel);
  await expect.poll(() => testIdText('external-target-status')).toContain('已关联本地文件夹「合成A」');
  expect(await testIdText('external-backup-status')).toBe(confirmedA);
  expect(await page.evaluate(() => window.healthFixture.readFolder('合成A'))).toBe(contentA);

  // Switch to fresh empty folder C: fail once, verify A is preserved, then retry and confirm C succeeds while A stays untouched.
  await page.evaluate(() => {
    sessionStorage.pickedFolder = '合成C';
    window.failWrite = true;
  });
  await button('更换文件夹', folderPanel);
  await expect.poll(() => page.evaluate(sel => document.querySelector(sel + ' [role=alert]')?.textContent ?? '', folderPanel)).toBeTruthy();
  expect(await testIdText('external-backup-status')).toBe(confirmedA);
  expect(await testIdText('external-target-status')).toContain('文件夹写入失败「合成C」');

  await button('重新读取', folderPanel);
  await expect.poll(() => testIdText('external-target-status'), { timeout: 10000 }).toContain('已关联本地文件夹「合成C」');
  await expect.poll(() => testIdText('external-backup-status')).toContain('合成C');
  expect(JSON.parse(await page.evaluate(() => window.healthFixture.readFolder('合成C'))).app).toBe('paulnote');
  expect(await page.evaluate(() => window.healthFixture.readFolder('合成A'))).toBe(contentA);
}, 30000);
