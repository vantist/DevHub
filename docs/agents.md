[← 回 README](../README.md)｜[文件導覽](README.md)

# 給 agent 使用

Claude Code、Codex 等 agent 在實作階段要重啟伺服器測試時，直接呼叫 `devhub` CLI，不必請人去介面操作。CLI 只是管理 API 的薄 client（零依賴，只連本機），所有驗證與衝突保護都在伺服器。

目錄：[安裝成 agent plugin](#安裝成-agent-plugin)・[啟動伺服器與自動啟動](#啟動伺服器與自動啟動)・[安裝 CLI 與 skill（不用 plugin）](#安裝-cli-與-skill不用-plugin)・[常用指令](#常用指令)・[需要使用者同意的操作](#需要使用者同意的操作)・[指定服務](#指定服務)・[exit code](#exit-code)・[保留 claim](#保留-claim)・[稽核](#稽核)・[為什麼不是 MCP](#為什麼不是-mcp)

## 安裝成 agent plugin

推薦方式：以 repo 安裝，skill 與 CLI 一起到位，不必 `npm link`。repo 在 GitHub，公開可讀。

| | Claude Code | Codex | agy（Antigravity） |
|---|---|---|---|
| 安裝 | `claude plugin marketplace add https://github.com/vantist/DevHub.git`<br>`claude plugin install devhub@devhub` | `codex plugin marketplace add https://github.com/vantist/DevHub.git`<br>`codex plugin add devhub@devhub` | `git clone https://github.com/vantist/DevHub.git <目錄>`<br>`agy plugin install <目錄>` |
| 更新 | `claude plugin marketplace update devhub`<br>`claude plugin update devhub@devhub` | `codex plugin marketplace upgrade devhub`<br>`codex plugin add devhub@devhub`（重新安裝以套用新版） | `git -C <目錄> pull`<br>`agy plugin install <目錄>` |
| 移除 | `claude plugin uninstall devhub@devhub`<br>`claude plugin marketplace remove devhub` | `codex plugin remove devhub@devhub`<br>`codex plugin marketplace remove devhub` | `agy plugin uninstall devhub` |

- 也可用 SSH URL（`git@github.com:vantist/DevHub.git`）。Claude Code 的 `owner/repo` 簡寫一律指 github.com，必須給完整 URL。
- Claude Code 也可在 session 內用 `/plugin marketplace add <URL>`、`/plugin install devhub@devhub`。
- agy 的文件只列出 GitHub URL 與本機目錄兩種安裝來源，所以自架 GitLab 用「clone 後安裝本機目錄」。
- 安裝後 agent 自動看得到 `devhub` skill；Claude Code 另有 `/devhub:restart`、`/devhub:status`、`/devhub:logs`、`/devhub:start`、`/devhub:stop` 指令與 SessionStart 提示（預設只提示 devhub 有沒有在執行，不會啟動任何東西；開啟 autoStart 才會啟動，見下節）；agy 會把指令轉成 skill。
- plugin 內含 CLI（`bin/devhub.mjs`，零依賴，只需 Node），從 plugin 叫用時一律用 plugin 自己的那份：Claude Code 的指令與 skill 執行 `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"`；沒有該變數的 Codex、agy 用 skill 所在目錄的 `../../bin/devhub.mjs`；只有從 clone 手動使用才用全域 `devhub`。
- 各平台的設定檔：`.claude-plugin/`（Claude Code）、`.codex-plugin/` 與 `.agents/plugins/`（Codex）、`.antigravity-plugin/`（agy）。skill 與指令只有一份（`skills/`、`commands/`），三者共用；版本以 `package.json` 為準，測試會檢查各設定檔版本一致。

## 啟動伺服器與自動啟動

plugin 目錄含完整的伺服器程式，安裝後不必 clone 就能啟動：

```sh
devhub server start      # 複製到 ~/.config/devhub/runtime/ 後背景啟動；沒有 node_modules 時在複本內 npm ci --omit=dev
devhub server status     # pid、sourceRoot、runtimeRoot、version、uptime；本 CLI 或來源比執行中新時提示 restart
devhub server restart    # plugin 更新後必須執行：重建複本並換成新版
devhub server stop       # 只停 devhub 本身，它管理的服務維持執行
```

伺服器**不會綁在 agent session 上**：session 結束或關閉後它繼續執行，要停用 `devhub server stop`。它也不直接從 plugin 目錄執行，而是從設定目錄的 `runtime/<version>-<短雜湊>/` 複本執行（macOS／Linux 為 `~/.config/devhub/runtime`，Windows 為 `%APPDATA%\devhub\runtime`），plugin 更新或舊版目錄被清掉都不影響執行中的伺服器。**plugin 更新後要執行 `devhub server restart`** 才會換成新版。指令細節、單一實例規則與檔案位置見 [getting-started.md](getting-started.md#用-server-指令管理)。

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
- 只有 Claude Code 有 SessionStart hook。Codex、agy 目前沒有對應的 plugin hook 機制，**只能手動啟動**（`devhub server start`）；skill 仍會要求 agent 在 devhub 沒在執行時先詢問使用者，不要自行啟動（autoStart 已開啟的 Claude Code session 除外）。
- 多個 agent 同時開 session 也只會跑一份（單一實例）。plugin 更新後，執行中的仍是舊版複本：`devhub server status` 與 SessionStart 提示會告知來源已更新，執行 `devhub server restart` 換新。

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
devhub restart --here            # 在 worktree 目錄內：重啟該 repo 全部服務（後端先），等 port 就緒
devhub restart api --here        # 只重啟指定服務（--worktree <路徑> 可指定其他 worktree）
devhub restart 5411              # 服務也可用 port（5411 或 :5411）、代理路徑（/demoapi）、顯示名稱（"Demo API"）指定
devhub start|stop <服務...>      # --takeover 接管被外部程序占用的 port
devhub stop <服務> --force       # 強制結束「正在停止中」的服務（等同介面的強制停止）
devhub rebuild api --restart     # 強制 prestart；--rebuild 可加在 start／restart
```

**專案與組合**

```sh
devhub project list                                  # 專案列（介面上的專案分組）
devhub project start|restart|stop <專案|repo>        # 整批操作；--worktree <路徑> 或 --here 指定 worktree
devhub stack list|show|start|stop|restart <名稱>
devhub stack create <名稱> --members a,b,@其他組合    # 或 --from-running（把執行中的服務存成組合）、--file <路徑>
devhub stack update <名稱> --members a,b    devhub stack rename <舊名> <新名>    devhub stack delete <名稱> --yes
```

組合或專案要換成不同 worktree 而與執行中的組合衝突時，預設 exit 3；`--switch` 切換，`--keep-existing` 沿用現有。

**服務設定**

```sh
devhub service list|show <服務>                      # show：狀態與完整設定
devhub service add --set key=foo --set path=/foo --set port=3000 --set cwd=. --set cmd="npm run dev"
devhub service update <服務> --set env.PORT=3000      # 只給 --set：以目前設定為底合併；給 --file／stdin 的 JSON：整份取代
devhub service delete <服務> --yes
devhub service select <服務> --worktree <路徑>        # 只改選擇，不啟停
devhub service containers                            # 引擎上的全部容器
devhub service import-container <容器名稱> [--key <key>] [--set key=value ...]
```

`--set` 可重複，欄位可用 `a.b` 指到巢狀；值能解析成 JSON 就用 JSON，否則是文字；`env.*` 一律文字。驗證與介面相同。

**觀察**

```sh
devhub status [服務|組合]        # 狀態、port、worktree、pid、執行時間、是否外部佔用
devhub logs api --tail 100       # 預設 --tail 50；另有 --since <ISO>、--follow
devhub worktrees [--repo <名稱>] [--refresh]         # --refresh 略過快取立即重新取得
devhub audit                     # 見下方「稽核」
```

Log 沒有 CLI「清除」：介面的「清除」只清空畫面，不動 Log 檔。

**保留（claim）**

```sh
devhub claim --here / devhub release --here / devhub claims        # 見下方「保留 claim」
devhub release <服務> --override --yes               # 人工解除他人的保留（寫入稽核）
```

**代理與憑證**

```sh
devhub proxy status|rebind|logs [--tail N] [--follow]
devhub proxy renew --yes         # 向 Let's Encrypt 申請憑證，有次數限制
devhub tls show                  # 設定與 token「已設定／未設定」，不含 token 內容
devhub tls test [--set key=value ...]
devhub tls apply --yes [--set host=... --set dnsProvider=...] [--token-stdin | --token-file <路徑> | --clear-token] [--reissue]
```

可用 `--set` 的欄位：`host`、`dnsProvider`、`cfEnvFile`、`duckdnsEnvFile`、`certDir`、`duckdnsSetIp`、`txtResolvers`（JSON）。token 只能經 `--token-stdin`（stdin）或 `--token-file`（檔案）寫入，**不接受命令列參數**（會進 shell 歷史與程序清單），也不會輸出；`--clear-token` 清除目前供應商的 token。主機名稱或供應商變更會重新申請憑證，必須另加 `--reissue`，否則 exit 8。

**容器引擎**

```sh
devhub machine status            # Podman machine 與執行中的容器
devhub machine start
devhub machine stop --yes        # 停掉 machine 內所有容器；先列出受影響的容器
```

**devhub 本身**

```sh
devhub server start|stop|restart|status|autostart [on|off]   # 見上節
devhub config path               # 設定檔位置
devhub config export             # 目前設定；名稱含 token／secret／password／key／credential／auth 的值遮成 ***
```

`config export` 偵測不到手寫在 `cmd` 字串裡的秘密，轉貼前自行檢查。

### 需要使用者同意的操作

下列操作沒有使用者明確同意不執行；CLI 沒有 `--yes` 一律拒絕並說明原因（exit 8，互動終端機則詢問）：`proxy renew`、`service delete`、`stack delete`、`machine stop`、`tls apply`（寫入 token、重新申請憑證）、`release --override`。

`--here` 以目前目錄（含子目錄）對應 Orca 的 repo 與 worktree。`--wait`（預設開啟）等到 port 監聽或失敗才回傳，`--no-wait` 不等，`--timeout <秒>` 設逾時（預設 120）。`--takeover` 才會動外部程序占用的 port。失敗時印出該服務 Log 最後 50 行。

所有指令支援 `--json`（成功與失敗都輸出單一 JSON）：

```sh
$ devhub restart --here --json
{"project":"acme-shop","ok":true,"state":"done","steps":[{"service":"shopApi","action":"restart","status":"up"},{"service":"shopWeb","action":"restart","status":"up"}],"claim":{"session":"s-5ec06e534b","expiresAt":1795679055152,"services":["shopApi","shopWeb"]}}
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
| 5 | 服務被其他 session 保留；`--force-switch` 不能覆寫 |
| 6 | `devhub server`：管理 API 的 port 被非 devhub 的程序占用（不會停止那個程序）；只有 `/api/server` 明確回應且不是 devhub 才會回 6 |
| 7 | `devhub server`：無法確認 port 上是不是 devhub（請求在約 3 秒內一直逾時或失敗，可能剛啟動或忙碌）；不是「被占用」，稍後重試即可，`start`／`stop` 不會動任何程序 |
| 8 | 需要確認：破壞性或對外操作缺 `--yes`，或會重新申請憑證而缺 `--reissue` |

`devhub server status` 在 devhub 未執行時回 exit 4（JSON 的 `running` 為 `false`）。

同 worktree 的重啟即使服務屬於執行中的組合也會直接進行；只有要換成不同 worktree 才算衝突。

## 保留 claim

多個 agent 各在自己的 worktree 工作時，用 claim 避免互相切走同一服務：`devhub restart --here` 預設先保留該 repo 的服務（`--no-claim` 關閉），保留到 TTL（預設 30 分鐘，`--ttl` 可指定，上限 4 小時）或 `devhub release`；持有者可 `devhub claim renew` 延長。被保留的服務，其他 session 不能停止、重啟或切換 worktree（回傳 409，CLI exit 5，說明持有者與到期時間）；同 worktree 的 start 不受影響。session 預設由 actor 與 worktree 推導，可用 `--session` 或 `DEVHUB_SESSION` 指定。資料存在設定檔旁的 `claims.json`，到期自動失效。

人工解除他人的保留：介面服務列的🔒點兩次，CLI 用 `devhub release <服務> --override --yes`（寫入稽核，標出被解除的持有者）。介面的人工操作不受限，但會先在頁面內確認「此服務被 agent：X 保留至 hh:mm，仍要操作？」，確認後該保留失效並寫入稽核。服務列顯示鎖頭圖示與到期倒數，點擊兩次可手動解除。

## 稽核

所有改變狀態的操作（啟動、停止、重啟、接管、重新建置、組合與服務的新增修改刪除、代理設定、續期、保留的建立／延長／解除／到期／覆寫）追加到設定檔旁的 `audit.jsonl`（JSON Lines，600）：時間、actor（`ui`／`agent:<名稱>`）、來源、動作、對象、worktree、參數摘要、結果與原因、耗時。不記 token，也不記 env 值（服務設定只記改了哪些欄位）；唯讀查詢不記。超過 5000 筆或 30 天輪替，保留一份 `audit.1.jsonl`。

CLI：`devhub audit [--actor ui|agent|agent:名稱] [--service <key>] [--since <ISO>] [--limit N]`；API：`GET /api/audit?limit&actor&target&since`。介面的活動紀錄面板見 [usage.md](usage.md#活動紀錄)。

## 為什麼不是 MCP

所有 agent 都能執行 shell，skill 加 CLI 不必在每個 agent 個別註冊 MCP server；plugin 也因此只需打包 skill、指令與 CLI，不含 MCP。之後若要 MCP，可以把 CLI 包成 stdio MCP server（每個指令對應一個 tool，直接呼叫 `cli.mjs` 的 `main`），目前不實作。
