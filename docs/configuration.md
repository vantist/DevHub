---
title: "設定檔參考"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/configuration.md)

# 設定檔參考

設定檔位置與首次建立見 [getting-started.md](getting-started.md#設定檔位置)。完整範例見 repo 根目錄的 `config/services.example.json`。

目錄：[格式](#格式)・[欄位說明](#欄位說明)・[prestart](#prestart)・[定時重啟](#定時重啟)・[worktree 初始化](#worktree-初始化)・[組合 stacks](#組合-stacks)・[依賴與健康檢查](#依賴與健康檢查)・[容器服務](#容器服務)・[proxy.rules](#proxyrules)・[環境變數](#環境變數)・[設定檔格式版本](#設定檔格式版本)

## 格式

```jsonc
{
  "stackTimeoutSec": 120,              // 組合啟動時，等每個成員 port 就緒的逾時秒數
  "stackConcurrency": 4,               // 選填：組合／專案啟動、重啟、停止同時進行的服務數上限（預設 4；0 或未設＝預設；1＝逐一）
  "server": { "autoStart": false },    // 選填：agent session 開始時自動啟動 devhub（預設 false），見 agents.md；另有 requireToken、adminViaProxy，見下表
  "repos": { "my-app": "~/code/my-app" },  // 選用：repo 清單（名稱 → 主 checkout 路徑），以 git 取得 worktree；agent 呼叫時也會自動探索
  "proxy": {
    "host": "dev.example.com",         // 你的開發網域；空字串＝不啟用代理
    "domains": [],                     // 選填：其他網域（各自持有憑證、只服務宣告該 host 的服務），見 https-proxy.md
    "cfEnvFile": "~/.config/devhub/cf.env",   // 放 CLOUDFLARE_API_TOKEN 的檔案
    "certDir": "~/.config/devhub/certs",      // 憑證與 ACME 帳號金鑰目錄
    "rules": []                        // 特殊規則，見下
  },
  "tls": {                             // 選填；整個區塊省略＝Let's Encrypt + Cloudflare
    "mode": "letsencrypt",             // "letsencrypt"（預設）｜"local-ca"（本機自簽 CA，不需網域與 token）｜"custom"（自備 certFile／keyFile）
    "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key",  // 只有 mode 為 custom 才需要
    "dnsProvider": "cloudflare",       // "cloudflare"（預設）或 "duckdns"
    "duckdnsEnvFile": "~/.config/devhub/duckdns.env",  // duckdns：放 DUCKDNS_TOKEN 的檔案
    "duckdnsSetIp": true,              // duckdns：預設 true（沒寫視為 true）＝測試連線與申請憑證時，A 紀錄不是 127.0.0.1 就由 devhub 設定；只有子網域另作他用才設 false
    "txtResolvers": { "doh": ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"], "udp": ["1.1.1.1", "8.8.8.8"] }  // duckdns：傳播檢查用的解析器（選填，預設如左）
  },
  "services": {
    "myApi": {
      "path": "/myapp-api", "port": 5001, "stripPrefix": true,   // 代理路由
      "role": "後端",                  // 顯示用的角色後綴
      "repo": "my-project",            // repo 名稱（repos 的名稱、自動探索的資料夾名稱，或 Orca 的 displayName）
      "cwd": "src/Api",                // worktree 內的子目錄
      "cmd": "dotnet run --launch-profile Api",   // 以 /bin/sh -c 執行（Windows 為 cmd.exe /d /s /c）
      "env": { "PORT": "5001" }        // 選填，環境變數
    }
  },
  "stacks": { "My App": ["myApi", "myWeb"], "All": ["@My App", "@Other"] }
}
```

## 欄位說明

| 欄位 | 說明 |
|---|---|
| `stackTimeoutSec` | 預設 120。組合啟動與容器就緒等待的逾時秒數 |
| `stackConcurrency` | 選填，正整數，預設 4（未設或 `0`＝預設）。組合與專案「全部啟動／重啟／停止」同時進行的服務數上限，避免一次起太多服務吃滿機器。設 `1` 即回到過去逐一執行的行為。舊設定檔沒有這個欄位照常運作 |
| `server.envPassthrough` | 選用，字串陣列。devhub 預設不把 agent session 的環境變數（`ORCA_*`、`CLAUDE_*`、`*_TOKEN` 等）傳給伺服器、服務與外部指令；列在這裡的名稱例外放行，見 [agents.md](agents.md#環境變數清理) |
| `server.requireToken` | 選用，預設 `false`（行為與過去相同）。`true`＝管理 API 需要 token：CLI／MCP 自動讀 `admin.token` 帶 `X-Devhub-Token`，網頁用 `devhub server token url` 的網址登入換 cookie；用 `devhub server token on\|off\|regenerate\|url` 管理，見 [development.md](development.md#管理-api-token選用) |
| `server.adminViaProxy` | 選用，預設 `true`。`false`＝代理網域的 `/devhub/` 回 404，管理介面只能用 `http://127.0.0.1:4999`；`devhub server proxy-admin on\|off` 或設定面板切換 |
| `server.autoStart` | 選用，預設 `false`。`true`＝Claude Code 的 SessionStart hook 在 devhub 未執行時自動啟動它；可用 `devhub server autostart on\|off` 或介面「設定」切換，見 [agents.md](agents.md#啟動伺服器與自動啟動) |
| `server.restoreOnBoot` | 選用，預設 `false`。`true`＝devhub 伺服器啟動時，恢復沒被主動停止、程序卻已不在的服務（重開機、被系統結束都適用；名稱沿用舊版）；可用 `devhub server restore on\|off` 或介面「設定」切換，見 [usage.md](usage.md#啟動時恢復服務) |
| `repos` | 選用。名稱對應主 checkout 路徑；用 `devhub repo add`／`remove` 或介面「repo 清單」管理，見 [getting-started.md](getting-started.md#repo-清單與-worktree-來源) |
| `containerEngine` | 選用，`podman`（預設）或 `docker`，見 [containers.md](containers.md) |
| `services.<key>` | key 是服務識別名，唯一。有 `path` 與 `port` 才會成為代理路由 |
| `path` | 程序與容器服務可省略。路徑前綴必須以 `/` 開頭。同時比對 `/x` 與 `/x/*`，不分大小寫。不可使用 `/devhub`（保留給管理介面） |
| `port` | 服務實際監聽的 port（1–65535）。只轉送的路由可共用上游 port，其餘服務不可占用同一個 port |
| `stopTimeoutSec` | 停止期限（秒，預設 10，可設 1–300）：SIGTERM 後等整個程序群組結束且 port 釋放，逾時一併 SIGKILL；停止中可按「強制停止」立即 SIGKILL。Windows 的行為見 [windows.md](windows.md#優雅停止的限制) |
| `stripPrefix` | `true`：轉送前剝掉 `path`（純 API 後端用）；`false`：保留前綴（服務本身支援 base path，例如前端 dev server 的 `PUBLIC_URL`）。剝前綴時瀏覽器開沒有結尾斜線的 `path` 會自動 302 補斜線，見 [HTTPS 反向代理](https-proxy.md) |
| `host` | 選填。子網域，`api` 展開成 `api.<proxy.host>`，也可寫完整名稱；只在該主機名稱生效，`path` 可用 `/` 代表全部路徑。憑證要涵蓋子網域，見 [https-proxy.md](https-proxy.md#進階路由)；寫 `proxy.domains` 裡的網域才有自己的憑證並與其他服務隔離 |
| `listen` | 選填，1024–65535。devhub 另在 `127.0.0.1:<listen>` 開一個 HTTPS listener，這個服務只在該 port 生效（不在 443）；同一個 `listen` 的服務共用 listener、依 `path` 分流，可用單獨的 `/` 當 `path`。不能是 devhub 自己的 port；與 `port` 相同時必須設 `upstreamHost: "::1"`。見[額外 listener](https-proxy.md#額外-listener) |
| `upstreamHost` | 選填。代理轉送的本機位址：`127.0.0.1`（預設）、`::1` 或 `localhost`，其他值拒絕；後端只綁 `[::1]` 時設 `"::1"`。見[上游位址](https-proxy.md#上游位址) |
| `rewritePrefix` | 選填。把 `path` 換成這個前綴再轉送（`/a/x` → `/v2/x`）；不可與 `stripPrefix: true` 並用 |
| `requestHeaders`／`responseHeaders` | 選填。`{ "名稱": "值" }`，值為 `null` 表示移除；`responseHeaders` 的值還可以是 `[{ "from": "…", "to": "…" }]`＝子字串替換（例如改 CSP 的一小段）。舊欄位 `rewriteHeaders` 讀入時自動併入 `responseHeaders`，在介面存檔後只留新欄位 |
| `changeOrigin` | 選填。`true`：上游的 `Host` 改為 `127.0.0.1:<port>`（預設保留原 Host） |
| `xForwarded` | 選填。`false`：不送 `X-Forwarded-*`（預設送並覆寫） |
| `timeout` | 選填，秒（1–3600）。上游閒置超過這段時間回 504；沒設就不逾時 |
| `repo` / `cwd` / `cmd` | 啟動方式。服務實際工作目錄 = 所選 worktree 路徑 + `cwd`（不可含 `..`）。沒有 `repo` 或 `cmd` 的列顯示「未設定」 |
| `env` | 選填，額外環境變數（優先於 `envFile`）。devhub 會把 `~/.local/bin` 補進子程序的 `PATH` |
| `envFile` | 選填（程序服務）。`.env` 類檔案，相對於 worktree，見[可重現的執行環境](#可重現的執行環境) |
| `requires` | 選填（程序服務）。工具版本需求，如 `{ "node": ">=22" }`，啟動前檢查，見[可重現的執行環境](#可重現的執行環境) |
| `role` / `label` | `role` 為顯示用後綴（如 `my-project · 後端`）；`label` 整個覆寫顯示名稱 |
| `remote` | 選填。專案不在 Orca 時，用來查 GitLab 名稱的來源，如 `git.example.com/group/project` |
| `prestart` | 啟動前步驟，見下 |
| `restartAt` | 選填（程序、容器、compose）。每天自動重啟的時間清單，如 `["04:00", "13:30"]`（伺服器本機時間、24 小時制），見[定時重啟](#定時重啟) |
| `worktreeInit` | 選填。頂層：專案名稱 → `{ copy, deps, run }`（專案層）；服務內：`{ copy, deps, run }`（服務層，僅程序服務）。新 worktree 第一次啟動服務時複製被 git 忽略的設定檔、處理 `node_modules` 等相依性、執行 `run` 指令，兩層會合併，見 [worktree 初始化](#worktree-初始化) |
| `dependsOn` | 選填。依賴的服務，啟動前必須達到條件，見[依賴與健康檢查](#依賴與健康檢查) |
| `healthcheck` | 選填（程序與容器服務）。就緒與持續健康檢查；不設就只看 port（容器另看映像的 health），見[就緒模型](#就緒模型) |
| `kind` | `process`（預設）、`container`、`compose`、`route`。見[只轉送的路由](https-proxy.md#只轉送的路由) |
| `proxy.host` | 開發網域。留空則不啟用代理，管理介面仍可用 |
| `proxy.domains` | 選填，網域清單。`proxy.host` 以外的額外網域，各自持有憑證（依 SNI 選擇），只服務 `host` 等於該網域的服務；不能是 `proxy.host` 本身、它的子網域或重複的值。沒寫或 `[]`＝與過去相同。見[額外網域](https-proxy.md#額外網域) |
| `proxy.cfEnvFile` | 放 `CLOUDFLARE_API_TOKEN` 的檔案，預設 `~/.config/devhub/cf.env`；token 由使用者在管理介面「設定」輸入（或自己建立檔案），agent 不經手 |
| `proxy.certDir` | 憑證目錄，預設 `~/.config/devhub/certs` |
| `proxy.rules` | 宣告式特殊規則，優先於服務路由，見下 |
| `tls.mode` | 憑證來源：`letsencrypt`（預設，沒寫就是它）、`local-ca`（devhub 產生根 CA 並簽發，見 [https-proxy.md](https-proxy.md#本機-ca不用-lets-encrypt)）或 `custom`。舊設定不用修改 |
| `tls.certFile`、`tls.keyFile` | `custom` 專用：PEM 憑證與未加密私鑰，路徑須在家目錄底下 |
| `tls.dnsProvider` | DNS-01 供應商：`cloudflare`（預設，沒有 `tls` 區塊時也是它）或 `duckdns`。舊設定不用修改 |
| `tls.duckdnsEnvFile` | `duckdns` 專用，放 `DUCKDNS_TOKEN` 的檔案，預設 `~/.config/devhub/duckdns.env` |
| `tls.txtResolvers` | `duckdns` 專用，選填。傳播檢查的解析器：`doh`（DoH 網址，走 proxy）與 `udp`（IP），各自可覆寫，空陣列＝停用 |
| `tls.duckdnsSetIp` | `duckdns` 專用，預設 `true`（沒寫視為 `true`；明確寫 `false` 的保留）。測試連線與申請憑證時，A 紀錄不是 `127.0.0.1` 就由 devhub 設定並等待生效。設成 `false` 後 devhub 不會更新你的 DNS 記錄，要自己到 duckdns.org 設定 |
| `stacks` | 組合：名稱對應成員陣列，成員寫服務 key；`"@組合名"` 引用另一個組合 |

在介面上編輯服務時，儲存前會驗證 key 唯一、path 與 port 不衝突、`cmd` 不可空白、`cwd` 不可含 `..`、組合無循環引用。

## prestart

服務可設定啟動前步驟 `{ "cmd", "cwd", "when", "watch" }`（`cwd`、`watch` 相對於 worktree）：

- `when: "always"`：每次啟動都跑。
- `when: "changed"`：只在沒有上次成功紀錄（含換 worktree）、git HEAD 不同、或 `watch`（資料夾、檔案或含 `*` 的 glob，略過 `node_modules`）有檔案比上次成功時間新時才跑。
- 步驟依序執行，任一步失敗即中止啟動並顯示原因。例如 `npm ci` 搭配 `watch: ["web/package-lock.json"]`。

「重新建置」會強制執行全部 prestart 步驟，見 [usage.md](usage.md#prestart-與重新建置)。

## 定時重啟

某些開發伺服器的授權在開發模式只能維持一天（例如授權每日到期），必須每天重啟。服務設 `restartAt`（HH:MM 清單，選填），devhub 每天在這些時間自動重啟它：

```jsonc
"services": { "api": { "restartAt": ["04:00", "13:30"], … } }
```

- **時間**：`HH:MM`、24 小時制、**伺服器（執行 devhub 的那台機器）的本機時間**；`4:00` 會補成 `04:00`，重複的合併、由早到晚排序；最多 24 個。每天重複，不支援星期或 cron。
- **只重啟執行中的服務**：到點時服務若是停止（或停止中）就什麼都不做，**不會啟動**，也不寫紀錄；被外部程序占用而非 devhub 啟動的 port（「佔用」）同樣不動。
- **沿用手動「重啟」的流程**：停舊起新、同一個 worktree、prestart 規則（`when: changed` 沒變就不重跑）、`dependsOn`、容器預建置，與服務的 busy 鎖（正在處理中就失敗並記錄）。重啟後不等就緒，健康狀態照常由健康檢查顯示。
- **被 agent 保留（claim）的服務：略過**。保留是「別動這個服務」的約定，所以定時重啟略過並記錄（保留者與時間），**不補跑、不重試**，下一個時間點再看。保留最長 4 小時，通常會在下一次前到期。
- **錯過的時間不補跑**：devhub 伺服器當時沒在執行、電腦睡眠或休眠，醒來後不補跑任何錯過的重啟（也不補記錄）；伺服器啟動時以當下為起點。容許的延遲是 2 分鐘：排程點過了 2 分鐘內才被檢查到（例如剛醒來）仍會執行，更久就視為錯過。每 30 秒檢查一次，所以實際重啟時間可能比設定晚最多約 30 秒。
- **紀錄**：每次自動重啟（成功或失敗）與因保留而略過，都寫入[活動紀錄](usage.md#活動紀錄)（actor 為「系統」，動作「定時重啟」「定時重啟略過」，失敗附原因與耗時），程序服務同時在該服務的 Log 補一行（`[devhub] … 定時重啟（04:00）完成`；容器的 Log 來自引擎，只有活動紀錄）。
- **顯示下一次**：服務執行中時，服務列在狀態下方顯示「下次重啟 04:00」（不是今天就加「明天」或日期）；`devhub status`、`devhub service restart-at <服務>` 與 `/api/state` 的 `nextRestartAt`（毫秒時間戳）同樣提供，停止中為 `null`。
- **設定入口**：服務編輯器的「定時重啟」區塊（時間以逗號或空白分隔）；CLI／MCP 用 `devhub service restart-at <服務> add|remove|set|clear|list <HH:MM ...>`（一次可給多個，見 [agents.md](agents.md#定時重啟給-agent)）；也能用 `service update <服務> --set 'restartAt=["04:00"]'`。`restart-at` 只改這一個欄位、不經過整份服務的驗證，立即生效，不必重啟服務或 devhub；一般的服務編輯（含 `restartAt`）同樣立即生效，其餘欄位仍在下次啟動才生效。
- **向下相容**：欄位選填，沒設的服務行為完全不變；設定檔格式版本升為 4（只是新增選填欄位，啟動時自動轉換並備份）。

![服務編輯器的「定時重啟」區塊](restart-at-editor.png)

## worktree 初始化

新 worktree 沒有被 git 忽略的設定檔（`.env`、`appsettings.Development.json`…），也沒有 `node_modules`。設定 `worktreeInit` 後，devhub 在**第一次於某個 worktree 啟動該專案的服務**時（接在 prestart 之前）自動補齊，做過就記錄在 `state.json`、冪等。全部選填：沒設定的專案行為與過去完全相同；主 checkout 本身不處理；不偵測 worktree 建立，也不輪詢。

```jsonc
"worktreeInit": {                       // 頂層；鍵是專案（repo）名稱
  "my-app": {
    "copy": [".env*", "appsettings.*.json", "config/*.local"],   // gitignore 樣式
    "deps": [                                                    // 省略＝自動偵測根目錄與各服務的 cwd
      { "path": "", "mode": "auto" },                            // path 相對於 worktree，空字串＝根目錄
      { "path": "web", "mode": "install" }
    ]
  }
}
```

**專案層與服務層**：有兩個地方可以設定，執行時合併，不必擇一：

| | 專案層 `worktreeInit.<專案>` | 服務層 `services.<key>.worktreeInit` |
|---|---|---|
| 範圍 | 整個專案共用 | 單一程序服務（容器沒有 worktree，不能設） |
| `copy` | gitignore 樣式清單，相對 worktree 根目錄 | gitignore 樣式清單，**相對該服務的 `cwd`**（見下）；以 `/` 開頭＝worktree 根目錄 |
| `run` | 指令清單，在 worktree 根目錄執行 | 指令清單，在服務的 `cwd` 執行（見下方「初始化後執行指令」） |
| `deps` | `[{ path, mode, cmd? }]`，每個目錄一項 | 單一策略 `auto`／`install`／`none`（`none` 與 `off` 同義，存成 `off`），作用在**這個服務 `cwd` 所屬的相依性目錄**（由 `cwd` 往上最近、有 lockfile 或專案檔的目錄，monorepo 的 lockfile 在根目錄也找得到） |

- **服務層 `copy` 的基準是服務的 `cwd`**，語意同 gitignore：不含斜線的樣式（`.env`、`appsettings.*.json`）比對 `cwd` 底下任何層，含斜線的樣式（`config/*.local`）錨定在 `cwd`；以 `/` 開頭的樣式一律是 worktree 根目錄（`/.env`），要複製 `cwd` 以外的檔案（例如 `envFile` 指到上層）就用它。`cwd` 是根目錄時兩者相同。樣式不可含 `..`，所以不會逃出 worktree。`!` 否定前綴照常可用。合併時會轉成以根目錄錨定的樣式（`cwd` 為 `src/api` 的 `.env` → `/src/api/**/.env`），「worktree 初始化」頁的「實際生效」顯示的就是轉換後的結果。
- **合併規則**：`copy` 取專案層、各服務與 `.worktreeinclude` 的聯集；`deps` 以專案層為底（沒設就是自動偵測的根目錄與各服務 `cwd`），服務層的策略**覆蓋**它所屬目錄那一列（保留該列的 `cmd`）；同一目錄有多個服務設定時，以 key 排序最後一個為準。
- **只有服務層也會啟用**：專案層完全沒設、只在某個服務設了 `worktreeInit`，第一次啟動該專案的服務時照樣初始化；兩層都沒設的專案行為與過去完全相同。
- 服務層沒設 `deps` ＝ 沿用專案層。要在介面看出誰覆蓋了誰：「worktree 初始化」頁每個專案會列出各服務的覆蓋與合併後實際生效的結果。

```jsonc
"services": {
  "api": { "repo": "my-app", "cwd": "src/api", "cmd": "dotnet10 run",
           "worktreeInit": { "copy": ["appsettings.Local.json"], "deps": "install" } }   // 服務層：copy 相對 cwd（src/api）
}
```

**設定入口**：頁首的 worktree 初始化按鈕（專案層：檢視、編輯、看合併結果）；服務編輯器的「worktree 初始化」區塊（服務層，兩處都有「帶入建議」）；CLI 專案層用 `worktree-init set`、服務層用 `service update <服務> --set 'worktreeInit={...}'`。

**設定檔複製**（`copy`）：

- 從該專案的**主 checkout** 複製到 worktree。只複製「被 git 忽略、且符合樣式」的檔案：追蹤中或尚未加入 git 的檔案不複製；`node_modules`、`bin`、`obj`、`dist`、`build`、`.next`、`.venv` 等建置輸出與快取一律排除。樣式與 `.gitignore` 同語法（由 git 自己比對），專案根目錄的 `.worktreeinclude`（Claude Code、Codex 的慣例，同樣是 gitignore 語法）也會一併讀取，與 `copy` 合併。
- 目的地已存在**不覆蓋**；路徑不可逃出 worktree（拒絕 `..`、絕對路徑，目的地沿途若有指向 worktree 外的 symlink 也不寫）；來源是 symlink 或超過 10 MB 的檔案略過；一次最多 1000 個。保留檔案權限。
- Log（`[devhub] worktree 初始化：複製 <路徑>`）只記路徑，不記內容。
- 只在「沒有紀錄、樣式（含 `.worktreeinclude`）變了、手動 `apply`」時執行；之後改了主 checkout 的設定檔不會自動同步。

**相依性**（`deps`）：每個目錄一項，`mode` 為 `auto`（預設）、`install` 或 `off`。沒寫 `deps` 時，自動偵測 worktree 根目錄與該專案各服務的 `cwd`，一律 `auto`。

| 管理員 | 偵測依據 | 安裝指令 |
|---|---|---|
| npm | `package.json` ＋ `package-lock.json` | `npm ci --prefer-offline` |
| pnpm | `package.json` ＋ `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| yarn | `package.json` ＋ `yarn.lock` | `yarn install --frozen-lockfile`（yarn 2+ 為 `--immutable`） |
| dotnet、uv、go | `*.sln`／`*.csproj`、`uv.lock`、`go.sum` | `dotnet restore`、`uv sync --frozen`、`go mod download` |

- **node（npm、pnpm、yarn）的 `auto`**：worktree 的 lockfile 與主 checkout 相同，且主 checkout 已安裝（有 `node_modules`）→ 把 `node_modules` 連結到主 checkout 的目錄（毫秒完成、不佔空間）；不同 → 先**移除連結**，再實際安裝。**每次啟動前都檢查**，所以切換分支後 lockfile 變了會自動轉成安裝、變回相同又會轉回連結。絕不在連結狀態下安裝（會改到主 checkout 的 `node_modules`）：安裝前一律先移除連結，並再確認一次。
- 不會動「不是 devhub 建立」的 `node_modules`：worktree 裡已有的真實目錄原樣保留（Log 與結果標為 `kept`）；只有 devhub 自己安裝過的，才會在 lockfile 變成相同時換成連結。
- `install`：一律實際安裝、不連結。有些工具不接受指向 worktree 外的路徑（例如 Next.js／Turbopack），該目錄就設 `install`。`off`：不處理。`cmd` 可覆寫安裝指令（例如 `{ "path": "web", "mode": "install", "cmd": "npm ci" }`）。
- 其他生態系（dotnet、uv、go）`auto` 只在 Log 提示建議的指令（同一份 lockfile 只提示一次），不執行也不連結；`mode: "install"` 才執行（同一份 lockfile 只執行一次）。
- 安裝失敗（含 exit code）會中止這次啟動，Log 保留；修好後再啟動即可重試。`worktreeInit` 手寫有誤時，該專案的服務不會啟動（400，訊息指出是哪個欄位），不會默默略過。
- 限制：連結只比對 lockfile，不檢查主 checkout 的 `node_modules` 是否真的與它的 lockfile 同步（主 checkout 自己忘了 `npm ci` 時，worktree 會連到過期的內容）。

**初始化後執行指令**（`run`）：複製與連結搞不定的本機專用設定，例如被 git 追蹤、但主 checkout 有本機修改並用 `git update-index --skip-worktree` 隱藏的檔案（新 worktree 拿到的是 git 版本），可以寫成指令在初始化時補齊。專案層與服務層都有選填的 `run`：指令字串清單（每筆一行、不含換行）。

```jsonc
"worktreeInit": { "my-app": { "run": ["echo 初始化 $DEVHUB_WORKTREE"] } },        // 專案層：在 worktree 根目錄執行
"services": {
  "web": { "repo": "my-app", "cwd": "src/frontend", "cmd": "npm run dev",
           "worktreeInit": { "run": [
             "cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts",
             "git update-index --skip-worktree next.config.ts"                   // 服務層：在服務 cwd（src/frontend）執行
           ] } }
}
```

- **時機與順序**：在複製設定檔與同步相依性**之後**依序執行；合併規則與 `copy` 一致，**專案層先、服務層後**（服務依 key 排序），同一層照清單順序。相依性失敗時不執行。
- **只跑一次**：每個 worktree 全部指令成功後才記錄在 `state.json`，之後不再執行（改了 `run` 也不會對已初始化的 worktree 重跑）；用 `worktree-init apply --force` 才會重跑，所以指令最好可重複執行。主 checkout 不執行。
- **執行環境**：與 prestart 相同的 shell（POSIX 為 `sh -c`、Windows 為 `cmd.exe /c`，所以 Windows 上要寫 cmd 語法：環境變數用 `%VAR%`）；環境同服務（清理過的環境變數，加上服務的 `env`／`envFile`；`envFile` 尚未補齊時不擋）。額外提供：`DEVHUB_MAIN_CHECKOUT`（主 checkout 路徑）、`DEVHUB_WORKTREE`（worktree 路徑）、`DEVHUB_REPO`（專案名稱）；服務層另有 `DEVHUB_SERVICE`（服務 key）與 `DEVHUB_SERVICE_CWD`（服務 cwd 的絕對路徑）。
- **失敗**：任一指令非 0 結束即中止後面的指令、標示初始化失敗，**服務不啟動**（與 prestart 失敗一致），訊息指出第幾個指令與 exit code，輸出寫進該服務的 Log（`apply` 則寫進 `worktree-init.log`），操作者可在稽核紀錄看到失敗訊息；不留紀錄，下次啟動會重試。單一指令逾時 10 分鐘，逾時終止並視為失敗。
- **與 prestart 的差別**：`run` 是「每個 worktree 一次」的設定補齊（在 `envFile`／`requires` 檢查之前，必填的檔案可以靠它補上）；prestart 是「每次啟動」依 `when` 規則的建置步驟（在 `envFile`／`requires` 之後）。
- **安全**：指令來自你自己的設定檔，信任程度與 prestart 相同，不做沙箱；Log 只印指令與目錄，不印環境變數的值。不要把機密寫進指令。

- **Windows**：用 junction 建立目錄連結，**不需要開發者模式或系統管理員權限**；建立失敗時自動退回實際安裝並記在 Log。

**自動推敲（依服務）**：建議以「已設定的服務」為單位，只看有服務的專案（沒有服務的專案不列），範圍是各服務的 `cwd` 這一層（不遞迴子目錄）加上它宣告的 `envFile`：被 git 忽略、且是 `.env*`、`appsettings*.json`、`*.local`、`*.local.*` 等設定檔樣式的檔案；相依性取由 `cwd` 往上最近的 lockfile 或專案檔目錄。不掃整個 repo，只列路徑、不讀檔案內容。單一服務用 `devhub worktree-init suggest --service <服務>`（或服務編輯器的「帶入建議」，可用尚未儲存的 `cwd`／`envFile`），專案層用 `suggest <專案>`／`--all`。**分層**：只屬於單一服務 `cwd` 的設定檔與相依性目錄，建議寫進該服務的服務層（`serviceProposals`，樣式相對服務 `cwd`，`deps` 為 `auto`）；專案層的 `proposal` 只放跨多個服務共用、或位於服務 `cwd` 之外（`envFile` 指到別處）的項目，可直接 `set`。單一服務的專案，`proposal` 通常是空的。

**讓 agent 協助設定**：`devhub worktree-init suggest --all` 對所有「有服務的專案」產生候選（已有設定的專案會標示，不自動覆蓋），檢視後 `devhub worktree-init set --all --file <建議的 JSON>` 一次寫入，或逐一 `set <專案>`；單一服務 `suggest --service <服務>` 後用 `service update` 寫入服務層；現有的 worktree 用 `devhub worktree-init apply <專案> --worktree <路徑>` 補做（`--force` 重做複製與連結，並重新安裝 devhub 先前安裝過的相依性）。見 [agents.md](agents.md#常用指令)。

## 組合 stacks

`stacks` 的成員可以是服務 key 或 `"@組合名"`（引用另一個組合，可巢狀）。啟動依 `dependsOn` 依賴圖平行進行：沒有依賴或依賴已就緒的成員同時啟動並各自等 port 就緒（逾時為 `stackTimeoutSec`，同時進行數受 `stackConcurrency` 限制）；**成員之間沒有 `dependsOn` 就視為互不相干而同時啟動，不再依成員順序逐一等待**——需要先後請寫 `dependsOn`，或把 `stackConcurrency` 設成 `1` 回到逐一執行（此時依賴順序、其餘依成員順序）。操作方式見 [usage.md](usage.md#組合)。

## 依賴與健康檢查

兩個欄位都是選填，不寫時行為與舊版完全相同。欄位名稱沿用 docker compose（`depends_on` 的 condition、`healthcheck` 的 interval／timeout／retries／start_period），時間一律是秒、欄位以 `Sec` 結尾。

```jsonc
"shopApi": {
  "dependsOn": { "shopDb": "service_healthy" },   // 簡寫 ["shopDb"]＝service_started
  "healthcheck": { "http": "/health" }            // 一行就夠
}
```

**dependsOn**：`["a", "b"]` 或 `{ "a": "service_healthy" }`（也接受 `{ "a": { "condition": "service_healthy" } }`）。

| condition | 意思 |
|---|---|
| `service_started`（預設） | 依賴的 port 已在監聽（容器為執行中） |
| `service_healthy` | 依賴的健康檢查通過；依賴沒設 `healthcheck` 時等同 `service_started`；容器服務看引擎回報的 health（含 `readyCmd`） |

- 組合啟動／重啟時，成員依依賴圖排程：依賴達條件的成員立即開始（不必等同層其他成員），同時進行數不超過 `stackConcurrency`；依賴不在組合內也會自動帶入（比照 compose），停止組合時一併停止（仍屬其他執行中組合的保留）。專案「全部啟動」同理。重啟時，停止階段依反向依賴平行（下游先停），全部停完才進入啟動階段；停止失敗的成員及其相關上下游不啟動，其餘照常重啟。停止組合／專案同樣下游先停、可平行；單一服務停止失敗不中斷其餘。
- 下游啟動前，逐一等依賴達條件（逾時 `stackTimeoutSec`）。失敗時，依賴它（直接或間接）的下游不啟動並標為 `blocked`（附原因），不相關的成員照常完成；整體結果為失敗並列出失敗與被擋下的服務。錯誤指明原因，例如 `web 未啟動：依賴 db 未達 service_healthy，120 秒內未通過（http /health HTTP 503）`；依賴自己先結束則立即失敗。
- 單獨啟動服務時依賴必須已就緒，否則回 409（`devhub` CLI exit 1）並說明該先啟動誰；不會自動替你啟動依賴。
- 儲存時驗證：依賴必須存在、不可依賴自己、不可循環（錯誤訊息含路徑如 `依賴循環：a → b → a`）。手寫設定有循環時，啟動回 400 並顯示同樣訊息。被依賴的服務不能刪除。
- `service_completed_successfully` 尚不支援（devhub 管理的是常駐服務）；錯誤訊息會說明。

**healthcheck**（程序服務）：`http`、`tcp`、`exec` 三擇一。

```jsonc
"healthcheck": { "http": "/health" }                                  // GET 127.0.0.1:<port>/health，200–399 通過
"healthcheck": { "http": { "path": "/ping", "status": [200, 204] } } // 只認指定狀態碼
"healthcheck": { "tcp": true }                                       // 連得上服務 port；也可寫別的 port 數字
"healthcheck": { "exec": "curl -fs localhost:5000/ping", "intervalSec": 10, "retries": 5, "startPeriodSec": 30 }
```

| 欄位 | 預設 | 範圍 | 說明 |
|---|---|---|---|
| `intervalSec` | 5 | 1–3600 | 探測間隔 |
| `timeoutSec` | 3 | 1–60 | 單次探測逾時（exec 逾時會終止指令） |
| `retries` | 3 | 1–20 | 連續失敗幾次才算 unhealthy |
| `startPeriodSec` | 0 | 0–3600 | 啟動寬限：首次通過前，這段時間內的失敗不計次 |

- `exec` 在服務執行的 worktree（加上 `cwd`）以 shell 執行，exit 0 通過。`http`／`tcp` 直接連服務 port，不經 devhub 代理。
- 狀態：`starting`（首次通過前）→ `healthy` → `unhealthy`（連續失敗達 `retries`）；通過一次即回 `healthy`。顯示在服務矩陣狀態欄（滑過 unhealthy 可看最後錯誤）與 `devhub status --json` 的 `health`、`healthError`。沒設 `healthcheck` 的程序服務沒有 `health` 欄位。狀態由背景快照（有人開著介面或呼叫 API 時每 2.5 秒）驅動探測，沒人查詢時不探測；`unhealthy` 只是資訊，**不會自動重啟服務**。
- 容器服務也能設 `healthcheck`（`exec` 在容器內執行，`http`／`tcp` 從主機連已發布的 port）；compose 服務的健康檢查寫在 compose 檔，devhub 讀取引擎回報的結果。見下節與 [containers.md](containers.md)。

![服務編輯器：依賴與健康檢查欄位](service-editor.png)

## 就緒模型

「就緒」只有一種說法：服務狀態為 `running`，且 `health` 不是 `starting`／`unhealthy`。介面、`devhub status --json`（`ready`、`health`、`healthError`）、`dependsOn` 的 `service_healthy` 與組合啟動等待都用同一個判斷；各種來源只是「怎麼得到 health」不同：

| 服務 | 就緒條件（依序） | health 來自 |
|---|---|---|
| 程序 | port 已監聽 → 有 `healthcheck` 就要通過 | `healthcheck`（devhub 探測） |
| 容器（`kind: container`） | 容器執行中 → 映像有 healthcheck 就要 healthy → port 已監聽 → 有 `healthcheck` 就要通過 | 引擎回報，與 devhub 的 `healthcheck` 合併（任一 unhealthy → unhealthy，任一 starting → starting） |
| compose | 全部成員執行中 → 沒有成員 health 在進行或失敗 → port 已監聽 | 引擎回報的成員 health |

欄位對照（向 process-compose 的 `readiness_probe` 與 docker compose 的 `healthcheck` 靠攏）：

| 欄位 | 適用 | 說明 |
|---|---|---|
| `healthcheck` | 程序、容器 | 統一的探測設定（`http`／`tcp`／`exec` 與 interval／timeout／retries／start_period）。程序的 `exec` 在 worktree 執行；容器的 `exec` 在容器內執行（以空白分隔的參數，不經 shell），`http`／`tcp` 從主機連已發布的 `port` |
| `readyCmd` | 容器 | **舊寫法，等同 `healthcheck: { "exec": "<readyCmd>", "timeoutSec": 15 }`**，舊設定不用修改、行為不變；與 `healthcheck` 擇一（兩者都寫會被拒絕）。新設定請用 `healthcheck` |
| 映像的 `HEALTHCHECK` | 容器、compose | 由引擎執行，devhub 讀取結果，不需要設定 |

差別只有一處：舊的 `readyCmd` 沒通過時狀態一直是「啟動中」；統一後與程序服務一致——通過前 `starting`，連續失敗達 `retries`（預設 3 次）變 `unhealthy`（狀態仍是執行中，不會自動重啟），恢復後回 `healthy`。

**不做**：process-compose 把 readiness（能不能收流量）與 liveness（失敗就重啟）分成兩組探測；devhub 只有一組，且 `unhealthy` 不會自動重啟服務。開發環境裡自動重啟常掩蓋問題，需要時用 `devhub restart`。

## 可重現的執行環境

目標是「換一台機器、換一個 worktree、換一個 agent 都能得到同樣的服務環境」。全部選填，不寫就與過去相同；要用時一兩行：

```jsonc
"shopApi": {
  "envFile": [".env", ".env.local"],              // 相對於 worktree；後面的檔覆蓋前面的
  "env": { "PORT": "5601" },                      // 優先於 envFile
  "requires": { "node": ">=22", "dotnet": "10" }  // 啟動前檢查工具版本
}
```

![環境快照](env-repro.png)

**envFile**（程序服務）：字串或清單；一項可寫成 `{ "path": ".env.local", "required": false }`（檔案可以不存在）。路徑相對於 worktree（不是 `cwd`），不可含 `..`。

- 優先序（低 → 高）：devhub 清理過的繼承環境（見 [agents.md](agents.md#環境變數清理)）→ `envFile`（清單中後面的檔優先）→ 設定檔的 `env`。
- 格式：`KEY=VALUE`、`export KEY=VALUE`、`#` 註解、單引號（原樣）與雙引號（支援 `\n` `\t` `\"` `\\`）；未加引號的值遇到空白加 `#` 視為行內註解。**不做變數展開**（`$HOME` 原樣保留）。格式錯誤只回報檔名與行號，不回顯內容。
- 必要的檔案不存在、無法讀取或格式錯誤，服務不啟動（400），訊息指出是哪個檔。
- 容器服務沒有 worktree，沿用 `environment`，不支援 `envFile`。

**requires**（程序服務）：`{ "工具": "版本需求" }`。版本需求寫法：`22`（前綴相符，`22.x.y`）、`22.1`、`>=22`、`>=22.1 <24`、`^22.1`（同 major 且不低於）、`~22.1`（同 minor 且不低於）。工具名稱任意（`node`、`dotnet`、`python`、`go`、`java`…，`nodejs`／`golang` 視為別名）；版本以 `<工具> --version` 取得（python 用 `python3`，go 用 `go version`，java 用 `java -version`），用的是 devhub 啟動時的 `PATH`。

- **不符就不啟動**（400），訊息含需求、目前版本與建議，例如 `需要 node >=22（來源 requires）：目前是 20.1.0；可用：nvm install 22 && nvm use 22、fnm use 22、mise use node@22、asdf install nodejs 22`；偵測到 `mise` 時另建議把 `cmd` 改成 `mise exec node@22 -- <原指令>`。**devhub 不會自動安裝或切換版本。**
- 切換版本後要重啟 devhub，服務才看得到新的 `PATH`（devhub 繼承的是它啟動時的環境）。
- **自動偵測**：沒寫 `requires` 也會讀服務 `cwd` 與 worktree 根目錄的 `mise.toml`／`.mise.toml`（`[tools]`）、`.tool-versions`、`.nvmrc`、`.node-version`、`global.json`（`sdk.version`，以「同 major、不低於」近似其 rollForward 規則），同一工具以先找到者為準（`cwd` 優先）。偵測到的不符**只警告**（寫進該服務 Log 與環境快照），不擋啟動——舊設定從來沒宣告過需求，不能因為 repo 裡有 `.nvmrc` 就突然起不來。`lts/*`、`system` 這類無法比對的寫法會略過。要擋下就明寫 `requires`。

### 版本檢查支援的工具與版本檔

只檢查下列已知工具；自動偵測讀到的其他工具會略過。`requires` 的工具名稱可任意填，不在表內的用 `<工具> --version` 取版本。

| 工具 | 取版本指令 |
|---|---|
| `node`、`dotnet`、`deno`、`bun`、`npm`、`pnpm`、`yarn`、`ruby`、`php` | `<工具> --version` |
| `python` | `python3 --version`，失敗再試 `python --version` |
| `go` | `go version` |
| `java` | `java -version` |
| `rust` | `rustc --version` |

別名：`nodejs` 視為 `node`、`golang` 視為 `go`。

| 自動偵測的版本檔（依序，同工具先找到者為準） | 對應工具與內容 |
|---|---|
| `mise.toml`、`.mise.toml` | `[tools]` 內所有已知工具 |
| `.tool-versions` | asdf 格式，所有已知工具 |
| `.nvmrc`、`.node-version` | `node` |
| `global.json` | `dotnet`（`sdk.version`，同 major 且不低於） |

| 工具 | 不符時的建議切換方式 |
|---|---|
| `node` | `nvm install`、`fnm use` |
| 全部 | `mise use`、`asdf install` |
| `dotnet` | 安裝指定 SDK 並讓 `PATH` 找到 |
| 偵測到 `mise` | 另建議 `mise exec <工具>@<版本> -- <原指令>` |

**環境快照**：看服務「實際會用到的環境」，方便重現與交給 agent。介面服務編輯器的「環境快照」按鈕（依已儲存的設定）、`devhub env <服務>`、MCP 的 `devhub_observe` action `env`（舊名 `devhub_env`） 都是同一份資料（`GET /api/services/:key/env`）：worktree 與 `cwd`、宣告的環境變數與各自來源（`env` 或哪個 envFile）、envFile 是否存在、`requires` 與版本檔偵測到的工具版本是否相符、就緒探測。名稱含 token／secret／password／key／credential／auth 的變數值以 `***` 遮蔽（與 `devhub config export` 同一規則）；設定有問題時列在 `errors` 而不是失敗，方便看出為什麼起不來。程序服務需要 worktree：已選擇、執行中，或用 `--worktree`／`--here` 指定。

**需要完整鎖定工具鏈時**：devhub 只「檢查」版本、不管理工具。要連同編譯器、函式庫、系統套件都鎖定成可重現（同一份宣告在每台機器得到逐位元相同的環境），請用 [devenv](https://devenv.sh/)（Nix）或 mise／asdf 先把環境準備好，再讓 devhub 啟動服務；devhub 不整合 Nix。

## 容器服務

服務多一個 `kind`：`process`（預設，原本的行為）、`container`、`compose`。引擎預設 `podman`，要改用 Docker 在頂層設 `"containerEngine": "docker"`。

```jsonc
{
  "services": {
    "postgres": {
      "kind": "container",
      "container": "some-postgres",        // 既有容器的名稱（只允許 A-Za-z0-9_.-）
      "port": 5432,                        // 選填；有 port 就等它監聽才算就緒
      "healthcheck": { "exec": "pg_isready -h 127.0.0.1 -p 5432" },  // 選填；在容器內執行，成功才算就緒（舊寫法 "readyCmd": "…" 仍可用，見「就緒模型」）
      "stopTimeoutSec": 20,
      "image": "docker.io/library/postgres:16",       // 選填；容器不存在時才用來建立
      "createArgs": ["-p", "5432:5432", "-e", "POSTGRES_PASSWORD=change-me"]  // 選填；只在建立時用，每個參數一項
    },
    "api": {
      "kind": "container",
      "container": "my-api",
      "repo": "my-app",                    // 有 repo 時 build 路徑相對於所選 worktree
      "build": "./api",                    // 由 Containerfile／Dockerfile 建置；最簡寫法，細節見下
      "dependsOn": ["postgres"],           // postgres 就緒才啟動；組合內沒寫 dependsOn 的成員會同時啟動
      "port": 8080                         // 沒寫 ports 時預設 8080:8080
    },
    "billing-mq": {
      "kind": "compose",
      "project": "billing-mq",             // compose 專案名稱（-p）
      "repo": "billing",                   // 選填；有 repo 時 composeFile 相對於所選 worktree，沒有則要絕對路徑
      "composeFile": "deploy/compose.yml",
      "port": 15673
    }
  },
  "stacks": { "Demo API": ["postgres", "api"] }   // api 依 dependsOn 等 postgres 就緒才啟動
}
```

- `path` 與 `port` 都是選填：TCP 服務（資料庫）不設 `path`，只顯示 port；設了 `path` 才會有代理路由。
- 同一個容器名稱或 compose 專案名稱不能被兩個服務使用。
- 行為與限制見 [containers.md](containers.md)。

**由 Containerfile／Dockerfile 建置**（`kind: "container"`，欄位名稱比照 Docker Compose）：

```jsonc
"build": "./api"                                   // context；自動找 Containerfile，再找 Dockerfile
"build": { "context": "./api", "file": "Containerfile.dev", "args": { "NODE_ENV": "development" }, "target": "dev" }
"ports": ["8080:80"], "environment": { "LOG_LEVEL": "debug" }, "volumes": ["data:/var/lib/app", "./seed:/seed"]
```

| 欄位 | 說明 |
|---|---|
| `build` | 字串＝context，或物件 `{context, file, args, target}`。有 `repo` 時路徑相對於所選 worktree（不可含 `..`，切 worktree 就建置該 worktree 的檔案）；沒有 `repo` 時 context 必須是絕對路徑。`file` 相對於 context，不寫就找 `Containerfile` 再找 `Dockerfile` |
| `image` | 選填。有 `build` 時是映像名稱，不寫就自動命名 `devhub/<repo>-<key>:<worktree 資料夾>`（沒有 repo 為 `devhub/<key>:latest`） |
| `ports` | 選填，`主機:容器`。有 `build` 又沒寫 `ports` 時，預設發佈 `port:port` |
| `environment` | 選填，`{名稱: 值}` |
| `volumes` | 選填，`來源:容器路徑[:ro]`；來源可為 volume 名稱、絕對路徑，或有 `build` 時相對於 worktree 的 `./路徑` |

`ports`、`environment`、`volumes` 與 `createArgs` 一樣只在建立容器時使用；沒有 `build` 時也可搭配 `image` 使用（容器不存在才建立）。`createArgs` 仍可放其他 `run` 參數。`compose` 服務不使用 `build`（建置寫在 compose 檔裡）。

## proxy.rules

每條有 `path`（預設完全相同，`prefix: true` 為前綴比對），並擇一指定動作：

- `respond`：直接回應，例如 `{ "path": "/web/env-config.js", "respond": { "status": 200, "headers": { "Content-Type": "application/javascript" }, "body": "window.__env__ = {...};" } }`。
- `redirect`：例如 `{ "path": "/web", "redirect": { "to": "/web/", "status": 302, "keepQuery": true } }`，為前端補斜線。
- `proxy`：轉送到指定 port，可剝掉指定前綴，例如 HMR WebSocket：`{ "path": "/web/ws", "proxy": { "port": 5201, "stripPrefix": "/web" } }`。也接受 `rewritePrefix`、`requestHeaders`、`responseHeaders`、`changeOrigin`、`xForwarded`、`timeout`，意義同服務欄位。

## 引用其他服務的代理網址

程序服務的 `env` 可引用其他服務的 devhub 代理網址。請先儲存被引用的路由。管理介面、CLI 和 MCP 都會在儲存時拒絕不存在或沒有代理路由的服務。

| 寫法 | 結果 |
|---|---|
| `${service:share.origin}` | `https://share.example.dev`，結尾沒有斜線 |
| `${service:share.url}` | origin 接上設定的路徑，整個網域的路徑為 `/` |
| `${service:share.host}` | 主機名稱，HTTPS port 不是 443 時加上 port |

主機名稱取自 `host` 或 `proxy.host`。簡寫 `api` 展開成 `api.<proxy.host>`。使用 `proxy.domains` 的額外網域時，請填完整網域。連接埠取自 `listen` 或主要 HTTPS listener。程序啟動時展開網址，改網址後請重啟使用該網址的程序。只有 `${service:…}` 語法會展開。`$HOME` 和 `envFile` 讀到的值都保留原樣。`service show` 顯示原始和展開值，秘密預設遮蔽。CLI 可用 `--reveal` 查看原值。

**ASP.NET Core**

```json
{
  "env": {
    "Oidc__RedirectUris__0": "${service:share.origin}/Api/v2/ArtifactShares/SignIn",
    "Artifacts__ContentOrigin": "${service:content.origin}",
    "Artifacts__Share__FrontendBaseUrl": "${service:share.origin}/Aico"
  }
}
```

巢狀設定用 `Section__Key`。陣列第一個值用 `Section__Array__0`。若陣列項目是物件，可用 `Section__0__Key`。

**Node 與 `.env`**

先在 `.env` 設單獨執行時的預設值，例如 `CONTENT_ORIGIN=http://localhost:5100`。在 devhub 設 `"envFile": ".env"` 和 `"env": {"CONTENT_ORIGIN": "${service:content.origin}"}`。明確設定的 `env` 值會覆蓋 `.env` 的預設值。程式讀取 `process.env.CONTENT_ORIGIN`。

## 環境變數

優先於設定檔。

| 環境變數 | 預設 | 說明 |
|---|---|---|
| `DEVHUB_PORT` | `4999` | 管理介面 port，只綁 127.0.0.1 |
| `DEVHUB_HTTPS_PORT` / `DEVHUB_HTTP_PORT` | `443` / `80` | 反向代理監聽 port |
| `DEVHUB_PROXY` | 啟用 | 設 `off` 停用反向代理 |
| `DEVHUB_CONFIG` | `~/.config/devhub/services.json` | 設定檔位置 |
| `DEVHUB_CF_ENV` | 設定的 `proxy.cfEnvFile` | cf.env 路徑；也可直接設 `CLOUDFLARE_API_TOKEN` |
| `DEVHUB_CA_DIR` | `~/.config/devhub/ca` | 本機 CA（`local-ca`）的根憑證與私鑰目錄 |
| `DEVHUB_CERT_ROOT` | 設定的 `proxy.certDir` | 憑證目錄 |
| `DEVHUB_DNS_PROVIDER` | 設定的 `tls.dnsProvider` | 覆寫 DNS 供應商 |
| `DEVHUB_DUCKDNS_ENV` / `DUCKDNS_TOKEN` | 設定的 `tls.duckdnsEnvFile` | DuckDNS 的 env 檔路徑；或直接以環境變數提供 token |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` | 無 | 對外連線走公司 proxy，見 [https-proxy.md](https-proxy.md#公司-proxy) |
| `DEVHUB_ACME_ENV` | `production` | 設 `staging` 改用 Let's Encrypt staging（驗證流程用，憑證存 `certs/staging/`，瀏覽器不信任） |
| `DEVHUB_STATE_DIR` | `./.devhub` | 狀態、Log 目錄 |
| `ORCA_CLI_COMMAND` | `orca` | Orca CLI 指令 |
| `DEVHUB_URL` | `http://127.0.0.1:4999` | CLI 連線位址，只接受 127.0.0.1／localhost 的 http，見 [agents.md](agents.md) |
| `DEVHUB_ACTOR` / `DEVHUB_SESSION` | `agent` / 自動推導 | CLI 的操作者與 session 標示，見 [agents.md](agents.md) |

## 設定檔格式版本

`services.json` 與 `state.json` 頂層各有整數 `schemaVersion`（沒有＝0，即 0.4.0 以前的舊格式）；不需要手寫，devhub 自己維護。

- **舊格式自動轉換**：伺服器啟動時發現舊格式，先備份成 `services.json.bak-<時間>`（`state.json` 同理）再轉換並寫回，啟動訊息與 `server.log` 會記下轉換內容；轉換是冪等的。目前的轉換：回應標頭舊欄位 `rewriteHeaders`（含 `proxy.rules[].proxy` 內的）併入 `responseHeaders`，同一標頭兩邊都有時以 `responseHeaders` 為準；容器舊欄位 `readyCmd` 改寫成 `healthcheck: { "exec": "…", "timeoutSec": 15 }`（已有 `healthcheck` 時直接拿掉 `readyCmd`）。行為與轉換前相同。`schemaVersion` 2 新增選填的頂層 `worktreeInit`（狀態檔新增 `worktreeInit` 紀錄），不需要轉換資料；升版是為了讓更舊的 devhub 拒絕寫入、不會默默丟掉這個欄位。`schemaVersion` 3 新增選填的服務層 `services.<key>.worktreeInit`，同樣不需要轉換資料。`schemaVersion` 4 新增選填的服務 `restartAt`（定時重啟），同樣不需要轉換資料。`schemaVersion` 5 在 `worktreeInit`（兩層）新增選填的 `run`，同樣不需要轉換資料。
- **比自己新的格式會被拒絕**：用較新版 devhub 寫過的檔案再用舊版開啟（例如降版）時，伺服器拒絕啟動、不寫入、不備份，訊息說明要先更新 devhub；`devhub server autostart`、`server token` 等會改設定檔的指令同樣拒絕。要降版請還原對應的 `.bak-*` 備份。
- **介面與 API 存檔**會蓋上目前的 `schemaVersion`；磁碟上若是舊格式（被舊版寫回、手動還原）會先備份再寫。
