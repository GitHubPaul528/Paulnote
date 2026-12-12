import { afterEach, describe, expect, it, vi } from 'vitest';
import { mediaLabel, resolveMediaLink } from '../../src/lib/mediaEmbed';
import { lookupMediaTitle, sharedTitle } from '../../src/lib/mediaTitle';

afterEach(() => vi.unstubAllGlobals());

describe('media title lookup', () => {
  it.each([
    ['youtu.be/dQw4w9WgXcQ', 'www.youtube.com'],
    ['open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', 'open.spotify.com'],
    ['music.apple.com/cn/album/demo/123?i=56', 'itunes.apple.com'],
    ['podcasts.apple.com/us/podcast/demo/id123', 'itunes.apple.com'],
    ['vimeo.com/123', 'vimeo.com'],
    ['www.tiktok.com/@demo/video/7356906132482428172', 'www.tiktok.com'],
    ['soundcloud.com/user/song', 'soundcloud.com'],
    ['mixcloud.com/user/mix', 'api.mixcloud.com'],
    ['deezer.com/track/123', 'api.deezer.com'],
    ['geo.dailymotion.com/player/abc.html?video=x7abc', 'www.dailymotion.com'],
    ['www.bilibili.com/video/BV1GJ411x7h7', 'api.bilibili.com'],
    ['music.163.com/song?id=186016', 'music.163.com'],
    ['www.douyin.com/video/7356906132482428172', 'www.douyin.com'],
    ['www.acfun.cn/v/ac123', 'www.acfun.cn'],
    ['y.qq.com/n/ryqq/songDetail/12345', 'y.qq.com'],
    ['v.qq.com/x/page/m0034abcd12.html', 'v.qq.com'],
    ['v.youku.com/v_show/id_XMzg0MTE2NjAxNg==.html', 'v.youku.com'],
    ['www.ixigua.com/6803260807372079623', 'www.ixigua.com'],
    ['www.ximalaya.com/album/12345', 'www.ximalaya.com'],
    ['www.xiaoyuzhoufm.com/episode/demo', 'www.xiaoyuzhoufm.com'],
  ])('queries only the original platform for %s', async (link, host) => {
    const url = new URL('https://' + link);
    url.searchParams.set('share', 'private-token');
    const fetcher = vi.fn(async (address: string, init: RequestInit) => {
      void address;
      void init;
      return Response.json({ title: '  夜曲  ', html: '<script>ignore()</script>' });
    });
    vi.stubGlobal('fetch', fetcher);
    expect(await lookupMediaTitle(resolveMediaLink(url.href)!)).toBe('夜曲');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [target, options] = fetcher.mock.calls[0];
    expect(new URL(target).origin).toBe('https://' + host);
    expect(target).not.toContain('private-token');
    expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  });

  it('makes no requests offline or for direct files', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await lookupMediaTitle(resolveMediaLink('https://example.com/song.mp3')!);
    vi.stubGlobal('navigator', { onLine: false });
    await lookupMediaTitle(resolveMediaLink('https://youtu.be/dQw4w9WgXcQ')!);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('treats blocked and malformed responses as missing titles', async () => {
    const media = resolveMediaLink('https://youtu.be/dQw4w9WgXcQ')!;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(Response.json({ title: {} })));
    expect(await lookupMediaTitle(media)).toBe('');
    expect(await lookupMediaTitle(media)).toBe('');
  });

  it('keeps the Xiaohongshu destination and uses only a real Markdown label', () => {
    const url = 'https://www.xiaohongshu.com/explore/123?xsec_token=example&xsec_source=pc_feed';
    const raw = '[' + url + '](' + url + ')';
    const media = resolveMediaLink(raw)!;
    expect(media.sourceUrl).toBe(url);
    expect(mediaLabel(media)).toBe('小红书 · 原站查看');
    expect(sharedTitle(raw)).toBe('');
    expect(sharedTitle('[周末散步](' + url + ')')).toBe('周末散步');
    expect(sharedTitle('周末散步 - 小红书 ' + url)).toBe('周末散步');
    expect(sharedTitle('小夏发布了一篇小红书笔记，快来看吧！ ' + url)).toBe('');
  });

  it('keeps work names and drops app instructions', () => {
    expect(sharedTitle('【一场演出】 https://b23.tv/example')).toBe('一场演出');
    expect(sharedTitle('分享歌手的单曲《太聪明》 https://music.163.com/song?id=123')).toBe('太聪明');
    expect(sharedTitle('2.31 复制打开抖音，看看【作者的作品】旅行片段 https://v.douyin.com/example/')).toBe('旅行片段');
    expect(sharedTitle('分享 https://v.douyin.com/example/ 复制')).toBe('');
  });
});
