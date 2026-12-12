const names = {
  bilibili: '哔哩哔哩', youtube: 'YouTube', netease: '网易云音乐', qqvideo: '腾讯视频',
  youku: '优酷', douyin: '抖音', acfun: 'AcFun', ixigua: '西瓜视频', qqmusic: 'QQ 音乐',
  ximalaya: '喜马拉雅', spotify: 'Spotify', soundcloud: 'SoundCloud', apple: 'Apple Music',
  podcasts: 'Apple 播客', vimeo: 'Vimeo', tiktok: 'TikTok', dailymotion: 'Dailymotion',
  mixcloud: 'Mixcloud', deezer: 'Deezer',
};
export type MediaProvider = keyof typeof names | 'direct' | 'external';
export type EmbedMediaKind = 'audio' | 'video';

export interface MediaEmbed {
  provider: MediaProvider;
  height?: number;
  portrait?: boolean;
  externalName?: string;
  mediaKind: EmbedMediaKind;
  /** Player or direct file URL safe to put in an iframe / media element. */
  embedUrl: string;
  /** Sanitized http(s) page the user pasted, safe to open in a new tab. */
  sourceUrl: string;
}

const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'oga']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const BVID = /^BV[0-9A-Za-z]{10}$/;
const NUMERIC_ID = /^\d{1,20}$/;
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
  const aid = /^\/video\/av(\d{1,20})\/?$/.exec(url.pathname)?.[1] ?? (host === 'player.bilibili.com' ? url.searchParams.get('aid') : '');
  if (!bvid && !NUMERIC_ID.test(aid ?? '')) return null;
  const page = url.searchParams.get('p') || url.searchParams.get('page') || '';
  return {
    provider: 'bilibili',
    mediaKind: 'video',
    embedUrl: 'https://player.bilibili.com/player.html?' + (bvid ? 'bvid=' + bvid : 'aid=' + aid)
      + (/^[1-9]\d{0,3}$/.test(page) && page !== '1' ? '&page=' + page : '') + '&autoplay=0',
    sourceUrl: url.href,
  };
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const parts = url.pathname.split('/').filter(Boolean);
    return parts.length === 1 && YOUTUBE_ID.test(parts[0]) ? parts[0] : null;
  }
  if (!hostIs(url, 'youtube.com') && !hostIs(url, 'youtube-nocookie.com')) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 'watch') {
    const id = url.searchParams.get('v') ?? '';
    return YOUTUBE_ID.test(id) ? id : null;
  }
  if ((parts[0] === 'live' || parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'v') && parts.length === 2 && YOUTUBE_ID.test(parts[1])) {
    return parts[1];
  }
  return null;
}

