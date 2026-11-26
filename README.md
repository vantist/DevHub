# devhub

本機 Dev Server 啟動器。在一個網頁上啟停各專案的 frontend／backend、切換服務使用的 git worktree、把多個服務組成一鍵啟動的組合，並內建 HTTPS 反向代理，讓所有服務共用同一個開發網域，以路徑前綴區分。

![devhub](docs/screenshot.png)

## 功能

- **服務矩陣**：每個服務一列，顯示狀態（● 執行中／● 佔用／○ 停止）、port、worktree，可啟動、停止、重啟、看 Log。
- **切換 worktree**：每個服務各自選擇要從哪個 worktree 執行；換 worktree 後按「重啟」即停舊、從新 worktree 以同一 port 啟動。
- **組合（stacks）**：一組服務依順序啟動，等前一個 port 就緒才起下一個；組合可巢狀引用，共用成員只跑一份。
- **內建反向代理加 HTTPS**：同一個程序監聽 443／80，依路徑前綴把請求轉送到各服務，並用 Let's Encrypt 憑證（DNS-01）自動申請與續期。不需要另外裝 Caddy、nginx。
- **prestart**：啟動前自動執行 `npm ci`、build 等步驟，可設成「相關檔案有變動才跑」。
- **介面上編輯**：服務與組合都能在頁面上新增、編輯、刪除，直接寫回設定檔。

只有一個執行期依賴 `acme-client`，其餘皆為 Node 內建模組。

## 需求

| 項目 | 說明 |
|---|---|
| Node.js | 20 以上（開發環境為 Node 26） |
| 作業系統 | macOS、Linux。需要 `lsof`、`ps`、`sh`。Windows 未支援 |
| Orca CLI | 用 `orca worktree list` 與 `orca repo list` 取得各專案的 worktree，需在 `PATH` 中，或以 `ORCA_CLI_COMMAND` 指定。**必要**：沒有 Orca 時管理介面仍能開啟與編輯設定，頁首會顯示無法執行 Orca CLI 的訊息，但沒有 worktree 可選，服務無法啟動（見下方「限制」） |
| glab | 選用。用來向 GitLab 查專案顯示名稱；沒有或查詢失敗時退回 origin 路徑名 |
| 網域與 Cloudflare | 只在需要 HTTPS 代理時才要，見「HTTPS 設定」。不設 `proxy.host` 就不啟用代理，其餘功能照常 |

**macOS 綁定 443／80**：macOS 允許一般使用者綁定「全部介面」的低號 port，但不能只綁 127.0.0.1。devhub 因此監聽全部介面，並在連線層拒絕非本機來源，不需要 sudo。Linux 一般使用者通常不能綁 1024 以下的 port，可改用 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT`，或自行用 `setcap`／port 轉發處理。

## 安裝與啟動

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

- 管理介面：<http://127.0.0.1:4999>（只綁定本機）。
- 設定了 `proxy.host` 且 HTTPS 就緒時，也可從 `https://<your-domain>/devhub/` 進入。
- **備用入口**：443 綁定失敗（被占用、權限不足）或憑證申請失敗時，`http://127.0.0.1:4999` 仍可使用，頁首 Proxy 列會顯示原因並提供「重新綁定」。

## 首次設定

### 設定檔位置

個人設定不放在 repo 內，預設是 `~/.config/devhub/services.json`，可用環境變數 `DEVHUB_CONFIG` 指定其他路徑。

首次啟動時若設定檔不存在，devhub 會把 repo 內的 `services.example.json` 複製過去（目錄 700、檔案 600），並在介面頂端提示。你也可以先自己建立：

```sh
mkdir -p ~/.config/devhub
cp services.example.json ~/.config/devhub/services.json
```

之後所有修改（含介面上的編輯）都寫回這個檔案，以暫存檔加 rename 原子寫入。

### 格式

