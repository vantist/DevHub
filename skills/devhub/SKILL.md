---
name: devhub
description: 在實作階段需要重啟、啟動、停止本機 dev server 來測試，或查服務狀態與 Log、管理 devhub 的服務與組合時使用（devhub CLI）。
---

# devhub

`devhub` CLI 控制擁有者本機的 dev server 管理工具。測試前用它啟動你所在 worktree 的服務，測完釋放。

## 呼叫 CLI

本文以 `devhub` 代稱 CLI。**從 plugin 叫用時一律用 plugin 自己的那份**，不要用全域 `devhub`：全域的可能是 clone 的 `npm link`，版本與 plugin 不同。依序嘗試，用第一個可行的：

1. Claude Code：`node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"`（`${CLAUDE_PLUGIN_ROOT}` 由 Claude Code 代換，整段加雙引號；Windows 也適用）。
2. 沒有 `${CLAUDE_PLUGIN_ROOT}`（Codex、Antigravity）但知道本檔路徑：`node "<本檔所在目錄>/../../bin/devhub.mjs"`。
3. 都沒有（例如從 clone 手動使用）：全域 `devhub`（`command -v devhub`；Windows 用 `where devhub`）。

CLI 只需 Node（零依賴），不必 `npm install`。devhub 伺服器本身也能從 plugin 目錄啟動（`devhub server start`，見「啟動 devhub 伺服器」），不必 clone。

## MCP 與 CLI

client 有 devhub 的 MCP tool（Claude Code、Codex、Antigravity 的 plugin 都已自動註冊 `devhub`）時**優先用 MCP**，CLI 當備援（沒有 MCP、MCP 沒連上，或要做 MCP 刻意不提供的事：`logs --follow`、`service show --reveal`）。**同一個 agent 不要混用兩者**：actor 不同（`mcp:<client>` 與 `agent`），claim 的 session 也不同，MCP 保留的服務改用 CLI 會被擋（exit 5）；非混用不可時，兩邊設同一個 `DEVHUB_SESSION`。

MCP 依類別分組，用 `action` 區分子操作（參數與必填見各 tool 的說明；對照表見 [docs/cli-parity.md](../../docs/cli-parity.md)）：`devhub_ops`（start／stop／restart／rebuild）、`devhub_observe`（status／logs／env／worktrees／audit）、`devhub_claim`（claim／renew／release／list）、`devhub_project`、`devhub_stack`、`devhub_service`、`devhub_worktree_init`（show／suggest／set／apply）、`devhub_proxy`、`devhub_tls`、`devhub_ca`、`devhub_machine`、`devhub_server`、`devhub_config`、`devhub_plugin`。舊名 `devhub_status`、`devhub_restart` 等仍可呼叫。需要使用者同意的操作（見「先徵得使用者同意」）在 MCP 要傳 `confirm: true`，**先取得使用者明確同意才傳**，缺少時會回錯誤。下文以 CLI 指令說明，MCP 對應 `devhub restart --here` ＝ `devhub_ops` `{action: "restart", here: true}`。注意：Codex、Antigravity 啟動 MCP server 時 cwd 是 plugin 目錄而非專案目錄，用 `here` 時要一併傳 `cwd`（專案或 worktree 路徑），例如 `{action: "restart", here: true, cwd: "<worktree 路徑>"}`。

## 流程

1. 在你的 worktree 目錄（子目錄也可）執行：`devhub restart --here --json`。`--here` 以目前目錄找出所屬 worktree 與其 repo 的全部服務；目錄不屬於 Orca 已登錄的 worktree 時失敗（exit 1，訊息「目前目錄不屬於任何 Orca worktree」），這時改用 `--worktree <路徑>`或回報使用者。
   完成標準：exit 0 且 JSON `ok: true`、每個 step 的 `status` 是 `up`。同一次呼叫已自動保留（claim）這些服務，其他 agent 無法切走。