function youtube(url: URL): MediaEmbed | null {
  const id = youtubeId(url);
  if (!id) {
    const list = url.searchParams.get('list') ?? '';
    if (!hostIs(url, 'youtube.com') || url.pathname !== '/playlist' || !/^[\w-]{10,80}$/.test(list)) return null;
    return { provider: 'youtube', mediaKind: 'video', sourceUrl: url.href, embedUrl: 'https://www.youtube.com/embed/videoseries?list=' + list };
  }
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
  const match = /\/(song|playlist|album)(?:\/(\d{1,20}))?\/?$/.exec(path);
  if (!match) return null;
  const type = match[1] === 'song' ? 2 : match[1] === 'album' ? 1 : 0;
  const pathId = match[2];
  const queryId = new URLSearchParams(hashQuery).get('id') ?? url.searchParams.get('id') ?? '';
  const id = pathId ?? queryId;
  if (!NUMERIC_ID.test(id)) return null;
  return {
    provider: 'netease',
    mediaKind: 'audio',
    embedUrl: 'https://music.163.com/outchain/player?type=' + type + '&id=' + id + '&auto=0&height=' + (type === 2 ? 66 : 430),
    height: type === 2 ? 66 : 450,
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

// Only construct players on known hosts. Never put a pasted web page in an iframe.
function platform(url: URL): MediaEmbed | null {
  const path = url.pathname;
  const param = (name: string) => url.searchParams.get(name) ?? '';
  const video = (provider: keyof typeof names, embedUrl: string, portrait = false): MediaEmbed =>
    ({ provider, mediaKind: 'video', sourceUrl: url.href, embedUrl, portrait });
  const audio = (provider: keyof typeof names, embedUrl: string, height: number): MediaEmbed =>
    ({ provider, mediaKind: 'audio', sourceUrl: url.href, embedUrl, height });

  if (hostIs(url, 'v.qq.com')) {
    const id = param('vid') || /^\/(?:x\/(?:page|cover\/[^/]+)|cover\/[^/]+)\/(\w+)\.html/.exec(path)?.[1] || '';
    if (/^[a-zA-Z0-9]{11}$/.test(id)) return video('qqvideo', 'https://v.qq.com/txp/iframe/player.html?vid=' + id);
  }
  if (hostIs(url, 'youku.com')) {
    const id = /^\/(?:v_show\/id_|embed\/)([\w-]{6,64}={0,2})(?:\.html|\/|$)/.exec(path)?.[1];
    if (id) return video('youku', 'https://player.youku.com/embed/' + id);
  }
  if (hostIs(url, 'douyin.com') || hostIs(url, 'iesdouyin.com')) {
    const id = /^\/(?:share\/)?video\/(\d+)\/?$/.exec(path)?.[1] || param('modal_id');
    if (/^\d{15,20}$/.test(id)) return video('douyin', 'https://open.douyin.com/player/video?vid=' + id + '&autoplay=0', true);
  }
  if (hostIs(url, 'ixigua.com')) {
    const id = /^\/(?:iframe\/)?(\d{15,20})\/?$/.exec(path)?.[1];
    if (id) return video('ixigua', 'https://www.ixigua.com/iframe/' + id + '?autoplay=0');
  }
  if (hostIs(url, 'acfun.cn')) {
    const id = /^\/(?:v|player)\/(ac\d{1,15})\/?$/.exec(path)?.[1];
    if (id) return video('acfun', 'https://www.acfun.cn/player/' + id);
  }
  if (hostIs(url, 'y.qq.com')) {
    const id = /^\/n\/ryqq\/songDetail\/(\d+)\/?$/i.exec(path)?.[1] || param('songid');
    if (NUMERIC_ID.test(id)) return audio('qqmusic', 'https://i.y.qq.com/n2/m/outchain/player/index.html?songid=' + id + '&songtype=0', 66);
  }
  if (hostIs(url, 'ximalaya.com')) {
    const id = /^\/album\/(\d{1,20})\/?$/.exec(path)?.[1];
    if (id) return audio('ximalaya', 'https://www.ximalaya.com/thirdparty/player/album/player.html?id=' + id + '&type=red', 300);
  }
  if (hostIs(url, 'tiktok.com')) {
    const id = /^\/(?:@[^/]+\/video|player\/v1|embed\/v2)\/(\d{15,20})\/?$/.exec(path)?.[1];
    if (id) return video('tiktok', 'https://www.tiktok.com/player/v1/' + id, true);
  }
  if (hostIs(url, 'vimeo.com')) {
    const match = /^\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{1,15})(?:\/([a-f\d]{10}))?\/?$/i.exec(path);
    const hash = match?.[2] || param('h');
    if (match) return video('vimeo', 'https://player.vimeo.com/video/' + match[1] + (/^[a-f\d]{10}$/i.test(hash) ? '?h=' + hash : ''));
  }
  if (url.hostname === 'geo.dailymotion.com') {
    const player = /^\/player\/([a-z0-9]+)\.html$/i.exec(path)?.[1];
    const id = param('video');
    if (player && /^[a-z0-9]+$/i.test(id)) return video('dailymotion', 'https://geo.dailymotion.com/player/' + player + '.html?video=' + id);
  }
  if (hostIs(url, 'deezer.com')) {
    const match = /^\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d{1,20})\/?$/.exec(path);
    if (match) return audio('deezer', 'https://widget.deezer.com/widget/dark/' + match[1] + '/' + match[2], match[1] === 'track' ? 300 : 380);
  }
  if (hostIs(url, 'open.spotify.com')) {
    const match = /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|episode|album|show|playlist|artist)\/([a-zA-Z0-9]{22})\/?$/.exec(path);
    if (match) return audio('spotify', 'https://open.spotify.com/embed/' + match[1] + '/' + match[2],
      ['track', 'episode'].includes(match[1]) ? 152 : 352);
  }
  if (hostIs(url, 'music.apple.com') || hostIs(url, 'podcasts.apple.com')) {
    const podcast = hostIs(url, 'podcasts.apple.com');
    const id = param('i');
    if (/^\/[a-z]{2}\/(?:album|song|playlist|podcast)\/(?:[^/]+\/)?(?:id)?(?:\d+|pl\.[\w-]+)\/?$/i.test(path)) {
      const base = podcast ? 'https://embed.podcasts.apple.com' : 'https://embed.music.apple.com';
      const single = NUMERIC_ID.test(id);
      return audio(podcast ? 'podcasts' : 'apple', base + path + (single ? '?i=' + id : ''),
        single || path.includes('/song/') ? 175 : 450);
    }
  }
  if (['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(url.hostname)
    && /^\/[\w-]+\/(?:sets\/)?[\w-]+\/?$/.test(path) && !/^\/(?:discover|search|you|stations)\//.test(path)) {
    return audio('soundcloud', 'https://w.soundcloud.com/player/?url=' + encodeURIComponent('https://soundcloud.com' + path)
      + '&auto_play=false', path.includes('/sets/') ? 350 : 166);
  }
  if (['mixcloud.com', 'www.mixcloud.com'].includes(url.hostname) && /^\/[\w-]+\/[\w-]+\/?$/.test(path)) {
    return audio('mixcloud', 'https://www.mixcloud.com/widget/iframe/?hide_cover=1&feed=' + encodeURIComponent(path), 120);
  }
  return null;
}

