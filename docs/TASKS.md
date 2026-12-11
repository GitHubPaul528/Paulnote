# Paulnote — Task Dependency DAG & Parallel Tracks

> **Immutable Track IDs**: `P<phase>-<seq>` (`P0-01`, `P1-01`..`P1-04`, `P2-01`). Once accepted (`VERIFIED`), an ID is never reused. Rework keeps the same ID.

## 1. Dependency Graph (DAG)

```text
                ┌───────────────┐
                │     P0-01     │
                │  Foundation,  │
                │ Types, Store  │
                │  & IndexedDB  │
                └───────┬───────┘
                        │
     ┌──────────────────┼──────────────────┬──────────────────┐
     ▼                  ▼                  ▼                  ▼
┌─────────┐        ┌─────────┐        ┌─────────┐        ┌─────────┐
│  P1-01  │        │  P1-02  │        │  P1-03  │        │  P1-04  │
│ Canvas, │        │  Core   │        │ Column, │        │  Arrow  │
│ Chrome, │        │ Content │        │  Board  │        │  Lines  │
│Shortcuts│        │  Cards  │        │  & DnD  │        │  Layer  │
└────┬────┘        └────┬────┘        └────┬────┘        └────┬────┘
     └──────────────────┼──────────────────┴──────────────────┘
                        ▼
                ┌───────────────┐
                │     P2-01     │
                │  Integration, │
                │ Search, Inbox │
                │   & E2E QA    │
                └───────────────┘
```

- **Wave 0 (`P0-01`)**: Must complete and be `VERIFIED` first (freezes build toolchain, CSS tokens, types, store, and IDB).
- **Wave 1 (`P1-01`, `P1-02`, `P1-03`, `P1-04`)**: **4 fully parallel tracks** with zero overlapping writable files.
- **Wave 2 (`P2-01`)**: Final assembly, global search, Unsorted drawer, backup UI, and end-to-end verification.

---

## 2. Track Specifications

### `P0-01` — Project Foundation, Shared Contracts, Store & IndexedDB
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P0-01.md`)
- **Prerequisites**: None
- **Exclusive Writable Paths**:
  - `package.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `index.html`
  - `src/main.tsx`, `src/App.tsx` (minimal placeholder shell)
  - `src/styles/tokens.css`, `src/styles/global.css`
  - `src/types/workspace.ts`
  - `src/lib/idb.ts`, `src/lib/backup.ts`, `src/lib/geometry.ts`
  - `src/store/useWorkspaceStore.ts`, `src/store/seed.ts`
  - `tests/unit/store.test.ts`, `tests/unit/geometry.test.ts`, `tests/unit/backup.test.ts`
- **Deliverables**:
  - Runnable Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + Zustand + Vitest setup (`npm run typecheck`, `npm run test`, `npm run build` all pass).
  - Exact CSS tokens from `docs/DESIGN_SYSTEM.md` in `src/styles/tokens.css` (including dot-grid utility and `prefers-reduced-motion`).
  - Exact frozen TypeScript interfaces from `docs/API_CONTRACTS.md` in `src/types/workspace.ts`.
  - IndexedDB wrapper (`paulnote_db` v1 with `workspace` + `assets` stores, debounced auto-save, ObjectURL asset cache) in `src/lib/idb.ts`.
  - JSON backup serializer & schema validator in `src/lib/backup.ts`.
  - World/screen coordinate math & cursor-centered zoom helpers in `src/lib/geometry.ts`.
  - Full Zustand store (`useWorkspaceStore.ts`) with Undo/Redo ring buffer (50 steps), cascade board/line deletion, live counter selectors, and clean initial seed `Home` board.
  - Unit tests covering store invariants, undo/redo, geometry math, and backup validation.

---