2. 用 `status --json` 取得 port 與 pid；服務位址以回傳的 `port` 為準。 `ready` 為統一的就緒旗標；有設 `healthcheck`（容器含 `readyCmd`）的服務另有 `health`（starting／healthy／unhealthy）與 `healthError`；服務設了 `dependsOn` 時，依賴沒就緒會回 exit 1 並指出該先啟動哪個依賴（組合／專案啟動會自動排序並等依賴）。
3. 失敗時，輸出內含失敗服務 Log 的最後 50 行（`logTail`）。先讀它，修好再重跑步驟 1；需要更多用 `devhub logs <服務> --tail 200`。起動被擋、說缺工具版本或 envFile 時，用 `devhub env <服務> --here` 看實際環境與建議（devhub 不會自動安裝工具；要裝或切換版本先問使用者）。
4. 測完：`devhub release --here`。完成標準：`devhub claims` 沒有你的保留。

只改單一服務時：`devhub restart <服務> --here`。服務有 prestart 且依賴剛改的檔案時加 `--rebuild`。

## 指定服務

`<服務>` 可寫：key（`demoapi`）、port（`5411` 或 `:5411`，純數字一律視為 port）、代理路徑（`/demoapi`）、顯示名稱（`"Demo API"`）。路徑與名稱不分大小寫；可和 `--here` 合併：`devhub restart 3000 --here`。找不到或對應多個服務時 exit 1 並列出候選，改用 key 重試；容器服務也能用 port 指定。port 不屬於任何已設定服務時只回報，不要自行停止占用的程序。

## 何時重啟

- 改了後端程式、設定、依賴，需要實際跑起來驗證時。熱重載能處理的前端改動不必重啟。
- 要測別人的服務、或只想看狀態時，用 `status`，不要重啟。
- 重啟會中斷擁有者或其他 agent 正在用的服務；只重啟你所在 worktree 的服務，不要重啟其他 worktree 的。

## exit code

| code | 意思 | 你的動作 |
|---|---|---|
| 0 | 成功 | 繼續 |
| 1 | 失敗（啟動後結束、逾時、驗證錯誤、找不到或對應多個服務） | 讀錯誤與 `logTail`，修正後重試 |
| 2 | 用法錯誤 | 對照 `devhub --help` |
| 3 | 衝突：服務正被執行中的組合用在另一個 worktree | 停下，回報使用者；使用者同意切換才加 `--force-switch` |
| 4 | 連不到 devhub | 先詢問使用者要不要啟動；使用者同意（或明說可以）才執行 `devhub server start`，不要自行啟動。使用者已開 autoStart 時 session 開始會自動啟動，仍連不到再回報 |
| 5 | 服務被其他 session 保留（JSON 的 `claims` 列出持有者與到期時間） | 停下，不要搶、不要自寫重試迴圈；需要等就加 `--wait-claim 5m`（MCP：`waitClaim`，上限 5 分鐘），逾時仍 5 再回報使用者 |
| 6 | 管理 API 的 port（預設 4999）被非 devhub 的程序占用（`server` 指令） | 停下，回報使用者與占用者的 pid；不要自行結束該程序 |
| 7 | 無法確認 port 上是不是 devhub（逾時，可能剛啟動或忙碌；`server` 指令） | 稍後重試一次；仍是 7 再回報使用者。不要當成被占用，也不要自行啟動或重啟 |

遇到 3 或 5 就回報，由使用者決定；不要搶、不要重試迴圈、不要對保留中的服務改用 `stop`。`--force-switch` 只在使用者明說時使用，且對 5 無效。

## 啟動 devhub 伺服器

devhub 沒在執行（exit 4，或 session 開始的提示說未執行）時：**先問使用者**，同意才執行 `devhub server start`；使用者已開啟 autoStart（`devhub server status --json` 的 `autoStart` 為 true）時，session 開始會自動啟動，不必再問。

```sh
devhub server start      # 複製到設定目錄的 runtime/ 後背景啟動（不綁 session 與 plugin 目錄；--no-copy 直接從這份目錄執行），等管理 API 可用才回傳；已在執行就回報 sourceRoot／runtimeRoot／version，不重複啟動
devhub server status     # 是否執行、pid、sourceRoot、runtimeRoot、version、uptime；JSON 的 `relation`（newer／same／older／unknown）表示本 CLI 相對執行中伺服器的版本，`updateAvailable` 為 true 才建議 restart（核心相同的更新介面已即時套用，不會要求重啟；`coreVersion`、`apiVersion` 為伺服器的核心與協定版本）。未執行 exit 4
devhub server restart    # 先停再用「這份」CLI 的目錄啟動（plugin 更新後換成新版）；只在使用者要求，或 status 的 `updateAvailable` 為 true 且使用者同意時執行；本 CLI 比執行中舊（`relation: older`）會被拒絕，不要加 `--force-older`，除非使用者明說要降版
devhub server stop       # 只停止 devhub 本身（它管理的服務維持原狀）；只停 server 指令啟動的那份
devhub server autostart [on|off]   # 開關 session 開始時自動啟動（預設 off）；只在使用者明說要改時執行
```

