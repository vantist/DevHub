---
title: "疑難排解"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/troubleshooting.md)

# 疑難排解

依症狀查。找不到時，先看頁首膠囊的 popover 與 Proxy Log、各服務的 Log。

目錄：[綁定與憑證](#綁定與憑證)・[網路與 DNS](#網路與-dns)・[worktree 與服務](#worktree-與服務)・[CLI 與 agent](#cli-與-agent)・[Windows](#windows)

## 綁定與憑證

| 症狀 | 處理 |
|---|---|
| 443／80 綁定失敗，Proxy 膠囊顯示「Proxy 異常」，popover 內是「已被占用」 | 先確認占用者：`lsof -nP -iTCP:443 -sTCP:LISTEN`。常見是舊的反向代理（Caddy、nginx）或另一個 devhub。停掉後務必確認程序真的結束（例如 Caddy `stop` 後可能進入 graceful shutdown，仍占著 port 與瀏覽器連線：用 `pgrep -l caddy` 檢查，必要時 `kill` 該 pid），再按「重新綁定」。綁不到時 `http://127.0.0.1:4999` 仍可用 |
| 憑證申請失敗 | 看 Proxy／憑證膠囊 popover 的錯誤與 Proxy Log。常見原因：找不到 `CLOUDFLARE_API_TOKEN`（請使用者在管理介面「設定」輸入，或檢查 cf.env 路徑與格式；agent 不索取 token）、token 權限不足（需 Zone:Read 與 DNS:Edit，且涵蓋該網域的 zone）、網域不在該 Cloudflare 帳號、Let's Encrypt 速率限制。先用 `DEVHUB_ACME_ENV=staging` 驗證流程，確認可行再改回 production |
| 瀏覽器顯示憑證不受信任 | 確認不是在 `DEVHUB_ACME_ENV=staging` 下；staging 憑證瀏覽器本來就不信任。`tls.mode` 為 `local-ca` 時，要先安裝根 CA 的信任：`devhub ca trust` 印出指令，安裝後**重開瀏覽器**（Firefox 另有自己的憑證庫，見 `ca trust` 的 `certutil` 指令） |
| `local-ca`：「本機 CA 檔案不完整」「已過期」「不成對」 | `~/.config/devhub/ca/` 內要同時有 `rootCA.pem` 與 `rootCA-key.pem` 且成對。devhub 不自動重建（會讓已安裝的信任失效）；確定要重建就刪掉兩個檔，重啟後重新 `devhub ca trust` |
| `custom`：「憑證不涵蓋 …」「私鑰與憑證不成對」「已過期」 | 檢查 `tls.certFile`／`tls.keyFile`：SAN 要含 `proxy.host`、私鑰要與憑證成對且未加密；換檔後 12 小時內熱更新，或手動續期 |

## 網路與 DNS

| 症狀 | 處理 |
|---|---|
| 瀏覽器連不到 `dev.example.com`／`<name>.duckdns.org`（公開網址解析到 127.0.0.1 被擋） | 先在設定面板按「測試連線」，它會用公開 DNS 分辨原因。**公開 DNS 沒有 A 紀錄或不是 `127.0.0.1`**：DuckDNS 由 devhub 自動設定（預設開啟）；你關掉自動設定、設定失敗或使用 Cloudflare 時，devhub 不會（沒能）更新你的 DNS 記錄，請自己到 duckdns.org 把 IP 設為 `127.0.0.1`，或在 Cloudflare 的 DNS → Records 新增 A 紀錄（Proxy status 選 DNS only）。**公開 DNS 已是 `127.0.0.1` 但本機解析不到**：若測試結果說是「負面快取」（本機 DNS 在 A 紀錄設定前查過一次，還在快取舊的「沒有記錄」，通常最多等 10 分鐘），等它過期，或清本機 DNS 快取（Windows `ipconfig /flushdns`、macOS `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`、Linux `sudo resolvectl flush-caches`），**不要改 hosts**。若持續查不到且不是快取，才是路由器、公司 DNS 或瀏覽器的 DNS rebinding 防護擋下了解析到私有 IP 的公開網域，這時才改 hosts 檔加一行 `127.0.0.1 <your-domain>`（例如 `127.0.0.1 <name>.duckdns.org`）：macOS／Linux 是 `/etc/hosts`（需 sudo），Windows 是 `C:\Windows\System32\drivers\etc\hosts`（需以系統管理員身分編輯） |
| 公司網路下憑證申請連不出去 | 啟動時帶 `HTTPS_PROXY`（及必要的 `NO_PROXY`），並確認 Node 為 22.21 以上（或 24.5 以上），見[公司 proxy](https-proxy.md#公司-proxy)。啟動時若印出「不支援 HTTPS_PROXY」就是 Node 太舊 |
| DuckDNS：「TXT 傳播逾時」 | DoH 與 UDP 兩種查詢都失敗（本機連不到 `cloudflare-dns.com`／`dns.google`，且 UDP 53 被擋），請設好 `HTTPS_PROXY`；或 DuckDNS 服務延遲，重試即可。解析器可在 `tls.txtResolvers` 覆寫，例如 `{ "doh": ["https://dns.example.com/dns-query"], "udp": [] }`（`udp` 設空陣列＝停用 UDP）。DuckDNS：「被拒絕」＝token 錯誤，或 token 與子網域不屬於同一個帳號 |
| 瀏覽器開網域看到「這個路徑沒有對應的服務」 | 代理運作正常，只是這個路徑沒有服務接手；頁面列出目前設定的服務路徑與狀態，可直接點擊。新增服務後重新整理即可，做法見該頁的「新增服務」或 [https-proxy.md](https-proxy.md#進階路由)。把 `/` 配給服務後首頁就由該服務回應；沒有服務佔用 `/` 時，開首頁預設直接導向管理介面 `/devhub/`（`server.adminViaProxy` 關閉時顯示本頁並說明怎麼開） |
| 瀏覽器看到「api：後端沒有回應」 | 服務沒啟動或還在啟動中。頁面顯示 devhub 看到的狀態；按頁面上的按鈕，在管理介面確認啟動後會自動回到原頁；頁面會自己偵測，服務可連線就轉過去，啟動失敗會顯示原因與「看 Log」。頁面語言跟著瀏覽器的偏好語言 |

## worktree 與服務

| 症狀 | 處理 |
|---|---|
| 啟動或接管時 port 被系統程序占用 | devhub 拒絕接管系統程序。典型例子是 macOS 的 `ControlCenter`（AirPlay 接收器）占用 5000：系統設定 → 一般 → AirDrop 與 Handoff → 關閉「AirPlay 接收器」，或改用其他 port |
| 服務起不來、說缺工具版本或 envFile | 看 `devhub env <服務> --here`（或編輯器的「環境快照」）：列出實際的 cwd、環境變數來源與工具版本檢查。`requires` 不符時依建議用 nvm／fnm／mise／asdf 切換版本後 `devhub server restart`（devhub 繼承的是它啟動時的 `PATH`）；`.nvmrc` 這類自動偵測到的不符只會在 Log 警告，不會擋啟動 |
| 頁首「worktree 來源」膠囊是橘點（沒有 worktree 來源） | devhub 還不認得任何 repo：沒有 Orca、設定檔沒有 `repos`，也還沒有 agent 在 repo 內呼叫過。點開膠囊看原因與解法：從頁首「更多」選單的「repo 清單」加入 repo（或 `devhub repo add`、在設定檔加 `repos`，見 [getting-started.md](getting-started.md#repo-清單與-worktree-來源)），或裝好 Orca。修正後到頁首「更多」選單按「重新整理 worktree」 |
| 頁首顯示「worktree 清單可能過期：…」 | `orca` 這次執行失敗（已自動重試一次），目前沿用上次成功的清單，服務仍可啟動。看訊息中的原因；若是 session 變數相關錯誤，確認 devhub 是 0.3.1 以上（`devhub server restart`），舊版會繼承過期的 agent session 環境變數 |
| 頁首「worktree 來源」膠囊顯示綠點「worktree：git」 | 不是錯誤：Orca 不可用，worktree 以 git 取得（設定檔 `repos` 與自動探索的 repo）。要用 Orca 就裝好並啟動它 |
| 顯示的是路徑名而非 GitLab 專案名 | 正常。`glab` 查不到（沒安裝、沒登入或連不上）會退回 origin 路徑名（逾時 5 秒），修好後按「重新整理 worktree」即更新；結果快取在 `.devhub/gitlab-names.json` |

## CLI 與 agent

| 症狀 | 處理 |
|---|---|
| CLI 回報 exit 4（連不到 devhub） | devhub 沒在執行，或 `DEVHUB_URL` 位址不對。依錯誤訊息的啟動指令啟動，見 [agents.md](agents.md#exit-code) |
| CLI 回報 exit 5（服務被其他 session 保留） | 不要搶。加 `--wait-claim 5m` 等保留到期或持有者 release，仍不行就回報使用者，見 [agents.md](agents.md#保留-claim) |

## Windows

| 症狀 | 處理 |
|---|---|
| Windows：443／80 被 IIS／HTTP.sys 占用 | 見 [windows.md](windows.md#iis-占用-443-與-80) |
| 其他 Windows 問題 | 見 [windows.md](windows.md)，逐步驗收與回報格式見 [windows-acceptance.md](windows-acceptance.md) |
