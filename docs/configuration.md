[← 回 README](../README.md)｜[文件導覽](README.md)

# 設定檔參考

設定檔位置與首次建立見 [getting-started.md](getting-started.md#設定檔位置)。完整範例見 repo 根目錄的 `services.example.json`。

目錄：[格式](#格式)・[欄位說明](#欄位說明)・[prestart](#prestart)・[組合 stacks](#組合-stacks)・[依賴與健康檢查](#依賴與健康檢查)・[容器服務](#容器服務)・[proxy.rules](#proxyrules)・[環境變數](#環境變數)

## 格式

```jsonc
{
  "stackTimeoutSec": 120,              // 組合啟動時，等每個成員 port 就緒的逾時秒數
  "server": { "autoStart": false },    // 選填：agent session 開始時自動啟動 devhub（預設 false），見 agents.md
  "repos": { "my-app": "~/code/my-app" },  // 選用：沒有 Orca 時，以 git 取得 worktree（名稱 → 主 checkout 路徑）
  "proxy": {
    "host": "dev.example.com",         // 你的開發網域；空字串＝不啟用代理
    "cfEnvFile": "~/.config/devhub/cf.env",   // 放 CLOUDFLARE_API_TOKEN 的檔案
    "certDir": "~/.config/devhub/certs",      // 憑證與 ACME 帳號金鑰目錄
    "rules": []                        // 特殊規則，見下
  },
  "tls": {                             // 選填；整個區塊省略＝Let's Encrypt + Cloudflare
    "mode": "letsencrypt",             // "letsencrypt"（預設）｜"local-ca"（本機自簽 CA，不需網域與 token）｜"custom"（自備 certFile／keyFile）
    "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key",  // 只有 mode 為 custom 才需要
    "dnsProvider": "cloudflare",       // "cloudflare"（預設）或 "duckdns"
    "duckdnsEnvFile": "~/.config/devhub/duckdns.env",  // duckdns：放 DUCKDNS_TOKEN 的檔案
    "duckdnsSetIp": false,             // duckdns：true＝申請前由 devhub 把 A 紀錄設成 127.0.0.1
    "txtResolvers": { "doh": ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"], "udp": ["1.1.1.1", "8.8.8.8"] }  // duckdns：傳播檢查用的解析器（選填，預設如左）
  },
  "services": {
    "myApi": {
      "path": "/myapp-api", "port": 5001, "stripPrefix": true,   // 代理路由
      "role": "後端",                  // 顯示用的角色後綴
      "repo": "my-project",            // Orca 的專案名稱（orca repo list 的 displayName）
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
| `server.envPassthrough` | 選用，字串陣列。devhub 預設不把 agent session 的環境變數（`ORCA_*`、`CLAUDE_*`、`*_TOKEN` 等）傳給伺服器、服務與外部指令；列在這裡的名稱例外放行，見 [agents.md](agents.md#環境變數清理) |
| `server.autoStart` | 選用，預設 `false`。`true`＝Claude Code 的 SessionStart hook 在 devhub 未執行時自動啟動它；可用 `devhub server autostart on\|off` 或介面「設定」切換，見 [agents.md](agents.md#啟動伺服器與自動啟動) |
| `repos` | 選用。名稱對應主 checkout 路徑，見 [getting-started.md](getting-started.md#沒有-orca-時使用-repos) |
| `containerEngine` | 選用，`podman`（預設）或 `docker`，見 [containers.md](containers.md) |
| `services.<key>` | key 是服務識別名，唯一。有 `path` 與 `port` 才會成為代理路由 |
| `path` | 路徑前綴，必須以 `/` 開頭。同時比對 `/x` 與 `/x/*`，不分大小寫。不可使用 `/devhub`（保留給管理介面） |
| `port` | 服務實際監聽的 port（1–65535），不可與其他服務重複 |
| `stopTimeoutSec` | 停止期限（秒，預設 10，可設 1–300）：SIGTERM 後等整個程序群組結束且 port 釋放，逾時一併 SIGKILL；停止中可按「強制停止」立即 SIGKILL。Windows 的行為見 [windows.md](windows.md#優雅停止的限制) |
| `stripPrefix` | `true`：轉送前剝掉 `path`（純 API 後端用）；`false`：保留前綴（服務本身支援 base path，例如前端 dev server 的 `PUBLIC_URL`） |
| `rewriteHeaders` | 選填。回應標頭的子字串替換，例如 `{ "Content-Security-Policy": [{ "from": "…", "to": "…" }] }` |
| `repo` / `cwd` / `cmd` | 啟動方式。服務實際工作目錄 = 所選 worktree 路徑 + `cwd`（不可含 `..`）。沒有 `repo` 或 `cmd` 的列顯示「未設定」 |
| `env` | 選填，額外環境變數。devhub 會把 `~/.local/bin` 補進子程序的 `PATH` |
| `role` / `label` | `role` 為顯示用後綴（如 `my-project · 後端`）；`label` 整個覆寫顯示名稱 |
| `remote` | 選填。專案不在 Orca 時，用來查 GitLab 名稱的來源，如 `git.example.com/group/project` |
| `prestart` | 啟動前步驟，見下 |
| `dependsOn` | 選填。依賴的服務，啟動前必須達到條件，見[依賴與健康檢查](#依賴與健康檢查) |
| `healthcheck` | 選填（程序服務）。持續健康檢查；不設就只看 port，見[依賴與健康檢查](#依賴與健康檢查) |
| `kind` | `process`（預設）、`container`、`compose`，見下 |
| `proxy.host` | 開發網域。留空則不啟用代理，管理介面仍可用 |
| `proxy.cfEnvFile` | 放 `CLOUDFLARE_API_TOKEN` 的檔案，預設 `~/.config/devhub/cf.env` |
| `proxy.certDir` | 憑證目錄，預設 `~/.config/devhub/certs` |
| `proxy.rules` | 宣告式特殊規則，優先於服務路由，見下 |
| `tls.mode` | 憑證來源：`letsencrypt`（預設，沒寫就是它）、`local-ca`（devhub 產生根 CA 並簽發，見 [https-proxy.md](https-proxy.md#本機-ca不用-lets-encrypt)）或 `custom`。舊設定不用修改 |
| `tls.certFile`、`tls.keyFile` | `custom` 專用：PEM 憑證與未加密私鑰，路徑須在家目錄底下 |
| `tls.dnsProvider` | DNS-01 供應商：`cloudflare`（預設，沒有 `tls` 區塊時也是它）或 `duckdns`。舊設定不用修改 |
| `tls.duckdnsEnvFile` | `duckdns` 專用，放 `DUCKDNS_TOKEN` 的檔案，預設 `~/.config/devhub/duckdns.env` |
| `tls.txtResolvers` | `duckdns` 專用，選填。傳播檢查的解析器：`doh`（DoH 網址，走 proxy）與 `udp`（IP），各自可覆寫，空陣列＝停用 |
| `tls.duckdnsSetIp` | `duckdns` 專用，預設 `false`。`true` 時申請憑證前先把 A 紀錄設成 `127.0.0.1` |
| `stacks` | 組合：名稱對應成員陣列，成員寫服務 key；`"@組合名"` 引用另一個組合 |

在介面上編輯服務時，儲存前會驗證 key 唯一、path 與 port 不衝突、`cmd` 不可空白、`cwd` 不可含 `..`、組合無循環引用。

## prestart

服務可設定啟動前步驟 `{ "cmd", "cwd", "when", "watch" }`（`cwd`、`watch` 相對於 worktree）：

- `when: "always"`：每次啟動都跑。
- `when: "changed"`：只在沒有上次成功紀錄（含換 worktree）、git HEAD 不同、或 `watch`（資料夾、檔案或含 `*` 的 glob，略過 `node_modules`）有檔案比上次成功時間新時才跑。
- 步驟依序執行，任一步失敗即中止啟動並顯示原因。例如 `npm ci` 搭配 `watch: ["web/package-lock.json"]`。

「重新建置」會強制執行全部 prestart 步驟，見 [usage.md](usage.md#prestart-與重新建置)。

## 組合 stacks

`stacks` 的成員可以是服務 key 或 `"@組合名"`（引用另一個組合，可巢狀）。啟動依成員順序，等前一個就緒才起下一個，逾時為 `stackTimeoutSec`；成員有 `dependsOn` 時改依依賴圖排序（見下節）。操作方式見 [usage.md](usage.md#組合)。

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

- 組合啟動／重啟時，成員依依賴圖排序（依賴先、其餘保留原順序）；依賴不在組合內也會自動帶入（比照 compose），停止組合時一併停止（仍屬其他執行中組合的保留）。專案「全部啟動」同理。
- 下游啟動前，逐一等依賴達條件（逾時 `stackTimeoutSec`）。失敗時下游不啟動、後續中止，錯誤指明原因，例如 `web 未啟動：依賴 db 未達 service_healthy，120 秒內未通過（http /health HTTP 503）`；依賴自己先結束則立即失敗。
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
- 容器與 compose 服務不能在這裡設 `healthcheck`：健康檢查寫在映像或 compose 檔，devhub 讀取引擎回報的結果，見 [containers.md](containers.md)。

![服務編輯器：依賴與健康檢查欄位](service-editor.png)

## 容器服務

服務多一個 `kind`：`process`（預設，原本的行為）、`container`、`compose`。引擎預設 `podman`，要改用 Docker 在頂層設 `"containerEngine": "docker"`。

```jsonc
{
  "services": {
    "postgres": {
      "kind": "container",
      "container": "some-postgres",        // 既有容器的名稱（只允許 A-Za-z0-9_.-）
      "port": 5432,                        // 選填；有 port 就等它監聽才算就緒
      "readyCmd": "pg_isready -h 127.0.0.1 -p 5432",  // 選填；在容器內執行，成功才算就緒（空白分隔，不經 shell）
      "stopTimeoutSec": 20,
      "image": "docker.io/library/postgres:16",       // 選填；容器不存在時才用來建立
      "createArgs": ["-p", "5432:5432", "-e", "POSTGRES_PASSWORD=change-me"]  // 選填；只在建立時用，每個參數一項
    },
    "billing-mq": {
      "kind": "compose",
      "project": "billing-mq",             // compose 專案名稱（-p）
      "repo": "billing",                   // 選填；有 repo 時 composeFile 相對於所選 worktree，沒有則要絕對路徑
      "composeFile": "deploy/compose.yml",
      "port": 15673
    }
  },
  "stacks": { "Demo API": ["postgres", "demoapi"] }   // 容器照順序先啟動
}
```

- `path` 與 `port` 都是選填：TCP 服務（資料庫）不設 `path`，只顯示 port；設了 `path` 才會有代理路由。
- 同一個容器名稱或 compose 專案名稱不能被兩個服務使用。
- 行為與限制見 [containers.md](containers.md)。

## proxy.rules

每條有 `path`（預設完全相同，`prefix: true` 為前綴比對），並擇一指定動作：

- `respond`：直接回應，例如 `{ "path": "/web/env-config.js", "respond": { "status": 200, "headers": { "Content-Type": "application/javascript" }, "body": "window.__env__ = {...};" } }`。
- `redirect`：例如 `{ "path": "/web", "redirect": { "to": "/web/", "status": 302, "keepQuery": true } }`，為前端補斜線。
- `proxy`：轉送到指定 port，可剝掉指定前綴，例如 HMR WebSocket：`{ "path": "/web/ws", "proxy": { "port": 5201, "stripPrefix": "/web" } }`。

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
