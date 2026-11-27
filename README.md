# devhub

本機 Dev Server 啟動器：在一個網頁上啟停各專案的服務、切換 git worktree，並內建 HTTPS 反向代理，讓所有服務共用同一個開發網域。

![devhub](docs/screenshot.png)

首頁：<https://devhub.vantist.dev>

- 服務矩陣與組合：一鍵啟停、依序啟動，每個服務各自選 worktree，支援 Podman／Docker 容器（可由 Containerfile／Dockerfile 建置）。
- 服務依賴與健康檢查：`dependsOn`（`service_started`／`service_healthy`）決定啟動順序，`healthcheck`（http／tcp／exec；容器也能用）持續顯示 healthy／unhealthy，程序與容器共用同一套就緒模型。
- 可重現的執行環境：`envFile` 讀 `.env`、`requires` 在啟動前檢查工具版本（也讀 `.nvmrc`、`global.json`、`mise.toml` 等，不自動安裝），`devhub env <服務>` 與介面的「環境快照」顯示服務實際的 cwd、環境變數（敏感值遮蔽）與工具版本。
- 內建反向代理加 HTTPS：以路徑前綴或子網域區分服務，瀏覽器端 HTTP/2，可設標頭、路徑改寫與逾時，後端沒啟動時顯示說明頁；憑證可選 Let's Encrypt（DNS-01，自動申請與續期）、devhub 自己產生的本機 CA（不需網域與 token）或自備憑證檔。
- 給 agent 的 CLI 與 plugin：Claude Code、Codex、agy 可自行重啟服務（CLI 或 MCP），操作留有稽核紀錄。

## 快速開始

需求：Node.js 20 以上；macOS、Linux 或 Windows 10／11。

**推薦：以 agent 使用，安裝 plugin，免 clone。** plugin 內含完整的伺服器、CLI 與 skill。

1. 安裝：

   ```sh
   # Claude Code
   claude plugin marketplace add https://github.com/vantist/DevHub.git
   claude plugin install devhub@devhub

   # Codex
   codex plugin marketplace add https://github.com/vantist/DevHub.git
   codex plugin add devhub@devhub
   ```

   agy 見 [給 agent 使用](docs/agents.md#安裝成-agent-plugin)。

   **自動更新**：Claude Code 預設不會自動更新，在 Claude Code 執行 `/devhub:update` 啟用（等同 `devhub plugin autoupdate on`，冪等、先備份 `settings.json`）；Codex 啟動時自動升級。有新版時 SessionStart hook 與管理介面頁首都會提示（只提示，不自動更新）。背景更新失敗不會提示，懷疑停在舊版時：

   ```sh
   /devhub:update                                                                  # Claude Code 內：看遠端版本與失敗原因
   claude plugin marketplace update devhub && claude plugin update devhub@devhub   # 重開 Claude Code 後套用
   codex plugin marketplace upgrade devhub
   ```

   細節見[自動更新](docs/agents.md#自動更新)。

2. 啟動伺服器：

   ```sh
   devhub server start
   ```

   開啟 <http://127.0.0.1:4999>。首次啟動會建立設定檔，接著依 [安裝與首次設定](docs/getting-started.md) 加入你的服務。預設只能手動啟動，想在 agent session 開始時自動啟動見 [agents.md](docs/agents.md#啟動伺服器與自動啟動)。

**替代方案（開發 devhub 本身）：clone 後直接執行。**

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

## 文件導覽

| 文件 | 什麼時候看 |
|---|---|
| [安裝與首次設定](docs/getting-started.md) | 第一次安裝、要找設定檔位置、沒有 Orca 怎麼取得 worktree |
| [設定檔參考](docs/configuration.md) | 查 `services.json` 欄位、prestart、組合、依賴與健康檢查、就緒模型、envFile 與工具版本需求、容器 kind、環境變數 |
| [介面操作](docs/usage.md) | 學服務矩陣、組合、worktree 切換、Log、編輯器與活動紀錄的用法 |
| [HTTPS 反向代理](docs/https-proxy.md) | 要讓各服務共用開發網域與 HTTPS：Let's Encrypt（Cloudflare／DuckDNS）、本機自簽 CA、自備憑證、進階路由（子網域、標頭、逾時、HTTP/2）、設定面板、公司 proxy |
| [Podman / Docker 容器](docs/containers.md) | 要把資料庫等容器和服務一起啟動，或由 Containerfile／Dockerfile 建置 |
| [給 agent 使用](docs/agents.md) | 讓 Claude Code、Codex、agy 重啟服務：plugin 安裝、server 指令與自動啟動、CLI 指令、MCP server、exit code、claim、稽核 |
| [CLI 與介面功能對照](docs/cli-parity.md) | 查某個介面功能對應哪個 CLI 指令、哪些是刻意排除的 |
| [Windows](docs/windows.md) | 在 Windows 上執行，或遇到 IIS 占用 443、停止行為不同 |
| [疑難排解](docs/troubleshooting.md) | 遇到錯誤或異常，依症狀查處理方式 |
| [開發與維護](docs/development.md) | 要改程式、跑測試、了解檔案結構與安全模型、部署介紹首頁 |
| [Windows 驗收清單](docs/windows-acceptance.md) | 要在真實 Windows 上驗證並回報結果 |
