# Aligned Sync Scroll

[繁體中文說明](README.zh-TW.md)

Synchronize scrolling between two panes in Obsidian — with optional **start lines**, so each file can begin at a different line and still scroll together.

Most sync-scroll plugins assume both files start at the top. Aligned Sync Scroll lets you mark where each file should start: put your cursor (or scroll position) at the line you want in file A, mark it as start line A, do the same in file B, and from then on the two panes scroll in alignment from those points.

## Why

This plugin began in July 2025, while writing fiction: world-building notes in one pane, character sheets and reference material in the other. The two files never start at the same place, so plain proportional sync scrolling was never quite right. Start lines fixed that.

It works just as well for comparing document versions, reading a translation next to the original, or keeping research notes aligned with a draft.

Built through vibe coding: designed and directed by the author, implemented and reviewed with AI assistants (Manus, Muse, and ChatGPT), and verified with automated regression tests and real-device testing.

## Features

- **Two-pane sync scrolling** — scroll either pane, the other follows. Works in editing mode, reading mode, and mixed.
- **Start lines** — mark a different starting line in each file; scrolling aligns from those points instead of from the top.
- **One-click toggle** — click the status bar item or use the command palette. Sync only when you want it.
- **Smart pairing** — with three or more panes open, the plugin pairs the two files you marked, not just the first two panes.
- **Fast scrolling stays in sync** — no dropped scroll events.

## How to use

1. Open two files side by side.
2. (Optional) In each file, place your cursor on the line where alignment should start, then run **Set start line A** / **Set start line B** from the command palette. In reading mode, the first visible line is used.
3. Click **Sync Scroll** in the status bar (or run **Toggle sync scroll**) to turn syncing on.
4. Scroll either pane — the other follows, aligned from your start lines.

Start lines can also be adjusted in the plugin settings (line numbers start at 1).

## Installation

Install from **Settings → Community plugins → Browse** and search for "Aligned Sync Scroll".

Manual installation: download `main.js`, `manifest.json`, and `styles.css` from the latest release, put them in `<your vault>/.obsidian/plugins/aligned-sync-scroll/`, then enable the plugin in settings.

## 中文說明

Aligned Sync Scroll 讓 Obsidian 左右雙開的兩個文件同步捲動，並可各自指定不同起始行對齊。起因是 2025 年 7 月寫小說設定時，需要一邊看世界觀設定、一邊對照人物與資料，兩份文件起點不同，單純比例同步對不準。

用法：雙開兩份文件，在各自要對齊的那一行執行「設定文件A起始行／設定文件B起始行」（閱讀模式取畫面最上行），再點狀態列開關開始同步。編輯模式、閱讀模式、混合模式皆可；三個以上分頁時依標記的檔名配對。

## License

MIT
