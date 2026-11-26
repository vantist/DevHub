# devhub

本機 Dev Server 啟動器。在一個網頁上啟停各專案的 frontend／backend、切換服務使用的 git worktree、把多個服務組成一鍵啟動的組合，並內建 HTTPS 反向代理，讓所有服務共用同一個開發網域，以路徑前綴區分。

![devhub](docs/screenshot.png)

**介紹首頁**：[`site/index.html`](site/index.html)（單一靜態頁，無外部資源；共用設計 tokens 在 [`ui/tokens.css`](ui/tokens.css)，設計規則見 [`design-system/devhub/MASTER.md`](design-system/devhub/MASTER.md)）。

- **本機預覽**：直接用瀏覽器開啟 `site/index.html`，或 `python3 -m http.server -d site 8000` 後開 <http://127.0.0.1:8000>。
- **線上首頁**：<https://devhub.vantist.dev>（Cloudflare Workers 靜態資產，Worker 名稱 `devhub`，公開、無 Access）。
- **更新首頁**：先 `npx wrangler login`（只需一次），再 `npm run deploy:site`。腳本把 `site/` 展開（含 symlink 的 `ui/`）到暫存目錄，確認無 symlink、`preview/`、`package.json`、`*.mjs`、`design-system`、`test`、敏感資訊後，用暫存的 wrangler 設定部署（自訂網域 `devhub.vantist.dev`，`workers_dev` 關閉）；加 `-- --dry-run` 只檢查並列出檔案。**不要在 repo 根目錄放 `wrangler.jsonc` 或執行 `wrangler deploy`／`wrangler pages`**，否則整個 repo 會被當資產上傳。
- **GitLab Pages 未啟用**：自架 GitLab 不支援 Cloudflare Git 連動，因此改用上述 wrangler 上傳。

## 功能

- **服務矩陣**：每個服務一列，顯示狀態（● 執行中／● 佔用／○ 停止）、port、worktree，可啟動、停止、重啟、看 Log；同一專案的服務收在專案列底下（點 ▾ 或專案列的空白處即可收合／展開，記在瀏覽器 localStorage；點到下拉、按鈕或正在選取文字時不切換），可一次套用 worktree 或全部啟停；專案列的按鈕隨子服務狀態切換（全部啟動／啟動其餘（n）／已全部執行加全部重啟），畫面上 acme-shop 為全部執行、billing 為部分執行。
- **Podman／Docker 容器**：既有容器與 compose 專案和程序服務同列、可放進組合依序啟動（例如資料庫排在 API 前面），podman machine 沒開會自動啟動，頁首可啟停 machine；見「Podman / Docker 容器」。
- **切換 worktree**：每個服務各自選擇要從哪個 worktree 執行；換 worktree 後按「重啟」即停舊、從新 worktree 以同一 port 啟動。
- **組合（stacks）**：一組服務依順序啟動，等前一個 port 就緒才起下一個；組合可巢狀引用，共用成員只跑一份。卡片按鈕隨成員狀態切換（啟動／啟動其餘／全部重啟），結果以摘要提示。
- **內建反向代理加 HTTPS**：同一個程序監聽 443／80，依路徑前綴把請求轉送到各服務，並用 Let's Encrypt 憑證（DNS-01）自動申請與續期。不需要另外裝 Caddy、nginx。
- **prestart**：啟動前自動執行 `npm ci`、build 等步驟，可設成「相關檔案有變動才跑」。
- **停止可控**：停止有期限（`stopTimeoutSec`，預設 10 秒），停止中顯示倒數，可按「強制停止」立即結束。
- **Log 停靠**：Log 停靠在頁面下方，不遮住列表，被點擊的那一列保持可見並標示。
- **介面上編輯**：服務與組合都能在頁面上新增、編輯、刪除，直接寫回設定檔。

只有一個執行期依賴 `acme-client`，其餘皆為 Node 內建模組。

## 需求

| 項目 | 說明 |
|---|---|
| Node.js | 20 以上（開發環境為 Node 26）。要經公司 proxy 對外連線（`HTTPS_PROXY`）需 **Node 24.5 以上（或 22.21 以上）**，見「公司 proxy」 |
| 作業系統 | macOS、Linux（需要 `lsof`、`ps`、`sh`）；Windows 10／11 原生執行（不需 WSL，見「Windows」） |
| Orca CLI | 優先用 `orca worktree list` 與 `orca repo list` 取得各專案的 worktree，需在 `PATH` 中，或以 `ORCA_CLI_COMMAND` 指定。**選用**：沒有 Orca 時改用設定檔的 `repos` 以 `git worktree list` 取得（見「沒有 Orca 時：repos」）；兩者都沒有時管理介面仍能開啟與編輯設定，頁首會說明沒有 worktree 來源，服務無法啟動 |
| glab | 選用。用來向 GitLab 查專案顯示名稱；沒有或查詢失敗時退回 origin 路徑名 |
| 網域與 DNS 供應商 | 只在需要 HTTPS 代理時才要：自備網域託管在 Cloudflare（見「HTTPS 設定」），或沒有網域時用免費的 DuckDNS（見「使用 DuckDNS」）。不設 `proxy.host` 就不啟用代理，其餘功能照常 |

**macOS 綁定 443／80**：macOS 允許一般使用者綁定「全部介面」的低號 port，但不能只綁 127.0.0.1。devhub 因此監聽全部介面，並在連線層拒絕非本機來源，不需要 sudo。

