# 介紹首頁（site/index.html）覆寫

行銷兼說明頁，閱讀為主、可長時間停留，不求資訊密度。

- **引用**：`<link rel="stylesheet" href="ui/tokens.css">`。原始檔是 `src/ui/tokens.css`；`npm run build:site` 建置時把它複製成輸出目錄的 `ui/tokens.css`（`site/` 下不放副本，直接開 `site/` 的檔案看不到樣式，請用建置輸出預覽）。
- **版面**：最大寬 72rem；hero 兩欄（文字 1：截圖 1.25），≤ 860px 單欄。功能區為 6 欄 bento（寬卡 3 欄、窄卡 2 欄、即將推出 6 欄），`align-items:start`，不拉伸出空白。
- **字級**：hero 用 `--text-hero`、`--track-display`；章節標題 `--text-2xl`；內文 `--text-base`、行高 1.7。
- **間距**：寬鬆，章節間 `--space-8`。
- **材質**：頂欄半透明；截圖加視窗頂欄（三點）與較深陰影；hero 上方一道 accent 徑向光暈。
- **動態**：僅按鈕按下回饋與導覽 hover；架構圖的流動線是唯一持續動態。
- **內容**：資訊架構固定（痛點、功能、運作方式、快速開始、比較）。截圖一律用 `img/` 的假資料。