```jsonc
{
  "stackTimeoutSec": 120,              // 組合啟動時，等每個成員 port 就緒的逾時秒數
  "proxy": {
    "host": "dev.example.com",         // 你的開發網域；空字串＝不啟用代理
    "cfEnvFile": "~/.config/devhub/cf.env",   // 放 CLOUDFLARE_API_TOKEN 的檔案
    "certDir": "~/.config/devhub/certs",      // 憑證與 ACME 帳號金鑰目錄
    "rules": []                        // 特殊規則，見下
  },
  "services": {
    "myApi": {
      "path": "/myapp-api", "port": 5001, "stripPrefix": true,   // 代理路由
      "role": "後端",                  // 顯示用的角色後綴
      "repo": "my-project",            // Orca 的專案名稱（orca repo list 的 displayName）
      "cwd": "src/Api",                // worktree 內的子目錄
      "cmd": "dotnet run --launch-profile Api",   // 以 /bin/sh -c 執行
      "env": { "PORT": "5001" }        // 選填，環境變數
    }
  },
  "stacks": { "My App": ["myApi", "myWeb"], "All": ["@My App", "@Other"] }
}
```

完整範例見 `services.example.json`。

| 欄位 | 說明 |
|---|---|
| `services.<key>` | key 是服務識別名，唯一。有 `path` 與 `port` 才會成為代理路由 |
| `path` | 路徑前綴，必須以 `/` 開頭。同時比對 `/x` 與 `/x/*`，不分大小寫。不可使用 `/devhub`（保留給管理介面） |
| `port` | 服務實際監聽的 port（1–65535），不可與其他服務重複 |
| `stripPrefix` | `true`：轉送前剝掉 `path`（純 API 後端用）；`false`：保留前綴（服務本身支援 base path，例如前端 dev server 的 `PUBLIC_URL`） |
| `rewriteHeaders` | 選填。回應標頭的子字串替換，例如 `{ "Content-Security-Policy": [{ "from": "…", "to": "…" }] }` |
| `repo` / `cwd` / `cmd` | 啟動方式。服務實際工作目錄 = 所選 worktree 路徑 + `cwd`。沒有 `repo` 或 `cmd` 的列顯示「未設定」 |
| `env` | 選填，額外環境變數。devhub 會把 `~/.local/bin` 補進子程序的 `PATH` |
| `role` / `label` | `role` 為顯示用後綴（如 `my-project · 後端`）；`label` 整個覆寫顯示名稱 |
| `remote` | 選填。專案不在 Orca 時，用來查 GitLab 名稱的來源，如 `git.example.com/group/project` |
| `prestart` | 啟動前步驟，見「prestart」 |
| `proxy.host` | 開發網域。留空則不啟用代理，管理介面仍可用 |
| `proxy.cfEnvFile` | 放 `CLOUDFLARE_API_TOKEN` 的檔案，預設 `~/.config/devhub/cf.env` |
| `proxy.certDir` | 憑證目錄，預設 `~/.config/devhub/certs` |
| `proxy.rules` | 宣告式特殊規則，優先於服務路由，見下 |
| `stacks` | 組合：名稱對應成員陣列，成員寫服務 key；`"@組合名"` 引用另一個組合 |

**特殊規則 `proxy.rules`**：每條有 `path`（預設完全相同，`prefix: true` 為前綴比對），並擇一指定動作：

- `respond`：直接回應，例如 `{ "path": "/web/env-config.js", "respond": { "status": 200, "headers": { "Content-Type": "application/javascript" }, "body": "window.__env__ = {...};" } }`。
- `redirect`：例如 `{ "path": "/web", "redirect": { "to": "/web/", "status": 302, "keepQuery": true } }`，為前端補斜線。
- `proxy`：轉送到指定 port，可剝掉指定前綴，例如 HMR WebSocket：`{ "path": "/web/ws", "proxy": { "port": 5201, "stripPrefix": "/web" } }`。

**環境變數**（優先於設定檔）：

