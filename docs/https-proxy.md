---
title: "HTTPS 反向代理"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/https-proxy.md)

# HTTPS 反向代理

目錄：[概觀](#概觀)・[Cloudflare](#cloudflare)・[DuckDNS](#duckdns)・[本機 CA（不用 Let's Encrypt）](#本機-ca不用-lets-encrypt)・[自備憑證](#自備憑證)・[進階路由](#進階路由)・[設定面板](#設定面板)・[公司 proxy](#公司-proxy)・[從既有反向代理遷移](#從既有反向代理遷移)・[疑難排解](#疑難排解)・[限制](#限制)

## 概觀

同一個程序監聽 443／80，依路徑前綴（或子網域）把請求轉送到各服務，瀏覽器端支援 HTTP/2，並用 Let's Encrypt 憑證（DNS-01）自動申請與續期，不需要另外裝 Caddy、nginx。服務的路徑、port 與 `stripPrefix` 見 [configuration.md](configuration.md)；綁定 443／80 的作業系統差異見 [getting-started.md](getting-started.md#綁定-443-與-80)。

憑證有三種模式，以 `tls.mode` 選擇（沒寫＝`letsencrypt`，舊設定不用修改）：

| `tls.mode` | 憑證來源 | 需要 |
|---|---|---|
| `letsencrypt`（預設） | Let's Encrypt，DNS-01 驗證，自動申請與續期 | 網域加 DNS 供應商 token：**Cloudflare**（網域託管在 Cloudflare）或 **DuckDNS**（免費的 `<name>.duckdns.org`） |
| `local-ca` | devhub 自己產生根 CA 並簽發伺服器憑證，到期前自動重簽 | 不需要網域或 token；根 CA 要在你的機器上安裝信任一次（備案，見下方建議順序） |
| `custom` | 你自備的憑證與私鑰檔 | 兩個 PEM 檔；devhub 不續期，換檔即可 |

### 建議順序

| 順序 | 情況 | 模式 |
|---|---|---|
| 1 | 沒有網域 | [DuckDNS](#duckdns)（免費，`tls.mode` 維持 `letsencrypt`） |
| 2 | 有自己的網域 | [Cloudflare](#cloudflare)（`tls.mode` 維持 `letsencrypt`） |
| 3 | 離線，或公司網路擋外連 | [本機 CA](#本機-ca不用-lets-encrypt)（備案） |

DuckDNS 與 Cloudflare 的憑證是公開信任的，瀏覽器、Firefox、Node.js 都不必另外安裝信任，macOS 與 Windows 全程不需要 sudo。`local-ca` 要在每台機器安裝一次根 CA 信任（部分平台需要 sudo，Firefox 另外匯入），所以放在最後。

| | DuckDNS | Cloudflare | `local-ca` |
|---|---|---|---|
| 需要 sudo | 否 | 否 | 視平台：macOS 系統鑰匙圈與 Linux 需要，Windows 目前使用者不需要 |
| 需要對外網路 | 申請與續期時 | 申請與續期時 | 否 |
| 需要 token | 是（DuckDNS） | 是（Cloudflare API token） | 否 |
| 需要自己的網域 | 否 | 是 | 否 |
| 可能要改 `/etc/hosts` | 可能：公開網域解析到 `127.0.0.1` 可能被 DNS rebinding 防護擋下，見 [troubleshooting.md](troubleshooting.md) | 同左 | 否：搭配 `dev.localhost` 時瀏覽器一律解析到本機 |
| 憑證進 CT 公開紀錄 | 是（主機名稱會公開可查） | 是 | 否 |
| 需要安裝根 CA 信任 | 否 | 否 | 是（Firefox 另外匯入） |

**與 443／80 無關的 sudo**：這張表只談憑證。Linux 一般使用者不能綁 1024 以下的 port，無論哪種憑證模式都一樣：擇一做一次 `setcap`（只授權該 node），或用 `DEVHUB_HTTPS_PORT` 改用高號 port（網址要帶 port，例如 `https://dev.example.com:8443/<path>`）；macOS、Windows 不需 sudo。細節見 [getting-started.md](getting-started.md#綁定-443-與-80)。

不設 `proxy.host` 就不啟用代理，其餘功能照常，管理介面仍可用 `http://127.0.0.1:4999`。

開機順序是先起代理再起管理 API，所以代理失敗不影響 `127.0.0.1:4999`。

## Cloudflare

給沒有任何既有環境的新成員。

1. **自備網域**：準備一個網域或子網域，例如 `dev.example.com`，DNS 託管在 Cloudflare。
2. **DNS 指到本機**：新增 A 記錄 `dev.example.com` → `127.0.0.1`（關閉 Cloudflare 代理，灰色雲朵）。這樣瀏覽器會連到你自己的機器。
3. **建立 Cloudflare API token**：Cloudflare 後台 → My Profile → API Tokens → Create Token → Create Custom Token，權限：
   - Zone → Zone → Read
   - Zone → DNS → Edit

   Zone Resources 限定該網域所在的 zone。建立後複製 token（只會顯示一次）。

   > token 是你自己的機密：直接填在管理介面的「設定」（見[設定面板](#設定面板)），或用下一步自己在終端機建立 env 檔。不要貼給 agent，agent 也不會向你索取。
4. **建立 cf.env**：

   ```sh
   mkdir -p ~/.config/devhub
   printf 'CLOUDFLARE_API_TOKEN=<your-token>\n' > ~/.config/devhub/cf.env
   chmod 600 ~/.config/devhub/cf.env
   ```

   格式為單行 `CLOUDFLARE_API_TOKEN=<token>`。檔案請維持 600 權限，且不要放進任何 repo。也可改設環境變數 `CLOUDFLARE_API_TOKEN`。
5. **設定 proxy.host**：在 `services.json` 填 `"proxy": { "host": "dev.example.com", … }`，重啟 devhub。第一次啟動會自動申請憑證，約需數十秒（頁首 Proxy 列顯示進度）。
6. 之後以 `https://dev.example.com/<path>` 存取各服務。
7. 若瀏覽器打不開（網域解析到 127.0.0.1 被 DNS rebinding 防護擋下），在 hosts 檔加一行 `127.0.0.1 dev.example.com`（macOS／Linux 是 `/etc/hosts`，Windows 是 `C:\Windows\System32\drivers\etc\hosts`），見 [troubleshooting.md](troubleshooting.md)。Cloudflare 的 A 紀錄 devhub 不會更新，請自己在 Cloudflare 的 DNS → Records 新增 `dev.example.com` 指向 `127.0.0.1`（Proxy status 選 DNS only）。

**憑證與續期**：憑證與 ACME 帳號金鑰存於 `certDir`（預設 `~/.config/devhub/certs/`，目錄 700、金鑰 600）。啟動時距到期還超過 30 天就沿用；devhub 執行期間每 12 小時檢查一次，快到期時自動續期並熱更新，不需重啟。頁首 Proxy 列顯示到期日，並提供手動續期（兩段式確認）。Let's Encrypt 對同一網域有速率限制（每週 5 張重複憑證），手動續期請節制。Token 只在申請當下讀取，不記錄、不顯示、不寫入其他檔案。

## DuckDNS

沒有自己的網域時，可用 [DuckDNS](https://www.duckdns.org) 的免費子網域，例如 `<name>.duckdns.org`，名稱可自訂。

**不需要外網連入**：DuckDNS 的 A 紀錄指到 `127.0.0.1`，瀏覽器只會連到你自己的機器；只需要本機能**連出**到 `duckdns.org` 與 Let's Encrypt。拿到憑證後 90 天內可離線使用，但續期（到期前 30 天起，每 12 小時檢查）時需要能連出。

1. **註冊並建立子網域**：到 <https://www.duckdns.org> 以 GitHub、Google 等帳號登入，在 domains 欄位輸入想要的名稱（如 `<name>`），按 add domain。
2. **把 IP 設成 127.0.0.1**：不用自己做。devhub 預設（`tls.duckdnsSetIp`，沒寫視為 `true`）在測試連線與申請憑證時，發現 A 紀錄不是 `127.0.0.1` 就自動設定並等待生效。只有這個子網域另作他用時才在進階區塊關閉；關閉後 devhub **不會更新你的 DNS 記錄**，請自己在該網域列的 current ip 填 `127.0.0.1`，按 update ip。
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

   `proxy.host` 必須是單層的 `<name>.duckdns.org`，否則 Proxy 膠囊的 popover 會顯示原因。`tls.duckdnsEnvFile` 可改 env 檔位置，`tls.duckdnsSetIp`（預設開啟，自動設定 A 紀錄）見上。
5. **首次啟動**：`node devhub.mjs`。devhub 會設定 DuckDNS 的 TXT 紀錄，等公開 DNS（1.1.1.1、8.8.8.8）查得到才通知 Let's Encrypt 驗證，通常數十秒；最多等約 3 分鐘，逾時會在 Proxy 列顯示錯誤。完成後以 `https://<name>.duckdns.org/<path>` 存取。若打不開，見 [troubleshooting.md](troubleshooting.md) 的 hosts 檔。

**限制與安全**：DuckDNS 一個網域只能有一筆 TXT 紀錄，所以同一個網域不要同時有兩個 devhub 在申請憑證。token 只在申請與續期時讀取，Log、介面、錯誤訊息與請求網址（Proxy Log 內的記錄）一律以 `token=***` 遮蔽。

## 本機 CA（不用 Let's Encrypt）

備案：離線或公司網路擋外連時使用。`tls.mode` 設為 `local-ca`，devhub 首次啟動時自己產生一個根 CA，並用它簽發 `proxy.host` 的伺服器憑證。**不需要網域、DNS token，也不需要連外**，做法與 [mkcert](https://github.com/FiloSottile/mkcert)、Caddy 的 internal issuer 相同。

```json
"proxy": { "host": "dev.localhost" },
"tls": { "mode": "local-ca" }
```

1. **選主機名稱**：`dev.localhost`（或任何 `*.localhost`）最省事，瀏覽器依 RFC 6761 一律解析到本機，不必改 hosts；也可用自訂網域（如 `devhub.test`、`dev.corp.example`），只要 DNS 或 `/etc/hosts` 指向 `127.0.0.1`。
2. **啟動 devhub**：會在 `~/.config/devhub/ca/`（Windows 為 `%APPDATA%\devhub\ca\`）建立 `rootCA.pem`（根憑證，10 年）與 `rootCA-key.pem`（私鑰，權限 600，目錄 700），伺服器憑證放在 `certs/local-ca/`。
3. **安裝信任**（只做一次）：

   ```sh
   devhub ca path     # 印出 rootCA.pem 的路徑
   devhub ca trust    # 印出各平台的安裝指令
   ```

   指令只印出來，**由你自己執行**：devhub 不會自動提權，也不會改動系統信任。macOS 用 `security add-trusted-cert`（系統鑰匙圈需要 sudo，登入鑰匙圈不用）、Linux 用 `update-ca-certificates`／`update-ca-trust`（需要 sudo）或 `certutil` 寫入 Chrome／Firefox 的 NSS 資料庫、Windows 用 `certutil -addstore`（目前使用者不需系統管理員）。Node.js 程式不讀系統信任，另設 `NODE_EXTRA_CA_CERTS=<rootCA.pem 路徑>`。設定面板選「本機 CA」也會顯示同樣的路徑、指紋與指令。
4. 開啟 `https://dev.localhost/<path>`。

![設定面板：本機 CA](tls-local-ca.png)

- **憑證內容**：ECDSA P-256；伺服器憑證 365 天，涵蓋 `proxy.host`、`*.<host>`、`localhost`、`*.localhost`、`127.0.0.1`、`::1`，以及 `proxy.domains` 的每個網域與 `*.<網域>`；到期前 30 天自動重簽並熱更新（與 Let's Encrypt 相同的 12 小時檢查）。根 CA 或主機名稱換掉時，舊的伺服器憑證會被偵測並重簽。
- **根 CA 私鑰就是信任錨**：誰拿到 `rootCA-key.pem`，就能簽發你機器會信任的任何網站憑證。它只存在 CA 目錄，不會出現在 Log、管理 API、CLI 輸出或 repo；請勿複製到別台機器、不要放進同步資料夾或備份到雲端。devhub 不設 Name Constraints，所以只在自己的開發機安裝信任，不要發給同事。
- **CA 檔案不完整或過期**：只剩一個檔、憑證與私鑰不成對、根 CA 過期時，devhub 會拒絕啟動代理並說明，不會自動重建（重建會讓已安裝的信任失效）。要重建就先刪掉 `ca/` 內的兩個檔，再重新安裝信任。
- **切換回 Let's Encrypt**：面板或 `devhub tls apply --yes --set mode=letsencrypt --reissue` 會依原本的設定重新申請（有次數限制，需二次確認）；切到 `local-ca` 不需要，因為不對外申請。
- 根 CA 不會自動從系統信任中移除：不用時依 `devhub ca trust` 列出的移除指令清掉。

## 自備憑證

已經有公司內部 CA 簽的憑證、或自己用 mkcert／openssl 產生的檔案：

```json
"proxy": { "host": "dev.corp.example" },
"tls": { "mode": "custom", "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key" }
```

- 兩個檔都要是 PEM；私鑰必須未加密。啟動與每 12 小時檢查時會重讀：私鑰與憑證成對、尚未過期、涵蓋 `proxy.host`（SAN），任一不符就在 Proxy 列顯示原因；沒涵蓋某個[額外網域](#額外網域)時只有該網域標示「憑證未涵蓋」。**devhub 不續期**：換了檔案後，12 小時內自動熱更新，或按手動續期立即重讀。
- 路徑只接受家目錄底下。設定面板的「測試連線」會做同樣的檢查。
- 憑證的信任由簽發它的 CA 決定；若是自簽 CA，一樣要在機器上安裝信任（`devhub ca trust` 只處理 devhub 自己產生的根 CA）。

## 進階路由

全部選填、寫在服務上；沒設定的服務行為與過去完全相同。欄位一覽見 [configuration.md](configuration.md#欄位說明)，介面在服務編輯器的「進階路由」區塊（預設收合，有設定時自動展開）。

```json
"shopApi": { "path": "/shop-api", "port": 5001, "stripPrefix": true },
"docs":    { "host": "docs", "path": "/", "port": 5002 },
"legacy":  { "path": "/old", "port": 5003, "rewritePrefix": "/v2", "timeout": 30,
             "requestHeaders": { "X-Env": "dev", "Cookie": null }, "responseHeaders": { "X-Frame-Options": null } }
```

![編輯服務的進階路由欄位](route-options.png)

- **子網域（`host`）**：`"host": "docs"` 展開成 `docs.<proxy.host>`，也可寫完整名稱。與路徑前綴並存：`path: "/"` 代表該主機名稱底下全部路徑，也可只寫 `/docs` 這類前綴。有 `host` 的服務只在該主機名稱上生效且優先；沒寫 `host` 的服務對所有主機名稱生效（同過去），[額外網域](#額外網域)除外。同一個 `path` 可在不同 `host` 重複使用。要讓不相關的網域有自己的憑證並與其他服務隔離，見[額外網域](#額外網域)；依 port 分流見[額外 listener](#額外-listener)；後端只綁 `[::1]` 見[上游位址](#上游位址)。
  - **憑證要涵蓋子網域**：`local-ca` 已含 `*.<proxy.host>`，不用做任何事；`custom` 需自備含萬用字元（`*.<host>`）或各子網域的憑證；**`letsencrypt` 模式 devhub 只申請 `proxy.host` 單一名稱，不含萬用字元，子網域會憑證錯誤**，請改用 `local-ca`。不內建申請萬用字元憑證，因為 DuckDNS 一個網域只能有一筆 TXT 紀錄，同時驗證 `host` 與 `*.host` 會失敗，Cloudflare 以外的行為也無法保證。
  - 子網域要解析到 `127.0.0.1`：`*.localhost` 瀏覽器一律解析到本機；自訂網域需 DNS 萬用字元或逐一寫 `/etc/hosts`。
- **路徑**：`stripPrefix: true` 轉送前去掉 `path`；`rewritePrefix: "/v2"` 把 `path` 換成 `/v2`（`/shop/x` → `/v2/x`），兩者擇一。設了其中一個時，瀏覽器開沒有結尾斜線的 `/shop`（GET／HEAD 且 `Accept` 含 `text/html`）會 302 導向 `/shop/`（保留 query、不快取），頁面的相對資源才會落在前綴底下，不會跑到網域根目錄而 404；API、curl、POST 照常轉送。`proxy.rules` 有對應規則時以規則為準。
- **標頭**：`requestHeaders`、`responseHeaders` 是 `{名稱: 值}`，值為 `null` 表示移除（名稱不分大小寫）；`responseHeaders` 的值也可以是 `[{from, to}]`＝把既有標頭值中的子字串換掉（標頭不存在就略過，例如 `"Content-Security-Policy": [{ "from": "frame-src 'self'", "to": "frame-src 'self' https://x" }]`）。舊欄位 `rewriteHeaders` 仍可讀，會自動併入 `responseHeaders`（同標頭以 `responseHeaders` 為準）。請求標頭在 X-Forwarded-* 之後套用，所以也能覆寫它們。
- **Host 與 X-Forwarded-\***：預設保留瀏覽器的 `Host`，並覆寫 `X-Forwarded-For／Proto／Host`（不信任用戶端帶來的值）。`changeOrigin: true` 把上游的 `Host` 改成 `127.0.0.1:<port>`（原本的 Host 仍在 `X-Forwarded-Host`）；`xForwarded: false` 完全不送 `X-Forwarded-*`。
- **逾時**：`timeout: 30`（秒）＝上游連續 30 秒沒有任何資料就回 504 並中斷。是「閒置」逾時，所以持續有資料的串流不受影響；但 SSE 若超過這段時間沒有心跳會被中斷。不適用於 WebSocket。沒設就不逾時。
- **WebSocket 與 SSE**：WebSocket upgrade 原樣轉送（HMR 可用，路徑改寫與標頭設定同樣生效），SSE 與其他串流回應逐筆即時送達，不緩衝。
- **HTTP/2**：同一個 443 依 ALPN 協商，瀏覽器用 `h2`，WebSocket 走 HTTP/1.1；後端永遠是 HTTP/1.1。`curl --http2` 可驗證。
- **沒有對應的服務（404）**：瀏覽器（`Accept` 含 `text/html`）看到說明頁，列出目前設定的服務路徑與狀態（可點擊）、開啟管理介面的按鈕與「新增服務」的做法；只列路徑、服務名稱與狀態，不含 port 或設定值，宣告了 `host` 的服務只在該主機名稱上列出。`server.adminViaProxy` 關閉（`/devhub/` 回 404）時改為提示本機網址 `http://127.0.0.1:4999`。其他用戶端（API、curl）仍是 `<host> dev proxy: no route` 純文字與 404。**根路徑 `/`**：把 `/` 配給服務時，`/` 一律由該服務回應，這頁不會出現；沒有服務佔用 `/` 時，瀏覽器開網域首頁（`https://<proxy.host>/`）會 302 導向管理介面 `/devhub/`（`server.adminViaProxy` 預設開啟）；已關閉時改顯示這頁，說明管理介面在 `/devhub/`、需先在「設定」勾選「允許經代理網域（/devhub/）開啟管理介面」（或 `devhub server proxy-admin on`），目前可用 `http://127.0.0.1:4999`。導向是 302 且不快取，之後把 `/` 配給服務立即生效；curl 等非瀏覽器請求與 `/` 以外的路徑不導向。

![沒有對應服務時的說明頁](no-route.png)

- **後端沒啟動**：瀏覽器看到說明頁，列出服務名稱、devhub 看到的狀態（未啟動／啟動中／建置中／停止中）與「開啟 devhub 啟動服務」按鈕；其他用戶端（API、curl）仍是原本的純文字 502，逾時是 504。
- **一鍵啟動並回來**：按下按鈕會開啟管理介面並直接詢問「要用這個 worktree 啟動 <服務> 嗎？」（預設目前選的 worktree，可改選）；確認後立即啟動，並回到原本的網址（路徑與查詢字串都保留）。取消詢問、改在服務列手動啟動也一樣：服務一啟動就自動回到原頁面，按「不要返回」可取消。`server.adminViaProxy` 關閉時按鈕改開本機的 `http://127.0.0.1:4999`。
- **自動偵測**：GET 請求遇到連不上的後端時，說明頁會自己偵測服務狀態並顯示進度，服務一可連線就自動轉過去；啟動失敗顯示原因與「看 Log」連結並停止偵測（詳細原因只回給本機瀏覽器）。偵測請求帶 `X-Devhub-Probe: 1`，由代理自己回答、不轉給後端；間隔 1 秒起逐步拉長到 10 秒，分頁在背景時 30 秒一次，15 分鐘後停止。逾時（504）與非 GET 的錯誤頁不偵測。
- **安全性**：確認與啟動都在管理介面完成，說明頁不呼叫管理 API，管理 API 的 Host／Origin／Sec-Fetch-Site 檢查、`server.adminViaProxy` 與 token 都不變；說明頁的 CSP 只允許那段內嵌偵測腳本（以雜湊鎖定）連回同源。回到原頁的網址只接受 https 的代理網域、它的子網域、服務宣告的 `host`、[額外網域](#額外網域)與[額外 listener](#額外-listener) 的 port。
- **說明頁語言與樣式**：以瀏覽器的 `Accept-Language` 顯示繁中、英、日、韓（任何中文歸繁中，都不認得用英文）；樣式與管理介面一致，頁面自含、不載入外部資源（後端沒回應頁只有內嵌的偵測腳本）。

![後端沒啟動時的說明頁](proxy-error.png)

![從說明頁到管理介面時的啟動詢問](proxy-launch.png)

`proxy.rules` 的 `proxy` 規則也接受 `rewritePrefix`、`requestHeaders`、`responseHeaders`、`changeOrigin`、`xForwarded`、`timeout`。

**取捨**：參考 Caddy、Traefik、portless、nginx 的本機開發用法，只收「設定一兩行就夠、對本機開發有明確價值」的子集（子網域、改寫、標頭、逾時、HTTP/2、錯誤頁）。**不做**：同一路由多個上游／負載平衡（要輪詢不同 worktree 時直接用不同路徑或子網域各指一個服務）、HTTP/3、壓縮、快取、後端 TLS、正規表示式改寫與重試。

### 額外網域

`proxy.domains` 列出 `proxy.host` 以外的網域，每個網域各自持有憑證（依 SNI 選擇）。用來在本機重現正式環境「每個 FQDN 各自隔離」的形態，例如成品分享外殼與成品內容放在不同網域，不必另外跑一份反向代理。

```json
"proxy": { "host": "dev.example.com", "domains": ["share.example.dev"] },
"services": { "artifactShell": { "host": "share.example.dev", "path": "/", "port": 5100 } }
```

- **只服務明確宣告的服務**：額外網域上只比對 `host` 等於該網域的服務，沒寫 `host` 的服務不會出現在這裡（主網域照舊對它們開放）。管理介面 `/devhub/`、`/` 轉址到管理介面與 `proxy.rules` 只在主網域生效；額外網域上沒有服務比對到時回 404 說明頁，只列出該網域的服務。
- **驗證**：不能是 `proxy.host` 本身或它的子網域（例如 `api.<proxy.host>`，這類請直接寫在服務的 `host`），不能重複，也不接受 IP 位址；DuckDNS 模式下每個網域都要是 `<name>.duckdns.org`。錯誤訊息會指出是哪一筆。
- **憑證**：

  | `tls.mode` | 做法 |
  |---|---|
  | `letsencrypt` | 每個網域各申請一張，存在 `certDir/<網域>/`（主網域的位置不變）。新增時只申請新加入的網域、依序進行，需要二次確認（CLI 另加 `--reissue`）；續期逐一檢查。一個網域失敗（例如 DNS token 沒有該 zone 的權限）不影響主網域與其他網域，設定照樣寫入，Proxy 狀態標示失敗原因，之後可單獨重試（手動續期） |
  | `local-ca` | 重簽伺服器憑證，SAN 加入每個網域與 `*.<網域>`，熱更新，不需確認 |
  | `custom` | 沿用自備的那一張；沒涵蓋的網域在 Proxy 狀態顯示「憑證未涵蓋」，其他網域照常 |

- **移除**：從清單移除後不再提供該網域的憑證與路由；`certDir` 裡的憑證檔保留，之後加回來會沿用。
- **DNS**：每個網域都要解析到 `127.0.0.1`。DuckDNS 開著「自動把 A 紀錄設為 127.0.0.1」時，申請憑證會一併設定；Cloudflare 請自己新增 A 紀錄（DNS only），或寫進 hosts 檔。
- **設定方式**：設定面板主機名稱下方的「其他網域」（有值時自動展開，逐筆新增、移除）；CLI 用 `devhub tls apply --yes --set 'domains=["share.example.dev"]'`（`[]` 清空），MCP 用 `devhub_tls apply`，三者使用同一套驗證。
- **向下相容**：服務的 `host` 寫了不在 `proxy.domains` 裡的完整網域時照舊運作（沿用主憑證、不隔離），服務編輯器會提示「加到其他網域才會有自己的憑證和隔離」。沒有 `proxy.domains` 或值為 `[]` 時，行為與過去完全相同。

### 額外 listener

服務設了 `listen`，devhub 就在 `127.0.0.1:<listen>` 另開一個 HTTPS listener，這個服務只在該 port 生效、不在主 listener（443）上。用來重現「同一個網域、不同 port 分流」，例如 `https://dev.example.com:8444`。

```json
"services": {
  "artifactShell":   { "path": "/", "port": 5100, "listen": 8444 },
  "artifactContent": { "path": "/", "port": 5200, "listen": 8445 }
}
```

- 同一個 `listen` 的服務共用一個 listener，依 `path` 分流；設了 `listen` 的服務可用單獨的 `/` 當 `path`。路徑只在同一個 `listen`、`host` 與 `path` 時才算衝突。
- 一律綁 `127.0.0.1`（所有平台），把 `[::1]` 的同號 port 留給後端。
- 值須在 1024–65535，且不能是 devhub 自己的 port（管理 port 4999、`DEVHUB_HTTPS_PORT`、`DEVHUB_HTTP_PORT`）。
- **程式依 Host 的 port 判斷模式**（瀏覽器開 `:8444`、程式自己也聽 8444）：`listen` 與 `port` 寫同一個號碼，後端綁 `[::1]`，並設 `upstreamHost: "::1"`；devhub 占著 `127.0.0.1:8444`，沒設 `::1` 會轉回自己，存檔時就被拒絕。後端收到的 `Host` 是 `dev.example.com:8444`。

  ```json
  "services": { "artifactShell": { "path": "/", "port": 8444, "listen": 8444, "upstreamHost": "::1" } }
  ```

- 設定變更即時生效、不必重啟：新的 port 開啟，最後一個用到某個 port 的服務刪除後就關閉。
- 某個 port 被其他程式占用時，只有它標示「port 被占用」，主 listener 與其他 listener 照常；釋放後 `devhub proxy rebind`（或 Proxy popover 的「重新綁定」）重綁所有 listener。
- 額外 listener 不提供 80 轉址；管理介面、`/` 轉址與 `proxy.rules` 都不在這裡生效。
- 介面在服務編輯器「進階路由」的 `host` 同列（「listen port」），CLI 為 `devhub service update <服務> --set listen=8444`。

### 上游位址

`upstreamHost` 決定代理轉送到哪個本機位址：`127.0.0.1`（預設）、`::1` 或 `localhost`，其他值一律拒絕，避免代理變成對外跳板。HTTP、WebSocket 與「後端沒啟動」的偵測都用這個位址。後端只綁 `[::1]` 時（例如 ASP.NET Core 的 `applicationUrl` 是 `http://[::1]:5100`），轉送到預設的 `127.0.0.1` 會看到「後端沒啟動」，改設 `"::1"`；`devhub service suggest` 讀到這類 `launchSettings.json` 會自動預填。

```json
"services": { "api": { "path": "/api", "port": 5100, "upstreamHost": "::1" } }
```

介面在服務編輯器「進階路由」的「上游位址」下拉選單；CLI 為 `devhub service update api --set upstreamHost=::1`。`proxy.rules` 仍固定轉到 `127.0.0.1`。

### 代理狀態

頁首 Proxy popover 分兩段：「憑證」每個網域一列（到期日或錯誤原因），「監聽」每個 port 一個狀態點（`443/80` 主 listener 與每個 `listen`；被占用或錯誤時附原因）。`devhub proxy status` 與 MCP `devhub_proxy status` 回傳同樣的 `certs` 與 `listeners`。

![Proxy popover 的憑證與監聽狀態](proxy-status.png)

### 只轉送的路由

上游已自行啟動時，使用 `kind: "route"`。填寫 `port` 和 `path`，也可用主機名稱搭配 `path: "/"` 轉送整個網域。代理預設保留原始 Host。狀態只探測上游 TCP 是否可連線，組合啟動會略過這些路由。

```json
{
  "proxy": {
    "host": "dev.example.dev",
    "domains": ["share.example.dev", "content.example.dev"]
  },
  "services": {
    "share": { "kind": "route", "host": "share.example.dev", "path": "/", "port": 443, "upstreamHost": "::1" },
    "content": { "kind": "route", "host": "content.example.dev", "path": "/", "port": 443, "upstreamHost": "::1" }
  }
}
```

兩條路由都會轉送 HTTP 到 `[::1]:443`。上游和主代理共用 port 時，該代理 listener 改用 IPv4，把 IPv6 留給上游。本機請求的網域要解析到 `127.0.0.1`。其他程序需要用到這些網址時，見[引用其他服務的代理網址](configuration.md#引用其他服務的代理網址)。

## 設定面板

頁首右側的「設定」圖示按鈕開啟面板，不用手改 `services.json` 就能調整憑證模式（Let's Encrypt／本機 CA／自備憑證）、`proxy.host`、其他網域（`proxy.domains`，見[額外網域](#額外網域)）、`tls.dnsProvider`、各供應商的 env 檔路徑、token、`tls.txtResolvers`、`tls.duckdnsSetIp` 與憑證目錄。TXT 解析器、「自動把 A 紀錄設為 127.0.0.1」（預設開啟）與憑證目錄屬進階選項，收在可展開的區塊。

![設定面板](tls-panel.png)

HTTPS 代理設定完成、可以用時（監聽中、憑證有效），從 `http://127.0.0.1:4999` 開啟的管理介面會提示「現在可以改用 `https://<proxy.host>/devhub/` 開啟管理介面」並附按鈕；若 `server.adminViaProxy` 已關閉，提示會先說明風險（開啟後知道這個網域的人在本機也能從該網址管理 devhub，仍只接受本機連線，可隨時關閉），按「允許並開啟」才寫入設定。提示可按「不用了」關閉，記在該瀏覽器（`localStorage`，換網域會再提示一次）；憑證失敗、代理異常、或已經從代理網域開啟時不顯示。

![代理可用時的提示](proxy-note.png)

面板最上方有兩個獨立開關，勾選即寫入設定，不屬於「套用」流程：「agent session 開始時自動啟動 devhub」（預設關閉，`server.autoStart`，見 [agents.md](agents.md#啟動伺服器與自動啟動)）與「允許經代理網域（/devhub/）開啟管理介面」（預設開啟，`server.adminViaProxy`；取消勾選後代理網域的 `/devhub/` 回 404，只能用 `http://127.0.0.1:4999`，見 [development.md](development.md#關閉代理入口serveradminviaproxy)）。管理 API 啟用 token 時面板會顯示 token 檔位置。

- **token 只寫不讀**：輸入框留空＝不變更；畫面只顯示「已設定／未設定」與檔案路徑，API 回應、錯誤訊息與 Log 都不含 token。「清除 token」會在套用時移除該 env 檔中的那一行。寫入為原子寫入（暫存檔 → rename），檔案 600、所在目錄 700，檔案內其他變數與註解原樣保留。同名環境變數（`CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`）仍優先於檔案，面板會標示。
- **路徑欄位**：env 檔與憑證目錄留空＝預設路徑（欄位下方標明：macOS／Linux 為 `~/.config/devhub/…`，Windows 為 `%APPDATA%\devhub\…`）。env 檔、自備憑證檔、私鑰檔與憑證目錄欄位旁的「選取…」（憑證目錄選資料夾，其餘選檔案；標籤寫明是絕對路徑）由**執行 devhub 的那台電腦**開原生選檔對話框（macOS `osascript`、Windows PowerShell、Linux `zenity` 或 `kdialog`；瀏覽器拿不到完整路徑所以由伺服器代開），只回傳路徑、不讀檔案內容，路徑仍須在家目錄底下；沒有桌面或缺這些程式時會說明並請你手動輸入。token 標籤與憑證目錄下方的路徑是連結，點擊在 Finder／檔案總管中顯示該檔（自備憑證檔與私鑰檔設定後也一樣）（Linux 開所在資料夾；檔案尚未建立則開最近的既有目錄）；只能開啟目前設定中的 env 檔、自備憑證檔、私鑰檔與憑證目錄，不接受任意路徑。這兩項是介面專屬（`POST /api/tls/pick-file`、`POST /api/tls/reveal`），CLI 用 `devhub tls show` 取得路徑、用 `--set cfEnvFile=…` 設定。
- **憑證目錄的實際位置**：面板在欄位下方顯示實際使用的絕對路徑。新建的 Windows 設定檔不再寫死 `~/.config/devhub/certs`，預設與 token 檔同在 `%APPDATA%\devhub`；**既有設定不會被改動**（已寫著 `~/.config/devhub/certs` 的 Windows 使用者，憑證仍在 `C:\Users\<你>\.config\devhub\certs`，面板如實顯示，需要統一時自行改路徑，會搬移現有憑證）。
- **DuckDNS 專用項目**：「自動把 A 紀錄設為 127.0.0.1」（預設開啟）與「TXT 解析器」（DoH、UDP）收在進階區塊「DuckDNS 進階：A 紀錄與 TXT 解析器」，只在 DNS 供應商選 duckdns 時出現；Cloudflare 不使用。
- **套用結果**：寫入或清除 token 成功後，輸入框清空（不回顯），標籤改為「已設定」並顯示「token 已寫入」；任何一步失敗（路徑不可寫、權限、寫入後讀不回）都會在面板顯示含檔案路徑的錯誤，已輸入的 token 保留在輸入框方便重試，不會靜默。
- **測試連線**（不申請憑證）：Cloudflare 檢查 zone 存在且能讀取 DNS 紀錄（zone 回傳權限資訊時一併確認 DNS 編輯權限，否則註明無法在不寫入下確認）；DuckDNS 沒有唯讀 API，改以 `clear=true` 清除該子網域的 TXT 紀錄（平時為空）來驗證 token 與子網域，接著若 A 紀錄不是 `127.0.0.1` 且 `tls.duckdnsSetIp` 未關閉（預設開啟），會自動設為 `127.0.0.1` 並等待公開 DNS 生效（最多約 30 秒）；另檢查主機名稱是否解析到 `127.0.0.1`。解析失敗時用公開 DoH 查 A 紀錄分辨原因：公開 DNS 沒有 A 紀錄或不是 `127.0.0.1`（DuckDNS 自動設定；關閉、設定失敗或 Cloudflare 時，結果明說「devhub 不會（沒能）更新你的 DNS 記錄」與你要自己做的事，關閉時另有「現在設定 A 紀錄」一次性按鈕，CLI 為 `devhub tls test --set-ip --yes`）；公開 DNS 已是 `127.0.0.1` 但本機解析不到時，直接問本機 DNS：回「沒有答案」且帶 SOA 是負面快取（A 紀錄設定前查過一次，提示剩餘分鐘數與清快取指令，不建議改 hosts）；持續查不到且不是快取（DNS rebinding 防護）才建議改 hosts 檔（Windows `C:\Windows\System32\drivers\etc\hosts` 需系統管理員，macOS／Linux `/etc/hosts` 需 sudo）。結果顯示在面板內。
- **憑證模式**：選「本機 CA」時面板改顯示根 CA 路徑、SHA-256 指紋與各平台的信任指令（目前平台展開在最上面）；選「自備憑證」顯示憑證檔與私鑰檔欄位；選「Let's Encrypt」才有 DNS 供應商與 token。切換模式後套用會重新簽發／載入憑證並熱更新；只有切到 Let's Encrypt 才需要二次確認。
- **套用**：先寫 token，再寫 `services.json`（原子寫入）。**Let's Encrypt 模式下，只有主機名稱或 DNS 供應商變更才會重新申請憑證**，且需在頁面內二次確認（伺服器端也強制要求），因為 Let's Encrypt 有申請次數限制；主機名稱變更時若該主機已有仍有效的憑證則直接沿用，只換供應商則強制重新申請以驗證新供應商。成功後熱更新憑證，不用重啟；主機名稱變更後請改開新網址（面板會顯示，需解析到 `127.0.0.1`）。其他欄位變更不申請憑證，憑證目錄變更會把現有憑證與 ACME 帳號金鑰搬到新目錄。
- **失敗回滾**：憑證申請或寫檔任一步失敗，env 檔還原、不寫設定檔，舊憑證與舊設定繼續運作，面板顯示原因。
- **安全**：新 API（`/api/tls*`）沿用 Host／Origin／`X-Devhub` 檢查。路徑欄位只接受家目錄底下的路徑，拒絕 `..`、相對路徑與家目錄本身；env 檔不可直接放在家目錄（所在目錄會被設為 700）。被環境變數（`DEVHUB_CF_ENV`、`DEVHUB_DUCKDNS_ENV`、`DEVHUB_CERT_ROOT`、`DEVHUB_DNS_PROVIDER`）鎖定的欄位，面板拒絕修改。

**token 是使用者自己的機密，在這裡輸入**：agent 不索取、不經手，也不會請你把 token 貼進對話；缺少或錯誤時，agent 與 CLI 看到的訊息會指回這個面板（`https://<代理網域>/devhub/` 或 `http://127.0.0.1:4999` → 右上角「設定」）。CLI 的 `devhub tls apply` 另有 `--token-stdin`／`--token-file`，是給你自己在終端機使用的替代方式，agent 不會代為執行。

## 公司 proxy

對外連線（Let's Encrypt、Cloudflare、DuckDNS）會依環境變數走公司 proxy：

```sh
HTTPS_PROXY=http://proxy.corp.example:8080 NO_PROXY=.corp.example node devhub.mjs
```

- 支援 `HTTPS_PROXY`、`HTTP_PROXY`、`NO_PROXY`（大小寫皆可）；`localhost`、`127.0.0.1` 一律直連，不受影響。
- 使用 Node 內建的 `http.setGlobalProxyFromEnv`，不需額外套件。**最低 Node 22.21（或 24.5）**；版本較舊時 devhub 會在啟動時印出警告並直連。
- 管理介面、反向代理轉送到本機服務的流量不受影響。
- DuckDNS 的 TXT 傳播檢查同時用 DNS-over-HTTPS（走 fetch，會經過 proxy）與 UDP 53 查公開解析器，任一方式查得到即通過，所以公司網路擋 UDP 53 也能運作。

## 從既有反向代理遷移

把每個 `reverse_proxy` 路由改寫成一個 service：

1. 路徑比對 `/foo` 與 `/foo/*` → `path: "/foo"`。
2. 轉送目標 `127.0.0.1:5001` → `port: 5001`。
3. 轉送前有剝前綴（Caddy 的 `uri strip_prefix`、nginx 的 `proxy_pass` 尾端斜線）→ `stripPrefix: true`，否則 `false`。
4. 只回固定內容或轉址的路由 → `proxy.rules` 的 `respond`／`redirect`；只轉送不屬於服務的路徑（如 HMR）→ `proxy` 規則，見 [configuration.md](configuration.md#proxyrules)。
5. 回應標頭替換、加、移除（Caddy 的 `header_down`）→ `responseHeaders`；請求標頭（`header_up`）→ `requestHeaders`；依主機名稱分流（`@api host api.example.com`）→ `host`，見[進階路由](#進階路由)。

遷移前後都要確認舊的反向代理程序真的結束，否則 443／80 會被占著（見 [troubleshooting.md](troubleshooting.md)）。

## 疑難排解

憑證、443／80 綁定、DNS rebinding（`/etc/hosts`）、公司網路與 DuckDNS 傳播逾時等症狀，集中在 [troubleshooting.md](troubleshooting.md)。

## 限制

- Let's Encrypt 模式支援的 DNS 供應商：Cloudflare、DuckDNS（DNS-01）。其他供應商需自行在 `src/server/dnsproviders.mjs` 新增（只要實作 `setTxt`、`removeTxt`）；沒有這兩家的網域時改用 `local-ca` 或 `custom`。
- 本機 CA 簽一張伺服器憑證，涵蓋 `proxy.host`、`proxy.domains` 與各自的萬用子網域；信任要自己安裝，devhub 不自動提權；沒有撤銷（CRL／OCSP）與根 CA 輪替功能，換根 CA 就是刪檔重建。
- 自備憑證不續期，也不支援加密的私鑰；只有一組憑證檔，要涵蓋所有額外網域。
- 額外 listener 沒有 80 轉址；不同額外網域不能用不同的 DNS 供應商或 token；`proxy.rules` 只在主 listener 與 `proxy.host` 上生效。
- 瀏覽器端支援 HTTP/2（ALPN），後端一律 HTTP/1.1；沒有 HTTP/3、壓縮、快取；HTTP/2 的 WebSocket（extended CONNECT）不支援，瀏覽器會改走 HTTP/1.1。
- 沒有多上游與負載平衡；Let's Encrypt 模式不申請萬用字元憑證，子網域路由需 `local-ca` 或自備萬用字元憑證。