- start 的 JSON：`already`（已在執行）、`pid`、`root`、`version`、`notes`（代理 443／80 綁定失敗的原因；管理 API 仍可用）、`relation`、`hint`（版本關係的提示；`same` 只是資訊、`older` 是警告，皆不代表要重啟）。
- 首次啟動若沒有 `node_modules` 會先 `npm ci --omit=dev`，需要網路且較久；失敗時訊息說明原因，log 在設定目錄的 `server.log`。
- 不要為了「更新版本」自行 `stop`／`restart`：重啟會中斷擁有者正在用的管理介面與代理。

## 指令（依類別）

`devhub <指令> --help` 看子說明；完整對照見 [docs/cli-parity.md](../../docs/cli-parity.md)，細節見 [docs/agents.md](../../docs/agents.md)。

| 類別 | 指令 |
|---|---|
| 服務操作 | `devhub start\|stop\|restart <服務...> [--here\|--worktree <路徑>] [--rebuild] [--takeover] [--no-wait]`；`devhub stop <服務> --force`（強制結束停止中的）；`devhub rebuild <服務> [--restart]` |
| 專案與組合 | `devhub project list\|start\|restart\|stop <專案\|repo>`；`devhub stack list\|show\|create\|update\|rename\|delete\|start\|stop\|restart <名稱>`；衝突時 `--switch` 或 `--keep-existing` |
| 服務設定 | `devhub service list\|show\|add\|update\|delete\|select\|restart-at\|containers\|import-container`；改欄位用 `--set key=value`，整份 JSON 用 `--file` 或 stdin |
| 定時重啟 | 每天自動重啟（例如授權每日到期的開發伺服器），時間 `HH:MM`、伺服器本機時間，一次可給多個：`devhub service restart-at <服務> add 04:00 13:30`、`remove 13:30`、`set 04:00 16:00`、`clear`、`list`（省略操作＝list）；MCP：`devhub_service` `{"action":"restart-at","service":"api","op":"add","times":["04:00","13:30"]}`。立即生效。只重啟執行中的服務、被保留（claim）時略過、錯過的不補跑，結果見 `devhub audit`（`schedule.restart`／`schedule.skip`） |
| worktree 初始化 | `devhub worktree-init suggest --all --json`（依已設定的服務、只看各服務 cwd／envFile 範圍，只列路徑）；單一服務 `suggest --service <服務>` 後用 `service update <服務> --set 'worktreeInit={...}'` 寫入服務層（copy 相對服務 cwd，`/` 開頭＝worktree 根目錄；與專案層合併：copy 聯集、deps 覆蓋）→ 檢視 → `devhub worktree-init set --all --file <json>`；單一專案 `set <專案>`；`show`、`apply <專案> --worktree <路徑> [--force]`。第一次在新 worktree 啟動服務時自動複製被 git 忽略的設定檔、處理 node_modules（lockfile 相同就連結到主 checkout，不同就安裝）；可選 `run`（專案層或服務層的指令清單，每個 worktree 初始化後只跑一次，在 worktree 根目錄／服務 cwd 執行，環境變數 `DEVHUB_MAIN_CHECKOUT`、`DEVHUB_WORKTREE`；失敗則服務不啟動）處理複製不了的本機專用設定，例：被 git 追蹤但主 checkout 用 skip-worktree 隱藏本機修改的 `next.config.ts` → `service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'`；沒設定的專案不受影響，已有設定的專案不要自行覆蓋（`--overwrite` 要使用者同意） |
| 觀察 | `devhub status`、`devhub logs <服務> [--tail N] [--follow]`、`devhub worktrees [--refresh]`、`devhub audit`、`devhub env <服務>`（環境快照：cwd、環境變數、工具版本，敏感值遮蔽） |
| 保留 | `devhub claim`、`devhub claim renew`、`devhub release`、`devhub claims` |
| 代理與憑證 | `devhub proxy status\|rebind\|renew\|logs`、`devhub tls show\|test\|apply`、`devhub ca path\|trust` |
| 容器引擎 | `devhub machine status\|start\|stop` |
| devhub 本身 | `devhub server ...`（見上節）、`devhub config path\|export`、`devhub mcp`（stdio MCP server，plugin 已自動註冊，見上節與 docs/agents.md）、`devhub plugin check\|autoupdate [on\|off]`（plugin 版本檢查與自動更新；`autoupdate on` 會改使用者的 Claude Code `settings.json`，只在使用者明說時執行） |