| 環境變數 | 預設 | 說明 |
|---|---|---|
| `DEVHUB_PORT` | `4999` | 管理介面 port，只綁 127.0.0.1 |
| `DEVHUB_HTTPS_PORT` / `DEVHUB_HTTP_PORT` | `443` / `80` | 反向代理監聽 port |
| `DEVHUB_PROXY` | 啟用 | 設 `off` 停用反向代理 |
| `DEVHUB_CONFIG` | `~/.config/devhub/services.json` | 設定檔位置 |
| `DEVHUB_CF_ENV` | 設定的 `proxy.cfEnvFile` | cf.env 路徑；也可直接設 `CLOUDFLARE_API_TOKEN` |
| `DEVHUB_CERT_ROOT` | 設定的 `proxy.certDir` | 憑證目錄 |
| `DEVHUB_ACME_ENV` | `production` | 設 `staging` 改用 Let's Encrypt staging（驗證流程用，憑證存 `certs/staging/`，瀏覽器不信任） |
| `DEVHUB_STATE_DIR` | `./.devhub` | 狀態、Log 目錄 |
| `ORCA_CLI_COMMAND` | `orca` | Orca CLI 指令 |

### 從既有反向代理遷移

把每個 `reverse_proxy` 路由改寫成一個 service：

1. 路徑比對 `/foo` 與 `/foo/*` → `path: "/foo"`。
2. 轉送目標 `127.0.0.1:5001` → `port: 5001`。
3. 轉送前有剝前綴（Caddy 的 `uri strip_prefix`、nginx 的 `proxy_pass` 尾端斜線）→ `stripPrefix: true`，否則 `false`。
4. 只回固定內容或轉址的路由 → `proxy.rules` 的 `respond`／`redirect`；只轉送不屬於服務的路徑（如 HMR）→ `proxy` 規則。
5. 回應標頭替換（Caddy 的 `header_down`）→ `rewriteHeaders`。

遷移前後都要確認舊的反向代理程序真的結束，否則 443／80 會被占著（見疑難排解）。

## HTTPS 設定

給沒有任何既有環境的新成員。目前**只支援 Cloudflare DNS-01**：網域的 DNS 必須託管在 Cloudflare。若你的網域不在 Cloudflare，需要自行擴充 `certs.mjs`，或不設 `proxy.host` 而直接用各服務的 `http://localhost:<port>`。

1. **自備網域**：準備一個網域或子網域，例如 `dev.example.com`，DNS 託管在 Cloudflare。
2. **DNS 指到本機**：新增 A 記錄 `dev.example.com` → `127.0.0.1`（關閉 Cloudflare 代理，灰色雲朵）。這樣瀏覽器會連到你自己的機器。
3. **建立 Cloudflare API token**：Cloudflare 後台 → My Profile → API Tokens → Create Token → Create Custom Token，權限：
   - Zone → Zone → Read
   - Zone → DNS → Edit

   Zone Resources 限定該網域所在的 zone。建立後複製 token（只會顯示一次）。
4. **建立 cf.env**：

   ```sh
   mkdir -p ~/.config/devhub
   printf 'CLOUDFLARE_API_TOKEN=<your-token>\n' > ~/.config/devhub/cf.env
   chmod 600 ~/.config/devhub/cf.env
   ```

   格式為單行 `CLOUDFLARE_API_TOKEN=<token>`。檔案請維持 600 權限，且不要放進任何 repo。也可改設環境變數 `CLOUDFLARE_API_TOKEN`。
5. **設定 proxy.host**：在 `services.json` 填 `"proxy": { "host": "dev.example.com", … }`，重啟 devhub。第一次啟動會自動申請憑證，約需數十秒（頁首 Proxy 列顯示進度）。
6. 之後以 `https://dev.example.com/<path>` 存取各服務。

