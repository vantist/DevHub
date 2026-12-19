# devhub 設計系統（Master）

管理介面（`index.html`）與介紹首頁（`site/index.html`）共用。頁面差異見 `pages/landing.md`、`pages/console.md`；頁面規則優先於本檔。
實際數值以 [`src/ui/tokens.css`](../../../src/ui/tokens.css) 為準，本檔只記「為什麼」。

> 由 ui-ux-pro-max 產生（查詢：developer tool / local service console / dashboard），再依 apple-design、frontend-design 與本專案限制調整。
> 工具原始建議「僅深色 OLED + Fira 字體（Google Fonts）」已**不採用**：需求是淺色／深色都要，且不可使用外部字體服務。採用其「綠＝執行中」「高對比、可見 focus」「Real-Time / Operations」版型。

## 設計方向

1. **冷靜的工具感，不是行銷模板**：冷灰藍中性底（`#f3f4f7` / `#0d0f13`），單一強調色靛藍（淺 `#3347d6`、深 `#9aa8ff`）。避開米色＋陶土、黑底＋螢光綠這兩種常見預設。綠色只代表「執行中」，琥珀代表警告／即將推出。
2. **一個記憶點**：路由表。深色終端機質感的小面板，把 `網域/路徑 → :port` 直接當成視覺主角，因為「同一網域、路徑前綴對應各服務」就是 devhub 的核心。其餘區塊刻意安靜。
3. **材質與層次**：頂欄半透明（`backdrop-filter`）、卡片以「1px 內描邊＋雙層陰影＋上緣高光」取代粗框線；越大的面（hero 截圖）陰影越深。`prefers-reduced-transparency` 在 token 層自動改為不透明。
4. **字體**：全系統字體，不載入任何外部資源。中文 PingFang TC／Noto Sans TC，英文 SF Pro（Display／Text）／system-ui，等寬 SF Mono。字距隨字級調整：大標題 `-0.03em`、標題 `-0.018em`、內文 `0`；行高大標題 1.1、內文 1.7、高密度 UI 1.5。
5. **動態**：只在回應操作時使用。按下立即縮放（90ms），其餘 160–260ms、ease-out（臨界阻尼、不回彈）；`--ease-spring` 僅留給帶動量的互動。沒有捲動進場動畫。`prefers-reduced-motion` 於 token 層把 duration 歸零。

## Tokens（`src/ui/tokens.css`）

| 類別 | Token |
|---|---|
| 色彩 | `--bg` `--surface` `--surface-2` `--ink` `--ink-2` `--ink-3` `--line` `--line-strong` `--accent` `--accent-ink` `--accent-soft` `--ok` `--warn` `--danger` `--code-bg` `--code-ink` `--code-mute` `--focus` `--wt-0`…`--wt-5`（分支色票：色條用，不是文字色；淺色、`prefers-color-scheme: dark`、`data-theme="dark"` 三處各一組，對卡片底色 ≥ 3:1） |
| 材質 | `--glass` `--glass-blur` `--edge-top` `--shadow-1/2/3` |
| 字體 | `--font-sans` `--font-display` `--font-mono`；`--text-xs…hero`；`--track-display/title/body/small`；`--lead-display/title/body/dense` |
| 間距 | `--space-1…9`（4px 基底）`--gutter` `--measure` |
| 圓角 | `--radius-xs/sm/md/lg/pill`（大面積大、小元件小） |
| 動態 | `--dur-instant/fast/base/slow` `--ease-out` `--ease-spring` `--ease-inout` `--press-scale` |

主題：預設跟隨系統；`<html data-theme="light|dark">` 可強制。管理介面頁首有「外觀」選單（系統／淺色／深色，記在 `localStorage` 的 `devhub.theme`，`<head>` 先套用避免閃爍），邏輯見 `src/ui/theme.mjs`。

## 對比度（已驗證）

淺色：`--ink` 16.6、`--ink-2` 8.1、`--ink-3` 5.3（在 `--surface-2` 上）、`--accent` 5.9–7.0、`--ok` 4.5+、`--warn` 5.3+。
深色：所有文字／強調色 ≥ 6.1。主要按鈕：淺 7.0、深 8.4。

## 規則

- 不用 emoji 當 icon；一律 inline SVG（24 格、stroke 1.75、round cap/join、`aria-hidden`）。
- 所有可互動元素有可見 focus（`:focus-visible` 2px `--accent` outline，offset 3px），且可用鍵盤操作；觸控目標 ≥ 44px（密集表格列除外，見 console）。
- 狀態不只靠顏色：一律搭配文字或形狀。
- 版面 400px 寬不得整頁橫向捲動；表格、圖、code 各自包 `overflow-x:auto`。
- 結構線（邊框、分隔、編號）要承載資訊；編號只用於真的有順序的內容（安裝步驟）。
- 不使用全大寫標籤、單字強調標題、重複的 icon＋標題＋說明三件套卡片。

## 避免

- 外部字體、CDN、圖示服務。
- 只有深色或只有淺色。
- 在半透明面上再疊淺色半透明面（可讀性崩壞）。
- 為了裝飾而動：不做捲動進場、不做無限循環（唯一例外是架構圖的請求流動線，reduced-motion 下停止）。
