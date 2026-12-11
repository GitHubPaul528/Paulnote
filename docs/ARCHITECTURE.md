# Paulnote — System Architecture

## 1. Architectural Overview

Paulnote is a **single-page, client-only, local-first web application** built with React 19, TypeScript, Vite, Tailwind CSS v4, and Zustand.

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Browser (100% Local)                         │
│                                                                      │
│  ┌──────────────────┐   ┌────────────────────┐   ┌────────────────┐  │
│  │  Chrome UI       │   │  DOM Canvas Layer  │   │  SVG Line      │  │
│  │  TopBar / Rail   │   │  Transform(x,y,z)  │   │  Overlay Layer │  │
│  └────────┬─────────┘   └─────────┬──────────┘   └───────┬────────┘  │
│           │                       │                      │           │
│           └───────────────────────┼──────────────────────┘           │
│                                   ▼                                  │
│                      ┌────────────────────────┐                      │
│                      │  Zustand Store         │                      │
│                      │  + History (Undo/Redo) │                      │
│                      │  + Rect Registry (DOM) │                      │
│                      └───────────┬────────────┘                      │
│                                  │ debounced (250ms)                 │
│                                  ▼                                  │
│                      ┌────────────────────────┐                      │
│                      │  IndexedDB Driver      │                      │
│                      │  - store: workspace    │◄──► JSON Backup File │
│                      │  - store: assets (Blob)│     Export / Import  │
│                      └────────────────────────┘                      │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. Why DOM-Based Spatial Canvas (Not HTML5 `<canvas>`)

Milanote's interaction core is **crisp typography, inline rich-text editing, interactive checkboxes, editable tables, native clipboard/selection, and CSS layout inside Columns**. Rendering cards as positioned DOM elements inside a single GPU-accelerated transform container (`transform: translate3d(vx, vy, 0) scale(zoom)`) provides:
- Native Retina text sharpness and CJK (Chinese) IME composition support.
- Instant Flexbox vertical auto-layout inside `Column` containers without manual height recalculation.
- Native browser accessibility, links, copy/paste, and image decoding.
- Dedicated `<svg>` overlay in the exact same world coordinate space for smooth straight & curved connector arrows.

## 3. Coordinate System & Transform Contract

- **World Space `(wx, wy)`**: Infinite 2D plane where top-level free cards (`columnId === null`) and Columns store their `(x, y)` coordinates in CSS pixels at `zoom = 1.0`.
- **Screen Space `(sx, sy)`**: Coordinates relative to the canvas viewport container's top-left corner (`getBoundingClientRect()`).
- **Conversion Formulas** (implemented in `src/lib/geometry.ts`):
  - `screenToWorld(sx, sy, viewport) = { x: (sx - viewport.x) / viewport.zoom, y: (sy - viewport.y) / viewport.zoom }`
  - `worldToScreen(wx, wy, viewport) = { x: wx * viewport.zoom + viewport.x, y: wy * viewport.zoom + viewport.y }`
- **Cursor-Centered Zoom**: When zooming from `z1` to `z2` around screen point `(sx, sy)`:
  - Keep `wx = (sx - vx1) / z1` fixed → `vx2 = sx - wx * z2`, `vy2 = sy - wy * z2`.
  - Clamp `zoom` strictly to `[0.20, 2.00]`.

## 4. State & Persistence Architecture

### 4.1 Normalized Entity State (`src/store/`)
- `boards: Record<BoardId, Board>`
- `cards: Record<CardId, Card>` (both free cards and cards nested inside a Column via `columnId`, plus `boardId === 'unsorted'` for the Unsorted drawer)
- `lines: Record<LineId, ConnectorLine>`
- `activeBoardId: BoardId` (defaults to `'home'`)
- `selectedCardIds: CardId[]`, `selectedLineId: LineId | null`
- **History Stack**: Immutable snapshot ring buffer (max 50 entries) capturing `{ boards, cards, lines }` before discrete user actions; dragging batches into a single undo step on `pointerup`.

### 4.2 Live Card Rect Registry (For Cross-Column Arrows)
- Because cards inside a `Column` are positioned by CSS Flexbox (not absolute `x, y`), connector lines need exact world-space bounding boxes for nested cards.
- **Contract**: Every rendered card (`data-card-id={card.id}`) registers or is queried via a lightweight `CardRectRegistry` / DOM measurement helper (`getCardWorldRect(cardId, canvasEl, viewport)`) that converts `el.getBoundingClientRect()` back into World Space.
- Whenever a Column moves, collapses, reorders, or resizes, a `layoutVersion` counter bumps so `LinesLayer` smoothly re-anchors all affected arrows in the same frame.

### 4.3 IndexedDB Persistence (`src/lib/idb.ts`)
- Database name: `paulnote_db`, version `1`.
- Two object stores:
  1. `workspace`: Key `'snapshot'` holds `{ schemaVersion, boards, cards, lines, updatedAt }`.
  2. `assets`: Key `assetId` holds `{ id, mimeType, blob: Blob, width, height, createdAt }`.
- Separating binary image `Blob`s into the `assets` store keeps workspace JSON auto-saves sub-millisecond even with 50+ high-res moodboard images.
- `ImageCard` resolves `assetId` to an in-memory cached `ObjectURL` (`URL.createObjectURL(blob)`).

## 5. Routing & Navigation Contract

- No external router required; board navigation is state-driven via `activeBoardId` + optional URL hash sync (`#board/<boardId>`) so browser Back/Forward buttons work naturally when drilling into nested boards.
- Breadcrumb path is derived dynamically by walking `board.parentId` up to `'home'`.

## 6. Directory Layout

```text
Paulnote/
├── AGENTS.md
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DESIGN_SYSTEM.md
│   ├── API_CONTRACTS.md
│   ├── TASKS.md
│   ├── ACCEPTANCE_CHECKLIST.md
│   ├── BACKLOG_AND_DATA_GAPS.md
│   └── work-orders/
│       ├── INDEX.md
│       └── archive/
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles/
│   │   └── tokens.css
│   ├── types/
│   │   └── workspace.ts
│   ├── lib/
│   │   ├── idb.ts
│   │   ├── backup.ts
│   │   ├── geometry.ts
│   │   ├── dnd.ts
│   │   └── lineRouting.ts
│   ├── store/
│   │   ├── useWorkspaceStore.ts
│   │   └── seed.ts
│   ├── hooks/
│   │   ├── useCanvasViewport.ts
│   │   ├── useKeyboardShortcuts.ts
│   │   ├── useExternalDrop.ts
│   │   └── useCardDrag.ts
│   └── components/
│       ├── chrome/
│       ├── canvas/
│       ├── cards/
│       ├── containers/
│       ├── lines/
│       └── workspace/
└── tests/
    ├── unit/
    └── e2e/
```
