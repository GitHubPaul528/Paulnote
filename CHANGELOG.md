# Changelog / 更新日志

All notable changes to Paulnote are curated here by release.<br>
本文件按版本提炼记录 Paulnote 的重要更新。

## [Unreleased]

## [v0.6.6] - 2026-12-17

> **版本亮点**　修复待办长按 `Backspace` 串删行与卡片的问题，统一看板单击选中与二次点击改图标的手感，并扩大分栏可拖拽热区。感谢冷明海的反馈。
>
> **Release Highlights**　Holding Backspace inside a to-do item now stops at the empty line instead of deleting rows or the card. Board icons now select on the first click and edit on the second, and columns drag reliably from any blank surface. Thanks to 冷明海 for reporting the Backspace issue.

### 🛠 优化 / Improved

- **看板选中与改图标 / Board selection and icon editing**　未选中时点击看板任意位置（含图标）统一只选中，便于直接删除、复制或拖动；已单选后再单击图标弹出图标与颜色面板，双击始终进入画板。First click anywhere on an unselected board card (including its icon) selects it for Delete, Duplicate or drag; clicking the icon again while selected opens the icon picker, while double-click always opens the board.
- **分栏拖拽热区 / Column drag target**　标题上下留白、边缘、卡片间隙与空槽均可直接拖拽移动整列，不再局限于标题文字区域，且不干扰内部子卡片交互。Drag columns from their top/bottom padding, header gap, margins, or empty well without interfering with child cards or resize handles.

### 🐛 修复 / Fixed

- **待办退格键防串删 / Safe Backspace in to-do items**（感谢冷明海反馈）　在单条待办中长按或连按 `Backspace` 最多清空当前行文字，不再继续删除上方待办项或整张卡片。Holding or repeating Backspace in a to-do item stops once that row's text is empty and no longer cascades to delete preceding items or the card.

## [v0.6.5] - 2026-12-17

> **版本亮点**　把卡片拖到看板图标上松手就能直接放进对应画板，待办清单每一行悬停 200ms 后可一键删除。感谢陈昱竹与冷明海的反馈建议。
>
> **Release Highlights**　Drop cards directly onto a board icon to move them into that board, and hover a to-do row for 200 ms to reveal a quick delete button. Thanks to 陈昱竹 and 冷明海 for suggesting these improvements.

### ✨ 新增 / Added

- **拖卡入画板 / Drop cards into boards**（感谢陈昱竹提出建议）　将单张或多张卡片（含分栏及分栏内卡片）拖到画布看板或分栏内看板图标上时，目标图标放大高亮并显示「移入看板」提示，卡片同步轻缩；松手后图标回弹并浮现 `+N` 提示，自动避开已有内容且支持一步撤销。Drag one or more cards onto a board card or nested board icon to move them into that board with magnetic hover highlights, a bounce confirmation, non-overlapping placement, and single-step undo.
- **待办单行悬停删除 / Hover-to-delete to-do rows**（感谢冷明海提出建议）　鼠标在待办某一行停留 200ms 后，右侧同步淡入日历与删除图标，点击 `×` 即可删除该行并支持撤销；快速划过不闪烁、不误触。Hover over any to-do row for 200 ms to reveal synchronized due-date and delete icons; click to remove the row with full undo support while keeping normal scanning clutter-free.

## [v0.6.4] - 2026-12-15

> **版本亮点**　从卡片拖出箭头就能新建相连的卡片。调整布局时，连线会跟着卡片换边，从模板新建的看板也会避开已有内容。
>
> **Release Highlights**　Drag an arrow to create a connected card. Connectors switch sides as you rearrange cards, and new template boards find room on the canvas.

### ✨ 新增 / Added

- 将「连接箭头」拖到空白处，选择卡片类型即可新建并连接。一次撤销可同时移除新卡和连线。Drag the arrow tool to empty space and choose a card type. Undo once to remove both the card and its connection.

### 🛠 优化 / Improved

