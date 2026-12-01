---
title: "用語集"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../glossary.md)｜[English](../en/glossary.md)

# 用語集

紹介ページとドキュメントで使う固定の訳語です。新しい語は、先にここに追加してからドキュメントを書きます。英語版（`docs/en/`、`site/en/`）は英語の列を使い、日本語版（`docs/ja/`、`site/ja/`）と韓国語版（`docs/ko/`、`site/ko/`）は、管理 UI の用語集（`src/ui/i18n/GLOSSARY.md`）の訳語に合わせます。

目次：[書き方のルール](#書き方のルール)・[固定の訳語](#固定の訳語)・[原文のままにするもの](#原文のままにするもの)・[避ける中国本土の用語](#避ける中国本土の用語)

## 書き方のルール

- 繁体字中国語は台湾の用法を使い、中国語の文は全角の句読点（，。：；！？「」（））を使います。
- 中国語と英語、数字、インラインコードの間には、半角スペースを 1 つ入れます（たとえば「port 與路徑」、「Node 20 以上」）。全角の句読点の隣にはスペースを入れません。
- コード、コマンド、設定のフィールド、ファイル名、パスは翻訳しません。
- `agy` は Antigravity のコマンド名です。文章中では常に「Antigravity」と書き、`agy` はコマンド、コードブロック、ファイル名、パスの中でだけ使います。
- 既存の固有名詞（製品、モジュール、サービス、パッケージ）は、省略せず完全な名前で書きます。

## 固定の訳語

| 繁体字中国語 | 英語 | 備考 |
|---|---|---|
| 程序 | process | サイト全体で 程序 を使い、行程や進程は使いません |
| port | port | 中国語では常に「port」と書き、連接埠や端口は使いません |
| 設定、設定檔 | configuration, config file | 配置は使いません |
| 檔案 | file | 文件 は「ドキュメント」だけを意味します（たとえば 文件導覽、ドキュメント一覧） |
| 服務 | service | |
| 服務矩陣 | service matrix | UI のメイン画面のサービス一覧 |
| 組合 | stack | 依存グラフに沿って並列に起動するサービスのグループ。コードと CLI では `stack` を使います |
| 專案 | project | 「プロジェクト」の意味で 項目 は使いません。「項目（item）」の意味の 項目 は台湾の正しい用法で、使えます（たとえば 排除的項目） |
| 容器、映像 | container, image | |
| 就緒 | ready, readiness | サービスがトラフィックを受けられること。`ready` と `health` のフィールドは翻訳しません |
| 健康檢查 | health check | `healthcheck` フィールドは翻訳しません |
| 依賴 | dependency | |
| 反向代理、代理 | reverse proxy, proxy | |
| 路徑前綴 | path prefix | |
| 子網域 | subdomain | |
| 憑證 | certificate | |
| 本機 CA | local CA | devhub が自分で生成するルート CA |
| 自備憑證 | your own certificate | `tls.mode` が `custom` |
| 管理介面 | admin UI | Web の UI。管理 API は「management API」と呼びます |
| 接管 | take over | port を使っている外部プロセスを停止してから、devhub がサービスを起動すること |
| 強制停止 | force stop | |
| 保留（claim） | claim | agent がサービスを claim して、ほかのセッションに切り替えられないようにすること |
| 稽核紀錄 | audit log | ファイル `audit.jsonl`。UI のパネルは 活動紀錄（アクティビティログ）と呼びます |
| 環境快照 | environment snapshot | |
| 遮蔽 | mask | 機密値を `***` に置き換えること |
| 重新建置 | rebuild | |
| 啟動前（prestart） | prestart | フィールド名は翻訳しません |
| worktree 初始化 | worktree initialization | 新しい worktree でサービスを初めて起動するときに、設定ファイルをコピーして依存関係を処理すること。`worktreeInit` フィールドは翻訳しません |
| 主 checkout | main checkout | プロジェクトの元の作業ディレクトリ（追加の worktree に対するもの） |
| 相依性 | dependencies | `node_modules` など。`deps` フィールドは翻訳しません |
| 伺服器 | server | 服務器 は使いません |
| 使用者 | user | 用戶 は使いません |
| 預設 | default | 默認 は使いません |
| 執行 | run, execute | 運行 は使いません |
| 資料 | data | 數據 は使いません |
| 訊息 | message | 信息 は使いません |
| 快取 | cache | 緩存 は使いません |
| 登入 | sign in | 登錄 は使いません |
| 載入 | load | 加載 は使いません |
| 呼叫 | call | 調用 は使いません |
| 支援 | support | 支持 は使いません |
| 建立 | create | 創建 は使いません |
| 連結 | link | 鏈接 は使いません |
| 最佳化 | optimize | 優化 は使いません |

## 原文のままにするもの

devhub、worktree、Orca、Podman、Docker、Let's Encrypt、Cloudflare、DuckDNS、MCP、Claude Code、Codex、Antigravity、plugin、skill、hook、session、agent、token、proxy（社内プロキシ）、HTTPS、HTTP/2、WebSocket、SSE、CLI、API、JSON、CA、DNS、TLS などの固有名詞と、業界で一般的な略語は、中国語のドキュメントでも原文のままにします。

## 避ける中国本土の用語

書くときは次を使わないでください（「プロジェクト」の意味での 項目 も）：默認、配置、軟件、服務器、端口、進程、信息、運行、視頻、緩存、數據、用戶（用戶端、つまり「クライアント」は台湾の正しい用法です）、鏈接、優化、支持、創建、登錄、加載、調用、および簡体字。`test/i18n.test.mjs` は、繁体字中国語のドキュメントと紹介ページを調べ、これらのどれかが現れると失敗します。
