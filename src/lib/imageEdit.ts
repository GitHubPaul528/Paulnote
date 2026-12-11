import type { ImageStroke } from '../types/workspace';

const MIN_CROP = 0.05;

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageEditOptions {
  rotationDeg: number;
  flipH: boolean;
  flipV: boolean;
  crop?: CropRect | null;
}

export type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function quarterTurns(rotationDeg: number): number {
  if (!Number.isFinite(rotationDeg)) return 0;
  return ((Math.round(rotationDeg / 90) % 4) + 4) % 4;
}

/** Clamps a normalized crop box into [0, 1] and keeps each edge at least 5%. */
export function normalizeCropRect(rect: CropRect): CropRect {
  const width = clamp(finite(rect.width, MIN_CROP), MIN_CROP, 1);
  const height = clamp(finite(rect.height, MIN_CROP), MIN_CROP, 1);
  return {
    x: clamp(finite(rect.x, 0), 0, 1 - width),
    y: clamp(finite(rect.y, 0), 0, 1 - height),
    width,
    height,
  };
}

export function applyCropDrag(crop: CropRect, handle: CropHandle, dx: number, dy: number): CropRect {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return normalizeCropRect(crop);
  const next = { ...crop };
  if (handle === 'move') {
    next.x += dx;
    next.y += dy;
  } else {
    if (handle === 'nw' || handle === 'sw') {
      next.x += dx;
      next.width -= dx;
    }
    if (handle === 'ne' || handle === 'se') next.width += dx;
    if (handle === 'nw' || handle === 'ne') {
      next.y += dy;
      next.height -= dy;
    }
    if (handle === 'sw' || handle === 'se') next.height += dy;
  }
  return normalizeCropRect(next);
}

/** Pixel size after clockwise rotation and an optional normalized crop. */
export function transformedDimensions(width: number, height: number, rotationDeg: number, crop?: CropRect | null): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { width: 0, height: 0 };
  const swapped = quarterTurns(rotationDeg) % 2 === 1;
  const rotatedWidth = swapped ? height : width;
  const rotatedHeight = swapped ? width : height;
  const box = crop ? normalizeCropRect(crop) : FULL_CROP;
  return {
    width: Math.max(1, Math.round(rotatedWidth * box.width)),
    height: Math.max(1, Math.round(rotatedHeight * box.height)),
  };
}

function formatCoord(value: number): string {
  const rounded = Math.round(clamp(value, 0, 1) * 10000) / 10000;
  return String(rounded);
}

/** Smooth quadratic path through normalized stroke points. */
export function strokePointsToSvgPath(points: Array<{ x: number; y: number }>): string {
  const usable = points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (usable.length === 0) return '';
  const commands = [`M ${formatCoord(usable[0].x)} ${formatCoord(usable[0].y)}`];
  if (usable.length === 1) return commands[0];
  if (usable.length === 2) {
    commands.push(`L ${formatCoord(usable[1].x)} ${formatCoord(usable[1].y)}`);
    return commands.join(' ');
  }
  for (let index = 1; index < usable.length - 1; index += 1) {
    const control = usable[index];
    const next = usable[index + 1];
    commands.push(`Q ${formatCoord(control.x)} ${formatCoord(control.y)} ${formatCoord((control.x + next.x) / 2)} ${formatCoord((control.y + next.y) / 2)}`);
  }
  const last = usable[usable.length - 1];
  commands.push(`L ${formatCoord(last.x)} ${formatCoord(last.y)}`);
  return commands.join(' ');
}

export function sanitizeStrokes(strokes: ImageStroke[]): ImageStroke[] {
  return strokes.flatMap(stroke => {
    if (typeof stroke.id !== 'string' || stroke.id.length === 0 || stroke.id in Object.prototype) return [];
    if (typeof stroke.color !== 'string' || stroke.color.length === 0 || stroke.color.length > 32) return [];
    if (!Number.isFinite(stroke.width) || stroke.width <= 0) return [];
    const points = stroke.points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y)).map(point => ({
      x: clamp(point.x, 0, 1),
      y: clamp(point.y, 0, 1),
    }));
    if (points.length === 0) return [];
    return [{ id: stroke.id, color: stroke.color, width: stroke.width, points }];
  });
}

function rotateNormalized(x: number, y: number, turns: number): { x: number; y: number } {
  let px = x;
  let py = y;
  for (let turn = 0; turn < turns; turn += 1) {
    const nextX = 1 - py;
    py = px;
    px = nextX;
  }
  return { x: px, y: py };
}

