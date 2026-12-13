<div align="center">

<img src="./public/icons/icon.svg" width="72" height="72" alt="Paulnote Logo" />

# Paulnote

**把收集的资料、要做的事和长文放在同一张本地画布上。**

**简体中文** | [English](./README.en.md) | [更新日志](./CHANGELOG.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

<img src="./docs/assets/hero.svg" width="100%" alt="Paulnote Workspace Preview" />

</div>

## 从收集资料到推进项目

Paulnote 无需账号和后端。在无限画布上拖放 12 种卡片，用箭头串起相关想法，再用分栏或子看板整理项目。

| 想做什么 | 操作方法 |
| --- | --- |
| 收集资料 | 把网址、颜色、表格或清单粘贴到画布上即可建卡。遇到重复链接，可以定位原卡，也可以再存一份。 |
| 把笔记变成任务 | 右键选择「转换为」，在原位把笔记转成清单。可能丢失的内容会在确认前列出，连线保留，撤销一次即可恢复。 |
| 整理画布 | 多选卡片，一键排成行、列或网格。复制样式时只应用目标卡支持的属性，正文保持不变。 |
| 安排今天的工作 | 按 `⌘/Ctrl + K` 组合筛选标签、类型和日期。切到「今日待办」，跨看板查看逾期、今天及未来七天到期的任务，直接勾选完成。 |
| 接着读长文 | 从文档目录跳到指定章节，在同一设备上重新打开时可回到上次阅读的位置。 |

在空白画布上按 `⌘/Ctrl + Shift + V` 粘贴纯文本。用 `⌘/Ctrl + Shift + C` 复制样式后，选中目标卡再按前一个快捷键即可粘贴样式。按 `?` 查看快捷键。

## 安装与备份

在 macOS 或 Windows 上用 Chrome 或 Edge 打开 Paulnote，点击地址栏的「安装 Paulnote」。首次联网加载并完成缓存后即可离线使用。有新版本时可先查看更新内容，暂缓后可从顶部工具栏重新打开。

看板和附件保存在当前浏览器的 IndexedDB 中，清除网站数据可能导致内容丢失。打开「备份」可查看附件占用和最近一次确认写入的外部备份。导出 `.paulnote.json` 后请检查下载文件，也可在支持的浏览器中关联本地文件夹自动保存。仅发起下载时，应用无法确认文件已写入磁盘。

### 在线媒体

离线时仍可查看已保存的标题和备注、播放本地文件。联网且媒体缺少标题时，应用可能用作品地址或标识向原平台查询标题。加载外部播放器和网站图标也会连接相应网站。

## 本地开发

使用 Node.js 20 或以上版本。生产构建会解码并校验模板图片，构建和浏览器测试都需要 Chrome 或 Chromium。若浏览器安装在非默认位置，请将环境变量 `CHROME_BIN` 设为浏览器可执行文件的路径。

```bash
npm ci
npm run dev
```

另开终端运行检查。

```bash
npm run typecheck
npm run test
npm run build
npm run test:e2e -- --no-file-parallelism
```

[MIT License](./LICENSE)