- 拖动端点时，沿卡片边缘每隔一格吸附一次，只显示当前落点。Endpoints snap at grid intervals along card edges. Only the current snap point appears.
- 分栏内外的看板图标大小和圆角一致。窄栏中，标题排到图标下方。Board icons keep the same size and corner radius inside and outside columns. Narrow columns show titles below the icon.

### 🐛 修复 / Fixed

- 手动拖过的端点也能随卡片换边，连线工具栏会避开端点。画布和导出的 PNG 中，连线从卡片下方经过。Manually adjusted endpoints can switch sides again. The toolbar leaves them clear, and lines pass behind cards on the canvas and in PNG exports.
- 模板库新建的看板入口会避开已有卡片和长分栏，尽量与附近的看板对齐。New template board entries avoid existing cards and tall columns and align with nearby boards when space allows.

## [v0.6.3] - 2026-12-13

> **版本亮点**　四种快捷布局的悬停预览和新建卡片同步更新，已有卡片保持原样。
>
> **Release Highlights**　All four quick layouts now show the new styling on hover and on insertion. Existing cards stay unchanged.

### 🛠 优化 / Improved

- 中心主题用反白突出，分支标题可直接编辑。The central topic uses reversed text, and branch titles remain editable.
- 在其他设备恢复含新增浅色卡片的备份前，请先更新至 v0.6.3 或更高版本。Update the receiving device to v0.6.3 or later before restoring backups with the new soft colors.
- 快捷布局用同色系的分栏与浅色笔记搭配色条和加粗标题。Quick layouts pair each column with a softer shade of the same hue, accent strips and bold titles.

## [v0.6.2] - 2026-12-13

> **版本亮点**　模板库把生活、创作、学习和工作分组排在一起。搜索、预览和返回时，窗口保持原位。
>
> **Release Highlights**　Browse Life, Creative, Learning and Work together in one gallery. The dialog stays in place as you search, preview and return.

### 🛠 优化 / Improved

- 四种快捷布局用底色区分方案、任务状态、优先级和分支。悬停预览与新建卡片配色一致，已有卡片不变。Quick layouts now use theme colors for comparisons, task states, priorities and branches. Hover previews match new cards. Existing cards stay unchanged.
- 封面下方居中显示模板名，打开预览可查看案例名。桌面每组四列，窄屏每组两列。Template names sit below the covers, with example titles in the preview. Each group uses four columns on desktop and two on narrow screens.

## [v0.6.1] - 2026-12-13

> **版本亮点**　16 套模板换上按用途设计的手账拼贴封面。旅行攻略用地图和行李箱来辨认，打开示例仍能看到京都鸭川的实景。
>
> **Release Highlights**　All 16 templates have new collage covers. Look for the map and suitcase to plan a trip, then open the example to see the original Kyoto river photo.

### 🛠 优化 / Improved

- **模板库 / Template gallery**　封面独立于案例图片，创建看板不会把封面添加到附件。Gallery artwork stays separate from the example images and adds no attachments to new boards.
- **官网与指南 / Website and guides**　官网与中英文指南采用同一张实机分镜看板截图，更新桌面安装和文档导入说明。The website and both guides share a screenshot of a real storyboard. The website now explains desktop installation and supported import formats.

### 🐛 修复 / Fixed

- 更正了离线使用、本地备份和外部媒体联网条件的描述。Clarified when offline use is available, how to back up local data and when media features may contact external sites.

## [v0.6.0] - 2026-12-13

> **版本亮点**　从 16 套可编辑的离线案例开始，或在当前看板下方追加一组空白卡片。再次打开搜索时，可以从最近访问的内容继续。
>
> **Release Highlights**　Start with one of 16 editable offline examples or append a quick layout below your work. Reopen search to pick up from recent visits.

### ✨ 新增 / Added

