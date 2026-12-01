# devhub

[繁體中文](README.md)｜[English](README.en.md)｜日本語｜[한국어](README.ko.md)

AI エージェント駆動開発のためのローカル開発ツールです。Claude Code、Codex、Antigravity が MCP、CLI、skill を通じて、サービスの起動・再起動・停止、git worktree の切り替え、ほかのエージェントに切り替えられないようにするサービスの予約（claim）を直接行い、人は頼むだけです。すべてのサービスは内蔵の HTTPS リバースプロキシで 1 つの開発ドメインにまとまり、Web UI ではエージェントが何をしたかを確認でき、自分で操作することもできます。

![devhub](docs/images/en/screenshot.png)

ホームページ：<https://devhub.vantist.dev/ja/>（英語：<https://devhub.vantist.dev/en/>）

> 日本語版のドキュメントは README だけです。リンク先の `docs/` は英語版（`docs/en/`）です。管理画面は現在、繁体字中国語のみで、英語版ドキュメントがボタン名を訳しています。

- サービスマトリクスとスタック：ワンクリックで起動・停止、順序付き起動、サービスごとに選べる worktree、Podman／Docker コンテナへの対応（コンテナは Containerfile／Dockerfile からビルドできます）。
- サービスの依存関係とヘルスチェック：`dependsOn`（`service_started`／`service_healthy`）が起動順を決め、`healthcheck`（http／tcp／exec。コンテナでも使えます）が healthy／unhealthy を表示し続けます。プロセスとコンテナは 1 つの準備完了モデルを共有します。
- 再現できる実行環境：`envFile` で `.env` を読み、`requires` で起動前にツールのバージョンを確認します（`.nvmrc`、`global.json`、`mise.toml` なども読み、何もインストールしません）。`devhub env <service>` と UI の「環境スナップショット」は、サービスの実際の cwd、環境変数（機密値はマスク）、ツールのバージョンを表示します。
- HTTPS 対応の内蔵リバースプロキシ：パスプレフィックスまたはサブドメインでサービスを区別し、ブラウザー側は HTTP/2、ヘッダー、パス書き換え、タイムアウトを設定でき、バックエンドが動いていないときは説明ページを表示します。証明書は Let's Encrypt（DNS-01、自動発行・更新）がおすすめで、ドメインがなければ DuckDNS、あれば Cloudflare を使い、macOS と Windows では sudo が不要です（DNS プロバイダーの token は管理画面の「設定」で自分で入力し、エージェントは求めず、扱いません）。オフラインのときや社内ネットワークが外向き通信を遮断するときは、devhub が自分で生成するローカル CA（ルート CA を 1 回信頼させます）か、自前の証明書ファイルを使います。`proxy.host` を設定しなければプロキシは無効になり、ほかの機能は通常どおり動きます。比較は [HTTPS reverse proxy](docs/en/https-proxy.md#recommended-order)（英語）を参照してください。
- 新しい worktree の自動初期化：新しい worktree で初めてサービスを起動するとき、devhub がメイン checkout から git 管理外の設定ファイルをコピーし、`node_modules` をリンクまたはインストールします。任意の `run` で、コピーできないローカル専用の設定（たとえば `skip-worktree` で変更を隠した追跡対象ファイルなど）のためのコマンドも実行できます。ヘッダーの「worktree の初期化」ページでは、プロジェクトごとの設定（コピー一覧、依存関係の扱い）と、それを上書きするサービスを確認・編集でき、サービスエディターで 1 つのサービスだけに設定することもできます。「候補を入力」は各サービスの `cwd` と `envFile` から推定します（パスだけで、内容は読みません）。1 つのサービスだけに関わる設定はサービス単位に入り、プロジェクト単位には複数のサービスが共有するものだけが入ります。

  ![worktree の初期化ページ](docs/images/en/worktree-init-panel.png)
- 定時再起動：サービスに `restartAt`（例：`["04:00", "13:30"]`、サーバーのローカル時刻）を設定すると、毎日自動で再起動します。ライセンスが毎日切れる開発サーバーに便利です。再起動されるのは実行中のサービスだけで、エージェントが予約中のサービスはスキップされ、過ぎた時刻の分は補いません。結果はアクティビティログとサービスのログに残り、サービス行に次回の再起動が表示され、UI、CLI（`devhub service restart-at`）、MCP のどれからでも設定できます。

  ![次回の再起動を表示するサービス行](docs/images/en/restart-at-row.png)
