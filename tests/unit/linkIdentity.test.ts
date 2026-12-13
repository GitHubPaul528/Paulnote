import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceWorkspace } from '../../src/lib/idb';
import {
  describeCardLocation,
  findDuplicateLinkCards,
  linkIdentityKey,
  locateExistingCard,
} from '../../src/lib/linkIdentity';
import { resolveMediaLink } from '../../src/lib/mediaEmbed';
import { cancelMediaTitleLookup, fillMediaTitle } from '../../src/store/mediaTitles';
import { createSeed } from '../../src/store/seed';
import { useWorkspaceStore } from '../../src/store/useWorkspaceStore';

const state = () => useWorkspaceStore.getState();

beforeEach(async () => {
  if (!state().hydrated) {
    await replaceWorkspace(createSeed(), []);
    await state().hydrateFromIDB();
  }
  const ids = Object.keys(state().cards);
  if (ids.length) state().deleteCards(ids);
  if (state().trash.length) state().emptyTrash();
  if (state().activeBoardId !== 'home') state().navigateToBoard('home');
  state().clearSelection();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('linkIdentityKey', () => {
  it('matches known platforms by work ID while preserving part, episode, private hash, and time markers', () => {
    // YouTube work ID equivalence (ignoring tracking params)
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ?si=track123'))
      .toBe(linkIdentityKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=share'));
    expect(linkIdentityKey('https://m.youtube.com/shorts/dQw4w9WgXcQ'))
      .toBe(linkIdentityKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
    // YouTube time positioning preserved
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ?t=43s'))
      .toBe(linkIdentityKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=43'));
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ?t=43s'))
      .not.toBe(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ'));
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ?t=43s'))
      .not.toBe(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ?t=1m30s'));
    // YouTube playlist episode index preserved
    expect(linkIdentityKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=2'))
      .not.toBe(linkIdentityKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=3'));

    // Bilibili work ID equivalence and part / time preservation
    expect(linkIdentityKey('https://www.bilibili.com/video/BV1GJ411x7h7?p=1&spm_id_from=333'))
      .toBe(linkIdentityKey('https://m.bilibili.com/video/BV1GJ411x7h7/?vd_source=abc'));
    expect(linkIdentityKey('https://www.bilibili.com/video/BV1GJ411x7h7?p=2'))
      .not.toBe(linkIdentityKey('https://www.bilibili.com/video/BV1GJ411x7h7?p=1'));
    expect(linkIdentityKey('https://www.bilibili.com/video/BV1GJ411x7h7?t=65'))
      .not.toBe(linkIdentityKey('https://www.bilibili.com/video/BV1GJ411x7h7'));

    // Vimeo private hash, arbitrary private/auth params & time preserved
    expect(linkIdentityKey('https://vimeo.com/123456/ab12345678'))
      .toBe(linkIdentityKey('https://player.vimeo.com/video/123456?h=AB12345678'));
    expect(linkIdentityKey('https://vimeo.com/123456/ab12345678'))
      .not.toBe(linkIdentityKey('https://vimeo.com/123456'));
    expect(linkIdentityKey('https://vimeo.com/123456/ab12345678'))
      .not.toBe(linkIdentityKey('https://vimeo.com/123456/cd12345678'));
    expect(linkIdentityKey('https://player.vimeo.com/video/12345678?h=az12345678'))
      .not.toBe(linkIdentityKey('https://player.vimeo.com/video/12345678?h=az12345679'));
    for (const param of ['access_token', 'auth_token', 'private_key', 'share_ticket']) {
      expect(linkIdentityKey('https://player.vimeo.com/video/12345678?' + param + '=sampleA'))
        .not.toBe(linkIdentityKey('https://player.vimeo.com/video/12345678?' + param + '=sampleB'));
      expect(linkIdentityKey('https://player.vimeo.com/video/12345678?' + param + '=sampleA&utm_source=x'))
        .toBe(linkIdentityKey('https://player.vimeo.com/video/12345678?' + param + '=sampleA&fbclid=y'));
    }
    expect(linkIdentityKey('https://player.vimeo.com/video/12345678?utm_source=x'))
      .toBe(linkIdentityKey('https://vimeo.com/12345678?fbclid=y'));
    expect(linkIdentityKey('https://vimeo.com/123456#t=1m20s'))
      .not.toBe(linkIdentityKey('https://vimeo.com/123456'));

    // Apple Music / Podcasts episode `i` and time `t` preserved
    expect(linkIdentityKey('https://music.apple.com/cn/album/demo/123?i=456&l=en'))
      .toBe(linkIdentityKey('https://music.apple.com/us/album/other-slug/123?i=456'));
    expect(linkIdentityKey('https://music.apple.com/cn/album/demo/123?i=456'))
      .not.toBe(linkIdentityKey('https://music.apple.com/cn/album/demo/123?i=789'));
    expect(linkIdentityKey('https://podcasts.apple.com/us/podcast/name/id1234?i=5678&t=120'))
      .not.toBe(linkIdentityKey('https://podcasts.apple.com/us/podcast/name/id1234?i=5678&t=30'));
    expect(linkIdentityKey('https://podcasts.apple.com/us/podcast/name/id1234?i=5678&t=120'))
      .not.toBe(linkIdentityKey('https://podcasts.apple.com/us/podcast/name/id1234?i=5678'));

    // NetEase & Spotify
    expect(linkIdentityKey('https://music.163.com/#/song?id=186016&uct2=xyz'))
      .toBe(linkIdentityKey('https://music.163.com/song?id=186016'));
    expect(linkIdentityKey('https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=abc'))
      .toBe(linkIdentityKey('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'));
  });

  it('strips only known tracking parameters on ordinary URLs and keeps business parameters distinct', () => {
    expect(linkIdentityKey('https://example.com/articles/guide/?utm_source=x&utm_medium=social&fbclid=123'))
      .toBe(linkIdentityKey('https://example.com/articles/guide'));
    expect(linkIdentityKey('http://EXAMPLE.COM:80/docs?b=2&a=1&gclid=xyz'))
      .toBe(linkIdentityKey('https://example.com/docs?a=1&b=2'));

    // Different business parameters and repeated-param order must never merge
    expect(linkIdentityKey('https://example.com/trip?stop=A&stop=B'))
      .not.toBe(linkIdentityKey('https://example.com/trip?stop=B&stop=A'));
    expect(linkIdentityKey('https://example.com/trip?stop=A&stop=B&utm_source=x'))
      .toBe(linkIdentityKey('https://example.com/trip?stop=A&stop=B'));
    expect(linkIdentityKey('https://example.com/search?page=1'))
      .not.toBe(linkIdentityKey('https://example.com/search?page=2'));
    expect(linkIdentityKey('https://example.com/item?id=101'))
      .not.toBe(linkIdentityKey('https://example.com/item?id=102'));
    expect(linkIdentityKey('https://example.com/repo?tab=code&ref=main'))
      .not.toBe(linkIdentityKey('https://example.com/repo?tab=issues&ref=main'));
    expect(linkIdentityKey('https://example.com/repo?ref=main'))
      .not.toBe(linkIdentityKey('https://example.com/repo?ref=release'));
    expect(linkIdentityKey('https://example.com/doc#section-1'))
      .not.toBe(linkIdentityKey('https://example.com/doc#section-2'));

    // Unsafe or non-URL input returns null; malformed percent-encoding degrades safely without throwing
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ#t=%')).toBeTruthy();
    expect(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ#t=%'))
      .not.toBe(linkIdentityKey('https://youtu.be/dQw4w9WgXcQ'));
    expect(linkIdentityKey('javascript:alert(1)')).toBeNull();
    expect(linkIdentityKey('data:text/html,hi')).toBeNull();
    expect(linkIdentityKey('just plain words')).toBeNull();
    expect(linkIdentityKey('')).toBeNull();
  });
});

describe('findDuplicateLinkCards and locateExistingCard', () => {
  it('finds duplicates across boards, collapsed columns, and unsorted while excluding self and trash', () => {
    const subBoardCard = state().createCard('board', { x: 40, y: 40 });
    const subBoard = state().cards[subBoardCard];
    if (subBoard?.type !== 'board') throw new Error('Expected board card');
    state().updateBoard(subBoard.targetBoardId, { title: '资料板' });

    const colId = state().createCard('column', {
      boardId: subBoard.targetBoardId,
      x: 60,
      y: 60,
      initialData: { title: '参考资料', collapsed: true },
    });
    const colLinkId = state().createCard('link', {
      boardId: subBoard.targetBoardId,
      columnId: colId,
      initialData: {
        url: 'https://example.com/spec?id=42&utm_source=newsletter',
        title: '设计规范',
      },
    });
    const unsortedMediaId = state().createCard('media', {
      boardId: 'unsorted',
      columnId: null,
      initialData: {
        url: 'https://youtu.be/dQw4w9WgXcQ?si=share',
        mediaKind: 'video',
        title: '灵感片段',
      },
    });
    const trashedId = state().createCard('link', {
      boardId: 'home',
      x: 100,
      y: 100,
      initialData: {
        url: 'https://example.com/archived?id=9',
        title: '已删除链接',
      },
    });
    state().moveCardsToTrash([trashedId]);

    // Cross-board + column match
    const specMatches = findDuplicateLinkCards(state(), 'https://example.com/spec?id=42&fbclid=abc');
    expect(specMatches).toHaveLength(1);
    expect(specMatches[0].card.id).toBe(colLinkId);
    expect(specMatches[0].location).toBe('首页 / 资料板 / 参考资料');

    // Excluding self yields no duplicate
    expect(findDuplicateLinkCards(state(), 'https://example.com/spec?id=42', { excludeCardId: colLinkId })).toEqual([]);

    // Different business parameter yields no duplicate
    expect(findDuplicateLinkCards(state(), 'https://example.com/spec?id=43')).toEqual([]);

    // Unsorted match
    const mediaMatches = findDuplicateLinkCards(state(), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(mediaMatches).toHaveLength(1);
    expect(mediaMatches[0].card.id).toBe(unsortedMediaId);
    expect(mediaMatches[0].location).toBe('未整理');

    // Trashed card is excluded
    expect(findDuplicateLinkCards(state(), 'https://example.com/archived?id=9')).toEqual([]);

    // Locating cross-board collapsed-column card navigates, expands column, and selects card without creating any card
    const beforeCount = Object.keys(state().cards).length;
    expect(locateExistingCard(colLinkId)).toBe(true);
    expect(state().activeBoardId).toBe(subBoard.targetBoardId);
    expect(state().selectedCardIds).toEqual([colLinkId]);
    const colAfter = state().cards[colId];
    expect(colAfter?.type === 'column' && colAfter.collapsed).toBe(false);
    expect(Object.keys(state().cards).length).toBe(beforeCount);

    // Locating deleted card returns false safely and creates no card
    state().deleteCards([colLinkId]);
    expect(locateExistingCard(colLinkId)).toBe(false);
    expect(Object.keys(state().cards).length).toBe(beforeCount - 1);
  });

  it('does not throw or block duplicate lookup when an unrelated card has malformed percent-encoding', () => {
    const malformedId = state().createCard('link', {
      boardId: 'unsorted',
      columnId: null,
      initialData: { url: 'https://youtu.be/dQw4w9WgXcQ#t=%', title: '异常编码' },
    });
    const exampleId = state().createCard('link', {
      boardId: 'unsorted',
      columnId: null,
      initialData: { url: 'https://example.org/', title: '示例站点' },
    });

    const matches = findDuplicateLinkCards(state(), 'https://example.org/');
    expect(matches).toHaveLength(1);
    expect(matches[0].card.id).toBe(exampleId);
    expect(state().cards[malformedId]).toMatchObject({ url: 'https://youtu.be/dQw4w9WgXcQ#t=%' });
  });

  it('describes nested board and column locations accurately', () => {
    const colId = state().createCard('column', { boardId: 'home', x: 0, y: 0, initialData: { title: '待读' } });
    const cardId = state().createCard('link', {
      boardId: 'home',
      columnId: colId,
      initialData: { url: 'https://example.com/a', title: 'A' },
    });
    expect(describeCardLocation(state(), state().cards[cardId])).toBe('首页 / 待读');
  });
});

describe('media title preservation and cancellation', () => {
  it('keeps the last successful title, original URL, and notes when offline or lookup fails', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('navigator', { onLine: false });

    const url = 'https://youtu.be/dQw4w9WgXcQ?t=12';
    const cardId = state().createCard('media', {
      boardId: 'home',
      x: 20,
      y: 20,
      initialData: {
        url,
        mediaKind: 'video',
        title: '最近成功标题',
        autoTitle: true,
        caption: '保留我的备注',
      },
    });
    const embed = resolveMediaLink(url)!;
    await fillMediaTitle(cardId, embed);

    expect(fetcher).not.toHaveBeenCalled();
    expect(state().cards[cardId]).toMatchObject({
      url,
      title: '最近成功标题',
      caption: '保留我的备注',
    });

    // Online lookup rejection also preserves existing fields
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network down')));
    await fillMediaTitle(cardId, embed);
    expect(state().cards[cardId]).toMatchObject({
      url,
      title: '最近成功标题',
      caption: '保留我的备注',
    });
  });

  it('prevents a late title response from overwriting a manual title or replaced source', async () => {
    let releaseFirst: (res: Response) => void = () => {};
    const firstPromise = new Promise<Response>(resolve => { releaseFirst = resolve; });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', vi.fn(() => firstPromise));

    const firstUrl = 'https://youtu.be/dQw4w9WgXcQ';
    const cardId = state().createCard('media', {
      boardId: 'home',
      x: 20,
      y: 20,
      initialData: {
        url: firstUrl,
        mediaKind: 'video',
        title: 'YouTube 视频',
        autoTitle: true,
        caption: '原始备注',
      },
    });

    const lookup = fillMediaTitle(cardId, resolveMediaLink(firstUrl)!);
    // User manually enters a title containing a URL; cancel pending lookup
    cancelMediaTitleLookup(cardId);
    state().updateCard(cardId, { title: '手填参考 https://example.com/other', autoTitle: false });

    releaseFirst(Response.json({ title: '迟到的站点标题' }));
    await lookup;

    expect(state().cards[cardId]).toMatchObject({
      url: firstUrl,
      title: '手填参考 https://example.com/other',
      autoTitle: false,
      caption: '原始备注',
    });
  });
});