- **看板模板库 / Board templates**　按生活、创作、学习、工作浏览或搜索。预览后可保留示例内容，也可仅保留布局。新看板独立可编辑，创建可一步撤销。Browse Life, Creative, Learning and Work, or search by keyword. Preview a template, then create an independent board with examples or just the layout. Undo creation in one step.
- **边缘吸附 / Edge anchors**　拖动连线端点到卡片内松手，端点吸附到最近的边缘位置。移动或缩放卡片时保留落点。Drop an endpoint on a card to anchor it at the nearest point on its perimeter. The anchor follows the card as it moves or resizes.

### 🛠 优化 / Improved

- **快捷布局 / Quick layouts**　首页和子看板都能悬停预览四种布局，点击后追加到已有内容下方。Hover over the four layout icons on the home board or a nested board to preview them. Click to append below existing content.
- **搜索 / Search**　显示最近访问，按范围、类型、日期和标签筛选，移除条件时保留关键词。卡片工具栏提示在悬停 200 毫秒后显示。Resume from recent visits and filter by scope, type, date or tag without losing the query. Card toolbar hints appear after 200 ms.
- **备份 / Backups**　本地备份、恢复和文档导入分栏显示。桌面端可同时查看保存记录和空间占用。Backup, restore and document import have separate tabs. Desktop users can see save history and storage usage together.

### 🐛 修复 / Fixed

- 切换筛选条件时搜索弹窗不再跳动。切换导入目标或导出格式时操作按钮保持原位。The search dialog stays in place when filters change. Import and export actions stay put when switching destinations or formats.

## [v0.5.0] - 2026-12-13

> **版本亮点**　把资料粘贴到画布，原位转成清单，再从「今日待办」跟进各个看板的任务。备份面板现在会标明最近一次确认写入外部文件的时间。
>
> **Release Highlights**　Paste references onto the canvas, turn notes into checklists and follow tasks across boards in Today. Backup now shows when an external write last succeeded.

### ✨ 新增 / Added

- **智能粘贴与转换 / Paste and convert**　粘贴网址、颜色、表格或清单直接建卡。原位转换前可预览可能丢失的内容。Paste URLs, colors, tables or checklists as cards and review potential losses before converting in place.
- **跨看板任务 / Tasks across boards**　组合筛选标签、类型和日期，查看逾期、今天及未来七天的任务。Combine tag, type and date filters and review overdue tasks and those due today or in the next seven days.
- **备份状态 / Backup status**　查看去重后的附件占用，区分浏览器保存、已发起下载和已确认的外部备份。Check storage for unique attachments and distinguish browser saves, started downloads and confirmed external backups.

### 🛠 优化 / Improved

- **画布整理 / Canvas layout**　多选后批量排布、复制样式，一步撤销。Arrange cards in rows, columns or a grid and apply compatible styles. Undo each batch in one step.
- **阅读与更新 / Reading and updates**　从目录跳转章节，重开长文时继续阅读。刷新前可预览更新内容。Navigate by heading, resume reading on this device and preview updates before refreshing.

### 🐛 修复 / Fixed

- **链接与附件 / Links and attachments**　重复收藏时可定位原卡，迟到的标题查询结果不会覆盖手填标题，附件标识冲突时保留原文件。Locate existing bookmarks, keep manual titles when lookups finish late and protect existing files from attachment ID conflicts.

---

## [v0.4.0] - 2026-12-13

> **版本亮点**：本版本重点打磨了媒体体验、全卡片统一文字排版与配色体系。粘贴支持的音视频链接时可自动识别作品标题并适配竖屏播放器比例；卡片与分栏的纸感、色条及 8 阶同色系色盘全面统一；同时独立出可复用的工作区标签，让内容分类与视觉配色各司其职。<br>
> **Release Highlights**: This release elevates the media workflow, unified text formatting, and color system across the workspace — adding automatic media title resolution with vertical player fitting, unifying rich-text selection formatting across card types, introducing 8-shade related color palettes alongside paired card/column finishes, and separating reusable workspace tags from visual color presets.

