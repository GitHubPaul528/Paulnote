import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import manifest from '../../public/manifest.webmanifest?raw';
import sw from '../../public/sw.js?raw';
import bannerSource from '../../src/components/chrome/PwaUpdateBanner.tsx?raw';
import { PwaUpdateBanner } from '../../src/components/chrome/PwaUpdateBanner';
import pwaSource from '../../src/lib/pwa.ts?raw';
import {
  applyUpdate,
  dismissUpdate,
  showUpdate,
  publishWaitingUpdate,
  resetPwaUpdateState,
  resolveSwUrl,
  shouldOfferPwaUpdate,
  shouldShowLandingPage,
} from '../../src/lib/pwa';
import { LandingPage } from '../../src/components/landing/LandingPage';

beforeEach(() => { resetPwaUpdateState(); });
afterEach(() => { vi.unstubAllGlobals(); });

it('resolves the service worker beside a root or subpath document', () => {
  expect(resolveSwUrl('https://paulnote.yisa.art/')).toBe('https://paulnote.yisa.art/sw.js');
  expect(resolveSwUrl('https://user.github.io/Paulnote/')).toBe('https://user.github.io/Paulnote/sw.js');
});

it('ships a scope-relative manifest for root and subpath installs', () => {
  expect(JSON.parse(manifest)).toMatchObject({
    id: './',
    name: 'Paulnote',
    short_name: 'Paulnote',
    description: '本地存储、支持离线的无限画布与看板笔记',
    start_url: './',
    scope: './',
    display: 'standalone',
    icons: [
      { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: './icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  });
});

it('caches from the service worker scope and skips waiting only on request', () => {
  expect(sw).toContain("const CACHE = 'paulnote-static-v23'");
  expect(sw).toContain('长按 Backspace');
  expect(sw).toContain('先选中看板');
  expect(sw).toContain('分栏标题上下留白');
  expect(sw).not.toMatch(/paulnote-static-v1\b/);
  expect(sw).toContain('self.registration.scope');
  expect(sw).toContain('paulnote-static-');
  expect(sw).toContain("event.data?.type === 'SKIP_WAITING'");
  expect(sw).toContain('self.skipWaiting()');
  expect(sw).toContain('./assets/');
  expect(sw).toContain('/assets/');
});

it('offers an update only after a controlled page has a waiting worker', () => {
  expect(shouldOfferPwaUpdate('installed', true)).toBe(true);
  expect(shouldOfferPwaUpdate('installed', false)).toBe(false);
  expect(shouldOfferPwaUpdate('installing', true)).toBe(false);
  expect(shouldOfferPwaUpdate('activated', true)).toBe(false);
  const worker = { postMessage: vi.fn() };
  expect(publishWaitingUpdate(worker, 'installing', true)).toBe(false);
  expect(renderToStaticMarkup(createElement(PwaUpdateBanner))).toBe('');
  expect(publishWaitingUpdate(worker, 'installed', true)).toBe(true);
  const html = renderToStaticMarkup(createElement(PwaUpdateBanner));
  expect(html).toContain('发现新版本');
  expect(html).toContain('立即更新');
  expect(html).toContain('role="status"');
  expect(html).toContain('<dialog');
  expect(html).toContain('暂不更新');
  expect(html).toContain('本次更新');
  dismissUpdate();
  publishWaitingUpdate(worker, 'installed', true);
  expect(renderToStaticMarkup(createElement(PwaUpdateBanner))).toBe('');
  showUpdate();
  expect(renderToStaticMarkup(createElement(PwaUpdateBanner))).toContain('立即更新');
  dismissUpdate();
  publishWaitingUpdate({ postMessage: vi.fn() }, 'installed', true);
  expect(renderToStaticMarkup(createElement(PwaUpdateBanner))).toContain('发现新版本');
});

it('posts SKIP_WAITING and reloads once when the controller changes', () => {
  const postMessage = vi.fn();
  const reload = vi.fn();
  const listeners: Array<() => void> = [];
  publishWaitingUpdate({ postMessage }, 'installed', true);
  vi.stubGlobal('navigator', {
    serviceWorker: {
      controller: {},
      addEventListener: (_type: string, listener: () => void) => { listeners.push(listener); },
    },
  });
  vi.stubGlobal('window', { location: { reload } });
  applyUpdate();
  applyUpdate();
  expect(postMessage).toHaveBeenCalledTimes(1);
  expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  expect(listeners).toHaveLength(1);
  listeners[0]?.();
  listeners[0]?.();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('keeps the update banner free of transition-all, hex colors, and localStorage', () => {
  expect(bannerSource).not.toContain('transition-all');
  expect(bannerSource).not.toContain('localStorage');
  expect(bannerSource).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  expect(pwaSource).not.toContain('localStorage');
  expect(pwaSource).toContain('usePwaInstall');
  expect(pwaSource).toContain('usePwaUpdate');
  expect(pwaSource).toContain("new URL('sw.js', document.baseURI)");
});

it('shows the install landing page in production browser tabs and opens the workspace in standalone desktop mode', () => {
  expect(shouldShowLandingPage(true, 'paulnote.yisa.art', '', false)).toBe(true);
  expect(shouldShowLandingPage(true, 'paulnote.yisa.art', '', true)).toBe(false);
  expect(shouldShowLandingPage(true, '127.0.0.1', '', false)).toBe(false);
  expect(shouldShowLandingPage(false, 'paulnote.yisa.art', '', false)).toBe(false);
  expect(shouldShowLandingPage(false, '127.0.0.1', '?landing=1', false)).toBe(true);
  const html = renderToStaticMarkup(createElement(LandingPage));
  expect(html).toContain('安装桌面应用');
  expect(html).toContain('./hero.svg');
  expect(sw).toContain("'hero.svg'");
  expect(html).toContain('无限点阵画布');
  expect(html).toContain('模板库与快捷布局');
  expect(html).toContain('更新日志');
  expect(html).toContain('v0.6.6');
  expect(html).toContain('v0.6.5');
  expect(html).toContain('v0.6.4');
  expect(html).toContain('v0.1.0');
  expect(html).toContain('完成缓存后');
  expect(html).toContain('清除网站数据前');
  expect(html).toContain('可能连接对应网站');
  expect(html).not.toMatch(/一键迁移|仅需 3 秒|100% 本地离线|末班车之后|分镜看板/);
});
