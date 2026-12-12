---
title: "開発とメンテナンス"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../development.md)｜[English](../en/development.md)

# 開発とメンテナンス

目次：[テスト](#テスト)・[ファイル構成](#ファイル構成)・[セキュリティモデル](#セキュリティモデル)・[デザインシステム](#デザインシステム)・[紹介ページのデプロイ](#紹介ページのデプロイ)・[ドキュメントサイト](#ドキュメントサイト)・[ドキュメントの多言語対応](#ドキュメントの多言語対応)・[管理 UI の多言語対応](#管理-ui-の多言語対応)・[リリースとバージョニング](#リリースとバージョニング)

## テスト

```sh
npm ci
node --test test/    # テストを実行
```

テストにはドキュメントのリンクチェック（`test/docs-links.test.mjs`）が含まれます：README、`docs/*.md`、`skills/`、`commands/`、`site/index.html` の中の相対リンクとアンカーは、存在するファイルと見出しを指している必要があります。ドキュメントや見出しを追加・改名したあとに実行してください。

**CI**：`.github/workflows/test.yml` は、push と PR のたびに、Linux、macOS、Windows（現在の LTS の Node）で `npm test` を実行します。3 つすべてが通る必要があります。POSIX にしかない動作は、テストの中で理由を付けて明示的にスキップされます：プロセスグループと SIGTERM/SIGKILL（`stop.test.mjs`。Windows は taskkill を使います）、ファイルのパーミッションビット（`assertMode`。Windows は icacls を使います）、`execFile` が直接実行できる `podman`（`podman*.test.mjs` と `cli-admin.test.mjs` のコンテナテスト。偽の podman は shebang のスクリプトで、Windows には対応する `.exe` がありません）。`orca` のような偽の外部コマンドは、Windows では `.cmd` のラッパーとして書かれます（`test/platform-helpers.mjs` の `writeFakeBin`）。`.gitattributes` が LF に固定しているので、CRLF がコアファイルのハッシュやドキュメントの形式のテストを壊すことはありません。Windows の受け入れの実施状況は、引き続き [windows-acceptance.md](windows-acceptance.md) で管理されています。

統合テストで、条件が成り立つのを待つときは、常に `test/wait.mjs` の `waitFor(fn, {timeout, what})`（条件が成り立つまでポーリングし、タイムアウトしたら例外を投げる）を使ってください。固定の `sleep` や回数に上限のあるループは使わないでください。高負荷のとき、前者は遅くなるだけですが、後者は断続的に失敗します。

## ファイル構成

ソースファイルは用途ごとに `src/` の下にまとめられています：`src/server/`（サーバー専用）、`src/cli/`（CLI と MCP）、`src/shared/`（CLI とサーバーで共有）、`src/ui/`（管理 UI。ブラウザーとテストで共有するモジュールも含む）。リポジトリのルートには、agent が決まった場所に期待するファイルと `devhub.mjs` だけを置いています。下の表の `.mjs` のパスは、特に記載がなければすべて `src/` の下です。

| ファイル | 説明 |
|---|---|
| `devhub.mjs`、`src/server/main.mjs` | メインプログラム：HTTP サーバー、管理 API、プロセス管理、スタック、プロキシの起動順序。ルートの `devhub.mjs` は 2 行の shim です（長期的な入口：`node devhub.mjs`、実行時のコピーとプロセスの検出はすべてこれに依存します）。実装は `src/server/main.mjs` にあります |
| `src/ui/index.html`、`src/ui/tokens.css`、`src/ui/assets/` | 管理 UI（単一ファイル、ビルドステップなし）、デザイン tokens、アイコン |
| `src/ui/i18n.mjs`、`src/ui/i18n/*.mjs` | 管理 UI の多言語対応：`t()`、言語の検出、zh-TW／en／ja／ko のロケールファイル（[管理 UI の多言語対応](#管理-ui-の多言語対応)を参照） |
| `src/shared/platform.mjs` | プラットフォーム層：port のリスナー、プロセス名、起動／停止、パス、ファイルのパーミッション、バインドアドレスにおけるオペレーティングシステム（POSIX／Windows）の違い |
| `src/server/worktreeinit.mjs` | 新しい worktree の自動初期化（依存パッケージなし。git、ファイルシステム、インストールコマンドは注入可能）：パターンの検証、git による「無視されていてパターンに一致する」ファイルの照合、安全なコピー、自動提案、`node_modules` のリンク／インストールの切り替え。API と CLI（`worktree-init`）は `src/server/main.mjs` と `src/cli/cli.mjs` にあります |
| `src/server/suggest.mjs` | まだ devhub にないプロジェクトの検出（読み取り専用、ファイルシステムは注入可能）：package.json、launchSettings.json、Python、compose、Procfile、`.env` の `PORT` をスキャンして、根拠と信頼度付きの候補の設定を作ります。依存関係の検出は `worktreeinit.mjs` の `detectDep` を再利用します。`devhub service suggest` と SessionStart の hook が使います |
| `src/server/restore.mjs` | 起動時の復元：起動時刻の判定と `server.restoreOnBoot`。復元の流れ（`onServerStart`、`restoreServices`）は `src/server/main.mjs` |
| `src/server/worktrees.mjs` | Orca がないとき、設定の `repos` から `git worktree list --porcelain` で worktree を取得します |
| `src/server/proxy.mjs` | 組み込みのリバースプロキシ：ルートの照合、HTTP／WebSocket の転送 |
| `src/server/proxypages.mjs` | プロキシの説明ページ（ルートなし、バックエンドに到達できない）：最小限の 4 言語の辞書、`Accept-Language` による選択、自己完結した HTML |
| `src/server/certs.mjs` | Let's Encrypt（DNS-01）の証明書の発行、保存、更新。Cloudflare プロバイダー |
| `src/server/dnsproviders.mjs` | DNS プロバイダーの選択と DuckDNS の実装（TXT と A レコードの設定／クリア、伝播の待機）、公開 DoH での A レコードの検索 |
| `src/server/dnswire.mjs` | 最小限の DNS パケットの問い合わせ：ローカルの DNS リゾルバーに直接尋ねて rcode と SOA を取得し、ネガティブキャッシュとリバインディング保護を見分けます |
| `src/server/netproxy.mjs` | `HTTPS_PROXY`／`HTTP_PROXY`／`NO_PROXY` のサポート |
| `src/shared/config.mjs` | 設定ファイルの場所と初回の作成 |
| `src/server/security.mjs` | 管理 API の Host／Origin／ヘッダーのチェック |
| `src/server/svc.mjs` | サービス編集の検証、prestart の判断 |
| `src/shared/health.mjs` | `dependsOn` の解決と依存関係の順序、`healthcheck` の検証とプローブ、継続的なヘルス状態 |
| `src/cli/cli.mjs`、`bin/devhub.mjs` | devhub の CLI（管理 API の薄いクライアント）とその入口 |
| `src/cli/cli-admin.mjs`、`src/cli/cliutil.mjs`、`src/cli/clihelp.mjs` | CLI のプロキシ／証明書／machine／設定のコマンド、共有のヘルパー（終了コード、`--set`、`--yes` の確認）、グループ化されたヘルプ。CLI がインポートするのは、依存パッケージのないこれらのファイルだけです |
| `src/cli/mcp.mjs` | `devhub mcp`：stdio MCP サーバー。カテゴリごとにグループ化されたツール（`action` パラメーターがサブ操作を選ぶ）が CLI の引数を組み立てて、`src/cli/cli.mjs` の `main` を呼び出します。依存パッケージなし（公式 SDK は `test/mcp.test.mjs` でクライアントとして使うだけです） |
| `src/shared/release.mjs`、`src/server/assets.mjs`、`src/server/migrate.mjs` | 再起動なしの更新を支える 3 つの部品：`src/shared/release.mjs`（コアファイルの一覧とハッシュ、`coreVersion` の比較、管理 API のプロトコルバージョンとゲート）、`src/server/assets.mjs`（サーバーが、インストール済みでコアが互換性のある最新のバージョンディレクトリから UI の資産を提供）、`src/server/migrate.mjs`（`services.json`／`state.json` の `schemaVersion` とマイグレーション、バックアップ、新しいフォーマットの拒否）。`scripts/core-hash.mjs` は `coreVersion` を上げます |
| `src/shared/paths.mjs` | プロジェクトルート（`ROOT`）の唯一の出どころ：ファイルから上へたどって `package.json` を探すので、ファイルをサブディレクトリに移しても変更は不要です。ほかのファイルは `import.meta.url` からルートを自分で導かないでください |
| `src/shared/serverctl.mjs` | `devhub server` のロジック：server.json、単一インスタンスの検出、バックグラウンドの起動／停止、autoStart。CLI とサーバーで共有し、依存パッケージなし |
| `src/ui/notify.mjs` | ブラウザー通知の純粋なロジック（ブラウザーとテストで共有）：`diffState` は前後の状態からイベントを作り、`createNotifier` は設定／タブの可視性／デバウンスで送信するかどうかを決め、`notifySupport` は利用可能かどうかを判定します。Notification の呼び出しと設定の保存は `src/ui/index.html` にあります |
| `src/server/updatecheck.mjs` | 管理 UI の新バージョン確認サービス：子プロセスで `src/cli/pluginupdate.mjs --refresh` を実行し（イベントループをブロックしません）、`GET /api/update` と `POST /api/update/check` を提供します。自動確認は 1 時間に 1 回、手動の確認は 10 秒の間隔で、`DEVHUB_NO_UPDATE_CHECK=1` でオフにできます |
| `src/cli/pluginupdate.mjs` | plugin の自動更新：Claude Code の `settings.json` の autoUpdate のスイッチ（冪等、バックアップ付き）とリモートのバージョン確認（キャッシュ、バックグラウンド）。CLI の `devhub plugin` と SessionStart の hook が共有し、依存パッケージなし |
| `src/server/plugins.mjs` | 各 agent（Claude Code、Codex、Antigravity、git clone）の devhub plugin の検出と更新：ファイルを読むだけでバージョンとサーバーのソースを検出し、更新には公式の CLI（`claude`、`codex`、`agy`、`git`）を実行します。agent の設定ファイルは変更しません。`GET /api/plugins` と `POST /api/plugins/update` を提供し、CLI の `devhub plugin list / update` と MCP の `devhub_plugin` が共有します。依存パッケージなし |
| `packages/installer/` | npm パッケージ `@vantist/devhub`（`npx @vantist/devhub install`）：PATH 上の `claude`、`codex`、`agy` を探し、公式の plugin のインストール・更新・削除コマンドを代わりに実行します。設定ファイルは変更しません。独自の `package.json` を持ち、依存なしで repo のほかのファイルに依存しません（公開するのは `bin/`、`src/` だけ）。テストは `test/installer.test.mjs` |
| `scripts/session-hint.mjs` | Claude Code の SessionStart の hook：devhub の状態を知らせ、autoStart がオンなら起動します |
| `src/server/audit.mjs`、`src/server/claims.mjs` | 操作の監査ログ、agent の claim |
| `skills/devhub/SKILL.md`、`skills/devhub/references/` | agent 向けの skill：メインファイルには常に必要な流れとルールだけを置き、残りは references（英語）に分けてあります |
| `src/shared/lib.mjs`、`src/ui/stackstate.mjs` | スタックの展開、起動／停止の計画、GitLab の名前などの純粋なロジック |
| `config/services.example.json` | 設定の例 |
| `docs-site/` | ドキュメントサイト（Astro Starlight、独立したパッケージ。`docs/` を直接読みます）：`astro.config.mjs`（言語、サイドバー）、`src/plugins/remark-docs.mjs`（リンクの書き換え）、`scripts/check-dist.mjs`（ビルド結果のチェック）。[ドキュメントサイト](#ドキュメントサイト)を参照 |
| `site/index.html`、`site/en/index.html` | 紹介ページ：繁体字中国語（`/`）と英語（`/en/`）のそれぞれに完全な静的ページが 1 つずつあり、`site/site.css`、`site/site.js`、画像を共有し、外部リソースはありません |
| `test/` | 単体テストと統合テスト（`test/fixtures` には一般的なルートの例があります） |

個人設定、証明書、`cf.env`、`.devhub/`（状態、ログ、キャッシュ）は、repo の外にあるか、`.gitignore` に載っています。

## セキュリティモデル

**脅威モデル**：devhub は任意のコマンドを起動できる、常駐のローカルサービスなので、守るのは「誰が管理 API にコマンドを出せるか」です。

| 誰が | 何に届くか | 防御 |
|---|---|---|
| 同じネットワークセグメントのマシン | 管理 API は 127.0.0.1 にだけバインドされます。macOS ではプロキシがすべてのインターフェースにバインドされますが（OS の制限）、接続層が 127.0.0.1／::1 以外の接続元を破棄します | 接続できません |
| ブラウザー内の任意のウェブサイト | `http://127.0.0.1:4999` に fetch／フォーム／img／iframe を送れます | Origin、Sec-Fetch-Site、独自のヘッダーと JSON、frame-ancestors、CORS ヘッダーを送らない |
| DNS リバインディングのウェブサイト | 127.0.0.1 に解決されるドメイン | Host の許可リスト。プロキシの TLS 証明書にはほかのドメインを含めない |
| ローカルのほかのプロセス／同じマシンのほかのユーザー | 127.0.0.1:4999 に直接接続できます | 既定では**防御しません**（オーナーの権限と同等）。共有ホストでは `server.requireToken` を有効にしてください（「管理 API token」を参照） |
| 同じドメインのほかの開発サービス（プロキシの `/other-path`） | `/devhub/` と同じオリジン | 既定では**防御しません**。`server.adminViaProxy: false` でプロキシの入口をオフにするか、token を有効にしてください（cookie は `/devhub` のパスに限定されます）（下を参照） |

起動コマンドは Web ページから設定でき、ローカルでのリモート実行に相当するため、すべての管理 API リクエストは次のチェックを通る必要があります。

- **ローカルの接続元だけ**：管理 UI は 127.0.0.1 にだけバインドされます。プロキシの `/devhub` もプロキシ全体も、127.0.0.1 からの接続だけを受け付けます。
- **Host のチェック**：`127.0.0.1:<port>`、`localhost:<port>`、設定された `proxy.host` だけを受け付けます（DNS リバインディング対策）。
- **クロスサイトの防御**：ブラウザーが `Sec-Fetch-Site` を付けていて、その値が `same-origin`／`none` 以外のナビゲーションでないリクエストは、常に拒否されます（`Origin` のないクロスサイトの GET もブロックされます）。`Origin` があるときは Host と同じオリジンである必要があります。状態を変えるリクエスト（POST／PUT／DELETE）には `X-Devhub: 1` と `Content-Type: application/json` が必要で、クロスサイトの単純なリクエストにはできません。curl で呼び出すときは、この 2 つのヘッダーを送ってください。
- **レスポンスヘッダー**：管理 UI のすべてのレスポンスに `Content-Security-Policy`（同一オリジンのリソース、同一オリジンの接続、`frame-ancestors 'none'`、`<base>`／フォーム／`<object>` なし）、`X-Frame-Options: DENY`、`nosniff`、`Referrer-Policy: no-referrer`、`Cross-Origin-Resource-Policy: same-origin` が付きます。ページは埋め込めないので、「再起動」や「停止」を誤ってクリックさせる攻撃（clickjacking）を防げます。ページは単一ファイルなので、CSP はインラインの script／style を許可したままです。
- **実行者とセッションはラベルにすぎません**：`X-Devhub-Actor` と `X-Devhub-Session` は、表示、監査、agent 間の claim の調整に使われます。認可の根拠ではなく、認可は上のローカルの接続元とヘッダーのチェックによります。
- **許可リスト**：API が受け付けるのは、設定にあるサービスの key と、Orca が一覧する worktree のパスだけです。外部コマンドにはすべてタイムアウトがあります。
- **パスの検証**：`cwd`、`envFile`、`prestart` の `cwd`／`watch`、`build` の `context`／`file`、`composeFile` は、worktree 内の相対パスである必要があります。`..`、先頭の `/` や `\`、Windows のドライブ文字（`C:`）、NUL は拒否されます。シンボリックリンクは解決も防御もされません（設定はオーナーが書くものですし、worktree はもともとコードが実行されるディレクトリです）。例外は、ファイルを書き込む `worktreeInit` のコピーです：宛先の途中のシンボリックリンクが worktree の外を指していないかを追加で確認し、既存のファイルを上書きせず、シンボリックリンクであるソースはスキップします。`worktreeInit.deps[].path` と `copy` のパターンも、`..` と絶対パスを拒否します。`deps[].cmd` は `prestart` と同様にシェルを通り、オーナーの入力です。
- **シェルを通らないコマンド**：外部コマンド（git、podman、docker、orca、glab、lsof）は常に引数の配列です。オーナー自身の `cmd`、`prestart`、`healthcheck.exec` だけがシェルを通り、それが機能そのものです。コンテナの `createArgs`、`volumes`、`build.args` もオーナーの入力で（`createArgs` は `--privileged` を渡せます）、設定を変更できる人はすでにコマンドを実行できるので、防御は「誰が API を呼び出せるか」にあります。
- **秘密のマスク**：`GET /api/config`／`devhub config export` と環境スナップショット（`devhub env`、UI、MCP の `devhub_observe` の `env`）は、名前が秘密らしい値（token、secret、password、api key、credential、private key、auth、dsn、jwt、cookie、bearer、salt、signing、connection string）を `***` にマスクし、ほかの値の中の URL の認証情報を `user:***` にマスクします（たとえば `postgres://app:***@db`）。監査ログに記録されるのはフィールド名だけで、プロキシのログに記録されるのはパスだけで、クエリは記録されません。
- **ファイルのパーミッション**：状態とログのディレクトリは 0700、`state.json` とログファイルは 0600（既存のログファイルはパーミッションを保ち、0700 のディレクトリで守られます）。設定ファイル、監査ログ、claim は 0600。ローカル CA の秘密鍵、ACME のアカウント鍵、token ファイルは 0600。
- **token の保護**：Cloudflare の token は、証明書を要求するときにだけ読まれ、ログ、UI、API のレスポンスに現れることはありません。GitLab の検索は `glab` のログインを再利用し、devhub が GitLab の token に触れることはありません。

### 管理 API token（任意）

既定ではオフで、動作はこれまでとまったく同じです（個人の開発マシンは「あなた自身」と同等です）。共有ホストや、信頼できないプロセスが同じマシンで動いている場合に有効にしてください。

```sh
devhub server token on           # server.requireToken: true を書き込み、0600 の admin.token を作成します（設定ディレクトリ内）
devhub server token url          # Web のログイン URL http://127.0.0.1:4999/?token=… を表示します（一度開く）
devhub server token regenerate   # 新しい token にします。古い token とブラウザーの cookie はすぐに無効になります
devhub server token off          # オフにして、token ファイルを削除します
```

- **CLI／MCP／plugin は自動で送ります**：CLI はリクエストのたびに `admin.token` を読んで（`DEVHUB_TOKEN_FILE` でパスを指定可能）`X-Devhub-Token` を送ります。MCP と SessionStart の hook は同じ CLI／serverctl を通るので、設定は不要です。curl で呼び出すときは、自分でヘッダーを送ってください：`curl -H "X-Devhub: 1" -H "X-Devhub-Token: $(cat ~/.config/devhub/admin.token)" …`。
- **Web ページ**：初回は `?token=` を付けて開きます。サーバーはそれを `HttpOnly; SameSite=Strict` の cookie に交換し（プロキシのドメイン経由では `Secure` を付け、パスを `/devhub` に限定するので、同じドメインのほかの開発サービスには届きません）、token のない URL にリダイレクトします。`?token=` は GET でだけ機能します。
- **token がない、または誤っている**と、取得方法を説明するメッセージ付きで 401 を返します（`devhub server token url`）。ブラウザーでページを開くと、同じ説明ページが表示されます。token なしの `GET /api/server` は、`devhub server status／start` がそれを devhub と認識できるように、最小限の情報（`devhub: true`）を返します。
- これは**追加の層**です：Host／Origin／`Sec-Fetch-Site`／独自ヘッダーのチェックは引き続き先に通る必要があります。token は 32 バイトのランダムな値で、一定時間で比較されます。`server.requireToken` はリクエストのたびに読み直されるので、変更はすぐに有効になります。設定ファイルが壊れていても token ファイルが残っていれば、token は引き続き必要です。
- UI にスイッチはありません（有効にすると UI がすぐに締め出されてしまい、先にログイン URL が必要になります）。設定パネルには、有効になっていることと token ファイルの場所だけが表示されます。
- トレードオフ：cookie は port に関係なくホスト名（127.0.0.1）にスコープされるので、同じホストのほかの port のローカルサービスが、リクエストにそれを見ることになります（HttpOnly はページの JS を防ぐだけです）。避けるには、ヘッダー方式（CLI）を使うか、127.0.0.1 のほかの port で信頼できないサービスを動かさないでください。

### プロキシの入口を無効にする（server.adminViaProxy）

既定は `true`（`https://<host>/devhub/` が使える状態を保ちます）。`false` にすると（`devhub server proxy-admin off` または設定パネルのチェックボックス）、プロキシのドメイン上の `/devhub` は常に 404 を返し、管理 UI は `http://127.0.0.1:4999` だけになります。オリジンが異なるので、同じドメインの XSS の穴のある開発用ウェブサイトからは届きません。すぐに有効になります。オフにすると、プロキシのドメインですでに開いている管理ページは動かなくなるので、代わりに 127.0.0.1 の URL を開いてください。

### env 値のマスク（reveal）

`GET /api/state` が返す各サービスの `conf` では、`env`、コンテナの `environment`、`build.args` の値が、既定で秘密のルールによってマスクされます（上の「秘密のマスク」を参照）。`devhub service show` も同じです。元の値が必要なときは、API に `?reveal=1`、CLI に `--reveal` を付けます。UI の編集フォームは、開くときに reveal で元の値を自動的に取得します。保存（`POST`／`PUT /api/services`、`service add／update`）では、値が `***` のフィールド（または URL の中に `:***@` があるもの）は、説明付きで拒否されます。マスクされた表示用の値を書き戻して、本当の秘密を上書きしないためです。`--set` だけの `service update` は自動で元の値を土台にするので、影響を受けません。MCP には設定を表示するツールがなく（`devhub_env` は常にマスク）、agent が MCP で元の値を取得することはできません。

### 既知のトレードオフ（未対応）

- **`server.requireToken` がなければ**、同じマシンのほかのプロセスやユーザーが 127.0.0.1:4999 を直接呼び出してコマンドを実行できます。`server.adminViaProxy: false` がなければ、プロキシのドメイン下の同じオリジンのほかの開発サービスが、管理 API を呼び出せます。どちらも任意で、既存の使い方を保つために既定ではオフです。
- **`--reveal` に追加の認可はありません**：API を呼び出せる人（agent の CLI を含む）は、元の値を取得できます。それを防ぐには、token を有効にして、agent に token ファイルを読ませないでください。機密性の高い値は、`envFile` に入れることもできます（設定ファイルには入らず、環境スナップショットでマスクされます）。
- **Windows でのバージョン確認**：`requires` はツール名（node や python などの固定の一覧）で `<ツール> --version` を実行します。Windows ではサービスの cwd を先に探すので、プロジェクトのディレクトリに同名の実行ファイルがあるとそれが実行されます。プロジェクトのコードはもともと起動コマンドで実行されるので、別途の防御はありません。

## 状態スナップショットとパフォーマンス

- `GET /api/state` はバックグラウンドのスナップショットを返し（約 2.5 秒ごとに更新され、同時に動く計算は 1 つだけ。読み手が 15 秒いないと一時停止）、リクエストの中では計算しません。`?refresh=1` は、強制的な再計算が 1 回終わるのを待ちます。GET 以外の操作の前後にはすぐに再計算されるので、操作のあとの読み取りは常に新しい状態を見ます。devhub の外で起きた変更（手で起動したプロセスなど）は、最大で約 2.5 秒遅れます。
- 外部の使用者：すべての port のリスナーを一度に問い合わせます（POSIX では 1 回の `lsof -nP -iTCP -sTCP:LISTEN`、Windows では 1 回の `netstat -ano`）。結果は 3 秒の TTL で共有されます。停止／引き継ぎは、引き続き各 port をその場で問い合わせます。
- プロファイリング：`DEVHUB_PROFILE=1 node devhub.mjs` で、すべての外部コマンドと `computeState` のサブステップの時間、および 50ms を超えるイベントループの遅延が、stderr に出力されます（`[profile] …`）。
- UI は 3 秒のポーリングを続けます（スナップショットを読むだけで、コストはほぼゼロです。SSE は再接続とプロキシのバッファリングを別途扱う必要があり、その価値はありません）。タブが非表示の間は一時停止し、戻るとすぐに追いつきます。

## デザインシステム

UI と紹介ページで共有するデザイン tokens は [`src/ui/tokens.css`](../../src/ui/tokens.css) にあり、デザインのルールは [`docs/design-system/devhub/MASTER.md`](../design-system/devhub/MASTER.md) にあります。

## 紹介ページのデプロイ

紹介ページは [`site/index.html`](../../site/index.html)（繁体字中国語）と [`site/en/index.html`](../../site/en/index.html)（英語）です：それぞれが完全な静的ページで、`site/site.css`、`site/site.js`、`site/img/` を共有し、外部リソースも実行時の翻訳もありません。言語の切り替えは、ヘッダーのナビゲーションにある単一のドロップダウンで（地球のアイコンと現在の言語コード。繁体字中国語、English、日本語、한국어が、それぞれ自分の言語で一覧されます）、ほかの言語の同じページの同じアンカーにリンクします。日本語と韓国語のページ（`site/ja/`、`site/ko/`）も同様に完全なページで、更新履歴のページと「agent への頼み方」のページは 4 言語すべてで生成されます。`<html lang>`、`canonical`、`hreflang` が設定されており、**ブラウザーの言語による自動リダイレクトはありません**（検索エンジンや共有されたリンクを混乱させないため。ユーザーが自分で切り替えをクリックします）。

- **ローカルプレビュー**：まず `npm run build:site` を実行し（バージョンのラベルと更新履歴のページはビルド時に生成されます）、次に `python3 -m http.server -d public 8000` を実行して <http://127.0.0.1:8000> を開きます（英語は <http://127.0.0.1:8000/en/>）。`site/index.html` を直接開くと、バージョンのラベルが `__VERSION__` と表示され、更新履歴のページもありません。
- **公開ページ**：<https://devhub.vantist.dev>。GitHub Pages で公開されています（Settings → Pages でソースを GitHub Actions にし、カスタムドメインを `devhub.vantist.dev` に設定）。
- **ページの更新**：`site/`、`src/ui/`、`package.json`、`CHANGELOG*.md`、ビルドスクリプトに変更がある状態で `main` に push すると、`.github/workflows/pages.yml` が動きます（`workflow_dispatch` で手動実行もできます）。workflow はまず `npm run build:site` を実行します：`site/` を `public/` にコピーし、`src/ui/tokens.css` を `public/ui/tokens.css` にコピーして（`site/` には `ui/` もシンボリックリンクもありません）、シンボリックリンク、`preview/`、`package.json`、`*.mjs`、`design-system`、`test`、機密情報がないこと、および両言語のホームページと更新履歴のページがあることを確認してから、アップロードします。ヘッダーの左上の `devhub` のブランドの横にあるバージョンのラベル（`v0.8.0`）は `package.json` から取得され、更新履歴のページ（`/changelog/`、`/en/changelog/`）は `CHANGELOG.md` と `CHANGELOG.en.md` から生成されます（`scripts/sitegen.mjs`）。そのため、リリースでは下の手順のバージョンアップと更新履歴の項目だけで済み、ページは自動的に追従し、`site/` を編集する必要はありません。更新履歴の各項目の末尾の `(#PR 番号)` は、ビルド時に `git log` でコミットのリンクに対応づけられます（そのため workflow の checkout には `fetch-depth: 0` が必要です。[更新履歴の書き方](#更新履歴の書き方)を参照）。同じコマンドをローカルで実行できます。出力の `public/` は `.gitignore` に載っています。Actions によるデプロイでは、GitHub は `CNAME` ファイルを必要とせず、読みもしません。ドメインは repo の設定で指定します。

## ドキュメントサイト

ドキュメントサイト（<https://devhub.vantist.dev/docs/>）は [Astro Starlight](https://starlight.astro.build/) で作られていて、ソースは [`docs-site/`](../../docs-site/) にあります。紹介サイトの `/docs/` の下にあり、言語は紹介ページと同じです（繁体字中国語がルートで、`/docs/en/`、`/docs/ja/`、`/docs/ko/`）。**内容のコピーは 1 つだけです：repo の `docs/`**（繁体字中国語は `docs/*.md`、ほかは `docs/{en,ja,ko}/*.md`）。Starlight がそれを直接読み、GitHub でも読めるままです。紹介ページの「agent への頼み方」のページ（`/agents/`）と更新履歴（`/changelog/`）は、引き続き `scripts/sitegen.mjs` で生成され、紹介サイトに残ります。ドキュメントのヘッダーは、紹介ページと更新履歴にリンクして戻ります。

- **ページの形式**：各ページは `---` の frontmatter で始まり、`title: "…"` だけを含みます（H1 と同じである必要があり、テストが比較します）。Starlight は `title` を見出しとサイドバーに使うので、サイトでは最初の行のナビゲーション、H1、「目次：」の行が隠されます（`docs-site/src/plugins/remark-docs.mjs` が取り除きます）。それらは GitHub の読者向けに、ソースに残ります。
- **リンク**：引き続き `other-page.md#anchor` の相対リンクで書いてください。外掛がビルド時にサイトの URL に変換し、`docs/` の外のファイル（`../src/…`、`../README.md`）へのリンクは GitHub のリンクに変換します。README、紹介ページ、「agent への頼み方」のページは、ドキュメントへサイトの URL（`https://devhub.vantist.dev/docs/…`）でリンクし、GitHub 上のファイルにはリンクしません。agent 向けのインストールのプロンプトだけは、GitHub 上の Markdown を指したままです（agent は HTML よりソースのほうが読みやすいため）。
- **ページの追加や改名**：4 言語それぞれに、同じ名前のファイルを frontmatter 付きで追加し、`docs-site/astro.config.mjs` のサイドバーと、`docs/README.md` と `README*.md` のナビゲーション表に追加します。まだ翻訳のない言語では、Starlight が英語のページにフォールバックして、そのことを表示します。
- **スクリーンショット**：Markdown では引き続き相対パスを使います。繁体字中国語のページは `docs/*.png`、英語、日本語、韓国語のページは `docs/images/en/*.png` を使います（[管理 UI の多言語対応](#管理-ui-の多言語対応)の 2 組のスクリーンショットを参照）。Astro がビルド時に WebP に変換します。
- **ローカルプレビュー**：`npm ci --prefix docs-site` のあと、`npm run build:pages` を実行し（紹介サイトをビルドしてから、ドキュメントサイトを `public/docs/` にビルドしてリンクをチェックします）、次に `python3 -m http.server -d public 8000` を実行して <http://127.0.0.1:8000/docs/> を開きます。ドキュメントだけを編集するときは、`npm run dev --prefix docs-site`（<http://localhost:4321/docs/>、ライブリロード）を使います。
- **plugin との関係**：ドキュメントサイトの依存パッケージ（Astro、Starlight）は `docs-site/package.json` にだけあり、ルートの `package.json` と plugin の実行時はそれらにまったく依存しません（`test/docs-site.test.mjs` が確認します）。plugin のインストールは repo 全体を持ち込みます。`docs-site/` のソースは約 280 KB です（そのうち 252 KB は lockfile）。`node_modules` とビルド出力はバージョン管理に入りません。
- **デプロイとチェック**：`docs/`、`docs-site/`、紹介ページのファイルに変更がある状態で `main` に push すると、`.github/workflows/pages.yml` が `npm run build:site` に続けて `npm run build:docs` を実行し、両方をデプロイします。PR の `docs-site` ジョブも同じビルドを実行します。`docs-site/scripts/check-dist.mjs` が出力をチェックします：4 言語に同じページがあること、内部のすべてのリンクとアンカーが存在すること。

## ドキュメントの多言語対応

紹介ページとドキュメントは、繁体字中国語（zh-TW。既定で主な原本）、英語（en）、日本語（ja）、韓国語（ko）に対応しています。ドキュメントサイトのビルドと構成は[ドキュメントサイト](#ドキュメントサイト)を参照してください。管理 UI は[管理 UI の多言語対応](#管理-ui-の多言語対応)を参照してください。

| 内容 | 繁体字中国語 | 英語 |
|---|---|---|
| 紹介ページ | `site/index.html` | `site/en/index.html` |
| README | `README.md` | `README.en.md` |
| 日本語と韓国語 | `site/ja/index.html`、`site/ko/index.html`、`scripts/pages/agents.ja.html`、`scripts/pages/agents.ko.html`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md`、`README.ja.md`、`README.ko.md`（ドキュメントへのリンクは、それぞれの言語のドキュメントサイト `/docs/ja/` と `/docs/ko/` に向かいます。更新履歴と「agent への頼み方」のページは、どの言語にもあります） | 同左。英語版が翻訳の原本です |
| 「agent への頼み方」のページ | `scripts/pages/agents.zh.html` | `scripts/pages/agents.en.html` |
| ドキュメント | `docs/*.md` | `docs/en/*.md`（同じファイル名。日本語の `docs/ja/*.md` と韓国語の `docs/ko/*.md` も同じ名前で、英語版から翻訳し、リンクはそれぞれの言語のドキュメントサイトに向かいます） |
| 更新履歴 | `CHANGELOG.md` | `CHANGELOG.en.md`（バージョンの見出しと項目数は同じ。繁体字中国語が正で、`CHANGELOG.ja.md` と `CHANGELOG.ko.md` も一致させる必要があります） |

**中国語を変更したら、ほかの 3 言語も更新してください。** `docs/*.md` を追加、改名、削除するときは、`docs/en/`、`docs/ja/`、`docs/ko/` の同名のファイルも同じように扱ってください（4 言語のページは同じである必要があります）。紹介ページのセクション（`id`）を追加・調整するときは、両方の言語を変更してください。英語は自然で、技術的に正確なものにし、逐語訳にはしません。コード、コマンド、設定のフィールド、ファイル名は翻訳せず、管理 UI のボタン名は、英語のドキュメントでは英語に訳します。

**翻訳の流れ**：まず繁体字中国語（主な原本）を変更 → 英語を更新 → 英語から日本語と韓国語を翻訳（技術用語、コマンド、コードは原文のまま。ボタン名には各言語の管理 UI の文字列を使います。`src/ui/i18n/<code>.mjs` を参照）→ frontmatter の `title` を追加し、見出しへのリンクのアンカーを直す → ローカルで `npm run build:pages` で確認してから、`node --test test/` を実行。スクリーンショットは撮り直しません：繁体字中国語のページは繁体字中国語のスクリーンショット、英語、日本語、韓国語のページは英語のものを共有します。

- **用語**：繁体字中国語は台湾の用法を使い、固定の訳語は[用語集](glossary.md)にあります。新しい語は、ドキュメントを書く前に用語集に追加してください。
- **言語の切り替え**：ドキュメントサイトにはヘッダーに言語メニューがあるので、ページ内のリンクは不要です。ソースの最初の行（GitHub の読者向け）の末尾には、ほかの言語へのリンクがあります。英語のドキュメントの最初の行は `[← Back to README](../../README.en.md)｜[Docs index](README.md)｜[繁體中文](../<ファイル名>)` です。
- **アンカー**：見出しは言語ごとに異なるので、ある言語のドキュメント内のリンクは、その言語のドキュメントのアンカーを指す必要があり、中国語のアンカーを流用してはいけません。
- **チェック**：`test/i18n.test.mjs` は、すべての `docs/*.md` に `docs/en/` の対応するファイルがあること（逆も同様）、両言語のナビゲーション表の行が同じ順序で同じであること、紹介ページのセクションの `id` とリンクの数が両言語で一致すること、言語切り替えのリンクがあることを確認します。`test/changelog.test.mjs` はサイトをビルドして、4 言語のすべてにすべてのページがあること、各ページの言語メニューがほかの 3 言語の同じページを指すこと、ビルド結果に壊れたリンクや別の言語に落ちるリンクがないことを確認します。`test/docs-links.test.mjs` は、すべての言語のドキュメントのリンクとアンカーも確認します（README と紹介ページがドキュメントを指すサイトの URL を含みます）。`test/docs-site.test.mjs` は、4 言語にすべてのページがあること、各 frontmatter の title が H1 と同じであること、サイドバーがすべてのページをカバーしていることを確認します。そのうえで CI の `docs-site` ジョブが、ビルド結果の内部リンクを確認します。翻訳漏れがあると、テストが失敗します。

## 管理 UI の多言語対応

管理 UI（`src/ui/index.html`）は、繁体字中国語（`zh-TW`、基準のロケール）、英語（`en`）、日本語（`ja`）、韓国語（`ko`）に対応しています。

- **文字列**：すべて `src/ui/i18n/<code>.mjs` にあります（フラットな `export default` のオブジェクト。`{name}` はパラメーター、`xxx.one` は英語の単数形）。コードは `t('key', { params })`（`src/ui/i18n.mjs`）を呼び、静的な HTML は `data-i18n="key"` と `data-i18n-attr="属性:key,…"` を使います。`src/ui/stackstate.mjs`、`src/ui/headerstate.mjs`、`src/ui/notify.mjs` も `t()` を通ります。テストは既定で `zh-TW` で実行されるので、アサーションは中国語のままです。
- **文字列の追加や変更**：まず `zh-TW.mjs` を編集し、次にほかの 3 つのロケールを編集します。日本語と韓国語は自然な画面用の言葉を使い、逐語訳にはしません。用語は `src/ui/i18n/GLOSSARY.md` で固定されています。数値と日付は手で組み立てた文字列ではなく `Intl`（`num()`、`Intl.DateTimeFormat`）を通します。port やバージョンのような識別子は、フォーマットしてはいけません。
- **言語の選択**：既定は `navigator.languages` に従います（中国語はすべて `zh-TW` に、認識できないものは `en` にフォールバック）。選択は `localStorage` の `devhub.lang` に保存されます。切り替えるとページが再描画され、`<html lang>` が設定されます。
- **外観（システム／ライト／ダーク）**：ロジックは `src/ui/theme.mjs`（選択肢、`localStorage` の `devhub.theme` の読み書き、`<html data-theme>` への適用）にあり、ボタンとメニューはヘッダーにあります。「システム」は `data-theme` を設定せず、`tokens.css` の `prefers-color-scheme` に任せるので、OS の切り替えに即座に追従します。ライトまたはダークを選んだときだけ `data-theme` を書き込みます（`tokens.css` には同名の token が 2 組あります）。`index.html` の `<head>` には、スタイルシートの前に同じキーを読む小さなインラインスクリプトがあり、読み込み時に違うテーマが一瞬表示されるのを防ぎます。キーやルールを変えるときは両方を直してください（`test/theme.test.mjs` が検査します）。新しいコンポーネントは意味づけされた token だけを使い、色を直接書かないでください。Log ドックは常に暗いターミナル調で、`#drawer` の中で意味色を上書きしています。
- **サーバーのメッセージ**：`HttpError` の `message` は繁体字中国語のままです（CLI、MCP、API、agent がすべてそれを読みます）。ユーザーに見えるよくあるエラーは `{ code, params }` も持ち（`HttpError(status, message, { code: 'svcNotFound', params: { key } })`）、UI は `err.<code>` でそれを翻訳します。対応するキーがなければ、元のメッセージが表示されます。`code` 付きのエラーを追加するときは、4 つのロケールすべてに `err.<code>` を追加し、`zh-TW` の文は `message` と同一にしてください。
- **チェック**：`test/i18n-ui.test.mjs` は、4 つのロケールのキーと `{パラメーター}` が同じであること、コードで使われているキーがすべて存在すること、UI のコードに（コメントを除いて）ハードコードされた中国語がないこと（例外はそのファイルの `ALLOW` にあります）、`HttpError` の `code` すべてに翻訳があることを要求します。
- **スクリーンショットは 2 組**：2 組だけで、日本語や韓国語用には別に用意しません。
  - 繁体字中国語の UI の画像：`docs/*.png` と `site/img/*.png`（パスは変わりません）。`README.md`、`docs/*.md`、中国語の紹介ページ用です。
  - 英語の UI の画像（UI の言語を `en` に切り替えたもの）：`docs/images/en/*.png` と `site/img/en/*.png`。`README.en.md`、`README.ja.md`、`README.ko.md`、`docs/en/*.md`、英語・日本語・韓国語の紹介ページで共有します。日本語と韓国語のページの `alt` テキストは、引き続きそれぞれの言語で書きます。
  - どちらの組も、同じデモデータ、画面、状態、ライト／ダークのテーマ、サイズを使います（紹介ページの画像の `width`/`height` 属性は、ファイルと一致する必要があります）。デモデータには中立的な名前（`acme-shop`、`Shop DB`）を使い、実在のプロジェクト名、ユーザーのパス、ドメインは決して使いません。
  - プロキシの説明ページ（`no-route.png`、`proxy-error.png`）は、サーバーがブラウザーの言語に応じて 4 言語でレンダリングします。そのスクリーンショットは、やはり中国語と英語の組でだけ撮ります（`src/server/proxypages.mjs` のページか `Accept-Language` ヘッダー付きでレンダリングしてから、キャプチャします）。
  - **撮り直し**：UI が目に見えて変わったときは、両方の組を撮り直します。使い捨ての設定（`DEVHUB_CONFIG`、`DEVHUB_STATE_DIR`、`DEVHUB_PORT`、`DEVHUB_PROXY=off`）で別の devhub を起動し、コンテナには `test/testdata/fakepodman.mjs` と偽の `orca`/`npm` を使います。`localStorage` の `devhub.lang` を `zh-TW` か `en` に設定して UI の言語を切り替え、ブラウザーの自動操作で元の画像サイズでキャプチャし、ダイアログはその下端で切り取ります。そのあと `node --test test/i18n.test.mjs` を実行します。
  - **チェック**：`test/i18n.test.mjs` は、すべての繁体字中国語のスクリーンショットに英語版があること、英語、日本語、韓国語のページと README が中国語のスクリーンショットを決して参照しないこと、中国語のページが英語のものを決して参照しないことを確認します。新しいスクリーンショットは、両方の組に一緒に追加してください。

## リリースとバージョニング

plugin のユーザーの自動更新も手動の更新も、plugin の **`version` 文字列**で新しいバージョンがあるかどうかを判断し、バージョンが変わっていなければ更新しません（確認済み：バージョンを上げずに内容だけ変えると、`claude plugin update` は already at the latest version と報告します）。そのため、ユーザーに届けたい変更（コード、skill、コマンド、hook）には、バージョンアップが必要です。

1. `package.json`、ルートの `plugin.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`、`.antigravity-plugin/plugin.json`、`orca-plugin.json`、`packages/installer/package.json`（npm インストーラー）の `version` を一緒に変更します。テスト（`test/plugin.test.mjs`、`test/installer.test.mjs`）が、7 つが一致していることを確認します。
2. `.claude-plugin/marketplace.json` の plugin の項目には `version` を書きません。`plugin.json` と食い違って上書きし合うことを防ぐためです。
3. リモートのバージョン確認（`src/cli/pluginupdate.mjs`）は、`main` の `.claude-plugin/plugin.json` と `package.json` を基準にします（`raw.githubusercontent.com` から `fetch` で読み、失敗したら git の shallow fetch にフォールバック）。そのため `main` の `version` は、リリース済みのバージョンと等しい必要があります：リリースの準備ができたときだけ上げてください。上げるときは、`CHANGELOG.md` と `CHANGELOG.en.md` にも項目を追加します。`main` に push されると、ユーザーに通知が届きます。
4. リリース：`main` にマージしたあと、手動でタグを付ける必要はありません。`main` への push で `test` workflow が 3 つのプラットフォームすべてで緑になり、`package.json` のバージョンにまだ `v<バージョン>` のタグがない場合、`.github/workflows/release.yml`（`workflow_run` で起動）が、7 つのバージョンが一致していること、`CHANGELOG.md` にそのバージョンのセクションがあること、`npm test` が通ることを確認し、同じ workflow の中でタグと GitHub Release を作成します（説明は `CHANGELOG.md` のそのバージョンのセクションから取ります。`GITHUB_TOKEN` で作ったタグはほかの workflow を起動しないので、2 つに分けることはできません）。そのバージョンにすでにタグがある場合、またはそのコミットが `site/` にしか触れていない場合は、スキップされます。`contents: write` は最後の publish ジョブにだけ与えられます。チェックが失敗した場合（テストが赤、バージョンの不一致、CHANGELOG のセクションがない）は何も公開されません。直して `test` を再実行してください。手動でタグ `vX.Y.Z` を push することもでき、同じチェックを通ります。Claude Code はタグを必要とせず、タグは固定（`vantist/DevHub#v0.7.0`）と Release の記録のためだけにあります。
   - **npm インストーラー**：Release の作成後、同じ workflow の `npm` job が npm Trusted Publishing（OIDC、`id-token: write`）で `packages/installer` を `@vantist/devhub` として公開し、provenance も自動で付きます。長期の `NPM_TOKEN` は使いません。repo 変数 `NPM_PUBLISH` が `true` でなければ job 全体をスキップします。job には `continue-on-error` を設定しているので、npm が失敗してもタグと Release には影響せず、直したらこの job を再実行します。そのバージョンがすでに npm にあればスキップするので、再実行しても安全です。
   - **npm 公開を有効にする（オーナーが一度だけ行う設定）**：① npm で `vantist` アカウントが `@vantist` scope を所有していることを作成・確認し、2FA を有効にする。② trusted publisher は既存のパッケージにしか設定できないので、`packages/installer` で `npm publish --access public` を一度手動で実行する（2FA で認証）。③ パッケージ設定 → Trusted Publisher → GitHub Actions：Organization or user `vantist`、Repository `DevHub`、Workflow filename `release.yml`、Environment は空欄。④ 同じページで Publishing access を「Require two-factor authentication and disallow tokens」にする。⑤ GitHub repo → Settings → Secrets and variables → Actions → Variables に `NPM_PUBLISH` = `true` を追加する。
5. ユーザー側の更新の仕組みは[自動更新](agents.md#自動更新)を参照してください。

### 更新履歴の書き方

`CHANGELOG*.md` の読者は**ユーザー**で、開発者ではありません。

- **ユーザー向け**：各項目は、何が追加・改善・修正されたか、ユーザーにどう影響するか、ユーザーが何をすべきか（devhub サーバーの再起動は必要か。agent のセッションを開き直すか。設定は変換されるか。動作は変わったか）を、平易な言葉で説明します。**実装の詳細は書きません**：ファイル名、関数名、モジュール名、`coreVersion`／`schemaVersion`、内部のデータ構造、テストの書き方は載せません。ユーザーが実際に使うコマンド、設定のフィールド、ドキュメントへのリンクは残して構いません。
- **バージョンの見出しにはリリース日が付きます**：`## 0.14.1 — 2026-12-01`（4 言語で同一、新しいものが先）。日付はタグを push する日です。PR の段階では予定日を入れ、**タグを付ける前に確認**し、違っていれば直してください。古い形式（日付なし）と Keep a Changelog の `## [0.14.1] - 2026-12-01` も引き続き解析できます。
- **アップグレードの注意**：各バージョンの冒頭に 1 段落で、太字の「**devhub サーバーの再起動が必要**」または「**再起動は不要**」を書きます（`src/cli/pluginupdate.mjs` と管理 UI は、太字の `requires restarting` を探します。繁体字中国語は `需要重啟`、日本語は `…再起動が必要`、韓国語は `…재시작해야 합니다`）。コアの変更では `coreVersion` を上げる必要がありますが、更新履歴には「再起動が必要」とだけ書き、バージョン番号は書きません。
- **各項目に出どころを付け、PR 番号で書きます**：項目は太字のタイトル（管理 UI と CLI の概要はこれを使います）で始まり、末尾に `(#PR 番号)` を付けます。たとえば `- **X を追加**：説明。 (#30)`。squash マージ後のコミットのハッシュは PR がマージされる前にはわからないので、ハッシュを手で書かないでください：サイトのビルド（`scripts/build-site.mjs`）が、コミットの件名の末尾の `(#N)` を `git log` で照合し、`` ([`abc1234`](commit link)) `` に変換します。管理 UI と CLI には git がないので、PR のページにリンクします。コミットが見つからない場合（PR がまだマージされていない、shallow clone）は、サイトも PR のページにフォールバックします。したがって、PR のタイトル（squash 後のコミットの件名）には、GitHub が付ける `(#N)` を残す必要があります。リリース済みのバージョンの項目は、すでに明示的なコミットのリンクを使っているので、変更は不要です。
- **許可されるのは DevHub repo のリンクだけ**：管理 UI が変更内容を表示するとき、受け付けるのは `github.com/vantist/DevHub` のコミット、PR、Release、ファイルのリンクだけで、それ以外の URL はプレーンテキストで表示されます。
- **4 言語を同期させる**：`CHANGELOG.md` を変更したら、`CHANGELOG.en.md`、`CHANGELOG.ja.md`、`CHANGELOG.ko.md` を更新します（バージョンの見出し、日付、項目数は同じ。`(#N)` とリンクはそのままコピーし、翻訳しません）。`test/changelog.test.mjs` が、見出しの日付、すべての項目に出どころがあること、`coreVersion` が現れないことを確認します。

### リリース前の互換性とマイグレーションのチェックリスト

更新に devhub サーバーの再起動が必要かどうかは、`package.json` の `devhub` フィールドで宣言されます：`coreVersion`（整数）、`coreHash`（コアファイルの内容のハッシュ）、`configSchema` と `stateSchema`（`services.json` と `state.json` のフォーマットバージョン）。**コアファイル**は、`devhub.mjs` から `import` で到達できる `.mjs` ファイルです（`node scripts/core-hash.mjs` が一覧します）。UI（`src/ui/`）、CLI、MCP、hook、skill はコアではありません。

1. **コアファイルを変更した**：`node scripts/core-hash.mjs --bump` を実行します（`coreVersion` が +1 され、`coreHash` が更新されます）。`test/release.test.mjs` がハッシュを比較し、忘れると失敗します。UI、CLI、ドキュメントだけの変更にはバージョンアップは不要で、ユーザーは更新後に再起動する必要がありません。
2. **設定ファイルや状態ファイルのフォーマットを変更した**（フィールドの追加、改名、移動）：`src/server/migrate.mjs` にマイグレーションを追加し、`CONFIG_SCHEMA`／`STATE_SCHEMA` を増やしてから、`--bump` を実行します（`configSchema` と `stateSchema` も書き込まれ、更新の通知が「設定は自動で変換されます」と伝えるために使います）。マイグレーションは冪等で、入力を書き換えてはいけません。古いフォーマットのフィクスチャは `test/fixtures/legacy/` に置き、`test/migrate.test.mjs` が、それぞれが読み込めること、冪等であること、変換の前後で動作が同じであることを確認します。
3. **後方互換**：サーバーは古いフォーマットを読み込むとき、`<ファイル名>.bak-<時刻>` としてバックアップしてから自動で変換します。自分より新しいフォーマットに出会うと、起動を拒否し、何も書き込まず、アップグレードするよう伝えます。マイグレーションの外で、場当たり的に古いフィールドを処理しないでください（`readyCmd` と `rewriteHeaders` はすでにマイグレーションに組み込まれています）。
4. **管理 API**：フィールドや新しい API の追加にはプロトコルのバージョンアップは不要ですが、新しい CLI が古いサーバーの新しい API を呼んだときは、明確なメッセージを返す必要があります（一括で処理されます：404「API が見つかりません」→ `devhub server restart` を実行）。`API_VERSION`（`src/shared/release.mjs`）を上げるのは、API を削除するか、既存の API の意味を変えるときだけで、古い CLI をまだ受け付けるかどうかは `MIN_CLI_API` で決めます（古い CLI にはアップグレードの案内付きで 426 が返ります）。
5. **確認**：`node --test test/`（`test/update-flow.test.mjs` を含みます。これは 2 つの plugin のバージョンディレクトリを模擬して、UI だけの変更では再起動されないこと、コアの変更だけが再起動を促し、管理下のプロセスは pid を保つこと、古いフォーマットが自動で変換されること、新しいフォーマットが拒否されることを確認します）。Windows の動作を変更した場合は、[windows-acceptance.md](windows-acceptance.md) の手動の受け入れも実行します。
6. バージョンと 4 つの更新履歴 `CHANGELOG.md` / `CHANGELOG.en.md` / `CHANGELOG.ja.md` / `CHANGELOG.ko.md` を、上記のとおり[更新履歴の書き方](#更新履歴の書き方)に従って更新します（バージョンの見出し、日付、項目数は同じ。`test/changelog.test.mjs` が強制します）。この更新が「再起動を必要とする」か、「設定を変換する」かを、更新履歴に書いてください。
