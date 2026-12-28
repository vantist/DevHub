# devhub

[繁體中文](README.md)｜[English](README.en.md)｜日本語｜[한국어](README.ko.md)

[![Release](https://img.shields.io/github/v/release/vantist/DevHub)](https://github.com/vantist/DevHub/releases/latest)
[![test](https://github.com/vantist/DevHub/actions/workflows/test.yml/badge.svg)](https://github.com/vantist/DevHub/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

AI エージェント駆動開発のためのローカル開発ツールです。Claude Code、Codex、Antigravity がサービスの起動・再起動・停止や git worktree の切り替えを直接行い、人は頼むだけです。

![devhub](docs/images/en/screenshot.png)

ホームページ：<https://devhub.vantist.dev/ja/>（英語：<https://devhub.vantist.dev/en/>）

## 何を解決するか

- エージェントがコードを直したあと、サービスの再起動や対応する worktree への切り替えも自分で行います。ウィンドウを切り替えてコマンドを打つ必要はありません。
- サービスの予約（claim）には理由が必須です。期限まではほかのエージェントに切り替えられず、何をしていていつ切れるかも伝わります。操作はすべて監査ログに残ります。
- ワークスペースのロック：依存している worktree を `git worktree lock` でロックし、整理で削除されないようにします。UI・CLI・MCP から操作でき、サービスのスクリプトに書き込まれたパスも警告します。
- すべてのサービスは内蔵の HTTPS リバースプロキシで 1 つの開発ドメインにまとまります。Web UI でエージェントの操作を確認でき、自分で操作もできます。

## インストール

必要なもの：Node.js 20 以上。macOS、Linux、Windows 10／11。plugin にはサーバー、CLI、skill がすべて入っているので clone は不要です。

**1 行でインストール**（インストール済みのエージェントを自動検出）：

```sh
npx @vantist/devhub install
```

PATH 上で見つかった `claude`、`codex`、`agy` それぞれに下の公式コマンドを実行し、設定ファイルは一切変更しません。`--claude`／`--codex`／`--agy` で対象のエージェントを指定、`--dry-run` はコマンドを表示するだけ、`update`、`uninstall` は更新と削除を実行します。自分で実行することもできます：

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

<details>
<summary>Orca</summary>

[Orca](https://github.com/stablyai/orca) に入れると、サイドバーでサービス、Proxy、通知、システムの状態を確認してサービスの起動・停止・再起動はサイドバーから直接、その他はワンクリックで agent に依頼でき、ステータスバーから devhub を起動・停止できます。MCP も付属します（[詳細](https://devhub.vantist.dev/ja/docs/agents/#orca-plugin)）。

```sh
orca plugin install vantist/DevHub
```

</details>

**またはエージェントに次の文を貼り付けます：**

```text
https://github.com/vantist/DevHub/blob/main/docs/ja/agents.md#agent-plugin-としてインストールする に従って、いま使っているエージェント用に devhub plugin をインストールし、続けて devhub server start を実行して、管理画面の URL を教えてください。
```

どれか 1 つを入れると、管理 UI にまだ入れていない agent が表示され、「インストール」を押すだけで追加できます（[説明](https://devhub.vantist.dev/docs/ja/agents/#管理-ui-から-plugin-をインストールする)）。

詳しくは [agent での使い方](https://devhub.vantist.dev/docs/ja/agents/#agent-plugin-としてインストールする)を参照してください。

## クイックスタート

1. サーバーを起動：`devhub server start`。
2. <http://127.0.0.1:4999> を開き、[インストールと初回セットアップ](https://devhub.vantist.dev/docs/ja/getting-started/)に従って最初のサービスを追加します。
3. エージェントに戻って、こう頼みます：
   - 「api サービスを再起動して」
   - 「web を feature/login の worktree に切り替えて起動して」
   - 「db サービスを予約して、ほかのセッションに切り替えさせないで」

既定ではサーバーは手動でしか起動できません。エージェントのセッション開始時に自動で起動したい場合は [サーバーの起動と自動起動](https://devhub.vantist.dev/docs/ja/agents/#サーバーの起動と自動起動)を参照してください。

## 機能

| 機能 | 説明 |
|---|---|
| サービスマトリクスとスタック | ワンクリックで起動・停止、依存関係に沿った並列起動、サービスごとの worktree、Podman／Docker コンテナ（[Using the UI](https://devhub.vantist.dev/docs/ja/usage/#サービスマトリクス)、[containers](https://devhub.vantist.dev/docs/ja/containers/)） |
| worktree をひと目で | ブランチのフルネームがプロジェクト名の下に表示され、クリックするとそのプロジェクトの worktree だけを、未コミットの変更、agent の予約、最終コミット時刻と一緒に一覧できます（[詳細](https://devhub.vantist.dev/docs/ja/usage/#worktree)） |
| 依存関係とヘルスチェック | `dependsOn` が起動順を決め、`healthcheck` が healthy／unhealthy を表示し続けます（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#依存関係とヘルスチェック)） |
| 再現できる実行環境 | `envFile`、ツールバージョンの確認、環境スナップショット。機密値はマスクされます（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#再現可能な実行環境)） |
| HTTPS リバースプロキシ | パスプレフィックスまたはサブドメインで 1 つの開発ドメインを共有。Let's Encrypt の自動発行・更新、またはローカル CA（[詳細](https://devhub.vantist.dev/docs/ja/https-proxy/#推奨される順序)） |
| 複数のドメインと port | `proxy.domains` で無関係なドメインにそれぞれ証明書を持たせて分離し、サービスの `listen` で HTTPS port を追加、`upstreamHost` で `[::1]` だけにバインドするバックエンドへ転送。本番と同じ FQDN／port の振り分けをローカルで再現できます（[詳細](https://devhub.vantist.dev/docs/ja/https-proxy/#追加ドメイン)） |
| 新しい worktree の自動初期化 | 初回起動時に git 管理外の設定ファイルをコピーし、`node_modules` をリンクまたはインストールします（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#worktree-の初期化)） |
| 定時再起動 | `restartAt` で毎日自動で再起動します。ライセンスが毎日切れる開発サーバーに便利です（[詳細](https://devhub.vantist.dev/docs/ja/configuration/#定時再起動)） |
| 起動時の復元 | 任意（既定はオフ）：devhub の起動時に、停止していないのにプロセスが消えたサービスを元の worktree で起動し（再起動でもプロセス終了でも）、必要ならコンテナエンジンも起動します（[詳細](https://devhub.vantist.dev/docs/ja/usage/#起動時のサービス復元)） |
| ブラウザー通知 | 予期せぬ停止、ビルドの失敗、ヘルス状態の変化、新バージョンをシステム通知でお知らせします（[詳細](https://devhub.vantist.dev/docs/ja/usage/#ブラウザー通知)） |
| エージェント向けの CLI と plugin | CLI、MCP、skill、監査ログ、env の値は既定でマスク、任意の管理 API token（[詳細](https://devhub.vantist.dev/docs/ja/agents/)） |
| AI 提案（既定はオフ） | 右下やサービス横の ✦ からチャットパネルを開き、続けて質問もできます。ローカルの Claude Code、Codex、Antigravity が変更案を出します（agent は devhub の読み取り専用ツールで状態を確認するだけです）。差分を確認して「適用」を押したときだけ書き込みます。有効にするには同意が必要です（[詳細](https://devhub.vantist.dev/docs/ja/usage/#ai-提案)） |
| 4 言語の UI | 繁體中文、English、日本語、한국어。ヘッダーで即時に切り替えられます（[詳細](https://devhub.vantist.dev/docs/ja/usage/#ヘッダー)） |
| ライト／ダーク外観 | システム、ライト、ダークから選択。既定は OS に追従し、ヘッダーで即時に切り替え、選択はブラウザーごとに保存されます（[詳細](https://devhub.vantist.dev/docs/ja/usage/#ヘッダー)） |

<details>
<summary>転送専用ルートの編集</summary>

転送専用ルートでは複数ドメインでアップストリームを共有できます。他のサービスは `env` から URL を参照できます。 [転送専用ルートの編集](https://devhub.vantist.dev/docs/en/https-proxy/#forward-only-routes)

![転送専用ルートの編集](site/img/en/forward-route-editor.png)

</details>

![worktree 切り替えメニュー](docs/images/en/worktree-switcher.png)

![サービスのヘルス状態](docs/images/en/health-status.png)

![Proxy の証明書と待ち受けの状態](docs/images/en/proxy-status.png)

![worktree の初期化ページ](docs/images/en/worktree-init-panel.png)

![AI 提案のチャットパネル](docs/images/en/ai-suggest.png)

![起動時の復元通知](docs/images/en/restore-after-reboot.png)

## アップデート

Claude Code では `/devhub:update` で自動更新をオンにします。ほかのエージェントや手動の更新コマンドは [自動更新](https://devhub.vantist.dev/docs/ja/agents/#自動更新)を参照してください。再起動が必要なのはコアが変わったときだけで、更新の通知が明示します。管理対象のサービスには影響しません。詳しくは [更新後に再起動は必要か](https://devhub.vantist.dev/docs/ja/agents/#更新後に再起動は必要か)を参照してください。旧ソース（0.6.x 以前の社内 GitLab）からインストールした場合は [Migrating from the old source](https://devhub.vantist.dev/docs/ja/agents/#旧ソースからの移行)を参照してください。

## ドキュメント

管理 UI は繁体字中国語、英語、日本語、韓国語に対応しています。ドキュメントのボタン名は、管理 UI の日本語表示に合わせています。

| ドキュメント | 読むタイミング |
|---|---|
| [インストールと初回セットアップ](https://devhub.vantist.dev/docs/ja/getting-started/) | 初めてインストールするとき、設定ファイルの場所を知りたいとき、repo リストと worktree のソース |
| [設定リファレンス](https://devhub.vantist.dev/docs/ja/configuration/) | `services.json` のフィールド、prestart、スタック、依存関係とヘルスチェック、準備完了モデル、envFile とツールのバージョン要件、コンテナの kind、環境変数を調べるとき |
| [UI の使い方](https://devhub.vantist.dev/docs/ja/usage/) | サービスマトリクス、スタック、worktree の切り替え、ログ、エディター、アクティビティログの使い方を知りたいとき |
| [HTTPS リバースプロキシ](https://devhub.vantist.dev/docs/ja/https-proxy/) | 各サービスで開発用ドメインと HTTPS を共有したいとき：Let's Encrypt（Cloudflare／DuckDNS）、ローカルの自己署名 CA、独自の証明書、高度なルーティング（サブドメイン、その他のドメイン、追加 port、ヘッダー、タイムアウト、HTTP/2）、設定パネル、社内プロキシ |
| [Podman / Docker コンテナ](https://devhub.vantist.dev/docs/ja/containers/) | データベースなどのコンテナをサービスと一緒に起動したいとき、Containerfile／Dockerfile からビルドしたいとき |
| [agent での使い方](https://devhub.vantist.dev/docs/ja/agents/) | Claude Code、Codex、Antigravity からサービスを再起動させたいとき：plugin のインストール、サーバーコマンドと自動起動、CLI コマンド、MCP サーバー、終了コード、claim、管理 API token、監査 |
| [CLI と UI の機能対応](https://devhub.vantist.dev/docs/ja/cli-parity/) | UI のある機能がどの CLI コマンドに対応するか、意図的に除外されているものは何かを調べるとき |
| [制限](https://devhub.vantist.dev/docs/ja/limitations/) | devhub を選ぶ前に、やらないことと既知の制限を確かめるとき |
| [Windows](https://devhub.vantist.dev/docs/ja/windows/) | Windows で実行するとき、IIS が 443 を使っているとき、停止の挙動が違うとき |
| [トラブルシューティング](https://devhub.vantist.dev/docs/ja/troubleshooting/) | エラーや異常な動作に遭遇したとき、症状から対処法を探す |
| [開発とメンテナンス](https://devhub.vantist.dev/docs/ja/development/) | コードを変更する、テストを実行する、ファイル構成とセキュリティモデルを理解する、紹介ページをデプロイするとき |
| [Windows 受け入れチェックリスト](https://devhub.vantist.dev/docs/ja/windows-acceptance/) | 実際の Windows で検証して結果を報告するとき |
| [用語集](https://devhub.vantist.dev/docs/ja/glossary/) | ドキュメントを書く・翻訳する前に、訳語の固定ルールと書き方を確認するとき |

## 開発

devhub 自体を開発するときは、clone してそのまま実行します。[開発とメンテナンス](https://devhub.vantist.dev/docs/ja/development/)を参照してください：

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## ライセンス

[MIT](LICENSE)
