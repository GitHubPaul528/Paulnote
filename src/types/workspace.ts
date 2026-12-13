export type BoardId = string;  // 'home' for root board, 'unsorted' reserved for Unsorted drawer, otherwise nanoid/uuid
export type CardId = string;
export type LineId = string;
export type AssetId = string;

export type CardType =
  | 'note'
  | 'link'
  | 'todo'
  | 'image'
  | 'table'
  | 'board'
  | 'column'
  | 'document'
  | 'heading'
  | 'color'
  | 'media'
  | 'sketch';

export type BoardIconName = string; // Legacy 14 presets or 'lucide:<name>' | 'emoji:<char>' | 'text:<1-2chars>' | 'asset:<assetId>'

export type BoardIconColor = string; // Legacy 8 presets ('slate'|'teal'|'sage'|'rose'|'mauve'|'plum'|'blue'|'amber') or custom '#RRGGBB'

export interface Viewport {
  x: number;    // Pan offset X in screen pixels
  y: number;    // Pan offset Y in screen pixels
  zoom: number; // Clamped to [0.2, 2.0]
}

export interface Board {
  id: BoardId;
  parentId: BoardId | null; // null only for 'home'
  title: string;
  icon: BoardIconName;
  iconColor: BoardIconColor;
  viewport: Viewport;
  createdAt: number;
  updatedAt: number;
}

export type CardTint = `#${string}` | 'default' | import('../lib/palette').PaperTint | `${import('../lib/palette').PaperTint}-soft`;

export interface CardLabel {
  id: string;
  text: string;
  color: string; // Preset name or '#RRGGBB'
}

export interface TextStyle {
  bold?: boolean;
  color?: Exclude<import('../lib/textPalette').TextColor, 'default'>;
  hl?: import('../lib/textPalette').Highlight;
}

export interface BaseCard {
  textStyle?: TextStyle; // Primary title or caption, never the note HTML.
  id: CardId;
  boardId: BoardId;         // Owning board ID ('home', sub-board ID, or 'unsorted')
  columnId: CardId | null;  // Non-null when nested inside a ColumnCard
  order: number;            // Sort order inside Column (0, 1, 2, ...)
  type: CardType;
  x: number;                // World X (used when columnId === null)
  y: number;                // World Y (used when columnId === null)
  width: number;            // Card width in world px
  minHeight?: number;       // Optional user-resized minimum height in world px
  zIndex: number;
  tint?: CardTint;          // Theme preset or exact #RRGGBB background
  topStripColor?: string;   // Optional 3px top accent strip color (Phase 5)
  transparent?: boolean;    // Optional borderless transparent Note mode (Phase 5)
  labels?: CardLabel[];     // Optional compact colored tags (Phase 5)
  lockedPosition?: boolean; // Optional position lock; omitted or false means unlocked
  lockedSize?: boolean;     // Optional size lock; omitted or false means unlocked
  createdAt: number;
  updatedAt: number;
}

export interface NoteCard extends BaseCard {
  type: 'note';
  /** Sanitized HTML subset supporting <p>, <br>, <strong>, <span data-color|data-hl> */
  html: string;
}

export interface LinkCard extends BaseCard {
  type: 'link';
  autoTitle?: boolean;
  titleStyle?: TextStyle;
  url: string;
  title: string;
  hostname: string;
  faviconUrl: string | null;
  description?: string;
}

export interface TodoItem extends TextStyle {
  id: string;
  text: string;
  done: boolean;
  dueDate?: string; // Optional 'YYYY-MM-DD' due date (Phase 5)
}

export interface TodoCard extends BaseCard {
  type: 'todo';
  title: string;
  items: TodoItem[];
}

export interface ImageStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>; // Normalized [0, 1] relative to image box
}

export interface ImageCard extends BaseCard {
  type: 'image';
  titleStyle?: TextStyle;
  title?: string;
  assetId?: AssetId;
  caption: string;
  naturalWidth: number;
  naturalHeight: number;
  annotations?: ImageStroke[];
}

export interface TableCell extends TextStyle {
  text: string;
  href?: string; // Optional clickable URL inside cell (e.g., 16Personalities)
}

export interface TableCard extends BaseCard {
  type: 'table';
  headers: string[];
  headerStyles?: TextStyle[];
  rows: TableCell[][];
  columnWidths?: number[];
}

export interface BoardCard extends BaseCard {
  type: 'board';
  targetBoardId: BoardId; // References Board.id
}

export interface ColumnCard extends BaseCard {
  type: 'column';
  columnId: null;         // Columns cannot be nested inside another Column
  title: string;
  collapsed: boolean;
}

export interface DocumentCard extends BaseCard {
  type: 'document';
  titleStyle?: TextStyle;
  title: string;
  body: string; // Markdown / plain prose long-form document
  viewMode: 'icon' | 'card';
  caption?: string;
}

export interface HeadingCard extends BaseCard {
  type: 'heading';
  text: string;
  level: 1 | 2 | 3;
  align: 'left' | 'center' | 'right';
}

export interface ColorCard extends BaseCard {
  type: 'color';
  hex: string; // '#RRGGBB'
  name: string;
}

