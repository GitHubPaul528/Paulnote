# Paulnote — Acceptance Checklist (Hard Pass/Fail Gates)

Every Work Order MUST pass all applicable gates below before the Lead marks it `VERIFIED`.

## 1. General Engineering Gates (Mandatory for Every Track)
- [ ] **Scope Integrity**: `git diff --stat` shows changes strictly within the track's authorized paths in `docs/work-orders/<ID>.md`. Zero unauthorized edits to `AGENTS.md`, `docs/*`, or frozen contracts.
- [ ] **Typecheck**: `npm run typecheck` (`tsc --noEmit`) exits with `0` errors.
- [ ] **Tests**: `npm run test` (`vitest run`) passes with `0` failures.
- [ ] **Production Build**: `npm run build` (`vite build`) succeeds cleanly with `0` errors.
- [ ] **Design System Hygiene**: Zero hardcoded hex colors outside `src/styles/tokens.css`; zero `transition: all` / `transition-all`; `prefers-reduced-motion` honored; zero decorative badges/chips.
- [ ] **Offline Purity**: Zero external network calls required for core functionality (except optional graceful-fallback favicon `<img>` with offline globe fallback).

---

## 2. Per-Track Acceptance Gates

### `P0-01` — Foundation, Types, Store & IndexedDB
- [ ] `src/types/workspace.ts` matches `docs/API_CONTRACTS.md` verbatim.
- [ ] `src/styles/tokens.css` defines all CSS variables from `docs/DESIGN_SYSTEM.md`.
- [ ] `idb.ts` persists workspace snapshot and binary image Blobs across reloads without touching `localStorage`.
- [ ] `backup.ts` exports valid `PaulnoteBackupFile` JSON (including base64 assets) and rejects malformed/unsupported files with explicit error codes (`INVALID_JSON`, `UNSUPPORTED_SCHEMA`, `MISSING_ROOT_BOARD`).
- [ ] `useWorkspaceStore.ts` enforces: no Column-in-Column, cascade delete of nested Boards & orphaned Lines, live `{ boards, cards }` counter formatting, and working Undo/Redo.
- [ ] Unit tests for store, geometry, and backup all pass.

### `P1-01` — Infinite Canvas, Chrome, Shortcuts & External Drop
- [ ] Pan (drag empty canvas, `Space`+drag, wheel/trackpad) and cursor-centered zoom (`20%`–`200%`) feel smooth with zero coordinate drift.
- [ ] Double-clicking empty canvas creates a `NoteCard` at the exact clicked world coordinate.
- [ ] Breadcrumbs reflect full nested board ancestry and clicking any ancestor navigates cleanly.
- [ ] Left tool rail supports both click-to-create and drag-to-canvas creation for all 8 tools.
- [ ] Keyboard shortcuts (`⌘Z`, `⌘⇧Z`, `Delete`/`Backspace`, `⌘K`) do NOT hijack typing inside inputs/textareas/contentEditable.
- [ ] Dropping a local image file or pasting clipboard image/URL creates an `ImageCard`/`LinkCard` automatically.

### `P1-02` — Core Content Cards
- [ ] `NoteCard` supports bold, text color (including blue subheading), and highlight background pills (black-on-white, cyan, yellow) and persists cleanly.
- [ ] `LinkCard` normalizes URLs without protocol, renders hostname + favicon (with offline fallback), and opens link in new tab while allowing inline title editing.
- [ ] `TodoCard` handles 30+ items smoothly, toggles strike-through completion, supports Enter to add and Backspace on empty to remove.
- [ ] `ImageCard` renders Blob asset via cached ObjectURL, resizes proportionally, and survives page reload.
- [ ] `TableCard` displays grey header row, supports inline cell editing, add/remove row & column, clickable cell links, and `tabular-nums` alignment.

### `P1-03` — Column Container, Nested Boards & Cross-Container DnD
- [ ] `ColumnCard` hosts mixed child types (`Board`, `Note`, `Link`, `To-do`, `Image`) and displays accurate live counts (`3 boards`, `1 board, 1 card`, `8 cards`).
- [ ] `ColumnCard` collapse/expand hides children cleanly while preserving title and count.
- [ ] Dragging a card into a Column shows a crisp insertion indicator and inserts at the exact index; dragging within reorders; dragging out detaches onto free canvas at exact drop coordinates.
- [ ] Dropping a Column into another Column is blocked.
- [ ] `BoardCard` renders customizable icon + muted color, live nested count, and double-click enters the child board.

### `P1-04` — Connector Lines (`Line` / Arrows)
- [ ] Arrows render cleanly in world space and track pans/zooms with zero offset.
- [ ] Arrows can connect an **individual card inside Column A** to an **individual card inside Column B** (or to a free card).
- [ ] Moving a Column or reordering cards inside a Column updates connected arrows in real time.
- [ ] Collapsing a Column re-anchors any internal card's arrows cleanly to the collapsed Column header.
- [ ] Supports toggling between `straight` and `curved` styles, arrowhead toggle, and deletion.

### `P2-01` — Integration, Search, Unsorted Drawer & E2E QA
- [ ] All 7 card types + arrows + nested boards work together seamlessly on the live canvas.
- [ ] `⌘K` search finds text across nested boards and jumps directly to the matching board.
- [ ] `Unsorted` drawer creates, displays, and moves items onto the active board.
- [ ] Full Export → Clear/Reset → Import round-trip restores all boards, columns, tables, arrows, and images losslessly.
- [ ] Lead updates `docs/BACKLOG_AND_DATA_GAPS.md` with any newly discovered polish items.


