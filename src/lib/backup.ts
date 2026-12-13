import { highlights, textColors, type Highlight, type TextColor } from './textPalette';
import { accents } from './palette';
import DOMPurify from 'dompurify';
import { z } from 'zod';
import type { PaulnoteBackupFile, StoredAsset, WorkspaceSnapshot } from '../types/workspace';
import { readBackupData, referencedAssets } from './idb';

const id = z.string().min(1).refine(value => !(value in Object.prototype) && value !== 'prototype');
const number = z.number().finite();
const text = z.string();
const timestamps = { createdAt: number, updatedAt: number };
const presetColor = z.enum(accents);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const boardColor = z.union([presetColor, hexColor]);
const boardIcon = z.string().min(1).max(64);
export const boardSchema = z.object({
  id, parentId: id.nullable(), title: text,
  icon: boardIcon,
  iconColor: boardColor,
  viewport: z.object({ x: number, y: number, zoom: number.min(0.2).max(2) }),
  ...timestamps,
});
const tint = z.enum(['default', 'slate', 'blush', 'sand', 'sage', 'teal', 'sky', 'plum', 'mauve']).or(hexColor.transform(value => value as `#${string}`)).optional();
const cardLabel = z.object({ id, text: text.max(40), color: z.string().min(1).max(32) });
const textStyle = z.object({
  bold: z.boolean().optional(),
  color: z.custom<Exclude<TextColor, 'default'>>(v => typeof v === 'string' && v !== 'default' && Object.hasOwn(textColors, v)).optional(),
  hl: z.custom<Highlight>(v => typeof v === 'string' && Object.hasOwn(highlights, v)).optional(),
});
const base = { textStyle: textStyle.optional(), id, boardId: id, columnId: id.nullable(), order: number.int().nonnegative(),
  x: number, y: number, width: number.positive(), minHeight: number.positive().optional(), zIndex: number, tint,
  topStripColor: z.string().min(1).max(32).optional(), transparent: z.boolean().optional(),
  labels: z.array(cardLabel).optional(), lockedPosition: z.boolean().optional(), lockedSize: z.boolean().optional(), ...timestamps };
const item = textStyle.extend({ id, text, done: z.boolean(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
const cell = textStyle.extend({ text, href: text.optional() });
const imageStroke = z.object({
  id, color: z.string().min(1).max(32), width: number.positive(),
  points: z.array(z.object({ x: number, y: number })),
});
export function sanitizeNote(html: string) {
  if (!html.includes('<') && !html.includes('&')) return html;
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'span'], ALLOWED_ATTR: ['data-color', 'data-hl'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  });
}

export const cardSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('note'), html: text }),
  z.object({ ...base, type: z.literal('link'), autoTitle: z.boolean().optional(), titleStyle: textStyle.optional(), url: text, title: text, hostname: text, faviconUrl: text.nullable(), description: text.optional() }),
  z.object({ ...base, type: z.literal('todo'), title: text, items: z.array(item) }),
  z.object({ ...base, type: z.literal('image'), titleStyle: textStyle.optional(), title: text.optional(), assetId: id.optional(), caption: text, naturalWidth: number.nonnegative(), naturalHeight: number.nonnegative(), annotations: z.array(imageStroke).optional() }),
  z.object({ ...base, type: z.literal('table'), headers: z.array(text), headerStyles: z.array(textStyle).optional(), rows: z.array(z.array(cell)), columnWidths: z.array(number.positive()).optional() }),
  z.object({ ...base, type: z.literal('board'), targetBoardId: id }),
  z.object({ ...base, type: z.literal('column'), columnId: z.null(), title: text, collapsed: z.boolean() }),
  z.object({ ...base, type: z.literal('document'), titleStyle: textStyle.optional(), title: text, body: text, viewMode: z.enum(['icon', 'card']), caption: text.optional() }),
  z.object({ ...base, type: z.literal('heading'), text, level: z.union([z.literal(1), z.literal(2), z.literal(3)]), align: z.enum(['left', 'center', 'right']) }),
  z.object({ ...base, type: z.literal('color'), hex: hexColor, name: text }),
  z.object({ ...base, type: z.literal('media'), autoTitle: z.boolean().optional(), titleStyle: textStyle.optional(), mediaKind: z.enum(['audio', 'video']), url: text, assetId: id.optional(), title: text, caption: text.optional() }),
  z.object({ ...base, type: z.literal('sketch'), strokes: z.array(imageStroke), caption: text.optional(), transparent: z.boolean().optional() }),
]);
const lineAnchor = z.object({ side: z.enum(['top', 'right', 'bottom', 'left']), ratio: number.min(0).max(1) });
export const lineSchema = z.object({ id, boardId: id, fromCardId: id, toCardId: id, style: z.enum(['straight', 'curved']),
  startAnchor: lineAnchor.optional(), endAnchor: lineAnchor.optional(),
  startMarker: z.enum(['none', 'arrow']).optional(), endMarker: z.enum(['none', 'arrow']),
  color: z.string().min(1).max(32).optional(), dashed: z.boolean().optional(), strokeWidth: number.positive().optional(),
  label: text.optional(), curveOffset: number.optional(), ...timestamps });
const trashEntrySchema = z.object({
  id, deletedAt: number, originBoardId: id, originBoardTitle: text, summary: text,
  rootCardIds: z.array(id),
  boards: z.record(id, boardSchema), cards: z.record(id, cardSchema), lines: z.record(id, lineSchema),
});
const snapshotSchema = z.object({ schemaVersion: z.literal(1), boards: z.record(id, boardSchema),
  cards: z.record(id, cardSchema), lines: z.record(id, lineSchema), trash: z.array(trashEntrySchema).optional(), updatedAt: number });
