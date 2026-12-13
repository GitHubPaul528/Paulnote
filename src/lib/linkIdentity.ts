import { boardDisplayTitle } from '../components/chrome/uiCopy';
import type { CanvasRef } from '../hooks/useCanvasViewport';
import { resolveMediaLink, suggestedMediaTitle } from './mediaEmbed';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { Board, BoardId, Card, CardId, LinkCard, MediaCard } from '../types/workspace';

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'gbraid', 'wbraid', 'dclid', 'msclkid', 'yclid', 'ttclid', 'twclid',
  'igshid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'mkt_tok',
  'spm', 'spm_id_from', 'vd_source', 'from_spmid',
  'share_source', 'share_medium', 'share_plat', 'share_session_id', 'share_tag',
  'ref_src', 'ref_url', 'si',
  'sc_channel', 'sc_campaign', 'sc_medium', 'sc_source', 'sc_content',
]);

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const BVID = /^BV[0-9A-Za-z]{10}$/;
const NUMERIC_ID = /^\d{1,20}$/;

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}

function hostIs(url: URL, domain: string): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return host === domain || host.endsWith('.' + domain);
}

function parseHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096 || /[\u0000-\u001f\s]/.test(trimmed) || trimmed.startsWith('//')) return null;
  if (/^(?:javascript|data|file|blob):/i.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : 'https://' + trimmed;
  try {
    const parsed = new URL(withScheme);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeTimeValue(raw: string | null): string {
  const value = raw?.trim().toLowerCase() ?? '';
  if (!value) return '';
  if (/^\d+(?:\.\d+)?s?$/.test(value)) {
    const num = Number(value.replace(/s$/, ''));
    return Number.isFinite(num) && num > 0 ? String(num) : '';
  }
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s?)?$/.exec(value);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    const total = (Number(hms[1] || 0) * 3600) + (Number(hms[2] || 0) * 60) + Number(hms[3] || 0);
    return Number.isFinite(total) && total > 0 ? String(total) : '';
  }
  return value;
}

const TIME_PARAMS = ['t', 'start', 'time_continue'];

function safeDecodeURIComponent(value: string): string {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

function serializeQueryParams(
  params: URLSearchParams,
  ignoredKeys?: ReadonlySet<string>,
): string {
  const kept: Array<[string, string, number]> = [];
  let index = 0;
  for (const [key, value] of params.entries()) {
    const lower = key.toLowerCase();
    if (isTrackingParam(key) || ignoredKeys?.has(lower)) {
      index += 1;
      continue;
    }
    kept.push([key, value, index]);
    index += 1;
  }
  if (!kept.length) return '';
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[2] - b[2]);
  return kept.map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
}

function appendExtraParams(
  suffixes: string[],
  params: URLSearchParams,
  handledKeys: readonly string[],
) {
  const extra = serializeQueryParams(params, new Set(handledKeys));
  if (extra) suffixes.push('q=' + extra);
}