export interface MediaCard extends BaseCard {
  type: 'media';
  autoTitle?: boolean;
  titleStyle?: TextStyle; // textStyle remains the caption style.
  mediaKind: 'audio' | 'video';
  url: string;
  assetId?: AssetId;
  title: string;
  caption?: string;
}

export interface SketchCard extends BaseCard {
  type: 'sketch';
  strokes: ImageStroke[];
  caption?: string;
  transparent?: boolean;
}

export type Card =
  | NoteCard
  | LinkCard
  | TodoCard
  | ImageCard
  | TableCard
  | BoardCard
  | ColumnCard
  | DocumentCard
  | HeadingCard
  | ColorCard
  | MediaCard
  | SketchCard;

export type LineStyle = 'straight' | 'curved';
export type LineEndMarker = 'none' | 'arrow';

export interface LineAnchor {
  side: 'top' | 'right' | 'bottom' | 'left';
  ratio: number;
}

export interface ConnectorLine {
  startAnchor?: LineAnchor;
  endAnchor?: LineAnchor;
  id: LineId;
  boardId: BoardId;
  fromCardId: CardId;     // May reference a free card, Column, or card nested inside a Column
  toCardId: CardId;       // May reference a free card, Column, or card nested inside a Column
  style: LineStyle;
  startMarker?: LineEndMarker;
  endMarker: LineEndMarker;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;   // 1.5 | 2.5 | 4
  label?: string;
  curveOffset?: number;   // Perpendicular control offset in world px for 'curved' style
  createdAt: number;
  updatedAt: number;
}

export interface TrashEntry {
  id: string;
  deletedAt: number;
  originBoardId: BoardId;
  originBoardTitle: string;
  summary: string;
  rootCardIds: CardId[];
  boards: Record<BoardId, Board>;
  cards: Record<CardId, Card>;
  lines: Record<LineId, ConnectorLine>;
}

export interface WorkspaceSnapshot {
  schemaVersion: 1;
  boards: Record<BoardId, Board>;
  cards: Record<CardId, Card>;
  lines: Record<LineId, ConnectorLine>;
  trash?: TrashEntry[];
  updatedAt: number;
}

export interface StoredAsset {
  id: AssetId;
  mimeType: string;
  blob: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export interface PaulnoteBackupFile {
  app: 'paulnote';
  schemaVersion: 1;
  exportedAt: number;
  snapshot: WorkspaceSnapshot;
  assets: Array<{
    id: AssetId;
    mimeType: string;
    width: number;
    height: number;
    dataUrl: string; // Base64 DataURL for 100% self-contained portability
  }>;
}

export const LOCAL_VIEW_PREFS_META_KEY = 'localViewPreferences';

export interface LocalViewPreferences {
  focusMode?: boolean;
  lowZoomDetail?: 'auto' | 'always';
  boardReturnViewports?: Record<BoardId, Viewport>;
  collapsedTodoCardIds?: CardId[];
}

export type CardTransactionOp =
  | {
      op: 'create';
      cardType: CardType;
      boardId?: BoardId;
      columnId?: CardId | null;
      x?: number;
      y?: number;
      initialData?: Partial<Card>;
      id?: CardId;
    }
  | {
      op: 'update';
      cardId: CardId;
      patch: Partial<Card>;
    }
  | {
      op: 'replace';
      cardId: CardId;
      nextCard: Card;
    }
  | {
      op: 'delete';
      cardIds: CardId[];
      mode?: 'trash' | 'hard';
    }
  | {
      op: 'createLine';
      fromCardId: CardId;
      toCardId: CardId;
      style?: LineStyle;
      patch?: Partial<Pick<ConnectorLine, 'startMarker' | 'endMarker' | 'color' | 'dashed' | 'strokeWidth' | 'label' | 'curveOffset' | 'startAnchor' | 'endAnchor'>>;
    }
  | {
      op: 'updateLine';
      lineId: LineId;
      patch: Partial<Pick<ConnectorLine, 'fromCardId' | 'toCardId' | 'style' | 'startMarker' | 'endMarker' | 'color' | 'dashed' | 'strokeWidth' | 'label' | 'curveOffset' | 'startAnchor' | 'endAnchor'>>;
    }
  | {
      op: 'deleteLine';
      lineId: LineId;
    };

export interface CardTransactionOptions {
  recordHistory?: boolean;
  historyKey?: string;
  selectCardIds?: CardId[] | 'created';
}

export type CardTransactionErrorCode =
  | 'WORKSPACE_UNAVAILABLE'
  | 'EMPTY_TRANSACTION'
  | 'INVALID_CARD'
  | 'INVALID_PARENT'
  | 'CARD_NOT_FOUND'
  | 'CARD_LOCKED'
  | 'TYPE_MISMATCH'
  | 'INVALID_LINE'
  | 'LINE_NOT_FOUND'
  | 'ASSET_CONFLICT'
  | 'INVARIANT_VIOLATION';

export type CardTransactionResult =
  | { ok: true; createdCardIds: CardId[]; createdLineIds: LineId[]; affectedCardIds: CardId[] }
  | { ok: false; error: CardTransactionErrorCode; failedIndex: number; message: string };
