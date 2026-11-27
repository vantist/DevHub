[← 回 README](../README.md)｜[文件導覽](README.md)

# 開發與維護

目錄：[測試](#測試)・[檔案結構](#檔案結構)・[安全模型](#安全模型)・[設計系統](#設計系統)・[部署首頁](#部署首頁)・[發布與升版](#發布與升版)

## 測試

```sh
npm ci
node --test test/    # 執行測試
```

測試含文件連結檢查（`test/docs-links.test.mjs`）：README、`docs/*.md`、`skills/`、`commands/` 與 `site/index.html` 內的相對連結與錨點必須指向存在的檔案與標題。新增或改名文件、標題後請一併執行。

## 檔案結構

| 檔案 | 說明 |
|---|---|
| `devhub.mjs` | 主程式：HTTP 服務、管理 API、程序管理、組合、Proxy 啟動順序 |
| `index.html` | 管理介面（單檔，無建置步驟） |
| `platform.mjs` | 平台層：集中 port 監聽者、程序名稱、啟動／停止、路徑、檔案權限、綁定位址的作業系統差異（POSIX／Windows） |
| `worktrees.mjs` | 沒有 Orca 時，以設定的 `repos` 經 `git worktree list --porcelain` 取得 worktree |
| `proxy.mjs` | 內建反向代理：路由比對、HTTP／WebSocket 轉送 |
| `certs.mjs` | Let's Encrypt（DNS-01）憑證申請、儲存與續期；Cloudflare 供應商 |
| `dnsproviders.mjs` | DNS 供應商選擇與 DuckDNS 實作（設定／清除 TXT、等傳播） |
| `netproxy.mjs` | `HTTPS_PROXY`／`HTTP_PROXY`／`NO_PROXY` 支援 |
| `config.mjs` | 設定檔位置與首次建立 |
| `security.mjs` | 管理 API 的 Host／Origin／標頭檢查 |
| `svc.mjs` | 服務編輯驗證、prestart 判斷 |
| `health.mjs` | `dependsOn` 解析與依賴排序、`healthcheck` 驗證與探測、持續健康狀態 |
| `cli.mjs`、`bin/devhub.mjs` | devhub CLI（管理 API 的薄 client）與進入點 |
| `cli-admin.mjs`、`cliutil.mjs`、`clihelp.mjs` | CLI 的代理／憑證／machine／設定指令、共用工具（exit code、`--set`、`--yes` 確認）與分組說明；CLI 只 import 這些零依賴檔 |
| `mcp.mjs` | `devhub mcp`：stdio MCP server，tool 組出 CLI 參數後呼叫 `cli.mjs` 的 `main`；零依賴（官方 SDK 只在 `test/mcp.test.mjs` 當 client 用） |
| `serverctl.mjs` | `devhub server` 的邏輯：server.json、單一實例判斷、背景啟動／停止、autoStart；CLI 與伺服器共用，零依賴 |
| `updatecheck.mjs` | 管理介面的新版檢查服務：以子行程執行 `pluginupdate.mjs --refresh`（不阻塞事件迴圈），提供 `GET /api/update`、`POST /api/update/check`；自動檢查每小時一次、手動 10 秒間隔，`DEVHUB_NO_UPDATE_CHECK=1` 停用 |
| `pluginupdate.mjs` | plugin 自動更新：Claude Code `settings.json` 的 autoUpdate 開關（冪等、備份）與遠端版本檢查（快取、背景執行）；CLI `devhub plugin` 與 SessionStart hook 共用，零依賴 |
| `scripts/session-hint.mjs` | Claude Code 的 SessionStart hook：提示 devhub 狀態，autoStart 開啟時啟動它 |
| `audit.mjs`、`claims.mjs` | 操作稽核紀錄、agent 保留 |
| `skills/devhub/SKILL.md` | 給 agent 的 skill |
| `lib.mjs`、`stackstate.mjs` | 組合展開、啟停規劃、GitLab 名稱等純邏輯 |
| `services.example.json` | 設定範例 |
| `site/index.html` | 介紹首頁（單一靜態頁，無外部資源） |
| `test/` | 單元與整合測試（`test/fixtures` 為通用範例路由） |

個人設定、憑證、`cf.env`、`.devhub/`（狀態、Log、快取）都不在 repo 內或已列入 `.gitignore`。

## 安全模型

啟動指令可由網頁設定，等同本機遠端執行，因此所有管理 API 請求都必須通過：

- **只接受本機來源**：管理介面只綁 127.0.0.1；代理端的 `/devhub` 與整個代理都只接受 127.0.0.1 來源的連線。
- **Host 檢查**：只接受 `127.0.0.1:<port>`、`localhost:<port>` 與設定的 `proxy.host`（防 DNS rebinding）。
- **防跨站**：有 `Origin` 時必須與 Host 同源；會改變狀態的請求（POST／PUT／DELETE）必須帶 `X-Devhub: 1` 與 `Content-Type: application/json`，跨站的簡單請求做不到。用 curl 呼叫時請帶這兩個標頭。
- **actor 與 session 只是標示**：`X-Devhub-Actor`、`X-Devhub-Session` 用於顯示、稽核與 agent 之間的保留協作，不是授權依據；權限來源仍是上述本機來源與標頭檢查。
- **白名單**：API 只接受設定檔中的服務 key 與 Orca 列出的 worktree 路徑；外部指令皆設 timeout。
- **Token 保護**：Cloudflare token 只在申請憑證時讀取，不會出現在 Log、介面或 API 回應。GitLab 查詢沿用 `glab` 的登入，devhub 不碰 GitLab token。

## 狀態快照與效能

- `GET /api/state` 回傳背景快照（約每 2.5 秒更新一次，同一時間只有一個計算在跑；15 秒沒人讀取就暫停），不在請求中計算；`?refresh=1` 會等一次強制重算。任何非 GET 的操作前後都會立即重算，操作後的讀取一定看到新狀態；在 devhub 之外發生的變化（例如手動啟動的程序）最多延遲約 2.5 秒。
- 外部佔用者：全部 port 的監聽者一次查完（POSIX 一次 `lsof -nP -iTCP -sTCP:LISTEN`、Windows 一次 `netstat -ano`），TTL 3 秒共用；停止／接管仍逐 port 即時查。
- 效能分析：`DEVHUB_PROFILE=1 node devhub.mjs`，每個外部指令與 `computeState` 子步驟的耗時、超過 50ms 的 event loop 延遲都寫到 stderr（`[profile] …`）。
- 介面沿用 3 秒輪詢（只讀快照，成本近乎零；SSE 要另外處理重連與代理緩衝，沒有必要），分頁隱藏時暫停，切回立即補一次。

## 設計系統

介面與首頁共用的設計 tokens 在 [`ui/tokens.css`](../ui/tokens.css)，設計規則見 [`design-system/devhub/MASTER.md`](../design-system/devhub/MASTER.md)。

## 部署首頁

介紹首頁是 [`site/index.html`](../site/index.html)（單一靜態頁，無外部資源）。

- **本機預覽**：直接用瀏覽器開啟 `site/index.html`，或 `python3 -m http.server -d site 8000` 後開 <http://127.0.0.1:8000>。
- **線上首頁**：<https://devhub.vantist.dev>（Cloudflare Workers 靜態資產，Worker 名稱 `devhub`，公開、無 Access）。
- **更新首頁**：先 `npx wrangler login`（只需一次），再 `npm run deploy:site`。腳本把 `site/` 展開（含 symlink 的 `ui/`）到暫存目錄，確認無 symlink、`preview/`、`package.json`、`*.mjs`、`design-system`、`test`、敏感資訊後，用暫存的 wrangler 設定部署（自訂網域 `devhub.vantist.dev`，`workers_dev` 關閉）；加 `-- --dry-run` 只檢查並列出檔案。**不要在 repo 根目錄放 `wrangler.jsonc` 或執行 `wrangler deploy`／`wrangler pages`**，否則整個 repo 會被當資產上傳。
- **GitLab Pages 未啟用**：自架 GitLab 不支援 Cloudflare Git 連動，因此改用上述 wrangler 上傳。

## 發布與升版

plugin 使用者的自動更新與手動更新都以 **plugin 的 `version` 字串**判斷有沒有新版，版本沒變就不更新（實測：只改內容不升版，`claude plugin update` 回報 already at the latest version）。所以任何要讓使用者拿到的異動（程式、skill、指令、hook）都要升版：

1. 同步修改 `package.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`、`.antigravity-plugin/plugin.json` 的 `version`；測試（`test/plugin.test.mjs`）會檢查四者一致。
2. `.claude-plugin/marketplace.json` 的 plugin 項目不寫 `version`，以免與 `plugin.json` 兩處不一致而互相蓋掉。
3. 遠端版本檢查（`pluginupdate.mjs`）以 `main` 上的 `.claude-plugin/plugin.json` 為準，所以不靠 tag 也能運作（本 repo 不打 tag）；升版時一併在 `CHANGELOG.md` 補上條目，升版後推上 `main` 使用者才會收到提示。
4. 使用者端的更新機制見[自動更新](agents.md#自動更新)。
