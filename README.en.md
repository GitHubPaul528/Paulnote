<div align="center">

<img src="./public/icons/icon.svg" width="72" height="72" alt="Paulnote Logo" />

# Paulnote

**A local-first canvas for collecting references, planning work and writing.**

[简体中文](./README.md) | **English** | [Changelog](./CHANGELOG.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

<img src="./docs/assets/hero.svg" width="100%" alt="Paulnote Workspace Preview" />

</div>

## Organize ideas on a local canvas

Paulnote runs in your browser without an account or backend. Arrange notes, links, to-dos, tables, images, long documents, swatches and sketches on an infinite dot-grid canvas, structured with nested boards and columns.

- **Connect cards** — Drag the arrow tool to another card or drop it on empty canvas and choose a card type. Undo once to remove the new card and connection together.
- **Adjust a line** — Select a line and drag an endpoint to snap it along the edge at grid intervals. Drag the midpoint to adjust the curve. Endpoints switch sides as cards move.
- **Templates & quick layouts** — When you want a starting structure, open **Templates** in the bottom toolbar to preview 16 offline board templates (keep examples or just the layout), or hover the four quick layout icons to append cards below existing content.

## Organize your work

| Task | How to do it |
| --- | --- |
| Collect references | Paste a URL, color, table or checklist onto the canvas. If a link matches a saved card, jump to it or keep another copy. |
| Turn notes into tasks | Right-click a note to convert it in place. Review potential losses before confirming. Connections stay attached and one undo restores the note. |
| Tidy a board | Select several cards to arrange them in rows, columns or a grid. Copy compatible styles without copying the content. |
| Plan your day | Press `⌘/Ctrl + K` to reopen a recent item or filter by scope, tag, type or date. Open Today to check off overdue tasks and those due today or in the next seven days across boards. |
| Resume writing | Use the document outline to jump to a section. Reopen a long document on this device to pick up where you left off. |

On a blank canvas, use `⌘/Ctrl + Shift + V` to paste plain text. With cards selected and a style copied using `⌘/Ctrl + Shift + C`, the same paste shortcut applies that style. Press `?` for shortcuts.

## Install and back up

Open [Paulnote](https://paulnote.yisa.art/) in Chrome or Edge on macOS or Windows and choose **Install Paulnote** from the address bar or browser menu. After the first online load finishes caching, you can work offline. Preview updates before refreshing or reopen a deferred update from the toolbar.

Boards and attachments live in this browser’s IndexedDB. Clearing site data can erase them. Open **Backup** to check attachment usage and the last confirmed external write. Use **Local backup** to save a `.paulnote.json` file and verify the download, or connect a local folder in a supported browser for automatic saves. A started download alone cannot confirm that the file reached disk.

Before restoring a backup with the new soft card colors, update Paulnote on the target device to v0.6.3 or later. Use **Restore** for a workspace backup and **Import documents** for individual files.

### Online media

Offline, you can still read saved titles and notes and play local files. When online, Paulnote may query the source platform for a missing title using the media URL or ID. Loading external players and site icons also connects to those sites.

## Local development

Use Node.js 20 or later. Production builds decode and validate template images, so both builds and browser tests require Chrome or Chromium. For a custom installation, set `CHROME_BIN` to the browser executable path.

```bash
npm ci
npm run dev
```

Run checks in another terminal.

```bash
npm run typecheck
npm run test
npm run build
npm run test:e2e -- --no-file-parallelism
```

[MIT License](./LICENSE)
