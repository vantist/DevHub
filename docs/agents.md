---
title: "給 agent 使用"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/agents.md)

# 給 agent 使用

Claude Code、Codex 等 agent 在實作階段要重啟伺服器測試時，直接呼叫 `devhub` CLI，不必請人去介面操作。CLI 只是管理 API 的薄 client（零依賴，只連本機），所有驗證與衝突保護都在伺服器。

目錄：[安裝成 agent plugin](#安裝成-agent-plugin)・[從舊來源遷移](#從舊來源遷移)・[自動更新](#自動更新)・[更新要不要重啟](#更新要不要重啟)・[啟動伺服器與自動啟動](#啟動伺服器與自動啟動)・[安裝 CLI 與 skill（不用 plugin）](#安裝-cli-與-skill不用-plugin)・[常用指令](#常用指令)・[需要使用者同意的操作](#需要使用者同意的操作)・[指定服務](#指定服務)・[exit code](#exit-code)・[在自己的 worktree 驗證（給 agent）](#在自己的-worktree-驗證給-agent)・[加入尚未加入 devhub 的專案（給 agent）](#加入尚未加入-devhub-的專案給-agent)・[定時重啟（給 agent）](#定時重啟給-agent)・[保留 claim](#保留-claim)・[管理 API token 與代理入口](#管理-api-token-與代理入口)・[稽核](#稽核)・[MCP server](#mcp-server)

## 安裝成 agent plugin

推薦方式：以 repo 安裝，skill 與 CLI 一起到位，不必 `npm link`。repo 在 GitHub，公開可讀。

一鍵安裝：`npx @vantist/devhub install` 在 PATH 上找 `claude`、`codex`、`agy`，替找到的每一個執行下表的安裝指令，沒找到的略過；`--claude`／`--codex`／`--agy` 只處理指定的 agent，`--dry-run` 只列出指令，`update`、`uninstall` 代跑下表的更新、移除指令。它不讀寫任何 agent 設定檔，只是代跑官方指令；套件原始碼在 [`packages/installer/`](https://github.com/vantist/DevHub/tree/main/packages/installer)，與 plugin 同版號發佈並附 npm provenance。

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| 安裝 | `claude plugin marketplace add vantist/DevHub`<br>`claude plugin install devhub@devhub` | `codex plugin marketplace add vantist/DevHub`<br>`codex plugin add devhub@devhub` | `agy plugin install https://github.com/vantist/DevHub` |
| 更新 | `claude plugin marketplace update devhub`<br>`claude plugin update devhub@devhub` | `codex plugin marketplace upgrade devhub`<br>`codex plugin add devhub@devhub`（重新安裝以套用新版） | 重跑同一個安裝指令 |
| 移除 | `claude plugin uninstall devhub@devhub`<br>`claude plugin marketplace remove devhub` | `codex plugin remove devhub@devhub`<br>`codex plugin marketplace remove devhub` | `agy plugin uninstall devhub` |

- `owner/repo` 簡寫一律指 github.com；pin 分支或 tag 用 `vantist/DevHub#<ref>`（Claude Code）、`vantist/DevHub@<ref>`（Codex）。
- Claude Code 也可在 session 內用 `/plugin marketplace add vantist/DevHub`、`/plugin install devhub@devhub`。
- Antigravity 由 CLI 直接 clone GitHub 網址，不從 Release 安裝；也可 `agy plugin install <本機目錄>`。
- Claude Code 的 session 內安裝與更新走 HTTPS，沒有 GitHub SSH key 時若失敗，設 `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`。
- 安裝後 agent 自動看得到 `devhub` skill；Claude Code 另有 `/devhub:restart`、`/devhub:status`、`/devhub:logs`、`/devhub:start`、`/devhub:stop`、`/devhub:update` 指令與 SessionStart 提示（預設只提示 devhub 有沒有在執行，不會啟動任何東西；開啟 autoStart 才會啟動，見下節）；Antigravity 會把指令轉成 skill；Antigravity 也有 SessionStart 提示（見下表）。
- plugin 內含 CLI（`bin/devhub.mjs`，零依賴，只需 Node），從 plugin 叫用時一律用 plugin 自己的那份：Claude Code 的指令與 skill 執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"`；沒有該變數的 Codex、Antigravity 用 skill 所在目錄的 `../../bin/devhub.mjs`；只有從 clone 手動使用才用全域 `devhub`。
- 各平台的設定檔：`.claude-plugin/` 與 `.mcp.json`（Claude Code）、根目錄 `plugin.json` 與 `mcp.json`、`.codex-plugin/`、`.agents/plugins/`（Codex）、`.antigravity-plugin/`、`mcp_config.json` 與 `hooks.json`（Antigravity）。skill 與指令只有一份（`skills/`、`commands/`），三者共用；版本以 `package.json` 為準，測試會檢查五份設定檔版本一致。

| 安裝後自動載入 | Claude Code | Codex | Antigravity |
|---|---|---|---|
| skill | ✔ | ✔ | ✔ |
| MCP server | ✔ `.mcp.json` | ✔ 根目錄 `mcp.json` | ✔ `mcp_config.json` |
| SessionStart 提示 | ✔ `hooks/hooks.json` | ✘ | ✔ 根目錄 `hooks.json` |
| `/devhub:*` 指令 | ✔ | ✘（skill 已涵蓋） | 轉成 skill |

- 三家都不需要手動註冊 MCP，也不需 `codex mcp add`／`agy mcp add`。已實機驗證：Codex 0.172.0（隔離的 `CODEX_HOME`，經 app-server 檢查 skill 與 MCP 狀態）、Antigravity 1.5.16（安裝後開 session，實際收到 SessionStart 提示、載入 13 個 MCP tool）。
- **Codex**：MCP 要靠根目錄的 `plugin.json`（[Agent Plugins](https://agent-plugins.org) 格式，Codex 專屬設定放在 `extensions.com.openai`）加根目錄 `mcp.json`，路徑才會展開（`${PLUGIN_ROOT}`）；舊的 `.codex-plugin/plugin.json` 加 `.mcp.json` 不會展開任何變數（連 `${CLAUDE_PLUGIN_ROOT}` 也不會），server 會啟動失敗。這格式約從 Codex 0.147.0 起支援；更舊的 Codex 只讀 `.codex-plugin/plugin.json`（保留作後備，兩份內容由測試保證一致），可用 skill，但 MCP 需手動註冊：`codex mcp add devhub -- node <plugin 目錄>/bin/devhub.mjs mcp`。Agent Plugins 格式不載入 hook，所以 Codex 沒有 SessionStart 提示（Codex 的 plugin hook 本來也要使用者逐一審查信任）。
- **Antigravity**：讀 `mcp_config.json`（`${PLUGIN_ROOT}`）與根目錄 `hooks.json`（SessionStart 的輸出須為 JSON，所以指令帶 `--agy`）；`.antigravity-plugin/plugin.json` 優先於根目錄的 `plugin.json`，後者被安全地忽略，`agy plugin validate` 對 `.mcp.json`、`mcp.json`、`hooks/hooks.json`、`commands/` 的「never loaded」警告是預期的（那些是給別的 agent 的檔案）。
- Codex 與 Antigravity 啟動 MCP server 時 cwd 是 plugin 目錄，不是專案目錄：用 `here` 時要傳 `cwd` 參數（見[MCP server](#mcp-server)）。

### Orca plugin

在 [Orca](https://github.com/stablyai/orca) 裡的另一種安裝方式：右側欄看服務與組合、狀態列開管理介面，Orca 啟動的 agent 自動拿到 devhub 的 MCP 工具。需要 Orca 1.4.276 以上、Node.js 20 以上，並先在 Orca 的 Settings → Plugins 開啟 plugin 系統。與上面三套 agent plugin 互不影響，可以一起裝。

| 動作 | 指令（Linux 把 `orca` 換成 `orca-ide`） |
|---|---|
| 安裝 | `orca plugin install vantist/DevHub` |
| 更新 | `orca plugin update vantist.devhub` |
| 移除 | `orca plugin uninstall vantist.devhub` |

- 也可以用 `npx @vantist/devhub install --orca`（沒加 `--orca` 時安裝器不會動 Orca）。
- 安裝時 Orca 會列出權限並要你核准：plugin 以你的帳號執行程式、顯示桌面通知、讀取 workspace 與 agent 狀態、啟動 agent、在終端機打字。看過後執行它印出的 `--approve` 指令，或改從[管理介面安裝](#從管理介面安裝-plugin)、在頁面上按下核准；從舊版更新時若要求新權限，也要再核准一次。
- **側欄 panel**：最上面的「要處理」列出不健康或啟動失敗的服務、devhub 有新版；「服務」分頁有狀態、port、網址、worktree、依賴、保留、環境變數（機密值遮蔽）與 Log；「組合」分頁有組合與專案；「Proxy」分頁有網域、憑證到期、監聽狀態與路由；「活動」分頁有通知時間軸（Orca 開啟期間，只存在記憶體）與稽核紀錄；「系統」分頁有版本、自動啟動、啟動時恢復服務、AI 建議、容器引擎、repo 與 worktree 初始化。語言與深淺色跟著 Orca。
- **panel 的按鈕**：啟動、停止、重啟服務與檢查 devhub 更新是低風險動作，按下去由 plugin 直接執行（等同 `devhub start`／`stop`／`restart <服務>` 與 `devhub plugin check`，稽核紀錄的操作者是 `orca-panel`）：進度與結果（失敗時含原因）顯示在側欄最上面，成功的幾秒後消失，失敗的按「關閉」才移除；plugin 只接受這幾個動作與現有的服務名稱。其他按鈕（改設定、保留、組合、Proxy、TLS、設定開關等）不會直接執行，而是把指令填進目前 workspace 的 agent 輸入框，你看過、改過再按 Enter。沒有可用的 agent 會開一個新的；agent 停在問題或確認畫面時不打字。只能填進終端機裡、已經收過指令的 agent，原生聊天模式的 agent 填不進去。
- **MCP**：plugin 提供名為 `devhub` 的 MCP server（需要 `PATH` 上有 `node`），在 Orca 的 Settings → MCP servers 看得到。
- **狀態列**：綠色是執行中，灰色是未執行，黃色是有新版要重啟套用，紅色是管理介面的 port 被其他程式占用。按一下會在需要時啟動伺服器，再開管理介面；Orca 分頁開不起來時改用系統瀏覽器。
- **命令面板**：`devhub: 開啟管理介面`、`devhub: 啟動`、`devhub: 停止`、`devhub: 重新啟動`。停止、重啟只影響 devhub 伺服器，它管理的服務不受影響。
- **自動啟動**：沿用 `devhub server autostart on`（預設關閉）；開啟後 Orca 啟動或啟用 plugin 時會一併啟動 devhub。
- 啟用了管理 API token 時，第一次要在終端機執行 `devhub server token url` 登入；plugin 不會把 token 放進網址。
- Orca plugin 不含 skill；需要 skill、`/devhub:*` 指令或 SessionStart 提示，請安裝上面的 agent plugin。
- Linux 與 Windows 尚未實機驗證。

### 從舊來源遷移

0.6.x 以前是從私有 GitLab 安裝，該來源已不再更新；0.6.x 的版本檢查連不到新版，也不會提示。已安裝的使用者改用 GitHub，設定檔、服務與稽核紀錄（`~/.config/devhub`）不受影響：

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

- 0.7.0 起，`devhub plugin check` 與 SessionStart hook 會檢查 Claude Code 的 `settings.json`（`extraKnownMarketplaces.devhub`）與 `plugins/known_marketplaces.json` 登記的來源；不是 `vantist/DevHub`（本機目錄除外）就附上上面 Claude Code 的指令，連不上遠端時也一樣。
- 開過 `autoUpdate` 的人，`settings.json` 的 `extraKnownMarketplaces.devhub` 會留著舊來源；遷移後再執行一次 `devhub plugin autoupdate on`（或 `off`），舊來源會一併換成 `vantist/DevHub`，其餘設定保留。

### 自動更新

| | 做法 |
|---|---|
| Claude Code | 第三方 marketplace 預設**不**自動更新，`marketplace.json` 也無法預設開啟；在 Claude Code 執行 `/devhub:update`（等同 `devhub plugin autoupdate on` 加 `plugin check`），之後啟動 Claude Code 時背景更新，**重開後套用** |
| Codex | git 型 marketplace 於 Codex 啟動時自動升級（無設定可開關）；要立即更新用上表指令 |
| Antigravity | 無自動更新；重跑 `agy plugin install https://github.com/vantist/DevHub` |

```sh
# plugin-only 使用者沒有全域 devhub：用 /devhub:update，或 node "<plugin 目錄>/bin/devhub.mjs" plugin ...
devhub plugin autoupdate on [--dry-run]   # 寫入 ~/.claude/settings.json（CLAUDE_CONFIG_DIR 有設就用它）
devhub plugin autoupdate                  # 查看目前狀態；off 明寫 false 關閉
devhub plugin check                       # 立即比對遠端與本機版本，失敗會顯示原因；有新版時列出各版更新內容摘要
devhub plugin check --lang en            # 更新內容用英文版（預設繁體中文）；--json 的 changes 含完整內文
```

- `autoupdate on` 冪等：已設定就不寫檔；寫入前把原檔備份為 `settings.json.devhub-bak-<時間>`；只動 `extraKnownMarketplaces.devhub.autoUpdate`，其他設定、既有的 `source` 與縮排保留；檔案不是合法 JSON 就中止、不覆寫。沒有 devhub CLI 時（還沒啟動過）可手動在 `extraKnownMarketplaces.devhub` 補 `"autoUpdate": true`。
- 更新依據是 `.claude-plugin/plugin.json` 的 `version`：版本沒變就不會更新（實測：只改內容不升版，`plugin update` 回報 already at the latest version）。所以每次發布都要升版，見[發布與升版](development.md#發布與升版)。
- **新版提示**：SessionStart hook 比對遠端 `main` 的 plugin 版本與本機版本，有新版時請 agent 告知你更新指令，**只提示、不自動改動**。版本檔以 `fetch` 讀 `raw.githubusercontent.com`（`.claude-plugin/plugin.json` 與 `package.json`，不需 git）；失敗（沒網路、被 proxy 擋）才退回 git shallow fetch。hook 只讀快取（每小時最多連網一次，背景執行、逾時 15 秒），所以新版通知在下一個 session 出現；git clone（開發者）不檢查；`DEVHUB_NO_UPDATE_CHECK=1` 可停用。
- **管理介面也會提示**：devhub 伺服器背景檢查（與 hook 共用同一份快取與每小時節流），頁首出現「新版 x.y.z」膠囊（popover 直接列出各版更新內容，取自本機已安裝版本目錄或背景檢查快取的 CHANGELOG；頁首另有常駐的執行中版本標籤），點開依安裝方式說明（plugin：`/devhub:update` 或更新指令，重開 Claude Code 後視提示決定要不要 `devhub server restart`；clone：`git pull` 後同理），可「立即檢查」（同一個檢查 10 秒內不重複連網）。連續失敗 3 次才顯示低調的「版本檢查失敗」與原因（網址內帳密遮蔽）。`GET /api/update`、`POST /api/update/check` 提供資料；`DEVHUB_NO_UPDATE_CHECK=1` 時頁面也不檢查。與 hook 不同，clone 也會檢查。![新版膠囊](update-pill.png)
- 背景更新失敗**不會有提示**（常見原因：連不上 GitHub（網路或 proxy）、環境變數設了 `DISABLE_AUTOUPDATER` 或 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`，兩者都會一併停用 plugin 自動更新）。遠端檢查單次離線不打擾，連續失敗 3 次 hook 會提示原因；隨時可用 `devhub plugin check` 看實際錯誤。
- 更新後若 devhub 已在執行：只改介面、CLI、MCP、hook、skill 的更新**不必重啟**；核心有變更才要 `devhub server restart`（SessionStart 提示與管理介面膠囊會明說，見[更新要不要重啟](#更新要不要重啟)）。

### 從管理介面更新 plugin

「新版 x.y.z」膠囊的 popover 會列出這台電腦各 agent 已安裝的 devhub（Claude Code、Codex、Antigravity，以及 devhub 若從 git clone 執行則含該 clone）：版本、是否為「伺服器使用中」（目前這個 devhub 伺服器是從哪個 plugin 目錄啟動的）、是否「落後」最新版。Antigravity 沒有自動更新，常常停在很舊的版本，也會列在這裡；頁首版本標籤的 popover 同樣有這份清單。

1. 落後且找得到更新指令的 agent 預設勾選；按「更新並重啟」（沒勾到伺服器使用中的來源時按鈕是「更新所選」）。
2. 頁內先確認，列出將執行的指令；確認後顯示每個步驟的進度與輸出摘要。
3. 伺服器使用中的來源更新完成、新版就緒後，直接接上既有的「立即重啟 devhub 伺服器」確認（只重啟 devhub，受管服務不受影響）；來源沒變就不需重啟，頁面重新整理即可。

| agent | 代為執行的指令 |
|---|---|
| Claude Code | `claude plugin marketplace update devhub`、`claude plugin update devhub@devhub` |
| Codex | `codex plugin marketplace upgrade devhub`、`codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub`（原地覆蓋安裝） |
| Orca | `orca plugin update vantist.devhub`（要求新權限時顯示「待核准」，見[核准 Orca 權限](#核准-orca-權限)） |
| git clone | `git -C <clone 目錄> pull --ff-only`（有本機修改、無法快轉時會失敗並說明原因，不會合併或覆蓋） |

- 指令用絕對路徑找（PATH 之外再找常見安裝位置）。只裝 Claude App、沒有 `claude` 指令時，該列顯示「在 Claude App 用 `/plugin` 更新」；找不到 `codex`、`agy`、`git` 時列出要手動執行的指令。
- **不修改任何 agent 的設定檔、不提權**；只更新你勾選的 agent，一次只跑一個更新工作。
- 每個 agent 各自獨立：一個失敗不影響其他。失敗時顯示原因（結束碼、或 180 秒逾時）、輸出摘要與手動步驟，不會留下鎖；指令成功但版本沒變（來源還沒有新版）會明說。
- 這個操作與其他管理操作一樣只接受本機來源（啟用 token 時需 token），並寫入稽核紀錄（`plugin.update`，記錄各 agent 的結果）。
- CLI 與 MCP：`devhub plugin list` 看清單；`devhub plugin update claude --yes`（或 `--all` 更新所有落後的，`--dry-run` 只預覽）；MCP 為 `devhub_plugin` 的 `list`、`update`（需 `confirm: true`）。skill 規定 agent 只在擁有者要求更新 devhub 時使用，且先說明要更新哪些 agent；完成後結果的 `restartServer` 為 `true` 時再詢問是否 `devhub server restart`。

![新版膠囊列出各 agent 的 plugin](plugin-update.png)
![更新進度](plugin-update-progress.png)

### 從管理介面安裝 plugin

devhub 會偵測這台電腦有沒有 Claude Code、Codex、Antigravity、Orca。有該 agent 但還沒裝 devhub plugin 的，在頁首版本標籤的清單顯示「未安裝」；沒有該 agent 就不列出。

1. 按該列的「安裝」，頁內先列出將執行的指令。
2. 按「確定安裝」，看每個步驟的結果。新開的 agent session 才會載入 plugin。
3. Orca 需要你核准權限：結果顯示「待核准」，見[核准 Orca 權限](#核准-orca-權限)。

| agent | 代為執行的指令 |
|---|---|
| Claude Code | `claude plugin marketplace add vantist/DevHub`、`claude plugin install devhub@devhub` |
| Codex | `codex plugin marketplace add vantist/DevHub`、`codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub` |
| Orca | `orca plugin install vantist/DevHub` |

- 「有該 agent」指找得到它的指令。只裝 Claude App 或 Orca 但找不到指令時，列出手動安裝方式，沒有安裝鈕。
- CLI 與 MCP：`devhub plugin list` 看哪些未安裝；`devhub plugin install codex --yes`（或 `--all`，`--dry-run` 只預覽）；MCP 為 `devhub_plugin` 的 `install`（需 `confirm: true`）。寫入稽核紀錄（`plugin.install`）。

![版本標籤列出已安裝與未安裝的 plugin](plugin-install.png)

### 核准 Orca 權限

安裝或更新 Orca plugin 需要核准時，結果頁列出 Orca 要求的權限、plugin 加入的項目與來源（權限說明是 Orca 的英文原文）。按「核准並安裝」或「核准並更新」，devhub 才執行帶 `--approve <fingerprint>` 的指令，結果顯示在同一畫面。

![列出 Orca 要求的權限與核准鈕](plugin-approve.png)

- fingerprint 由 devhub 伺服器從剛才那次 Orca 輸出取得，頁面只告訴伺服器要核准哪一次結果；結果用過就失效。
- 核准前 plugin 內容變了，Orca 會回新的 fingerprint，頁面重新列出權限，要再按一次。
- 權限清單或來源缺少、格式不明（例如新版 Orca 改了格式）、或單一欄位超過 2000 字時沒有核准鈕：結果頁列出要在終端機執行的指令，看過權限後再執行它印出的 `--approve` 指令。
- CLI 與 MCP 沒有核准功能，`POST /api/plugins/approve` 也拒絕帶 `X-Devhub-Actor` 或不是瀏覽器介面送出的請求。寫入稽核紀錄（`plugin.approve`）。
- **限制**：上述檢查擋得住誤用，擋不住刻意偽造。以你的帳號執行的本機程序（包含能跑任意指令的 agent）可以偽造瀏覽器的標頭或操作瀏覽器按下按鈕，管理 API 無法分辨；它本來也能直接執行 `orca plugin install --approve`。

### 更新要不要重啟

多數更新**不必重啟 devhub 伺服器**，只有核心變更才要；每個版本在 `package.json` 宣告 `devhub.coreVersion`，更新提示與 `devhub server status` 據此告訴你這次要不要重啟、會不會轉換設定。

| 部分 | 更新後怎麼生效 | 要重啟？ |
|---|---|---|
| 管理介面（`src/ui/`（`index.html`、前端模組、語系檔）） | 伺服器每幾秒檢查一次已安裝的 plugin 版本目錄，核心相同的新版出現就直接從它提供；開著的頁面偵測到後頁首出現「介面已更新」，重新整理即套用 | 否 |
| CLI、MCP server、SessionStart hook、skill、指令 | 每次呼叫或每個 session 都是新程序，直接用新版 plugin 目錄 | 否 |
| 伺服器核心（程序管理、代理、TLS、管理 API、設定與狀態格式） | 已載入執行中的程序，換版要 `devhub server restart`（只重啟 devhub 伺服器） | 是 |

![不需重啟的新版](update-pill.png)
頁首 devhub 標題旁固定顯示執行中的版本，點開看已安裝版本、核心版本與該版的 Release、更新紀錄連結；已安裝的版本與執行中的不同時，這裡也有「立即重啟 devhub 伺服器」，其他 agent 的 plugin 落後時可勾選後按「更新並重啟」。![頁首版本標籤](version-tag.png)
「需重啟伺服器」膠囊的 popover 也能直接按「立即重啟 devhub 伺服器」：頁內確認後呼叫 `POST /api/server/restart`，伺服器另啟獨立程序（Windows 走 WMI）執行與 `devhub server restart` 相同的流程，換成已安裝的最新版；只重啟 devhub、受管服務不受影響，頁面輪詢到新伺服器就緒後自動重新載入。不是由 `devhub server` 指令啟動的實例回 409。

![需要重啟 devhub 伺服器的新版](update-pill-restart.png)
![重啟前的頁內確認](restart-confirm.png)

- **提示的三種文字**：新版尚未安裝時，膠囊與 SessionStart 提示說「不需重啟，重新整理頁面即可」或「需要重啟 devhub 伺服器（服務不受影響）」；新版已安裝但執行中的伺服器還是舊版時（核心不同，或核心相同、只有介面已換新），膠囊顯示「需重啟伺服器」；介面已即時換上時顯示「介面已更新」。遠端沒宣告 `coreVersion`（舊版）時保守視為需要重啟。更新含設定檔或狀態檔的格式升級時，提示會加註「啟動時會自動轉換（先備份為 `.bak-<時間>`）」。
- **重啟不會停掉服務**：受管程序以獨立程序群組啟動、輸出直接寫進 Log 檔，pid 記在 `state.json`；`devhub server stop／restart` 只送訊號給 devhub 本身，新伺服器啟動後依 `state.json` 接管（同一個 pid、同一份 Log），容器本來就由引擎管理。保留（claim）、活動紀錄、worktree 選擇與組合狀態都在檔案裡，重啟後延續。實測重啟期間服務的連線不中斷、pid 不變。
- **重啟會短暫影響的**：HTTPS 代理（443／80）與管理介面在舊伺服器停止到新伺服器就緒之間連不上（通常數秒；同一個 port 只能有一個程序監聽，所以無法先起新的再關舊的）；進行中的組合啟動摘要與健康檢查歷史存在記憶體，重啟後重新計算；進行中的 prestart 與映像建置不再被追蹤，建議等它結束再重啟。
- **Windows**：服務不使用程序群組，停止 devhub 時刻意不連帶結束它啟動的服務（不加 `/T`），接管同樣靠 `state.json` 的 pid；這條流程尚未在 Windows 實機驗證，驗收項目見 [windows-acceptance.md](windows-acceptance.md)。
- **與舊版相容**：新伺服器載入舊格式的 `services.json`、`state.json` 時先備份再自動轉換（見[設定檔參考](configuration.md#設定檔格式版本)）；比自己新的格式拒絕啟動並說明；新 CLI 遇到舊伺服器、舊 CLI 遇到新伺服器都有明確行為（相容，或清楚說明要更新或重啟）。

## 啟動伺服器與自動啟動

plugin 目錄含完整的伺服器程式，安裝後不必 clone 就能啟動：

```sh
devhub server start      # 複製到 ~/.config/devhub/runtime/ 後背景啟動；沒有 node_modules 時在複本內 npm ci --omit=dev
devhub server status     # pid、sourceRoot、runtimeRoot、version、uptime；本 CLI 或來源比執行中新時提示 restart
devhub server restart    # 核心有變更時才需要（提示會告知）：重建複本並換成新版；受管服務不受影響
devhub server stop       # 只停 devhub 本身，它管理的服務維持執行
```

伺服器**不會綁在 agent session 上**：session 結束或關閉後它繼續執行，要停用 `devhub server stop`。它也不直接從 plugin 目錄執行，而是從設定目錄的 `runtime/<version>-<短雜湊>/` 複本執行（macOS／Linux 為 `~/.config/devhub/runtime`，Windows 為 `%APPDATA%\devhub\runtime`），plugin 更新或舊版目錄被清掉都不影響執行中的伺服器。核心有變更的 plugin 更新才需要 `devhub server restart` 換成新版（見[更新要不要重啟](#更新要不要重啟)）。指令細節、單一實例規則與檔案位置見 [getting-started.md](getting-started.md#用-server-指令管理)。

**預設只能手動啟動。** 要在 agent session 開始時自動啟動，開啟 autoStart（預設 `false`）：

```sh
devhub server autostart on     # 或在管理介面頁首「設定」勾選「agent session 開始時自動啟動 devhub」
devhub server autostart off
```

它是 `~/.config/devhub/services.json` 的頂層欄位 `"server": { "autoStart": true }`（Windows 為 `%APPDATA%\devhub\services.json`），介面開關與 CLI 寫的是同一處。

| autoStart | SessionStart hook（`scripts/session-hint.mjs`）的行為 |
|---|---|
| `false`（預設） | 只提示。devhub 未執行時告訴 agent：詢問使用者，由使用者執行 `/devhub:start` 或 `devhub server start`（或經允許後代為執行），並說明如何開啟自動啟動 |
| `true` | devhub 未執行時，在背景執行 `devhub server start`（detached，最多等 8 秒確認可用，hook 的 timeout 為 12 秒），輸出一行結果；已在執行就只提示 |

- hook 任何失敗（載入、偵測、讀設定、啟動）都只輸出提示，結束碼 0，不會讓 session 出錯。
- Claude Code 與 Antigravity 有 SessionStart hook（同一支腳本，Antigravity 以 `--agy` 輸出 JSON）。Codex 的 plugin 格式不載入 hook，**只能手動啟動**（`devhub server start`）；skill 仍會要求 agent 在 devhub 沒在執行時先詢問使用者，不要自行啟動（autoStart 已開啟的 Claude Code、Antigravity session 除外）。沒有 hook 時，agent 仍會從 [MCP server 的 `instructions`](#mcp-server) 與 tool 描述得知 devhub。
- 多個 agent 同時開 session 也只會跑一份（單一實例）。plugin 更新後，核心相同時介面已即時換新、不需重啟；核心有變更時執行中的仍是舊版複本，`devhub server status` 與 SessionStart 提示會告知，執行 `devhub server restart` 換新。

### 環境變數清理

`devhub server start`、SessionStart hook，以及 devhub 啟動服務、prestart、容器與 `orca`／`git`／`glab` 等外部指令時，都不會繼承 agent session 的環境變數：

- 移除前綴 `ORCA_`、`CLAUDE_`、`CLAUDECODE`、`CODEX_`、`ANTHROPIC_`、`AGY_`、`ANTIGRAVITY_`，以及 `*_TOKEN`、`*_SECRET`、`*_API_KEY`。
- 保留 `PATH`、`HOME`、`USER`、`LANG`、`TMPDIR`、`SHELL`、代理（`HTTPS_PROXY`、`NO_PROXY` 等）、`NODE_*`、`DEVHUB_*`，其他不符合上述規則的變數照常保留。服務在 `services.json` 的 `env` 設定的變數照常注入。
- 原因：session 結束後這些值就失效，沿用會讓 `orca` 等 CLI 失敗；token 也不該留在長期執行的 daemon 與它啟動的每個 dev server 裡。
- devhub 伺服器自己要讀的 `ORCA_CLI_COMMAND`、`CLOUDFLARE_API_TOKEN`、`DUCKDNS_TOKEN` 會保留在伺服器程序，但仍不會傳給服務與外部指令。
- 要放行特定變數（例如服務需要 `GITHUB_TOKEN`、`glab` 靠 `GITLAB_TOKEN` 登入）：在 `services.json` 設 `"server": { "envPassthrough": ["GITHUB_TOKEN"] }`（名稱不分大小寫），之後啟動的伺服器與子程序才會帶入；已在執行的伺服器需 `devhub server restart`。

### plugin 與 npm link 並存

clone 執行過 `npm link` 時，全域 `devhub` 指向 clone，與 plugin 是兩份不同的 CLI。以哪一份為準：

- **agent 透過 plugin（指令、skill）叫用**：永遠是 plugin 那份，不受全域 `devhub` 影響。
- **你在終端機手打 `devhub`**：是全域那份（clone）。它與 plugin 版本相同時，`server status` 只顯示「來源不同」的資訊，不建議重啟；JSON 的 `relation` 為 `same`。
- `relation` 為 `newer`（本 CLI 較新）才提示 `devhub server restart`；為 `older`（本 CLI 較舊）警告別用它重啟，`server restart` 也會拒絕，確定要降版才加 `--force-older`。
- 想讓終端機的 `devhub` 與 plugin 一致：`npm unlink -g devhub`，或直接用 `node <plugin 目錄>/bin/devhub.mjs`。

## 安裝 CLI 與 skill（不用 plugin）

CLI：

```sh
cd <devhub 目錄> && npm link      # 之後任何目錄都能執行 devhub
devhub --help
```

預設連 `http://127.0.0.1:4999`，可用 `DEVHUB_URL` 覆寫（只接受 127.0.0.1／localhost 的 http）。devhub 沒在執行時回報 exit 4 與啟動指令（`devhub server start`）。

skill 放在 repo 的 `skills/devhub/SKILL.md`，用 symlink 讓各 agent 讀到（路徑換成你的 devhub 目錄）：

```sh
ln -s <devhub 目錄>/skills/devhub ~/.claude/skills/devhub     # Claude Code
ln -s <devhub 目錄>/skills/devhub ~/.agents/skills/devhub     # Codex 等
```

## 常用指令

依類別；每個指令都有 `devhub <指令> --help`。介面功能與 CLI 的完整對照（含刻意排除的項目）見 [cli-parity.md](cli-parity.md)。

**服務操作**

```sh
devhub restart --here --reason "測 PR #60 的登入流程"            # 在 worktree 目錄內：重啟該 repo 全部服務（後端先），等 port 就緒
devhub restart api --here --reason "測 PR #60 的登入流程"        # 只重啟指定服務（--worktree <路徑> 可指定其他 worktree）
devhub restart 5411              # 服務也可用 port（5411 或 :5411）、代理路徑（/demoapi）、顯示名稱（"Demo API"）指定
devhub start|stop <服務...>      # --takeover 接管被外部程序占用的 port
devhub stop <服務> --force       # 強制結束「正在停止中」的服務（等同介面的強制停止）
devhub stop <服務> --exact-key   # 參數當精確 key（不去除空白、不當 port／路徑／名稱，key 不存在就失敗）；給程式用，避免落到寫法相近的別的服務
devhub rebuild api --restart     # 強制 prestart（容器服務為重建映像）；--rebuild 可加在 start／restart
```

**專案與組合**

```sh
devhub project list                                  # 專案列（介面上的專案分組）
devhub project start|restart|stop <專案|repo>        # 整批操作；--worktree <路徑> 或 --here 指定 worktree
devhub repo list|add|remove                         # repo 清單；add [路徑] [--name <名稱>] 存進設定檔 repos
devhub stack list|show|start|stop|restart <名稱>
devhub stack create <名稱> --members a,b,@其他組合    # 或 --from-running（把執行中的服務存成組合）、--file <路徑>
devhub stack update <名稱> --members a,b    devhub stack rename <舊名> <新名>    devhub stack delete <名稱> --yes
```

組合或專案要換成不同 worktree 而與執行中的組合衝突時，預設 exit 3；`--switch` 切換，`--keep-existing` 沿用現有。

**服務設定**

```sh
devhub service list|show <服務> [--reveal]           # show：狀態與完整設定；env 值預設遮蔽成 ***，--reveal 顯示原值
devhub service add --set key=foo --set path=/foo --set port=3000 --set cwd=. --set cmd="npm run dev"
devhub service update <服務> --set env.PORT=3000      # 只給 --set：以目前設定為底合併；給 --file／stdin 的 JSON：整份取代
devhub service update <服務> --unset path --unset env.PORT
devhub service delete <服務> --yes
devhub service select <服務> --worktree <路徑>        # 只改選擇，不啟停
devhub service suggest [--here] [--json]             # 唯讀：掃描尚未加入 devhub 的專案，推敲候選服務（見下節）
devhub service restart-at <服務> [list|add|remove|set|clear] [HH:MM ...]   # 定時重啟時間（見下節）
devhub service containers                            # 引擎上的全部容器
devhub service import-container <容器名稱> [--key <key>] [--set key=value ...]
```

`--set` 可重複，欄位可用 `a.b` 指到巢狀；值能解析成 JSON 就用 JSON，否則是文字；`env.*` 一律文字。驗證與介面相同。

`service show` 與 `GET /api/state` 的 `conf` 把 `env`、`environment`、`build.args` 的秘密值遮成 `***`（`postgres://u:***@h`）：agent 讀到的內容會進對話紀錄。要原值加 `--reveal`（API：`?reveal=1`）。存檔時值為 `***` 的欄位會被拒絕（避免把遮蔽值寫回、蓋掉真實秘密），訊息會說明；只給 `--set` 的 `service update` 自動以原值為底，不受影響；要用 `--file`／stdin 整份取代時，先 `service show <服務> --reveal --json` 取 `conf`。MCP 的 `devhub_service show` 與 `devhub_observe env` 一律遮蔽，沒有 `--reveal`。

**worktree 初始化**

```sh
devhub worktree-init suggest --all --json > suggest.json   # 依「已設定的服務」（cwd／envFile 範圍）為所有有服務的專案產生建議（只列路徑，不讀內容）；單一專案 suggest <專案>
devhub worktree-init suggest --service api                 # 單一服務；寫入服務層：devhub service update api --set 'worktreeInit={"copy":[".env"],"deps":"auto"}'
devhub worktree-init set --all --file suggest.json         # 檢視、刪去不要的之後一次寫入；已有設定的專案預設略過（--overwrite 才覆蓋）
devhub worktree-init set my-app --file my-app.json         # 單一專案；--set 'copy=[".env*"]' 只改一個欄位；--remove 移除
devhub worktree-init show [<專案>]                         # 設定、主 checkout、各 worktree 是否已初始化
devhub worktree-init apply my-app --worktree <路徑>        # 對現有 worktree 手動重做；--force 連已記錄的複製、連結與 run 指令一併重做
# 初始化後執行指令 run（每個 worktree 一次；環境變數 DEVHUB_MAIN_CHECKOUT、DEVHUB_WORKTREE；服務層另有 DEVHUB_SERVICE、DEVHUB_SERVICE_CWD）。
# 例：next.config.ts 被 git 追蹤、主 checkout 用 skip-worktree 隱藏了本機修改，新 worktree 要補上：
devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'
```

新 worktree 第一次啟動服務時才會自動執行（見 [configuration.md](configuration.md#worktree-初始化)）；`suggest` 讓 agent 一輪設完所有專案：每個專案的 `suggest.proposal` 是可直接 `set` 的專案層設定（只含跨服務共用或在服務 `cwd` 之外的項目，可能是空的），只屬於單一服務的建議在 `suggest.serviceProposals`（key → `{ copy, deps }`，用 `service update` 寫入；`suggest` 的文字輸出會列出現成的指令），`configured: true` 表示已有設定。

**觀察**

```sh
devhub status [服務|組合]        # 狀態、port、url（測試網址）、worktree、pid、執行時間、是否外部佔用、所在 worktree 是否已刪除（worktreeMissing）
devhub logs api --tail 100       # 預設 --tail 50；另有 --since <ISO>、--follow
devhub worktrees [--repo <名稱>] [--refresh] [--details]   # --refresh 略過快取立即重新取得；--details（需 --repo）加上未提交變更與最後 commit 時間
devhub audit                     # 見下方「稽核」
devhub env api [--here|--worktree <路徑>]            # 環境快照：實際的 cwd、環境變數（敏感值遮蔽）、envFile、工具版本、就緒探測；起不來時先看這個
```

Log 沒有 CLI「清除」：介面的「清除」只清空畫面，不動 Log 檔。

**保留（claim）**

```sh
devhub claim --here --reason "測 PR #60 的登入流程"                # 保留並寫明原因，見下方「保留 claim」
devhub release --here / devhub claims
devhub release <服務> --override --yes               # 人工解除他人的保留（寫入稽核）
```

**代理與憑證**

```sh
devhub proxy status|rebind|logs [--tail N] [--follow]
devhub proxy renew --yes         # 向 Let's Encrypt 申請憑證，有次數限制
devhub tls show                  # 設定與 token「已設定／未設定」（不含內容；未設定時附輸入位置）
devhub tls test [--set key=value ...] [--set-ip --yes]   # 主機名稱解析失敗時分辨原因；DuckDNS 的 A 紀錄預設自動設定，--set-ip 是關閉自動設定時的一次性設定（會改對外 DNS，需同意）
devhub tls apply --yes [--set host=... --set dnsProvider=...] [--token-stdin | --token-file <路徑> | --clear-token] [--reissue]
devhub tls apply --yes --set mode=local-ca --set host=dev.localhost   # 本機自簽 CA，不需網域與 token
devhub ca path                   # 根 CA 憑證路徑
devhub ca trust                  # 只印各平台的信任安裝指令，不自動提權
```

可用 `--set` 的欄位：`host`、`mode`（`letsencrypt`｜`local-ca`｜`custom`）、`certFile`、`keyFile`（custom 用）、`dnsProvider`、`cfEnvFile`、`duckdnsEnvFile`、`certDir`、`duckdnsSetIp`、`txtResolvers`（JSON）、`domains`（其他網域，JSON 陣列，見 [https-proxy.md](https-proxy.md#額外網域)）。DNS token 由使用者在管理介面輸入，見 [DNS 供應商 token（給 agent）](#dns-供應商-token給-agent)；`--token-stdin`（stdin）、`--token-file`（檔案）是使用者自己在終端機用的替代寫法，agent 不要代為執行，兩者都**不接受命令列參數**（會進 shell 歷史與程序清單）也不會輸出；`--clear-token` 清除目前供應商的 token。Let's Encrypt 模式下主機名稱或供應商變更會重新申請憑證，必須另加 `--reissue`，否則 exit 8；`local-ca`、`custom` 不對外申請，不需要。`devhub ca trust` 的指令需要使用者自行執行（部分要 sudo），agent 不要替使用者安裝系統信任。

**容器引擎**

```sh
devhub machine status            # Podman machine 與執行中的容器
devhub machine start
devhub machine stop --yes        # 停掉 machine 內所有容器；先列出受影響的容器
```

**devhub 本身**

```sh
devhub server start|stop|restart|status|autostart [on|off]|restore [on|off]   # 見上節
devhub server token [on|off|regenerate|url]     # 管理 API 的選用 token，見下方「管理 API token」
devhub server proxy-admin [on|off]              # 代理網域的 /devhub/ 入口（預設 on）
devhub agents-hint [--here]      # 唯讀：印出可貼進專案 AGENTS.md／CLAUDE.md 的短說明（這些伺服器由 devhub 管理、怎麼用）；不寫任何檔案
devhub config path               # 設定檔位置
devhub config export             # 目前設定；名稱含 token／secret／password／key／credential／auth 的值遮成 ***
devhub ai status|enable|disable|revoke|ask   # AI 建議（預設關閉），見下方「AI 建議」
devhub mcp                      # stdio MCP server（見下方「MCP server」；通常由 client 啟動，不手動執行）
```

`config export` 偵測不到手寫在 `cmd` 字串裡的秘密，轉貼前自行檢查。

### 需要使用者同意的操作

下列操作沒有使用者明確同意不執行；CLI 沒有 `--yes` 一律拒絕並說明原因（exit 8，互動終端機則詢問）：`proxy renew`、`service delete`、`stack delete`、`machine stop`、`tls apply`（重新申請憑證）、`release --override`。

`--here` 以目前目錄（含子目錄）對應 repo 與 worktree（以 git 取得；目前 repo 還不在清單時，第一次呼叫會自動探索）。`--wait`（預設開啟）等到 port 監聽或失敗才回傳，`--no-wait` 不等，`--timeout <秒>` 設逾時（預設 120）。`--takeover` 才會動外部程序占用的 port。失敗時印出該服務 Log 最後 50 行。

所有指令支援 `--json`（成功與失敗都輸出單一 JSON）：

```sh
$ devhub restart --here --reason "測 PR #60 的登入流程" --json
{"project":"acme-shop","ok":true,"state":"done","steps":[{"service":"shopApi","action":"restart","status":"up"},{"service":"shopWeb","action":"restart","status":"up"}],"claim":{"session":"s-5ec06e534b","expiresAt":1795679055152,"services":["shopApi","shopWeb"],"reason":"測 PR #60 的登入流程"}}
$ devhub status shopApi --json
{"ok":true,"services":[{"key":"shopApi","status":"running","port":5601,"external":false,"pid":75466,"uptimeSec":42,"worktreeBranch":"main","lastOp":{"actor":"agent:claude","op":"restart","at":1795677255152}, ...}]}
```

## 指定服務

所有接受服務的指令（status、start、stop、restart、logs、rebuild、claim、release）都可寫 key（`demoapi`）、port（`5411` 或 `:5411`，純數字一律視為 port）、代理路徑（`/demoapi`，不分大小寫，比對規則與代理一致）、顯示名稱（`"Demo API"`，不分大小寫）。找不到或對應多個服務時回 exit 1 並列出候選；可與 `--here` 合併（`devhub restart 3000 --here`）；容器服務也能用 port 指定。port 不屬於任何已設定服務時不會動占用的程序。

## exit code

| exit code | 意思 |
|---|---|
| 0 | 成功 |
| 1 | 失敗（啟動後結束、逾時、驗證錯誤、找不到或對應多個服務等），錯誤訊息可讀 |
| 2 | 用法錯誤 |
| 3 | 衝突：服務正被執行中的組合用在另一個 worktree；不會靜默切換，回傳衝突內容，確認後加 `--switch`（舊名 `--force-switch`）或 `--keep-existing` |
| 4 | 連不到 devhub |
| 5 | 服務被其他 session 保留；`--force-switch` 不能覆寫；`--wait-claim` 等不到也是 5 |
| 6 | `devhub server`：管理 API 的 port 被非 devhub 的程序占用（不會停止那個程序）；只有 `/api/server` 明確回應且不是 devhub 才會回 6 |
| 7 | `devhub server`：無法確認 port 上是不是 devhub（請求在約 3 秒內一直逾時或失敗，可能剛啟動或忙碌）；不是「被占用」，稍後重試即可，`start`／`stop` 不會動任何程序 |
| 8 | 需要確認：破壞性或對外操作缺 `--yes`，或會重新申請憑證而缺 `--reissue` |

`devhub server status` 在 devhub 未執行時回 exit 4（JSON 的 `running` 為 `false`）。

同 worktree 的重啟即使服務屬於執行中的組合也會直接進行；只有要換成不同 worktree 才算衝突。

## 在自己的 worktree 驗證（給 agent）

devhub 管理擁有者本機的伺服器，每個服務只有一份執行個體。agent 要驗證變更時**把服務切到自己的 worktree**，不另開 port、不手動起第二份伺服器：

```sh
devhub status                  # worktree 欄：目前是哪個 worktree（或主 checkout）在執行
devhub restart --here --reason "測 PR #60 的登入流程"          # 把服務切到目前 worktree 重啟並保留；測完：
devhub release --here          # 讓別人能切回去
```

- 邊界：服務被其他 session 保留（exit 5）或正被組合用在另一個 worktree（exit 3）時，agent 停下回報，不搶、不自行加 `--force-switch`；exit 5 可用 `--wait-claim` 等。
- port 被占用（`EADDRINUSE`）：agent 先跑 `devhub status` 看是哪個服務、哪個 worktree 占著，再 `restart --here`；不殺占用的程序、不換 port。`--takeover`（會殺掉外部程序）要使用者同意才用。
- 伺服器輸出用 `devhub logs <服務>`（或失敗呼叫的 `logTail`），不自己 tail Log 檔、也不另開終端機跑。
- 瀏覽器測試用 `devhub status --json` 的 `url`：服務有 proxy 路徑時是 HTTPS 代理網址，CORS 與 Cookie 行為才與實際一致；沒有就是 `http://localhost:<port>/`。
- 前後端一起驗證：`devhub restart --here` 依相依順序處理該 repo 的全部服務；跨 repo 用組合（`devhub stack restart <名稱> --here`），不逐一啟動。
- devhub 已安裝但沒在執行：SessionStart 提示告訴 agent devhub 管理本機的開發伺服器，需要伺服器時先問使用者要不要啟動 devhub，不要自行啟動 devhub 或自己的伺服器（exit 4 同一規則）。
- 專案本身也可以帶這段說明：`devhub agents-hint [--here]` 印出給 `AGENTS.md`／`CLAUDE.md` 的短說明（`--here` 且 devhub 在執行時會列出該專案的服務 key）。agent 在新增專案後提議，使用者同意才寫進檔案。
- session 開始時，devhub 在執行且目前專案有服務，SessionStart 提示會列出服務 key、port 與目前執行在哪個 worktree，並提醒測試前用 `devhub restart --here`。devhub 沒在執行或查不到時不加這段。判斷只靠一次 `/api/state`（已含在 hook 原本的查詢內）。

## 加入尚未加入 devhub 的專案（給 agent）

專案還沒有服務時，agent 不自己決定設定，流程是：偵測 → 預填建議 → 問使用者 → 確認後新增 → 驗證。

```sh
devhub service suggest --here [--json]    # 唯讀；devhub 沒在執行也能用（少了 repo 與衝突標示）
# 使用者確認並決定要不要修改之後：
echo '<候選的 config JSON>' | devhub service add
devhub restart --here --reason "測 PR #60 的登入流程"                      # 驗證
```

- 每個候選有 `config`（可直接 `service add` 的 JSON：key、label、repo、cwd、cmd、port、path、healthcheck、envFile、prestart…）、`evidence`（推敲依據）、`confidence`（`high`／`medium`／`low`）與 `notes`（key、port 衝突已改名、需再確認之處）。agent 要把每個欄位的值與依據給使用者看；**未經使用者確認不得新增服務**。
- 涵蓋：Node（`package.json` 的 `dev`／`start`／`serve`；Vite、Next、Nuxt、Astro、SvelteKit、Angular、Remix、CRA、Express、Fastify、NestJS 的預設 port 與 port 參數；依 lockfile 預填 `prestart` 安裝步驟）、.NET（`Properties/launchSettings.json` 的 `applicationUrl`）、Python（Django `manage.py`、FastAPI／uvicorn、Flask）、compose 檔（發布的 port）、Procfile 的 `web:`、`.env` 的 `PORT`。掃描根目錄、第一層子目錄與 `src`／`apps`／`packages`／`services` 等底下一層，monorepo 每個應用各一個候選。只讀小型設定檔，`.env` 只取 `PORT`；不寫入任何東西。
- SessionStart：devhub 在執行、目前目錄屬於已知的 repo、該 repo 沒有任何服務且掃描到候選時，提示 agent 在需要啟動伺服器驗證或初始化時先跑 `service suggest`，給使用者看並詢問是否加入。非 Web 專案不提示。
- MCP：`devhub_service` 的 `suggest`（`here`／`worktree`）。管理介面新增服務時尚未套用同一個推敲結果預填，列為後續。

## 定時重啟（給 agent）

服務可設每天自動重啟的時間（例如授權每日到期的開發伺服器）。agent 可用 CLI 或 MCP 新增、移除、查看、整份取代、清空，一次可給多個時間；時間是 `HH:MM`（24 小時制、**devhub 伺服器的本機時間**）。立即生效，不必重啟服務或 devhub。

```sh
devhub service restart-at api                   # list（省略操作）：時間清單與下一次重啟時間
devhub service restart-at api add 04:00 13:30   # 加入多個；已存在的忽略（冪等），結果列出 added／ignored
devhub service restart-at api remove 13:30      # 移除；本來就沒有的忽略
devhub service restart-at api set 04:00 16:00   # 整份取代
devhub service restart-at api clear             # 全部清空（停用定時重啟）
```

MCP（`devhub_service`，`op` 與 `times` 只適用於 `restart-at`）：

```json
{"action": "restart-at", "service": "api", "op": "add", "times": ["04:00", "13:30"]}
{"action": "restart-at", "service": "api", "op": "list"}
```

- `--json`／MCP 結果：`restartAt`（目前清單）、`added`、`removed`、`ignored`、`nextRestartAt`（毫秒時間戳；服務沒在執行為 `null`）。格式錯誤（`25:00`、`7pm`）回 exit 1 並說明，設定不變。
- 規則：**只重啟執行中的服務**（停止中的不會被啟動）；服務**被保留（claim）時略過**並記錄，不補跑；**錯過的時間（devhub 沒在跑、電腦睡眠）不補跑**。每次自動重啟與略過都在稽核（actor `system`，動作 `schedule.restart`／`schedule.skip`）與程序服務的 Log。改設定本身也稽核（`service.restart-at`）。完整規則見 [configuration.md](configuration.md#定時重啟)。
- 不必經 `service update`：`restart-at` 只改這個欄位，不需要 `--reveal`，也不會碰到 env 秘密。

## 保留 claim

多個 agent 各在自己的 worktree 工作時，用 claim 避免互相切走同一服務：`devhub restart --here` 預設先保留該 repo 的服務（`--no-claim` 關閉），保留到 TTL（預設 30 分鐘，`--ttl` 可指定，上限 4 小時）或 `devhub release`；持有者可 `devhub claim renew` 延長。被保留的服務，其他 session 不能停止、重啟或切換 worktree（回傳 409，CLI exit 5，說明持有者與到期時間）；同 worktree 的 start 不受影響。session 預設由 actor 與 worktree 推導，可用 `--session` 或 `DEVHUB_SESSION` 指定。資料存在設定檔旁的 `claims.json`，到期自動失效。

**保留原因（必填）**：`--reason "<一句話>"`（MCP `reason`、API `reason`）寫明在做什麼、哪個 PR／分支，例如 `--reason "測 PR #60 的登入流程"`。`claim` 與 `start`／`restart --here` 的自動保留沒帶或只有空白時拒絕（CLI exit 2、API 400，`--no-claim` 不保留就不必帶）；`claim renew` 可省略（沿用原本的），帶了就更新。其他 session 被擋下時的訊息（`api 被 agent:claude-code 保留至 14:30（原因：測 PR #60 的登入流程）`）、`claims`、`status`（JSON 的 `claim.reason`）、唯讀 MCP 與管理介面都會顯示。原因最多 200 字，伺服器會移除控制字元、空白收成一格，超過截斷。升級前就存在、沒有原因的保留照常載入，顯示「未提供原因」。

**等待保留**：加 `--wait-claim <時間>`（格式同 `--ttl`：`90`、`30m`、`2h`；上限 30 分鐘）時，被他人保留不會立刻 exit 5，而是等到持有者 release 或保留到期，取得後繼續原本的動作；逾時仍回 exit 5，訊息寫明等了多久與目前持有者。適用 `claim`、`start`／`stop`／`restart`（含 `--here` 的自動保留）、`project`、`stack`；不加時行為不變。例：`devhub restart api --here --wait-claim 5m`。
- 不是排隊：CLI 每隔數秒（含抖動，並在持有者到期時立刻）重送請求，由伺服器原子判斷誰取得；同時有多個等待者時誰先拿到不保證（要先來先得需另做 FIFO 佇列）。不需要重啟 devhub 伺服器。
- 等待期間不持有任何保留，Ctrl+C 直接結束即可；不要自己寫重試迴圈、也不要搶。非 JSON 模式在 stderr 顯示持有者與到期時間；`--json` 只在結束輸出單一 JSON，並多一個 `waitedMs`（失敗時也有）。
- 這個選項叫 `--wait-claim`，因為 `--wait`／`--no-wait` 已是「等服務就緒」。MCP 對應參數 `waitClaim`，上限 5 分鐘（MCP client 常有呼叫逾時，建議 ≤ 120 秒且小於 client 的逾時；client 取消呼叫（`notifications/cancelled`）或斷線時，等待立即中止，不執行原動作、不留下保留）。

人工解除他人的保留：介面服務列或組合卡片服務 chip 的🔖點兩次，CLI 用 `devhub release <服務> --override --yes`（寫入稽核，標出被解除的持有者）。介面的人工操作不受限，但會先在頁面內確認「此服務被 agent：X 保留至 hh:mm，仍要操作？」，確認後該保留失效並寫入稽核。服務列與組合卡片的服務 chip 顯示書籤圖示與到期倒數，點擊兩次可手動解除（兩處共用同一個解除 API 與兩段式確認）。保留只因到期或解除而結束，和 agent session 是否還在無關。服務列、組合卡片的服務 chip、worktree 切換選單寫剩餘時間；滑過書籤圖示、組合卡片的服務 chip、worktree 切換選單的保留，看到同一份完整說明（持有者、session、分支、原因、保留與到期時刻、解除方式）。

## 工作區鎖定

服務或腳本依賴的 worktree 要鎖起來，清理時才不會被刪。用 `git worktree lock` 存，與 claim 分開、不會過期。

```bash
devhub lock <路徑> --reason "devhub 的前置腳本用這份 kit"   # 或 --here、--worktree <路徑>；--reason 必填
devhub locks                                               # 鎖定清單＋寫死路徑的提醒
devhub unlock <路徑> [--override]
```

MCP 是 `devhub_lock`（`lock`／`unlock`／`list`）。

**解鎖規則**：同一個 session 上的鎖直接解除。別人的鎖（含介面與其他工具上的）先回 exit 5，訊息帶原因、建立者、時間（JSON 的 `lock`）。agent 要依訊息判斷能不能解除（例如原因說的工作已經結束）；**判斷不了就問使用者**。確定要解才加 `--override`（MCP `override: true`），覆寫會寫入稽核。

這不是權限控管：agent 仍可直接下 git 指令。`rm -rf` 與 `git worktree remove -f -f` 擋不住，不要對鎖定的工作區使用。

## DNS 供應商 token（給 agent）

Cloudflare、DuckDNS 的 token 與任何需要使用者機密的設定，**只由使用者本人在管理介面輸入**：agent 不索取、不經手、不讀取，也不要請使用者把 token 貼進對話（會留在對話紀錄與 agent 的環境裡）。

- **位置**：開啟 `https://<代理網域>/devhub/`（沒有代理或已 `proxy-admin off` 時用 `http://127.0.0.1:4999`），頁首右上角「設定」→ 憑證選「Let's Encrypt」→ DNS 供應商 → 該供應商的 token 欄位 →「套用」。欄位旁標示「只在這裡輸入；agent 不會也不應經手」，輸入框只寫不讀，畫面只顯示「已設定／未設定」。
- **缺少或錯誤時**：`devhub tls show`（MCP `devhub_tls show`）會在 token 未設定時附上這段位置說明；`tls test`、`proxy status`／`proxy logs` 與憑證申請失敗的訊息（找不到 token、Cloudflare 401／403、DuckDNS 拒絕）也帶同一段指引。看到時直接轉告使用者，等使用者說已填好，再 `tls test` 確認。
- **`--token-stdin`／`--token-file`／`--clear-token`**：保留給使用者自己在終端機執行的替代方式（例如沒有瀏覽器的環境）。agent **不要代為執行，也不要向使用者要 token**；MCP 刻意不提供。
- **管理 API token（`devhub server token`）是另一回事**：它保護 devhub 自己的管理 API，CLI 專屬；CLI、MCP 自動讀 `admin.token`，agent 同樣不顯示、不轉述其內容。見下節。

## 管理 API token 與代理入口

這一節的 token 是 devhub **管理 API** 的存取 token，與 DNS 供應商 token 無關（後者見上節）。預設都不啟用（行為與過去相同）。多人共用的主機，或不想讓同機其他程序直接呼叫管理 API 時：

```sh
devhub server token on           # 產生 0600 的 admin.token 並啟用 server.requireToken
devhub server token url          # 網頁登入網址（開一次，換成 HttpOnly／SameSite=Strict cookie）
devhub server token regenerate   # 換新 token，舊的與 cookie 立即失效
devhub server token off
devhub server proxy-admin off    # 代理網域的 /devhub/ 回 404，管理介面只用 http://127.0.0.1:4999
```

- **agent 不必設定**：CLI、MCP（同一份 CLI）與 SessionStart hook 自動讀 `admin.token`（`DEVHUB_TOKEN_FILE` 可指定路徑）並帶 `X-Devhub-Token`；沒有 token 時錯誤訊息會說明怎麼取得。自己用 curl 呼叫要帶 `X-Devhub: 1` 與 `X-Devhub-Token`。
- `server token on／off／regenerate` 與 `proxy-admin` 直接改設定檔，伺服器每個請求重讀，立即生效；介面不能啟用 token（會把自己鎖在外面），設定面板可切換 `proxy-admin`。
- 細節與取捨見 [development.md](development.md#管理-api-token選用)。

## AI 建議

預設關閉。擁有者啟用後，devhub 會呼叫本機的 agent CLI（Claude Code、Codex、Antigravity）回答設定問題，回傳說明與建議的服務／組合變更；**只是建議，不會寫入**。

```sh
devhub ai status                                  # 是否啟用、使用的 agent、啟動 devhub 的 agent、偵測到的 CLI 與版本、授權
devhub ai enable [--agent claude|codex|antigravity] --yes   # 顯示授權說明，同意後才啟用；切換到未授權的 agent 也要再同意
devhub ai disable                                 # 關閉（授權保留）
devhub ai revoke [--agent …]                      # 撤銷授權；撤銷使用中的 agent 會一併關閉
devhub ai ask "這個專案要怎麼加進 devhub" --here --yes   # 也可 --service／--stack／--proxy 指定範圍
devhub ai ask "那 port 要改成多少" --history turns.json --yes   # 追問：帶前幾輪 [{"question","answer"}]（- 為 stdin）
```

- **授權**：授權說明列出會在本機執行 agent CLI、它可能讀取專案目錄與系統資訊、會消耗該 agent 的用量、會送出哪些資料。授權存在設定檔的 `server.ai`，可撤銷；說明有實質變更時需重新同意。
- **API 端也擋**：未啟用或該 agent 未授權時，`POST /api/ai/ask` 一律回 403（`aiDisabled`／`aiNotConsented`），不只是隱藏介面；送出還需要 `confirm: true`。
- **送出的內容**：問題、遮蔽過的服務與組合設定（**env 值完全不送**，名稱像秘密的欄位與網址內的帳密遮蔽）、相關專案路徑與 `service suggest` 的候選服務，以及 agent 經唯讀 MCP 查到的服務狀態與 Log 尾端（Log 的常見秘密寫法遮蔽）。
- **agent 的限制**：Claude Code 用 `--print --permission-mode dontAsk`、只允許 Read／Grep／Glob、禁用 Bash 與寫檔工具；Codex 用 `exec --sandbox read-only`。工作目錄只會是相關專案（`--here`／`--worktree` 必須是已知的 worktree），沒有就用空的暫存目錄。CLI 太舊、缺少需要的參數時會列出缺哪些、請你更新；未安裝或未登入也會明說。
- **MCP 只有 devhub 唯讀工具**：agent 只掛 `devhub mcp --read-only`（連回同一個 devhub），其他 MCP 全關，可用它查服務狀態、port 佔用、Log 尾端、遮蔽後的設定、worktree 與 repo 清單，但不能啟停或改設定。Claude Code 用 `--strict-mcp-config --mcp-config`；Codex 用 `--ignore-user-config`（不讀 `config.toml`，所以模型與 provider 用 Codex 預設值）並停用 plugins、apps。Antigravity 用 `--gemini_dir` 指向暫存目錄，裡面的 `mcp_config.json` 只有唯讀 devhub，不載入使用者的 MCP、plugin（包含完整版 devhub）與 hook，登入狀態沿用系統鑰匙圈、不複製憑證；並以 `--mode plan --sandbox` 執行，`--settings` 只允許唯讀 devhub 的 tool，寫檔與執行指令都會被拒。`--gemini_dir` 不在 `agy --help` 裡，偵測時以暫存設定實際執行 `agy mcp list`，只列出暫存設定的 MCP 才可用，否則標成「無法隔離 MCP」、拒絕使用（`aiNoMcpIsolation`）。
- **限流**：一次只跑一個提問、每 10 分鐘最多 10 次、單次逾時 5 分鐘；可取消（CLI 按 Ctrl-C）。管理 API 預設不需 token，啟用 AI 建議時建議 `devhub server token on`。
- **對話模式**：介面的對話面板與 `ask --history`（MCP 的 `history` 參數）把前幾輪問答一起送出；伺服器只留最後 6 輪、每輪回答 2000 字、合計約 8000 字，從最舊的丟起，並遮蔽網址內的帳密與名稱像秘密的 `NAME=值`。對話本身存在瀏覽器的 localStorage（不在伺服器），CLI／MCP 由呼叫端自己保存。服務焦點的提問另附目前狀態（狀態、健康檢查錯誤、佔用者 pid 與程序名稱；Log 不主動附上，agent 需要時自己用唯讀 MCP 查）。
- **套用**：介面以差異預覽呈現每項建議，勾選後按「套用」再確認一次，才經既有 API（`POST`／`PUT /api/services`、`/api/stacks`）寫入並完整驗證；CLI 與 MCP 只回傳建議，由 agent 取得使用者同意後用 `service add／update`、`stack create／update` 套用。
- 稽核記 `ai.settings`、`ai.ask`（agent、範圍與結果，不記問題內容）。


## 稽核

所有改變狀態的操作（啟動、停止、重啟、接管、重新建置、組合與服務的新增修改刪除、代理設定、續期、保留的建立／延長／解除／到期／覆寫）追加到設定檔旁的 `audit.jsonl`（JSON Lines，600）：時間、actor（`ui`／`agent:<名稱>`／`mcp:<client 名稱>`）、來源、動作、對象、worktree、參數摘要、結果與原因、耗時。不記 token，也不記 env 值（服務設定只記改了哪些欄位）；唯讀查詢不記。超過 5000 筆或 30 天輪替，保留一份 `audit.1.jsonl`。

CLI：`devhub audit [--actor ui|agent|mcp|agent:名稱] [--service <key>] [--since <ISO>] [--limit N]`；API：`GET /api/audit?limit&actor&target&since`。介面的活動紀錄面板見 [usage.md](usage.md#活動紀錄)。

## MCP server

`devhub mcp` 是 stdio MCP server：依類別把 CLI 的操作包成 17 個 tool，每個用 `action` 參數區分子操作，供支援 MCP 的 client 直接呼叫。每個 action 只是組出 CLI 參數後呼叫同一份 `src/cli/cli.mjs` 的 `main`（`--json`），所以行為、exit code、claim 規則與 CLI 完全一致，沒有另一套邏輯。CLI 與 MCP 的逐項對照見 [cli-parity.md](cli-parity.md)（測試強制）。

| tool | action | 對應 CLI | 備註 |
|---|---|---|---|
| `devhub_ops` | `start`、`restart`、`stop`、`rebuild` | `start`、`restart`、`stop`、`rebuild` | `services`、`here`、`worktree`、`wait`、`timeout`、`switch`、`keepExisting`、`takeover`、`rebuild`、`force` |
| `devhub_observe` | `status`、`logs`、`env`、`worktrees`、`audit` | 同名 | 唯讀；`logs` 用 `since` 輪詢（沒有 `--follow`） |
| `devhub_claim` | `claim`、`renew`、`release`、`list` | `claim`、`claim renew`、`release`、`claims` | 省略 `action`＝`claim`；`claim` 必填 `reason`（保留原因）；`release` 的 `override` 需 `confirm`；`claim` 的 `waitClaim` 等待他人的保留（上限 5 分鐘） |
| `devhub_worktree_init` | `show`、`suggest`、`set`、`apply` | `worktree-init …` | `repo`、`service`、`all`、`here`／`worktree`、`set`、`json`、`remove`、`overwrite`、`initForce`；`suggest` 加 `all` 一次看所有專案、加 `service` 只推敲單一服務、`set` 加 `all` 一次寫入多個專案（專案層；服務層用 `devhub_service update`） |
| `devhub_project` | `list`、`start`、`restart`、`stop` | `project …` | `name` 為專案或 repo |
| `devhub_repo` | `list`、`add`、`remove` | `repo …` | `add` 的 `path`（預設 cwd）、`name`；`list` 的 `current` 為 null 或 `saved: false` 時先問使用者要不要加入 |
| `devhub_stack` | `list`、`show`、`create`、`update`、`rename`、`delete`、`start`、`restart`、`stop` | `stack …` | `members`、`fromRunning`、`json`；`delete` 需 `confirm` |
| `devhub_service` | `list`、`show`、`add`、`update`、`delete`、`select`、`suggest`、`restart-at`、`containers`、`import-container` | `service …` | `set`、`unset`、`json`；`restart-at` 用 `service`、`op`（`list`／`add`／`remove`／`set`／`clear`）、`times`（可多個 HH:MM）；`show` 一律遮蔽；`delete` 需 `confirm` |
| `devhub_proxy` | `status`、`rebind`、`renew`、`logs` | `proxy …` | `renew` 需 `confirm` |
| `devhub_tls` | `show`、`test`、`apply` | `tls …` | 不處理 DNS token（使用者在介面輸入；`show` 與錯誤訊息附輸入位置）；`apply` 需 `confirm` |
| `devhub_ca` | `path`、`trust` | `ca …` | 唯讀，只印指令 |
| `devhub_machine` | `status`、`start`、`stop` | `machine …` | `stop` 需 `confirm` |
| `devhub_server` | `status`、`start`、`stop`、`restart`、`autostart`、`restore`、`proxy-admin` | `server …` | `restart` 需 `confirm`；不含管理 API `token`（CLI 專屬，與 DNS token 不同） |
| `devhub_config` | `path`、`export` | `config …` | 唯讀 |
| `devhub_plugin` | `check`、`list`、`install`、`update`、`autoupdate` | `plugin …` | `install`、`update` 需 `confirm`；`autoupdate on／off` 只在使用者明說時 |
| `devhub_ai` | `status`、`enable`、`disable`、`revoke`、`ask` | `ai …` | 除 `status` 外都要先啟用並授權；`enable`、`ask` 需 `confirm` |

- 參數寫在各 tool 的 `inputSchema`，tool 說明逐一列出每個 action 的參數與必填；不適用於該 action 的參數會被拒絕。服務寫法與 CLI 相同（key、port、代理路徑、顯示名稱）；`here` 以 MCP server 的 cwd（或參數 `cwd`）找所屬 worktree。Claude Code 啟動 stdio server 時 cwd 是專案目錄；其他 client 若不是，請傳 `cwd`。
- **需要使用者同意的操作**（刪除服務與組合、`proxy renew`、`tls apply`、`machine stop`、`release` 的 `override`、`switch`、`server restart`）：CLI 的 `--yes` 在 MCP 改為必填 `confirm: true`。沒給時不呼叫 CLI，回 `isError`（`needsConfirm: true`、`exitCode: 8`）；**先向使用者說明並取得明確同意再傳**，不要自行補上。
- **Server instructions 與描述**：`initialize` 回傳 `instructions`，一段精簡的「何時用 devhub」（取代自己啟動 dev server、port 被占用、Log、測試網址），沒有 SessionStart hook 的環境（Codex）也能發現 devhub；`devhub_ops`、`devhub_observe` 的第一句同樣說明。唯讀版本只講觀察。
- **刻意不提供**：`devhub agents-hint`（純文字，給使用者貼上，只有 CLI）、寫入 token（`tls apply` 的 token 由使用者在介面輸入、不經 agent；`server token` 維持 CLI 專屬，避免進對話紀錄）、`logs --follow`（MCP 不能串流，改用 `since` 輪詢）、`service show --reveal`（MCP 一律遮蔽）。理由見 [cli-parity.md](cli-parity.md#排除與刻意的差異)。
- **唯讀模式**：`devhub mcp --read-only` 只列出、只接受讀取用的 tool 與 action（`devhub_observe` 的 `status`／`logs`／`worktrees`、`devhub_service` 的 `list`／`show`／`suggest`、`devhub_stack` 的 `list`／`show`，以及 `devhub_project`／`devhub_repo`／`devhub_claim` 的 `list`、`devhub_proxy`／`devhub_server` 的 `status`、`devhub_tls`／`devhub_worktree_init` 的 `show`）；其他 action、舊版 tool 名稱與 `devhub_ai` 不出現在 tools/list 與 schema，呼叫一律拒絕。`devhub_observe env`、`devhub_config export`、`devhub_observe audit` 不提供（會帶出非秘密的 env 值或操作參數）；`logs` 的內容先遮蔽常見的秘密寫法。CLI 內部另帶 `DEVHUB_READ_ONLY=1`，只送 GET。AI 建議掛給 agent 的就是這個模式；一般的 `devhub mcp` 不受影響。
- 標註：`devhub_observe`、`devhub_ca`、`devhub_config` 標 `readOnlyHint`；含停止、刪除、覆寫等操作的 tool 標 `destructiveHint`。
- 結果：`structuredContent` 是 CLI 的 `--json` 輸出加 `exitCode`；CLI 非 0 時 `isError` 為 `true`，內容仍含 `error`、`conflicts`、`claims`（exit 5 時不要搶，回報使用者）、`logTail`。參數不合法同樣回 `isError`，不是協定錯誤。
- actor 是 `mcp:<client 名稱>`（取自 initialize 的 `clientInfo.name`），稽核與介面顯示為「mcp：名稱」。
- **向下相容**：舊版 9 個 tool 名稱與參數照常運作（`devhub_status`、`devhub_env`、`devhub_logs`、`devhub_restart`、`devhub_start`、`devhub_stop`、`devhub_claim`、`devhub_release`、`devhub_claims`），不再列在 `tools/list`（`devhub_claim` 仍是分組 tool，省略 `action` 時行為同舊版）。唯一收緊：用 `switch` 換 worktree 現在需要 `confirm: true`（原本就屬於要先徵得同意的操作）。
- 單一 tool 呼叫上限 40 分鐘（CLI 內部另有 `timeout`）；devhub 沒在執行時回 exit 4。

**註冊**

- Claude Code：plugin 內的 `.mcp.json` 自動註冊（`node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" mcp`），安裝 plugin 後即有，用 `/mcp` 查看。
- Codex（約 0.147.0 起）：plugin 內根目錄的 `mcp.json` 自動註冊（`${PLUGIN_ROOT}`，需搭配根目錄 `plugin.json`）；更舊的版本才需手動：`codex mcp add devhub -- node <plugin 目錄>/bin/devhub.mjs mcp`。
- Antigravity：plugin 內的 `mcp_config.json` 自動註冊（`${PLUGIN_ROOT}`），工具名稱帶 plugin 前綴；用 `agy plugin list` 查看。
- Codex 與 Antigravity 啟動 stdio server 時 cwd 是 plugin 目錄：用 `here` 時請傳 `cwd` 參數。
- 其他 client：在其 MCP 設定加入 command `node`、args `["<plugin 或 clone 目錄>/bin/devhub.mjs", "mcp"]`。
- 沒有 plugin：clone 後 `npm link`，command 用 `devhub`、args `["mcp"]`。

**實作取捨**：server 端自行實作 MCP 的 stdio 協定（initialize、ping、tools/list、tools/call，約 200 行），不引入官方 `@modelcontextprotocol/sdk` 當執行期依賴——它帶 express、hono、zod 等數十個套件，plugin 從 git 安裝時不會執行 `npm install`，CLI 與 plugin 必須維持零依賴可直接執行。官方 SDK 只列為 devDependency，`test/mcp.test.mjs` 用它的 client 實際呼叫每個分組 tool，確認協定相容。

## 為什麼 skill 與 MCP 並存

skill 加 CLI 對所有能執行 shell 的 agent 都有效；MCP 提供結構化的 tool 呼叫與 schema，現在涵蓋與 CLI 相同的功能（排除項目見上）。兩者走同一份 CLI 邏輯。

- **有 MCP 的 client 優先用 MCP**（參數有 schema、錯誤與需同意的操作有結構化回應）；CLI 當備援：client 沒有 MCP、MCP 沒連上，或要做 MCP 刻意不提供的事（`logs --follow`、`--reveal`）。
- **同一個 agent 不要混用 MCP 與 CLI**：兩者的 actor 不同（MCP 是 `mcp:<client>`，CLI 是 `agent`，沒指定名稱時自動標成 `agent:claude-code`、`agent:codex` 等，但 session 仍以 `agent` 推導），claim 的 session 由 actor 與 worktree 推導，所以 MCP 保留的服務，同一個 agent 改用 CLI 操作會被擋（exit 5），反之亦然。非得混用時，在 MCP server 的環境與 CLI 都設同一個 `DEVHUB_SESSION`。
