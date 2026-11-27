# 變更紀錄

## 0.4.0

- **MCP server**：`devhub mcp` 讓 agent 直接查詢與操作服務（`devhub_status`、`devhub_env` 等）。
- **依賴與健康檢查**：`dependsOn`（`service_started`／`service_healthy`）、`healthcheck`（http／tcp／exec），組合依依賴順序啟動。
- **HTTPS 憑證**：新增 devhub 自簽的本機 CA（不需網域與 token）與自備憑證檔，與 Let's Encrypt 並列三選一。
- **反向代理進階**：子網域路由（`host`）、前綴改寫（`rewritePrefix`）、請求／回應標頭操作、Host 與 `X-Forwarded-*` 選項、上游逾時、瀏覽器端 HTTP/2、後端未啟動的說明頁；介面可編輯。
- **容器由 Containerfile／Dockerfile 建置**：`build` 欄位、依 context 內容雜湊判斷是否重建，建置輸出進 Log 面板，可逾時與取消。
- **就緒模型統一與可重現環境**：容器也能設 `healthcheck`；程序服務可設 `envFile` 與 `requires`（讀 `.nvmrc`、`global.json`、`.tool-versions`、`mise.toml`，僅警告）；`devhub env`、介面環境快照與 MCP `devhub_env`（敏感值遮蔽）。
- **管理介面新版提示**：背景檢查遠端版本，頁首顯示更新膠囊與依安裝方式的更新說明；`DEVHUB_NO_UPDATE_CHECK=1` 停用。
- **plugin 自動更新**：`devhub plugin autoupdate`／`check` 與 `/devhub:update`，SessionStart hook 提示新版。
- **合併回應標頭欄位**：舊的 `rewriteHeaders`（子字串替換）併入 `responseHeaders`，值可為字串（設定）、`null`（移除）或 `[{from,to}]`（子字串替換）；舊設定檔不用改仍可運作，介面存檔後只留新欄位，介面只剩一處。
