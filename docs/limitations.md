---
title: "限制"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/limitations.md)

# 限制

<dl class="limits">
<dt>平台</dt>
<dd>macOS、Linux、Windows 皆可執行；Windows 沒有 SIGTERM，沒有視窗的主控台服務無法優雅停止，一律以 <code>taskkill /T /F</code> 結束程序樹，且尚待在真實 Windows 上完整驗證。Windows 上 IIS／HTTP.sys 可能占用 443／80，devhub 會說明原因但不會自動停止 IIS。</dd>
<dt>worktree</dt>
<dd>worktree 一律以 <code>git worktree list</code> 取得，Orca 只補名稱，沒有 Orca 也能完整使用。devhub 只認得它知道的 repo：設定檔的 <code>repos</code>、agent 在其中呼叫過 devhub 的 repo（自動探索，只記在 devhub 狀態）、服務選過的 worktree，以及 Orca 的專案；其他 repo 要從介面的「repo 清單」或 <code>devhub repo add</code> 加入。git 來源沒有 Orca 的「封存」，<code>git worktree prune</code> 之後才會消失。</dd>
<dt>依賴與健康檢查</dt>
<dd>依賴條件只有 <code>service_started</code>、<code>service_healthy</code>，尚不支援 <code>service_completed_successfully</code>；健康檢查只在有人查詢狀態（介面開著或 CLI／API 呼叫）時探測，且 unhealthy 只是顯示，沒有自動重啟（<code>restart</code> 策略）。</dd>
<dt>工具版本</dt>
<dd>可重現環境只涵蓋 <code>envFile</code> 與工具版本「檢查」：不安裝、不切換版本、不鎖定工具鏈（要這些請用 devenv、mise 或 asdf）；版本取自 devhub 啟動時的 <code>PATH</code>，切換後要重啟 devhub；<code>envFile</code> 不做變數展開、只支援程序服務；自動偵測版本檔只警告，<code>global.json</code> 的 rollForward 以「同 major、不低於」近似。</dd>
<dt>MCP</dt>
<dd>MCP server 是 17 個分組 tool（服務、組合、設定、代理、TLS 等都涵蓋），刻意不提供寫入 token、<code>logs --follow</code> 與 <code>service show --reveal</code>（MCP 一律遮蔽秘密）；需要使用者同意的操作要帶 <code>confirm</code>。Claude Code、Codex、Antigravity 的 plugin 都會自動註冊，只有約 0.147.0 以前的舊版 Codex 需手動加入設定。</dd>
<dt>AI 建議</dt>
<dd>Codex 以 <code>--ignore-user-config</code> 執行，不讀 <code>config.toml</code>（模型、provider 等用 Codex 預設值）。Antigravity 以暫存的設定目錄執行，不讀你的 <code>settings.json</code>、<code>mcp_config.json</code> 與 plugin（模型用 Antigravity 預設值）；這靠的是 Antigravity 說明裡沒列出的 <code>--gemini_dir</code> 參數，偵測時會實測，日後版本不支援就標成「無法隔離 MCP」並拒絕使用。Log 的秘密遮蔽只擋常見寫法。</dd>
<dt>瀏覽器通知</dt>
<dd>瀏覽器通知只在管理介面分頁開著時運作（沒有 service worker 與後端推播）；背景分頁會被瀏覽器節流計時器（Chrome 約 5 分鐘後降到每分鐘一次），通知可能延遲到一分鐘；需要 https 或 localhost。</dd>
<dt>管理 API</dt>
<dd>管理 API 預設沒有 token：防護是只綁 127.0.0.1、Host／Origin／<code>Sec-Fetch-Site</code> 檢查、自訂標頭與 CSP，擋的是瀏覽器裡的其他網站。同機其他程序或使用者、以及代理網域下同源的其他 dev 網站仍能呼叫它，要擋請啟用 <code>server.requireToken</code>（單一固定 token，沒有帳號、角色或到期）並關閉 <code>server.adminViaProxy</code>；兩者預設都關，多人共用的主機不建議用預設值。token 的 cookie 以主機名稱為範圍、不分 port。</dd>
<dt>秘密遮蔽</dt>
<dd>服務設定的 env 值對 API 與 CLI 預設遮蔽（依欄位名稱與網址內的帳密判斷，名稱看不出是秘密的值不會被遮），但 <code>--reveal</code> 沒有額外授權，能呼叫 API 的人都拿得到原值。</dd>
<dt>更新</dt>
<dd>新版提示只比對遠端 <code>main</code> 的版本號與核心版本，不會自動更新或重啟；核心變更的更新仍要重啟 devhub 伺服器，期間代理與管理介面中斷數秒（受管服務不受影響），重啟時接管受管程序在 Windows 上尚待實機驗證；離線時單次失敗不顯示，連續 3 次才在頁首標示。</dd>
<dt>容器建置</dt>
<dd>容器建置只支援 <code>context</code>、<code>file</code>、<code>args</code>、<code>target</code>，沒有 secrets、ssh、多平台；建置檔變更靠內容雜湊判斷，context 過大（超過 2 萬個檔案或 1 GB）要先加 <code>.dockerignore</code>；引擎只依設定選 podman 或 Docker，不會自動備援；devhub 產生的映像不會自動清除。</dd>
<dt>代理</dt>
<dd>代理功能刻意精簡：瀏覽器端支援 HTTP/2，後端一律 HTTP/1.1，沒有 HTTP/3；沒有同一路由多個上游（負載平衡）、壓縮與快取，也不轉送 HTTP/2 的 WebSocket（走 HTTP/1.1）。</dd>
<dt>子網域</dt>
<dd>子網域路由要憑證涵蓋 <code>*.主機名稱</code>：本機 CA 已含；Let's Encrypt 模式 devhub 只申請單一主機名稱的憑證，不含萬用字元，要用子網域請改本機 CA 或自備萬用字元憑證。</dd>
<dt>本機 CA</dt>
<dd>本機 CA 只簽發給單一 <code>proxy.host</code> 與其子網域；根 CA 的信任要自己安裝（devhub 只印出指令，不自動提權），沒有撤銷與輪替功能。Let's Encrypt 模式只支援 Cloudflare 與 DuckDNS。</dd>
<dt>工作區鎖定不是權限控管</dt>
<dd>只是 <code>git worktree lock</code>。擋不住 <code>rm -rf</code>、<code>git worktree remove -f -f</code>，任何人也能直接 <code>git worktree unlock</code>。寫死路徑的掃描是文字比對，只看服務設定與它直接呼叫的腳本。</dd>
</dl>
