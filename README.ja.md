# devhub

[繁體中文](README.md)｜[English](README.en.md)｜日本語｜[한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

AI エージェント駆動開発のためのローカル開発ツールです。Claude Code、Codex、Antigravity がサービスの起動・再起動・停止や git worktree の切り替えを直接行い、人は頼むだけです。

![devhub](docs/images/en/screenshot.png)

ホームページ：<https://devhub.vantist.dev/ja/>（英語：<https://devhub.vantist.dev/en/>）

> 日本語版のドキュメントは README だけです。リンク先の `docs/` は英語版（`docs/en/`）です。管理画面は現在、繁体字中国語のみで、英語版ドキュメントがボタン名を訳しています。

## 何を解決するか

- エージェントがコードを直したあと、サービスの再起動や対応する worktree への切り替えも自分で行います。ウィンドウを切り替えてコマンドを打つ必要はありません。
- サービスを予約（claim）すると、ほかのエージェントに切り替えられません。操作はすべて監査ログに残ります。
- すべてのサービスは内蔵の HTTPS リバースプロキシで 1 つの開発ドメインにまとまります。Web UI でエージェントの操作を確認でき、自分で操作もできます。

## インストール

必要なもの：Node.js 20 以上。macOS、Linux、Windows 10／11。plugin にはサーバー、CLI、skill がすべて入っているので clone は不要です。

<details open>
<summary>Claude Code</summary>

```sh
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub
```

</details>

<details>
<summary>Codex</summary>

```sh
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub
```

</details>

<details>
<summary>Antigravity</summary>

```sh
agy plugin install https://github.com/vantist/DevHub
```

</details>

**またはエージェントに次の文を貼り付けます：**

```text
https://github.com/vantist/DevHub/blob/main/docs/en/agents.md#install-as-an-agent-plugin に従って、いま使っているエージェント用に devhub plugin をインストールし、続けて devhub server start を実行して、管理画面の URL を教えてください。
```

詳しくは [Using devhub with agents](https://devhub.vantist.dev/docs/ja/agents/#install-as-an-agent-plugin)（英語）を参照してください。

## クイックスタート

1. サーバーを起動：`devhub server start`。
2. <http://127.0.0.1:4999> を開き、[Installation and first-time setup](https://devhub.vantist.dev/docs/ja/getting-started/)（英語）に従って最初のサービスを追加します。
3. エージェントに戻って、こう頼みます：
   - 「api サービスを再起動して」
   - 「web を feature/login の worktree に切り替えて起動して」
   - 「db サービスを予約して、ほかのセッションに切り替えさせないで」

既定ではサーバーは手動でしか起動できません。エージェントのセッション開始時に自動で起動したい場合は [Starting the server and autostart](https://devhub.vantist.dev/docs/ja/agents/#starting-the-server-and-autostart)（英語）を参照してください。

## 機能

| 機能 | 説明 |
|---|---|
| サービスマトリクスとスタック | ワンクリックで起動・停止、依存関係に沿った並列起動、サービスごとの worktree、Podman／Docker コンテナ（[Using the UI](https://devhub.vantist.dev/docs/ja/usage/#service-matrix)、[containers](https://devhub.vantist.dev/docs/ja/containers/)） |
| 依存関係とヘルスチェック | `dependsOn` が起動順を決め、`healthcheck` が healthy／unhealthy を表示し続けます（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#dependencies-and-health-checks)） |
| 再現できる実行環境 | `envFile`、ツールバージョンの確認、環境スナップショット。機密値はマスクされます（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#reproducible-runtime-environment)） |
| HTTPS リバースプロキシ | パスプレフィックスまたはサブドメインで 1 つの開発ドメインを共有。Let's Encrypt の自動発行・更新、またはローカル CA（[詳細](https://devhub.vantist.dev/docs/ja/https-proxy/#recommended-order)） |
| 新しい worktree の自動初期化 | 初回起動時に git 管理外の設定ファイルをコピーし、`node_modules` をリンクまたはインストールします（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#worktree-initialization)） |
| 定時再起動 | `restartAt` で毎日自動で再起動します。ライセンスが毎日切れる開発サーバーに便利です（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#scheduled-restart)） |
| ブラウザー通知 | 予期せぬ停止、ビルドの失敗、ヘルス状態の変化、新バージョンをシステム通知でお知らせします（[詳細](https://devhub.vantist.dev/docs/ja/usage/#browser-notifications)） |
| エージェント向けの CLI と plugin | CLI、MCP、skill、監査ログ、env の値は既定でマスク、任意の管理 API token（[詳細](https://devhub.vantist.dev/docs/ja/agents/)） |
| 4 言語の UI | 繁體中文、English、日本語、한국어。ヘッダーで即時に切り替えられます（[詳細](https://devhub.vantist.dev/docs/ja/usage/#header)） |

![サービスのヘルス状態](docs/images/en/health-status.png)

![worktree の初期化ページ](docs/images/en/worktree-init-panel.png)

## アップデート

Claude Code では `/devhub:update` で自動更新をオンにします。ほかのエージェントや手動の更新コマンドは [Automatic updates](https://devhub.vantist.dev/docs/ja/agents/#automatic-updates)（英語）を参照してください。再起動が必要なのはコアが変わったときだけで、更新の通知が明示します。管理対象のサービスには影響しません。詳しくは [Does an update need a restart?](https://devhub.vantist.dev/docs/ja/agents/#does-an-update-need-a-restart)（英語）を参照してください。旧ソース（0.6.x 以前の社内 GitLab）からインストールした場合は [Migrating from the old source](https://devhub.vantist.dev/docs/ja/agents/#migrating-from-the-old-source)（英語）を参照してください。

## ドキュメント

ドキュメントは英語版（繁体字中国語版もあります）です。管理画面は現在、繁体字中国語のみで、英語版ドキュメントがボタン名を訳しています。

| ドキュメント | 読むタイミング |
|---|---|
| [Installation and first-time setup](https://devhub.vantist.dev/docs/ja/getting-started/) | 初回のインストール、設定ファイルの場所の確認、Orca なしでの worktree の取得 |
| [Configuration reference](https://devhub.vantist.dev/docs/ja/configuration/) | `services.json` のフィールド、prestart、スタック、依存関係とヘルスチェック、準備完了モデル、envFile とツールバージョンの要件、コンテナの種類、環境変数の調べもの |
| [Using the UI](https://devhub.vantist.dev/docs/ja/usage/) | サービスマトリクス、スタック、worktree の切り替え、ログ、エディター、アクティビティログの使い方 |
| [HTTPS reverse proxy](https://devhub.vantist.dev/docs/ja/https-proxy/) | サービスで開発ドメインを共有して HTTPS にする：Let's Encrypt（Cloudflare／DuckDNS）、ローカルの自己署名 CA、独自の証明書、詳細ルーティング（サブドメイン、ヘッダー、タイムアウト、HTTP/2）、設定パネル、社内プロキシ |
| [Podman / Docker containers](https://devhub.vantist.dev/docs/ja/containers/) | データベースなどのコンテナをサービスと一緒に起動する、または Containerfile／Dockerfile からビルドする |
| [Using devhub with agents](https://devhub.vantist.dev/docs/ja/agents/) | Claude Code、Codex、Antigravity にサービスを再起動させる：plugin のインストール、サーバーのコマンドと自動起動、CLI コマンド、MCP サーバー、exit code、予約、管理 API の token、監査 |
| [CLI and UI feature parity](https://devhub.vantist.dev/docs/ja/cli-parity/) | UI の機能に対応する CLI コマンドと、意図的に除外されたものの確認 |
| [Windows](https://devhub.vantist.dev/docs/ja/windows/) | Windows で動かすとき、IIS が 443 を占有しているとき、停止の挙動が異なるとき |
| [Troubleshooting](https://devhub.vantist.dev/docs/ja/troubleshooting/) | エラーや不審な挙動への対処を症状から調べる |
| [Development and maintenance](https://devhub.vantist.dev/docs/ja/development/) | コードの変更、テストの実行、ファイル構成とセキュリティモデルの把握、紹介ページのデプロイ |
| [Windows acceptance checklist](https://devhub.vantist.dev/docs/ja/windows-acceptance/) | 実機の Windows での検証と結果の報告 |
| [Glossary](https://devhub.vantist.dev/docs/ja/glossary/) | ドキュメントを書いたり翻訳したりする前に確認する、固定の訳語と書き方のルール |

## 開発

devhub 自体を開発するときは、clone してそのまま実行します。[Development and maintenance](https://devhub.vantist.dev/docs/ja/development/)（英語）を参照してください：

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## ライセンス

[MIT](LICENSE)
