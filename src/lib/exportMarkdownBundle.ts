import { Zip, ZipPassThrough } from 'fflate';
import type { BoardId, ImageCard, MediaCard, WorkspaceSnapshot } from '../types/workspace';
import { exportBoardToMarkdown } from './exportBoard';
import { getAsset } from './idb';

type Entities = Pick<WorkspaceSnapshot, 'boards' | 'cards' | 'lines'>;
type AttachmentCard = ImageCard | MediaCard;
type Entry = { path: string; blob: Blob; cards?: AttachmentCard[] };

// Names in a restored workspace need not be valid filenames on the recipient's OS.
// Use only an ordinal and a known file extension. Keep the original labels in Markdown.
const extensions: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/avif': 'avif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/tiff': 'tif',
  'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/heic': 'heic', 'image/heif': 'heif',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/vnd.wave': 'wav',
  'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/aac': 'aac', 'audio/flac': 'flac',
  'audio/x-flac': 'flac', 'audio/opus': 'opus', 'audio/aiff': 'aiff', 'audio/x-aiff': 'aiff',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/ogg': 'ogv', 'video/quicktime': 'mov',
  'video/x-m4v': 'm4v', 'video/mpeg': 'mpg', 'video/x-msvideo': 'avi', 'video/x-matroska': 'mkv',
};

function collectReferences(boardId: BoardId, cards: Entities['cards']) {
  const references = new Map<string, AttachmentCard[]>();
  for (const card of Object.values(cards)) {
    if (card.boardId !== boardId || (card.type !== 'image' && card.type !== 'media')) continue;
    if (card.columnId !== null) {
      const parent = cards[card.columnId];
      if (parent?.boardId !== boardId || parent.type !== 'column') continue;
    }
    if (card.assetId === undefined) continue;
    const referringCards = references.get(card.assetId) ?? [];
    referringCards.push(card);
    references.set(card.assetId, referringCards);
  }
  return references;
}

function cardLabel(card: AttachmentCard) {
  const name = card.type === 'image' ? card.title || card.caption || '图片' : card.title || (card.mediaKind === 'audio' ? '音频' : '视频');
  return '「' + name + '」(' + card.id + ')';
}

async function zipEntries(entries: Entry[]) {
  // Classic ZIP stores 32-bit offsets. Stored entries have a 30-byte local header,
  // a 16-byte data descriptor and a 46-byte central header; both headers include the ASCII path.
  const size = entries.reduce((total, { path, blob }) => total + blob.size + 92 + 2 * path.length, 22);
  if (size >= 0xffffffff || entries.length >= 0xffff) {
    throw new Error('看板超过 ZIP 容量上限，请分板导出。');
  }
  const parts: Blob[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    if (data.length) parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  // Slice large videos so the JavaScript heap never holds the entire input or output archive.
  const chunkSize = 1024 * 1024;
  for (const { path, blob, cards } of entries) {
    const file = new ZipPassThrough(path);
    file.mtime = new Date(2000, 0, 1);
    zip.add(file);
    for (let start = 0; start < blob.size; start += chunkSize) {
      const buffer = await blob.slice(start, start + chunkSize).arrayBuffer().catch(error => {
        if (!cards) throw error;
        throw new Error('附件读取失败，请检查卡片：' + cards.map(cardLabel).join('、'), { cause: error });
      });
      file.push(new Uint8Array(buffer));
    }
    file.push(new Uint8Array(), true);
  }
  zip.end();
  return new Blob(parts, { type: 'application/zip' });
}

export async function exportMarkdownBundle(boardId: BoardId, entities: Entities): Promise<Blob> {
  if (boardId === 'unsorted' || !entities.boards[boardId]) throw new Error('找不到要导出的看板。');
  const references = collectReferences(boardId, entities.cards);
  const paths = new Map<string, string>();
  const entries: Entry[] = [{ path: 'assets/', blob: new Blob() }];
  const unreadable: string[] = [];
  const ids = [...references.keys()].sort();
  for (const [index, id] of ids.entries()) {
    const cards = references.get(id)!;
    const asset = await getAsset(id).catch(error => {
      throw new Error('附件读取失败，请检查卡片：' + cards.map(cardLabel).join('、'), { cause: error });
    });
    if (!asset?.blob?.size) {
      unreadable.push(...cards.map(cardLabel));
      continue;
    }
    const mime = (asset.mimeType || asset.blob.type).split(';')[0].trim().toLowerCase();
    const path = 'assets/' + (index + 1) + '.' + (Object.hasOwn(extensions, mime) ? extensions[mime] : 'bin');
    entries.push({ path, blob: asset.blob, cards });
    paths.set(id, path);
  }
  if (unreadable.length) throw new Error('附件缺失或无法读取，请检查卡片：' + unreadable.join('、'));

  entries.unshift({ path: 'board.md', blob: new Blob([exportBoardToMarkdown(boardId, entities, paths)]) });
  return zipEntries(entries);
}
