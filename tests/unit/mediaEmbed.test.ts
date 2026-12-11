import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MediaCard } from '../../src/components/cards/MediaCard';
import { classifyLocalMedia, resolveMediaEmbed, suggestedMediaTitle } from '../../src/lib/mediaEmbed';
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
    expect(resolveMediaEmbed('https://music.163.com/#/playlist?id=186016')).toBeNull();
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
    expect(html).toContain('h-[66px]');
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