const backupSchema = z.object({
  app: z.literal('paulnote'), schemaVersion: z.literal(1), exportedAt: number, snapshot: snapshotSchema,
  assets: z.array(z.object({ id, mimeType: text.regex(/^[\w.+-]+\/[\w.+-]+$/), width: number.nonnegative(),
    height: number.nonnegative(), dataUrl: text })),
});

function validReferences(snapshot: WorkspaceSnapshot, assets: Set<string>) {
  const { boards, cards, lines } = snapshot;
  for (const id of referencedAssets(snapshot)) {
    if (!assets.has(id)) return false;
  }
  if (boards.home.parentId !== null || Object.hasOwn(boards, 'unsorted')) return false;
  const seenTargets = new Set<string>();
  const orders = new Map<string, Set<number>>();
  for (const [key, card] of Object.entries(cards)) {
    if (key !== card.id || (card.boardId !== 'unsorted' && !Object.hasOwn(boards, card.boardId))) return false;
    if (card.columnId !== null) {
      const parent = cards[card.columnId];
      if (parent?.type !== 'column' || parent.boardId !== card.boardId) return false;
      const siblings = orders.get(parent.id) ?? new Set<number>();
      if (siblings.has(card.order)) return false;
      siblings.add(card.order);
      orders.set(parent.id, siblings);
    }
    if (card.type === 'board') {
      if (boards[card.targetBoardId]?.parentId !== card.boardId || seenTargets.has(card.targetBoardId)) return false;
      seenTargets.add(card.targetBoardId);
    }
  }
  for (const siblings of orders.values()) {
    for (const index of siblings) if (index >= siblings.size) return false;
  }
  const rooted = new Set(['home', 'unsorted']);
  for (const [key, board] of Object.entries(boards)) {
    if (key !== board.id || (key !== 'home' && !seenTargets.has(key))) return false;
    const path = new Set<string>();
    let next = key;
    while (!rooted.has(next)) {
      const parent = boards[next]?.parentId;
      if (!parent || path.has(next)) return false;
      path.add(next);
      next = parent;
    }
    for (const entry of path) rooted.add(entry);
  }
  return Object.entries(lines).every(([key, line]) => key === line.id && line.fromCardId !== line.toCardId &&
    cards[line.fromCardId]?.boardId === line.boardId && cards[line.toCardId]?.boardId === line.boardId);
}

async function toPortableAsset(asset: StoredAsset) {
  const bytes = new Uint8Array(await asset.blob.arrayBuffer());
  const chunks: string[] = [];
  // A multiple of three keeps independently encoded chunks free of intermediate padding.
  const chunkSize = 3 * 8192;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))));
  }
  return { id: asset.id, width: asset.width, height: asset.height, mimeType: asset.mimeType,
    dataUrl: 'data:' + asset.mimeType + ';base64,' + chunks.join('') };
}

export async function exportBackupJSON() {
  const { snapshot, assets } = await readBackupData();
  const available = new Set(assets.map(asset => asset.id));
  for (const id of referencedAssets(snapshot)) {
    if (!available.has(id)) throw new Error('Missing asset: ' + id);
  }
  const backup: PaulnoteBackupFile = { app: 'paulnote', schemaVersion: 1, exportedAt: Date.now(),
    snapshot, assets: await Promise.all(assets.map(toPortableAsset)) };
  return JSON.stringify(backup);
}

type ImportResult = { ok: true; snapshot: WorkspaceSnapshot; assets: StoredAsset[] }
  | { ok: false; error: 'INVALID_JSON' | 'UNSUPPORTED_SCHEMA' | 'MISSING_ROOT_BOARD' };

export function importBackupJSON(jsonText: string): ImportResult {
  const invalid = { ok: false, error: 'INVALID_JSON' } as const;
  try {
    const raw = JSON.parse(jsonText);
    if (raw?.app !== 'paulnote' || typeof raw.schemaVersion !== 'number') return invalid;
    if (raw.schemaVersion !== 1 || (typeof raw.snapshot?.schemaVersion === 'number' && raw.snapshot.schemaVersion !== 1)) {
      return { ok: false, error: 'UNSUPPORTED_SCHEMA' };
    }
    if (raw.snapshot?.boards && !Object.hasOwn(raw.snapshot.boards, 'home')) return { ok: false, error: 'MISSING_ROOT_BOARD' };
    const parsed = backupSchema.safeParse(raw);
    if (!parsed.success) return invalid;
    const { snapshot, assets: files } = parsed.data;
    const ids = new Set(files.map(file => file.id));
    if (ids.size !== files.length || !validReferences(snapshot, ids)) return invalid;
    for (const card of Object.values(snapshot.cards)) {
      if (card.type === 'note') card.html = sanitizeNote(card.html);
    }
    const assets: StoredAsset[] = [];
    for (const file of files) {
      const prefix = 'data:' + file.mimeType + ';base64,';
      if (!file.dataUrl.startsWith(prefix)) return invalid;
      const encoded = file.dataUrl.slice(prefix.length);
      const binary = atob(encoded);
      if (btoa(binary) !== encoded) return invalid;
      const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      assets.push({ id: file.id, width: file.width, height: file.height, mimeType: file.mimeType,
        blob: new Blob([bytes], { type: file.mimeType }), createdAt: parsed.data.exportedAt });
    }
    return { ok: true, snapshot, assets };
  } catch {
    return invalid;
  }
}
