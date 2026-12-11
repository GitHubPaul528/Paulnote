# AGENTS.md — Multi-Agent Collaboration Entry Point

## 1. Project Identity & Non-Negotiables
- **Project**: Paulnote (Local-First Visual Workspace & Spatial Note Board)
- **Repository Root**: `<repo-root>`
- **Stack**: React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + Zustand + IndexedDB (zero backend) + Vitest
- **Non-Negotiable Rules**:
  1. **100% Local-First & Zero Backend**: Never introduce remote API calls, cloud auth, telemetry, or paid services. All persistence lives in browser `IndexedDB` (with JSON export/import backup).
  2. **Contracts Before Code**: Shared contracts (`AGENTS.md`, `docs/*`, `src/types/*`) are owned exclusively by the Lead. Workers must never silently alter them; report a Contract Change Proposal if a gap is found.
  3. **Strict Directory Ownership**: Each Worker edits **only** the directories authorized in its active Work Order (`docs/work-orders/<ID>.md`).
  4. **Design System Compliance**: Follow `docs/DESIGN_SYSTEM.md` strictly (use CSS variables/tokens, zero `transition: all`, honor `prefers-reduced-motion`, clean Milanote-inspired dot-grid studio aesthetic).
  5. **Closed-Loop Verification**: Every Worker must run all required verification commands and conclude with the copy-pasteable `发给大统领的验收指令` block.
  6. **Controlled Release & Git Push Cadence**: **Never** automatically run `git push` after every local fix or accepted work order. Commit verified changes to local `main` only, and **explicitly ask the user when to push to GitHub (`origin/main`)**. Only push after user confirmation (and bump `public/sw.js` cache version when cutting a user-facing release so installed PWAs trigger the update banner).
  7. **Public Repo Privacy**: Never write absolute local filesystem paths (e.g., `/Users/<name>/...`) or personal real names/emails into tracked files or commits. Use `<repo-root>` in docs and keep git author set to `GitHubPaul528`.

## 2. Role Protocol (Symmetric)
- **Lead (Architect / Dispatcher / Reviewer)**:
  - Sole owner of shared contracts (`AGENTS.md`, `docs/*`, `src/types/*`).
  - Splits tracks, writes work orders to `docs/work-orders/<ID>.md`, updates `docs/work-orders/INDEX.md`.
  - Reviews Worker deliverables against `docs/ACCEPTANCE_CHECKLIST.md`, archives verified work orders to `docs/work-orders/archive/<ID>.md`, and logs non-blocking gaps to `docs/BACKLOG_AND_DATA_GAPS.md`.
- **Worker (Track Executor)**:
  - Reads `AGENTS.md`, `docs/work-orders/<ID>.md`, and referenced specs before writing any code.
  - Implements strictly within authorized paths.
  - Runs typecheck, unit tests, and build self-checks; formats each check with `✅ PASS`, `❌ FAIL`, or `⏳ DEFERRED`.
  - Ends final reply with the standalone `发给大统领的验收指令` fenced `text` block.

## 3. Document Map
| Document | Purpose | Required For |
| :--- | :--- | :--- |
| `docs/PRD.md` | Finalized product scope, user workflow, functional specs, roadmap | All agents |
| `docs/ARCHITECTURE.md` | Directory layout, coordinate system, state & IndexedDB architecture | All agents |
| `docs/DESIGN_SYSTEM.md` | Visual tokens, typography, card skeletons, motion & anti-patterns | UI agents |
| `docs/API_CONTRACTS.md` | Frozen TypeScript entities, store actions, IndexedDB & JSON backup schema | All agents |
| `docs/TASKS.md` | Dependency DAG, parallel tracks (`P0-01`..`P2-01`), exclusive file ownership | Lead & Workers |
| `docs/ACCEPTANCE_CHECKLIST.md` | Hard pass/fail engineering and per-track acceptance gates | All agents |
| `docs/BACKLOG_AND_DATA_GAPS.md` | Living ledger of non-blocking gaps & Feature Idea Pool (`IDEA-XX`) | Lead (updated per review) |
| `docs/work-orders/INDEX.md` | Active & archived work order status ledger | Lead & Workers |
| `docs/DISTRIBUTION_AND_SHARING.md` | Mac/Windows local distribution, PWA auto-update & local-folder sync plan | Lead & Workers |

## 4. Directory Ownership
```text
Paulnote/
├── AGENTS.md                        # [Shared Contract — Lead only]
├── docs/                            # [Shared Contract — Lead only]
├── src/
│   ├── types/                       # [P0-01 init, then Shared Contract — Lead only]
│   ├── styles/                      # [P0-01] Global CSS tokens & dot-grid utilities
│   ├── lib/
│   │   ├── idb.ts                   # [P0-01] IndexedDB persistence driver
│   │   ├── backup.ts                # [P0-01] JSON export/import serializer & validator
│   │   ├── geometry.ts              # [P0-01] World/screen transforms & rect helpers
│   │   ├── dnd.ts                   # [P1-03] Drag hit-testing & column insertion math
│   │   └── lineRouting.ts           # [P1-04] Anchor calculation & Bezier/straight routing
│   ├── store/                       # [P0-01] Zustand workspace store, history & selectors
│   ├── hooks/
│   │   ├── useCanvasViewport.ts     # [P1-01] Pan/zoom pointer & wheel controller
│   │   ├── useKeyboardShortcuts.ts  # [P1-01] Global shortcuts (Undo/Redo/Delete/Search)
│   │   ├── useExternalDrop.ts       # [P1-01] OS file drag-drop & clipboard paste handler
│   │   └── useCardDrag.ts           # [P1-03] Free drag & column drag-in/reorder/drag-out
│   └── components/
│       ├── chrome/                  # [P1-01] TopBar, Breadcrumbs, LeftToolRail, ZoomControls
│       ├── canvas/                  # [P1-01] DotGridCanvas, SelectionBox, DragGhost
│       ├── cards/                   # [P1-02] CardFrame, Note, Link, Todo, Image, Table
│       ├── containers/              # [P1-03] ColumnCard, BoardCard, IconColorPicker
│       ├── lines/                   # [P1-04] LinesLayer, LineItem, LineToolbar
│       └── workspace/               # [P2-01] WorkspaceCanvas, SearchModal, UnsortedDrawer, BackupModal
├── tests/
│   ├── unit/                        # [Owned by respective track]
│   └── e2e/                         # [P2-01] End-to-end integration tests
└── src/App.tsx                      # [P0-01 shell -> P2-01 final integration]
```
*(Track IDs follow `P<phase>-<seq>` such as `P0-01`, `P1-01`, `P2-01`, `HF-01` and are never reused once accepted.)*

## 5. Verification Commands
*(Configured during `P0-01`)*
- Typecheck: `npm run typecheck` (`tsc --noEmit`)
- Tests: `npm run test` (`vitest run`)
- Build: `npm run build` (`vite build`)
