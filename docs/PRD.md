# Paulnote — Product Requirements Document (PRD)

## 1. Product Vision & Goals

**Paulnote** is a personal, local-first visual workspace web application modeled after Milanote's core spatial workflow. It eliminates subscription limits, cloud lock-in, and team-collaboration bloat so a single power user can organize knowledge, writing ideas, trip plans, visual moodboards, and structured records in a fast, tactile browser app with 100% local data ownership.

## 2. Locked Decisions Summary

| Dimension | Decision | Rationale |
| :--- | :--- | :--- |
| **Project Name** | `Paulnote` | Personal tool identity; directory `<repo-root>` |
| **Target Runtime** | Pure Web Browser (Desktop-first, macOS Chrome/Safari/Arc) | Zero install friction, no desktop shell overhead |
| **Storage & Privacy** | 100% Local `IndexedDB` + JSON Export/Import Backup | Unlimited local storage (handles large images), zero backend |
| **Collaboration** | Explicitly Out of Scope (Single-user only) | Eliminates CRDT/auth/permission complexity |
| **Link Card Parsing** | Pure offline URL parsing (domain + favicon + editable title) | Zero backend proxy required; auto title fetch logged as `IDEA-01` |
| **Visual Aesthetic** | Crisp Milanote-inspired studio light theme with subtle dot-grid | Proven calm, distraction-free creative workspace |

## 3. Non-Goals (Explicitly Excluded from MVP)

- Real-time multiplayer collaboration, user accounts, sharing links, comments.
- Freehand drawing/sketching (`Draw`/`Sketch` tools) and audio/video file uploads.
- Cloud sync servers or third-party backend proxies.
- Mobile-first touch UI (desktop browser is primary; basic viewport usability only).
- Importing historical Milanote exports (deferred to Feature Idea Pool `IDEA-02`).

## 4. Functional Modules (Derived from Core User Workflows)

### 4.1 Infinite Spatial Canvas & Chrome
- **Dot-Grid Canvas**: Smooth pan (drag empty space, `Space` + drag, macOS trackpad two-finger scroll) and cursor-centered zoom (`20%`–`200%`, `⌘/Ctrl + Wheel` or zoom controls, floating zoom pill).
- **Quick Creation**: Double-click any empty canvas spot to immediately create and focus a `Note` card.
- **Top Header Bar**:
  - Brand mark + clickable **Breadcrumb trail** (`Home / 知识积累 / 古典音乐`).
  - Centered editable current Board title.
  - Undo / Redo (`⌘Z` / `⌘⇧Z`), Global Search (`⌘K`), Zoom dropdown (`25%`, `50%`, `75%`, `100%`, `Fit`), Backup Export/Import menu, and live local save status (`Saved` / `Saving...`).
- **Left Tool Rail**:
  - Click to spawn near viewport center OR drag directly onto canvas / into a Column:
    `Note`, `Link`, `To-do`, `Line`, `Board`, `Column`, `Table`, `Add image`.
  - Bottom `Trash` drop zone (drag card onto Trash or press `Delete`/`Backspace` when selected).
- **Unsorted Drawer** (Top-right pill `N Unsorted`):
  - Quick scratchpad drawer for dropping unorganized notes/links/images that can later be dragged onto any board.

### 4.2 Nested Boards (`Board`)
- Unlimited nesting depth (`Home` → `一家三口自驾环游中国` → `途经省市` → ...).
- Each `Board` card displays:
  - Customizable colored rounded-square icon (built-in curated icon set + muted studio color palette).
  - Board title.
  - Live child summary text (e.g., `3 boards`, `14 cards`, `3 boards, 4 cards`).
- Double-click a `Board` card to navigate into it; clicking any breadcrumb jumps back up.
- `Board` cards can live freely on the canvas OR inside a `Column`.

### 4.3 Column Containers (`Column`)
- Vertical auto-stacking container with editable header title and live child summary (`X boards, Y cards` or `Y cards`).
- **Mixed Card Support**: Can contain `Board`, `Note`, `Link`, `To-do`, and `Image` cards simultaneously.
- **Fluid Drag-and-Drop**:
  - Drag any supported card over a Column → displays crisp insertion line → drops into exact slot.
  - Reorder cards within a Column by dragging vertically.
  - Drag a card out of a Column → detaches smoothly onto the free canvas at drop coordinates.
  - Drag a Column by its header → moves the Column and all contained cards together.