**憑證與續期**：憑證與 ACME 帳號金鑰存於 `certDir`（預設 `~/.config/devhub/certs/`，目錄 700、金鑰 600）。啟動時距到期還超過 30 天就沿用；devhub 執行期間每 12 小時檢查一次，快到期時自動續期並熱更新，不需重啟。頁首 Proxy 列顯示到期日，並提供手動續期（兩段式確認）。Let's Encrypt 對同一網域有速率限制（每週 5 張重複憑證），手動續期請節制。Token 只在申請當下讀取，不記錄、不顯示、不寫入其他檔案。

## 日常使用

- **啟停服務**：在服務列選好 worktree 後按「啟動」；「停止」會結束整個程序群組；「重啟」＝停舊起新。port 被別的程序占用時顯示「佔用」，可按「接管」（先 SIGTERM，10 秒後 SIGKILL）。
- **切換 worktree**：服務列的下拉選單列出該專案的所有 worktree，按「重新整理 worktree」重新抓取。同專案有多個服務時，專案列的下拉一次套用到全部子服務，子服務也可各自覆寫。
- **組合**：組合卡片按「啟動」依序啟動成員（等前一個 port 就緒才起下一個，逾時或程序先結束就停止並顯示原因）。可同時啟動多個組合，共用成員只跑一份；成員正被另一個執行中組合使用且 worktree 不同時，介面會列出衝突讓你選「沿用現有」或「切換」。停止依反序，仍屬其他執行中組合的成員保留。「由執行中服務建立」可把目前跑著的服務存成組合。
- **管理組合與服務**：頁面上可新增、編輯、刪除。儲存前會驗證 key 唯一、path 與 port 不衝突、`cmd` 不可空白、`cwd` 不可含 `..`、組合無循環引用。執行中仍可編輯，變更於下次啟動生效；被組合引用或執行中的服務不能刪除。
- **prestart**：服務可設定啟動前步驟 `{ "cmd", "cwd", "when", "watch" }`（`cwd`、`watch` 相對於 worktree）。`when: "always"` 每次啟動都跑；`when: "changed"` 只在沒有上次成功紀錄（含換 worktree）、git HEAD 不同、或 `watch`（資料夾、檔案或含 `*` 的 glob，略過 `node_modules`）有檔案比上次成功時間新時才跑。步驟依序執行，任一步失敗即中止啟動並顯示原因。例如 `npm ci` 搭配 `watch: ["web/package-lock.json"]`。
- **重新建置**：服務列的「重新建置」強制執行全部 prestart 步驟；服務正在執行時會詢問建置完是否重啟。
- **Log**：子程序輸出寫入 `.devhub/logs/<key>.log`（每次啟動覆寫），頁面「Log」即時串流。因為寫檔而非管線，重啟 devhub 不會讓子程序中斷。Proxy Log 在 `.devhub/proxy.log`，只記路徑，不記 query 與標頭。
- **狀態檔**：`.devhub/state.json` 記錄本工具啟動的 pid、各服務選定的 worktree、執行中的組合與 prestart 紀錄。

## 安全

啟動指令可由網頁設定，等同本機遠端執行，因此所有管理 API 請求都必須通過：

- **只接受本機來源**：管理介面只綁 127.0.0.1；代理端的 `/devhub` 與整個代理都只接受 127.0.0.1 來源的連線。
- **Host 檢查**：只接受 `127.0.0.1:<port>`、`localhost:<port>` 與設定的 `proxy.host`（防 DNS rebinding）。
- **防跨站**：有 `Origin` 時必須與 Host 同源；會改變狀態的請求（POST／PUT／DELETE）必須帶 `X-Devhub: 1` 與 `Content-Type: application/json`，跨站的簡單請求做不到。用 curl 呼叫時請帶這兩個標頭。
- **白名單**：API 只接受設定檔中的服務 key 與 Orca 列出的 worktree 路徑；外部指令皆設 timeout。
- **Token 保護**：Cloudflare token 只在申請憑證時讀取，不會出現在 Log、介面或 API 回應。GitLab 查詢沿用 `glab` 的登入，devhub 不碰 GitLab token。

## 疑難排解

