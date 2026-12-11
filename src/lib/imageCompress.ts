import { readBackupData } from './idb';

const DEFAULT_MAX_EDGE = 2400;
const DEFAULT_QUALITY = 0.85;
const DEFAULT_MIN_BYTES = 400 * 1024;
const UNITS = ['B', 'KB', 'MB', 'GB'] as const;

export interface CompressOptions {
  maxEdge?: number;
  quality?: number;
  minBytesToCompress?: number;
}

export interface LocalStorageStats {
  boardCount: number;
  cardCount: number;
  imageCount: number;
  totalAssetBytes: number;
}

function finite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/** Longest edge is capped at `maxEdge`. Aspect ratio is preserved and images are never upscaled. */
export function computeScaledDimensions(width: number, height: number, maxEdge = DEFAULT_MAX_EDGE): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isFinite(maxEdge) || maxEdge <= 0) {
    return { width: 0, height: 0 };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);
  if (scaledWidth <= 0 || scaledHeight <= 0) return { width: 0, height: 0 };
  const cap = Math.floor(maxEdge);
  return { width: Math.min(scaledWidth, cap), height: Math.min(scaledHeight, cap) };
}

export function formatBytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let value = safe;
  let unit = 0;
  while (unit < UNITS.length - 1 && value >= 1024) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${Math.round(value)} ${UNITS[unit]}`;
  let rounded = Math.round(value * 10) / 10;
  if (rounded >= 1024 && unit < UNITS.length - 1) {
    rounded = Math.round((rounded / 1024) * 10) / 10;
    unit += 1;
  }
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} ${UNITS[unit]}`;
}

function mime(type: string): string {
  return type.split(';', 1)[0].trim().toLowerCase();
}

interface Raster {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose(): void;
}

async function openRaster(file: Blob): Promise<Raster> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, dispose: () => bitmap.close() };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') throw new Error('Image decoding is unavailable');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, dispose: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function paint(source: CanvasImageSource, width: number, height: number): OffscreenCanvas | HTMLCanvasElement | null {
  const draw = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null) => {
    if (!ctx) return false;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    return true;
  };
  try {
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(width, height);
      return draw(canvas.getContext('2d')) ? canvas : null;
    }
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return draw(canvas.getContext('2d')) ? canvas : null;
  } catch {
    return null;
  }
}

function blobFromCanvas(canvas: OffscreenCanvas | HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  const usable = (blob: Blob | null) => blob && blob.type === type && blob.size > 0 ? blob : null;
  if (typeof OffscreenCanvas === 'function' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type, quality }).then(usable, () => null);
  }
  if (!(canvas instanceof HTMLCanvasElement)) return Promise.resolve(null);
  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(usable(blob)), type, quality);
  });
}

export async function compressImageBlob(file: Blob, opts?: CompressOptions): Promise<Blob> {
  const type = mime(file.type);
  if (type === 'image/gif' || type === 'image/svg+xml' || file.size === 0) return file;

  const maxEdge = finite(opts?.maxEdge, DEFAULT_MAX_EDGE);
  const quality = Math.min(1, Math.max(0, finite(opts?.quality, DEFAULT_QUALITY)));
  const minBytes = finite(opts?.minBytesToCompress, DEFAULT_MIN_BYTES);
  let raster: Raster;
  try {
    raster = await openRaster(file);
  } catch {
    return file;
  }

  try {
    if (raster.width <= 0 || raster.height <= 0) return file;
    const oversized = raster.width > maxEdge || raster.height > maxEdge;
    if (!oversized && file.size <= minBytes) return file;
    const scaled = computeScaledDimensions(raster.width, raster.height, maxEdge);
    if (scaled.width <= 0 || scaled.height <= 0) return file;
    const canvas = paint(raster.source, scaled.width, scaled.height);
    if (!canvas) return file;
    const webp = await blobFromCanvas(canvas, 'image/webp', quality);
    if (webp && webp.size < file.size) return webp;
    const jpeg = await blobFromCanvas(canvas, 'image/jpeg', quality);
    if (jpeg && jpeg.size < file.size) return jpeg;
    return file;
  } catch {
    return file;
  } finally {
    raster.dispose();
  }
}

export async function getLocalStorageStats(): Promise<LocalStorageStats> {
  const { snapshot, assets } = await readBackupData();
  const boards = snapshot?.boards ?? {};
  const cards = snapshot?.cards ?? {};
  let imageCount = 0;
  for (const card of Object.values(cards)) if (card.type === 'image') imageCount += 1;
  let totalAssetBytes = 0;
  for (const asset of assets ?? []) totalAssetBytes += asset.blob?.size ?? 0;
  return {
    boardCount: Object.keys(boards).length,
    cardCount: Object.keys(cards).length,
    imageCount,
    totalAssetBytes,
  };
}
