# Paulnote — Data Contracts, Store API & Persistence Schema

> **Frozen Shared Contract** — Owned exclusively by the Lead.  
> Implemented verbatim in `src/types/workspace.ts`, `src/lib/idb.ts`, `src/lib/backup.ts`, and `src/store/useWorkspaceStore.ts` during `P0-01`.

## 1. Core Entity Types (`src/types/workspace.ts`)

```ts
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
  | 'column';

export type BoardIconName =
  | 'folder'
  | 'book'
  | 'music'
  | 'chef'
  | 'pen'
  | 'palette'
  | 'train'
  | 'tv'
  | 'brain'
  | 'footprints'
  | 'compass'
  | 'code'
  | 'building'
  | 'star';

export type BoardIconColor =
  | 'slate'
  | 'teal'
  | 'sage'
  | 'rose'
  | 'mauve'
  | 'plum'
  | 'blue'
  | 'amber';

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

export type CardTint = 'default' | 'sand' | 'sage' | 'sky' | 'blush';

export interface BaseCard {
  id: CardId;
  boardId: BoardId;         // Owning board ID ('home', sub-board ID, or 'unsorted')
  columnId: CardId | null;  // Non-null when nested inside a ColumnCard
  order: number;            // Sort order inside Column (0, 1, 2, ...)
  type: CardType;
  x: number;                // World X (used when columnId === null)
  y: number;                // World Y (used when columnId === null)
  width: number;            // Card width in world px
  zIndex: number;
  tint?: CardTint;          // Optional subtle card background tint (Phase 3)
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
  url: string;
  title: string;
  hostname: string;
  faviconUrl: string | null;
  description?: string;
}

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
  bold?: boolean;
}

export interface TodoCard extends BaseCard {
  type: 'todo';
  title: string;
  items: TodoItem[];
}

export interface ImageCard extends BaseCard {
  type: 'image';
  assetId: AssetId;
  caption: string;
  naturalWidth: number;
  naturalHeight: number;
}

export interface TableCell {
  text: string;
  href?: string; // Optional clickable URL inside cell (e.g., 16Personalities)
}

export interface TableCard extends BaseCard {
  type: 'table';
  headers: string[];
  rows: TableCell[][];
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

export type Card =
  | NoteCard
  | LinkCard
  | TodoCard
  | ImageCard
  | TableCard
  | BoardCard
  | ColumnCard;

export type LineStyle = 'straight' | 'curved';
export type LineEndMarker = 'none' | 'arrow';

export interface ConnectorLine {
  id: LineId;
  boardId: BoardId;
  fromCardId: CardId;     // May reference a free card, Column, or card nested inside a Column
  toCardId: CardId;       // May reference a free card, Column, or card nested inside a Column
  style: LineStyle;
  endMarker: LineEndMarker;
  label?: string;
  curveOffset?: number;   // Perpendicular control offset in world px for 'curved' style
  createdAt: number;
  updatedAt: number;
}
```

## 2. Domain Invariants & Validation Rules

1. **No Column-in-Column**: `ColumnCard.columnId` MUST always be `null`. Dropping a Column onto another Column is rejected.
2. **Board Deletion Cascade**: Deleting a `BoardCard` deletes its `targetBoardId` and recursively deletes all descendant boards, cards, lines, and orphaned image assets.
3. **Line Integrity**: Deleting a card automatically deletes all `ConnectorLine`s where `fromCardId === cardId || toCardId === cardId`. Self-loops (`fromCardId === toCardId`) are disallowed.
4. **Live Board & Column Counters**:
   - Derived via pure selector `getBoardCounts(boardId)` / `getColumnCounts(columnId)` returning `{ boards: number; cards: number }`:
     - `boards`: count of `BoardCard` children.
     - `cards`: count of non-`BoardCard` children (note/link/todo/image/table/column).
   - Formatting rule:
     - `boards > 0 && cards > 0` → `"3 boards, 4 cards"`
     - `boards > 0 && cards === 0` → `"3 boards"` (singular `"1 board"`)
     - `boards === 0` → `"14 cards"` (singular `"1 card"`, zero `"0 cards"`)