/** Moves existing strokes into the edited image so they stay on the same pixels. */
export function remapAnnotations(strokes: ImageStroke[] | undefined, options: ImageEditOptions): ImageStroke[] | undefined {
  if (!strokes) return undefined;
  const turns = quarterTurns(options.rotationDeg);
  const box = options.crop ? normalizeCropRect(options.crop) : FULL_CROP;
  const scale = 1 / Math.sqrt(box.width * box.height);
  const mapped = strokes.flatMap(stroke => {
    const mappedPoints = stroke.points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y)).map(point => {
      const rotated = rotateNormalized(point.x, point.y, turns);
      const x = options.flipH ? 1 - rotated.x : rotated.x;
      const y = options.flipV ? 1 - rotated.y : rotated.y;
      return { x: (x - box.x) / box.width, y: (y - box.y) / box.height };
    });
    const inside = mappedPoints.some(point => point.x >= -0.02 && point.x <= 1.02 && point.y >= -0.02 && point.y <= 1.02);
    if (!inside) return [];
    return [{ ...stroke, width: stroke.width * scale, points: mappedPoints.map(point => ({ x: clamp(point.x, 0, 1), y: clamp(point.y, 0, 1) })) }];
  });
  return sanitizeStrokes(mapped);
}

function distanceSquared(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  if (length === 0) return (x - ax) ** 2 + (y - ay) ** 2;
  const t = clamp(((x - ax) * dx + (y - ay) * dy) / length, 0, 1);
  return (ax + t * dx - x) ** 2 + (ay + t * dy - y) ** 2;
}

export function strokeHitsPoint(stroke: Pick<ImageStroke, 'width' | 'points'>, x: number, y: number, yScale = 1): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y) || stroke.points.length === 0) return false;
  const scale = Number.isFinite(yScale) && yScale > 0 ? yScale : 1;
  const reach = Math.max(0.02, stroke.width * 0.5 + 0.008);
  const limit = reach * reach;
  const sy = (value: number) => value * scale;
  const points = stroke.points;
  if (points.length === 1) return (points[0].x - x) ** 2 + (sy(points[0].y) - sy(y)) ** 2 <= limit;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (distanceSquared(x, sy(y), previous.x, sy(previous.y), current.x, sy(current.y)) <= limit) return true;
  }
  return false;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') throw new Error('Image decoding is unavailable');
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function exportTypes(sourceType: string): string[] {
  const type = sourceType.split(';', 1)[0].trim().toLowerCase();
  if (type === 'image/png') return ['image/png', 'image/webp'];
  if (type === 'image/webp') return ['image/webp', 'image/png'];
  return ['image/webp', 'image/png'];
}

function canvasToBlob(canvas: OffscreenCanvas | HTMLCanvasElement, type: string): Promise<Blob | null> {
  const usable = (blob: Blob | null) => blob && blob.size > 0 ? blob : null;
  if (typeof OffscreenCanvas === 'function' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type, quality: 0.92 }).then(usable, () => null);
  }
  if (!(canvas instanceof HTMLCanvasElement)) return Promise.resolve(null);
  return new Promise(resolve => {
    canvas.toBlob(blob => resolve(usable(blob)), type, 0.92);
  });
}

async function encodeCanvas(canvas: OffscreenCanvas | HTMLCanvasElement, sourceType: string): Promise<Blob> {
  for (const type of exportTypes(sourceType)) {
    const blob = await canvasToBlob(canvas, type);
    if (blob) return blob;
  }
  throw new Error('Could not encode image');
}

/**
 * Draws clockwise rotation, then view-space flips, then the normalized crop.
 * Canvas multiplies on the right, so the last transform hits the source pixels first.
 */
export async function renderEditedImageBlob(sourceBlob: Blob, options: ImageEditOptions): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await decodeImage(sourceBlob);
  try {
    const size = transformedDimensions(image.width, image.height, options.rotationDeg, options.crop);
    if (size.width <= 0 || size.height <= 0) throw new Error('Invalid image');
    const turns = quarterTurns(options.rotationDeg);
    const rotatedWidth = turns % 2 === 1 ? image.height : image.width;
    const rotatedHeight = turns % 2 === 1 ? image.width : image.height;
    const crop = options.crop ? normalizeCropRect(options.crop) : FULL_CROP;
    let canvas: OffscreenCanvas | HTMLCanvasElement;
    let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (typeof OffscreenCanvas === 'function') {
      const offscreen = new OffscreenCanvas(size.width, size.height);
      canvas = offscreen;
      ctx = offscreen.getContext('2d');
    } else if (typeof document !== 'undefined') {
      const element = document.createElement('canvas');
      element.width = size.width;
      element.height = size.height;
      canvas = element;
      ctx = element.getContext('2d');
    } else {
      throw new Error('Canvas unavailable');
    }
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(-crop.x * rotatedWidth, -crop.y * rotatedHeight);
    ctx.translate(rotatedWidth / 2, rotatedHeight / 2);
    ctx.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
    ctx.rotate((turns * Math.PI) / 2);
    ctx.translate(-image.width / 2, -image.height / 2);
    ctx.drawImage(image.source, 0, 0);
    const blob = await encodeCanvas(canvas, sourceBlob.type || 'image/png');
    return { blob, width: size.width, height: size.height };
  } finally {
    image.close();
  }
}
