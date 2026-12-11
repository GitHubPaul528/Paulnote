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
  expect(resolveSwUrl('https://paulnote.pages.dev/')).toBe('https://paulnote.pages.dev/sw.js');
  expect(resolveSwUrl('https://user.github.io/Paulnote/')).toBe('https://user.github.io/Paulnote/sw.js');
});

it('ships a scope-relative manifest for root and subpath installs', () => {
  expect(JSON.parse(manifest)).toMatchObject({
    id: './',
    name: 'Paulnote',
    short_name: 'Paulnote',
    description: '纯本地自由画布白板笔记',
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
  expect(sw).toContain("const CACHE = 'paulnote-static-v2'");
  expect(sw).not.toContain('paulnote-static-v1');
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
  expect(html).toContain('立即刷新');
  expect(html).toContain('稍后');
  expect(html).toContain('role="status"');
  expect(html).toContain('fixed');
  expect(html).toContain('bottom-4');
  expect(html).toContain('right-4');
  expect(html).toContain('z-50');
  dismissUpdate();
  expect(renderToStaticMarkup(createElement(PwaUpdateBanner))).toBe('');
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
  expect(postMessage).toHaveBeenCalledTimes(2);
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
  expect(shouldShowLandingPage(true, 'paulnote.gggggwei.workers.dev', '', false)).toBe(true);
  expect(shouldShowLandingPage(true, 'paulnote.gggggwei.workers.dev', '', true)).toBe(false);
  expect(shouldShowLandingPage(true, '127.0.0.1', '', false)).toBe(false);
  expect(shouldShowLandingPage(false, 'paulnote.gggggwei.workers.dev', '', false)).toBe(false);
  expect(shouldShowLandingPage(false, '127.0.0.1', '?landing=1', false)).toBe(true);
  const html = renderToStaticMarkup(createElement(LandingPage));
  expect(html).toContain('安装桌面应用');
  expect(html).toContain('./hero.svg');
});
