const CACHE = 'paulnote-static-v21';
// Refresh these highlights alongside the cache revision on every release.
const RELEASE_NOTES = [
  '从卡片的「连接箭头」拖到空白处，选择类型即可新建并连接。撤销一次可同时移除新卡和连线。',
  '拖动端点时沿卡片边缘按格吸附，工具栏会让开。移动卡片后，手动调过的端点也会自动换边。',
  '画布和导出的 PNG 中，连线从卡片下方经过，避免遮住正文。',
  '从模板库新建看板时，入口会避开已有卡片和分栏。分栏内外的看板图标现在一样大。',
];
const PUBLIC_FILES = ['manifest.webmanifest', 'hero.jpg', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

function scopeUrl() {
  return new URL(self.registration.scope);
}

function underScope(relative) {
  return new URL(relative, scopeUrl());
}

function shellUrl() {
  return scopeUrl().href;
}

function isShellPath(pathname) {
  const base = scopeUrl().pathname;
  return pathname === base || pathname === `${base}index.html`;
}

function isBundledAsset(pathname) {
  const base = scopeUrl().pathname;
  return pathname.startsWith(`${base}assets/`) || pathname.startsWith('/assets/');
}

function isPublicFile(pathname) {
  return PUBLIC_FILES.some(file => underScope(file).pathname === pathname);
}

async function staticAsset(cache, request) {
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (!response.ok || response.redirected || response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Static asset unavailable');
  }
  await cache.put(request, response.clone());
  return response;
}

function bundleUrls(html, baseHref) {
  const urls = [];
  for (const match of html.matchAll(/(?:src|href)=["']([^"'?#]+)["']/g)) {
    const raw = match[1];
    if (!(raw.startsWith('./assets/') || raw.startsWith('assets/') || raw.includes('/assets/'))) continue;
    const absolute = new URL(raw, baseHref);
    if (absolute.origin === self.location.origin) urls.push(absolute.href);
  }
  return [...new Set(urls)];
}

async function saveShell(cache, response) {
  if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html')) return false;
  const html = await response.clone().text();
  const urls = bundleUrls(html, response.url || shellUrl());
  if (!urls.some(url => url.endsWith('.js')) || html.includes('/@vite/client')) return false;
  await Promise.all(urls.map(url => staticAsset(cache, url)));
  await cache.put(shellUrl(), response.clone());
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PUBLIC_FILES.map(file => underScope(file).href));
    if (!await saveShell(cache, await fetch(shellUrl(), { cache: 'reload' }))) throw new Error('Missing production shell');
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('paulnote-static-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'GET_RELEASE_NOTES') {
    event.ports[0]?.postMessage({ notes: RELEASE_NOTES });
  }
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

async function navigate(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.status >= 500) return await cache.match(shellUrl()) ?? response;
    await saveShell(cache, response);
    return response;
  } catch (error) {
    const cached = await cache.match(shellUrl());
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return;
  const inScope = url.href.startsWith(shellUrl()) || isBundledAsset(url.pathname) || isPublicFile(url.pathname);
  if (!inScope) return;
  if (request.mode === 'navigate' && isShellPath(url.pathname)) {
    event.respondWith(navigate(request));
  } else if (isBundledAsset(url.pathname) || isPublicFile(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => staticAsset(cache, request)));
  }
});
