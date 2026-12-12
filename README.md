<div align="center">

<img src="./public/icons/icon.svg" width="72" height="72" alt="Paulnote Logo" />

# Paulnote

**灵感源自 Milanote 的纯本地开源视觉白板工作台**  
*A local-first, zero-backend visual canvas workspace — infinite dot-grid boards, columns, arrows, sketches & rich cards, 100% stored on your own device.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Local First](https://img.shields.io/badge/Data-100%25%20Local%20IndexedDB-16a34a.svg)](#纯本地数据架构)
[![Zero Backend](https://img.shields.io/badge/Backend-Zero%20Server-0f172a.svg)](#纯本地数据架构)
[![PWA Offline](https://img.shields.io/badge/PWA-Mac%20%26%20Windows%20Offline-4f7df3.svg)](#普通用户30-秒安装为桌面应用)
[![React 19 + TypeScript](https://img.shields.io/badge/Stack-React%2019%20%C2%B7%20TS%20%C2%B7%20Tailwind%20v4-6366f1.svg)](#本地开发与构建)

<br />

<img src="./docs/assets/hero.svg" width="100%" alt="Paulnote Workspace Preview" />

</div>

---

## ✨ 为什么做 Paulnote？

喜欢 **Milanote** 的空间整理与视觉思考体验，但更希望：
- **零账号、零订阅、零后端**：看板、笔记和本地附件保存在浏览器中，无需注册或配置服务器。外部媒体的联网方式见下文。
- **开箱即用、断网也能写**：浏览器打开 30 秒即可一键安装为 Mac / Windows 独立桌面 App（PWA）；
- **真正属于你的文件**：支持一键导出 `.paulnote.json` 完整备份，也支持 Chrome / Edge **绑定本地硬盘或 iCloud / OneDrive 文件夹自动落盘**，彻底不受浏览器缓存制约。

---

## 🧩 核心特性一览

| 维度 | 能力说明 |
| :--- | :--- |
| **无限点阵画布** | 平滑缩放（`25%–200%`）、`18px` 点阵精准磁吸（按住 `Option/Alt` 自由微调）、框选多选、对齐分布、`Shift+1` 适配全貌、可折叠小地图与多级看板目录树 |
| **12 种卡片类型** | **笔记**（富文本/透明无框底/顶部色条/标签）、**链接**（带备注）、**待办**（截止日期与今日/逾期高亮）、**表格**（支持 Excel/TSV 粘贴与拖拽调列宽）、**图片**（自动压缩/灯箱裁剪翻转/图上矢量涂鸦）、**看板**（无限层级嵌套 + 100+ 分类图标/Emoji/自定义取色）、**分栏**、**长文档**（图标/卡片双视图 + 沉浸式 Markdown 写作）、**无边框大标题**、**Pantone 色卡**（HEX/RGB 一键复制）、**音视频**（在线嵌入、原站链接与本地文件）、**手绘草图** |
| **画布自由涂鸦 & 大画板** | **Sketch 草图卡**：纯白画纸双击弹出居中大画板；**Draw 全画布涂鸦**：直接跨卡片圈注，自动按空间距离聚类拆分，支持单条笔触点选拖动、改色与撤销 |
| **三手柄连线箭头** | 跨分栏/跨卡片自由连线，支持拖动起点/终点/弧度控制点，自定义颜色、虚线、粗细与双向箭头 |
| **丝滑交互与主题** | 统一 `Drag-First` 交互（按住即拖、双击编辑）、右侧非阻塞「未整理」常驻栏、持久化回收站、浅色 / 暖纸 / 暗色三套工作室主题 |
| **迁移与导出** | 将 Markdown / HTML 导入当前看板或新看板，可导出 Markdown、带附件的 ZIP 包或高清 PNG |

---

## 使用卡片

- **音视频**　粘贴链接后，按钮显示「嵌入」时可在卡片内打开播放器，显示「保存链接」时用右侧箭头前往原站。拖动预览区可移动卡片，单击后可操作播放器。
- **图片**　拖出空卡片后可先写标题，再双击上传图片。没有标题和说明时只显示图片，可从工具栏补充文字。
- **文字**　选中待办文字后，可在格式栏调整整项的粗细、文字颜色和高亮。卡片标题和说明的高亮随文字换行。

### 在线媒体和离线使用

支持嵌入的链接包括哔哩哔哩、抖音、腾讯视频、优酷、网易云音乐、QQ 音乐、YouTube、Vimeo、TikTok、Spotify、Apple Music、Apple 播客和 SoundCloud 等平台的部分分享地址。短链接未能识别时，可在浏览器打开后复制完整作品地址。播放权限由原平台决定。

在音视频卡或普通链接卡中添加或更换支持的媒体链接时，Paulnote 优先保留手填标题。有些分享文案自带作品名，粘贴时即可识别。只有缺少标题且联网时，才会向对应平台查询。查询直接发往原平台，仅使用作品地址或标识，不上传笔记内容。平台限制访问时，仍可保存链接并手动命名。加载外部播放器、网站图标或打开原链接时，浏览器会连接相应网站。

离线时跳过标题查询，已保存的标题和链接仍可查看、编辑。外部媒体需要联网播放，离线收听或观看请使用本地文件。

---

## 🚀 普通用户：30 秒安装为桌面应用（Mac / Windows）

打开部署好的 Paulnote 链接（支持断网离线使用）：

- **macOS（Chrome / Edge）**：点击地址栏最右侧的 **「安装 Paulnote」** 图标 → 自动安装到「应用程序」和 Dock，像原生软件一样独立窗口运行。
- **Windows（Edge / Chrome）**：点击地址栏最右侧的 **「应用可用 / 安装 Paulnote」** 图标 → 勾选固定到桌面或任务栏，双击图标直接打开。

> 💡 **数据安全建议**：点击右上角 **「备份」**，可一键绑定本机目录（或 iCloud / OneDrive 文件夹）实现编辑后自动落盘，或随时导出 `.paulnote.json` 完整备份文件，换电脑一键还原。

---

## 🏗️ 纯本地数据架构

```mermaid
flowchart LR
  UI["React 19 无限画布 & 12 种卡片"] --> Store["Zustand 状态中心<br/>(50 步撤销 / 重做)"]
  Store -->|防抖自动持久化| IDB[("本机 IndexedDB<br/>workspace + assets Blobs")]
  IDB <-->|File System Access API| Folder["本地硬盘 / iCloud 文件夹<br/>自动落盘同步"]
  IDB <-->|一键导入 / 导出| JSON[".paulnote.json<br/>完整可移植备份"]
```

- **离线优先**　首次联网加载并完成缓存后，可离线打开工作台。联网检测到新版本时会提示刷新。

---

## ⌨️ 常用快捷键

| 操作 | 快捷键 |
| :--- | :--- |
| 双击空白画布 | 快速新建笔记 |
| 左键拖动空白处 | 按画布底部选择的模式框选卡片或平移画布 |
| 按住 `Space` + 左键拖动 | 临时切换框选与平移，松开恢复 |
| `⌘/Ctrl + B` | 切换加粗 |
| `⌘/Ctrl` + 滚轮 | 以鼠标为中心缩放画布 |
| `⌘/Ctrl + K` | 全局搜索（看板 / 卡片 / 未整理） |
| `⌘/Ctrl + D` / `C` / `V` | 原地复制副本 / 跨看板复制粘贴 |
| `⌘/Ctrl + Z` / `Shift + Z` | 撤销 / 重做（最多 50 步） |
| `Shift + 1` | 缩放并居中适配全部内容 |
| `?` | 打开完整快捷键与安装帮助 |

---

## 🛠️ 本地开发与构建

环境要求：Node.js 20+

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务
npm run dev

# 3. 类型检查、单元测试与生产构建
npm run typecheck
npm run test
npm run build

# 4. 运行 Chrome 端到端回归测试（需本机 Chrome）
npm run test:e2e
```

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源，欢迎自由使用、修改与分享。