- `--json` 在成功與失敗時都輸出單一 JSON；失敗為 `{"ok":false,"error":...}`。
- 被外部程序占用的服務（`external: true`）需要 `--takeover` 才會停止或接管；系統程序占用一律不可操作。
- 容器服務（`kind` 為 `container`／`compose`）沒有 pid 與 worktree，`--here` 不適用；明確指定名稱。
- `service update` 只給 `--set` 時以目前設定合併；給 JSON 時整份取代（先 `service show <key> --reveal --json` 取 `conf`）。`service show` 預設把 env 值遮成 `***`，存檔會拒絕 `***`；不要把含 `***` 的內容存回，也不要把 `--reveal` 的輸出貼給使用者或寫進文件。
- 管理 API 若啟用了 token（`devhub server token on`），CLI 與 MCP 會自動讀 token 檔；token 檔內容不要印出或轉述。

## 先徵得使用者同意

下列操作影響擁有者的環境或有外部成本；沒有使用者明確同意，不執行，也不要自行補 `--yes`（MCP 為 `confirm: true`）。沒有 `--yes` 時 CLI 一律拒絕（exit 8），MCP 缺 `confirm` 同樣回錯誤。

| 操作 | 為什麼 |
|---|---|
| `proxy renew --yes` | 向 Let's Encrypt 申請憑證，有次數限制 |
| `service delete`、`stack delete`（`--yes`） | 從設定檔移除，無法還原 |
| `machine stop --yes` | 停掉 machine 內所有容器（指令會先列出受影響的容器，把清單給使用者看） |
| `tls apply --yes`（TLS 設定；含 `--clear-token`、`--reissue`） | 改寫代理設定，可能重新申請憑證 |
| `release <服務> --override --yes` | 解除別人的保留，擁有者或其他 agent 的工作可能被切走 |
| `--switch`、`--force-switch`、`server restart` | 切換組合正在用的 worktree、重啟擁有者的伺服器 |

## 需要 DNS token 時（Cloudflare、DuckDNS）

token 只由使用者本人在管理介面輸入：**不索取、不經手、不要請使用者貼進對話**，也不代為執行 `tls … --token-stdin`／`--token-file`（那是使用者自己在終端機用的替代方式）。缺少或錯誤時（`tls show` 顯示未設定、`tls test`／`proxy status` 的訊息、憑證申請失敗），把訊息裡的指引轉告使用者：

> 請開啟 `https://<代理網域>/devhub/`（沒有代理用 `http://127.0.0.1:4999`），右上角「設定」→ 憑證選「Let's Encrypt」→ DNS 供應商 → token 欄位，填好按「套用」。token 不要貼給我。

使用者說填好後再 `tls test` 確認。`devhub server token`（管理 API token）是另一回事，CLI 專屬、不顯示內容。

## 身分

呼叫會標示為 `agent:<名稱>`（`--actor` 或 `DEVHUB_ACTOR`，預設 `agent`），出現在介面與稽核紀錄。session 由 actor 與 worktree 自動推導；同一個 worktree 的重複呼叫屬於同一個 session。

## 不可碰

- 不讀取、顯示、複製任何 token 或金鑰；輸出裡出現時一併遮蔽。`config export` 已遮蔽秘密，其中手寫在 `cmd` 的秘密不會被偵測，轉貼前自行檢查。
- 不直接編輯 `~/.config/devhub/` 的設定檔；改設定一律透過 `devhub service`／`stack`／`tls` 指令。
