import { mediaLabel, type MediaEmbed } from './mediaEmbed';

function clean(text: string) {
  return text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

export function sharedTitle(raw: string) {
  const markdown = /^\[([^\]\n]*)\]\(https?:\/\/[^\s]+\)$/i.exec(raw.trim());
  if (markdown) return /^https?:\/\//i.test(markdown[1].trim()) ? '' : clean(markdown[1]);
  const link = /https?:\/\//i.exec(raw);
  if (!link) return '';
  const prefix = clean(raw.slice(0, link.index));
  if (/发布了.*小红书笔记|复制.*小红书.*查看/.test(prefix)) return '';
  const bracket = /【([^】]+)】$/.exec(prefix) ?? /《([^》]+)》/.exec(prefix);
  if (bracket && !bracket[1].endsWith('的作品')) return clean(bracket[1]);
  const text = prefix.replace(/^.*?打开抖音[，,]?看看【[^】]*】/, '').replace(/(?:[-_ ]+(?:YouTube|Spotify|哔哩哔哩|bilibili|小红书)|[：:])$/i, '').trim();
  if (/^(?:分享|复制|打开|点击|快来|看看|我在|来自|https?:)|抖音|复制链接|^\d+[.。]/.test(text)) return '';
  return text;
}

// Build public URLs from the validated player IDs only. Never forward a pasted
// tracking query, private link token, board address or user-entered notes.
function endpoint(embed: MediaEmbed) {
  if (embed.provider === 'direct') return;
  if (embed.provider === 'external') return pageURL(embed);
  const player = new URL(embed.embedUrl);
  const id = player.pathname.split('/').pop();
  const oembed = (base: string, url: string) => base + '?url=' + encodeURIComponent(url) + '&format=json';
  switch (embed.provider) {
    case 'youtube':
      if (id === 'videoseries') return 'https://www.youtube.com/playlist?list=' + player.searchParams.get('list');
      return oembed('https://www.youtube.com/oembed', 'https://www.youtube.com/watch?v=' + id);
    case 'spotify':
      return 'https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com' + player.pathname.slice('/embed'.length));
    case 'vimeo':
      if (!player.search) return oembed('https://vimeo.com/api/oembed.json', 'https://vimeo.com/' + id);
      break;
    case 'soundcloud':
      return oembed('https://soundcloud.com/oembed', player.searchParams.get('url')!);
    case 'tiktok': {
      const path = new URL(embed.sourceUrl).pathname;
      if (/^\/@[\w.-]+\/video\/\d+\/?$/.test(path)) return oembed('https://www.tiktok.com/oembed', 'https://www.tiktok.com' + path);
      break;
    }
    case 'apple':
    case 'podcasts': {
      const code = player.searchParams.get('i') || /\/(?:id)?(\d+)\/?$/.exec(player.pathname)?.[1];
      if (code) return 'https://itunes.apple.com/lookup?id=' + code + '&country=' + player.pathname.split('/')[1];
      break;
    }
    case 'deezer':
      return 'https://api.deezer.com/' + player.pathname.split('/').slice(-2).join('/');
    case 'mixcloud':
      return 'https://api.mixcloud.com' + player.searchParams.get('feed');
    case 'dailymotion':
      return 'https://www.dailymotion.com/services/oembed?format=json&url=' +
        encodeURIComponent('https://www.dailymotion.com/video/' + player.searchParams.get('video'));
    case 'netease': {
      const type = ['playlist', 'album', 'song'][Number(player.searchParams.get('type'))];
      return 'https://music.163.com/' + type + '?id=' + player.searchParams.get('id');
    }
    case 'douyin':
      return 'https://www.douyin.com/video/' + player.searchParams.get('vid');
    case 'qqvideo':
      return 'https://v.qq.com/x/page/' + player.searchParams.get('vid') + '.html';
    case 'qqmusic':
      return 'https://y.qq.com/n/ryqq/songDetail/' + player.searchParams.get('songid');
    case 'bilibili': {
      const key = player.searchParams.has('bvid') ? 'bvid' : 'aid';
      return 'https://api.bilibili.com/x/web-interface/view?' + key + '=' + player.searchParams.get(key);
    }
  }
  return pageURL(embed);
}

// Only called for the recognized platform links returned by resolveMediaLink.
// Strip all non-content query parameters and don't follow redirects off-site.
function pageURL(embed: MediaEmbed) {
  const source = new URL(embed.sourceUrl);
  if (source.port || source.username || source.password) return;
  const page = new URL('https://' + source.hostname);
  page.pathname = source.pathname;
  for (const key of ['id', 'vid', 'songmid', 'v', 'list', 'i']) {
    const value = source.searchParams.get(key);
    if (value && /^[\w-]{1,80}$/.test(value)) page.searchParams.set(key, value);
  }
  return page.href;
}

function inertFragment(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

export function clipboardTitle(html: string, url: string) {
  if (!html || html.length > 128_000) return '';
  const link = inertFragment(html).querySelector<HTMLAnchorElement>('a[href]');
  if (!link || link.href !== url || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return '';
  const title = clean(link.textContent || '');
  return /^https?:\/\//i.test(title) || title === new URL(url).hostname ? '' : title;
}

// Only read the beginning of an HTML response. Templates never execute the
// platform's scripts or load linked resources.
async function pageTitle(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let head = '';
  try {
    while (head.length < 96_000 && !/<\/head\s*>/i.test(head)) {
      const { value, done } = await reader.read();
      if (done) break;
      head += decoder.decode(value.subarray(0, 96_000 - head.length), { stream: true });
    }
  } finally { void reader.cancel().catch(() => {}); }
  const content = inertFragment(head);
  return content.querySelector('meta[property="og:title"]')?.getAttribute('content')
    || content.querySelector('meta[name="twitter:title"]')?.getAttribute('content')
    || content.querySelector('title')?.textContent || '';
}

function usefulTitle(embed: MediaEmbed, value: unknown) {
  if (typeof value !== 'string') return '';
  const title = clean(value);
  if (!title || title === mediaLabel(embed) || title === embed.externalName ||
    /^(?:登录|请登录|安全验证|访问验证|验证码|404|403|captcha|error|access denied|just a moment|sign in|log in)/i.test(title)) return '';
  return title;
}

export async function lookupMediaTitle(embed: MediaEmbed): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return '';
  const url = endpoint(embed);
  if (!url) return '';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const response = await fetch(url, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) return '';
    if (response.headers.get('content-type')?.includes('text/html')) return usefulTitle(embed, await pageTitle(response));
    const json = await response.json();
    const apple = json?.results?.[0];
    return usefulTitle(embed, json?.title ?? json?.data?.title ?? apple?.trackName ?? apple?.collectionName ?? json?.name);
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}
