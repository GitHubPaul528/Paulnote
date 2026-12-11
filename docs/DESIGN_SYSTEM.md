# Paulnote — UI Design System

## 1. Visual Philosophy

Paulnote adopts a **calm, architectural studio light aesthetic** directly informed by Milanote's desktop workspace:
- **Immediate Workspace**: Opens directly into the active board (`Home`), with zero marketing hero or onboarding clutter.
- **Tactile Hierarchy**: Soft neutral dot-grid wall (`--bg-canvas`) behind crisp pure-white cards (`--bg-card`) separated by `1px` hairlines and subtle elevation shadows.
- **Restrained Color**: Color is reserved for meaningful visual anchors — Board icons, Link titles, Note text highlights, and active selection/drop indicators.

## 2. Design Tokens (`src/styles/tokens.css`)

```css
:root {
  /* Surfaces */
  --bg-canvas: #edeff1;
  --bg-canvas-dot: #d0d4d9;
  --bg-chrome: #ffffff;
  --bg-card: #ffffff;
  --bg-column: #ffffff;
  --bg-column-slot: #f6f7f8;
  --bg-table-header: #d1d5db;
  --bg-hover: #f3f4f6;

  /* Borders & Hairlines */
  --border-chrome: #e5e7eb;
  --border-card: #e4e6ea;
  --border-card-hover: #cbd1d8;
  --border-table: #e2e5e9;

  /* Typography Colors (WCAG AA >= 4.5:1) */
  --text-primary: #1f2328;
  --text-secondary: #57606a;
  --text-muted: #8c959f;
  --text-link: #d94b2b;           /* Iconic warm terracotta-red for Link card titles */
  --text-heading-accent: #1d8cf8; /* Blue subheading color inside Note cards */

  /* Interactive Accent & States */
  --accent-primary: #2563eb;      /* Selection ring, column drop line, active focus */
  --accent-primary-soft: rgba(37, 99, 235, 0.10);
  --accent-danger: #dc2626;       /* Trash drop active / destructive confirm */

  /* Note Highlight Presets (Matching User Workflows) */
  --hl-black-bg: #1f2328;
  --hl-black-fg: #ffffff;
  --hl-cyan-bg: #7dd3fc;
  --hl-cyan-fg: #0f172a;
  --hl-yellow-bg: #e5e83a;
  --hl-yellow-fg: #1f2328;

  /* Board Icon Muted Studio Palette */
  --icon-slate: #9aa5b1;
  --icon-teal: #7ea3ad;
  --icon-sage: #92b878;
  --icon-rose: #d96b7c;
  --icon-mauve: #c9a6b0;
  --icon-plum: #b58d99;
  --icon-blue: #4f86f7;
  --icon-amber: #d9a45b;

  /* Shadows */
  --shadow-card: 0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 1px rgba(15, 23, 42, 0.03);
  --shadow-card-hover: 0 4px 12px rgba(15, 23, 42, 0.08);
  --shadow-card-drag: 0 14px 28px rgba(15, 23, 42, 0.15), 0 4px 10px rgba(15, 23, 42, 0.08);
  --shadow-popover: 0 8px 24px rgba(15, 23, 42, 0.12);

  /* Radii */
  --radius-card: 3px;
  --radius-column: 3px;
  --radius-board-icon: 8px;
  --radius-control: 6px;

  /* Layout Dimensions */
  --topbar-height: 48px;
  --subbar-height: 40px;
  --rail-width: 68px;
}
```

## 3. Typography & Formatting Rules

- **Font Family**: Single system-first geometric/neo-grotesk stack:
  `"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
- **Scale Discipline (3 Core Body Steps + Board Title)**:
  - Board Title (top subbar): `18px`, weight `600`, tracking `-0.015em`
  - Card / Column Heading (`--text-heading`): `15px`, weight `600`, line-height `1.4`
  - Body Prose / Lists / Table Cells (`--text-body`): `13.5px`, weight `400`, line-height `1.55`
  - Metadata / Counts / Breadcrumb Sub-labels (`--text-meta`): `12px`, weight `400`, color `--text-muted`
- **Tabular Numerals**: Always apply `font-variant-numeric: tabular-nums` to table cells, zoom percentages, and card counters (`14 cards`, `02:38:08`, `9,301公里`).

## 4. Key Component Skeletons

### 4.1 Chrome Layout
- **Top Bar (`48px`)**: Left: Paulnote mark + Breadcrumb trail (`Home / 知识积累 / 古典音乐`). Right: Undo, Redo, Search (`⌘K`), Backup menu, Settings.
- **Board Sub-Header (`40px`, subtle bottom border)**: Left: Save status (`Saved` / `Saving...`). Center: Inline-editable Board title. Right: Export/Backup quick button, Zoom selector (`100% ▾`).
- **Left Tool Rail (`68px`, fixed left)**: Vertical icon + 1-word label buttons (`Note`, `Link`, `To-do`, `Line`, `Board`, `Column`, `Table`, divider, `Image`, bottom-pinned `Trash`).
- **Floating Top-Right Pill**: `0 Unsorted` button pinned inside canvas top-right (`16px` inset).
- **Floating Bottom-Center Zoom Pill**: Briefly shown or persistent subtle white pill (`28%`, `100%`) when zooming.

### 4.2 Card Visual Specs
- **Column**: White box (`--bg-column`), `1px solid --border-card`, padding `14px 12px 12px`, centered header title + muted count below (`3 boards`, `8 cards`), collapse chevron in top-right on hover, `8px` vertical gap between child cards. Empty column shows a soft `#f6f7f8` dashed/tinted drop well.
- **Board Card (Inside Column or Free)**: Horizontal row inside Column (36×36 rounded-square colored icon on left + bold title & muted count on right); compact square/vertical tile when free on canvas.
- **Link Card**: Top row: 14×14 favicon + truncated muted URL; below: `--text-link` underlined title (opens link on click, inline edit icon on hover).
- **To-do Card**: Bold optional title at top, `14px` crisp square checkboxes, checked items have `line-through` and `--text-muted` color.
- **Table Card**: No heavy outer chrome; `--bg-table-header` header row (`font-weight: 500`), `#ffffff` body cells with `1px solid --border-table`, hover `+` row/column controls on bottom/right edge.
- **Arrow / Line**: `1.5px` stroke `#334155` (highlights to `--accent-primary` when selected), crisp triangular arrowhead (`8×6`), supports straight segment and smooth quadratic Bezier curve.

## 5. Motion & Interaction Rules

- **Explicit Transitions Only**: Never use `transition: all` or Tailwind `transition-all`. Always transition explicit properties (`transform`, `opacity`, `box-shadow`, `border-color`, `background-color`) at `150ms–200ms cubic-bezier(0.22, 1, 0.36, 1)`.
- **Zero Lag During Drag**: Disable CSS transitions on `transform` while an element is actively being dragged (`data-dragging="true"`).
- **Reduced Motion**: Wrap all non-essential transitions in `@media (prefers-reduced-motion: reduce) { ... }`.

## 6. Forbidden UI Anti-Patterns

- ❌ No decorative badges, pills, or "PRO / BETA / LIVE" tags anywhere in the chrome.
- ❌ No hardcoded hex colors inside components — always reference CSS tokens (`var(--...)`).
- ❌ No nested card-in-card borders inside `Note`, `To-do`, or `Table` cards (only `Column` legitimately hosts child cards).
- ❌ No browser `alert()` / `prompt()` for core editing (use inline editing or clean lightweight popovers).
