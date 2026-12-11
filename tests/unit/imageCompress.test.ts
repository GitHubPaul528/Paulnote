import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { putAsset, replaceWorkspace } from '../../src/lib/idb';
import { compressImageBlob, computeScaledDimensions, formatBytes, getLocalStorageStats } from '../../src/lib/imageCompress';
import { createSeed } from '../../src/store/seed';
import type { ImageCard, NoteCard } from '../../src/types/workspace';

describe('computeScaledDimensions', () => {
  it('scales a landscape image down to the long edge', () => {
    expect(computeScaledDimensions(4800, 1800)).toEqual({ width: 2400, height: 900 });
  });

  it('scales a portrait image down to the long edge', () => {
    expect(computeScaledDimensions(900, 4800)).toEqual({ width: 450, height: 2400 });
  });

  it('keeps images that already fit inside the max edge', () => {
    expect(computeScaledDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(computeScaledDimensions(2400, 1200)).toEqual({ width: 2400, height: 1200 });
    expect(computeScaledDimensions(1000, 500, 1000)).toEqual({ width: 1000, height: 500 });
  });

  it('guards zero, negative, and non-finite dimensions', () => {
    expect(computeScaledDimensions(0, 400)).toEqual({ width: 0, height: 0 });
    expect(computeScaledDimensions(400, 0)).toEqual({ width: 0, height: 0 });
    expect(computeScaledDimensions(-5, 100)).toEqual({ width: 0, height: 0 });
    expect(computeScaledDimensions(Number.NaN, 100)).toEqual({ width: 0, height: 0 });
  });
});

describe('formatBytes', () => {
  it('formats bytes, kilobytes, megabytes, and gigabytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1 MB');
    expect(formatBytes(Math.round(4.2 * 1024 * 1024))).toBe('4.2 MB');
    expect(formatBytes(1024 ** 3)).toBe('1 GB');
    expect(formatBytes(-1)).toBe('0 B');
  });
});

describe('getLocalStorageStats', () => {
  it('counts boards, cards, image cards, and stored asset bytes', async () => {
    const snapshot = createSeed();
    const shared = { boardId: 'home', columnId: null, order: 0, x: 0, y: 0, width: 200, zIndex: 1, createdAt: 1, updatedAt: 1 };
    const note: NoteCard = { ...shared, id: 'note', type: 'note', html: '' };
    const image: ImageCard = { ...shared, id: 'pic', type: 'image', assetId: 'a', caption: '', naturalWidth: 10, naturalHeight: 10 };
    snapshot.cards = { note, pic: image };
    const blob = new Blob([new Uint8Array(2048)], { type: 'image/png' });
    await replaceWorkspace(snapshot, []);
    await putAsset({ id: 'a', mimeType: 'image/png', blob, width: 10, height: 10, createdAt: 1 });
    await expect(getLocalStorageStats()).resolves.toEqual({
      boardCount: 1,
      cardCount: 2,
      imageCount: 1,
      totalAssetBytes: blob.size,
    });
  });
});

describe('compressImageBlob', () => {
  it('passes GIF, SVG, and small rasters through unchanged', async () => {
    const gif = new Blob(['GIF89a'], { type: 'image/gif' });
    const gifUpper = new Blob(['GIF89a'], { type: 'image/GIF' });
    const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' });
    const svgCharset = new Blob(['<svg/>'], { type: 'image/svg+xml;charset=utf-8' });
    const small = new Blob([new Uint8Array(128)], { type: 'image/png' });
    const large = new Blob([new Uint8Array(400 * 1024 + 8)], { type: 'image/jpeg' });

    await expect(compressImageBlob(gif)).resolves.toBe(gif);
    await expect(compressImageBlob(gifUpper)).resolves.toBe(gifUpper);
    await expect(compressImageBlob(svg)).resolves.toBe(svg);
    await expect(compressImageBlob(svgCharset)).resolves.toBe(svgCharset);
    await expect(compressImageBlob(small)).resolves.toBe(small);
    await expect(compressImageBlob(large)).resolves.toBe(large);
  });
});
