---
title: "Glossary"
---

[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../glossary.md)

# Glossary

The fixed translations used on the intro page and in the docs. Add new terms here first, then write the docs; the English versions (`docs/en/`, `site/en/`) use the English column.

Contents: [Writing rules](#writing-rules)・[Fixed translations](#fixed-translations)・[Kept in the original](#kept-in-the-original)・[Mainland-China terms to avoid](#mainland-china-terms-to-avoid)

## Writing rules

- Traditional Chinese uses Taiwan usage; Chinese sentences use full-width punctuation (，。：；！？「」（）).
- Put one half-width space between Chinese and English, digits or inline code (for example "port 與路徑", "Node 20 以上"); no space next to full-width punctuation.
- Code, commands, config fields, file names and paths are not translated.
- `agy` is the command name of Antigravity: in prose always write "Antigravity", and use `agy` only in commands, code blocks, file names or paths.
- Existing proper nouns (products, modules, services, packages) are written in full, not abbreviated.

## Fixed translations

| Traditional Chinese | English | Note |
|---|---|---|
| 程序 | process | The whole site uses 程序, never 行程 or 進程 |
| port | port | Always written "port" in Chinese, never 連接埠 or 端口 |
| 設定、設定檔 | configuration, config file | Never 配置 |
| 檔案 | file | 文件 means only "document" (for example 文件導覽, the docs index) |
| 服務 | service | |
| 服務矩陣 | service matrix | The service list on the UI's main screen |
| 組合 | stack | A group of services started in parallel along the dependency graph; code and the CLI use `stack` |
| 專案 | project | Never 項目 for "project"; 項目 as "item" is valid Taiwan usage (for example 排除的項目) and may be used |
| 容器、映像 | container, image | |
| 就緒 | ready, readiness | The service can take traffic; the `ready` and `health` fields aren't translated |
| 健康檢查 | health check | The `healthcheck` field isn't translated |
| 依賴 | dependency | |
| 反向代理、代理 | reverse proxy, proxy | |
| 路徑前綴 | path prefix | |
| 子網域 | subdomain | |
| 憑證 | certificate | |
| 本機 CA | local CA | The root CA devhub generates itself |
| 自備憑證 | your own certificate | `tls.mode` is `custom` |
| 管理介面 | admin UI | The web UI; the management API is called "management API" |
| 接管 | take over | devhub starts the service after stopping the external process holding the port |
| 強制停止 | force stop | |
| 保留（claim） | claim | An agent claims a service so other sessions can't switch it away |
| 稽核紀錄 | audit log | The file `audit.jsonl`; the UI panel is called 活動紀錄 (activity log) |
| 環境快照 | environment snapshot | |
| 遮蔽 | mask | Replacing sensitive values with `***` |
| 重新建置 | rebuild | |
| 啟動前（prestart） | prestart | Field name isn't translated |
| worktree 初始化 | worktree initialization | Copies config files and handles dependencies the first time a service starts in a new worktree; the `worktreeInit` field isn't translated |
| 主 checkout | main checkout | The project's original working directory (as opposed to the additional worktrees) |
| 相依性 | dependencies | `node_modules` and the like; the `deps` field isn't translated |
| 伺服器 | server | Never 服務器 |
| 使用者 | user | Never 用戶 |
| 預設 | default | Never 默認 |
| 執行 | run, execute | Never 運行 |
| 資料 | data | Never 數據 |
| 訊息 | message | Never 信息 |
| 快取 | cache | Never 緩存 |
| 登入 | sign in | Never 登錄 |
| 載入 | load | Never 加載 |
| 呼叫 | call | Never 調用 |
| 支援 | support | Never 支持 |
| 建立 | create | Never 創建 |
| 連結 | link | Never 鏈接 |
| 最佳化 | optimize | Never 優化 |

## Kept in the original

devhub, worktree, Orca, Podman, Docker, Let's Encrypt, Cloudflare, DuckDNS, MCP, Claude Code, Codex, Antigravity, plugin, skill, hook, session, agent, token, proxy (the corporate proxy), HTTPS, HTTP/2, WebSocket, SSE, CLI, API, JSON, CA, DNS, TLS and similar proper nouns and common industry abbreviations stay in the original in the Chinese docs.

## Mainland-China terms to avoid

Don't use these when writing (also 項目 when it means "project"): 默認, 配置, 軟件, 服務器, 端口, 進程, 信息, 運行, 視頻, 緩存, 數據, 用戶 (用戶端, "client", is valid Taiwan usage), 鏈接, 優化, 支持, 創建, 登錄, 加載, 調用, or Simplified Chinese characters. `test/i18n.test.mjs` scans the Traditional Chinese docs and the intro page and fails when any of them appears.
