[← 回 README](../README.md)｜[文件導覽](README.md)

# HTTPS 反向代理

目錄：[概觀](#概觀)・[Cloudflare](#cloudflare)・[DuckDNS](#duckdns)・[設定面板](#設定面板)・[公司 proxy](#公司-proxy)・[從既有反向代理遷移](#從既有反向代理遷移)・[疑難排解](#疑難排解)・[限制](#限制)

## 概觀

同一個程序監聽 443／80，依路徑前綴把請求轉送到各服務，並用 Let's Encrypt 憑證（DNS-01）自動申請與續期，不需要另外裝 Caddy、nginx。服務的路徑、port 與 `stripPrefix` 見 [configuration.md](configuration.md)；綁定 443／80 的作業系統差異見 [getting-started.md](getting-started.md#綁定-443-與-80)。

憑證以 DNS-01 驗證，支援兩個 DNS 供應商：**Cloudflare**（你有自己的網域，DNS 託管在 Cloudflare）與 **DuckDNS**（沒有網域，用免費的 `<name>.duckdns.org`）。其他供應商的網域，只能不設 `proxy.host`，直接用各服務的 `http://localhost:<port>`。

開機順序是先起代理再起管理 API，所以代理失敗不影響 `127.0.0.1:4999`。

## Cloudflare

給沒有任何既有環境的新成員。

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
7. 若瀏覽器打不開（網域解析到 127.0.0.1 被 DNS rebinding 防護擋下），在 `/etc/hosts` 加一行 `127.0.0.1 dev.example.com`，見 [troubleshooting.md](troubleshooting.md)。

**憑證與續期**：憑證與 ACME 帳號金鑰存於 `certDir`（預設 `~/.config/devhub/certs/`，目錄 700、金鑰 600）。啟動時距到期還超過 30 天就沿用；devhub 執行期間每 12 小時檢查一次，快到期時自動續期並熱更新，不需重啟。頁首 Proxy 列顯示到期日，並提供手動續期（兩段式確認）。Let's Encrypt 對同一網域有速率限制（每週 5 張重複憑證），手動續期請節制。Token 只在申請當下讀取，不記錄、不顯示、不寫入其他檔案。

## DuckDNS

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
5. **首次啟動**：`node devhub.mjs`。devhub 會設定 DuckDNS 的 TXT 紀錄，等公開 DNS（1.1.1.1、8.8.8.8）查得到才通知 Let's Encrypt 驗證，通常數十秒；最多等約 3 分鐘，逾時會在 Proxy 列顯示錯誤。完成後以 `https://<name>.duckdns.org/<path>` 存取。若打不開，見 [troubleshooting.md](troubleshooting.md) 的 `/etc/hosts`。

**限制與安全**：DuckDNS 一個網域只能有一筆 TXT 紀錄，所以同一個網域不要同時有兩個 devhub 在申請憑證。token 只在申請與續期時讀取，Log、介面、錯誤訊息與請求網址（Proxy Log 內的記錄）一律以 `token=***` 遮蔽。

## 設定面板

頁首右側的「設定」圖示按鈕開啟面板，不用手改 `services.json` 就能調整 `proxy.host`、`tls.dnsProvider`、各供應商的 env 檔路徑、token、`tls.txtResolvers`、`tls.duckdnsSetIp` 與憑證目錄。

![設定面板](tls-panel.png)

面板最上方的「agent session 開始時自動啟動 devhub」是獨立開關（預設關閉）：勾選即寫入 `server.autoStart`，不屬於「套用」流程，見 [agents.md](agents.md#啟動伺服器與自動啟動)。

- **token 只寫不讀**：輸入框留空＝不變更；畫面只顯示「已設定／未設定」與檔案路徑，API 回應、錯誤訊息與 Log 都不含 token。「清除 token」會在套用時移除該 env 檔中的那一行。寫入為原子寫入（暫存檔 → rename），檔案 600、所在目錄 700，檔案內其他變數與註解原樣保留。同名環境變數（`CLOUDFLARE_API_TOKEN`／`DUCKDNS_TOKEN`）仍優先於檔案，面板會標示。
- **測試連線**（不申請憑證）：Cloudflare 檢查 zone 存在且能讀取 DNS 紀錄（zone 回傳權限資訊時一併確認 DNS 編輯權限，否則註明無法在不寫入下確認）；DuckDNS 沒有唯讀 API，改以 `clear=true` 清除該子網域的 TXT 紀錄（平時為空，A 紀錄不動）來驗證 token 與子網域；另檢查主機名稱是否解析到 `127.0.0.1`，不是的話提示在 `/etc/hosts` 加 `127.0.0.1 <host>`。結果顯示在面板內。
- **套用**：先寫 token，再寫 `services.json`（原子寫入）。**只有主機名稱或 DNS 供應商變更才會重新申請憑證**，且需在頁面內二次確認（伺服器端也強制要求），因為 Let's Encrypt 有申請次數限制；主機名稱變更時若該主機已有仍有效的憑證則直接沿用，只換供應商則強制重新申請以驗證新供應商。成功後熱更新憑證，不用重啟；主機名稱變更後請改開新網址（面板會顯示，需解析到 `127.0.0.1`）。其他欄位變更不申請憑證，憑證目錄變更會把現有憑證與 ACME 帳號金鑰搬到新目錄。
- **失敗回滾**：憑證申請或寫檔任一步失敗，env 檔還原、不寫設定檔，舊憑證與舊設定繼續運作，面板顯示原因。
- **安全**：新 API（`/api/tls*`）沿用 Host／Origin／`X-Devhub` 檢查。路徑欄位只接受家目錄底下的路徑，拒絕 `..`、相對路徑與家目錄本身；env 檔不可直接放在家目錄（所在目錄會被設為 700）。被環境變數（`DEVHUB_CF_ENV`、`DEVHUB_DUCKDNS_ENV`、`DEVHUB_CERT_ROOT`、`DEVHUB_DNS_PROVIDER`）鎖定的欄位，面板拒絕修改。

TLS 與憑證設定不開放給 CLI，token 只能在介面輸入。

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
5. 回應標頭替換（Caddy 的 `header_down`）→ `rewriteHeaders`。

遷移前後都要確認舊的反向代理程序真的結束，否則 443／80 會被占著（見 [troubleshooting.md](troubleshooting.md)）。

## 疑難排解

憑證、443／80 綁定、DNS rebinding（`/etc/hosts`）、公司網路與 DuckDNS 傳播逾時等症狀，集中在 [troubleshooting.md](troubleshooting.md)。

## 限制

- 憑證申請目前支援的 DNS 供應商：Cloudflare、DuckDNS（DNS-01）。其他供應商需自行在 `dnsproviders.mjs` 新增（只要實作 `setTxt`、`removeTxt`）。
- 代理只支援 HTTP/1.1，不做壓縮，沒有 HTTP/2、HTTP/3。
