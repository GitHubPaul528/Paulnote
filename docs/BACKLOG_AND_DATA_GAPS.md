# Backlog, Data Gaps & Feature Idea Pool

> Maintained by the Lead after every acceptance review and whenever new ideas emerge. Tracks deferred polish items, known limitations, and candidate features (`IDEA-XX`) without disrupting active work orders.

## 1. Non-Blocking Gaps & Polish Ledger

| Date | Track | ID | Category | Description | Fallback Behavior | Priority | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | Init | GAP-01 | Offline UX | Link card favicons rely on domain icon URLs which may be unreachable when completely offline | Render crisp inline Lucide `Globe` icon fallback on `<img>` `onError` | P2 | OPEN |
| 2026-12-09 | Init | GAP-02 | Storage | Large high-res images (>5MB) pasted repeatedly can grow IndexedDB backup file size | Resolved in `P4-02` (auto WebP/JPEG compression <=2400px + storage stats) | P3 | CLOSED |
| 2026-12-10 | P2-01 | GAP-03 | Testing | Root `vite.config.ts` collects `tests/unit/` only; browser E2E suite runs via `tests/e2e/vitest.config.mjs` | Resolved in `P4-02` (`npm run test:e2e` and `npm run start:app` added to `package.json`) | P3 | CLOSED |
| 2026-12-10 | User QA | GAP-04 | Chrome UX | Redundant second sub-header bar (`BoardSubHeader`) wastes vertical space on `Home` and renders overly wide title input focus ring | Resolved in `HF-01` (Home uses single-row TopBar; sub-boards use compact centered title) | P1 | CLOSED |
| 2026-12-10 | P4-01 | GAP-05 | Undo UX | Pasting multiple copied cards via `cardClipboard` records one Undo step per created card | Acceptable for MVP; batch into single Undo frame if store adds `createCardsBatch` later | P3 | OPEN |
| 2026-12-10 | User QA | GAP-06 | Import UX | Milanote Markdown importer lays out free cards in a single long horizontal row and splits every `\n\n` paragraph unconditionally | Resolved in `HF-03` (3-column grid wrap + optional "合并连续文本段落为单张笔记卡片" toggle) | P2 | CLOSED |
| 2026-12-11 | User QA | GAP-07 | Drag UX | `ColumnCard` renders title as an always-active `<input>`, blocking header drag when grabbing the title text | Resolved (Column title renders as plain text for instant drag, double-click enters inline `<input>` edit mode) | P1 | CLOSED |
| 2026-12-11 | P5-03 | GAP-08 | Export Parity | `exportBoardToPng` still renders lines with default 1.5px grey + end-arrow only, without custom `color`/`startMarker`/`dashed`/`strokeWidth` | Resolved in `P6-08` (`exportBoard.ts` renders custom color, strokeWidth, dashed, and startMarker arrows) | P3 | CLOSED |
| 2026-12-11 | P5-04 | GAP-09 | Trash UX | Keyboard `Delete`/Backspace, CardFrame delete button, and ContextMenu delete still call `deleteCards` directly while Trash button & drag-to-trash call `moveCardsToTrash` | Resolved (keyboard `Delete`, CardFrame delete, and ContextMenu delete all route to `moveCardsToTrash`) | P2 | CLOSED |
| 2026-12-11 | P5-01 | GAP-10 | Color Parity | `BoardTreePopover.tsx` and `exportBoard.ts` still resolve board color via `var(--icon-*)` preset names only, ignoring custom `#RRGGBB` hex | Resolved in `P6-08` (both use `resolveBoardColorStyle`) | P3 | CLOSED |
| 2026-12-11 | P5-02/05 | GAP-11 | Parity | `cardClipboard.ts` does not copy `topStripColor`/`transparent`/`labels`; `exportBoard.ts` PNG does not draw `ImageCard.annotations` | Resolved (`d333f56` for clipboard + `P6-08` for PNG image annotations & Phase 6 cards) | P3 | CLOSED |
| 2026-12-11 | User QA | GAP-12 | Unsorted UX | `UnsortedDrawer` uses a modal `<dialog>` with backdrop that blocks canvas & LeftToolRail drag; pill copy is `X 条未整理` | Resolved (`d333f56`): non-modal docked right sidebar `[data-unsorted-panel]` supporting LeftToolRail & canvas drag-in, pill `未整理（X 张卡片）` | P1 | CLOSED |

## 2. Feature Idea Pool (需求池)

> Status: `IDEA` (brainstormed) | `PENDING` (user-approved candidate) | `PROMOTED` (converted to `P<phase>-<seq>` work order) | `DROPPED`

