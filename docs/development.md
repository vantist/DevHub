---
title: "開發與維護"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/development.md)

# 開發與維護

目錄：[測試](#測試)・[檔案結構](#檔案結構)・[安全模型](#安全模型)・[設計系統](#設計系統)・[部署首頁](#部署首頁)・[文件站](#文件站)・[文件多語系](#文件多語系i18n)・[介面多語系](#介面多語系)・[發布與升版](#發布與升版)

## 測試

```sh
npm ci
node --test test/    # 執行測試
```

測試含文件連結檢查（`test/docs-links.test.mjs`）：README、`docs/*.md`、`skills/`、`commands/` 與 `site/index.html` 內的相對連結與錨點必須指向存在的檔案與標題。新增或改名文件、標題後請一併執行。

**CI**：`.github/workflows/test.yml` 在 push 與 PR 時於 Linux、macOS、Windows 跑 `npm test`（目前 LTS 的 Node）。三個平台都必須通過。Windows 沒有的 POSIX 語意在測試裡明確略過並附理由：程序群組與 SIGTERM／SIGKILL（`stop.test.mjs`，Windows 走 taskkill）、檔案權限位元（`assertMode`，Windows 由 icacls 設定）、需要可被 `execFile` 直接執行的 `podman`（`podman*.test.mjs` 與 `cli-admin.test.mjs` 的容器測試；假 podman 是 shebang 腳本，Windows 沒有對應的 `.exe`）。假的 `orca` 等外部指令在 Windows 寫成 `.cmd` 包裝（`test/platform-helpers.mjs` 的 `writeFakeBin`）。`.gitattributes` 固定 LF，避免核心檔案雜湊與文件格式測試被 CRLF 影響。Windows 實機驗收仍見 [windows-acceptance.md](windows-acceptance.md)。

整合測試要等「條件成立」時一律用 `test/wait.mjs` 的 `waitFor(fn, {timeout, what})`（輪詢到成立或逾時丟錯），不要用固定 `sleep` 或有限次數的迴圈：高負載下前者只是變慢，後者會偶發失敗。

## 檔案結構

原始碼按用途放在 `src/` 底下：`src/server/`（只有伺服器用）、`src/cli/`（CLI 與 MCP）、`src/shared/`（CLI 與伺服器共用）、`src/ui/`（管理介面，瀏覽器與測試共用的模組也在這裡）。根目錄只留各 agent 約定位置的檔案與 `devhub.mjs`。下表的 `.mjs` 都是 `src/` 下的路徑。

| 檔案 | 說明 |
|---|---|
| `devhub.mjs`、`src/server/main.mjs` | 主程式：HTTP 服務、管理 API、程序管理、組合、Proxy 啟動順序。根目錄的 `devhub.mjs` 是兩行 shim（長期入口：`node devhub.mjs`、執行複本與程序辨識都以它為準），實作在 `src/server/main.mjs` |
| `src/ui/index.html`、`src/ui/tokens.css`、`src/ui/assets/` | 管理介面（單檔，無建置步驟）、設計 tokens 與圖示 |
| `src/ui/i18n.mjs`、`src/ui/i18n/*.mjs` | 管理介面多語系：`t()`、語言偵測，與 zh-TW／en／ja／ko 語系檔（見[介面多語系](#介面多語系)） |
| `src/shared/platform.mjs` | 平台層：集中 port 監聽者、程序名稱、啟動／停止、路徑、檔案權限、綁定位址的作業系統差異（POSIX／Windows） |
| `src/server/worktreeinit.mjs` | 新 worktree 自動初始化（零依賴，git、檔案系統與安裝指令可注入）：樣式驗證、以 git 比對「忽略且符合樣式」的檔案、安全複製、自動推敲、`node_modules` 連結／安裝切換；API 與 CLI（`worktree-init`）在 `src/server/main.mjs`、`src/cli/cli.mjs` |
| `src/server/suggest.mjs` | 尚未加入 devhub 的專案推敲（唯讀，檔案系統可注入）：掃描 package.json、launchSettings.json、Python、compose、Procfile、`.env` 的 PORT，產生候選設定、依據與信心；相依性偵測重用 `worktreeinit.mjs` 的 `detectDep`；`devhub service suggest` 與 SessionStart hook 使用 |
| `src/server/restore.mjs` | 啟動時恢復：開機時間判斷與 `server.restoreOnBoot`；恢復流程（`onServerStart`、`restoreServices`）在 `src/server/main.mjs` |
| `src/server/worktrees.mjs` | 沒有 Orca 時，以設定的 `repos` 經 `git worktree list --porcelain` 取得 worktree |
| `src/server/proxy.mjs` | 內建反向代理：路由比對、HTTP／WebSocket 轉送 |
| `src/server/proxypages.mjs` | 代理說明頁（沒有對應路由、後端連不上）：四語系最小字典、Accept-Language 挑選、自含 HTML |
| `src/server/certs.mjs` | Let's Encrypt（DNS-01）憑證申請、儲存與續期；Cloudflare 供應商 |
| `src/server/dnsproviders.mjs` | DNS 供應商選擇與 DuckDNS 實作（設定／清除 TXT 與 A 紀錄、等傳播）、以公開 DoH 查 A 紀錄 |
| `src/server/dnswire.mjs` | 最小的 DNS 封包查詢：直接問本機 DNS 解析器，取得 rcode 與 SOA，用來分辨負面快取與 rebinding 防護 |
| `src/server/netproxy.mjs` | `HTTPS_PROXY`／`HTTP_PROXY`／`NO_PROXY` 支援 |
| `src/shared/config.mjs` | 設定檔位置與首次建立 |
| `src/server/security.mjs` | 管理 API 的 Host／Origin／標頭檢查 |
| `src/server/svc.mjs` | 服務編輯驗證、prestart 判斷 |
| `src/shared/health.mjs` | `dependsOn` 解析與依賴排序、`healthcheck` 驗證與探測、持續健康狀態 |
| `src/cli/cli.mjs`、`bin/devhub.mjs` | devhub CLI（管理 API 的薄 client）與進入點 |
| `src/cli/cli-admin.mjs`、`src/cli/cliutil.mjs`、`src/cli/clihelp.mjs` | CLI 的代理／憑證／machine／設定指令、共用工具（exit code、`--set`、`--yes` 確認）與分組說明；CLI 只 import 這些零依賴檔 |
| `src/cli/mcp.mjs` | `devhub mcp`：stdio MCP server，依類別分組的 tool（`action` 區分子操作）組出 CLI 參數後呼叫 `src/cli/cli.mjs` 的 `main`；零依賴（官方 SDK 只在 `test/mcp.test.mjs` 當 client 用） |
| `src/shared/release.mjs`、`src/server/assets.mjs`、`src/server/migrate.mjs` | 更新免重啟的三塊：`src/shared/release.mjs`（核心檔案清單與雜湊、`coreVersion` 比對、管理 API 協定版本與閘門）、`src/server/assets.mjs`（伺服器從已安裝的最新、核心相容的版本目錄提供介面資產）、`src/server/migrate.mjs`（`services.json`／`state.json` 的 `schemaVersion` 與 migration、備份、拒絕較新格式）；`scripts/core-hash.mjs` 升 `coreVersion` |
| `src/shared/paths.mjs` | 專案根目錄（`ROOT`）的單一來源：從檔案位置往上找 `package.json`，檔案搬到子目錄不必改；其他檔案不要自己用 `import.meta.url` 往上推算根目錄 |
| `src/shared/serverctl.mjs` | `devhub server` 的邏輯：server.json、單一實例判斷、背景啟動／停止、autoStart；CLI 與伺服器共用，零依賴 |
| `src/ui/notify.mjs` | 瀏覽器通知的純邏輯（瀏覽器與測試共用）：`diffState` 由前後狀態產生事件、`createNotifier` 依偏好／分頁可見性／去抖動決定是否發送、`notifySupport` 判斷可用性；Notification 呼叫與偏好儲存在 `src/ui/index.html` |
| `src/server/updatecheck.mjs` | 管理介面的新版檢查服務：以子程序執行 `src/cli/pluginupdate.mjs --refresh`（不阻塞事件迴圈），提供 `GET /api/update`、`POST /api/update/check`；自動檢查每小時一次、手動 10 秒間隔，`DEVHUB_NO_UPDATE_CHECK=1` 停用 |
| `src/cli/pluginupdate.mjs` | plugin 自動更新：Claude Code `settings.json` 的 autoUpdate 開關（冪等、備份）與遠端版本檢查（快取、背景執行）；CLI `devhub plugin` 與 SessionStart hook 共用，零依賴 |
| `src/server/plugins.mjs` | 各 agent（Claude Code、Codex、Antigravity、git clone）的 devhub plugin 偵測與代為更新：只讀檔偵測版本與伺服器來源，更新時執行官方 CLI（`claude`、`codex`、`agy`、`git`），不改任何 agent 設定檔；提供 `GET /api/plugins`、`POST /api/plugins/update`，CLI `devhub plugin list／update` 與 MCP `devhub_plugin` 共用，零依賴 |
| `packages/installer/` | npm 套件 `@vantist/devhub`（`npx @vantist/devhub install`）：偵測 PATH 上的 `claude`、`codex`、`agy`，代跑官方的 plugin 安裝、更新、移除指令，不改任何設定檔；獨立的 `package.json`，零依賴，不依賴 repo 其他檔案（發佈時只含 `bin/`、`src/`），測試在 `test/installer.test.mjs` |
| `scripts/session-hint.mjs` | Claude Code 的 SessionStart hook：提示 devhub 狀態，autoStart 開啟時啟動它 |
| `src/server/audit.mjs`、`src/server/claims.mjs` | 操作稽核紀錄、agent 保留 |
| `skills/devhub/SKILL.md`、`skills/devhub/references/` | 給 agent 的 skill：主檔只放每次都要的流程與規則，其餘拆到 references（英文） |
| `src/shared/lib.mjs`、`src/ui/stackstate.mjs` | 組合展開、啟停規劃、GitLab 名稱等純邏輯 |
| `config/services.example.json` | 設定範例 |
| `docs-site/` | 文件站（Astro Starlight，獨立套件；內容直接讀 `docs/`）：`astro.config.mjs`（語系、側欄）、`src/plugins/remark-docs.mjs`（連結改寫）、`scripts/check-dist.mjs`（建置結果檢查）；見[文件站](#文件站) |
| `site/index.html`、`site/en/index.html` | 介紹首頁：繁體中文（`/`）與英文（`/en/`）各一份完整靜態頁，共用 `site/site.css`、`site/site.js` 與圖片，無外部資源 |
| `test/` | 單元與整合測試（`test/fixtures` 為通用範例路由） |

個人設定、憑證、`cf.env`、`.devhub/`（狀態、Log、快取）都不在 repo 內或已列入 `.gitignore`。

## 安全模型

**威脅模型**：devhub 是本機常駐服務，能啟動任意指令，所以守住「誰能對管理 API 下指令」。

| 誰 | 能連到什麼 | 防護 |
|---|---|---|
| 同網段機器 | 管理 API 只綁 127.0.0.1；代理在 macOS 綁全部介面（OS 限制），連線層丟掉非 127.0.0.1／::1 來源 | 連不上 |
| 瀏覽器裡的任意網站 | 可對 `http://127.0.0.1:4999` 送 fetch／表單／img／iframe | Origin、Sec-Fetch-Site、自訂標頭＋JSON、frame-ancestors，不送 CORS 標頭 |
| DNS rebinding 的網站 | 網域解析到 127.0.0.1 | Host 白名單；代理的 TLS 憑證不含其他網域 |
| 本機其他程序／同機其他使用者 | 可直接連 127.0.0.1:4999 | 預設**不防**（等同擁有者權限）；多人共用主機請啟用 `server.requireToken`（見「管理 API token」） |
| 同網域下別的 dev 服務（代理 `/其他路徑`） | 與 `/devhub/` 同源 | 預設**不防**；設 `server.adminViaProxy: false` 關掉代理入口，或啟用 token（cookie 限 `/devhub` 路徑）（見下方） |

啟動指令可由網頁設定，等同本機遠端執行，因此所有管理 API 請求都必須通過：

- **只接受本機來源**：管理介面只綁 127.0.0.1；代理端的 `/devhub` 與整個代理都只接受 127.0.0.1 來源的連線。
- **Host 檢查**：只接受 `127.0.0.1:<port>`、`localhost:<port>` 與設定的 `proxy.host`（防 DNS rebinding）。
- **防跨站**：瀏覽器帶 `Sec-Fetch-Site` 且不是 `same-origin`／`none` 的非導覽請求一律拒絕（也擋沒有 `Origin` 的跨站 GET）；有 `Origin` 時必須與 Host 同源；會改變狀態的請求（POST／PUT／DELETE）必須帶 `X-Devhub: 1` 與 `Content-Type: application/json`，跨站的簡單請求做不到。用 curl 呼叫時請帶這兩個標頭。
- **回應標頭**：管理介面所有回應帶 `Content-Security-Policy`（同源資源、同源連線、`frame-ancestors 'none'`、不允許 `<base>`／表單／`<object>`）、`X-Frame-Options: DENY`、`nosniff`、`Referrer-Policy: no-referrer`、`Cross-Origin-Resource-Policy: same-origin`；網頁不能被嵌入，避免誘導點到「重啟」「停止」（clickjacking）。頁面是單檔，CSP 仍保留 inline script／style。
- **actor 與 session 只是標示**：`X-Devhub-Actor`、`X-Devhub-Session` 用於顯示、稽核與 agent 之間的保留協作，不是授權依據；權限來源仍是上述本機來源與標頭檢查。
- **白名單**：API 只接受設定檔中的服務 key 與 Orca 列出的 worktree 路徑；外部指令皆設 timeout。
- **路徑驗證**：`cwd`、`envFile`、`prestart` 的 `cwd`／`watch`、`build` 的 `context`／`file`、`composeFile` 必須是 worktree 內的相對路徑：拒絕 `..`、開頭 `/` 或 `\`、Windows 磁碟機（`C:`）與 NUL。符號連結不解析，不防（設定由擁有者寫，且 worktree 本來就是會執行其程式碼的目錄）。例外是 `worktreeInit` 的複製：它會寫檔，所以另外確認目的地沿途的符號連結不指向 worktree 外、不覆蓋既有檔案、來源是符號連結就略過；`worktreeInit.deps[].path` 與 `copy` 樣式同樣拒絕 `..`、絕對路徑。`deps[].cmd` 與 `prestart` 一樣經 shell，是擁有者輸入。
- **指令不經 shell 的範圍**：外部指令（git、podman、docker、orca、glab、lsof）一律參數陣列；只有擁有者自己設定的 `cmd`、`prestart`、`healthcheck.exec` 經 shell，這是功能本身。容器 `createArgs`、`volumes`、`build.args` 同理是擁有者輸入（`createArgs` 可帶 `--privileged`），能改設定的人本來就能執行指令，所以防護放在「誰能呼叫 API」。
- **秘密遮蔽**：`GET /api/config`／`devhub config export`、環境快照（`devhub env`、介面、MCP `devhub_observe` 的 `env`）把名稱像秘密（token、secret、password、api key、credential、private key、auth、dsn、jwt、cookie、bearer、salt、signing、connection string）的值遮成 `***`，其餘值內網址的帳密遮成 `user:***`（例如 `postgres://app:***@db`）。稽核紀錄只記欄位名稱；Proxy Log 只記路徑不記 query。
- **檔案權限**：狀態目錄與 Log 目錄 0700、`state.json` 與 Log 檔 0600（既有的 Log 檔權限不變，由 0700 目錄擋住）；設定檔、稽核紀錄、保留 0600；本機 CA 私鑰、ACME 帳號金鑰、token 檔 0600。
- **Token 保護**：Cloudflare token 只在申請憑證時讀取，不會出現在 Log、介面或 API 回應。GitLab 查詢沿用 `glab` 的登入，devhub 不碰 GitLab token。

### 管理 API token（選用）

預設關閉，行為與過去完全相同（個人開發機等同「你自己」）。多人共用的主機，或同機有不信任的程序時啟用：

```sh
devhub server token on           # 寫入 server.requireToken: true，產生 0600 的 admin.token（設定目錄內）
devhub server token url          # 印出網頁登入網址 http://127.0.0.1:4999/?token=…（開一次即可）
devhub server token regenerate   # 換新 token；舊 token 與瀏覽器 cookie 立即失效
devhub server token off          # 關閉並刪除 token 檔
```

- **CLI／MCP／plugin 自動帶**：CLI 每次請求讀 `admin.token`（`DEVHUB_TOKEN_FILE` 可指定路徑）並帶 `X-Devhub-Token`，MCP 與 SessionStart hook 走同一份 CLI／serverctl，不必設定。用 curl 呼叫請自己帶標頭：`curl -H "X-Devhub: 1" -H "X-Devhub-Token: $(cat ~/.config/devhub/admin.token)" …`。
- **網頁**：第一次用 `?token=` 開啟，伺服器換成 `HttpOnly; SameSite=Strict` 的 cookie（經代理網域時加 `Secure` 且路徑限 `/devhub`，同網域的其他 dev 服務收不到）並轉址到不含 token 的網址。`?token=` 只對 GET 有效。
- **沒帶或錯的 token** 回 401，訊息說明怎麼取得（`devhub server token url`）；瀏覽器開頁面會看到同樣的說明頁。`GET /api/server` 沒帶 token 仍回最小資訊（`devhub: true`），讓 `devhub server status／start` 認得這是 devhub。
- 這是**額外一層**：Host／Origin／`Sec-Fetch-Site`／自訂標頭檢查照舊先過；token 為 32 位元組隨機值，常數時間比對。`server.requireToken` 每個請求重讀，改了立即生效；設定檔壞掉但 token 檔還在時仍要求 token。
- 介面不提供開關（啟用後介面會立刻被鎖在外面，必須先有登入網址），只在設定面板顯示已啟用與 token 檔位置。
- 取捨：cookie 以主機名稱（127.0.0.1）為範圍、不分 port，同一主機上其他 port 的本機服務會在請求中看到它（HttpOnly 只擋頁面 JS）；要避免請改用標頭方式（CLI），或不要在 127.0.0.1 的其他 port 跑不信任的服務。

### 關閉代理入口（server.adminViaProxy）

預設 `true`（維持 `https://<host>/devhub/` 可用）。設 `false`（`devhub server proxy-admin off` 或設定面板的勾選）時，代理網域的 `/devhub` 一律回 404，管理介面只能用 `http://127.0.0.1:4999`；不同源，所以同網域下有 XSS 的 dev 網站碰不到它。立即生效。關掉後在代理網域上開著的管理頁會失效，請改開 127.0.0.1 的網址。

### env 值遮蔽（reveal）

`GET /api/state` 回的每個服務 `conf` 預設把 `env`、容器 `environment`、`build.args` 的值依秘密規則遮蔽（見上「秘密遮蔽」），`devhub service show` 同樣。要原值：API 加 `?reveal=1`、CLI 加 `--reveal`；介面編輯表單開啟時自動以 reveal 取原值。存檔（`POST`／`PUT /api/services`、`service add／update`）拒絕值為 `***`（或網址內 `:***@`）的欄位並說明，避免把遮蔽後的顯示值寫回、蓋掉真實秘密；`service update` 只給 `--set` 時 CLI 自動以原值為底，不受影響。MCP 沒有顯示設定的 tool（`devhub_env` 永遠遮蔽），所以 agent 透過 MCP 拿不到原值。

### 已知取捨（未處理）

- **沒有 `server.requireToken` 時**，同一台機器上的其他程序或使用者可直接呼叫 127.0.0.1:4999 並執行指令；沒有 `server.adminViaProxy: false` 時，代理網域下同源的其他 dev 服務可呼叫管理 API。兩者都是選用，預設不開以維持現有用法。
- **`--reveal` 沒有額外授權**：能呼叫 API 的人（含 agent 的 CLI）都能取得原值；要擋請啟用 token 並且不要讓 agent 讀 token 檔。敏感值也可改放 `envFile`（不進設定檔，環境快照會遮蔽）。
- **Windows 的版本探測**：`requires` 以工具名稱（node、python 等固定清單）執行 `<工具> --version`；Windows 會先找服務 cwd，專案目錄裡有同名執行檔會被執行。專案程式碼本來就會被啟動指令執行，所以不另外防。

## 狀態快照與效能

- `GET /api/state` 回傳背景快照（約每 2.5 秒更新一次，同一時間只有一個計算在跑；15 秒沒人讀取就暫停），不在請求中計算；`?refresh=1` 會等一次強制重算。任何非 GET 的操作前後都會立即重算，操作後的讀取一定看到新狀態；在 devhub 之外發生的變化（例如手動啟動的程序）最多延遲約 2.5 秒。
- 外部佔用者：全部 port 的監聽者一次查完（POSIX 一次 `lsof -nP -iTCP -sTCP:LISTEN`、Windows 一次 `netstat -ano`），TTL 3 秒共用；停止／接管仍逐 port 即時查。
- 效能分析：`DEVHUB_PROFILE=1 node devhub.mjs`，每個外部指令與 `computeState` 子步驟的耗時、超過 50ms 的 event loop 延遲都寫到 stderr（`[profile] …`）。
- 介面沿用 3 秒輪詢（只讀快照，成本近乎零；SSE 要另外處理重連與代理緩衝，沒有必要），分頁隱藏時暫停，切回立即補一次。

## 設計系統

介面與首頁共用的設計 tokens 在 [`src/ui/tokens.css`](../src/ui/tokens.css)，設計規則見 [`docs/design-system/devhub/MASTER.md`](design-system/devhub/MASTER.md)。

## 部署首頁

介紹首頁是 [`site/index.html`](../site/index.html)（繁體中文）與 [`site/en/index.html`](../site/en/index.html)（英文）：兩份各自完整的靜態頁，共用 `site/site.css`、`site/site.js` 與 `site/img/`，無外部資源、無執行期翻譯。語言切換是頁首導覽列的單一下拉選單（地球圖示＋目前語系縮寫，列出繁體中文、English、日本語、한국어，各以自己的語言顯示），連到該語系的同一頁與同一個錨點；日文、韓文首頁（`site/ja/`、`site/ko/`）同樣是完整的頁面，更新紀錄頁與入門指南頁四個語系都會產出；`<html lang>`、`canonical` 與 `hreflang` 已設好，**不依瀏覽器語言自動導向**（避免搜尋引擎與分享連結混亂，使用者自己點切換）。

- **本機預覽**：先 `npm run build:site`（版本號與更新紀錄頁是建置時產生的），再 `python3 -m http.server -d public 8000` 開 <http://127.0.0.1:8000>。直接開 `site/index.html` 版本標籤會顯示 `__VERSION__`，也沒有更新紀錄頁。
- **線上首頁**：<https://devhub.vantist.dev>，由 GitHub Pages 發佈（Settings → Pages 來源選 GitHub Actions，自訂網域 `devhub.vantist.dev`）。
- **更新首頁**：推到 `main` 且 `site/`、`src/ui/`、`package.json`、`CHANGELOG*.md` 或建置腳本有變更時，`.github/workflows/pages.yml` 自動部署（也可手動 `workflow_dispatch`）。workflow 先跑 `npm run build:site`：把 `site/` 複製到 `public/`，並把 `src/ui/tokens.css` 複製成 `public/ui/tokens.css`（`site/` 下沒有 `ui/`，也沒有 symlink），確認無 symlink、`preview/`、`package.json`、`*.mjs`、`design-system`、`test`、敏感資訊，且四個語系的首頁、更新紀錄頁與入門指南頁都在，再上傳。頁首左上 `devhub` 品牌旁的版本標籤（`v0.8.0`）取自 `package.json`，更新紀錄頁（`/changelog/`、`/en/changelog/`、`/ja/changelog/`、`/ko/changelog/`）由 `CHANGELOG.md`、`CHANGELOG.en.md`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md` 轉出（`scripts/sitegen.mjs`），所以發版時只要照下面流程升版並補變更紀錄，首頁會自動跟上，不必改 `site/`。更新紀錄條目結尾的 `(#PR編號)` 由建置時的 `git log` 對照成 commit 連結（所以 workflow 的 checkout 要 `fetch-depth: 0`，寫法見[撰寫更新紀錄](#撰寫更新紀錄)）。本機可執行同一個指令檢查，輸出的 `public/` 已列入 `.gitignore`。Actions 部署時 GitHub 不需要也不讀 `CNAME` 檔，網域設在 repo 設定。

## 文件站

文件站（<https://devhub.vantist.dev/docs/>）用 [Astro Starlight](https://starlight.astro.build/)，原始檔在 [`docs-site/`](../docs-site/)，掛在介紹首頁的 `/docs/` 底下，語系與首頁一致（繁中為根，`/docs/en/`、`/docs/ja/`、`/docs/ko/`）。**內容只有一份：repo 的 `docs/`**（`docs/*.md` 繁中、`docs/{en,ja,ko}/*.md`），Starlight 直接讀取，GitHub 上仍可照常閱讀，不另存副本。介紹首頁的入門指南（`/agents/`）與更新紀錄（`/changelog/`）仍由 `scripts/sitegen.mjs` 產生，留在首頁站；文件站頁首連回首頁與更新紀錄。

- **頁面格式**：每頁開頭要有 `---` 包住的 frontmatter，只寫 `title: "…"`（必須與 H1 相同，測試會比對）。Starlight 以 `title` 當標題與側欄名稱，所以站上不會顯示第一行的導覽列、H1 與「目錄：」行（`docs-site/src/plugins/remark-docs.mjs` 移除）；這些仍留在原始檔，給 GitHub 上的讀者。
- **連結**：照舊寫相對連結 `其他頁.md#錨點`，外掛建置時換成站內網址；指向 `docs/` 以外的檔案（`../src/…`、`../README.md`）換成 GitHub 連結。README、介紹首頁、入門指南頁連到文件時一律用文件站網址（`https://devhub.vantist.dev/docs/…`），不連 GitHub 上的檔案；只有給 agent 貼的安裝提示仍指向 GitHub 的 Markdown（agent 讀原始檔比讀 HTML 容易）。
- **新增或改名頁面**：四個語系各一份同名檔、補 frontmatter，並加進 `docs-site/astro.config.mjs` 的側欄與 `docs/README.md`／`README*.md` 的導覽表；缺譯的語系頁面，Starlight 會退回顯示英文版並提示。
- **截圖**：Markdown 裡照舊用相對路徑，繁中頁用 `docs/*.png`、英日韓頁用 `docs/images/en/*.png`（見[介面多語系](#介面多語系)的兩套截圖），建置時由 Astro 轉成 WebP。
- **本機預覽**：`npm ci --prefix docs-site` 後執行 `npm run build:pages`（先建首頁、再建文件站到 `public/docs/` 並檢查連結），再 `python3 -m http.server -d public 8000` 開 <http://127.0.0.1:8000/docs/>；只改文件時可用 `npm run dev --prefix docs-site`（<http://localhost:4321/docs/>，即時重載）。
- **與 plugin 的關係**：文件站的相依套件（Astro、Starlight）只在 `docs-site/package.json`，根目錄的 `package.json` 與 plugin 執行期完全不依賴它（`test/docs-site.test.mjs` 檢查）。plugin 安裝會帶整個 repo，`docs-site/` 的原始檔約 280 KB（其中 252 KB 是 lockfile），`node_modules` 與建置輸出不進版控。
- **部署與檢查**：推到 `main` 且 `docs/`、`docs-site/` 或首頁相關檔案有變更時，`.github/workflows/pages.yml` 先 `npm run build:site`、再 `npm run build:docs` 一起部署；PR 的 `docs-site` job 跑同一組建置。`docs-site/scripts/check-dist.mjs` 檢查建置結果：四語系頁面一致、站內連結與錨點都存在。

## 文件多語系（i18n）

介紹首頁與文件支援繁體中文（zh-TW，預設與主要來源）、英文（en）、日文（ja）、韓文（ko）。文件站的建置與內容結構見[文件站](#文件站)。管理介面的多語系另見[介面多語系](#介面多語系)。

| 內容 | 繁體中文 | 英文 |
|---|---|---|
| 介紹首頁 | `site/index.html` | `site/en/index.html` |
| README | `README.md` | `README.en.md` |
| 日文、韓文 | `site/ja/index.html`、`site/ko/index.html`、`scripts/pages/agents.ja.html`、`scripts/pages/agents.ko.html`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md`、`README.ja.md`、`README.ko.md`（文件連到各語系自己的文件站 `/docs/ja/`、`/docs/ko/`；更新紀錄頁與入門指南頁各語系都有自己的版本） | 同左，以英文版為翻譯來源 |
| 入門指南頁 | `scripts/pages/agents.zh.html` | `scripts/pages/agents.en.html` |
| 文件 | `docs/*.md` | `docs/en/*.md`（同檔名；日文 `docs/ja/*.md`、韓文 `docs/ko/*.md` 同檔名，以英文版為翻譯來源，連結改指向各語系的文件站） |
| 變更紀錄 | `CHANGELOG.md` | `CHANGELOG.en.md`（版本標題與條目數要一致，以繁體中文為準；日、韓文版的 `CHANGELOG.ja.md`、`CHANGELOG.ko.md` 同樣要與之一致） |

**改中文時要同步其他三個語系。** 新增、改名或刪除 `docs/*.md` 時，`docs/en/`、`docs/ja/`、`docs/ko/` 同名檔一併處理（四語系頁數必須一致）；新增或調整介紹首頁的區塊（`id`）時，兩個語系都改。英文要自然、技術用語準確，不逐字直譯；程式碼、指令、設定欄位、檔名不翻，管理介面的按鈕名稱在英文文件中翻成英文。

**翻譯流程**：先改繁體中文（主要來源）→ 同步英文 → 依英文版翻日文、韓文（技術名詞、指令、程式碼維持原文，按鈕名稱用各語系介面的字串，見 `src/ui/i18n/<code>.mjs`）→ 補 frontmatter `title` 與標題連結的錨點 → 本機 `npm run build:pages` 確認，再跑 `node --test test/`。截圖不另拍：繁中頁用繁中截圖，英日韓頁共用英文截圖。

- **用語**：繁體中文用台灣用語，固定譯法見[術語表](glossary.md)，新增詞彙先補術語表再寫文件。
- **語言切換**：文件站頁首有語言選單，不需要頁內連結；原始檔第一行（給 GitHub 讀者）最後的連結指向其他語系的對應頁；英文文件第一行是 `[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../<檔名>)`。
- **錨點**：各語系標題不同，所以各語系文件內的連結要指向該語系文件的錨點，不可沿用中文錨點。
- **檢查**：`test/i18n.test.mjs` 確認每份 `docs/*.md` 都有 `docs/en/` 對應檔（反之亦然）、兩語系的導覽表列數與順序一致、介紹首頁兩語系的區塊 `id` 與連結數量一致、語言切換連結存在；`test/changelog.test.mjs` 會建置網站，確認四個語系的每個頁面都在、每頁的語言選單都指向其他三個語系的同一頁、建置結果沒有壞連結也沒有掉到別的語系；`test/docs-links.test.mjs` 同樣檢查各語系文件的連結與錨點（含 README、介紹首頁指向文件站的網址）；`test/docs-site.test.mjs` 確認四語系頁面齊全、frontmatter 標題與 H1 一致、側欄涵蓋所有頁面；CI 的 `docs-site` job 再檢查建置結果的站內連結。漏翻時測試會失敗。

## 介面多語系

管理介面（`src/ui/index.html`）支援繁體中文（`zh-TW`，基準語系）、英文（`en`）、日文（`ja`）、韓文（`ko`）。

- **字串**：全部在 `src/ui/i18n/<code>.mjs`（`export default` 的扁平物件，`{name}` 是參數，`xxx.one` 是英文單數形）；程式用 `t('key', { 參數 })`（`src/ui/i18n.mjs`），靜態 HTML 用 `data-i18n="key"`、`data-i18n-attr="屬性:key,…"`。`src/ui/stackstate.mjs`、`src/ui/headerstate.mjs`、`src/ui/notify.mjs` 也走 `t()`，測試預設語言是 `zh-TW`，斷言維持中文。
- **新增或修改字串**：先改 `zh-TW.mjs`，再補另外三個語系；日文、韓文用自然的介面用語，不逐字直譯；術語依 `src/ui/i18n/GLOSSARY.md` 固定。數字用 `Intl`（`num()`、`Intl.DateTimeFormat`），不要手拼；port、版本號這類識別值不要經過格式化。
- **語言選擇**：預設依 `navigator.languages`（中文都歸 `zh-TW`，都不認得用 `en`），選擇記在 `localStorage` 的 `devhub.lang`；切換時整塊重畫並設定 `<html lang>`。
- **外觀（系統／淺色／深色）**：邏輯在 `src/ui/theme.mjs`（選項、讀寫 `localStorage` 的 `devhub.theme`、套用到 `<html data-theme>`），按鈕與選單在頁首。「系統」不設 `data-theme`，由 `tokens.css` 的 `prefers-color-scheme` 決定，所以作業系統切換時即時跟上；選淺色或深色才寫入 `data-theme`（`tokens.css` 已有兩組同名 token）。`index.html` 的 `<head>` 在樣式表之前有一小段行內程式讀同一個鍵，避免載入時閃一下錯的主題，改鍵或規則時兩處一起改（`test/theme.test.mjs` 檢查）。新增元件只用語意 token，不寫死顏色；Log 停靠固定是深色終端機材質，在 `#drawer` 內覆寫語意色。
- **伺服器訊息**：`HttpError` 的 `message` 維持繁體中文（CLI、MCP、API 與 agent 都讀它）；常見的使用者可見錯誤額外帶 `{ code, params }`（`HttpError(status, message, { code: 'svcNotFound', params: { key } })`），介面用 `err.<code>` 翻譯，沒有對應 key 就顯示原訊息。新增有 `code` 的錯誤時，四個語系都要補 `err.<code>`，`zh-TW` 的文字要與 `message` 同文。
- **檢查**：`test/i18n-ui.test.mjs` 要求四個語系的 key 與 `{參數}` 一致、程式用到的 key 都存在、介面程式碼（註解除外）沒有寫死的中文（例外見該檔 `ALLOW`）、`HttpError` 的 `code` 都有翻譯。
- **介面截圖兩套**：只準備兩套，不為日文、韓文另拍。
  - 繁中介面圖：`docs/*.png`、`site/img/*.png`（維持原路徑），給 `README.md`、`docs/*.md` 與繁中首頁。
  - 英文介面圖（介面語言切到 `en`）：`docs/images/en/*.png`、`site/img/en/*.png`，給 `README.en.md`、`README.ja.md`、`README.ko.md`、`docs/en/*.md` 與英文、日文、韓文首頁共用；日韓頁的 alt 文字仍依各頁語系撰寫。
  - 兩套用相同的示範資料、畫面、狀態、淺深色與尺寸（首頁圖的 `width`／`height` 屬性要與檔案一致）。示範資料用中性名稱（`acme-shop`、`Shop DB`），不放真實專案名稱、使用者路徑或網域。
  - 代理說明頁（`no-route.png`、`proxy-error.png`）由伺服器依瀏覽器語言輸出四語系，截圖同樣只拍繁中與英文兩套（以 `Accept-Language` 或 `src/server/proxypages.mjs` 直接產生頁面後擷取）。
  - **重拍流程**：介面有可見變化時兩套都要重拍。以暫存設定（`DEVHUB_CONFIG`、`DEVHUB_STATE_DIR`、`DEVHUB_PORT`、`DEVHUB_PROXY=off`）另起一個 devhub，搭配 `test/testdata/fakepodman.mjs`（容器）與假的 `orca`／`npm`；`localStorage` 的 `devhub.lang` 設 `zh-TW` 或 `en` 切換介面語言；用瀏覽器自動化依原圖尺寸擷取，儲存對話框以對話框底部裁切。拍完用 `node --test test/i18n.test.mjs` 檢查。
  - **檢查**：`test/i18n.test.mjs` 確認每張繁中截圖都有英文版、英日韓頁面與 README 不引用繁中截圖、繁中頁面不引用英文截圖。新增截圖時兩套一起加。

## 發布與升版

plugin 使用者的自動更新與手動更新都以 **plugin 的 `version` 字串**判斷有沒有新版，版本沒變就不更新（實測：只改內容不升版，`claude plugin update` 回報 already at the latest version）。所以任何要讓使用者拿到的異動（程式、skill、指令、hook）都要升版：

1. 同步修改 `package.json`、根目錄 `plugin.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`、`.antigravity-plugin/plugin.json`、`orca-plugin.json`、`packages/installer/package.json`（npm 安裝器）的 `version`；測試（`test/plugin.test.mjs`、`test/installer.test.mjs`）會檢查七者一致。
2. `.claude-plugin/marketplace.json` 的 plugin 項目不寫 `version`，以免與 `plugin.json` 兩處不一致而互相蓋掉。
3. 遠端版本檢查（`src/cli/pluginupdate.mjs`）以 `main` 上的 `.claude-plugin/plugin.json` 與 `package.json` 為準（用 `fetch` 讀 `raw.githubusercontent.com`，失敗退回 git shallow fetch），所以 `main` 上的 `version` 必須等於已釋出的版本：只在準備釋出時才升版。升版時一併在 `CHANGELOG.md` 與 `CHANGELOG.en.md` 補上條目，推上 `main` 使用者才會收到提示。
4. 釋出：合併到 `main` 後不必手動打 tag。`test` workflow 在 `main` 的 push 上三平台全綠，且 `package.json` 版號還沒有 `v<版本>` tag 時，`.github/workflows/release.yml`（`workflow_run` 觸發）會檢查七處版本一致、`CHANGELOG.md` 有該版段落、`npm test`，再在同一個 workflow 內建立 tag 與 GitHub Release（說明取 `CHANGELOG.md` 該版段落；用 `GITHUB_TOKEN` 建的 tag 不會再觸發其他 workflow，所以不能分成兩個 workflow）。同版號已有 tag、或該次提交只改 `site/` 時略過；`contents: write` 只給最後的 publish job。失敗（測試紅、版本不一致、CHANGELOG 缺段落）就不發布，修好後重新跑 `test` 即可。仍可手動打 tag `vX.Y.Z` 並推送，走同一組檢查。Claude Code 不要求 tag，tag 只用來 pin（`vantist/DevHub#v0.7.0`）與 Release 紀錄。
   - **npm 安裝器**：建立 Release 後，同一個 workflow 的 `npm` job 以 npm Trusted Publishing（OIDC，`id-token: write`）發佈 `packages/installer` 為 `@vantist/devhub`，自動附 provenance，不使用長期 `NPM_TOKEN`。repo 變數 `NPM_PUBLISH` 不是 `true` 時整個 job 略過；job 設 `continue-on-error`，npm 失敗不影響 tag 與 Release，修好後重跑該 job。該版本已在 npm 上時略過，所以重跑是安全的。
   - **啟用 npm 發佈（擁有者一次性設定）**：① 在 npm 建立或確認 `vantist` 帳號擁有 `@vantist` scope，帳號開 2FA；② trusted publisher 只能設在已存在的套件上，所以先在 `packages/installer` 手動 `npm publish --access public` 一次（2FA 驗證）；③ npm 套件設定 → Trusted Publisher → GitHub Actions：Organization or user `vantist`、Repository `DevHub`、Workflow filename `release.yml`、Environment 留空；④ 同頁 Publishing access 改為「Require two-factor authentication and disallow tokens」；⑤ GitHub repo → Settings → Secrets and variables → Actions → Variables 新增 `NPM_PUBLISH` = `true`。
5. 使用者端的更新機制見[自動更新](agents.md#自動更新)。

### 撰寫更新紀錄

`CHANGELOG*.md` 的讀者是**使用者**，不是開發者：

- **面向使用者**：每條用使用者看得懂的話說明「新增／改善／修正了什麼」、對使用者的影響與需要做的事（要不要重啟 devhub 伺服器、要不要重開 agent session、設定檔會不會轉換、行為有沒有變更）。**不寫實作細節**：檔名、函式與模組名稱、`coreVersion`／`schemaVersion`、內部資料結構、測試怎麼寫都不放。使用者要用到的指令、設定欄位與連到文件的連結可以留。
- **版本標題帶發布日期**：`## 0.14.1 — 2026-12-01`（四語系一致，由新到舊）。日期是打 tag 發布的那天；PR 階段先填預定日期，**打 tag 前確認日期**，不同就改。舊格式（沒有日期）與 Keep a Changelog 的 `## [0.14.1] - 2026-12-01` 仍可解析。
- **升級須知**：每版開頭一段，粗體寫清楚「**需要重啟 devhub 伺服器**」或「**不需重啟**」（`src/cli/pluginupdate.mjs` 與管理介面依粗體的「需要重啟」判斷，英文為 `requires restarting`，日、韓文為「…再起動が必要」「…재시작해야 합니다」）。核心變更要升 `coreVersion`，但紀錄裡只寫「需要重啟」，不寫版本數字。
- **每一條附出處，寫 PR 編號**：條目以粗體標題開頭（管理介面與 CLI 的摘要取這段），結尾附 `(#PR編號)`，例如 `- **新增 X**：說明。 (#30)`。PR 合併前不知道 squash 後的 commit hash，所以不手寫 hash：網站建置（`scripts/build-site.mjs`）用 `git log` 對照 commit 標題結尾的 `(#N)`，轉成 `` ([`abc1234`](commit 連結)) ``；管理介面與 CLI 沒有 git，連到 PR 頁；查不到（PR 還沒合併、淺層 clone）時網站也退而連到 PR 頁。因此 PR 標題（squash 後即 commit 標題）必須保留 GitHub 自動加上的 `(#N)`。已發布的舊版本已寫成明確的 commit 連結，不必改。
- **只允許 DevHub repo 的連結**：管理介面顯示更新內容時，連結只接受 `github.com/vantist/DevHub` 的 commit、PR、Release 與檔案，其他網址只顯示文字。
- **四語系同步**：改 `CHANGELOG.md` 後，同步 `CHANGELOG.en.md`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md`（版本標題、日期、條目數一致；`(#N)` 與連結原樣照抄，不翻）。`test/changelog.test.mjs` 檢查標題日期、每條都有出處、不出現 `coreVersion` 字樣。

### 發布前相容與 migration 檢查清單

更新要不要重啟 devhub 伺服器，由 `package.json` 的 `devhub` 欄位宣告：`coreVersion`（整數）、`coreHash`（核心檔案內容雜湊）、`configSchema`、`stateSchema`（`services.json`、`state.json` 的格式版本）。**核心檔案**是 `devhub.mjs` 往下 `import` 到的 `.mjs`（`node scripts/core-hash.mjs` 會列出）；介面（`src/ui/`）、CLI、MCP、hook、skill 不算。

1. **改了核心檔案**：執行 `node scripts/core-hash.mjs --bump`（`coreVersion` +1、更新 `coreHash`）。`test/release.test.mjs` 比對雜湊，忘了升就失敗。只改介面、CLI、文件不必升，使用者更新後不用重啟。
2. **改了設定檔或狀態檔的格式**（新增、改名、搬移欄位）：在 `src/server/migrate.mjs` 加一個 migration、把 `CONFIG_SCHEMA`／`STATE_SCHEMA` 加一，再執行 `--bump`（它也會寫入 `configSchema`、`stateSchema`，更新提示據此告知「會自動轉換設定」）。migration 必須冪等、不改傳入物件；舊格式的 fixture 放 `test/fixtures/legacy/`，`test/migrate.test.mjs` 逐一確認載入、冪等、轉換前後行為不變。
3. **舊版相容**：伺服器載入舊格式時自動轉換並先備份成 `<檔名>.bak-<時間>`；遇到比自己新的格式拒絕啟動、不寫入、提示升級。不要在 migration 之外另寫臨時的舊欄位相容（`readyCmd`、`rewriteHeaders` 已收進 migration）。
4. **管理 API**：新增欄位與新 API 不必升協定版本，但新 CLI 呼叫新 API 遇到舊伺服器要得到清楚訊息（已統一處理：404「找不到 API」→ 請 `devhub server restart`）；移除或改變既有 API 語意才升 `API_VERSION`（`src/shared/release.mjs`），並用 `MIN_CLI_API` 決定舊 CLI 是否還被接受（舊 CLI 得到 426 與更新指引）。
5. **驗證**：`node --test test/`（含 `test/update-flow.test.mjs`：模擬兩個 plugin 版本目錄，驗證只改介面不重啟、核心有變才提示重啟且受管程序 pid 不變、舊格式自動轉換、較新格式拒絕）。有 Windows 行為改動時另依 [windows-acceptance.md](windows-acceptance.md) 實機驗收。
6. 升版與 `CHANGELOG.md`、`CHANGELOG.en.md`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md` 四個語系的變更紀錄照上面的流程，寫法見[撰寫更新紀錄](#撰寫更新紀錄)（版本標題、日期與條目數必須一致，`test/changelog.test.mjs` 會檢查）；變更紀錄註明這次更新「需不需要重啟」與「會不會轉換設定」。