| 症狀 | 處理 |
|---|---|
| 443／80 綁定失敗，Proxy 列顯示「已被占用」 | 先確認占用者：`lsof -nP -iTCP:443 -sTCP:LISTEN`。常見是舊的反向代理（Caddy、nginx）或另一個 devhub。停掉後務必確認程序真的結束（例如 Caddy `stop` 後可能進入 graceful shutdown，仍占著 port 與瀏覽器連線：用 `pgrep -l caddy` 檢查，必要時 `kill` 該 pid），再按「重新綁定」。綁不到時 `http://127.0.0.1:4999` 仍可用 |
| 啟動或接管時 port 被系統程序占用 | devhub 拒絕接管系統程序。典型例子是 macOS 的 `ControlCenter`（AirPlay 接收器）占用 5000：系統設定 → 一般 → AirDrop 與 Handoff → 關閉「AirPlay 接收器」，或改用其他 port |
| 憑證申請失敗 | 看 Proxy 列的錯誤與 Proxy Log。常見原因：找不到 `CLOUDFLARE_API_TOKEN`（檢查 cf.env 路徑與格式）、token 權限不足（需 Zone:Read 與 DNS:Edit，且涵蓋該網域的 zone）、網域不在該 Cloudflare 帳號、Let's Encrypt 速率限制。先用 `DEVHUB_ACME_ENV=staging` 驗證流程，確認可行再改回 production |
| 瀏覽器顯示憑證不受信任 | 確認不是在 `DEVHUB_ACME_ENV=staging` 下；staging 憑證瀏覽器本來就不信任 |
| 頁首顯示「無法執行 Orca CLI」 | Orca 沒裝或不在 `PATH`，或 Orca 沒在執行。修正後按「重新整理 worktree」 |
| 顯示的是路徑名而非 GitLab 專案名 | 正常。`glab` 查不到（沒安裝、沒登入或連不上）會退回 origin 路徑名（逾時 5 秒），修好後按「重新整理 worktree」即更新；結果快取在 `.devhub/gitlab-names.json` |
| 瀏覽器連不到 `dev.example.com` | 確認 DNS 的 A 記錄指到 `127.0.0.1`；部分路由器會擋私有 IP 的回應（DNS rebinding 保護），可在路由器放行該網域，或在 `/etc/hosts` 加一行 `127.0.0.1 dev.example.com` |

## 限制

- 憑證申請只支援 Cloudflare DNS-01。
- worktree 清單只來自 Orca CLI；沒有 Orca 就無法選擇 worktree、無法啟動服務。
- 代理只支援 HTTP/1.1，不做壓縮，沒有 HTTP/2、HTTP/3。
- 需要 `lsof` 與 `ps`（macOS、Linux）。

## 開發

```sh
npm ci
node --test test/    # 執行測試
```

| 檔案 | 說明 |
|---|---|
| `devhub.mjs` | 主程式：HTTP 服務、管理 API、程序管理、組合、Proxy 啟動順序 |
| `index.html` | 管理介面（單檔，無建置步驟） |
| `proxy.mjs` | 內建反向代理：路由比對、HTTP／WebSocket 轉送 |
| `certs.mjs` | Let's Encrypt（DNS-01 / Cloudflare）憑證申請、儲存與續期 |
| `config.mjs` | 設定檔位置與首次建立 |
| `security.mjs` | 管理 API 的 Host／Origin／標頭檢查 |
| `svc.mjs` | 服務編輯驗證、prestart 判斷 |
| `lib.mjs`、`stackstate.mjs` | 組合展開、啟停規劃、GitLab 名稱等純邏輯 |
| `services.example.json` | 設定範例 |
| `test/` | 單元與整合測試（`test/fixtures` 為通用範例路由） |

開機順序是先起代理再起管理 API，所以代理失敗不影響 `127.0.0.1:4999`。個人設定、憑證、`cf.env`、`.devhub/`（狀態、Log、快取）都不在 repo 內或已列入 `.gitignore`。