- ブラウザー通知：タブがバックグラウンドのとき、サービスの予期せぬ停止、起動／ビルドの失敗、ヘルス状態の変化、スタックの準備完了、新バージョンなどをシステム通知でお知らせします（「その他」メニューからオンにでき、項目を選べて、依存関係は増えません）。
- エージェント向けの CLI と plugin：Claude Code、Codex、Antigravity が（CLI または MCP で）自分でサービスを再起動でき、操作は監査ログに残ります。サービス設定の env の値は、既定でエージェントにはマスクされます（元の値は `--reveal` で表示）。管理 API は token を任意で使え（`devhub server token on`）、プロキシのドメイン上の `/devhub/` 入口はオフにできます（`devhub server proxy-admin off`）。どちらも既定ではオフです。

## クイックスタート

必要なもの：Node.js 20 以上。macOS、Linux、Windows 10／11。

**おすすめ：エージェント経由で使います。plugin をインストールし、clone は不要です。**plugin にはサーバー、CLI、skill がすべて入っています。

1. インストール：

   ```sh
   # Claude Code
   claude plugin marketplace add vantist/DevHub
   claude plugin install devhub@devhub

   # Codex
   codex plugin marketplace add vantist/DevHub
   codex plugin add devhub@devhub
   ```

   Antigravity：`agy plugin install https://github.com/vantist/DevHub`。詳しくは [Using devhub with agents](docs/en/agents.md#install-as-an-agent-plugin)（英語）を参照してください。旧ソース（社内の GitLab）からインストールした場合は、[旧ソースからの移行](#旧ソースからの移行)を参照してください。

   更新は[アップデート](#アップデート)を参照してください。

2. サーバーを起動：

   ```sh
   devhub server start
   ```

   <http://127.0.0.1:4999> を開きます。初回の起動で設定ファイルが作られるので、[Installation and first-time setup](docs/en/getting-started.md)（英語）に従ってサービスを追加します。既定では手動でしか起動できません。エージェントのセッション開始時に自動で起動したい場合は [agents.md](docs/en/agents.md#starting-the-server-and-autostart)（英語）を参照してください。

**別の方法（devhub 自体の開発向け）：clone してそのまま実行します。**

```sh
git clone https://github.com/vantist/DevHub.git devhub
cd devhub
npm ci
node devhub.mjs
```

## アップデート

```sh
# Claude Code：再起動後に反映（または Claude Code 内で /devhub:update を実行）
claude plugin marketplace update devhub && claude plugin update devhub@devhub

# Codex：起動時に自動でもアップグレードされます
codex plugin marketplace upgrade devhub && codex plugin add devhub@devhub

# Antigravity：もう一度インストール
agy plugin install https://github.com/vantist/DevHub

# git clone
git pull

# devhub がすでに動いている場合は、新しいバージョンに切り替えます
devhub server restart   # コアが変わったときだけ必要（更新の通知に書かれます）。管理中のサービスには影響しません
```

- **自動更新**：Claude Code では既定でオフです。`/devhub:update` か `devhub plugin autoupdate on` を実行するとオンになります。plugin のバージョン番号で判断するため、バージョンが上がっていなければ何も更新されず、バックグラウンド更新が失敗しても通知はありません。
- **再起動なしの更新**：UI、CLI、MCP、フック、skill の更新では devhub サーバーの再起動は不要です。サーバーが UI をその場で入れ替えるので、ページを再読み込みすれば足ります。再起動が必要なのはコアの変更だけで（`devhub server restart`）、再起動しても管理中のプロセスやコンテナは止まりません。通知には「再起動は不要」または「devhub サーバーの再起動が必要です（サービスには影響しません）」と表示され、更新に設定ファイルの形式変換が含まれるときは、設定が自動変換されること（先にバックアップします）も書かれます。
- **新バージョンの確認**：SessionStart フックと、管理画面のヘッダーにある「新版 x.y.z」のピルがどちらも通知します。通知するだけで更新はしません。ネットワークに触れるのは 1 時間に 1 回までです。手動で確認するには `devhub plugin check` を実行し、オフにするには `DEVHUB_NO_UPDATE_CHECK=1` を設定します。

「サーバー再起動が必要」ピルのポップオーバーには「devhub サーバーを今すぐ再起動」ボタンもあり、ページ内で確認すると devhub サーバーだけが再起動し（管理中のサービスには影響しません）、新しいサーバーの準備ができるとページが自動で再読み込みされます。

実行中のバージョン（`v0.12.1`）は devhub のタイトルの隣に常に表示され、そのポップオーバーにはインストール済みのバージョン、コアのバージョン、そのバージョンの Release ページと更新履歴へのリンクが表示されます。「新版」と「サーバー再起動が必要」のピルのポップオーバーには、実行中のバージョンから新バージョンまでの各バージョンの変更点が一覧されます（CHANGELOG より。最新版は展開され、全文を開くこともでき、長い内容はブロック内でスクロールします）。完全な更新履歴へのリンクもあり、`devhub plugin check` も要約を表示します。

![更新内容つきの新版ピル](docs/images/en/update-pill.png)

![ヘッダーのバージョンタグ](docs/images/en/version-tag.png)

詳しくは [Automatic updates](docs/en/agents.md#automatic-updates) と [Does an update need a restart?](docs/en/agents.md#does-an-update-need-a-restart)（どちらも英語）を参照してください。

### 旧ソースからの移行

0.6.x までは plugin を社内の GitLab からインストールしていましたが、そこはもう更新されません（0.6.x のバージョン確認は新しいリリースに届かず、通知も出ません）。そこからインストールした場合は GitHub に切り替えてください。設定、サービス、監査ログ（すべて `~/.config/devhub` の下）には影響しません：

```sh
# Claude Code：再起動後に反映
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity：もう一度インストールするだけ
agy plugin install https://github.com/vantist/DevHub
```

0.7.0 以降は、marketplace が `vantist/DevHub` 以外のソースで登録されていると、`devhub plugin check` と SessionStart フックがこれらのコマンドを表示します。

## ドキュメント

ドキュメントは英語版（繁体字中国語版もあります）です。管理画面は現在、繁体字中国語のみで、英語版ドキュメントがボタン名を訳しています。

| ドキュメント | 読むタイミング |
|---|---|
| [Installation and first-time setup](docs/en/getting-started.md) | 初回のインストール、設定ファイルの場所の確認、Orca なしでの worktree の取得 |
| [Configuration reference](docs/en/configuration.md) | `services.json` のフィールド、prestart、スタック、依存関係とヘルスチェック、準備完了モデル、envFile とツールバージョンの要件、コンテナの種類、環境変数の調べもの |
| [Using the UI](docs/en/usage.md) | サービスマトリクス、スタック、worktree の切り替え、ログ、エディター、アクティビティログの使い方 |
| [HTTPS reverse proxy](docs/en/https-proxy.md) | サービスで開発ドメインを共有して HTTPS にする：Let's Encrypt（Cloudflare／DuckDNS）、ローカルの自己署名 CA、独自の証明書、詳細ルーティング（サブドメイン、ヘッダー、タイムアウト、HTTP/2）、設定パネル、社内プロキシ |
| [Podman / Docker containers](docs/en/containers.md) | データベースなどのコンテナをサービスと一緒に起動する、または Containerfile／Dockerfile からビルドする |
| [Using devhub with agents](docs/en/agents.md) | Claude Code、Codex、Antigravity にサービスを再起動させる：plugin のインストール、サーバーのコマンドと自動起動、CLI コマンド、MCP サーバー、exit code、予約、管理 API の token、監査 |
| [CLI and UI feature parity](docs/en/cli-parity.md) | UI の機能に対応する CLI コマンドと、意図的に除外されたものの確認 |
| [Windows](docs/en/windows.md) | Windows で動かすとき、IIS が 443 を占有しているとき、停止の挙動が異なるとき |
| [Troubleshooting](docs/en/troubleshooting.md) | エラーや不審な挙動への対処を症状から調べる |
| [Development and maintenance](docs/en/development.md) | コードの変更、テストの実行、ファイル構成とセキュリティモデルの把握、紹介ページのデプロイ |
| [Windows acceptance checklist](docs/en/windows-acceptance.md) | 実機の Windows での検証と結果の報告 |
| [Glossary](docs/en/glossary.md) | ドキュメントを書いたり翻訳したりする前に確認する、固定の訳語と書き方のルール |

## ライセンス

[MIT](LICENSE)
