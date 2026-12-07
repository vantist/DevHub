---
title: "ドキュメント一覧"
---

[← README に戻る](../../README.ja.md)｜[繁體中文](../README.md)｜[English](../en/README.md)

# ドキュメント一覧

管理 UI は繁体字中国語、英語、日本語、韓国語に対応しています。このドキュメントでは、ボタン名は管理 UI の日本語表示に合わせています。

| ドキュメント | 読むタイミング |
|---|---|
| [インストールと初回セットアップ](getting-started.md) | 初めてインストールするとき、設定ファイルの場所を知りたいとき、repo リストと worktree のソース |
| [設定リファレンス](configuration.md) | `services.json` のフィールド、prestart、スタック、依存関係とヘルスチェック、準備完了モデル、envFile とツールのバージョン要件、コンテナの kind、環境変数を調べるとき |
| [UI の使い方](usage.md) | サービスマトリクス、スタック、worktree の切り替え、ログ、エディター、アクティビティログの使い方を知りたいとき |
| [HTTPS リバースプロキシ](https-proxy.md) | 各サービスで開発用ドメインと HTTPS を共有したいとき：Let's Encrypt（Cloudflare／DuckDNS）、ローカルの自己署名 CA、独自の証明書、高度なルーティング（サブドメイン、その他のドメイン、追加 port、ヘッダー、タイムアウト、HTTP/2）、設定パネル、社内プロキシ |
| [Podman / Docker コンテナ](containers.md) | データベースなどのコンテナをサービスと一緒に起動したいとき、Containerfile／Dockerfile からビルドしたいとき |
| [agent での使い方](agents.md) | Claude Code、Codex、Antigravity からサービスを再起動させたいとき：plugin のインストール、サーバーコマンドと自動起動、CLI コマンド、MCP サーバー、終了コード、claim、管理 API token、監査 |
| [CLI と UI の機能対応](cli-parity.md) | UI のある機能がどの CLI コマンドに対応するか、意図的に除外されているものは何かを調べるとき |
| [制限](limitations.md) | devhub を選ぶ前に、やらないことと既知の制限を確かめるとき |
| [Windows](windows.md) | Windows で実行するとき、IIS が 443 を使っているとき、停止の挙動が違うとき |
| [トラブルシューティング](troubleshooting.md) | エラーや異常な動作に遭遇したとき、症状から対処法を探す |
| [開発とメンテナンス](development.md) | コードを変更する、テストを実行する、ファイル構成とセキュリティモデルを理解する、紹介ページをデプロイするとき |
| [Windows 受け入れチェックリスト](windows-acceptance.md) | 実際の Windows で検証して結果を報告するとき |
| [用語集](glossary.md) | ドキュメントを書く・翻訳する前に、訳語の固定ルールと書き方を確認するとき |