### ✨ 新增 / Added
- **媒体标题自动识别与链接扩展 / Auto Media Title Resolution & Expanded Embeds**：保存支持的音视频链接时自动提取作品标题（优先保留手动命名、离线自动降级），扩展主流平台链接识别并优化抖音等竖屏播放器适配比例。
- **8 阶同色系延展色盘 / 8-Shade Related Color Palettes**：悬停或长按任意预设色即可展开 8 个协调色阶，并保留用户自定义的常用颜色。
- **独立可复用工作区标签 / Reusable Workspace Tags**：将内容标签与卡片视觉配色解耦，支持跨卡片复用与统一管理。
- **空图片卡草稿流 / Image Draft Cards**：支持拖出空图片卡先写标题再双击上传，无标题/说明时仅呈现纯净图片。
- **导入当前看板与回收站预览 / In-Place Markdown Import & Trash Preview**：支持将 Markdown 直接导入当前看板，回收站支持预览卡片内容并独立滚动列表。

### 🛠 优化 / Improved
- **全卡片统一文字格式与高亮换行 / Unified Selection Formatting & Wrapping Highlights**：在笔记、标题、待办、表格单元格和图片说明中共享一致的文字选区格式栏，简化待办格式操作，让青色与深中性高亮与卡片底色清晰分离并随文字自然换行。
- **卡片与分栏材质配色统一 / Paired Card & Column Styles**：统一纸面底色、顶部色条与配对自定义颜色；分栏内看板行样式更简洁，双击标题即可就地重命名。
- **编辑流畅度与画布导航 / Fluid Editing & Canvas Navigation**：支持可逆画布导航，未命名长文档打开即可直接输入；标题字号与对齐按钮改用柔和选中态，精简色板文案与 ZIP 导出说明。

### 🐛 修复 / Fixed
- **交互细节稳定性 / Interaction Polish**：修复日期选择器点击外部未关闭、加粗状态反馈不准确及草图工具栏冗杂等问题。

---

## [v0.3.0] - 2026-12-12

> **版本亮点**：本版本围绕「多主题视觉协调、跨看板分栏复用、表格流畅操作与安全本地备份」进行了深度升级。浅色、暖纸与暗色三套主题的色板和字阶全面统一；支持整列跨看板复制粘贴与原地复制、单看板便携 Markdown 包导出，并加固了本地目录自动同步的安全性与完整性校验。<br>
> **Release Highlights**: This release focuses on coordinated studio themes, whole-column reuse across boards, smoother table interactions, and hardened local folder sync — unifying typography and theme palettes across Light, Warm Paper, and Dark modes, enabling whole-column copy/paste/duplicate and portable single-board Markdown bundle exports, and strengthening folder backup validation.

### ✨ 新增 / Added
- **便携单看板 Markdown 包导出 / Portable Single-Board Markdown Bundles**：支持将单个看板连同内容导出为结构清晰的便携 Markdown 包。
- **整列跨看板复制与原地复制 / Whole-Column Copy, Paste & Duplicate**：支持将整个分栏连同内部卡片跨看板复制粘贴到当前可视画布区域，或直接原地生成副本。
- **标签与备注上下文搜索 / Contextual Label & Remark Search**：全局搜索支持检索工作区标签与链接备注，并展示上下文匹配结果。
- **未整理卡片直落看板与分栏 / Direct Placement from Unsorted**：可将「未整理」栏中的卡片直接拖放到画布或分栏指定位置。

### 🛠 优化 / Improved
- **三套工作区主题与字阶统一 / Coordinated Themes & Shared Typography**：统一浅色、暖纸与暗色主题下的纸面、强调色、墨色与色板映射，规范菜单与卡片字阶，打磨弹窗、选择器与编辑工具栏，并将画布工具分组呈现。
- **表格拖拽与自适应缩放 / Table Dragging & Responsive Resize**：支持从表头或单元格直接拖动表格卡片、双击进入编辑，调整卡片尺寸时列宽与行高自动贴合。
- **重叠防遮挡与卡片显露 / Overlap Offset & Covered Card Reveal**：同看板完全重叠的卡片自动偏移一格网格步长，并支持快速显露被遮挡卡片。

