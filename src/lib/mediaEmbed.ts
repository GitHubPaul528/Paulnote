export type MediaProvider = 'bilibili' | 'youtube' | 'netease' | 'direct';
export type EmbedMediaKind = 'audio' | 'video';

export interface MediaEmbed {
  provider: MediaProvider;
  mediaKind: EmbedMediaKind;
  /** Player or direct file URL safe to put in an iframe / media element. */
  embedUrl: string;
  /** Sanitized http(s) page the user pasted, safe to open in a new tab. */
  sourceUrl: string;
}

const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a']);
const VIDEO_EXT = new Set(['mp4', 'webm']);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const BVID = /^BV[0-9A-Za-z]{10}$/;
const SONG_ID = /^\d{1,20}$/;
const BARE_MIME = /^[\w.+-]+\/[\w.+-]+$/;

const LOCAL_EXT: Record<string, { mediaKind: EmbedMediaKind; mimeType: string }> = {
  mp3: { mediaKind: 'audio', mimeType: 'audio/mpeg' },
  wav: { mediaKind: 'audio', mimeType: 'audio/wav' },
  ogg: { mediaKind: 'audio', mimeType: 'audio/ogg' },
  m4a: { mediaKind: 'audio', mimeType: 'audio/mp4' },
  mp4: { mediaKind: 'video', mimeType: 'video/mp4' },
  webm: { mediaKind: 'video', mimeType: 'video/webm' },
  mov: { mediaKind: 'video', mimeType: 'video/quicktime' },
  m4v: { mediaKind: 'video', mimeType: 'video/mp4' },
  ogv: { mediaKind: 'video', mimeType: 'video/ogg' },
};

function hostIs(url: URL, domain: string) {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return host === domain || host.endsWith('.' + domain);
}

function httpUrl(raw: string): URL | null {
  const input = raw.trim();
  if (!input || input.length > 2048 || /[\u0000-\u001f\s]/.test(input) || input.startsWith('//')) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : 'https://' + input;
  let url: URL;
  try { url = new URL(withScheme); }
  catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || !url.hostname) return null;
  return url;
}

function bilibili(url: URL): MediaEmbed | null {
  if (!hostIs(url, 'bilibili.com')) return null;
  const fromPath = /\/video\/(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/.exec(url.pathname)?.[1];
  const fromQuery = url.searchParams.get('bvid') ?? '';
  const host = url.hostname.toLowerCase();
  const bvid = fromPath ?? (host === 'player.bilibili.com' && BVID.test(fromQuery) ? fromQuery : '');
  if (!bvid) return null;
  return {
    provider: 'bilibili',
    mediaKind: 'video',
    embedUrl: 'https://player.bilibili.com/player.html?bvid=' + bvid + '&autoplay=0',
    sourceUrl: url.href,
  };
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const parts = url.pathname.split('/').filter(Boolean);
    return parts.length === 1 && YOUTUBE_ID.test(parts[0]) ? parts[0] : null;
  }
  if (!hostIs(url, 'youtube.com')) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'watch') {
    const id = url.searchParams.get('v') ?? '';
    return YOUTUBE_ID.test(id) ? id : null;
  }
  if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'v') && parts.length === 2 && YOUTUBE_ID.test(parts[1])) {
    return parts[1];
  }
  return null;
}

function youtube(url: URL): MediaEmbed | null {
  const id = youtubeId(url);
  if (!id) return null;
  return {
    provider: 'youtube',
    mediaKind: 'video',
    embedUrl: 'https://www.youtube.com/embed/' + id,
    sourceUrl: url.href,
  };
}

function netease(url: URL): MediaEmbed | null {
  if (!hostIs(url, 'music.163.com')) return null;
  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  const split = hash.indexOf('?');
  const hashPath = split >= 0 ? hash.slice(0, split) : hash;
  const hashQuery = split >= 0 ? hash.slice(split + 1) : '';
  const path = hashPath.startsWith('/') ? hashPath : url.pathname;
  if (!/\/song(?:\/|$)/.test(path)) return null;
  const pathId = /\/song\/(\d{1,20})(?![0-9])/.exec(path)?.[1];
  const queryId = new URLSearchParams(hashQuery).get('id') ?? url.searchParams.get('id') ?? '';
  const id = pathId ?? queryId;
  if (!SONG_ID.test(id)) return null;
  return {
    provider: 'netease',
    mediaKind: 'audio',
    embedUrl: 'https://music.163.com/outchain/player?type=2&id=' + id + '&auto=0&height=66',
    sourceUrl: url.href,
  };
}

function direct(url: URL): MediaEmbed | null {
  const file = url.pathname.split('/').pop() ?? '';
  const ext = file.includes('.') ? file.slice(file.lastIndexOf('.') + 1).toLowerCase() : '';
  const mediaKind = AUDIO_EXT.has(ext) ? 'audio' : VIDEO_EXT.has(ext) ? 'video' : null;
  if (!mediaKind) return null;
  return { provider: 'direct', mediaKind, embedUrl: url.href, sourceUrl: url.href };
}

export function resolveMediaEmbed(rawUrl: string): MediaEmbed | null {
  const url = httpUrl(rawUrl);
  if (!url) return null;
  return bilibili(url) ?? youtube(url) ?? netease(url) ?? direct(url);
}

export function suggestedMediaTitle(embed: MediaEmbed): string {
  if (embed.provider === 'bilibili') return '哔哩哔哩视频';
  if (embed.provider === 'youtube') return 'YouTube 视频';
  if (embed.provider === 'netease') return '网易云音乐';
  const file = embed.sourceUrl.split(/[?#]/)[0]?.split('/').pop() ?? '';
  let decoded = file;
  try { decoded = decodeURIComponent(file); }
  catch { /* Keep the raw path segment when it is not valid percent-encoding. */ }
  const stem = decoded.replace(/\.[^.]+$/, '').trim();
  return stem || (embed.mediaKind === 'video' ? '视频' : '音频');
}

/** Classify a local audio/video file. Strips MIME parameters so backup export stays valid. */
export function classifyLocalMedia(fileName: string, mimeType: string): { mediaKind: EmbedMediaKind; mimeType: string } | null {
  const bare = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (BARE_MIME.test(bare) && bare.startsWith('audio/')) return { mediaKind: 'audio', mimeType: bare };
  if (BARE_MIME.test(bare) && bare.startsWith('video/')) return { mediaKind: 'video', mimeType: bare };
  const ext = fileName.split(/[/\\]/).pop()?.split('.').pop()?.toLowerCase() ?? '';
  return LOCAL_EXT[ext] ?? null;
}