### `P3-01` — Multi-Select Alignment, Duplicate, Card Tints & Fit-to-Content
- [ ] Selecting 2+ free cards displays floating `AlignmentBar` with working Align Left / Center / Right / Top / Middle / Bottom and (for 3+ cards) Distribute Horizontal / Vertical, recorded as a single Undo step.
- [ ] `⌘D` / `Ctrl+D` duplicates selected content cards cleanly (and ignores typing inside inputs/contentEditable); `Shift+1` fits the active board's content into the viewport.
- [ ] `CardFrame` renders subtle card tint tokens (`default`, `sand`, `sage`, `sky`, `blush`) and provides a compact tint swatch picker that persists across reload and JSON backup round-trip.
- [ ] Unit tests in `tests/unit/layout.test.ts` pass.

### `P3-02` — Offline PWA Desktop Installability & Light/Warm/Dark Themes
- [ ] Valid `public/manifest.webmanifest` + app icons + `public/sw.js` offline cache registered cleanly; `index.html` links manifest & theme-color.
- [ ] `src/styles/tokens.css` defines `[data-theme="warm"]` and `[data-theme="dark"]` (plus `--tint-sand/sage/sky/blush` tokens for all 3 themes) meeting WCAG AA text contrast.
- [ ] `ThemeSwitcher` in `TopBar` switches Light / Warm / Dark immediately and persists preference in IndexedDB (zero `localStorage`).
- [ ] Unit tests in `tests/unit/theme.test.ts` pass.

### `P3-03` — Board Export to Markdown & High-DPI PNG
- [ ] `exportBoardToMarkdown` cleanly serializes Columns (`##`), nested Board titles, Note plain/formatted text, Link markdown `[title](url)`, Todo checkboxes (`- [x]` / `- [ ]`), and GFM Markdown Tables.
- [ ] `exportBoardToPng` renders the active board (cards, columns, tables, lines, and local Blob images) to a crisp 2x PNG download without tainted-canvas errors.
- [ ] `ExportModal` is accessible directly from `BoardSubHeader`, shows live Markdown preview + Copy + Download `.md`, and Download `.png`.
- [ ] Unit tests in `tests/unit/exportBoard.test.ts` pass.


### `P3-04` — Milanote Export Importer (Markdown / HTML)
- [ ] `parseMilanoteMarkdown` and `parseMilanoteHtml` cleanly parse headings into Columns, paragraphs/bold into Notes, `[title](url)` into Links, `- [ ]` / `- [x]` into Todos, and GFM/HTML tables into Tables.
- [ ] `BackupModal` exposes a clean "Import from Milanote" section/tab accepting `.md`/`.html` file upload or pasted text, previews detected Columns & Cards count, and creates a new nested Board on the active board using existing store actions (undoable).
- [ ] Unit tests in `tests/unit/importMilanote.test.ts` pass.

### `P3-05` — Large Canvas Navigation: Minimap & Board Tree Directory
- [ ] Collapsible bottom-right `Minimap` displays scaled card/column outlines and a live draggable viewport rectangle; clicking or dragging on the minimap pans the canvas smoothly.
- [ ] `BoardTreePopover` triggered from `TopBar` renders the complete nested board tree starting from `Home` with live child counts and 1-click navigation (highlighting `activeBoardId`).
- [ ] Unit tests in `tests/unit/minimap.test.ts` pass.

### `P3-06` — Image Lightbox Viewer & Table Excel/TSV Smart Paste
- [ ] Double-clicking an `ImageCard` opens a clean full-viewport `ImageLightbox` modal (native `<dialog>`, shows caption & natural dimensions, closes on Escape/backdrop/X button).
- [ ] Pasting multi-cell TSV/CSV data (e.g., copied from Excel/Numbers/Google Sheets) into any `TableCard` cell automatically expands rows & columns and populates cells cleanly (preserving single-cell plain paste behavior).
- [ ] Unit tests in `tests/unit/tablePaste.test.ts` pass.


### `P4-01` — Context Menu & Cross-Board Card Copy/Paste
- [ ] Right-clicking a card/column opens a viewport-clamped studio `ContextMenu` (Duplicate, Copy, Move to Unsorted, Bring to Front, Connect Line, Delete); right-clicking empty canvas offers quick creation at the exact world point + Paste Card + Fit to Content.
- [ ] `⌘C` / `⌘V` copies selected content cards and pastes clean clones on the same or a different board (ignoring text inputs/contentEditable).
- [ ] Unit tests in `tests/unit/cardClipboard.test.ts` pass.

### `P4-02` — Client-Side Image Compression, Storage Stats & Launch Scripts (`GAP-02`, `GAP-03`)
- [ ] `compressImageBlob` downscales oversized images (`>2400px` max edge) to WebP/JPEG while gracefully preserving animated GIFs, SVGs, and already-compact images; wired into both OS drop/paste and LeftToolRail upload.
- [ ] `BackupModal` displays accurate local storage summary (`boards`, `cards`, `images`, formatted byte size in `tabular-nums`).
- [ ] `package.json` includes `test:e2e` and `start:app` scripts.
- [ ] Unit tests in `tests/unit/imageCompress.test.ts` pass.

### `P4-03` — Empty Sub-Board Starter Templates & Keyboard Shortcuts Cheat Sheet
- [ ] Empty sub-boards (`activeBoardId !== 'home'` with 0 cards) show a subtle bottom `BoardTemplateStrip` (Comparison Columns with Arrow, Writing Grid, Moodboard, Table Tracker); clicking applies template cleanly and strip disappears.
- [ ] Pressing `?` (outside text inputs) or clicking the `?` button in `TopBar` opens `ShortcutsModal` listing all Paulnote shortcuts cleanly.
- [ ] Unit tests in `tests/unit/boardTemplates.test.ts` pass.