- **Collapse / Expand**: Toggle button in Column header collapses the body cleanly while preserving header title and card count (e.g., collapsed `巴赫 · 7 cards`).

### 4.4 Core Content Cards
1. **Note Card (`note`)**:
   - Inline rich-text editor supporting: bold (`⌘B`), text color presets (Default dark, Studio blue for subheadings, Muted grey, Crimson), and highlight background presets (None, High-contrast Black-on-White pill, Sky Cyan, Warm Yellow).
   - Horizontal width resize handle; auto-grows vertically with content.
2. **Link Card (`link`)**:
   - Paste or type URL → parses hostname + favicon icon (`https://www.google.com/s2/favicons` optional graceful fallback to clean globe icon when offline).
   - Displays muted URL line + prominent underlined terracotta/orange-red clickable title (editable inline).
   - Clicking the link opens URL in a new browser tab (`target="_blank" rel="noopener noreferrer"`).
3. **To-do Card (`todo`)**:
   - Optional bold header title + vertical checklist items.
   - Supports long lists (30+ items) cleanly.
   - Checking an item strikes through text and mutes color; supports Enter to add new item, Backspace on empty item to remove, drag or arrow reorder, and inline bold toggle per item.
4. **Image Card (`image`)**:
   - Add via Left Rail upload picker, OS drag-and-drop image files onto canvas, or `⌘V` clipboard image paste.
   - Stored locally in `IndexedDB` asset store (avoids `localStorage` 5MB cap).
   - Proportional corner/edge resize handle, optional caption, hover delete button, crisp rendering across `25%`–`150%` zoom (moodboard workflow).
5. **Table Card (`table`)**:
   - Lightweight structured table directly on canvas (e.g., Marathon race log, MBTI test history).
   - Grey header row, crisp 1px grid cells, inline cell editing, add/delete rows and columns, `tabular-nums` alignment for numbers/dates/times, and clickable URL/link formatting inside cells.

### 4.5 Connector Lines / Arrows (`line`)
- Connects any two targets on the same board:
  - Free card ↔ Free card
  - **Individual card inside a Column** ↔ **Individual card inside another Column**
  - Card inside a Column ↔ Free card or Column header
- Supports **Straight** and **Curved (Quadratic/Cubic Bezier)** line styles, directional arrowhead, optional midpoint label, and delete on select.
- When a source or target card's parent Column is collapsed, the line endpoint gracefully anchors to the collapsed Column header instead of breaking or disappearing.

### 4.6 Local Backup & Portability
- Automatic debounced save to `IndexedDB` on every mutation.
- **Export Backup**: Downloads a single self-contained `.paulnote.json` file (including boards, cards, lines, and base64-encoded image assets).
- **Import Backup**: Validates schema version and restores full workspace (with confirmation warning before replacing current data).

## 5. Phased Roadmap

- **Phase 0 (`P0-01`)**: Project foundation, frozen TypeScript contracts, IndexedDB + JSON backup engine, Zustand store + Undo/Redo, unit tests.
- **Phase 1 (`P1-01` ~ `P1-04`, Parallel)**:
  - `P1-01`: Infinite canvas, chrome (TopBar, Breadcrumbs, LeftToolRail), shortcuts, file drop/paste.
  - `P1-02`: Core content cards (`Note`, `Link`, `To-do`, `Image`, `Table`).
  - `P1-03`: `Column` container (mixed cards, collapse/expand), `Board` card, unified cross-container drag-and-drop.
  - `P1-04`: `Line` / Arrow SVG layer with cross-column anchor tracking (straight & curved).
- **Phase 2 (`P2-01`)**: Full workspace integration, `⌘K` global search, Unsorted drawer, Backup UI modal, end-to-end verification.
- **Phase 3 (Idea Pool)**: Logged in `docs/BACKLOG_AND_DATA_GAPS.md` (`IDEA-01`..`IDEA-05`) for future promotion.