const externalSites: Record<EmbedMediaKind, Record<string, string>> = {
  video: {
    'b23.tv': '哔哩哔哩', 'bilibili.com': '哔哩哔哩', 'douyin.com': '抖音', 'iesdouyin.com': '抖音',
    'kuaishou.com': '快手', 'gifshow.com': '快手', 'xiaohongshu.com': '小红书', 'xhslink.com': '小红书',
    'iqiyi.com': '爱奇艺', 'iq.com': '爱奇艺', 'mgtv.com': '芒果 TV', 'youku.com': '优酷', 'v.qq.com': '腾讯视频',
    'weixin.qq.com': '微信', 'weibo.com': '微博', 'weibo.cn': '微博', 'ixigua.com': '西瓜视频',
    'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 'fb.watch': 'Facebook',
    'dailymotion.com': 'Dailymotion', 'dai.ly': 'Dailymotion', 'vimeo.com': 'Vimeo', 'acfun.cn': 'AcFun',
    'twitch.tv': 'Twitch', 'x.com': 'X', 'twitter.com': 'X', 'netflix.com': 'Netflix', 'youtube.com': 'YouTube',
  },
  audio: {
    'y.qq.com': 'QQ 音乐', 'music.163.com': '网易云音乐', '163cn.tv': '网易云音乐', 'kugou.com': '酷狗音乐',
    'deezer.page.link': 'Deezer', 'dzr.page.link': 'Deezer', 'mixcloud.com': 'Mixcloud',
    'kuwo.cn': '酷我音乐', 'xiaoyuzhoufm.com': '小宇宙', 'ximalaya.com': '喜马拉雅', 'lizhi.fm': '荔枝',
    'qingting.fm': '蜻蜓 FM', 'spotify.link': 'Spotify', 'spotify.com': 'Spotify', 'spotify.app.link': 'Spotify',
    'soundcloud.com': 'SoundCloud', 'bandcamp.com': 'Bandcamp', 'music.apple.com': 'Apple Music',
    'podcasts.apple.com': 'Apple 播客', 'music.youtube.com': 'YouTube Music', 'tidal.com': 'TIDAL', 'deezer.com': 'Deezer',
  },
};

// Short links cannot be resolved locally. Keep the original address, not a speculative iframe.
export function resolveMediaLink(raw: string): MediaEmbed | null {
  if (raw.length > 4096 || /^(?:javascript|data|file|blob):/i.test(raw.trim()) || /[<>]/.test(raw)) return null;
  // Markdown copied by browsers and note apps can repeat the URL as the label.
  const input = /^\[[^\]\n]*\]\((https?:\/\/[^\s]+)\)$/i.exec(raw.trim())?.[1] ?? raw.trim();
  const links = input.match(/https?:\/\/[^\s，。！？、【】「」“”《》]+/gi);
  if (links && links.length > 1) return null;
  const url = httpUrl(links && /[\s，。！？、【】「」“”《》]/.test(input) ? links[0] : input);
  if (!url) return null;
  const playable = playerFor(url);
  if (playable) return playable;
  if (url.pathname === '/' && !url.search && !url.hash) return null;
  for (const mediaKind of ['audio', 'video'] as const) {
    for (const [host, name] of Object.entries(externalSites[mediaKind])) {
      if (hostIs(url, host)) return { provider: 'external', externalName: name, sourceUrl: url.href, embedUrl: '', mediaKind };
    }
  }
  return null;
}

export function mediaLabel(embed: MediaEmbed) {
  if (embed.provider === 'external') {
    const article = ['小红书', '微信', '微博', 'Instagram', 'Facebook', 'X'].includes(embed.externalName ?? '');
    return embed.externalName + (article ? ' · 原站查看' : ' · 原站播放');
  }
  if (embed.provider === 'direct') return embed.mediaKind === 'video' ? '视频直链' : '音频直链';
  return names[embed.provider];
}

export function resolveMediaEmbed(rawUrl: string): MediaEmbed | null {
  const url = httpUrl(rawUrl);
  if (!url) return null;
  return playerFor(url);
}

function playerFor(url: URL) {
  return bilibili(url) ?? youtube(url) ?? netease(url) ?? platform(url) ?? direct(url);
}

export function suggestedMediaTitle(embed: MediaEmbed): string {
  if (embed.provider === 'bilibili') return '哔哩哔哩视频';
  if (embed.provider === 'youtube') return 'YouTube 视频';
  if (embed.provider === 'external') return embed.externalName || '媒体链接';
  if (embed.provider !== 'direct') return mediaLabel(embed);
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
