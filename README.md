# devhub

繁體中文｜[English](README.en.md)｜[日本語](README.ja.md)｜[한국어](README.ko.md)

給 AI agent 驅動開發用的本機開發工具：Claude Code、Codex、Antigravity 透過 MCP、CLI 或 skill 直接啟動、重啟、停止服務、切換 git worktree、保留服務不被其他 agent 切走，人只要用說的。所有服務經內建 HTTPS 反向代理共用同一個開發網域，網頁介面讓你隨時看到 agent 做了什麼，也能自己操作。

![devhub](docs/screenshot.png)

首頁：<https://devhub.vantist.dev>（英文：<https://devhub.vantist.dev/en/>）

- 服務矩陣與組合：一鍵啟停、依依賴圖平行啟動，每個服務各自選 worktree，支援 Podman／Docker 容器（可由 Containerfile／Dockerfile 建置）。
- 服務依賴與健康檢查：`dependsOn`（`service_started`／`service_healthy`）決定啟動順序，`healthcheck`（http／tcp／exec；容器也能用）持續顯示 healthy／unhealthy，程序與容器共用同一套就緒模型。
- 可重現的執行環境：`envFile` 讀 `.env`、`requires` 在啟動前檢查工具版本（也讀 `.nvmrc`、`global.json`、`mise.toml` 等，不自動安裝），`devhub env <服務>` 與介面的「環境快照」顯示服務實際的 cwd、環境變數（敏感值遮蔽）與工具版本。
- 管理介面支援繁體中文、English、日本語、한국어：頁首語言選單即時切換，預設依瀏覽器語言，選擇記在瀏覽器。見[使用管理介面](docs/usage.md#頁首)。
- 內建反向代理加 HTTPS：以路徑前綴或子網域區分服務，瀏覽器端 HTTP/2，可設標頭、路徑改寫與逾時，後端沒啟動時顯示說明頁；憑證建議用 Let's Encrypt（DNS-01，自動申請與續期）：沒有網域用 DuckDNS，有網域用 Cloudflare，macOS、Windows 全程不需 sudo（DNS 供應商 token 由你自己在管理介面「設定」輸入，agent 不索取、不經手；env 檔路徑可用對話框選取，並能在檔案總管顯示）；離線或公司網路擋外連時改用 devhub 自己產生的本機 CA（需安裝一次根 CA 信任），也可自備憑證檔。不設 `proxy.host` 就不啟用代理，其餘功能照常。比較見 [HTTPS 反向代理](docs/https-proxy.md#建議順序)。
- 新 worktree 自動初始化：第一次在新 worktree 啟動服務時，自動從主 checkout 複製被 git 忽略的設定檔、連結或安裝 `node_modules`，還能用選填的 `run` 執行指令補齊複製不了的本機專用設定（例如被 `skip-worktree` 隱藏修改的追蹤檔）；頁首的「worktree 初始化」設定頁可檢視與編輯每個專案的設定（複製清單、相依性策略）、看出哪些服務覆蓋了它；服務編輯器也能設定單一服務。「帶入建議」依各服務的 `cwd` 與 `envFile` 推敲（只列路徑、不讀內容），只屬於單一服務的設定寫進服務層，專案層只放跨服務共用的項目。

  ![worktree 初始化設定頁](docs/worktree-init-panel.png)
- 定時重啟：服務設 `restartAt`（例如 `["04:00", "13:30"]`，伺服器本機時間）後每天自動重啟，適合授權每日到期的開發伺服器。只重啟執行中的服務，被 agent 保留時略過，錯過的時間不補跑；結果寫進活動紀錄與服務 Log，服務列顯示「下次重啟」；介面、CLI（`devhub service restart-at`）與 MCP 都能設定。

  ![服務列顯示下次重啟](docs/restart-at-row.png)
- 瀏覽器通知：分頁在背景時，服務意外停止、啟動／建置失敗、健康狀態變化、組合全部就緒、有新版等會跳出系統通知（「更多」選單開啟，可細選項目，不加依賴）。
- 給 agent 的 CLI 與 plugin：Claude Code、Codex、Antigravity 可自行重啟服務（CLI 或 MCP），操作留有稽核紀錄；服務設定的 env 值對 agent 預設遮蔽（`--reveal` 才顯示原值）。管理 API 可選用 token（`devhub server token on`），代理網域的 `/devhub/` 入口可關閉（`devhub server proxy-admin off`），預設都不啟用。

## 快速開始

需求：Node.js 20 以上；macOS、Linux 或 Windows 10／11。

**推薦：以 agent 使用，安裝 plugin，免 clone。** plugin 內含完整的伺服器、CLI 與 skill。

1. 安裝：

   ```sh
   # Claude Code
   claude plugin marketplace add vantist/DevHub
   claude plugin install devhub@devhub

   # Codex
   codex plugin marketplace add vantist/DevHub
   codex plugin add devhub@devhub
   ```

   Antigravity：`agy plugin install https://github.com/vantist/DevHub`。細節見 [給 agent 使用](docs/agents.md#安裝成-agent-plugin)。已從舊來源（私有 GitLab）安裝的使用者見[從舊來源遷移](#從舊來源遷移)。

   更新方式見[更新](#更新)。

2. 啟動伺服器：

   ```sh
   devhub server start
   ```

   開啟 <http://127.0.0.1:4999>。首次啟動會建立設定檔，接著依 [安裝與首次設定](docs/getting-started.md) 加入你的服務。預設只能手動啟動，想在 agent session 開始時自動啟動見 [agents.md](docs/agents.md#啟動伺服器與自動啟動)。

**替代方案（開發 devhub 本身）：clone 後直接執行。**

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## 更新

```sh
# Claude Code：重開後套用（也可在 Claude Code 內執行 /devhub:update）
claude plugin marketplace update devhub && claude plugin update devhub@devhub

# Codex：啟動時也會自動升級
codex plugin marketplace upgrade devhub && codex plugin add devhub@devhub

# Antigravity：重新安裝
agy plugin install https://github.com/vantist/DevHub

# git clone
git pull

# devhub 已在執行時：只有核心變更才需要重啟（更新提示會明說），受管服務不受影響
devhub server restart
```

- **自動更新**：Claude Code 預設關閉，執行 `/devhub:update` 或 `devhub plugin autoupdate on` 啟用。依 plugin 版本號判斷，沒升版就不會更新；背景更新失敗不會提示。
- **更新免重啟**：介面、CLI、MCP、hook、skill 的更新不必重啟 devhub 伺服器，介面由伺服器即時換上、頁面重新整理即可；只有核心變更才要 `devhub server restart`，重啟時受管服務的程序與容器不會被停掉。提示會說「不需重啟」或「需要重啟 devhub 伺服器（服務不受影響）」，更新含設定格式升級時註明會自動轉換（先備份）。
- **新版檢查**：SessionStart hook 與管理介面頁首的「新版 x.y.z」膠囊會提示，只提示、不更新；每小時最多連網一次。`devhub plugin check` 手動檢查，`DEVHUB_NO_UPDATE_CHECK=1` 關閉。

「需重啟伺服器」膠囊的 popover 也有「立即重啟 devhub 伺服器」按鈕：頁內確認後只重啟 devhub 伺服器（受管服務不受影響），頁面在新伺服器就緒後自動重新載入。

頁首 devhub 標題旁固定顯示執行中的版本（`v0.12.1`），點開看已安裝版本、核心版本與該版的 Release、更新紀錄連結；「新版」「需重啟伺服器」膠囊的 popover 會直接列出從執行中版本到新版之間各版的更新內容（取自 CHANGELOG，最新版預設展開、可展開完整內文、內容多時區塊內捲動），並附完整更新紀錄連結；`devhub plugin check` 也會列出摘要。

![新版膠囊與更新內容](docs/update-pill.png)

![頁首版本標籤](docs/version-tag.png)

細節見[自動更新](docs/agents.md#自動更新)與[更新要不要重啟](docs/agents.md#更新要不要重啟)。

### 從舊來源遷移

0.6.x 以前是從私有 GitLab 安裝，該來源已不再更新（0.6.x 的版本檢查也連不到新版，不會提示）。已安裝的使用者請改用 GitHub，換來源後設定檔、服務與稽核紀錄（都在 `~/.config/devhub`）不受影響：

```sh
# Claude Code：重開後套用
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity：重新安裝即可
agy plugin install https://github.com/vantist/DevHub
```

0.7.0 起，`devhub plugin check` 與 SessionStart hook 發現 marketplace 登記的來源不是 `vantist/DevHub` 時，會顯示這組指令。

## 文件導覽

| 文件 | 什麼時候看 |
|---|---|
| [安裝與首次設定](docs/getting-started.md) | 第一次安裝、要找設定檔位置、沒有 Orca 怎麼取得 worktree |
| [設定檔參考](docs/configuration.md) | 查 `services.json` 欄位、prestart、組合、依賴與健康檢查、就緒模型、envFile 與工具版本需求、容器 kind、環境變數 |
| [介面操作](docs/usage.md) | 學服務矩陣、組合、worktree 切換、Log、編輯器與活動紀錄的用法 |
| [HTTPS 反向代理](docs/https-proxy.md) | 要讓各服務共用開發網域與 HTTPS：Let's Encrypt（Cloudflare／DuckDNS）、本機自簽 CA、自備憑證、進階路由（子網域、標頭、逾時、HTTP/2）、設定面板、公司 proxy |
| [Podman / Docker 容器](docs/containers.md) | 要把資料庫等容器和服務一起啟動，或由 Containerfile／Dockerfile 建置 |
| [給 agent 使用](docs/agents.md) | 讓 Claude Code、Codex、Antigravity 重啟服務：plugin 安裝、server 指令與自動啟動、CLI 指令、MCP server、exit code、claim、管理 API token、稽核 |
| [CLI 與介面功能對照](docs/cli-parity.md) | 查某個介面功能對應哪個 CLI 指令、哪些是刻意排除的 |
| [Windows](docs/windows.md) | 在 Windows 上執行，或遇到 IIS 占用 443、停止行為不同 |
| [疑難排解](docs/troubleshooting.md) | 遇到錯誤或異常，依症狀查處理方式 |
| [開發與維護](docs/development.md) | 要改程式、跑測試、了解檔案結構與安全模型、部署介紹首頁 |
| [Windows 驗收清單](docs/windows-acceptance.md) | 要在真實 Windows 上驗證並回報結果 |
| [術語表](docs/glossary.md) | 寫或翻譯文件前，查固定譯法與寫作規則 |

## 授權

[MIT](LICENSE)