### `P1-01` — Infinite Canvas Engine, Chrome, Shortcuts & External Drop
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P1-01.md`)
- **Prerequisites**: `P0-01 (VERIFIED)`
- **Exclusive Writable Paths**:
  - `src/components/chrome/*` (`TopBar.tsx`, `BoardSubHeader.tsx`, `LeftToolRail.tsx`, `ZoomControls.tsx`)
  - `src/components/canvas/*` (`DotGridCanvas.tsx`, `SelectionBox.tsx`, `ToolDragGhost.tsx`)
  - `src/hooks/useCanvasViewport.ts`, `src/hooks/useKeyboardShortcuts.ts`, `src/hooks/useExternalDrop.ts`
  - `tests/unit/viewport.test.ts`
- **Deliverables**:
  - Dot-grid canvas with smooth pan (empty drag, `Space`+drag, trackpad scroll) and cursor-centered zoom (`20%`–`200%`), plus floating zoom pill.
  - Double-click empty canvas → creates and focuses a `NoteCard` at exact world coordinates.
  - Top bar with brand mark, clickable breadcrumb trail, Undo/Redo buttons, Search button trigger, Backup menu trigger; Board sub-header with inline editable title, save status (`Saved`/`Saving...`), and zoom dropdown.
  - Left vertical tool rail (`Note`, `Link`, `To-do`, `Line`, `Board`, `Column`, `Table`, `Image`, bottom `Trash`) supporting both click-to-spawn and drag-onto-canvas creation.
  - Global keyboard shortcuts (`⌘Z`/`⌘⇧Z`, `Delete`/`Backspace`, `⌘K`, `Escape`, `Space` pan) that safely ignore active text inputs/contentEditable.
  - OS image file drag-and-drop onto canvas + `⌘V` clipboard image/URL paste creating `ImageCard` or `LinkCard`.

---

### `P1-02` — Core Content Cards (`Note`, `Link`, `To-do`, `Image`, `Table`)
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P1-02.md`)
- **Prerequisites**: `P0-01 (VERIFIED)`
- **Exclusive Writable Paths**:
  - `src/components/cards/*` (`CardFrame.tsx`, `NoteCard.tsx`, `LinkCard.tsx`, `TodoCard.tsx`, `ImageCard.tsx`, `TableCard.tsx`, `NoteFormatBar.tsx`)
  - `tests/unit/cards.test.ts`
- **Deliverables**:
  - `CardFrame`: Shared wrapper with selection ring, right-edge width resize handle, hover action trigger (connect arrow, delete), and `data-card-id` attribute.
  - `NoteCard`: Inline rich-text editing with floating format bar (bold, text color presets including blue subheading, highlight presets: black-on-white, cyan, yellow).
  - `LinkCard`: Offline URL normalization + hostname/favicon display, terracotta-red underlined clickable title, inline edit mode.
  - `TodoCard`: Editable title, long-list checklist with strike-through completion, Enter to add, Backspace on empty to delete, per-item bold toggle.
  - `ImageCard`: Loads Blob via `idb.ts` ObjectURL cache, proportional resize handle, optional caption, hover delete.
  - `TableCard`: Grey header row, inline editable cells, add/remove rows and columns, `tabular-nums`, inline clickable URL support inside cells.

---

### `P1-03` — Column Container, Nested Board Cards & Cross-Container DnD
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P1-03.md`)
- **Prerequisites**: `P0-01 (VERIFIED)`
- **Exclusive Writable Paths**:
  - `src/components/containers/*` (`ColumnCard.tsx`, `BoardCard.tsx`, `BoardIconPicker.tsx`)
  - `src/hooks/useCardDrag.ts`
  - `src/lib/dnd.ts`
  - `tests/unit/dnd.test.ts`
- **Deliverables**:
  - `ColumnCard`: Editable header title, live child summary (`3 boards`, `1 board, 1 card`, `8 cards`), collapse/expand button, empty-column drop well, mixed child card rendering (`Board`, `Note`, `Link`, `To-do`, `Image`), insertion drop indicator line.
  - `BoardCard`: Curated icon + muted studio color picker popover, title, live nested counts, double-click to navigate into `targetBoardId`, compact horizontal layout when inside a Column vs tile layout on free canvas.
  - `useCardDrag` + `dnd.ts`: Smooth pointer-based dragging (zero CSS transition lag during drag), multi-select group drag, dragging cards into a Column at exact index, reordering inside a Column, detaching out of a Column to free canvas, and dragging onto Trash to delete. Enforces no Column-in-Column invariant.

---

### `P1-04` — Card-to-Card & Cross-Column Connector Lines (`Line` / Arrows)
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P1-04.md`)
- **Prerequisites**: `P0-01 (VERIFIED)`
- **Exclusive Writable Paths**:
  - `src/components/lines/*` (`LinesLayer.tsx`, `LineItem.tsx`, `LineToolbar.tsx`)
  - `src/lib/lineRouting.ts`
  - `tests/unit/lineRouting.test.ts`
- **Deliverables**:
  - World-space `<svg>` overlay rendering all `ConnectorLine`s on the active board.
  - Live anchor computation from `[data-card-id]` DOM rects converted to world space — seamlessly supports connecting **individual cards nested inside Columns** to cards in other Columns or free canvas!
  - Graceful fallback: when a card's parent Column is collapsed, anchor snaps cleanly to the collapsed Column header edge.
  - Interactive line creation flow (click Line tool or card hover connector handle → rubber-band preview → click target card).
  - Supports **Straight** and **Curved (Quadratic Bezier)** styles, arrowhead toggle, optional midpoint label, selection toolbar, and `Delete` removal.

---

### `P2-01` — Workspace Integration, Global Search, Unsorted Drawer & E2E QA
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P2-01.md`)
- **Prerequisites**: `P1-01`, `P1-02`, `P1-03`, `P1-04` (all `VERIFIED`)
- **Exclusive Writable Paths**:
  - `src/App.tsx`
  - `src/components/workspace/*` (`WorkspaceCanvas.tsx`, `SearchModal.tsx`, `UnsortedDrawer.tsx`, `BackupModal.tsx`)
  - `tests/e2e/*`
- **Deliverables**:
  - Wires `TopBar`, `BoardSubHeader`, `LeftToolRail`, `DotGridCanvas`, `LinesLayer`, `ColumnCard`, `BoardCard`, and all 5 content cards into `WorkspaceCanvas`.
  - `SearchModal` (`⌘K`): Instant fuzzy search across all boards and cards (Note text, Link titles, Todo items, Table cells, Column/Board titles) with jump-to-board navigation.
  - `UnsortedDrawer`: Slide-over drawer triggered by top-right `N Unsorted` pill for quick scratch notes/links/images + move-to-current-board action.
  - `BackupModal`: One-click Export `.paulnote.json` and Import with schema validation & confirmation dialog.
  - End-to-end verification tests covering all 7 card types, nested boards, cross-column arrows, and reload persistence.


---

## 3. Phase 3 — Power-User Upgrades (3-Way Parallel after `P2-01`)

### `P3-01` — Multi-Select Alignment, Duplicate, Card Tints & Fit-to-Content
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-01.md`)
- **Prerequisites**: `P2-01 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/layout.ts`, `src/components/canvas/AlignmentBar.tsx`, `src/components/cards/CardFrame.tsx`, `src/hooks/useKeyboardShortcuts.ts`, `src/components/workspace/WorkspaceCanvas.tsx`, `tests/unit/layout.test.ts`

### `P3-02` — Offline PWA Desktop Installability & Light/Warm/Dark Themes
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-02.md`)
- **Prerequisites**: `P2-01 (VERIFIED)`
- **Exclusive Writable Paths**: `public/*`, `index.html`, `src/styles/tokens.css`, `src/lib/theme.ts`, `src/lib/pwa.ts`, `src/components/chrome/ThemeSwitcher.tsx`, `src/components/chrome/TopBar.tsx`, `tests/unit/theme.test.ts`

### `P3-03` — Board Export to Markdown & High-DPI PNG
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-03.md`)
- **Prerequisites**: `P2-01 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/exportBoard.ts`, `src/components/workspace/ExportModal.tsx`, `src/components/chrome/BoardSubHeader.tsx`, `tests/unit/exportBoard.test.ts`


### `P3-04` — Milanote Export Importer (Markdown / HTML)
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-04.md`)
- **Prerequisites**: `P2-01 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/importMilanote.ts`, `src/components/workspace/ImportMilanoteModal.tsx`, `src/components/workspace/BackupModal.tsx`, `tests/unit/importMilanote.test.ts`

### `P3-05` — Large Canvas Navigation: Minimap & Board Tree Directory
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-05.md`)
- **Prerequisites**: `HF-01 (VERIFIED)`
- **Exclusive Writable Paths**: `src/components/canvas/Minimap.tsx`, `src/components/chrome/BoardTreePopover.tsx`, `src/components/chrome/TopBar.tsx`, `src/components/workspace/WorkspaceCanvas.tsx`, `tests/unit/minimap.test.ts`

### `P3-06` — Image Lightbox Viewer & Table Excel/TSV Smart Paste
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P3-06.md`)
- **Prerequisites**: `P2-01 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/tablePaste.ts`, `src/components/cards/ImageLightbox.tsx`, `src/components/cards/ImageCard.tsx`, `src/components/cards/TableCard.tsx`, `tests/unit/tablePaste.test.ts`


---

## 4. Phase 4 — Daily-Driver Polish (3-Way Parallel)

### `P4-01` — Context Menu & Cross-Board Card Copy/Paste
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P4-01.md`)
- **Prerequisites**: `P3-05 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/cardClipboard.ts`, `src/components/canvas/ContextMenu.tsx`, `src/hooks/useKeyboardShortcuts.ts`, `src/components/workspace/WorkspaceCanvas.tsx`, `tests/unit/cardClipboard.test.ts`

### `P4-02` — Client-Side Image Compression, Storage Stats & Launch Scripts (`GAP-02`, `GAP-03`)
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P4-02.md`)
- **Prerequisites**: `P3-04 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/imageCompress.ts`, `src/hooks/useExternalDrop.ts`, `src/components/chrome/LeftToolRail.tsx`, `src/components/workspace/BackupModal.tsx`, `package.json`, `tests/unit/imageCompress.test.ts`

### `P4-03` — Empty Sub-Board Starter Templates & Keyboard Shortcuts Cheat Sheet
- **Status**: `VERIFIED` (archived at `docs/work-orders/archive/P4-03.md`)
- **Prerequisites**: `P3-05 (VERIFIED)`
- **Exclusive Writable Paths**: `src/lib/boardTemplates.ts`, `src/components/workspace/BoardTemplateStrip.tsx`, `src/components/workspace/ShortcutsModal.tsx`, `src/components/chrome/TopBar.tsx`, `src/components/canvas/DotGridCanvas.tsx`, `tests/unit/boardTemplates.test.ts`
