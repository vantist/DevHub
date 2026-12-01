---
title: "術語表"
---

[← 回 README](../README.md)｜[文件導覽](README.md)｜[English](en/glossary.md)

# 術語表

介紹首頁與文件的固定譯法。新增詞彙先補這裡，再寫文件，英文版（`docs/en/`、`site/en/`）照右欄用語。

目錄：[寫作規則](#寫作規則)・[固定譯法](#固定譯法)・[保留原文](#保留原文)・[避免的大陸用語](#避免的大陸用語)

## 寫作規則

- 繁體中文使用台灣用語；中文句使用全形標點（，。：；！？「」（））。
- 中文與英文、數字、行內程式碼之間加一個半形空格（例如「port 與路徑」「Node 20 以上」）；全形標點旁不加空格。
- 程式碼、指令、設定欄位、檔名與路徑不翻譯。
- `agy` 是 Antigravity 的指令名稱：敘述文字一律寫「Antigravity」，只有指令、程式碼區塊、檔名或路徑才用 `agy`。
- 既有專有名詞（產品、模組、服務、套件）寫全名，不自行縮寫。

## 固定譯法

| 繁體中文 | English | 說明 |
|---|---|---|
| 程序 | process | 全站統一用「程序」，不用「行程」「進程」 |
| port | port | 全站統一寫 port，不譯「連接埠」「端口」 |
| 設定、設定檔 | configuration, config file | 不用「配置」 |
| 檔案 | file | 「文件」只指 document（例如「文件導覽」） |
| 服務 | service | |
| 服務矩陣 | service matrix | 介面主畫面的服務列表 |
| 組合 | stack | 一組依依賴圖平行啟動的服務；程式與 CLI 用 `stack` |
| 專案 | project | 指 project 時不用「項目」；「項目」作 item 是台灣用法（例如「排除的項目」），可使用 |
| 容器、映像 | container, image | |
| 就緒 | ready, readiness | 服務可接受流量；`ready`、`health` 欄位不翻 |
| 健康檢查 | health check | `healthcheck` 欄位不翻 |
| 依賴 | dependency | |
| 反向代理、代理 | reverse proxy, proxy | |
| 路徑前綴 | path prefix | |
| 子網域 | subdomain | |
| 憑證 | certificate | |
| 本機 CA | local CA | devhub 自己產生的根 CA |
| 自備憑證 | your own certificate | `tls.mode` 為 `custom` |
| 管理介面 | admin UI | 網頁介面；管理 API 稱 management API |
| 定時重啟 | scheduled restart | 每天在設定的時間自動重啟執行中的服務；欄位名 `restartAt` 不翻 |
| 接管 | take over | 停止占用 port 的外部程序後由 devhub 啟動 |
| 強制停止 | force stop | |
| 保留（claim） | claim | agent 保留服務，避免被其他 session 切走 |
| 稽核紀錄 | audit log | 檔案 `audit.jsonl`；介面的面板叫「活動紀錄」（activity log） |
| 環境快照 | environment snapshot | |
| 遮蔽 | mask | 敏感值以 `***` 取代 |
| 重新建置 | rebuild | |
| 啟動前（prestart） | prestart | 欄位名不翻 |
| worktree 初始化 | worktree initialization | 新 worktree 第一次啟動服務時複製設定檔、處理相依性；欄位 `worktreeInit` 不翻 |
| 主 checkout | main checkout | 專案原本的工作目錄（相對於額外的 worktree） |
| 相依性 | dependencies | `node_modules` 等；`deps` 欄位不翻 |
| 伺服器 | server | 不用「服務器」 |
| 使用者 | user | 不用「用戶」 |
| 預設 | default | 不用「默認」 |
| 執行 | run, execute | 不用「運行」 |
| 資料 | data | 不用「數據」 |
| 訊息 | message | 不用「信息」 |
| 快取 | cache | 不用「緩存」 |
| 登入 | sign in | 不用「登錄」 |
| 載入 | load | 不用「加載」 |
| 呼叫 | call | 不用「調用」 |
| 支援 | support | 不用「支持」 |
| 建立 | create | 不用「創建」 |
| 連結 | link | 不用「鏈接」 |
| 最佳化 | optimize | 不用「優化」 |

## 保留原文

devhub、worktree、Orca、Podman、Docker、Let's Encrypt、Cloudflare、DuckDNS、MCP、Claude Code、Codex、Antigravity、plugin、skill、hook、session、agent、token、proxy（公司 proxy）、HTTPS、HTTP/2、WebSocket、SSE、CLI、API、JSON、CA、DNS、TLS 等專有名詞與業界通用縮寫，中文文件維持原文。

## 避免的大陸用語

寫文件時不要使用（「項目」指 project 時也不用）：默認、配置、軟件、服務器、端口、進程、信息、運行、視頻、緩存、數據、用戶（「用戶端」是 client 的台灣用法，可用）、鏈接、優化、支持、創建、登錄、加載、調用，以及簡體字。`test/i18n.test.mjs` 會掃描繁體中文文件與介紹首頁，出現這些詞就失敗。
