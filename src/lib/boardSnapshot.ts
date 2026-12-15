import type { Board, BoardCard, Card, ConnectorLine, StoredAsset, WorkspaceSnapshot } from '../types/workspace';
import { BOARD_ENTRY_WIDTH } from './boardScenePlacement';
import { defaultSample } from './palette';
import { decodeSceneImage, discoverVerifiedScenes, discoverScenes, parseScene, type Scene } from './boardScenes';
import { getAsset } from './idb';

const files = import.meta.glob<string>('../templates/boards/*.json', {
  eager: true,
  import: 'default',
  query: '?raw',
});
const images = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../templates/assets/*.jpg', { eager: true, import: 'default', query: '?scene' }),
  ).map(([file, url]) => [file.split('/').pop()!, url]),
);
// Production bundles have already been decoded by the build check.
export const catalog =
  import.meta.env.DEV && typeof createImageBitmap === 'function'
    ? await discoverVerifiedScenes(files, images, decodeSceneImage)
    : discoverScenes(files, images);
export function coverURL(scene: Scene) {
  return scene.cover ? images[scene.assets[scene.cover].file] : undefined;
}

export interface ScenePlan {
  board: Board;
  entry: BoardCard;
  cards: Card[];
  lines: ConnectorLine[];
  assets: StoredAsset[];
}

function remapChildren(card: Card, next: () => string) {
  const assign = (item: { id: string }) => {
    item.id = next();
  };
  card.labels?.forEach(assign);
  if (card.type === 'todo') card.items.forEach(assign);
  if (card.type === 'image') card.annotations?.forEach(assign);
  if (card.type === 'sketch') card.strokes.forEach(assign);
}

function clearContent(c: Card) {
  delete c.labels;
  switch (c.type) {
    case 'note':
      c.html = '';
      break;
    case 'todo':
      c.title = '';
      c.items = [];
      break;
    case 'table':
      c.rows = c.rows.map((row) => row.map(() => ({ text: '' })));
      break;
    case 'image':
      delete c.annotations;
      delete c.assetId;
      delete c.title;
      c.caption = '';
      c.naturalWidth = c.naturalHeight = 0;
      break;
    case 'color':
      c.name = '';
      c.hex = defaultSample.hex;
      break;
    case 'document':
      c.title = c.body = '';
      delete c.caption;
      break;
    case 'heading':
      c.text = '';
      break;
    case 'link':
      c.title = c.url = c.hostname = '';
      delete c.description;
      break;
    case 'sketch':
      c.strokes = [];
      delete c.caption;
      break;
  }
}

export async function prepareBoardScene(
  scene: Scene,
  mode: 'copy' | 'structure',
  parentBoardId: string,
  resources = images,
): Promise<ScenePlan> {
  const s = parseScene(JSON.stringify(scene), scene.id + '.json', resources);
  const fresh = () => crypto.randomUUID();
  const now = Date.now(),
    stamp = { createdAt: now, updatedAt: now };
  const board: Board = { ...s.board, id: fresh(), parentId: parentBoardId, ...stamp };
  const empty = mode === 'structure';
  if (empty) board.title = s.name;
  const entry: BoardCard = {
    id: fresh(),
    boardId: parentBoardId,
    targetBoardId: board.id,
    type: 'board',
    columnId: null,
    order: 0,
    x: 48,
    y: 48,
    width: BOARD_ENTRY_WIDTH,
    zIndex: 1,
    ...stamp,
  };
  const cards: Card[] = s.cards.filter((c) => !empty || !c.columnId);
  const ids = new Map(cards.map((c) => [c.id, fresh()]));
  const assets = new Map<string, StoredAsset>();
  for (const c of cards) {
    Object.assign(c, stamp, {
      id: ids.get(c.id),
      boardId: board.id,
      columnId: c.columnId ? ids.get(c.columnId) : null,
    });
    if (empty) clearContent(c);
    remapChildren(c, fresh);
    if (c.type === 'image' && c.assetId) {
      if (!assets.has(c.assetId)) {
        const data = resources[s.assets[c.assetId].file];
        const bytes = Uint8Array.from(atob(data.split(',')[1]), (ch) => ch.charCodeAt(0));
        const mimeType = 'image/jpeg',
          blob = new Blob([bytes], { type: mimeType });
        assets.set(c.assetId, {
          id: fresh(),
          blob,
          mimeType,
          width: c.naturalWidth,
          height: c.naturalHeight,
          createdAt: now,
        });
      }
      c.assetId = assets.get(c.assetId)!.id;
    }
  }
  const lines = s.lines
    .filter((l) => ids.has(l.fromCardId) && ids.has(l.toCardId))
    .map((l) => ({
      ...l,
      ...stamp,
      id: fresh(),
      boardId: board.id,
      fromCardId: ids.get(l.fromCardId)!,
      toCardId: ids.get(l.toCardId)!,
      label: empty ? undefined : l.label,
    }));
  return { board, entry, cards, lines, assets: [...assets.values()] };
}

// Maintenance only. Keep binary files separate so the JSON stays editable.
export async function exportBoardScene(
  state: Pick<WorkspaceSnapshot, 'boards' | 'cards' | 'lines'>,
  boardId: string,
  metadata: Pick<Scene, 'id' | 'category' | 'name' | 'revision' | 'sort'>,
) {
  const board = state.boards[boardId];
  const cards = structuredClone(Object.values(state.cards).filter((c) => c.boardId === boardId));
  const used = new Set([metadata.id]);
  function sequence(prefix: string, index = 1) {
    return () => {
      let id: string;
      do {
        id = prefix + index++;
      } while (used.has(id));
      used.add(id);
      return id;
    };
  }
  const cardId = sequence('c'),
    itemId = sequence('item'),
    assetId = sequence('image'),
    lineId = sequence('line', 0);
  const ids = new Map(cards.map((c) => [c.id, cardId()]));
  const assets: Scene['assets'] = {},
    resources: Record<string, Blob> = {},
    urls: Record<string, string> = {};
  const refs = new Map<string, string>();
  for (const c of cards) {
    Object.assign(c, {
      id: ids.get(c.id),
      boardId: metadata.id,
      columnId: c.columnId ? ids.get(c.columnId) : null,
    });
    remapChildren(c, itemId);
    if (c.type === 'link') c.faviconUrl = null;
    if (c.type === 'image' && c.assetId) {
      if (!refs.has(c.assetId)) {
        const asset = await getAsset(c.assetId);
        if (!asset) throw Error('图片资源缺失');
        const key = assetId(),
          file = metadata.id + '-' + key + '.jpg';
        let blob = asset.blob;
        if (blob.type !== 'image/jpeg') {
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          bitmap.close();
          blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        urls[file] = 'data:image/jpeg;base64,' + btoa(binary);
        resources[file] = blob;
        assets[key] = { file, alt: c.caption };
        refs.set(c.assetId, key);
      }
      c.assetId = refs.get(c.assetId);
    }
  }
  const lines = Object.values(state.lines)
    .filter((l) => l.boardId === boardId)
    .map((l) => ({
      ...l,
      id: lineId(),
      boardId: metadata.id,
      fromCardId: ids.get(l.fromCardId),
      toCardId: ids.get(l.toCardId),
    }));
  const result = parseScene(
    JSON.stringify({
      ...metadata,
      schemaVersion: 1,
      enabled: true,
      board: { ...board, id: metadata.id, icon: board.icon.startsWith('asset:') ? 'folder' : board.icon },
      assets,
      cover: Object.keys(assets)[0],
      cards,
      lines,
    }),
    metadata.id + '.json',
    urls,
  );
  const json = JSON.stringify(
    result,
    (key, value) => (['createdAt', 'updatedAt'].includes(key) ? undefined : value),
    2,
  );
  return { json, resources };
}