| ID | Feature Idea | User Value / Highlight | Data / Schema Cost | Status | Promoted Work Order |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `IDEA-01` | Link Card Auto-Title Fetch (Optional Local Helper) | Auto-populate webpage `<title>` & meta description when pasting URLs (e.g., Wikipedia articles) | Zero schema change (populates existing `LinkCard.title`) | `PENDING` | — |
| `IDEA-02` | Milanote Export Importer (HTML / Markdown) | One-time migration tool to import existing Milanote boards into Paulnote | Zero schema change (maps to existing `Board`/`Card` entities) | `PROMOTED` | `P3-04` |
| `IDEA-03` | Board Export to Markdown / PNG | Export a single board or essay outline column into clean Markdown or high-DPI PNG | Zero schema change | `PROMOTED` | `P3-03` |
| `IDEA-04` | Multi-Select Marquee Alignment, Duplicate & Card Tints | Box-select multiple free cards to auto-align/distribute, `⌘D` duplicate, soft card tints, `Shift+1` fit | Additive optional `tint` field | `PROMOTED` | `P3-01` |
| `IDEA-05` | Offline PWA Desktop Install + Light/Warm/Dark Themes | Install Paulnote to macOS Dock via Chrome PWA + switch Light/Warm/Dark studio themes | Zero schema change (IDB preferences key) | `PROMOTED` | `P3-02` |
| `IDEA-06` | `Document` 长文档卡片 | 支持**图标视图（紧凑图标+标题+字数）↔ 卡片预览视图（正文缩略预览+顶条/标签/备注）**一键切换，双击弹出沉浸式长文编辑器，适合《写作》看板长文起草 | Additive `CardType: 'document'` (`title`, `body`, `wordCount`, `viewMode: 'icon'\|'card'`) + 左侧 `更多 …` 弹出面板 | `PROMOTED` | `P6-01` |
| `IDEA-07` | `Heading` 画布无边框大标题 | 透明无边框分区标题（支持 H1/H2/H3 字号与左/中对齐），适合《Tattoo》《自驾环游》大画布视觉分区 | Additive `CardType: 'heading'` (`text`, `level: 1\|2\|3`, `align`) | `PROMOTED` | `P6-02` |
| `IDEA-08` | `Color` Pantone 风格色卡 | 色块 + HEX/RGB 自动换算 + 一键复制色值 + 自定义色名与取色器，适合情绪板与设计参考 | Additive `CardType: 'color'` (`hex`, `name`) | `PROMOTED` | `P6-03` |
| `IDEA-09` | `Audio / Video` 音视频嵌入卡 | 粘贴 B 站 / YouTube / 网易云音乐链接或本地音频文件，直接在画布内嵌播放，适合《古典音乐》看板 | Additive `CardType: 'media'` (`mediaKind`, `url` / `assetId`, `title`) | `PROMOTED` | `P6-04` |
| `IDEA-10` | `Sketch` 矢量手绘草图卡 | 卡片内双击进入自由涂鸦（画笔/粗细/颜色/橡皮/撤销），支持画布底色与可开关的底部 `Caption` 说明栏，以轻量 SVG 路径数组存入 IndexedDB | Additive `CardType: 'sketch'` (`strokes`, `viewBox`, `caption?`) | `PROMOTED` | `P6-05` |
| `IDEA-11` | 持久化回收站抽屉（Recycle Bin） | 删除卡片/分栏/子看板先软删除进入本地回收站，点击左下角「回收站」可查看最近删除列表、一键还原到原看板或手动清空 | Low（`WorkspaceSnapshot.trash` + `moveCardsToTrash` / `restoreFromTrash` / `emptyTrash`） | `PROMOTED` | `P5-04` |
| `IDEA-12` | Board 多图标库与自定义徽章（分类 Lucide 100+ / Emoji / 字母数字 / 上传小图 / 自定义色） | 参照 Milanote 图标弹窗：左侧分类导航 + 中英搜索（100+ Lucide）/ Emoji / 字母数字徽章（`1`、`2`、`W`）/ 上传本地小图（存 IndexedDB `assets`），颜色支持自定义取色器，100% 离线兼容老数据 | Low（`Board.icon` 兼容老 14 枚举并支持 `lucide:` / `emoji:` / `text:` / `asset:` 前缀；`iconColor` 兼容自定义 HEX） | `PROMOTED` | `P5-01` |
| `IDEA-13` | 卡片上下文属性栏与视觉增强（Note 透明底 / 顶部色条 `Top strip` / `Labels` 标签 / Link 备注 `Caption` / Column 分栏配色） | 借鉴 Milanote 左侧动态上下文栏：Note 支持透明无框底、顶部 3px 彩色细条、自定义取色与彩色 `Labels`；Link 支持顶部色条与底部 `Caption` 备注（复用已有 `description` 字段）；Column 支持整栏底色/顶部色条 | Low（`BaseCard` 增量可选 `topStripColor?: string`、`transparent?: boolean`、`labels?: CardLabel[]`） | `PROMOTED` | `P5-02` |
| `IDEA-14` | `To-do` 待办截止日期（`Due date`） | 给单条待办或待办卡设置轻量日期（`YYYY-MM-DD`），支持今日高亮与逾期温和标红（跳过多人 Assign/Reactions/Comment） | Low（`TodoItem` 增量可选 `dueDate?: string`） | `PROMOTED` | `P5-06` |
| `IDEA-15` | `Line` 连线样式增强（颜色 / 双向箭头 / 虚线 / 粗细 / 自由端点） | 补齐 Milanote 连线属性：支持连线配色、`startMarker` 双向箭头、`dashed` 虚线、`strokeWidth`（细/中/粗三档），以及未绑定卡片的自由坐标端点 | Low（`ConnectorLine` 增量可选 `color`, `startMarker`, `dashed`, `strokeWidth`） | `PROMOTED` | `P5-03` |
| `IDEA-16` | `Image` 图片裁剪/翻转与图上标注（复用 `ImageLightbox` 底部浮动条） | 在现有全屏 `ImageLightbox` 底部扩展双模式白条：`Edit`（裁剪 / 90°旋转 / 水平翻转 / 垂直翻转 + 保存）与 `Draw on`（画笔 / 选中笔迹 / 橡皮 / 颜色 / 粗细 / 撤销重做 + 保存） | Low（裁剪翻转直接更新 IndexedDB Blob；图上标注复用 `ImageCard.annotations` 矢量 strokes） | `PROMOTED` | `P5-05` |