**Linux 綁定 443／80**：一般使用者通常不能綁 1024 以下的 port。擇一處理：`sudo setcap cap_net_bind_service=+ep $(which node)`（只授權這個 node），或 `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`（系統全域放寬，重開機後失效，要永久請寫進 `/etc/sysctl.d/`）；也可改用 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT`。綁定失敗時，介面的 Proxy 膠囊與 `devhub proxy status` 都會顯示這兩個做法。

## 安裝與啟動

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

- 管理介面：<http://127.0.0.1:4999>（只綁定本機）。
- 設定了 `proxy.host` 且 HTTPS 就緒時，也可從 `https://<your-domain>/devhub/` 進入。
- **備用入口**：443 綁定失敗（被占用、權限不足）或憑證申請失敗時，`http://127.0.0.1:4999` 仍可使用，頁首的 Proxy 膠囊會轉為「Proxy 異常」，點開看原因並可「重新綁定」。

## Windows

devhub 可在 Windows 10／11 原生執行，不需要 WSL。

> 目前在真實 Windows 上的驗證尚未完成：Windows 分支以 mock 測試（解析輸出、指令參數、路徑），行為細節請先小範圍試用並回報。逐步驗收與回報格式見 [docs/windows-acceptance.md](docs/windows-acceptance.md)。

**需求**

