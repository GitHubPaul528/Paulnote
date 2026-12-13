import { expect, it } from 'vitest';
import { createServer } from 'vite';
import { openChrome } from './chrome.mjs';

it('defers updates while editing, shows incoming notes and reopens from the toolbar', async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  let chrome;
  try {
    await server.listen();
    chrome = await openChrome();
    const { evaluate, command } = await chrome.page(server.resolvedUrls.local[0]);
    await expect.poll(() => evaluate('!!document.querySelector("header")'), { timeout: 12000 }).toBe(true);
    await evaluate("import('/src/lib/pwa.ts').then(pwa => { window.pwa = pwa; })");
    await evaluate(() => {
      const pwa = window.pwa;
      const input = document.createElement('textarea');
      document.body.append(input);
      input.focus();
      window.workerMessages = [];
      pwa.publishWaitingUpdate({ postMessage(msg, ports) {
        window.workerMessages.push(msg.type);
        if (ports) ports[0].postMessage({ notes: ['测试更新说明'] });
      } }, 'installed', true);
    });
    const dialog = 'dialog[aria-label="发现新版本"]';
    await expect.poll(() => evaluate('!!document.querySelector("[aria-label=查看更新内容]")')).toBe(true);
    expect(await evaluate(sel => !!document.querySelector(sel), dialog)).toBe(false);
    await evaluate('document.activeElement.blur()');
    await expect.poll(() => evaluate(sel => document.querySelector(sel)?.innerText, dialog)).toContain('测试更新说明');
    await evaluate(() => [...document.querySelectorAll('dialog button')].find(b => b.innerText === '暂不更新').click());
    await expect.poll(() => evaluate(sel => !!document.querySelector(sel), dialog)).toBe(false);
    await command('Emulation.setDeviceMetricsOverride', { width: 360, height: 480, deviceScaleFactor: 1, mobile: false });
    expect(await evaluate(() => {
      const button = document.querySelector('[aria-label=查看更新内容]');
      const r = button.getBoundingClientRect();
      button.click();
      return r.left >= 0 && r.right <= innerWidth;
    })).toBe(true);
    await expect.poll(() => evaluate(sel => document.querySelector(sel)?.innerText, dialog)).toContain('测试更新说明');
    expect(await evaluate('window.workerMessages')).toEqual(['GET_RELEASE_NOTES']);
    await evaluate(() => [...document.querySelectorAll('dialog button')].find(b => b.innerText === '立即更新').click());
    expect(await evaluate('window.workerMessages')).toEqual(['GET_RELEASE_NOTES', 'SKIP_WAITING']);
  } finally {
    await chrome?.close();
    await server.close();
  }
}, 30000);
