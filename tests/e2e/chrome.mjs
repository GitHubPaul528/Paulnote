// A fresh local Chrome profile keeps the test origin, downloads and IndexedDB isolated.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

export async function openChrome() {
  const executable = process.env.CHROME_BIN || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
  ].find(path => existsSync(path));
  if (!executable) throw new Error('Set CHROME_BIN to a local Chrome or Chromium executable.');
  const profile = await mkdtemp(join(tmpdir(), 'paulnote-e2e-'));
  const proc = spawn(executable, ['--headless', '--remote-debugging-pipe', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--no-first-run', '--no-default-browser-check',
    '--window-size=1440,980', '--user-data-dir=' + profile, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map();
  let id = 0, buffer = '';
  const exited = once(proc, 'exit');
  proc.once('exit', (code, signal) => {
    for (const request of pending.values()) request.reject(new Error('Chrome exited: ' + (code ?? signal)));
    pending.clear();
  });
  proc.stdio[4].setEncoding('utf8').on('data', data => {
    buffer += data;
    let boundary;
    while ((boundary = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 1);
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      pending.set(key, { resolve, reject });
      proc.stdio[3].write(JSON.stringify({ id: key, method, params, sessionId }) + '\0');
    });
  }
  return {
    profile, send,
    async page(url) {
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const command = (method, params) => send(method, params, sessionId);
      await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });
      await command('Page.navigate', { url });
      async function evaluate(fn, ...args) {
        const expression = typeof fn === 'string' ? fn : '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
        const response = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
        return response.result.value;
      }
      return { command, evaluate, browserContextId, close: () => send('Target.disposeBrowserContext', { browserContextId }) };
    },
    async close() {
      if (proc.exitCode === null && proc.signalCode === null) await send('Browser.close').catch(() => proc.kill());
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 4 });
    },
  };
}