5. **URL Normalization (`LinkCard`)**:
   - If user enters `zh.wikipedia.org/wiki/...` without protocol, prepend `https://`.
   - Extract `hostname` via `new URL(normalized).hostname`; fallback to raw input on malformed URL without throwing.

## 3. Zustand Store Action Contract (`src/store/useWorkspaceStore.ts`)

Workers in Wave 1 & Wave 2 consume these exact actions (implemented in `P0-01`):

```ts
export interface WorkspaceState {
  // Persisted entities
  boards: Record<BoardId, Board>;
  cards: Record<CardId, Card>;
  lines: Record<LineId, ConnectorLine>;

  // Ephemeral UI state
  activeBoardId: BoardId;
  selectedCardIds: CardId[];
  selectedLineId: LineId | null;
  connectingFromCardId: CardId | null; // Active when drawing a new arrow
  layoutVersion: number;               // Bumped to trigger SVG line re-anchor
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  hydrated: boolean;

  // Navigation & Viewport
  navigateToBoard: (boardId: BoardId) => void;
  setViewport: (boardId: BoardId, viewport: Viewport) => void;

  // Card CRUD & Spatial Ops
  createCard: (type: CardType, opts: { boardId?: BoardId; columnId?: CardId | null; x?: number; y?: number; initialData?: Partial<Card> }) => CardId;
  updateCard: (cardId: CardId, patch: Partial<Card>, recordHistory?: boolean) => void;
  moveCards: (updates: Array<{ id: CardId; x: number; y: number }>, recordHistory?: boolean) => void;
  moveCardToColumn: (cardId: CardId, columnId: CardId, insertIndex: number) => void;
  detachCardFromColumn: (cardId: CardId, worldX: number, worldY: number) => void;
  deleteCards: (cardIds: CardId[]) => void;
  duplicateCards: (cardIds: CardId[]) => CardId[];
  bringToFront: (cardId: CardId) => void;

  // Board & Column Ops
  updateBoard: (boardId: BoardId, patch: Partial<Pick<Board, 'title' | 'icon' | 'iconColor'>>) => void;
  toggleColumnCollapse: (columnId: CardId) => void;

  // Line Ops
  startConnecting: (fromCardId: CardId | null) => void;
  createLine: (fromCardId: CardId, toCardId: CardId, style?: LineStyle) => LineId | null;
  updateLine: (lineId: LineId, patch: Partial<Pick<ConnectorLine, 'fromCardId' | 'toCardId' | 'style' | 'endMarker' | 'label' | 'curveOffset'>>) => void;
  deleteLine: (lineId: LineId) => void;

  // Selection & History
  selectCards: (cardIds: CardId[]) => void;
  selectLine: (lineId: LineId | null) => void;
  clearSelection: () => void;
  bumpLayoutVersion: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Persistence & Backup
  hydrateFromIDB: () => Promise<void>;
  exportBackupJSON: () => Promise<string>;
  importBackupJSON: (jsonText: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}
```

## 4. IndexedDB & JSON Backup Contract

### 4.1 IndexedDB (`paulnote_db`, v1)
- Store `workspace`: key `'snapshot'` → `WorkspaceSnapshot`:
  ```ts
  export interface WorkspaceSnapshot {
    schemaVersion: 1;
    boards: Record<BoardId, Board>;
    cards: Record<CardId, Card>;
    lines: Record<LineId, ConnectorLine>;
    updatedAt: number;
  }
  ```
- Store `assets`: key `AssetId` → `StoredAsset`:
  ```ts
  export interface StoredAsset {
    id: AssetId;
    mimeType: string;
    blob: Blob;
    width: number;
    height: number;
    createdAt: number;
  }
  ```

### 4.2 Portable JSON Backup File (`paulnote-backup-YYYY-MM-DD.paulnote.json`)
```ts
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
```
Validation errors on import MUST return `{ ok: false, error: string }` with human-readable error codes: `INVALID_JSON`, `UNSUPPORTED_SCHEMA`, `MISSING_ROOT_BOARD`.
