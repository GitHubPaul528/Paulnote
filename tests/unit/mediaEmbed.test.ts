import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MediaCard } from '../../src/components/cards/MediaCard';
import { classifyLocalMedia, resolveMediaEmbed, resolveMediaLink, suggestedMediaTitle } from '../../src/lib/mediaEmbed';
import type { MediaCard as MediaData } from '../../src/types/workspace';

function mediaCard(patch: Partial<MediaData> = {}): MediaData {
  return {
    id: 'media-1', boardId: 'home', columnId: null, order: 0, type: 'media',
    x: 0, y: 0, width: 240, zIndex: 1, createdAt: 1, updatedAt: 1,
    mediaKind: 'audio', url: '', title: '', ...patch,
  };
}

const youtube = {
  provider: 'youtube' as const,
  mediaKind: 'video' as const,
  embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
};
const bilibili = {
  provider: 'bilibili' as const,
  mediaKind: 'video' as const,
  embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1GJ411x7h7&autoplay=0',
};
const netease = {
  provider: 'netease' as const,
  mediaKind: 'audio' as const,
  embedUrl: 'https://music.163.com/outchain/player?type=2&id=186016&auto=0&height=66',
};

describe('resolveMediaEmbed', () => {
  it('embeds a Bilibili BV page and ignores tracking query', () => {
    expect(resolveMediaEmbed('https://www.bilibili.com/video/BV1GJ411x7h7?p=1&spm_id_from=333')).toMatchObject(bilibili);
    expect(resolveMediaEmbed('https://m.bilibili.com/video/BV1GJ411x7h7/')).toMatchObject(bilibili);
    expect(resolveMediaEmbed('bilibili.com/video/BV1GJ411x7h7')).toMatchObject(bilibili);
  });

  it('embeds YouTube watch pages and youtu.be short links', () => {
    expect(resolveMediaEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43s')).toMatchObject(youtube);
    expect(resolveMediaEmbed('https://youtu.be/dQw4w9WgXcQ')).toMatchObject(youtube);
    expect(resolveMediaEmbed('HTTPS://WWW.YOUTUBE.COM/watch?v=dQw4w9WgXcQ')).toMatchObject(youtube);
    expect(resolveMediaEmbed('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject(youtube);
    expect(resolveMediaEmbed('youtu.be/dQw4w9WgXcQ')?.sourceUrl).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('embeds NetEase song links with and without the hash route', () => {
    expect(resolveMediaEmbed('https://music.163.com/#/song?id=186016')).toMatchObject(netease);
    expect(resolveMediaEmbed('https://music.163.com/song?id=186016')).toMatchObject(netease);
    expect(resolveMediaEmbed('music.163.com/#/song?id=186016')?.sourceUrl).toBe('https://music.163.com/#/song?id=186016');
  });

  it('plays direct audio and video URLs, including a query string', () => {
    expect(resolveMediaEmbed('https://cdn.example.com/nocturne.mp3')).toEqual({
      provider: 'direct', mediaKind: 'audio',
      embedUrl: 'https://cdn.example.com/nocturne.mp3', sourceUrl: 'https://cdn.example.com/nocturne.mp3',
    });
    expect(resolveMediaEmbed('https://cdn.example.com/clip.mp4?download=1')).toMatchObject({
      provider: 'direct', mediaKind: 'video', embedUrl: 'https://cdn.example.com/clip.mp4?download=1',
    });
    expect(resolveMediaEmbed('https://cdn.example.com/a.WAV')?.mediaKind).toBe('audio');
    expect(resolveMediaEmbed('https://cdn.example.com/a.ogg')?.mediaKind).toBe('audio');
    expect(resolveMediaEmbed('https://cdn.example.com/a.m4a')?.mediaKind).toBe('audio');
    expect(resolveMediaEmbed('https://cdn.example.com/a.webm')?.mediaKind).toBe('video');
  });

  it('rejects unsafe, non-http, and unrecognized URLs', () => {
    expect(resolveMediaEmbed('javascript:alert(1)')).toBeNull();
    expect(resolveMediaEmbed('JavaScript:alert(1)')).toBeNull();
    expect(resolveMediaEmbed('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(resolveMediaEmbed('file:///tmp/secret.mp3')).toBeNull();
    expect(resolveMediaEmbed('ftp://cdn.example.com/a.mp4')).toBeNull();
    expect(resolveMediaEmbed('//www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(resolveMediaEmbed('https://evil.example/video/BV1GJ411x7h7')).toBeNull();
    expect(resolveMediaEmbed('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(resolveMediaEmbed('https://music.163.com/#/playlist?id=invalid')).toBeNull();
    expect(resolveMediaEmbed('https://example.com/notes')).toBeNull();
    expect(resolveMediaEmbed('   ')).toBeNull();
  });

  it('round-trips a normalized source URL back to the same embed', () => {
    const first = resolveMediaEmbed('https://youtu.be/dQw4w9WgXcQ?t=12');
    expect(first).toMatchObject(youtube);
    expect(resolveMediaEmbed(first!.sourceUrl)).toEqual(first);
  });
});

describe('suggestedMediaTitle', () => {
  it('uses a Chinese provider label, or the direct file name', () => {
    expect(suggestedMediaTitle(resolveMediaEmbed('https://www.bilibili.com/video/BV1GJ411x7h7')!)).toBe('哔哩哔哩视频');
    expect(suggestedMediaTitle(resolveMediaEmbed('https://youtu.be/dQw4w9WgXcQ')!)).toBe('YouTube 视频');
    expect(suggestedMediaTitle(resolveMediaEmbed('https://music.163.com/song?id=186016')!)).toBe('网易云音乐');
    expect(suggestedMediaTitle(resolveMediaEmbed('https://cdn.example.com/%E5%A4%9C%E6%9B%B2.mp3')!)).toBe('夜曲');
  });
});

describe('MediaCard', () => {
  it('shows the link field and local upload action before a source is set', () => {
    const html = renderToStaticMarkup(createElement(MediaCard, { card: mediaCard() }));
    expect(html).toContain('粘贴 B 站、YouTube、网易云或音视频直链');
    expect(html).toContain('上传本地音频/视频');
    expect(html).toContain('嵌入');
    expect(html).not.toContain('<iframe');
  });

  it('renders a 16:9 video iframe and an external link for a saved YouTube URL', () => {
    const html = renderToStaticMarkup(createElement(MediaCard, { card: mediaCard({
      mediaKind: 'video', url: 'https://youtu.be/dQw4w9WgXcQ', title: '夜曲', width: 360,
    }) }));
    expect(html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ"');
    expect(html).toContain('aspect-video');
    expect(html).toContain('夜曲');
    expect(html).toContain('打开原链接');
    expect(html).toContain('href="https://youtu.be/dQw4w9WgXcQ"');
    expect(html).toContain('aria-label="更换链接"');
    expect(html).toContain('aria-label="上传本地音频/视频"');
  });

  it('renders the compact NetEase player instead of a video frame', () => {
    const html = renderToStaticMarkup(createElement(MediaCard, { card: mediaCard({
      url: 'https://music.163.com/song?id=186016', title: '夜曲',
    }) }));
    expect(html).toContain('src="https://music.163.com/outchain/player?type=2&amp;id=186016&amp;auto=0&amp;height=66"');
    expect(html).toContain('height:66px');
    expect(html).not.toContain('aspect-video');
  });
});

describe('classifyLocalMedia', () => {
  it('trusts audio and video MIME types and falls back to the file extension', () => {
    expect(classifyLocalMedia('a.bin', 'audio/mpeg; codecs=mp3')).toEqual({ mediaKind: 'audio', mimeType: 'audio/mpeg' });
    expect(classifyLocalMedia('clip', 'video/mp4')).toEqual({ mediaKind: 'video', mimeType: 'video/mp4' });
    expect(classifyLocalMedia('song.m4a', '')).toEqual({ mediaKind: 'audio', mimeType: 'audio/mp4' });
    expect(classifyLocalMedia('notes.txt', 'text/plain')).toBeNull();
  });
});

describe('shared media links', () => {
  it.each([
    ['v.qq.com/x/cover/abc/m0034abcd12.html', 'v.qq.com/txp/iframe/player.html?vid=m0034abcd12'],
    ['v.youku.com/v_show/id_XMzg0MTE2NjAxNg==.html', 'player.youku.com/embed/XMzg0MTE2NjAxNg=='],
    ['www.douyin.com/video/7356906132482428172', 'open.douyin.com/player/video?vid=7356906132482428172&autoplay=0'],
    ['www.ixigua.com/6803260807372079623', 'www.ixigua.com/iframe/6803260807372079623?autoplay=0'],
    ['www.acfun.cn/v/ac47421657', 'www.acfun.cn/player/ac47421657'],
    ['bilibili.com/video/av123?p=3', 'player.bilibili.com/player.html?aid=123&page=3&autoplay=0'],
    ['music.163.com/#/playlist?id=186016', 'music.163.com/outchain/player?type=0&id=186016&auto=0&height=430'],
    ['music.163.com/album?id=12', 'music.163.com/outchain/player?type=1&id=12&auto=0&height=430'],
    ['y.qq.com/n/ryqq/songDetail/127570280', 'i.y.qq.com/n2/m/outchain/player/index.html?songid=127570280&songtype=0'],
    ['www.ximalaya.com/album/22061685', 'www.ximalaya.com/thirdparty/player/album/player.html?id=22061685&type=red'],
    ['open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=abc', 'open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'],
    ['soundcloud.com/user/song?si=abc', 'w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fuser%2Fsong&auto_play=false'],
    ['music.apple.com/cn/album/demo/123?i=456&l=en', 'embed.music.apple.com/cn/album/demo/123?i=456'],
    ['podcasts.apple.com/us/podcast/demo/id123?i=456', 'embed.podcasts.apple.com/us/podcast/demo/id123?i=456'],
    ['www.mixcloud.com/user/mix/', 'www.mixcloud.com/widget/iframe/?hide_cover=1&feed=%2Fuser%2Fmix%2F'],
    ['vimeo.com/123456/ab12345678', 'player.vimeo.com/video/123456?h=ab12345678'],
    ['www.tiktok.com/@demo/video/7356906132482428172', 'www.tiktok.com/player/v1/7356906132482428172'],
    ['geo.dailymotion.com/player/abc.html?video=x7abc', 'geo.dailymotion.com/player/abc.html?video=x7abc'],
    ['deezer.com/en/track/2636103722', 'widget.deezer.com/widget/dark/track/2636103722'],
    ['youtube.com/live/dQw4w9WgXcQ', 'www.youtube.com/embed/dQw4w9WgXcQ'],
    ['youtube.com/playlist?list=PL123456789', 'www.youtube.com/embed/videoseries?list=PL123456789'],
    ['example.org/demo.flac', 'example.org/demo.flac'],
  ])('constructs and restores the player for %s', (url, expected) => {
    const result = resolveMediaLink(url);
    expect(result?.embedUrl).toBe('https://' + expected);
    expect(resolveMediaLink(result!.sourceUrl)).toEqual(result);
  });

  it.each(['分享 https://v.douyin.com/xyz/ 复制', 'b23.tv/xyz', 'dai.ly/x7abc', 'y.qq.com/n/ryqq/songDetail/abc123',
    'www.xiaoyuzhoufm.com/episode/123', 'www.iqiyi.com/v_test.html', 'vm.tiktok.com/abc/'])('preserves %s for external playback', raw => {
    const item = resolveMediaLink(raw)!;
    expect(item.provider).toBe('external');
    const html = renderToStaticMarkup(createElement(MediaCard, { card: mediaCard({ url: item.sourceUrl }) }));
    expect(html).toContain('原站播放');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('操作播放器');
  });

  it.each(['https://v.qq.com.evil.example/x/page/m0034abcd12.html', 'https://me:pwd@b23.tv/abc',
    'javascript: https://b23.tv/abc', '<iframe src="https://vimeo.com/123">', 'https://b23.tv/a https://b23.tv/b',
    'https://example.org/something'])('rejects unsafe or ambiguous input %s', raw => {
    expect(resolveMediaLink(raw)).toBeNull();
  });
});