function extractTimeMarker(url: URL): string {
  const fromQuery = normalizeTimeValue(url.searchParams.get('t') ?? url.searchParams.get('start') ?? url.searchParams.get('time_continue'));
  if (fromQuery) return fromQuery;
  const hash = url.hash.replace(/^#/, '');
  const hashMatch = /(?:^|&)t=([^&]+)/i.exec(hash);
  return hashMatch ? normalizeTimeValue(safeDecodeURIComponent(hashMatch[1])) : '';
}

function knownPlatformKey(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const path = url.pathname;
  const param = (name: string) => url.searchParams.get(name)?.trim() ?? '';

  // YouTube
  if (host === 'youtu.be' || host === 'www.youtu.be' || hostIs(url, 'youtube.com') || hostIs(url, 'youtube-nocookie.com')) {
    const parts = path.split('/').filter(Boolean);
    let videoId = '';
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      if (parts.length === 1 && YOUTUBE_ID.test(parts[0])) videoId = parts[0];
    } else if (parts[0] === 'watch') {
      const v = param('v');
      if (YOUTUBE_ID.test(v)) videoId = v;
    } else if ((parts[0] === 'live' || parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'v') && parts.length === 2 && YOUTUBE_ID.test(parts[1])) {
      videoId = parts[1];
    }
    if (videoId) {
      const suffixes: string[] = [];
      const list = param('list');
      const index = param('index');
      const time = extractTimeMarker(url);
      if (list) suffixes.push('list=' + list);
      if (index) suffixes.push('index=' + index);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'v', 'list', 'index', 'feature', 'pp', 'ab_channel']);
      return 'youtube:video:' + videoId + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
    if (hostIs(url, 'youtube.com') && path === '/playlist') {
      const list = param('list');
      if (/^[\w-]{10,80}$/.test(list)) {
        const suffixes: string[] = [];
        const index = param('index');
        if (index) suffixes.push('index=' + index);
        appendExtraParams(suffixes, url.searchParams, ['list', 'index', 'feature', 'pp']);
        return 'youtube:playlist:' + list + (suffixes.length ? '|' + suffixes.join('|') : '');
      }
    }
  }

  // Bilibili
  if (hostIs(url, 'bilibili.com')) {
    const fromPath = /\/video\/(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/.exec(path)?.[1];
    const fromQuery = param('bvid');
    const bvid = fromPath ?? (host === 'player.bilibili.com' && BVID.test(fromQuery) ? fromQuery : '');
    const aid = /^\/video\/av(\d{1,20})\/?$/.exec(path)?.[1] ?? (host === 'player.bilibili.com' ? param('aid') : '');
    if (bvid || NUMERIC_ID.test(aid)) {
      const suffixes: string[] = [];
      const page = param('p') || param('page');
      const validPage = /^[1-9]\d{0,3}$/.test(page);
      if (validPage && page !== '1') suffixes.push('p=' + page);
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      const handled = [
        ...TIME_PARAMS, 'bvid', 'aid', 'autoplay',
        'buvid', 'bbid', 'ts', 'mid', 'up_id', 'plat_id', 'unique_k', 'from', 'seid', 'is_story_h5',
        ...(validPage || !page ? ['p', 'page'] : []),
      ];
      appendExtraParams(suffixes, url.searchParams, handled);
      return 'bilibili:video:' + (bvid || 'av' + aid) + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // NetEase Cloud Music
  if (hostIs(url, 'music.163.com')) {
    const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const split = hash.indexOf('?');
    const hashPath = split >= 0 ? hash.slice(0, split) : hash;
    const hashQuery = split >= 0 ? hash.slice(split + 1) : '';
    const effectivePath = hashPath.startsWith('/') ? hashPath : path;
    const match = /\/(song|playlist|album)(?:\/(\d{1,20}))?\/?$/.exec(effectivePath);
    if (match) {
      const hashParams = new URLSearchParams(hashQuery);
      const id = match[2] ?? hashParams.get('id') ?? param('id');
      if (NUMERIC_ID.test(id)) {
        const suffixes: string[] = [];
        const ignored = ['id', 'userid', 'uct2', 'dlt', 'app_version', 'sc', 'tn', 'auto', 'height', 'type'];
        appendExtraParams(suffixes, url.searchParams, ignored);
        const hashExtra = serializeQueryParams(hashParams, new Set(ignored));
        if (hashExtra) suffixes.push('hq=' + hashExtra);
        return 'netease:' + match[1] + ':' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
      }
    }
  }

  // Vimeo (preserve standard & non-standard private/auth params and time)
  if (hostIs(url, 'vimeo.com')) {
    const match = /^\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{1,15})(?:\/([a-f\d]{10}))?\/?$/i.exec(path);
    if (match) {
      const queryHash = param('h');
      const rawHash = match[2] || queryHash;
      const standardHash = /^[a-f\d]{10}$/i.test(rawHash);
      const suffixes: string[] = [];
      if (rawHash && standardHash) suffixes.push('h=' + rawHash.toLowerCase());
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      const handled = [
        ...TIME_PARAMS, 'app_id', 'dnt', 'autoplay', 'muted', 'loop', 'autopause',
        ...(standardHash || !queryHash ? ['h'] : []),
      ];
      appendExtraParams(suffixes, url.searchParams, handled);
      return 'vimeo:video:' + match[1] + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Spotify
  if (hostIs(url, 'open.spotify.com')) {
    const match = /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|episode|album|show|playlist|artist)\/([a-zA-Z0-9]{22})\/?$/.exec(path);
    if (match) {
      const suffixes: string[] = [];
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'nd', 'pt', 'pi']);
      return 'spotify:' + match[1] + ':' + match[2] + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Douyin
  if (hostIs(url, 'douyin.com') || hostIs(url, 'iesdouyin.com')) {
    const id = /^\/(?:share\/)?video\/(\d+)\/?$/.exec(path)?.[1] || param('modal_id');
    if (/^\d{15,20}$/.test(id)) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, ['modal_id', 'autoplay', 'from_ssr', 'is_from_webapp', 'sender_device']);
      return 'douyin:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // TikTok
  if (hostIs(url, 'tiktok.com')) {
    const id = /^\/(?:@[^/]+\/video|player\/v1|embed\/v2)\/(\d{15,20})\/?$/.exec(path)?.[1];
    if (id) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, ['is_from_webapp', 'sender_device']);
      return 'tiktok:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // QQ Video
  if (hostIs(url, 'v.qq.com')) {
    const id = param('vid') || /^\/(?:x\/(?:page|cover\/[^/]+)|cover\/[^/]+)\/(\w+)\.html/.exec(path)?.[1] || '';
    if (/^[a-zA-Z0-9]{11}$/.test(id)) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, ['vid']);
      return 'qqvideo:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Youku
  if (hostIs(url, 'youku.com')) {
    const id = /^\/(?:v_show\/id_|embed\/)([\w-]{6,64}={0,2})(?:\.html|\/|$)/.exec(path)?.[1];
    if (id) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, []);
      return 'youku:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Ixigua
  if (hostIs(url, 'ixigua.com')) {
    const id = /^\/(?:iframe\/)?(\d{15,20})\/?$/.exec(path)?.[1];
    if (id) {
      const suffixes: string[] = [];
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'autoplay']);
      return 'ixigua:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // AcFun
  if (hostIs(url, 'acfun.cn')) {
    const id = /^\/(?:v|player)\/(ac\d{1,15})\/?$/.exec(path)?.[1];
    if (id) {
      const suffixes: string[] = [];
      const page = param('p');
      const validPage = /^[1-9]\d{0,3}$/.test(page);
      if (validPage && page !== '1') suffixes.push('p=' + page);
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, ...(validPage || !page ? ['p'] : [])]);
      return 'acfun:video:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // QQ Music
  if (hostIs(url, 'y.qq.com')) {
    const id = /^\/n\/ryqq\/songDetail\/(\d+)\/?$/i.exec(path)?.[1] || param('songid');
    if (NUMERIC_ID.test(id)) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, ['songid', 'songtype']);
      return 'qqmusic:song:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Ximalaya
  if (hostIs(url, 'ximalaya.com')) {
    const id = /^\/album\/(\d{1,20})\/?$/.exec(path)?.[1];
    if (id) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, []);
      return 'ximalaya:album:' + id + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Deezer
  if (hostIs(url, 'deezer.com')) {
    const match = /^\/(?:[a-z]{2}\/)?(track|album|playlist)\/(\d{1,20})\/?$/.exec(path);
    if (match) {
      const suffixes: string[] = [];
      appendExtraParams(suffixes, url.searchParams, []);
      return 'deezer:' + match[1] + ':' + match[2] + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Apple Music / Podcasts (preserve episode/track `i`, time marker `t`, and any unhandled params)
  if (hostIs(url, 'music.apple.com') || hostIs(url, 'podcasts.apple.com')) {
    const podcast = hostIs(url, 'podcasts.apple.com');
    const match = /^\/[a-z]{2}\/(album|song|playlist|podcast)\/(?:[^/]+\/)?(?:id)?(\d+|pl\.[\w-]+)\/?$/i.exec(path);
    if (match) {
      const suffixes: string[] = [];
      const itemId = param('i');
      const validItem = NUMERIC_ID.test(itemId);
      if (validItem) suffixes.push('i=' + itemId);
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'l', ...(validItem || !itemId ? ['i'] : [])]);
      return (podcast ? 'apple-podcasts:' : 'apple-music:') + match[1].toLowerCase() + ':' + match[2]
        + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // Dailymotion
  if (host === 'geo.dailymotion.com' || hostIs(url, 'dailymotion.com')) {
    const id = host === 'geo.dailymotion.com'
      ? param('video')
      : /^\/(?:embed\/)?video\/([a-z0-9]+)\/?$/i.exec(path)?.[1] ?? '';
    if (/^[a-z0-9]+$/i.test(id)) {
      const suffixes: string[] = [];
      const time = extractTimeMarker(url);
      if (time) suffixes.push('t=' + time);
      appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'video']);
      return 'dailymotion:video:' + id.toLowerCase() + (suffixes.length ? '|' + suffixes.join('|') : '');
    }
  }

  // SoundCloud
  if (['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(host)
    && /^\/[\w-]+\/(?:sets\/)?[\w-]+\/?$/.test(path) && !/^\/(?:discover|search|you|stations)\//.test(path)) {
    const cleanPath = path.replace(/\/+$/, '').toLowerCase();
    const suffixes: string[] = [];
    const playlist = param('in');
    if (playlist) suffixes.push('in=' + playlist);
    const time = extractTimeMarker(url);
    if (time) suffixes.push('t=' + time);
    appendExtraParams(suffixes, url.searchParams, [...TIME_PARAMS, 'in', 'auto_play']);
    return 'soundcloud:' + cleanPath + (suffixes.length ? '|' + suffixes.join('|') : '');
  }

  // Mixcloud
  if (['mixcloud.com', 'www.mixcloud.com'].includes(host) && /^\/[\w-]+\/[\w-]+\/?$/.test(path)) {
    const suffixes: string[] = [];
    appendExtraParams(suffixes, url.searchParams, ['hide_cover']);
    return 'mixcloud:' + path.replace(/\/+$/, '').toLowerCase() + (suffixes.length ? '|' + suffixes.join('|') : '');
  }

  return null;
}

/**
 * Local-only canonical identity key for duplicate link comparison.
 * Original URLs are never rewritten; this key is strictly for matching.
 */
export function linkIdentityKey(raw: string): string | null {
  const resolvedMedia = resolveMediaLink(raw);
  const url = parseHttpUrl(resolvedMedia?.sourceUrl ?? raw);
  if (!url) return null;

  const platform = knownPlatformKey(url);
  if (platform) return platform;

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const defaultPort = (url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443');
  const port = url.port && !defaultPort ? ':' + url.port : '';
  const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';

  const serialized = serializeQueryParams(url.searchParams);
  const query = serialized ? '?' + serialized : '';
  const hash = url.hash.length > 1 ? url.hash : '';

  return 'web://' + host + port + pathname + query + hash;
}

export interface DuplicateLinkMatch {
  card: LinkCard | MediaCard;
  title: string;
  location: string;
  boardId: BoardId;
  columnId: CardId | null;
}

function boardPath(boards: Record<BoardId, Board>, boardId: BoardId): string {
  if (boardId === 'unsorted') return '未整理';
  const parts: string[] = [];
  const seen = new Set<BoardId>();
  let current: Board | undefined = boards[boardId];
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(boardDisplayTitle(current));
    current = current.parentId ? boards[current.parentId] : undefined;
  }
  return parts.join(' / ') || '首页';
}

function cardLabel(card: LinkCard | MediaCard): string {
  const trimmed = card.title.trim();
  if (trimmed) return trimmed;
  if (card.type === 'link') return card.hostname || card.url;
  const embed = card.url ? resolveMediaLink(card.url) : null;
  return embed ? suggestedMediaTitle(embed) : card.url;
}

export function describeCardLocation(
  state: { boards: Record<BoardId, Board>; cards: Record<CardId, Card> },
  card: Pick<Card, 'boardId' | 'columnId'>,
): string {
  const base = boardPath(state.boards, card.boardId);
  if (!card.columnId) return base;
  const column = state.cards[card.columnId];
  const colTitle = column?.type === 'column' ? (column.title.trim() || '分栏') : '';
  return colTitle ? base + ' / ' + colTitle : base;
}

export function findDuplicateLinkCards(
  state: { boards: Record<BoardId, Board>; cards: Record<CardId, Card>; activeBoardId?: BoardId },
  rawUrl: string,
  options?: { excludeCardId?: CardId },
): DuplicateLinkMatch[] {
  const targetKey = linkIdentityKey(rawUrl);
  if (!targetKey) return [];

  const matches: DuplicateLinkMatch[] = [];
  for (const card of Object.values(state.cards)) {
    if (card.id === options?.excludeCardId) continue;
    if (card.type !== 'link' && card.type !== 'media') continue;
    if (!card.url.trim()) continue;
    if (card.boardId !== 'unsorted' && !Object.hasOwn(state.boards, card.boardId)) continue;
    let cardKey: string | null = null;
    try {
      cardKey = linkIdentityKey(card.url);
    } catch {
      continue;
    }
    if (cardKey !== targetKey) continue;
    matches.push({
      card,
      title: cardLabel(card),
      location: describeCardLocation(state, card),
      boardId: card.boardId,
      columnId: card.columnId,
    });
  }

  matches.sort((a, b) => {
    if (state.activeBoardId) {
      const aActive = a.boardId === state.activeBoardId ? 1 : 0;
      const bActive = b.boardId === state.activeBoardId ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
    }
    return b.card.updatedAt - a.card.updatedAt || a.card.id.localeCompare(b.card.id);
  });

  return matches;
}

function revealCanvasCard(canvasRoot: HTMLElement | null, boardId: BoardId, cardId: CardId) {
  const state = useWorkspaceStore.getState();
  const root = canvasRoot ?? (typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-canvas-root="true"]') : null);
  if (!root || state.activeBoardId !== boardId) return;
  const target = root.querySelector('[data-card-id="' + CSS.escape(cardId) + '"]');
  if (!target) return;

  const view = root.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (box.left >= view.left && box.right <= view.right && box.top >= view.top && box.bottom <= view.bottom) return;

  const viewport = state.boards[boardId]?.viewport;
  if (!viewport) return;
  state.setViewport(boardId, {
    ...viewport,
    x: viewport.x + view.left + (view.width - Math.min(view.width, box.width)) / 2 - box.left,
    y: viewport.y + view.top + (view.height - Math.min(view.height, box.height)) / 2 - box.top,
  });
}

function openUnsortedDrawerIfClosed() {
  if (typeof document === 'undefined') return;
  if (document.querySelector('[data-unsorted-panel]')) return;
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-canvas-root="true"] button[data-canvas-overlay]');
  for (const button of buttons) {
    if (button.textContent?.includes('未整理')) {
      button.click();
      return;
    }
  }
}

/**
 * Locate an existing card across boards, collapsed columns, or the Unsorted drawer.
 * Re-verifies existence at call time; never creates a new card.
 */
export function locateExistingCard(cardId: CardId, canvasRef?: CanvasRef | null): boolean {
  const state = useWorkspaceStore.getState();
  const card = state.cards[cardId];
  if (!card) return false;
  if (card.boardId !== 'unsorted' && !Object.hasOwn(state.boards, card.boardId)) return false;

  if (card.columnId) {
    const column = state.cards[card.columnId];
    if (column?.type === 'column' && column.collapsed) {
      state.toggleColumnCollapse(column.id);
    }
  }

  if (card.boardId === 'unsorted') {
    state.selectCards([card.id]);
    openUnsortedDrawerIfClosed();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const current = useWorkspaceStore.getState();
          if (current.cards[card.id]?.boardId !== 'unsorted') return;
          current.selectCards([card.id]);
          document.querySelector('[data-unsorted-panel] [data-card-id="' + CSS.escape(card.id) + '"]')
            ?.scrollIntoView({ block: 'nearest' });
        });
      });
    }
    return true;
  }

  if (state.activeBoardId !== card.boardId) {
    state.navigateToBoard(card.boardId);
  }
  useWorkspaceStore.getState().selectCards([card.id]);
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        revealCanvasCard(canvasRef?.current ?? null, card.boardId, card.id);
      });
    });
  }
  return true;
}
