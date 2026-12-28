# devhub

繁體中文｜[English](README.en.md)｜[日本語](README.ja.md)｜[한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

給 AI agent 驅動開發用的本機開發工具：Claude Code、Codex、Antigravity 直接啟動、重啟、停止服務、切換 git worktree，人只要用說的。

![devhub](docs/screenshot.png)

首頁：<https://devhub.vantist.dev>（英文：<https://devhub.vantist.dev/en/>）

## 它解決什麼

- agent 改完程式，自己重啟服務、換到對應的 worktree，不必你切視窗下指令。
- 保留（claim）服務必須寫明原因，到期前別的 agent 不能把它切走，也看得到它在做什麼、何時到期；所有操作留有稽核紀錄。
- 工作區鎖定：依賴中的 worktree 用 `git worktree lock` 鎖住，清理時不會被刪；介面、CLI、MCP 都能鎖定與查詢，並提醒服務腳本寫死的路徑。
- 所有服務經內建 HTTPS 反向代理共用同一個開發網域；網頁介面讓你隨時看到 agent 做了什麼，也能自己操作。

## 安裝

需求：Node.js 20 以上；macOS、Linux 或 Windows 10／11。plugin 內含完整的伺服器、CLI 與 skill，免 clone。

**一行安裝**（自動偵測已安裝的 agent）：

```sh
npx @vantist/devhub install
```

替 PATH 上找到的 `claude`、`codex`、`agy` 執行下面的官方指令，不改任何設定檔；`--claude`／`--codex`／`--agy` 只裝指定的 agent，`--dry-run` 只列出指令，`update`、`uninstall` 代跑更新與移除。也可以自己執行：

<details open>
<summary>Claude Code</summary>

```sh
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub
```

</details>

<details>
<summary>Codex</summary>

```sh
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub
```

</details>

<details>
<summary>Antigravity</summary>

```sh
agy plugin install https://github.com/vantist/DevHub
```

</details>

<details>
<summary>Orca</summary>

裝進 [Orca](https://github.com/stablyai/orca)：側欄看服務、Proxy、通知與系統狀態，服務啟停與檢查更新直接在側欄執行，其餘一鍵把指令交給 agent，狀態列啟停 devhub，並附 MCP（[說明](https://devhub.vantist.dev/docs/agents/#orca-plugin)）。

```sh
orca plugin install vantist/DevHub
```

</details>

**或直接貼給你的 agent：**

```text
請依 https://github.com/vantist/DevHub/blob/main/docs/agents.md#安裝成-agent-plugin 為我目前使用的 agent 安裝 devhub plugin，接著執行 devhub server start，並告訴我管理介面的網址。
```

裝好任何一個之後，管理介面會列出這台電腦上還沒安裝的 agent，按「安裝」即可（[說明](https://devhub.vantist.dev/docs/agents/#從管理介面安裝-plugin)）。

細節見[給 agent 使用](https://devhub.vantist.dev/docs/agents/#安裝成-agent-plugin)。

## 快速開始

1. 啟動伺服器：`devhub server start`。
2. 開啟 <http://127.0.0.1:4999>，依[安裝與首次設定](https://devhub.vantist.dev/docs/getting-started/)加入你的第一個服務。
3. 回到 agent，直接說：
   - 「重啟 api 服務」
   - 「把 web 切到 feature/login 的 worktree 再啟動」
   - 「保留 db 服務，別讓其他 session 切走」

預設只能手動啟動伺服器；想在 agent session 開始時自動啟動，見[啟動伺服器與自動啟動](https://devhub.vantist.dev/docs/agents/#啟動伺服器與自動啟動)。

## 功能

| 功能 | 說明 |
|---|---|
| 服務矩陣與組合 | 一鍵啟停，依依賴圖平行啟動，每個服務各自選 worktree，支援 Podman／Docker 容器（[介面操作](https://devhub.vantist.dev/docs/usage/#服務矩陣)、[容器](https://devhub.vantist.dev/docs/containers/)） |
| worktree 一眼看完 | 分支全名直接顯示在專案名稱下方，點了只列這個專案的 worktree，含未提交變更、agent 保留與最後 commit 時間（[說明](https://devhub.vantist.dev/docs/usage/#worktree)） |
| 依賴與健康檢查 | `dependsOn` 決定啟動順序，`healthcheck` 持續顯示 healthy／unhealthy（[說明](https://devhub.vantist.dev/docs/configuration/#依賴與健康檢查)） |
| 可重現的執行環境 | `envFile`、工具版本檢查與環境快照，敏感值遮蔽（[說明](https://devhub.vantist.dev/docs/configuration/#可重現的執行環境)） |
| HTTPS 反向代理 | 路徑前綴或子網域共用開發網域，Let's Encrypt 自動申請續期，也可用本機 CA（[說明](https://devhub.vantist.dev/docs/https-proxy/#建議順序)） |
| 多網域與多 port | `proxy.domains` 讓不相關的網域各有憑證並互相隔離，服務的 `listen` 另開 HTTPS port、`upstreamHost` 轉到只綁 `[::1]` 的後端，本機就能重現正式環境的 FQDN／port 分流（[說明](https://devhub.vantist.dev/docs/https-proxy/#額外網域)） |
| 新 worktree 自動初始化 | 第一次啟動時複製被 git 忽略的設定檔、連結或安裝 `node_modules`（[說明](https://devhub.vantist.dev/docs/configuration/#worktree-初始化)） |
| 啟動時恢復服務 | 選用（預設關閉）：devhub 啟動時，用原本的 worktree 啟動沒被停止、程序卻已不在的服務（重開機、被系統結束後都適用）；容器引擎沒開會先啟動（[說明](https://devhub.vantist.dev/docs/usage/#啟動時恢復服務)） |
| 定時重啟 | `restartAt` 每天自動重啟，適合授權每日到期的開發伺服器（[說明](https://devhub.vantist.dev/docs/configuration/#定時重啟)） |
| 瀏覽器通知 | 服務意外停止、建置失敗、健康變化、有新版時跳出系統通知（[說明](https://devhub.vantist.dev/docs/usage/#瀏覽器通知)） |
| 給 agent 的 CLI 與 plugin | CLI、MCP、skill、稽核紀錄、env 值預設遮蔽、選用的管理 API token（[說明](https://devhub.vantist.dev/docs/agents/)） |
| AI 建議（預設關閉） | 右下角 ✦ 或服務旁的 ✦ 開對話面板，可追問；由本機的 Claude Code、Codex 或 Antigravity 提出建議（agent 只能用 devhub 唯讀工具查狀態），差異預覽後你按「套用」才寫入；需要你同意授權才啟用（[說明](https://devhub.vantist.dev/docs/usage/#ai-建議)） |
| 四語系介面 | 繁體中文、English、日本語、한국어，頁首即時切換（[說明](https://devhub.vantist.dev/docs/usage/#頁首)） |
| 淺色／深色外觀 | 系統、淺色、深色三選一，預設跟隨作業系統，頁首即時切換，選擇記在瀏覽器（[說明](https://devhub.vantist.dev/docs/usage/#頁首)） |

<details>
<summary>只轉送的路由編輯器</summary>

多個網域可使用只轉送的路由共用上游。其他服務可在 `env` 引用這些網址。 [只轉送的路由編輯器](https://devhub.vantist.dev/docs/https-proxy/#只轉送的路由)

![只轉送的路由編輯器](site/img/forward-route-editor.png)

</details>

![worktree 切換選單](docs/worktree-switcher.png)

![服務的健康狀態](docs/health-status.png)

![Proxy 的憑證與監聽狀態](docs/proxy-status.png)

![worktree 初始化設定頁](docs/worktree-init-panel.png)

![AI 建議對話面板](docs/ai-suggest.png)

![啟動時的恢復通知](docs/restore-after-reboot.png)

## 更新

Claude Code 執行 `/devhub:update` 開啟自動更新；其他 agent 與手動更新指令見[自動更新](https://devhub.vantist.dev/docs/agents/#自動更新)。只有核心變更才需要 `devhub server restart`，更新提示會明說，受管服務不受影響，見[更新要不要重啟](https://devhub.vantist.dev/docs/agents/#更新要不要重啟)。從舊來源（0.6.x 以前的私有 GitLab）安裝的使用者見[從舊來源遷移](https://devhub.vantist.dev/docs/agents/#從舊來源遷移)。

## 文件導覽

| 文件 | 什麼時候看 |
|---|---|
| [安裝與首次設定](https://devhub.vantist.dev/docs/getting-started/) | 第一次安裝、要找設定檔位置、repo 清單與 worktree 來源 |
| [設定檔參考](https://devhub.vantist.dev/docs/configuration/) | 查 `services.json` 欄位、prestart、組合、依賴與健康檢查、就緒模型、envFile 與工具版本需求、容器 kind、環境變數 |
| [介面操作](https://devhub.vantist.dev/docs/usage/) | 學服務矩陣、組合、worktree 切換、Log、編輯器與活動紀錄的用法 |
| [HTTPS 反向代理](https://devhub.vantist.dev/docs/https-proxy/) | 要讓各服務共用開發網域與 HTTPS：Let's Encrypt（Cloudflare／DuckDNS）、本機自簽 CA、自備憑證、進階路由（子網域、其他網域、額外 port、標頭、逾時、HTTP/2）、設定面板、公司 proxy |
| [Podman / Docker 容器](https://devhub.vantist.dev/docs/containers/) | 要把資料庫等容器和服務一起啟動，或由 Containerfile／Dockerfile 建置 |
| [給 agent 使用](https://devhub.vantist.dev/docs/agents/) | 讓 Claude Code、Codex、Antigravity 重啟服務：plugin 安裝、server 指令與自動啟動、CLI 指令、MCP server、exit code、claim、管理 API token、稽核 |
| [CLI 與介面功能對照](https://devhub.vantist.dev/docs/cli-parity/) | 查某個介面功能對應哪個 CLI 指令、哪些是刻意排除的 |
| [限制](https://devhub.vantist.dev/docs/limitations/) | 選用前想知道 devhub 不做什麼、有哪些已知限制 |
| [Windows](https://devhub.vantist.dev/docs/windows/) | 在 Windows 上執行，或遇到 IIS 占用 443、停止行為不同 |
| [疑難排解](https://devhub.vantist.dev/docs/troubleshooting/) | 遇到錯誤或異常，依症狀查處理方式 |
| [開發與維護](https://devhub.vantist.dev/docs/development/) | 要改程式、跑測試、了解檔案結構與安全模型、部署介紹首頁 |
| [Windows 驗收清單](https://devhub.vantist.dev/docs/windows-acceptance/) | 要在真實 Windows 上驗證並回報結果 |
| [術語表](https://devhub.vantist.dev/docs/glossary/) | 寫或翻譯文件前，查固定譯法與寫作規則 |

## 開發

開發 devhub 本身時 clone 後直接執行，見[開發與維護](https://devhub.vantist.dev/docs/development/)：

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## 授權

[MIT](LICENSE)
