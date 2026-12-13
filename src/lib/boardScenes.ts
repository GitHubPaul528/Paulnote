import { z } from 'zod';
import { boardSchema, cardSchema, lineSchema } from './backup';

const stamp = { createdAt: 0, updatedAt: 0 };
function dated(value: unknown) {
  return { ...Object(value), ...stamp };
}
const key = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const schema = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().positive(),
  id: key,
  name: z.string().trim().min(1),
  description: z.string().default(''),
  category: z.enum(['生活', '学习', '工作', '创作']),
  sort: z.number().int(),
  enabled: z.boolean(),
  cover: key.optional(),
  assets: z.record(key, z.object({ file: z.string().regex(/^[a-z0-9_-]+\.jpg$/), alt: z.string() })),
  board: boardSchema.omit({ parentId: true, createdAt: true, updatedAt: true }),
  cards: z.array(z.preprocess(dated, cardSchema)).max(500),
  lines: z.array(z.preprocess(dated, lineSchema)).max(1000),
});
export type Scene = z.output<typeof schema>;

export function checkGraph(boardId: string, cards: Scene['cards'], lines: Scene['lines']) {
  const ids = new Set([boardId]);
  const byId = new Map(cards.map((c) => [c.id, c]));
  function claim(id: string, path: string) {
    if (ids.has(id)) throw Error(path + ' 标识重复');
    ids.add(id);
  }
  const orders = new Map<string, Set<number>>();
  cards.forEach((c, i) => {
    const p = 'cards.' + i + '.';
    claim(c.id, p + 'id');
    if (c.boardId !== boardId) throw Error(p + 'boardId 引用无效');
    if (
      c.width < 32 ||
      c.width > 10000 ||
      (c.minHeight ?? 0) > 10000 ||
      Math.max(Math.abs(c.x), Math.abs(c.y)) > 1e6
    )
      throw Error(p + 'width/x/y 尺寸超限');
    if (c.columnId) {
      if (byId.get(c.columnId)?.type !== 'column') throw Error(p + 'columnId 引用无效');
      const set = orders.get(c.columnId) ?? new Set<number>();
      if (set.has(c.order)) throw Error(p + 'order 重复');
      orders.set(c.columnId, set.add(c.order));
    }
    if (c.type === 'board' || c.type === 'media') throw Error(p + 'type 不支持嵌套看板或媒体');
    if (c.type === 'link' && (c.faviconUrl || !/^https?:\/\//i.test(c.url))) throw Error(p + 'url 非法链接');
    if (
      c.type === 'note' &&
      c.html.replace(/<\/?(?:p|strong|span)>|<br\s*\/?>|<span(?: data-(?:hl|color)="[\w-]+")+>/g, '').includes('<')
    )
      throw Error(p + 'html 非法标记');
    if (c.type === 'image' && c.assetId && [c.naturalWidth, c.naturalHeight].some((n) => n <= 0 || n > 16384))
      throw Error(p + 'naturalWidth/Height 非法尺寸');
    if (
      c.type === 'table' &&
      (!c.headers.length ||
        c.rows.some(
          (row) =>
            row.length !== c.headers.length || row.some((cell) => cell.href && !/^https?:\/\//i.test(cell.href)),
        ))
    )
      throw Error(p + 'rows 表格无效');
    c.labels?.forEach((l) => claim(l.id, p + 'labels.id'));
    if (c.type === 'todo') c.items.forEach((t) => claim(t.id, p + 'items.id'));
    if (c.type === 'image' || c.type === 'sketch')
      (c.type === 'image' ? c.annotations : c.strokes)?.forEach((s) => claim(s.id, p + 'strokes.id'));
  });
  for (const [id, set] of orders)
    if (Math.max(...set) >= set.size) throw Error('cards.' + id + '.order 顺序不连续');
  lines.forEach((l, i) => {
    claim(l.id, 'lines.' + i + '.id');
    if (l.boardId !== boardId || l.fromCardId === l.toCardId || !byId.has(l.fromCardId) || !byId.has(l.toCardId))
      throw Error('lines.' + i + '.fromCardId/toCardId 端点无效');
  });
}

export function parseScene(raw: string, file: string, images: Record<string, string>) {
  if (raw.length > 2_000_000) throw Error('JSON 超出容量');
  const s = schema.parse(JSON.parse(raw));
  if (file !== s.id + '.json' || s.board.id !== s.id) throw Error('board.id 与文件名不符');
  if (s.board.icon.startsWith('asset:')) throw Error('board.icon 需要内置图标');
  checkGraph(s.id, s.cards, s.lines);
  let size = 0;
  for (const [id, a] of Object.entries(s.assets)) {
    const data = images[a.file];
    if (!data?.startsWith('data:image/jpeg;base64,/9j/') || !atob(data.slice(-8)).endsWith('\xff\xd9'))
      throw Error('assets.' + id + '.file (' + a.file + ') 缺失或无效');
    size += data.length;
    if (size > 16000000) throw Error('assets 超出容量');
  }
  if (s.cover && !Object.hasOwn(s.assets, s.cover)) throw Error('cover 引用无效');
  s.cards.forEach((c, i) => {
    if (c.type === 'image' && c.assetId && !Object.hasOwn(s.assets, c.assetId))
      throw Error('cards.' + i + '.assetId 引用无效');
  });
  return s;
}

export function discoverScenes(
  files: Record<string, string>,
  images: Record<string, string>,
  includeDisabled = false,
) {
  const scenes: Scene[] = [],
    errors: string[] = [];
  for (const [file, raw] of Object.entries(files)) {
    try {
      const scene = parseScene(raw, file.split('/').pop()!, images);
      if (scene.enabled || includeDisabled) scenes.push(scene);
    } catch (error) {
      errors.push(file + ' ' + String(error));
    }
  }
  return { scenes: scenes.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id)), errors };
}

type ImageSize = { width: number; height: number };

// Also evaluated in the isolated build browser. Keep this function self-contained.
export async function decodeSceneImage(url: string): Promise<ImageSize | null> {
  try {
    const bytes = Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const { width, height } = image;
    image.close();
    return { width, height };
  } catch {
    return null;
  }
}

export async function discoverVerifiedScenes(
  files: Record<string, string>,
  images: Record<string, string>,
  decode: (url: string) => Promise<ImageSize | null>,
) {
  const { scenes, errors } = discoverScenes(files, images, true);
  const verified: Scene[] = [];
  const sizes = new Map<string, ImageSize | null>();
  for (const scene of scenes) {
    const before = errors.length;
    for (const [key, { file }] of Object.entries(scene.assets)) {
      if (!sizes.has(file)) sizes.set(file, await decode(images[file]));
      const actual = sizes.get(file);
      const field = scene.id + '.json assets.' + key + '.file (' + file + ')';
      if (!actual) {
        errors.push(field + ' 图片无法解码');
        continue;
      }
      scene.cards.forEach((card, index) => {
        if (card.type !== 'image' || card.assetId !== key) return;
        if (card.naturalWidth !== actual.width || card.naturalHeight !== actual.height) {
          errors.push(
            field +
              ' cards.' +
              index +
              '.naturalWidth/naturalHeight 声明 ' +
              card.naturalWidth +
              '×' +
              card.naturalHeight +
              '，实际 ' +
              actual.width +
              '×' +
              actual.height,
          );
        }
      });
    }
    if (scene.enabled && errors.length === before) verified.push(scene);
  }
  return { scenes: verified, errors };
}