- Node.js 20 以上（與其他平台相同；經公司 proxy 連線需 24.5 以上，見「公司 proxy」）。
- Git（`git` 要在 `PATH`；用 `repos` 取得 worktree 與讀取 remote 都靠它）。
- 選用：[Podman Desktop](https://podman-desktop.io/)（容器服務用；`podman machine` 走 WSL 後端，需先啟用 WSL2）。用 Docker 則設 `"containerEngine": "docker"`。
- 選用：Orca。沒有就用 `repos`（見下）。

**安裝與啟動**（PowerShell 或 cmd 皆可）

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
npm link        # 選用：安裝 devhub 指令（會產生 devhub.cmd，從 cmd／PowerShell 直接輸入 devhub）
```

開啟 `http://127.0.0.1:4999`。服務的 `cmd` 以 `cmd.exe /d /s /c` 執行，請寫成 cmd 語法（例如 `npm run dev`、`set PORT=3000 && node server.js`）。

**設定檔位置**：`%APPDATA%\devhub\services.json`；憑證、稽核紀錄、claims、token 檔都在同一個目錄，可用 `DEVHUB_CONFIG` 覆寫。這個目錄與 token 檔會以 `icacls` 限制為只有目前使用者可讀；若失敗只顯示警告，不會中斷，請自行確認權限。路徑比對（worktree、`--here`）不分大小寫與磁碟代號大小寫。

**沒有 Orca 時：repos**：在設定檔加入各專案的主 checkout，devhub 用 `git worktree list --porcelain` 取得所有 worktree：

```jsonc
{
  "repos": {
    "my-app": "C:\\Users\\me\\code\\my-app",
    "my-api": "C:\\Users\\me\\code\\my-api"
  }
}
```

名稱就是服務的 `repo` 欄位。有 Orca 時以 Orca 為準，`repos` 只補 Orca 沒有的專案；頁首會說明目前使用哪一種來源。新增 worktree 請用 `git worktree add`，30 秒內自動出現，或按「重新整理 worktree」。

**443／80 與防火牆**：Windows 一般使用者可以綁定 443／80，不需要系統管理員。devhub 在 Windows 只綁 `127.0.0.1`（不對區網開放），所以通常不會跳防火牆提示；若仍跳出，選「取消」或只允許私人網路皆可，因為沒有對外監聽。

**IIS／HTTP.sys 占用 443／80**：Windows 上常見的占用者是 `System`（PID 4，HTTP.sys）、`svchost` 與 IIS 的 `w3wp`。Proxy 膠囊會明確顯示原因與解法，devhub 不會自動停止 IIS，也不會接管這些系統程序。處理方式擇一：

1. 以系統管理員停止 IIS：`net stop w3svc`（要永久停用，到「服務」把 World Wide Web Publishing Service 改為手動或停用）。
2. 把 IIS 網站的繫結改到其他 port。
3. 用 `netsh http show servicestate` 與 `netsh http show urlacl` 查是誰註冊了該 port，再決定怎麼處理。

也可以改用 `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT` 避開。

**優雅停止的限制**：Windows 沒有 SIGTERM。devhub 停止服務時先對根程序執行 `taskkill /PID <pid> /T`（不加 `/F`，連子程序一起）；這只對有視窗的程式有效，**對沒有視窗的主控台程式（絕大多數 Node、.NET 服務）無法送達，也不會觸發它們的 Ctrl+C／SIGINT 清理流程**。devhub 偵測到優雅停止送不到時，會略過 `stopTimeoutSec` 的等待，直接 `taskkill /PID <pid> /T /F` 強制結束程序樹。因此：需要在結束前存檔、關閉連線的服務，在 Windows 上沒有可靠的優雅停止（不使用 `GenerateConsoleCtrlEvent`，因為服務與 devhub 不共用主控台）；「強制停止」按鈕則一律是 `/T /F`。容器的 `stop -t` 由引擎處理，不受影響。

**已知差異**：服務程序沒有獨立的程序群組，devhub 記錄根程序 pid 並以程序樹處理；若服務自行脫離程序樹（例如 `start` 另開視窗），停止時只能靠 port 監聽者補殺。`stopTimeoutSec` 在 Windows 只對「優雅停止成功送達」的情況有意義。

## 首次設定

### 設定檔位置

個人設定不放在 repo 內，預設是 `~/.config/devhub/services.json`（Windows 為 `%APPDATA%\devhub\services.json`），可用環境變數 `DEVHUB_CONFIG` 指定其他路徑。憑證、稽核紀錄、claims 與 token 檔都放在同一個目錄（`certs/`、`audit.jsonl`、`claims.json`、`cf.env`）。

首次啟動時若設定檔不存在，devhub 會把 repo 內的 `services.example.json` 複製過去（目錄 700、檔案 600；Windows 以 `icacls` 限制只有目前使用者可讀），並在介面頂端提示。你也可以先自己建立：

```sh
mkdir -p ~/.config/devhub
cp services.example.json ~/.config/devhub/services.json
```

之後所有修改（含介面上的編輯）都寫回這個檔案，以暫存檔加 rename 原子寫入。

### 格式

```jsonc
{
  "stackTimeoutSec": 120,              // 組合啟動時，等每個成員 port 就緒的逾時秒數
  "repos": { "my-app": "~/code/my-app" },  // 選用：沒有 Orca 時，以 git 取得 worktree（名稱 → 主 checkout 路徑）
  "proxy": {
    "host": "dev.example.com",         // 你的開發網域；空字串＝不啟用代理
    "cfEnvFile": "~/.config/devhub/cf.env",   // 放 CLOUDFLARE_API_TOKEN 的檔案
    "certDir": "~/.config/devhub/certs",      // 憑證與 ACME 帳號金鑰目錄
    "rules": []                        // 特殊規則，見下
  },
  "tls": {                             // 選填；整個區塊省略＝Cloudflare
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
| `stopTimeoutSec` | 停止期限（秒，預設 10）：SIGTERM 後等整個程序群組結束且 port 釋放，逾時一併 SIGKILL；停止中可按「強制停止」立即 SIGKILL |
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
| `tls.dnsProvider` | DNS-01 供應商：`cloudflare`（預設，沒有 `tls` 區塊時也是它）或 `duckdns`。舊設定不用修改 |
| `tls.duckdnsEnvFile` | `duckdns` 專用，放 `DUCKDNS_TOKEN` 的檔案，預設 `~/.config/devhub/duckdns.env` |
| `tls.txtResolvers` | `duckdns` 專用，選填。傳播檢查的解析器：`doh`（DoH 網址，走 proxy）與 `udp`（IP），各自可覆寫，空陣列＝停用 |
| `tls.duckdnsSetIp` | `duckdns` 專用，預設 `false`。`true` 時申請憑證前先把 A 紀錄設成 `127.0.0.1` |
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
| `DEVHUB_DNS_PROVIDER` | 設定的 `tls.dnsProvider` | 覆寫 DNS 供應商 |
| `DEVHUB_DUCKDNS_ENV` / `DUCKDNS_TOKEN` | 設定的 `tls.duckdnsEnvFile` | DuckDNS 的 env 檔路徑；或直接以環境變數提供 token |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` | 無 | 對外連線（Let's Encrypt、Cloudflare、DuckDNS）走公司 proxy，大小寫皆可；本機位址一律直連。見「公司 proxy」 |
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

給沒有任何既有環境的新成員。憑證以 DNS-01 驗證，目前支援兩個 DNS 供應商：**Cloudflare**（你有自己的網域，DNS 託管在 Cloudflare）與 **DuckDNS**（沒有網域，用免費的 `<name>.duckdns.org`，見下一章）。本章是 Cloudflare 的流程；其他供應商的網域，只能不設 `proxy.host`，直接用各服務的 `http://localhost:<port>`。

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
7. 若瀏覽器打不開（網域解析到 127.0.0.1 被 DNS rebinding 防護擋下），在 `/etc/hosts` 加一行 `127.0.0.1 dev.example.com`，見疑難排解。

**憑證與續期**：憑證與 ACME 帳號金鑰存於 `certDir`（預設 `~/.config/devhub/certs/`，目錄 700、金鑰 600）。啟動時距到期還超過 30 天就沿用；devhub 執行期間每 12 小時檢查一次，快到期時自動續期並熱更新，不需重啟。頁首 Proxy 列顯示到期日，並提供手動續期（兩段式確認）。Let's Encrypt 對同一網域有速率限制（每週 5 張重複憑證），手動續期請節制。Token 只在申請當下讀取，不記錄、不顯示、不寫入其他檔案。

## 使用 DuckDNS（免費網域）

沒有自己的網域時，可用 [DuckDNS](https://www.duckdns.org) 的免費子網域，例如 `<name>.duckdns.org`，名稱可自訂。

**不需要外網連入**：DuckDNS 的 A 紀錄指到 `127.0.0.1`，瀏覽器只會連到你自己的機器；只需要本機能**連出**到 `duckdns.org` 與 Let's Encrypt。拿到憑證後 90 天內可離線使用，但續期（到期前 30 天起，每 12 小時檢查）時需要能連出。

1. **註冊並建立子網域**：到 <https://www.duckdns.org> 以 GitHub、Google 等帳號登入，在 domains 欄位輸入想要的名稱（如 `<name>`），按 add domain。
2. **把 IP 設成 127.0.0.1**：在該網域列的 current ip 填 `127.0.0.1`，按 update ip。也可以跳過這步，改在設定中開 `"duckdnsSetIp": true`，由 devhub 在申請憑證前自動設定。
3. **取得 token 並建立 env 檔**：token 在 DuckDNS 首頁上方。

   ```sh
   mkdir -p ~/.config/devhub
   printf 'DUCKDNS_TOKEN=<your-token>\n' > ~/.config/devhub/duckdns.env
   chmod 600 ~/.config/devhub/duckdns.env
   ```

   檔案不要放進任何 repo。也可改設環境變數 `DUCKDNS_TOKEN`（優先於檔案）。
4. **設定 `tls.dnsProvider`**：在 `services.json`：

   ```json
   "proxy": { "host": "<name>.duckdns.org", "rules": [] },
   "tls": { "dnsProvider": "duckdns" }
   ```

   `proxy.host` 必須是單層的 `<name>.duckdns.org`，否則 Proxy 膠囊的 popover 會顯示原因。`tls.duckdnsEnvFile` 可改 env 檔位置，`tls.duckdnsSetIp` 見上。
5. **首次啟動**：`node devhub.mjs`。devhub 會設定 DuckDNS 的 TXT 紀錄，等公開 DNS（1.1.1.1、8.8.8.8）查得到才通知 Let's Encrypt 驗證，通常數十秒；最多等約 3 分鐘，逾時會在 Proxy 列顯示錯誤。完成後以 `https://<name>.duckdns.org/<path>` 存取。若打不開，見疑難排解的 `/etc/hosts`。

**限制與安全**：DuckDNS 一個網域只能有一筆 TXT 紀錄，所以同一個網域不要同時有兩個 devhub 在申請憑證。token 只在申請與續期時讀取，Log、介面、錯誤訊息與請求網址（Proxy Log 內的記錄）一律以 `token=***` 遮蔽。

## 代理與憑證設定面板

頁首右側的「設定」圖示按鈕開啟面板，不用手改 `services.json` 就能調整 `proxy.host`、`tls.dnsProvider`、各供應商的 env 檔路徑、token、`tls.txtResolvers`、`tls.duckdnsSetIp` 與憑證目錄。

![設定面板](docs/tls-panel.png)

- **token 只寫不讀**：輸入框留空＝不變更；畫面只顯示「已設定／未設定」與檔案路徑，API 回應、錯誤訊息與 Log 都不含 token。「清除 token」會在套用時移除該 env 檔中的那一行。寫入為原子寫入（暫存檔 → rename），檔案 600、所在目錄 700，檔案內其他變數與註解原樣保留。同名環境變數（`CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`）仍優先於檔案，面板會標示。
- **測試連線**（不申請憑證）：Cloudflare 檢查 zone 存在且能讀取 DNS 紀錄（zone 回傳權限資訊時一併確認 DNS 編輯權限，否則註明無法在不寫入下確認）；DuckDNS 沒有唯讀 API，改以 `clear=true` 清除該子網域的 TXT 紀錄（平時為空，A 紀錄不動）來驗證 token 與子網域；另檢查主機名稱是否解析到 `127.0.0.1`，不是的話提示在 `/etc/hosts` 加 `127.0.0.1 <host>`。結果顯示在面板內。
- **套用**：先寫 token，再寫 `services.json`（原子寫入）。**只有主機名稱或 DNS 供應商變更才會重新申請憑證**，且需在頁面內二次確認（伺服器端也強制要求），因為 Let's Encrypt 有申請次數限制；主機名稱變更時若該主機已有仍有效的憑證則直接沿用，只換供應商則強制重新申請以驗證新供應商。成功後熱更新憑證，不用重啟；主機名稱變更後請改開新網址（面板會顯示，需解析到 `127.0.0.1`）。其他欄位變更不申請憑證，憑證目錄變更會把現有憑證與 ACME 帳號金鑰搬到新目錄。
- **失敗回滾**：憑證申請或寫檔任一步失敗，env 檔還原、不寫設定檔，舊憑證與舊設定繼續運作，面板顯示原因。
- **安全**：新 API（`/api/tls*`）沿用 Host／Origin／`X-Devhub` 檢查。路徑欄位只接受家目錄底下的路徑，拒絕 `..`、相對路徑與家目錄本身；env 檔不可直接放在家目錄（所在目錄會被設為 700）。被環境變數（`DEVHUB_CF_ENV`、`DEVHUB_DUCKDNS_ENV`、`DEVHUB_CERT_ROOT`、`DEVHUB_DNS_PROVIDER`）鎖定的欄位，面板拒絕修改。

## 公司 proxy

對外連線（Let's Encrypt、Cloudflare、DuckDNS）會依環境變數走公司 proxy：

```sh
HTTPS_PROXY=http://proxy.corp.example:8080 NO_PROXY=.corp.example node devhub.mjs
```

- 支援 `HTTPS_PROXY`、`HTTP_PROXY`、`NO_PROXY`（大小寫皆可）；`localhost`、`127.0.0.1` 一律直連，不受影響。
- 使用 Node 內建的 `http.setGlobalProxyFromEnv`，不需額外套件。**最低 Node 24.5（或 22.21）**；版本較舊時 devhub 會在啟動時印出警告並直連。
- 管理介面、反向代理轉送到本機服務的流量不受影響。
- DuckDNS 的 TXT 傳播檢查同時用 DNS-over-HTTPS（走 fetch，會經過 proxy）與 UDP 53 查公開解析器，任一方式查得到即通過，所以公司網路擋 UDP 53 也能運作。

## 日常使用

- **啟停服務**：在服務列選好 worktree 後按「啟動」；「停止」會結束整個程序群組；「重啟」＝停舊起新。port 被別的程序占用時顯示「佔用」，可按「接管」（先 SIGTERM，等待期限同「停止」，逾時 SIGKILL；系統程序占用不可接管）。
- **停止期限與強制停止**：「停止」先送 SIGTERM，等整個程序群組結束且 port 釋放；超過 `stopTimeoutSec`（預設 10 秒，可在服務編輯器的「停止逾時」設 1–300）就一併 SIGKILL。等待期間狀態顯示「停止中 Ns」，並出現「強制停止」可立即 SIGKILL，不必等到逾時。
- **切換 worktree**：服務列的下拉選單列出該專案的所有 worktree，清單每 30 秒在背景自動更新（頁面不必等 Orca），分頁切回可見時也會立即刷新一次，在 Orca 新增或刪除 worktree 後不必手動重抓；仍可按「重新整理 worktree」立即抓取。服務原本選的 worktree 被刪除時，下拉選單會標示「（已不存在）」並維持選取，不會悄悄改選別的，執行中的服務不受影響；Orca 暫時失敗時沿用上次清單並在頁首提示。同專案有多個服務時，專案列的下拉一次套用到全部子服務，子服務也可各自覆寫。
- **組合**：組合卡片按「啟動」依序啟動成員（等前一個 port 就緒才起下一個，逾時或程序先結束就停止並顯示原因）。可同時啟動多個組合，共用成員只跑一份；成員正被另一個執行中組合使用且 worktree 不同時，介面會列出衝突讓你選「沿用現有」或「切換」。停止依反序，仍屬其他執行中組合的成員保留。「由執行中服務建立」可把目前跑著的服務存成組合。

  卡片的主按鈕依成員狀態改變，專案列與組合卡片使用同一套推導（只計已設定啟動方式的子服務，被外部占用的也算執行中）：

  | 成員狀態 | 按鈕 |
  |---|---|
  | 全部未執行 | 啟動（專案列為「全部啟動」） |
  | 部分執行中 | 啟動其餘（n）：只啟動尚未執行的 n 個 |
  | 全部執行中 | 已全部執行（停用）加「全部重啟」（專案列相同） |

  「全部重啟」會把每個成員停舊起新，被外部占用的 port 先接管。啟動或重啟結束後以摘要 toast 顯示結果，例如「啟動 2、略過 5、失敗 0」，點開可看每個成員的原因（已在執行而略過、沿用現有 worktree、失敗原因等）。
- **管理組合與服務**：頁面上可新增、編輯、刪除，服務編輯器涵蓋啟動指令、代理路由、停止逾時與 prestart，組合編輯器可拖曳或用 ↑↓ 調整成員順序。儲存前會驗證 key 唯一、path 與 port 不衝突、`cmd` 不可空白、`cwd` 不可含 `..`、組合無循環引用。執行中仍可編輯，變更於下次啟動生效；被組合引用或執行中的服務不能刪除。
- **prestart**：服務可設定啟動前步驟 `{ "cmd", "cwd", "when", "watch" }`（`cwd`、`watch` 相對於 worktree）。`when: "always"` 每次啟動都跑；`when: "changed"` 只在沒有上次成功紀錄（含換 worktree）、git HEAD 不同、或 `watch`（資料夾、檔案或含 `*` 的 glob，略過 `node_modules`）有檔案比上次成功時間新時才跑。步驟依序執行，任一步失敗即中止啟動並顯示原因。例如 `npm ci` 搭配 `watch: ["web/package-lock.json"]`。
- **重新建置**：服務列的「重新建置」強制執行全部 prestart 步驟；服務正在執行時會詢問建置完是否重啟。服務由 devhub 以外的程序占用（顯示「佔用」）時，可選「建置並接管重啟」或「只建置」。建置失敗不會動到現有服務；完成後以 toast 說明已重啟、已接管重啟，或未重啟的原因。
- **Log**：子程序輸出寫入 `.devhub/logs/<key>.log`（每次啟動覆寫），頁面「Log」即時串流。因為寫檔而非管線，重啟 devhub 不會讓子程序中斷。Proxy Log 在 `.devhub/proxy.log`，只記路徑，不記 query 與標頭。
- **狀態檔**：`.devhub/state.json` 記錄本工具啟動的 pid、各服務選定的 worktree、執行中的組合與 prestart 紀錄。

### Log 停靠視窗

![Log 停靠](docs/log-dock.png)

- 開啟後 Log 停靠在頁面下方，預設佔視窗高度的 45%（`45vh`）；拖曳頂端的把手可調整，範圍 120px 到 80vh，雙擊把手回到預設。每次重新開啟都回到預設高度。
- 被點擊的那一列會保持在可見範圍並以左側色條標示；列被 Log 蓋住時，頁面會自動捲到列仍可見的位置。
- 滾輪與鍵盤（PageUp／PageDown、方向鍵、空白）作用在 Log 上，不會帶動上方頁面。
- 按 `Esc` 或「關閉」收起，焦點回到原本的按鈕（有對話框開著時 `Esc` 只關對話框）。Proxy Log 從頁首 Proxy 膠囊的 popover 開啟，關閉後焦點回到該膠囊。

### 服務與組合編輯器

![服務編輯器](docs/service-editor.png)

服務編輯器可設定專案、角色、`cwd`、`cmd`、環境變數、代理路由（`path`、`port`、剝除前綴）、停止逾時（`stopTimeoutSec`，留空＝預設 10 秒）、回應標頭改寫與 prestart 步驟。服務執行中仍可編輯，變更於下次啟動生效。

![組合編輯器](docs/stack-editor.png)

組合編輯器的成員可以是服務或其他組合（標示「組合」），依順序啟動。

### 頁首

頁首永遠一列：左側品牌，中間是狀態膠囊，右側是圖示按鈕；窄版（≤ 640px）膠囊只剩圖形，點開仍有完整資訊。

| 項目 | 內容 |
|---|---|
| Proxy 膠囊 | 443／80 監聽狀態、`https://<host>/devhub/` 網址、Proxy Log、重新綁定（僅在異常時出現） |
| 憑證膠囊 | 到期日與剩餘天數、續期（需二次確認）；剩 14 天以下轉警告色、3 天以下轉異常色 |
| Podman／Docker 膠囊 | machine 狀態與啟動／停止（停止前列出受影響的容器）；沒有容器服務時不顯示 |
| 活動紀錄、設定 | 右側圖示按鈕（有 tooltip 與 `aria-label`） |
| 「更多」選單 | 重新整理 worktree（清單本來就每 30 秒自動更新，這裡只是手動立即更新） |

膠囊的狀態一律是「形狀加文字」：圓點＝正常、菱形＝注意、方形＝異常、空心圓＝未啟用。點開 popover 後可用 `Esc` 關閉（焦點回到膠囊）、點外面關閉，並有 `aria-expanded`。設計規則與 tokens 見 [`design-system/devhub/`](design-system/devhub/MASTER.md) 與 [`ui/tokens.css`](ui/tokens.css)。

### 更新後重新整理

管理介面的 `index.html`、`.mjs` 模組與 `ui/tokens.css` 每次載入都會向伺服器驗證（`Cache-Control: no-cache` 加 `ETag`），更新 devhub 後重新整理即取得新版，不會出現新舊檔案混用；圖片類才使用長快取。

## Podman / Docker 容器

部分服務（例如 PostgreSQL）跑在容器裡時，可以和程序服務一起管理。全部透過引擎的 CLI 呼叫（`podman start`、`stop -t`、`kill`、`inspect`、`logs -f`、`compose -p … up -d`），指令一律用參數陣列、不經 shell，不引入任何依賴。

![新增容器服務](docs/container-editor.png)

### 設定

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

### 行為

- **狀態**：以 `ps -a` 一次取得全部容器（2 秒快取）。容器 running 但 port、健康檢查或 `readyCmd` 還沒通過時顯示「啟動中」；compose 依成員彙總成 `n/m 執行中`（部分執行時按鈕為「啟動其餘」）。狀態欄以容器圖示標示，執行時間取容器的 `StartedAt`。
- **就緒**：有 port 就等 port；容器有 healthcheck 就等 healthy；設了 `readyCmd` 就等它成功；逾時沿用 `stackTimeoutSec`。
- **停止**：`stop -t <stopTimeoutSec>`，停止中顯示倒數，「強制停止」改用 `kill`。重啟＝停止再啟動。compose 只做 `up -d` 與 `stop`。
- **組合**：容器可以加入組合並依順序啟動；狀態推導、「全部重啟」與衝突保護都支援（容器沒有 worktree 之分，不比較 worktree）。
- **podman machine**：頁首的 Podman 膠囊顯示 machine 狀態，點開可啟動或停止；啟動容器時若 machine 沒在執行，會先自動 `podman machine start` 並等引擎就緒，失敗就中止並顯示原因。停止 machine 前會在頁面內確認，並列出會一併停止的容器。Linux 或 Docker 沒有 machine 概念時不顯示這些按鈕。
- **Log**：`podman logs -f --tail 200`（compose 為 `podman compose logs -f`）串接到 Log 停靠視窗；容器停止後串流會結束，重新開啟即可。
- **從現有容器匯入**：新增服務選「容器」後按「從現有容器匯入」，列出 `podman ps -a`，選一個就預填名稱、image 與 port。
- **CLI 與活動紀錄**：`devhub status／start／stop／restart／logs` 支援容器服務（status 多一欄類型，容器不顯示 worktree 與 pid）；容器操作與 machine 啟停（`machine.start`／`machine.stop`）都會寫進活動紀錄。
- **不會刪除**：devhub 不提供 `podman rm`、`compose down`，也不會動 volume，避免資料遺失；介面的「刪除」只移除設定。

## 給 agent 使用

Claude Code、Codex 等 agent 在實作階段要重啟伺服器測試時，直接呼叫 `devhub` CLI，不必請人去介面操作。CLI 只是管理 API 的薄 client（零依賴，只連本機），所有驗證與衝突保護都在伺服器。

### 安裝 CLI

```sh
cd <devhub 目錄> && npm link      # 之後任何目錄都能執行 devhub
devhub --help
```

預設連 `http://127.0.0.1:4999`，可用 `DEVHUB_URL` 覆寫（只接受 127.0.0.1／localhost 的 http）。devhub 沒在執行時回報 exit 4 與啟動指令。

### 安裝 skill

skill 放在 repo 的 `skills/devhub/SKILL.md`，用 symlink 讓各 agent 讀到（路徑換成你的 devhub 目錄）：

```sh
ln -s <devhub 目錄>/skills/devhub ~/.claude/skills/devhub     # Claude Code
ln -s <devhub 目錄>/skills/devhub ~/.agents/skills/devhub     # Codex 等
```

### 常用指令

```sh
devhub restart --here            # 在 worktree 目錄內：重啟該 repo 全部服務（後端先），等 port 就緒
devhub restart api --here        # 只重啟指定服務（--worktree <路徑> 可指定其他 worktree）
devhub status [服務|組合]        # 狀態、port、worktree、pid、執行時間、是否外部佔用
devhub logs api --tail 100       # 另有 --since <ISO>、--follow
devhub rebuild api --restart     # 強制 prestart；--rebuild 可加在 start／restart
devhub claim --here / release --here / claims    # 保留服務，防止其他 agent 切走
devhub stack list|show|start|stop|restart <名稱>
devhub service list|show|add|update|delete       # JSON 由 --file 或 stdin 傳入，驗證同介面
devhub worktrees [--repo <名稱>]   devhub proxy status   devhub audit
```

`--here` 以目前目錄（含子目錄）對應 Orca 的 repo 與 worktree。`--wait`（預設開啟）等到 port 監聽或失敗才回傳，`--no-wait` 不等，`--timeout <秒>` 設逾時（預設 120）。`--takeover` 才會動外部程序占用的 port。失敗時印出該服務 Log 最後 50 行。TLS 與憑證設定不開放給 CLI，token 只能在介面輸入。

所有指令支援 `--json`（成功與失敗都輸出單一 JSON）：

```sh
$ devhub restart --here --json
{"project":"acme-shop","ok":true,"state":"done","steps":[{"service":"shopApi","action":"restart","status":"up"},{"service":"shopWeb","action":"restart","status":"up"}],"claim":{"session":"s-5ec06e534b","expiresAt":1795679055152,"services":["shopApi","shopWeb"]}}
$ devhub status shopApi --json
{"ok":true,"services":[{"key":"shopApi","status":"running","port":5601,"external":false,"pid":75466,"uptimeSec":42,"worktreeBranch":"main","lastOp":{"actor":"agent:claude","op":"restart","at":1795677255152}, ...}]}
```

| exit code | 意思 |
|---|---|
| 0 | 成功 |
| 1 | 失敗（啟動後結束、逾時、驗證錯誤等），錯誤訊息可讀 |
| 2 | 用法錯誤 |
| 3 | 衝突：服務正被執行中的組合用在另一個 worktree；不會靜默切換，回傳衝突內容，確認後加 `--force-switch` |
| 4 | 連不到 devhub |
| 5 | 服務被其他 session 保留；`--force-switch` 不能覆寫 |

同 worktree 的重啟即使服務屬於執行中的組合也會直接進行；只有要換成不同 worktree 才算衝突。

### 保留（claim）

多個 agent 各在自己的 worktree 工作時，用 claim 避免互相切走同一服務：`devhub restart --here` 預設先保留該 repo 的服務（`--no-claim` 關閉），保留到 TTL（預設 30 分鐘，`--ttl` 可指定，上限 4 小時）或 `devhub release`；持有者可 `devhub claim renew` 延長。被保留的服務，其他 session 不能停止、重啟或切換 worktree（回傳 409，CLI exit 5，說明持有者與到期時間）；同 worktree 的 start 不受影響。session 預設由 actor 與 worktree 推導，可用 `--session` 或 `DEVHUB_SESSION` 指定。資料存在設定檔旁的 `claims.json`，到期自動失效。

介面的人工操作不受限，但會先在頁面內確認「此服務被 agent：X 保留至 hh:mm，仍要操作？」，確認後該保留失效並寫入稽核。服務列顯示鎖頭圖示與到期倒數，點擊兩次可手動解除。

### 活動紀錄

所有改變狀態的操作（啟動、停止、重啟、接管、重新建置、組合與服務的新增修改刪除、代理設定、續期、保留的建立／延長／解除／到期／覆寫）追加到設定檔旁的 `audit.jsonl`（JSON Lines，600）：時間、actor（`ui`／`agent:<名稱>`）、來源、動作、對象、worktree、參數摘要、結果與原因、耗時。不記 token，也不記 env 值（服務設定只記改了哪些欄位）；唯讀查詢不記。超過 5000 筆或 30 天輪替，保留一份 `audit.1.jsonl`。

![活動紀錄](docs/audit-panel.png)

頁首「活動紀錄」開啟面板（沿用 Log 停靠的版型），可依操作者（全部／介面／agent）與服務篩選，失敗標紅，時間自動更新。服務列的「最近操作來源」（例如 `agent：claude · 2m 前`）點擊後直接看該服務的紀錄；agent 操作時頁面會彈出「由 agent 重啟 …」。CLI：`devhub audit [--actor ui|agent|agent:名稱] [--service <key>] [--since <ISO>] [--limit N]`；API：`GET /api/audit?limit&actor&target&since`。

### 為什麼不是 MCP

所有 agent 都能執行 shell，skill 加 CLI 不必在每個 agent 個別註冊 MCP server。之後若要 MCP，可以把 CLI 包成 stdio MCP server（每個指令對應一個 tool，直接呼叫 `cli.mjs` 的 `main`），目前不實作。

## 安全

啟動指令可由網頁設定，等同本機遠端執行，因此所有管理 API 請求都必須通過：

- **只接受本機來源**：管理介面只綁 127.0.0.1；代理端的 `/devhub` 與整個代理都只接受 127.0.0.1 來源的連線。
- **Host 檢查**：只接受 `127.0.0.1:<port>`、`localhost:<port>` 與設定的 `proxy.host`（防 DNS rebinding）。
- **防跨站**：有 `Origin` 時必須與 Host 同源；會改變狀態的請求（POST／PUT／DELETE）必須帶 `X-Devhub: 1` 與 `Content-Type: application/json`，跨站的簡單請求做不到。用 curl 呼叫時請帶這兩個標頭。
- **actor 與 session 只是標示**：`X-Devhub-Actor`、`X-Devhub-Session` 用於顯示、稽核與 agent 之間的保留協作，不是授權依據；權限來源仍是上述本機來源與標頭檢查。
- **白名單**：API 只接受設定檔中的服務 key 與 Orca 列出的 worktree 路徑；外部指令皆設 timeout。
- **Token 保護**：Cloudflare token 只在申請憑證時讀取，不會出現在 Log、介面或 API 回應。GitLab 查詢沿用 `glab` 的登入，devhub 不碰 GitLab token。

## 疑難排解

| 症狀 | 處理 |
|---|---|
| 443／80 綁定失敗，Proxy 膠囊顯示「Proxy 異常」，popover 內是「已被占用」 | 先確認占用者：`lsof -nP -iTCP:443 -sTCP:LISTEN`。常見是舊的反向代理（Caddy、nginx）或另一個 devhub。停掉後務必確認程序真的結束（例如 Caddy `stop` 後可能進入 graceful shutdown，仍占著 port 與瀏覽器連線：用 `pgrep -l caddy` 檢查，必要時 `kill` 該 pid），再按「重新綁定」。綁不到時 `http://127.0.0.1:4999` 仍可用 |
| 啟動或接管時 port 被系統程序占用 | devhub 拒絕接管系統程序。典型例子是 macOS 的 `ControlCenter`（AirPlay 接收器）占用 5000：系統設定 → 一般 → AirDrop 與 Handoff → 關閉「AirPlay 接收器」，或改用其他 port |
| 憑證申請失敗 | 看 Proxy／憑證膠囊 popover 的錯誤與 Proxy Log。常見原因：找不到 `CLOUDFLARE_API_TOKEN`（檢查 cf.env 路徑與格式）、token 權限不足（需 Zone:Read 與 DNS:Edit，且涵蓋該網域的 zone）、網域不在該 Cloudflare 帳號、Let's Encrypt 速率限制。先用 `DEVHUB_ACME_ENV=staging` 驗證流程，確認可行再改回 production |
| 瀏覽器顯示憑證不受信任 | 確認不是在 `DEVHUB_ACME_ENV=staging` 下；staging 憑證瀏覽器本來就不信任 |
| 頁首顯示「沒有可用的 worktree 來源」 | Orca 沒裝、不在 `PATH` 或沒在執行，且設定檔沒有 `repos`。裝好 Orca，或在設定檔加 `repos`（見「沒有 Orca 時：repos」）。修正後到頁首「更多」選單按「重新整理 worktree」 |
| 頁首顯示「worktree 來源：git」 | 不是錯誤：Orca 不可用，目前改用設定檔 `repos` 以 `git worktree list` 取得。要用 Orca 就裝好並啟動它 |
| 顯示的是路徑名而非 GitLab 專案名 | 正常。`glab` 查不到（沒安裝、沒登入或連不上）會退回 origin 路徑名（逾時 5 秒），修好後按「重新整理 worktree」即更新；結果快取在 `.devhub/gitlab-names.json` |
| 瀏覽器連不到 `dev.example.com`／`<name>.duckdns.org`（公開網址解析到 127.0.0.1 被擋） | 路由器、公司 DNS 或瀏覽器的 DNS rebinding 防護會擋下解析到私有 IP 的公開網域。最直接的解法：在 `/etc/hosts` 加一行 `127.0.0.1 <your-domain>`（例如 `127.0.0.1 <name>.duckdns.org`）。同時確認 DNS 的 A 記錄確實是 `127.0.0.1` |
| 公司網路下憑證申請連不出去 | 啟動時帶 `HTTPS_PROXY`（及必要的 `NO_PROXY`），並確認 Node 為 24.5 以上（或 22.21 以上），見「公司 proxy」。啟動時若印出「不支援 HTTPS_PROXY」就是 Node 太舊 |
| DuckDNS：「TXT 傳播逾時」 | DoH 與 UDP 兩種查詢都失敗（本機連不到 `cloudflare-dns.com`／`dns.google`，且 UDP 53 被擋），請設好 `HTTPS_PROXY`；或 DuckDNS 服務延遲，重試即可。解析器可在 `tls.txtResolvers` 覆寫，例如 `{ "doh": ["https://dns.example.com/dns-query"], "udp": [] }`（`udp` 設空陣列＝停用 UDP）。DuckDNS：「被拒絕」＝token 錯誤，或 token 與子網域不屬於同一個帳號 |

## 限制

- 憑證申請目前支援的 DNS 供應商：Cloudflare、DuckDNS（DNS-01）。其他供應商需自行在 `dnsproviders.mjs` 新增（只要實作 `setTxt`、`removeTxt`）。
- worktree 清單來自 Orca CLI，沒有 Orca 時來自設定檔 `repos` 的 `git worktree list`；兩者都沒有就無法選擇 worktree、無法啟動服務。git 來源不含 Orca 的「封存」概念，`git worktree prune` 之後才會消失。
- 代理只支援 HTTP/1.1，不做壓縮，沒有 HTTP/2、HTTP/3。
- macOS／Linux 需要 `lsof` 與 `ps`；Windows 用內建的 `netstat`、`tasklist`、`taskkill`、`icacls`。Windows 的限制見「Windows」。
- 容器：Docker 引擎不提供容器啟動時間，執行時間欄不顯示；compose 的一次性容器（執行完就結束的初始化工作）也算成員，會讓專案顯示為「部分執行」；`createArgs` 只在容器不存在時用於建立，之後要改請在引擎上自行處理。

## 開發

```sh
npm ci
node --test test/    # 執行測試
```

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
| `cli.mjs`、`bin/devhub.mjs` | devhub CLI（管理 API 的薄 client）與進入點 |
| `audit.mjs`、`claims.mjs` | 操作稽核紀錄、agent 保留 |
| `skills/devhub/SKILL.md` | 給 agent 的 skill |
| `lib.mjs`、`stackstate.mjs` | 組合展開、啟停規劃、GitLab 名稱等純邏輯 |
| `services.example.json` | 設定範例 |
| `test/` | 單元與整合測試（`test/fixtures` 為通用範例路由） |

開機順序是先起代理再起管理 API，所以代理失敗不影響 `127.0.0.1:4999`。個人設定、憑證、`cf.env`、`.devhub/`（狀態、Log、快取）都不在 repo 內或已列入 `.gitignore`。
