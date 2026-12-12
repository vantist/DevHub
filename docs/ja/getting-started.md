---
title: "インストールと初回セットアップ"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../getting-started.md)｜[English](../en/getting-started.md)

# インストールと初回セットアップ

目次：[要件](#要件)・[インストールと起動](#インストールと起動)・[server コマンドで管理する](#server-コマンドで管理する)・[設定ファイルの場所](#設定ファイルの場所)・[repo リストと worktree のソース](#repo-リストと-worktree-のソース)・[443 と 80 のバインド](#443-と-80-のバインド)

## 要件

| 項目 | 内容 |
|---|---|
| Node.js | 20 以上。社内プロキシ経由の外向き接続（`HTTPS_PROXY`）には **Node 22.21 以上（または 24.5 以上）** が必要です。[https-proxy.md](https-proxy.md#社内プロキシ)を参照してください。CLI の `--no-wait` と `--no-claim` は `util.parseArgs` の `allowNegative` を使うため、Node 20.16 以上（または 22.4 以上）が必要です |
| オペレーティングシステム | macOS、Linux（`lsof`、`ps`、`sh` が必要）。Windows 10／11 ではネイティブに動作します（WSL は不要。[windows.md](windows.md)を参照）。Windows では devhub は組み込みの `netstat`、`tasklist`、`taskkill`、`icacls` を使います |
| Orca CLI | **任意**。worktree は常に `git worktree list` から取得し、Orca がなくてもすべて動作します。Orca があれば（`PATH` 上の `orca`、または `ORCA_CLI_COMMAND` で指定）、`orca worktree list` と `orca repo list` でプロジェクト名を補います。devhub がまだ repo を把握していない間も管理 UI は開いて設定を編集でき、ヘッダーの「worktree ソース」ピルがオレンジになって理由と対処法を説明するポップオーバーが開きます（閉じられる通知カードも出ます）が、サービスは起動できません（[後述](#repo-リストと-worktree-のソース)） |
| glab | 任意。GitLab からプロジェクトの表示名を調べるために使います。ない場合や調べるのに失敗した場合、devhub は origin のパス名にフォールバックします |
| ドメインと DNS プロバイダー | HTTPS プロキシを使うときだけ必要です。ドメインがなければ無料の DuckDNS、Cloudflare にドメインがあれば Cloudflare を使います。ローカル CA を使うのは、オフラインのときや社内ネットワークが外向き通信をブロックしているときだけです。順序と比較は [https-proxy.md](https-proxy.md#推奨される順序)を参照してください。`proxy.host` を設定しなければプロキシはオフで、ほかの機能は通常どおり動き、`http://127.0.0.1:4999` も使えます |

実行時の依存パッケージは `acme-client` だけで、ほかはすべて Node に組み込まれています。

## インストールと起動

2 つの方法のどちらかを選びます。devhub を使うだけなら A、devhub 自体を変更するなら B を選んでください。

### A. plugin をインストールして起動する（推奨、clone 不要）

plugin は devhub の完全なコピー（サーバー、CLI、skill）です。いちばん手早いのは `npx @vantist/devhub install` です。PATH 上で見つかった Claude Code、Codex、Antigravity に公式の plugin インストールコマンドを実行します（`--dry-run` はコマンドを表示するだけ）。手動でのインストールと各コマンドは [agents.md](agents.md#agent-plugin-としてインストールする)を参照してください。Orca では [Orca plugin](agents.md#orca-plugin) を入れて、ステータスバーから起動することもできます。そのあとは、どのディレクトリからでも次のように実行します。

```sh
devhub server start      # グローバルな devhub がない場合は、plugin 内の CLI を使います：node "<plugin ディレクトリ>/bin/devhub.mjs" server start
```

`server start` はまずサーバーを設定ディレクトリの `runtime/<バージョン>-<短いハッシュ>/` にコピーし（次のセクションを参照）、そのコピーからバックグラウンドで起動します。plugin ディレクトリに `node_modules` がない場合は、コピーの中で `npm ci --omit=dev` を実行します（ネットワークが必要です）。管理 API が応答した時点で戻ります。devhub がすでに動いている場合は、場所とバージョンを報告し、2 つ目は起動しません。既定では手動で起動します。agent セッションの開始時に自動で起動したい場合は、[agents.md](agents.md#サーバーの起動と自動起動)を参照してください。

### B. clone して直接実行する（devhub 自体を開発する場合）

```sh
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
```

### どちらの方法でも

- 管理 UI：<http://127.0.0.1:4999>（localhost のみにバインド）。
- `proxy.host` を設定して HTTPS の準備ができていれば、`https://<あなたのドメイン>/devhub/` でもアクセスできます。
- **フォールバックの入口**：443 のバインドに失敗した場合（port が使用中、権限不足）や証明書の発行に失敗した場合でも、`http://127.0.0.1:4999` は使えます。ヘッダーの Proxy ピルは「Proxy の問題」に変わり、開くと原因と「再バインド」が表示されます。

## server コマンドで管理する

`devhub server` は「この CLI があるディレクトリから起動したサーバー」を管理します。1 台のマシンにつきインスタンスは 1 つだけです（管理 API の port と `server.json` で決まります）。そのため、Claude Code、Codex、Antigravity がそれぞれ plugin のコピーを持っていても、動くサーバーは 1 つだけです。

| コマンド | 説明 |
|---|---|
| `devhub server start` | バックグラウンドで起動し（detached）、出力を設定ディレクトリの `server.log` に書き込みます。すでに動いている場合は sourceRoot、runtimeRoot、バージョンを報告します。`--no-copy` を付けるとコピーを省略し、このディレクトリから直接実行します |
| `devhub server status` | 動いているかどうか、pid、sourceRoot（plugin／clone）、runtimeRoot（コピー）、バージョン、稼働時間を表示します。ソースのバージョンが実行中のものより新しい場合、内容が変わった場合、CLI が別のディレクトリに移った場合には再起動を提案します。動いていないときは exit 4 で終了します |
| `devhub server restart` | 停止し、「この」CLI のあるディレクトリからコピーを作り直して再び起動します。コアが変わったときだけ必要です（更新の通知と `server status` が知らせます。UI や CLI だけに触れる更新では不要です）。管理下のサービスは影響を受けません |
| `devhub server stop` | devhub 自体だけを停止します。管理しているサービスは devhub のプロセスから切り離されているので、動き続けます |
| `devhub server autostart [on\|off]` | agent セッション開始時の自動起動をオン／オフにします。既定はオフです |
| `devhub server restore [on\|off]` | [起動時のサービス復元](usage.md#起動時のサービス復元)（再起動やプロセス終了の後）をオン／オフにします。既定はオフ。引数なしで結果を表示 |
| `devhub server token [on\|off\|regenerate\|url]` | 管理 API の任意の token（既定はオフ）。`url` は Web のログイン URL を表示します。[development.md](development.md#管理-api-token任意)を参照してください |
| `devhub server proxy-admin [on\|off]` | プロキシのドメイン上の `/devhub/` の管理 UI の入口。既定はオンで、オフにすると 404 を返し、127.0.0.1 だけが残ります |

- 管理 API の port は既定で 4999 で、`DEVHUB_URL` で設定できます（ほかの port と 443／80 には `DEVHUB_PORT`、`DEVHUB_HTTPS_PORT`、`DEVHUB_HTTP_PORT` を使います。[configuration.md](configuration.md#環境変数)を参照）。
- 443／80 のバインドに失敗した場合、`start` は理由を表示しますが、管理 API は起動したものとして扱われます。
- 4999 を devhub 以外のプロセスが使っている場合、`start`／`stop`／`status` は明示的なエラー（exit 6）を報告し、そのプロセスを停止することは決してありません。識別は `/api/server` が `devhub:true` を返すかどうかによります。タイムアウトと接続エラーは再試行されます（合計で約 3 秒）。それでも応答がない場合は、リスナーの pid が `server.json` と一致するか、そのコマンドラインがランタイムまたはソースのディレクトリの `devhub.mjs` を実行していれば devhub とみなします。どちらも当てはまらなければ、port が使用中だと誤って報告するのではなく、exit 7「確認できません（起動したばかりの可能性があります）」で終了します。cwd は考慮しません。
- `stop` は `server.json` に記録されたインスタンスだけを扱います。clone から `node devhub.mjs` で直接起動したインスタンスには記録がないため、`status` は pid とともに「server コマンドで起動されていません」と表示し、`stop` は拒否します。自分で終了させてください。
- plugin ディレクトリの場合、状態（`state.json`、ログ）は設定ディレクトリの `state/` に置かれるので、plugin のバージョンが変わっても、`restart` はすでに動いているサービスに再接続できます。clone は `<clone>/.devhub/` を使い続けます。

### サーバーはセッションにも plugin ディレクトリにも縛られない

- **セッションに縛られない**：`server start` は detached で起動する（POSIX では別のセッション）ので、agent セッションを終了したりターミナルを閉じたりしてもサーバーは止まりません。停止するには `devhub server stop` を使います。Windows については [windows.md](windows.md#サーバーと-agent-セッションの関係)を参照してください。
- **plugin／clone のディレクトリに縛られない**：実行中のサーバーは、自分のルートからファイル（`src/ui/index.html`、`src/ui/tokens.css`、フロントエンドの `.mjs` ファイル、アイコン、証明書の更新時の `acme-client`）を読み続けます。plugin を更新すると、Claude Code は 14 日後に古いディレクトリを削除します。そのため `server start` は、まず次の場所にコピーしてから起動します。

  | プラットフォーム | 場所 |
  |---|---|
  | macOS／Linux | `~/.config/devhub/runtime/<バージョン>-<短いハッシュ>/` |
  | Windows | `%APPDATA%\devhub\runtime\<バージョン>-<短いハッシュ>\` |

  コピーには、ルートの `devhub.mjs`、`src/`、`config/`、`package.json`、`node_modules` が含まれます。test、docs、site、.git は含まれません。ハッシュが同じならコピーし直さず再利用します。コピーは一時フォルダーで完了してからリネームするので、途中までのコピーが起動されることはありません。古いコピーは、使用中のものと 1 つ前のものだけを残します。
- **`devhub server restart` が必要なのは、コアが変わった plugin の更新のときだけ**：実行中のサーバーはまだ古いコピーのままで、`devhub server status` とセッション開始時のヒントが知らせます。UI や CLI だけに触れる更新では再起動は不要です。[更新後に再起動は必要か](agents.md#更新後に再起動は必要か)を参照してください。
- **devhub 自体を開発する場合**：clone の中で `node devhub.mjs` を実行してもコピーは作られません。`devhub server start --no-copy` も、そのディレクトリから直接実行します。

## 設定ファイルの場所

個人設定は repo に置きません。既定は `~/.config/devhub/services.json`（Windows では `%APPDATA%\devhub\services.json`）で、環境変数 `DEVHUB_CONFIG` で別のパスを指定できます。証明書、監査ログ、claim、token ファイル、server コマンドのファイルもすべて同じディレクトリに置かれます（`certs/`、`audit.jsonl`、`claims.json`、`cf.env`、`server.json`、`server.log`）。

初回起動時に設定ファイルがなければ、devhub は repo の `config/services.example.json` をそこにコピーし（ディレクトリは 700、ファイルは 600。Windows では `icacls` で現在のユーザーだけに制限）、UI の上部に通知を表示します。先に自分で作ることもできます。

```sh
mkdir -p ~/.config/devhub
cp services.example.json ~/.config/devhub/services.json
```

以降の変更（UI での編集を含む）はすべてこのファイルに書き戻されます。一時ファイルとリネームによるアトミックな書き込みです。フィールドについては [configuration.md](configuration.md)を参照してください。

## repo リストと worktree のソース

worktree は常に `git worktree list --porcelain` から取得し、Orca は名前を補うだけです。devhub は次のソースから repo を把握し、同じパスは 1 回だけ表示します。

| ソース | 内容 |
|---|---|
| 設定の `repos` | 恒久的で名前付きの repo リスト（名前 → メイン checkout のパス）。名前はサービスの `repo` フィールドです |
| 自動検出 | エージェントが worktree から devhub を呼び出したとき（`claim`、`start`、`status` など）、その repo をフォルダー名で記録します。サービスが選んだ、または実行中の worktree も、サービスの `repo` 名で記録します。devhub の状態ディレクトリにのみ保存されます |
| Orca（任意） | プロジェクト名と Orca が把握している worktree を補います。Claude Code や Codex などが git で作った worktree は git から取得し、Orca でアーカイブ済みのものは表示しません |

```jsonc
{
  "repos": {
    "my-app": "~/code/my-app",
    "my-api": "~/code/my-api"
  }
}
```

repo をリストに保存するには、管理 UI の「⋯」→「repo リスト」を開く（自動検出した repo の「リストに保存」を押すか、repo 内の任意のディレクトリのパスを入力）か、`devhub repo add [パス] [--name 名前]`（MCP `devhub_repo add`）を実行します。`devhub repo list` は各 repo のソースと、現在のディレクトリの repo が保存済みかどうかを表示します。

![repo リスト](../images/en/repo-list.png)

git の結果は `.git` が変わるまで（worktree の追加・削除、ブランチの切り替え、worktree ディレクトリの削除）キャッシュされ、毎回 git を実行することはありません。「worktree を再取得」と `devhub worktrees --refresh` はキャッシュを使いません。worktree は `git worktree add` で追加すると 30 秒以内に表示されます。git のソースには Orca の「アーカイブ済み」という概念がないので、worktree が消えるのは `git worktree prune` のあとだけです。ヘッダーの「worktree ソース」ピルが、どのソースを使っているかを示します（緑の「worktree: git」はエラーではありません。Orca を使っていて問題がなければ表示されません）。

devhub がまだ repo を 1 つも把握していない場合（Orca も `repos` もなく、エージェントもまだ呼び出していない場合）、ピルがオレンジになります。開くと理由と対処法が表示されます。初回には閉じられる通知カードも表示されます（ブラウザごとに記憶され、理由が変わるとまた表示されます）。Windows では、cmd の「内部コマンドまたは外部コマンドとして認識されていません」というメッセージ（どの言語でも）は `orca` が存在しないものとして扱われ、devhub は cmd の文言の代わりに、自分のローカライズされた説明を表示します。

![worktree ソースのピルとその説明](../images/en/worktree-source.png)

## 443 と 80 のバインド

sudo が必要かどうかは、オペレーティングシステムだけで決まり、証明書のモード（DuckDNS、Cloudflare、ローカル CA）には関係ありません。macOS と Windows では不要で、Linux では下のいずれかの設定が一度だけ必要です。証明書のモードの比較は [https-proxy.md](https-proxy.md#推奨される順序)を参照してください。

**macOS**：一般ユーザーは「すべてのインターフェース」では低い port にバインドできますが、127.0.0.1 だけではできません。そのため devhub はすべてのインターフェースで待ち受け、ローカル以外の接続元は接続レイヤーで拒否します。sudo は不要です。

**Linux**：一般ユーザーは通常 1024 未満の port にバインドできません。次のいずれかで解決します。`sudo setcap cap_net_bind_service=+ep $(which node)`（この node にだけ許可を与えます）、または `sudo sysctl net.ipv4.ip_unprivileged_port_start=80`（システム全体で緩和します。再起動で元に戻ります。恒久的にするには `/etc/sysctl.d/` に置きます）。あるいは `DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT` で高い port を使います。sudo は不要ですが、URL に port が入ります（たとえば `https://<あなたのドメイン>:8443/`）。バインドに失敗すると、UI の Proxy ピルと `devhub proxy status` の両方にこの 2 つの方法が表示されます。

**Windows**：[windows.md](windows.md)を参照してください。