### 🐛 修复 / Fixed
- **本地目录备份与恢复稳定性 / Safe Folder Backup & Asset Validation**：修复切换备份目录取消后待保存编辑中断的问题，完善目录选择安全检查与附件完整性校验。
- **拖拽与回收站持久化 / Dragging & Trash Persistence**：修复待办卡片在文字上拖拽异常（延迟至落点再执行网格吸附）、拖入回收站选中态刷新丢失，以及 Markdown 导出时文档代码块边界闭合问题。

---

## [v0.2.0] - 2026-12-11

> **版本亮点**：本版本重塑了右侧「未整理」常驻栏与画布空间操作体验，对齐 Milanote 的无框看板磁贴与柔和分栏槽位，并补齐了 18px 网格磁吸、边缘自动平移与全局快捷键边界体验。<br>
> **Release Highlights**: This release redesigns the Unsorted drawer for all card types, refines canvas board tiles and column slots to a cleaner studio aesthetic, and polishes 18px grid snapping, edge auto-panning, and keyboard shortcut behavior.

### ✨ 新增 / Added
- **全新「未整理」抽屉 / Redesigned Unsorted Drawer**：全面支持所有卡片类型通过拖拽自由进出右侧「未整理」常驻栏。
- **边缘自动平移与层级管理 / Drag Edge Auto-Pan & Z-Index Control**：拖拽卡片至画布边缘时自动平移视野，支持按创建/拖拽顺序管理卡片层级并新增「置于底层」。

### 🛠 优化 / Improved
- **看板与分栏视觉精修 / Frameless Board Tiles & Floating Toolbars**：画布看板采用无框磁贴样式、分栏内采用柔和槽位样式，悬停工具栏外浮避免遮挡标题；新建表格默认初始化为 3×3（`324px` 宽度）。
- **网格精准对齐 / 18px Grid Snapping**：新建与导入的卡片统一自动对齐 `18px` 点阵网格。

### 🐛 修复 / Fixed
- **快捷键与看板拖拽修复 / Shortcuts & Board Tile Dragging**：修复焦点在卡片内时 `⌘/Ctrl+D` 失效、`⌘/Ctrl+A` 全选及点击空白/`Esc` 清除选区行为，修复从看板图标块拖动误触图标选择器的问题。

---

## [v0.1.0] - 2026-12-11

> **版本亮点**：Paulnote 首个开源版本发布！提供纯本地、零后端的无限点阵视觉白板工作台，内置 12 种卡片、浏览器 IndexedDB 持久化、`.paulnote.json` 完整备份及可一键安装的 Mac / Windows 离线桌面应用（PWA）。<br>
> **Release Highlights**: Initial open-source release of Paulnote — a 100% local-first, zero-backend infinite dot-grid visual workspace with 12 card types, IndexedDB persistence, portable `.paulnote.json` backup, and one-click offline desktop PWA installation for macOS and Windows.

### ✨ 新增 / Added
- **无限点阵视觉白板与 12 种卡片 / Infinite Dot-Grid Canvas & 12 Card Types**：涵盖笔记、链接、待办、表格、图片、嵌套看板、分栏、长文档、大标题、色卡、音视频与手绘草图，支持三手柄连线箭头与自由涂鸦。
- **纯本地持久化与可移植备份 / Local-First Storage & Portable Backup**：全部数据存储于本机 `IndexedDB`，支持 `.paulnote.json` 完整导入导出与本地目录同步。
- **PWA 独立桌面应用体验 / Standalone Desktop PWA**：浏览器标签页展示产品安装引导页，安装为独立桌面应用后自动直达工作台并支持离线运行。

### 🐛 修复 / Fixed
- **PWA 与待办布局修正 / PWA Mode Switching & Todo Wrapping**：修复切换到独立窗口模式时的响应式跳转以及固定宽度待办卡片内长文本换行问题。
