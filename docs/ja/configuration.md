---
title: "設定リファレンス"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../configuration.md)｜[English](../en/configuration.md)

# 設定リファレンス

設定ファイルの場所と初回の作成については [getting-started.md](getting-started.md#設定ファイルの場所)を参照してください。完全な例は repo のルートにある `config/services.example.json` にあります。

目次：[形式](#形式)・[フィールドリファレンス](#フィールドリファレンス)・[prestart](#prestart)・[定時再起動](#定時再起動)・[worktree の初期化](#worktree-の初期化)・[スタック](#スタック)・[依存関係とヘルスチェック](#依存関係とヘルスチェック)・[コンテナサービス](#コンテナサービス)・[proxy.rules](#proxyrules)・[環境変数](#環境変数)・[設定ファイルのフォーマットバージョン](#設定ファイルのフォーマットバージョン)

## 形式

```jsonc
{
  "stackTimeoutSec": 120,              // スタックの起動時、各メンバーの port が準備完了になるまで待つ秒数
  "stackConcurrency": 4,               // 任意：スタックまたはプロジェクトが同時に起動／再起動／停止するサービスの最大数（既定は 4。0 または未設定 = 既定、1 = 1 つずつ）
  "server": { "autoStart": false },    // 任意：agent セッション開始時に devhub を自動起動する（既定は false）。agents.md を参照。requireToken と adminViaProxy もあります。下の表を参照
  "repos": { "my-app": "~/code/my-app" },  // 任意：repo リスト（名前 → メイン checkout のパス）。worktree は git から取得し、エージェントの呼び出し時にも自動検出する
  "proxy": {
    "host": "dev.example.com",         // 開発用ドメイン。空文字列 = プロキシを無効化
    "domains": [],                     // 任意：その他のドメイン（それぞれ証明書を持ち、その host を宣言したサービスだけを提供）。https-proxy.md を参照
    "cfEnvFile": "~/.config/devhub/cf.env",   // CLOUDFLARE_API_TOKEN を入れたファイル
    "certDir": "~/.config/devhub/certs",      // 証明書と ACME アカウント鍵のディレクトリ
    "rules": []                        // 特別なルール。下を参照
  },
  "tls": {                             // 任意。ブロック全体を省略 = Let's Encrypt + Cloudflare
    "mode": "letsencrypt",             // "letsencrypt"（既定）| "local-ca"（ローカルの自己署名 CA。ドメインも token も不要）| "custom"（独自の certFile／keyFile）
    "certFile": "~/certs/dev.crt", "keyFile": "~/certs/dev.key",  // mode が custom のときだけ必要
    "dnsProvider": "cloudflare",       // "cloudflare"（既定）または "duckdns"
    "duckdnsEnvFile": "~/.config/devhub/duckdns.env",  // duckdns：DUCKDNS_TOKEN を入れたファイル
    "duckdnsSetIp": true,              // duckdns：既定は true（なければ true）= 接続テストと要求のとき、A レコードが 127.0.0.1 でなければ devhub が設定する。このサブドメインをほかの用途に使うときだけ false に
    "txtResolvers": { "doh": ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"], "udp": ["1.1.1.1", "8.8.8.8"] }  // duckdns：伝播チェックのリゾルバー（任意。既定は上のとおり）
  },
  "services": {
    "myApi": {
      "path": "/myapp-api", "port": 5001, "stripPrefix": true,   // プロキシのルート
      "role": "backend",               // 表示用の役割の接尾辞
      "repo": "my-project",            // repo 名（repos の名前、自動検出したフォルダー名、または Orca の displayName）
      "cwd": "src/Api",                // worktree 内のサブディレクトリ
      "cmd": "dotnet run --launch-profile Api",   // /bin/sh -c で実行（Windows では cmd.exe /d /s /c）
      "env": { "PORT": "5001" }        // 任意、環境変数
    }
  },
  "stacks": { "My App": ["myApi", "myWeb"], "All": ["@My App", "@Other"] }
}
```

## フィールドリファレンス

| フィールド | 説明 |
|---|---|
| `stackTimeoutSec` | 既定は 120。スタックの起動と、コンテナの準備完了を待つタイムアウト（秒） |
| `stackConcurrency` | 任意の正の整数。既定は 4（未設定または `0` = 既定）。スタックやプロジェクトの「すべて起動／再起動／停止」が同時に扱うサービスの上限で、大きなスタックがマシンに負荷をかけすぎないようにします。以前の 1 つずつの動作にするには `1` を設定します。このフィールドのない古い設定ファイルも引き続き動作します |
| `server.envPassthrough` | 任意の文字列の配列。既定では devhub は agent セッションの環境変数（`ORCA_*`、`CLAUDE_*`、`*_TOKEN` など）をサーバー、サービス、外部コマンドに渡しません。ここに挙げた名前は例外として通します。[agents.md](agents.md#環境変数のクリーンアップ)を参照 |
| `server.autoStart` | 任意。既定は `false`。`true` = devhub が動いていないとき、Claude Code の SessionStart の hook が自動で起動します。`devhub server autostart on\|off` か UI の「設定」で切り替えます。[agents.md](agents.md#サーバーの起動と自動起動)を参照 |
| `server.restoreOnBoot` | 任意。既定は `false`。`true` = devhub サーバーの起動時に、意図的に停止していないのにプロセスが消えたサービスを復元します（再起動でもプロセス終了でも。名称は旧バージョンのまま）。`devhub server restore on\|off` か UI の「設定」で切り替えます。[usage.md](usage.md#起動時のサービス復元) を参照 |
| `server.requireToken` | 任意。既定は `false`（これまでと同じ動作）。`true` = 管理 API に token が必要になります。CLI／MCP は自動で `admin.token` を読んで `X-Devhub-Token` を送り、Web は `devhub server token url` の URL でログインして cookie に交換します。`devhub server token on\|off\|regenerate\|url` で管理します。[development.md](development.md#管理-api-token任意)を参照 |
| `server.adminViaProxy` | 任意。既定は `true`。`false` = プロキシのドメイン上の `/devhub/` は 404 を返し、管理 UI は `http://127.0.0.1:4999` だけになります。`devhub server proxy-admin on\|off` か設定パネルで切り替えます |
| `repos` | 任意。名前とメイン checkout のパスの対応。`devhub repo add`／`remove` または管理画面の「repo リスト」で管理します。[getting-started.md](getting-started.md#repo-リストと-worktree-のソース)を参照 |
| `containerEngine` | 任意。`podman`（既定）または `docker`。[containers.md](containers.md)を参照 |
| `services.<key>` | key はサービスの識別子で、一意である必要があります。`path` と `port` のあるサービスだけがプロキシのルートになります |
| `path` | パスのプレフィックス。`/` で始まる必要があります。`/x` と `/x/*` の両方に、大文字小文字を区別せず一致します。`/devhub` は使えません（管理 UI 用に予約） |
| `port` | サービスが実際に待ち受ける port（1〜65535）。ほかのサービスと重複できません |
| `stopTimeoutSec` | 停止の期限（秒。既定 10、1〜300）：SIGTERM のあと、プロセスグループ全体が終了して port が解放されるまで待ち、タイムアウトしたらすべてに SIGKILL を送ります。停止中は「強制停止」を押すとすぐに SIGKILL を送れます。Windows の動作は [windows.md](windows.md#正常停止の限界)を参照 |
| `stripPrefix` | `true`：転送前に `path` を取り除きます（純粋な API バックエンド向け）。`false`：プレフィックスを保ちます（サービス自身がベースパスに対応している場合。たとえばフロントエンドの開発サーバーの `PUBLIC_URL`）。プレフィックスを取り除く場合、ブラウザーで末尾のスラッシュなしの `path` を開くと 302 でスラッシュを補います。[HTTPS リバースプロキシ](https-proxy.md) を参照 |
| `host` | 任意。サブドメイン。`api` は `api.<proxy.host>` に展開され、完全な名前も受け付けます。そのホスト名でだけ適用され、`path` を `/` にするとすべてのパスが対象になります。証明書がサブドメインをカバーしている必要があります。[https-proxy.md](https-proxy.md#詳細ルーティング)を参照。`proxy.domains` にあるドメインだけが専用の証明書を持ち、他のサービスと分離されます |
| `listen` | 任意、1024〜65535。devhub は `127.0.0.1:<listen>` に追加の HTTPS listener を開き、このサービスはその port でだけ有効になります（443 では有効になりません）。同じ `listen` のサービスは listener を共有して `path` で振り分けられ、単独の `/` を `path` にできます。devhub 自身の port は使えません。`port` と同じ値なら `upstreamHost: "::1"` が必要です。[追加 listener](https-proxy.md#追加-listener)を参照 |
| `upstreamHost` | 任意。プロキシの転送先となるローカルアドレス：`127.0.0.1`（既定）、`::1`、`localhost`。それ以外は拒否されます。バックエンドが `[::1]` だけにバインドする場合は `"::1"` にします。[転送先アドレス](https-proxy.md#転送先アドレス)を参照 |
| `rewritePrefix` | 任意。転送前に `path` をこのプレフィックスに置き換えます（`/a/x` → `/v2/x`）。`stripPrefix: true` とは併用できません |
| `requestHeaders`／`responseHeaders` | 任意。`{ "name": "value" }`。値が `null` ならそのヘッダーを削除します。`responseHeaders` の値は `[{ "from": "…", "to": "…" }]` にもでき、これは部分文字列の置き換えです（たとえば CSP の一部だけを変えるとき）。古い `rewriteHeaders` フィールドは読み込み時に `responseHeaders` にマージされ、UI で保存すると新しいフィールドだけが残ります |
| `changeOrigin` | 任意。`true`：上流の `Host` を `127.0.0.1:<port>` に変更します（既定では元の Host が保たれます） |
| `xForwarded` | 任意。`false`：`X-Forwarded-*` を送りません（既定では送られ、上書きされます） |
| `timeout` | 任意。秒（1〜3600）。上流がこれより長くアイドルだと 504 を返します。設定しなければタイムアウトはありません |
| `repo` / `cwd` / `cmd` | 起動方法。サービスの実際の作業ディレクトリ = 選択された worktree のパス + `cwd`（`..` を含められません）。`repo` や `cmd` のない行は「未設定」と表示されます |
| `env` | 任意。追加の環境変数（`envFile` より優先）。devhub は子プロセスの `PATH` に `~/.local/bin` を追加します |
| `envFile` | 任意（プロセスサービス）。worktree からの相対の `.env` 形式のファイル。[再現可能な実行環境](#再現可能な実行環境)を参照 |
| `requires` | 任意（プロセスサービス）。`{ "node": ">=22" }` のようなツールのバージョン要件で、起動前に確認されます。[再現可能な実行環境](#再現可能な実行環境)を参照 |
| `role` / `label` | `role` は表示用の接尾辞です（`my-project · backend` など）。`label` は表示名全体を上書きします |
| `remote` | 任意。プロジェクトが Orca にないとき、GitLab の名前を調べるためのソース（`git.example.com/group/project` など） |
| `prestart` | 起動前のステップ。下を参照 |
| `restartAt` | 任意（プロセス、コンテナ、compose）。サービスを毎日再起動する時刻の一覧（`["04:00", "13:30"]` など。サーバーのローカル時刻、24 時間制）。[定時再起動](#定時再起動)を参照 |
| `worktreeInit` | 任意。最上位：プロジェクト名 → `{ copy, deps, run }`（プロジェクト単位）。サービスの中：`{ copy, deps, run }`（サービス単位。プロセスサービスのみ）。新しい worktree でサービスを初めて起動するとき、git が無視する設定ファイルをコピーし、`node_modules` などの依存関係を処理します。2 つのレベルはマージされます。[worktree の初期化](#worktree-の初期化)を参照 |
| `dependsOn` | 任意。このサービスが依存するサービスで、起動前にその条件を満たす必要があります。[依存関係とヘルスチェック](#依存関係とヘルスチェック)を参照 |
| `healthcheck` | 任意（プロセスとコンテナのサービス）。準備完了と継続的なヘルスチェック。なければ port だけを確認します（コンテナはイメージのヘルスも）。[準備完了モデル](#準備完了モデル)を参照 |
| `kind` | `process`（既定）、`container`、`compose`。下を参照 |
| `proxy.host` | 開発用ドメイン。空にするとプロキシを無効にしますが、管理 UI は引き続き動作します |
| `proxy.domains` | 任意、ドメインの一覧。`proxy.host` 以外の追加ドメインで、それぞれ証明書を持ち（SNI で選択）、`host` がそのドメインのサービスだけを提供します。`proxy.host` 自身、そのサブドメイン、重複は使えません。未設定または `[]` なら以前と同じです。[追加ドメイン](https-proxy.md#追加ドメイン)を参照 |
| `proxy.cfEnvFile` | `CLOUDFLARE_API_TOKEN` を入れたファイル。既定は `~/.config/devhub/cf.env`。token は、ユーザーが管理 UI の「設定」に入力する（またはファイルを自分で作成する）もので、agent が扱うことはありません |
| `proxy.certDir` | 証明書のディレクトリ。既定は `~/.config/devhub/certs` |
| `proxy.rules` | 宣言的な特別ルール。サービスのルートより優先されます。下を参照 |
| `tls.mode` | 証明書の出どころ：`letsencrypt`（既定。未設定のときはこれ）、`local-ca`（devhub がルート CA を生成してそこから発行。[https-proxy.md](https-proxy.md#ローカル-calets-encrypt-を使わない)を参照）、`custom`。古い設定は変更不要です |
| `tls.certFile`、`tls.keyFile` | `custom` のみ：PEM の証明書と暗号化されていない秘密鍵。パスはホームディレクトリの下 |
| `tls.dnsProvider` | DNS-01 のプロバイダー：`cloudflare`（既定。`tls` ブロックがないときも）または `duckdns`。古い設定は変更不要です |
| `tls.duckdnsEnvFile` | `duckdns` のみ。`DUCKDNS_TOKEN` を入れたファイル。既定は `~/.config/devhub/duckdns.env` |
| `tls.txtResolvers` | `duckdns` のみ、任意。伝播チェックのリゾルバー：`doh`（DoH の URL。プロキシ経由）と `udp`（IP）。それぞれ上書きでき、空配列 = 無効 |
| `tls.duckdnsSetIp` | `duckdns` のみ。既定は `true`（なければ `true`。明示的な `false` は保たれます）。接続テストと証明書の要求のとき、A レコードが `127.0.0.1` でなければ devhub が設定し、反映を待ちます。`false` のとき、devhub はあなたの DNS レコードを更新しません。duckdns.org で自分で設定してください |
| `stacks` | スタック：名前とメンバーの配列の対応。メンバーはサービスの key で書き、`"@スタック名"` はほかのスタックを参照します |

UI でサービスを編集すると、保存時にまず、key が一意であること、path と port が衝突しないこと、`cmd` が空でないこと、`cwd` に `..` がないこと、スタックに循環参照がないことが検証されます。

## prestart

サービスには起動前のステップ `{ "cmd", "cwd", "when", "watch" }` を定義できます（`cwd` と `watch` は worktree からの相対）。

- `when: "always"`：起動のたびに実行されます。
- `when: "changed"`：以前に成功した記録がない場合（worktree を切り替えたあとを含む）、git HEAD が異なる場合、または `watch` のファイル（フォルダー、ファイル、または `*` を含む glob。`node_modules` はスキップ）が最後の成功時刻より新しい場合にだけ実行されます。
- ステップは順に実行され、どれかが失敗すると起動は中止されて理由が表示されます。たとえば `npm ci` に `watch: ["web/package-lock.json"]` を付けます。

「再ビルド」はすべての prestart ステップを強制的に実行します。[usage.md](usage.md#prestart-と再ビルド)を参照してください。

## 定時再起動

開発サーバーの中には、開発モードのライセンスが 1 日しか持たないもの（たとえば毎日失効するライセンス）があり、毎日再起動する必要があります。サービスに `restartAt`（HH:MM の時刻の任意の一覧）を設定すると、devhub がその時刻に毎日自動で再起動します。

```jsonc
"services": { "api": { "restartAt": ["04:00", "13:30"], … } }
```

- **時刻**：`HH:MM`、24 時間制で、**devhub を実行しているマシンのローカル時刻**です。`4:00` は `04:00` に補われ、重複はまとめられ、一覧は並べ替えられます。最大 24 件。毎日繰り返され、曜日や cron には対応していません。
- **実行中のサービスだけが再起動されます**：その時刻にサービスが停止中（または停止処理中）なら何も起こらず、**起動はされず**、ログも出ません。devhub が起動したのではない外部のプロセスが port を使っている場合（「使用中」）も、そのままにされます。
- **手動の「再起動」と同じ流れ**：古いものを停止して新しいものを起動し、同じ worktree、prestart のルール（変わっていない `when: changed` のステップは再実行されません）、`dependsOn`、コンテナの事前ビルド、サービスのビジー用ロック（ビジーのときは再起動が失敗して記録されます）が適用されます。準備完了は待たず、ヘルスの状態はいつもどおりヘルスチェックが示します。
- **agent が claim しているサービス：スキップ**。claim は「そのサービスに手を触れない」という合意なので、定時再起動はスキップされて記録され（保持者と時刻）、**あとから補うことも再試行することもありません**。次の時刻の枠は通常どおり確認されます。claim は最長 4 時間なので、たいてい次の枠までに期限が切れます。
- **逃した時刻は補われません**：devhub サーバーが動いていなかった、またはコンピューターがスリープや休止状態だったときは、復帰後に逃した再起動は実行されません（記録もされません）。サーバーは起動した時点から数え始めます。許容される遅れは 2 分で、2 分以内に気づいた枠（たとえばスリープ復帰の直後）は実行され、それより古いものは逃したものとして扱われます。30 秒ごとに確認されるので、実際の再起動は設定より最大で約 30 秒遅れることがあります。
- **記録**：自動の再起動（成功も失敗も）と、claim によるスキップはすべて[アクティビティログ](usage.md#アクティビティログ)に書き込まれます（実行者は「システム」、アクションは「定時再起動」または「定時再起動をスキップ」。失敗は理由と所要時間付き）。プロセスサービスはサービスのログにも 1 行出力されます（`[devhub] … scheduled restart (04:00) done`。コンテナのログはエンジン由来なので、コンテナにはアクティビティログだけです）。
- **次回の時刻の表示**：サービスが実行中のとき、その行の状態の下に「次回の再起動 04:00」が表示されます（今日でなければ「明日」や日付）。`devhub status`、`devhub service restart-at <service>`、`/api/state` の `nextRestartAt`（ミリ秒のタイムスタンプ）でも得られ、停止中は `null` です。
- **設定する場所**：サービスエディターの「定時再起動」セクション（時刻をカンマか空白で区切ります）。CLI／MCP は `devhub service restart-at <service> add|remove|set|clear|list <HH:MM ...>`（一度に複数。[agents.md](agents.md#定時再起動agent-向け)を参照）。`service update <service> --set 'restartAt=["04:00"]'` も使えます。`restart-at` はこの 1 つのフィールドだけを変更し、サービス全体を検証せず、すぐに有効になります（サービスや devhub を再起動する必要はありません）。通常のサービス編集（`restartAt` を含む）も、このフィールドはすぐに有効になりますが、ほかのフィールドは次回の起動で適用されます。
- **後方互換**：このフィールドは任意で、ないサービスはこれまでとまったく同じ動作です。設定ファイルのフォーマットバージョンは 4 になります（任意のフィールドが加わっただけで、起動時にバックアップ付きで自動変換されます）。

![サービスエディターの「定時再起動」セクション](../images/en/restart-at-editor.png)

## worktree の初期化

新しい worktree には、git が無視する設定ファイル（`.env`、`appsettings.Development.json` など）も `node_modules` もありません。`worktreeInit` を設定しておくと、devhub は **worktree でそのプロジェクトのサービスを初めて起動するとき**（prestart の直前）にそれらを補い、`state.json` に記録します。冪等です。すべて任意で、設定のないプロジェクトはこれまでとまったく同じ動作をし、メイン checkout 自体には決して触れず、devhub が worktree の作成を検知したりポーリングしたりすることもありません。

```jsonc
"worktreeInit": {                       // 最上位。キーはプロジェクト（repo）名
  "my-app": {
    "copy": [".env*", "appsettings.*.json", "config/*.local"],   // gitignore パターン
    "deps": [                                                    // 省略 = ルートと各サービスの cwd を自動検出
      { "path": "", "mode": "auto" },                            // path は worktree からの相対。空文字列 = ルート
      { "path": "web", "mode": "install" }
    ]
  }
}
```

**プロジェクト単位とサービス単位**：設定する場所は 2 つあり、実行時にマージされるので、どちらかを選ぶ必要はありません。

| | プロジェクト単位 `worktreeInit.<プロジェクト>` | サービス単位 `services.<key>.worktreeInit` |
|---|---|---|
| 範囲 | プロジェクト全体で共有 | 1 つのプロセスサービス（コンテナには worktree がなく、設定できません） |
| `copy` | gitignore パターンの一覧。worktree のルートからの相対 | gitignore パターンの一覧。**サービスの `cwd` からの相対**（下を参照）。先頭の `/` は worktree のルート |
| `run` | コマンドの一覧。worktree のルートで実行 | コマンドの一覧。サービスの `cwd` で実行（下の「初期化後のコマンド」を参照） |
| `deps` | `[{ path, mode, cmd? }]`。ディレクトリごとに 1 エントリ | 単一の方針 `auto`/`install`/`none`（`none` は `off` と同じで、`off` として保存されます）。**サービスの `cwd` が属する依存関係のディレクトリ**に適用されます（`cwd` から上へたどって、lockfile かプロジェクトファイルがある最も近いディレクトリ。そのためモノレポのルートにある lockfile も見つかります） |

- **サービス単位の `copy` はサービスの `cwd` が基準**で、gitignore の意味に従います。スラッシュのないパターン（`.env`、`appsettings.*.json`）は `cwd` の下のどの深さでも一致し、スラッシュのあるパターン（`config/*.local`）は `cwd` に固定されます。先頭に `/` を付けたパターンは常に worktree のルートです（`/.env`）。`cwd` の外のファイルをコピーする方法です（たとえば `envFile` が親ディレクトリを指している場合）。`cwd` がルートのサービスでは、この 2 つは同じです。パターンに `..` は含められないので、worktree の外に出ることはできません。`!` の否定の接頭辞も通常どおり使えます。マージの際にはルートに固定されたパターンに変換され（`cwd` が `src/api` の `.env` → `/src/api/**/.env`）、worktree 初期化ページの「有効」には変換後の結果が表示されます。
- **マージのルール**：`copy` は、プロジェクト単位、すべてのサービス、`.worktreeinclude` の和集合です。`deps` はプロジェクト単位から始まり（未設定のとき：自動検出したルートと各サービスの `cwd`）、サービスの方針が、それが属するディレクトリのエントリを**上書き**します（エントリの `cmd` は保たれます）。複数のサービスが同じディレクトリを設定した場合は、key の順で最後のものが優先されます。
- **サービス単位だけでも有効になります**：プロジェクト単位がまったくなく、1 つのサービスにだけ `worktreeInit` がある場合でも、そのプロジェクトのサービスを初めて起動するときに初期化されます。どちらのレベルもないプロジェクトは、これまでとまったく同じ動作です。
- `deps` のないサービスはプロジェクト単位に従います。UI で、何が何を上書きしているかを見るには：「worktree の初期化」ページに、各サービスの上書きと、各プロジェクトのマージした有効な結果が一覧されます。

```jsonc
"services": {
  "api": { "repo": "my-app", "cwd": "src/api", "cmd": "dotnet10 run",
           "worktreeInit": { "copy": ["appsettings.Local.json"], "deps": "install" } }   // サービス単位：copy は cwd（src/api）からの相対
}
```

**設定する場所**：ヘッダーの worktree 初期化ボタン（プロジェクト単位：確認、編集、マージ結果の表示）。サービスエディターの「worktree の初期化」セクション（サービス単位。どちらにも「提案を入力」があります）。CLI では、プロジェクト単位は `worktree-init set`、サービス単位は `service update <service> --set 'worktreeInit={...}'` です。

**設定ファイルのコピー**（`copy`）：

- プロジェクトの**メイン checkout** から worktree にコピーされます。コピーされるのは **git が無視していて、かつパターンに一致する**ファイルだけです。追跡対象のファイルや、まだ git に追加されていないファイルはコピーされません。`node_modules`、`bin`、`obj`、`dist`、`build`、`.next`、`.venv` などのビルド出力やキャッシュは常に除外されます。パターンは `.gitignore` と同じ構文で（一致の判定は git 自身が行います）、プロジェクトのルートの `.worktreeinclude`（Claude Code と Codex の慣習で、これも gitignore 構文）も読み込まれ、`copy` とマージされます。
- すでにある宛先は**決して上書きされません**。パスは worktree の外に出られません（`..` と絶対パスは拒否され、宛先の途中の symlink が worktree の外を指している場合は何も書き込まれません）。symlink であるソースや 10 MB を超えるソースはスキップされ、1 回の実行で最大 1000 ファイルです。ファイルのパーミッションは保たれます。
- ログ（`[devhub] worktree 初期化：複製 <path>`）にはパスだけが記録され、内容は決して記録されません。
- 実行されるのは、記録がない場合、パターン（`.worktreeinclude` を含む）が変わった場合、または手動の `apply` のときだけです。メイン checkout の設定ファイルへのその後の編集は、自動では同期されません。

**依存関係**（`deps`）：ディレクトリごとに 1 エントリで、`mode` は `auto`（既定）、`install`、`off` です。`deps` がなければ、worktree のルートとプロジェクトの各サービスの `cwd` が自動検出され、すべて `auto` になります。

| マネージャー | 検出方法 | インストールコマンド |
|---|---|---|
| npm | `package.json` + `package-lock.json` | `npm ci --prefer-offline` |
| pnpm | `package.json` + `pnpm-lock.yaml` | `pnpm install --frozen-lockfile` |
| yarn | `package.json` + `yarn.lock` | `yarn install --frozen-lockfile`（yarn 2 以降は `--immutable`） |
| dotnet、uv、go | `*.sln`/`*.csproj`、`uv.lock`、`go.sum` | `dotnet restore`、`uv sync --frozen`、`go mod download` |

- **node（npm、pnpm、yarn）の `auto`**：worktree の lockfile がメイン checkout のものと同じで、メイン checkout がインストール済み（`node_modules` がある）なら、`node_modules` はメイン checkout のディレクトリにリンクされます（即座に済み、ディスクも使いません）。異なる場合は、リンクを**先に削除**してから、実際のインストールを実行します。**起動のたびに確認される**ので、ブランチの切り替えで lockfile が変わるとインストールに自動で変わり、一致すればまたリンクに戻ります。リンクがある状態でインストールすることはありません（メイン checkout の `node_modules` を変更してしまうため）。インストールの前には必ずリンクを削除し、もう一度確認します。
- devhub が作成していない `node_modules` には手を付けません。worktree にすでにある実際のディレクトリはそのまま残され（ログと結果に `kept` と報告されます）、devhub 自身がインストールしたものだけが、lockfile が同じになったときにリンクに置き換えられます。
- `install`：常に実際のインストールで、リンクは決して使いません。ツールによっては worktree の外のパスを拒否するものがあるので（たとえば Next.js/Turbopack）、そのディレクトリには `install` を設定してください。`off`：何もしません。`cmd` はインストールコマンドを上書きします（たとえば `{ "path": "web", "mode": "install", "cmd": "npm ci" }`）。
- ほかのエコシステム（dotnet、uv、go）では、`auto` は推奨コマンドをログに出力するだけで（lockfile ごとに 1 回）、何も実行せず、何もリンクしません。`mode: "install"` なら実行します（lockfile ごとに 1 回）。
- インストールの失敗（終了コード付き）は、その起動を中止してログを残します。直してからもう一度起動すると再試行されます。手書きの `worktreeInit` に誤りがあると、黙ってスキップされるのではなく、そのプロジェクトのサービスの起動が止まります（400、メッセージにフィールド名が示されます）。
- 制限：リンクは lockfile を比較するだけで、メイン checkout の `node_modules` が自身の lockfile と実際に同期しているかは確認しません（メイン checkout で `npm ci` を忘れていると、worktree は古い内容にリンクされます）。

**初期化後のコマンド**（`run`）：コピーやリンクでは扱えないローカル専用のセットアップのためのものです。たとえば git が追跡しているが、メイン checkout でローカルに変更し、`git update-index --skip-worktree` で隠しているファイル（新しい worktree には git のバージョンが入ります）。プロジェクト単位にもサービス単位にも任意の `run` があり、コマンド文字列の一覧です（1 エントリに 1 つ、改行なし）。

```jsonc
"worktreeInit": { "my-app": { "run": ["echo init $DEVHUB_WORKTREE"] } },          // プロジェクト単位：worktree のルートで実行
"services": {
  "web": { "repo": "my-app", "cwd": "src/frontend", "cmd": "npm run dev",
           "worktreeInit": { "run": [
             "cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts",
             "git update-index --skip-worktree next.config.ts"                   // サービス単位：サービスの cwd（src/frontend）で実行
           ] } }
}
```

- **いつ、どの順で**：設定ファイルのコピーと依存関係の同期の**あと**に、順番に実行されます。マージは `copy` と同様で、**プロジェクト単位が先、次にサービス単位**（サービスは key の順）、各レベルは一覧の順です。依存関係が失敗したときは実行されません。
- **worktree ごとに 1 回**：すべてのコマンドが成功したあとにだけ `state.json` に記録され、再実行されません（すでに初期化された worktree では、`run` を編集しても再実行されません）。`worktree-init apply --force` で再実行されるので、コマンドは繰り返しても安全にしてください。メイン checkout では決して実行されません。
- **環境**：prestart と同じシェル（POSIX は `sh -c`、Windows は `cmd.exe /c` なので、そこでは cmd の構文で、`%VAR%` の変数を使って書きます）。サービスの環境（サニタイズされた変数に、サービスの `env`/`envFile` を加えたもの。`envFile` がなくても妨げになりません）。追加の変数：`DEVHUB_MAIN_CHECKOUT`（メイン checkout のパス）、`DEVHUB_WORKTREE`（worktree のパス）、`DEVHUB_REPO`（プロジェクト名）。サービス単位ではさらに `DEVHUB_SERVICE`（サービスの key）と `DEVHUB_SERVICE_CWD`（サービスの cwd の絶対パス）が加わります。
- **失敗**：0 以外で終了したコマンドがあると、残りは止まり、初期化は失敗としてマークされ、**サービスは起動しません**（失敗する prestart と同じ）。メッセージにはどのコマンドかと終了コードが示され、出力はサービスのログ（`apply` では `worktree-init.log`）に入り、操作した人は監査ログで失敗メッセージを見られます。何も記録されないので、次の起動で再試行されます。1 つのコマンドは 10 分でタイムアウトし、タイムアウトすると終了させられて失敗として扱われます。
- **prestart との違い**：`run` は「worktree ごとに 1 回」のセットアップです（`envFile`/`requires` の確認の前に実行されるので、必要なファイルを用意できます）。prestart は、その `when` のルールに従って「起動のたびに」実行されるビルドステップです（それらの確認のあと）。
- **セキュリティ**：コマンドはあなた自身の設定ファイルから来るもので、prestart と同様に信頼され、サンドボックスはありません。ログに出力されるのはコマンドとディレクトリだけで、環境変数の値は決して出力されません。コマンドに秘密を入れないでください。

- **Windows**：ディレクトリのリンクは junction で、**開発者モードも管理者権限も不要**です。作成に失敗した場合は、実際のインストールにフォールバックし、ログにそう記録します。

**自動提案（サービスごと）**：提案は*設定済みのサービス*から行われます。対象はサービスのあるプロジェクトだけで（サービスのないプロジェクトは一覧されません）、範囲は各サービスの `cwd` の階層（サブディレクトリは検索しません）と、宣言された `envFile` です。`.env*`、`appsettings*.json`、`*.local`、`*.local.*` などの設定パターンに一致する、git が無視するファイル。依存関係については、`cwd` から上へたどって最も近い lockfile かプロジェクトファイルのディレクトリです。repo 全体がスキャンされることはなく、一覧されるのはパスだけで、ファイルの内容は決して読まれません。1 つのサービスには `devhub worktree-init suggest --service <service>`（またはサービスエディターの「提案を入力」。未保存の `cwd`/`envFile` も使えます）、プロジェクトには `suggest <プロジェクト>`/`--all` を使います。**階層化**：単一のサービスの `cwd` に属する設定ファイルと依存関係のディレクトリは、そのサービスのサービス単位に提案されます（`serviceProposals`。パターンはサービスの `cwd` からの相対で、`deps` は `auto`）。プロジェクト単位の `proposal` には、複数のサービスが共有する項目か、サービスの `cwd` の外にある項目（別の場所を指す `envFile`）だけが入り、そのまま `set` に渡せます。サービスが 1 つのプロジェクトでは、`proposal` は通常は空です。

**agent に設定を手伝ってもらう**：`devhub worktree-init suggest --all` は、サービスのあるすべてのプロジェクトの候補を作ります（すでに設定のあるプロジェクトは印が付き、自動では上書きされません）。確認したら、`devhub worktree-init set --all --file <提案された JSON>` ですべてを書き込むか、`set <プロジェクト>` で 1 つずつ書き込みます。1 つのサービスには `suggest --service <service>` を実行して、サービス単位を `service update` で書き込みます。既存の worktree には `devhub worktree-init apply <プロジェクト> --worktree <パス>` を使います（`--force` はコピーとリンクをやり直し、devhub が以前インストールした依存関係を再インストールします）。[agents.md](agents.md#よく使うコマンド)を参照してください。

## スタック

`stacks` のメンバーは、サービスの key か `"@スタック名"`（ほかのスタックを参照し、入れ子にできます）です。起動は `dependsOn` のグラフに沿って並列に行われます。依存関係のないメンバー、または依存先が準備完了になったメンバーが一緒に起動し、それぞれ自分の port を待ちます（タイムアウトは `stackTimeoutSec`。同時に動く数は `stackConcurrency` で上限が決まります）。**メンバー同士に `dependsOn` がなければ独立しているものとして一緒に起動され、もうメンバーの順に 1 つずつ起動されることはありません**。順序が重要な箇所には `dependsOn` を書くか、`stackConcurrency` を `1` にして 1 つずつの動作に戻してください（依存関係の順が先で、なければメンバーの順）。操作方法は [usage.md](usage.md#スタック)を参照してください。

## 依存関係とヘルスチェック

どちらのフィールドも任意で、なければ動作は古いバージョンとまったく同じです。フィールド名は docker compose に倣っています（`depends_on` の condition と `healthcheck` の interval／timeout／retries／start_period）。時間は常に秒で、フィールドは `Sec` で終わります。

```jsonc
"shopApi": {
  "dependsOn": { "shopDb": "service_healthy" },   // 省略形 ["shopDb"] = service_started
  "healthcheck": { "http": "/health" }            // 1 行で十分
}
```

**dependsOn**：`["a", "b"]` または `{ "a": "service_healthy" }`（`{ "a": { "condition": "service_healthy" } }` も受け付けます）。

| condition | 意味 |
|---|---|
| `service_started`（既定） | 依存先の port が待ち受けている（コンテナは実行中） |
| `service_healthy` | 依存先のヘルスチェックが通る。依存先に `healthcheck` がなければ `service_started` と同じ。コンテナサービスはエンジンが報告するヘルス（`readyCmd` を含む）を見る |

- スタックを起動・再起動するとき、メンバーは依存グラフに沿ってスケジュールされます。メンバーは依存先が条件を満たしたらすぐに起動し（関係のないメンバーを待ちません）、同時に最大 `stackConcurrency` 個が動きます。スタックに含まれていない依存先は（compose と同様）自動で引き込まれ、スタックが停止するときに一緒に停止されます（まだ別の実行中のスタックに属していれば残されます）。プロジェクトの「すべて起動」も同じ方法で動作します。再起動では、停止フェーズが依存関係の逆順（下流から）で並列に実行され、すべての停止が終わってから起動フェーズが始まります。停止に失敗したメンバーと、それに結びついたメンバーは起動せず、残りは通常どおり再起動されます。スタックやプロジェクトの停止も下流が先で並列です。停止の失敗が 1 つあっても、ほかは中断されません。
- 下流のサービスを起動する前に、devhub は各依存先が条件を満たすのを待ちます（タイムアウトは `stackTimeoutSec`）。失敗した場合、それに（直接または間接に）依存するものは起動せず、理由付きで `blocked` とマークされ、関係のないメンバーは通常どおり完了し、全体の結果は失敗となって、失敗したサービスとブロックされたサービスが一覧されます。エラーは `web not started: dependency db did not reach service_healthy within 120 seconds (http /health HTTP 503)` のように理由を示します。依存先自身が先に終了した場合は、すぐに失敗します。（実際のメッセージは中国語です：`web 未啟動：依賴 db 未達 service_healthy，120 秒內未通過（http /health HTTP 503）`。）
- サービスを単独で起動するときは、その依存先がすでに準備完了になっている必要があります。そうでなければ 409（`devhub` CLI は exit 1）を返し、どれを先に起動すべきかを示します。devhub が依存先を代わりに起動することはありません。
- 保存時の検証：依存先は存在する必要があり、自分自身に依存できず、循環してはいけません（エラーメッセージには `dependency cycle: a → b → a` のようにパスが含まれます）。手書きの設定に循環があると、起動は同じメッセージで 400 を返します。ほかから依存されているサービスは削除できません。
- `service_completed_successfully` にはまだ対応していません（devhub は長時間動くサービスを管理するため）。エラーメッセージで説明されます。

**healthcheck**（プロセスサービス）：`http`、`tcp`、`exec` のうち 1 つを選びます。

```jsonc
"healthcheck": { "http": "/health" }                                  // GET 127.0.0.1:<port>/health、200〜399 で成功
"healthcheck": { "http": { "path": "/ping", "status": [200, 204] } } // 挙げたステータスコードだけを受け付けます
"healthcheck": { "tcp": true }                                       // サービスの port に接続できる。ほかの port 番号も書けます
"healthcheck": { "exec": "curl -fs localhost:5000/ping", "intervalSec": 10, "retries": 5, "startPeriodSec": 30 }
```

| フィールド | 既定 | 範囲 | 説明 |
|---|---|---|---|
| `intervalSec` | 5 | 1–3600 | プローブの間隔 |
| `timeoutSec` | 3 | 1–60 | 1 回のプローブのタイムアウト（exec のタイムアウトはコマンドを終了させます） |
| `retries` | 3 | 1–20 | 何回続けて失敗したら unhealthy とみなすか |
| `startPeriodSec` | 0 | 0–3600 | 起動の猶予期間：最初の成功より前のこの時間内の失敗は数えません |

- `exec` は、サービスが動いている worktree で（`cwd` を加えて）シェル経由で実行され、exit 0 で成功です。`http`／`tcp` は devhub のプロキシを通さず、サービスの port に直接接続します。
- 状態：`starting`（最初の成功の前）→ `healthy` → `unhealthy`（連続した失敗が `retries` に達した）。1 回成功すれば `healthy` に戻ります。サービスマトリクスの状態列に表示され（unhealthy にホバーすると最後のエラー）、`devhub status --json` の `health` と `healthError` にも出ます。`healthcheck` のないプロセスサービスには `health` フィールドがありません。プローブはバックグラウンドのスナップショットで駆動され（誰かが UI を開いているか API を呼んでいる間は 2.5 秒ごと）、誰も問い合わせていないときは行われません。`unhealthy` は情報にすぎず、**サービスが自動で再起動されることはありません**。
- コンテナサービスにも `healthcheck` を設定できます（`exec` はコンテナの中で実行され、`http`／`tcp` はホストから公開された port に接続します）。compose サービスのヘルスチェックは compose ファイルに書き、devhub はエンジンが報告する結果を読みます。次のセクションと [containers.md](containers.md)を参照してください。

![サービスエディター：依存関係とヘルスチェックのフィールド](../images/en/service-editor.png)

## 準備完了モデル

「準備完了」の定義は 1 つだけです：サービスの状態が `running` で、`health` が `starting` でも `unhealthy` でもないこと。UI、`devhub status --json`（`ready`、`health`、`healthError`）、`dependsOn` の `service_healthy`、スタック起動の待機は、すべて同じ判定を使います。違うのは、`health` の取得元だけです。

| サービス | 準備完了の条件（順に） | health の取得元 |
|---|---|---|
| プロセス | port が待ち受け → `healthcheck` があればそれが通る | `healthcheck`（devhub がプローブ） |
| コンテナ（`kind: container`） | コンテナが実行中 → イメージにヘルスチェックがあれば healthy → port が待ち受け → `healthcheck` があればそれが通る | エンジンの報告と devhub の `healthcheck` をマージ（どれかが unhealthy なら unhealthy、どれかが starting なら starting） |
| compose | すべてのメンバーが実行中 → ヘルスが進行中または失敗中のメンバーがない → port が待ち受け | エンジンが報告するメンバーのヘルス |

フィールドの対応（process-compose の `readiness_probe` と docker compose の `healthcheck` に近づけています）：

| フィールド | 適用対象 | 説明 |
|---|---|---|
| `healthcheck` | プロセス、コンテナ | 統一されたプローブの設定（`http`／`tcp`／`exec` と interval／timeout／retries／start_period）。プロセスの `exec` は worktree で実行され、コンテナの `exec` はコンテナの中で実行され（空白区切りの引数で、シェルは経由しません）、`http`／`tcp` はホストから公開された `port` に接続します |
| `readyCmd` | コンテナ | **古い形式で、`healthcheck: { "exec": "<readyCmd>", "timeoutSec": 15 }` と等価**です。古い設定は変更不要で同じ動作をします。これか `healthcheck` のどちらか一方を使ってください（両方書くと拒否されます）。新しい設定は `healthcheck` を使うべきです |
| イメージの `HEALTHCHECK` | コンテナ、compose | エンジンが実行します。devhub は結果を読むだけで、設定は不要です |

違いはちょうど 1 つです：古い `readyCmd` では、通るまで状態が「起動中」のままでしたが、いまはプロセスサービスと同じになりました。通るまでは `starting`、連続した失敗が `retries`（既定 3）に達すると `unhealthy`（状態は実行中のままで、自動の再起動はありません）、回復すると `healthy` に戻ります。

**行っていないこと**：process-compose は readiness（トラフィックを受けられるか）と liveness（失敗時に再起動）を 2 組のプローブに分けていますが、devhub にあるのは 1 組だけで、`unhealthy` でサービスが自動で再起動されることはありません。開発では、自動の再起動が問題を隠してしまうことがよくあります。必要なときは `devhub restart` を使ってください。

## 再現可能な実行環境

目標は、「別のマシン、別の worktree、別の agent でも、同じサービス環境が得られる」ことです。すべて任意で、なければ動作はこれまでどおりです。使いたいときは 1〜2 行です。

```jsonc
"shopApi": {
  "envFile": [".env", ".env.local"],              // worktree からの相対。あとのファイルが前のものを上書き
  "env": { "PORT": "5601" },                      // envFile より優先
  "requires": { "node": ">=22", "dotnet": "10" }  // 起動前にツールのバージョンを確認
}
```

![環境スナップショット](../images/en/env-repro.png)

**envFile**（プロセスサービス）：文字列または一覧で、項目は `{ "path": ".env.local", "required": false }`（ファイルがなくても構わない）と書くこともできます。パスは worktree からの相対で（`cwd` ではありません）、`..` を含められません。

- 優先順位（低 → 高）：devhub がクリーンアップした、引き継いだ環境（[agents.md](agents.md#環境変数のクリーンアップ)を参照）→ `envFile`（一覧であとのファイルが優先）→ 設定の `env`。
- 形式：`KEY=VALUE`、`export KEY=VALUE`、`#` のコメント、シングルクォート（リテラル）、ダブルクォート（`\n` `\t` `\"` `\\` に対応）。クォートなしの値では、空白に続く `#` はインラインコメントです。**変数展開はありません**（`$HOME` はそのまま残ります）。形式が正しくないファイルは、ファイル名と行番号だけを報告し、内容を表示することはありません。
- 必須のファイルがない、読めない、または形式が正しくない場合、サービスは起動せず（400）、メッセージがどのファイルかを示します。
- コンテナサービスには worktree がなく、引き続き `environment` を使います。`envFile` には対応していません。

**requires**（プロセスサービス）：`{ "ツール": "バージョン要件" }`。バージョン要件の構文：`22`（前方一致、`22.x.y`）、`22.1`、`>=22`、`>=22.1 <24`、`^22.1`（同じメジャーで、それ以上）、`~22.1`（同じマイナーで、それ以上）。ツール名は任意です（`node`、`dotnet`、`python`、`go`、`java`…。`nodejs`／`golang` は別名として扱われます）。バージョンは `<ツール> --version` で取得し（python は `python3`、go は `go version`、java は `java -version` を使います）、devhub の起動時の `PATH` を使います。

- **一致しないとサービスは起動しません**（400）。メッセージには、要件、現在のバージョン、提案が含まれます。たとえば `needs node >=22 (source requires): currently 20.1.0; try: nvm install 22 && nvm use 22, fnm use 22, mise use node@22, asdf install nodejs 22`。`mise` が検出された場合は、`cmd` を `mise exec node@22 -- <元のコマンド>` に変えることも提案します。**devhub がバージョンを自動でインストールしたり切り替えたりすることは決してありません。**（実際のメッセージは中国語です。）
- バージョンを切り替えたあとは、サービスが新しい `PATH` を見られるように devhub を再起動してください（devhub は起動時の環境を引き継ぎます）。
- **自動検出**：`requires` がなくても、devhub はサービスの `cwd` と worktree のルートにある `mise.toml`／`.mise.toml`（`[tools]`）、`.tool-versions`、`.nvmrc`、`.node-version`、`global.json`（`sdk.version`。その rollForward のルールを「同じメジャーで、それ以上」に近似）も読み、同じツールでは最初に見つかったものが優先されます（`cwd` が先）。検出された不一致は**警告するだけ**で（そのサービスのログと環境スナップショットに書き込まれます）、起動は妨げません。古い設定には要件が宣言されていなかったので、repo に `.nvmrc` があるというだけで急に起動しなくなってはいけないからです。`lts/*` や `system` のような比較できない形式はスキップされます。ブロックしたい場合は、`requires` を明示的に書いてください。

### サポートされるツールとバージョンファイル

確認されるのは下の既知のツールだけで、自動検出で見つかったほかのツールはスキップされます。`requires` のツール名は何でも構いません。一覧にないものは `<ツール> --version` を使います。

| ツール | バージョンのコマンド |
|---|---|
| `node`、`dotnet`、`deno`、`bun`、`npm`、`pnpm`、`yarn`、`ruby`、`php` | `<ツール> --version` |
| `python` | `python3 --version`、失敗したら `python --version` |
| `go` | `go version` |
| `java` | `java -version` |
| `rust` | `rustc --version` |

別名：`nodejs` は `node`、`golang` は `go` として扱われます。

| 自動検出されるバージョンファイル（順に。ツールごとに最初に見つかったものが優先） | ツールと内容 |
|---|---|
| `mise.toml`、`.mise.toml` | `[tools]` の下のすべての既知のツール |
| `.tool-versions` | asdf 形式、すべての既知のツール |
| `.nvmrc`、`.node-version` | `node` |
| `global.json` | `dotnet`（`sdk.version`、同じメジャーで、それ以上） |

| ツール | 一致しないときに提案する切り替え方法 |
|---|---|
| `node` | `nvm install`、`fnm use` |
| すべて | `mise use`、`asdf install` |
| `dotnet` | 指定の SDK をインストールして `PATH` から使えるようにする |
| `mise` を検出 | `mise exec <ツール>@<バージョン> -- <元のコマンド>` も |

**環境スナップショット**：「サービスが実際に使う環境」を表示し、再現や agent への引き継ぎに役立ちます。サービスエディターの「環境スナップショット」ボタン（保存済みの設定に基づく）、`devhub env <service>`、MCP の `devhub_observe` のアクション `env`（旧名 `devhub_env`）は、すべて同じデータを返します（`GET /api/services/:key/env`）：worktree と `cwd`、宣言された環境変数と各変数の出どころ（`env` またはどの envFile か）、envFile が存在するか、`requires` とバージョンファイルから検出したツールのバージョンが一致するか、準備完了の確認。名前に token／secret／password／key／credential／auth を含む変数の値は `***` にマスクされます（`devhub config export` と同じルール）。設定の問題は、失敗するのではなく `errors` の下に一覧されるので、起動しない理由が簡単にわかります。プロセスサービスには worktree が必要です（選択済み、実行中、または `--worktree`／`--here` で指定）。

**ツールチェーンを完全に固定したいとき**：devhub はバージョンを*確認*するだけで、ツールを管理しません。コンパイラ、ライブラリ、システムパッケージまで再現可能な環境に固定するには（同じ宣言がどのマシンでもビット単位で同一の環境になるように）、[devenv](https://devenv.sh/)（Nix）か mise／asdf で先に環境を用意し、devhub にサービスを起動させてください。devhub は Nix と連携しません。

## コンテナサービス

サービスにはもう 1 つ `kind` があります：`process`（既定、従来の動作）、`container`、`compose`。エンジンの既定は `podman` で、Docker を使うには最上位に `"containerEngine": "docker"` を設定します。

```jsonc
{
  "services": {
    "postgres": {
      "kind": "container",
      "container": "some-postgres",        // 既存のコンテナの名前（A-Za-z0-9_.- のみ可）
      "port": 5432,                        // 任意。port があれば、準備完了はその待ち受けを待つ
      "healthcheck": { "exec": "pg_isready -h 127.0.0.1 -p 5432" },  // 任意。コンテナの中で実行され、成功したときだけ準備完了（古い形式 "readyCmd": "…" も使えます。「準備完了モデル」を参照）
      "stopTimeoutSec": 20,
      "image": "docker.io/library/postgres:16",       // 任意。コンテナが存在しないときだけ、作成に使われる
      "createArgs": ["-p", "5432:5432", "-e", "POSTGRES_PASSWORD=change-me"]  // 任意。作成時だけ使われ、引数ごとに 1 項目
    },
    "api": {
      "kind": "container",
      "container": "my-api",
      "repo": "my-app",                    // repo があると、ビルドのパスは選択された worktree からの相対
      "build": "./api",                    // Containerfile／Dockerfile からビルド。最小の形式。詳細は下
      "dependsOn": ["postgres"],           // postgres が準備完了になってから起動。dependsOn のないスタックのメンバーは一緒に起動
      "port": 8080                         // ports がなければ、既定で 8080:8080
    },
    "billing-mq": {
      "kind": "compose",
      "project": "billing-mq",             // compose のプロジェクト名（-p）
      "repo": "billing",                   // 任意。repo があると、composeFile は選択された worktree からの相対、なければ絶対パスが必要
      "composeFile": "deploy/compose.yml",
      "port": 15673
    }
  },
  "stacks": { "Demo API": ["postgres", "api"] }   // api は dependsOn で postgres を待つ
}
```

- `path` と `port` はどちらも任意です：TCP のサービス（データベース）には `path` がなく、port だけが表示されます。プロキシのルートができるのは `path` を設定したときだけです。
- 同じコンテナ名や compose のプロジェクト名を、2 つのサービスで使うことはできません。
- 動作と制限については [containers.md](containers.md)を参照してください。

**Containerfile／Dockerfile からビルドする**（`kind: "container"`。フィールド名は Docker Compose に倣っています）：

```jsonc
"build": "./api"                                   // コンテキスト。Containerfile、次に Dockerfile を自動で探す
"build": { "context": "./api", "file": "Containerfile.dev", "args": { "NODE_ENV": "development" }, "target": "dev" }
"ports": ["8080:80"], "environment": { "LOG_LEVEL": "debug" }, "volumes": ["data:/var/lib/app", "./seed:/seed"]
```

| フィールド | 説明 |
|---|---|
| `build` | 文字列 = コンテキスト、またはオブジェクト `{context, file, args, target}`。`repo` があると、パスは選択された worktree からの相対です（`..` なし。worktree を切り替えるとその worktree のファイルでビルドされます）。`repo` がなければ、コンテキストは絶対パスである必要があります。`file` はコンテキストからの相対で、なければ devhub は `Containerfile`、次に `Dockerfile` を探します |
| `image` | 任意。`build` があるときはイメージ名で、省略すると `devhub/<repo>-<key>:<worktree のフォルダー>`（repo がなければ `devhub/<key>:latest`）と自動で名付けられます |
| `ports` | 任意、`host:container`。`build` があって `ports` がなければ、既定で `port:port` が公開されます |
| `environment` | 任意、`{名前: 値}` |
| `volumes` | 任意、`ソース:コンテナのパス[:ro]`。ソースにはボリューム名、絶対パス、`build` があるときは worktree からの相対の `./パス` を使えます |

`createArgs` と同様に、`ports`、`environment`、`volumes` はコンテナを作成するときだけ使われます。`build` がなければ、`image` と一緒にも使えます（コンテナは存在しないときだけ作成されます）。`createArgs` はほかの `run` の引数を渡すこともできます。`compose` サービスは `build` を使いません（ビルドは compose ファイルに書きます）。

## proxy.rules

それぞれに `path`（既定では完全一致、`prefix: true` で前方一致）と、ちょうど 1 つのアクションがあります。

- `respond`：直接応答します。たとえば `{ "path": "/web/env-config.js", "respond": { "status": 200, "headers": { "Content-Type": "application/javascript" }, "body": "window.__env__ = {...};" } }`。
- `redirect`：たとえば `{ "path": "/web", "redirect": { "to": "/web/", "status": 302, "keepQuery": true } }` は、フロントエンドに末尾のスラッシュを付けます。
- `proxy`：指定した port に転送します。指定したプレフィックスを取り除くこともできます。たとえば HMR の WebSocket：`{ "path": "/web/ws", "proxy": { "port": 5201, "stripPrefix": "/web" } }`。`rewritePrefix`、`requestHeaders`、`responseHeaders`、`changeOrigin`、`xForwarded`、`timeout` も受け付け、意味はサービスのフィールドと同じです。

## 環境変数

これらは設定ファイルより優先されます。

| 環境変数 | 既定 | 説明 |
|---|---|---|
| `DEVHUB_PORT` | `4999` | 管理 UI の port。127.0.0.1 だけにバインド |
| `DEVHUB_HTTPS_PORT` / `DEVHUB_HTTP_PORT` | `443` / `80` | リバースプロキシの待ち受け port |
| `DEVHUB_PROXY` | 有効 | `off` に設定するとリバースプロキシを無効化 |
| `DEVHUB_CONFIG` | `~/.config/devhub/services.json` | 設定ファイルの場所 |
| `DEVHUB_CF_ENV` | 設定済みの `proxy.cfEnvFile` | cf.env のパス。`CLOUDFLARE_API_TOKEN` を直接設定することもできます |
| `DEVHUB_CA_DIR` | `~/.config/devhub/ca` | ローカル CA（`local-ca`）のルート証明書と秘密鍵のディレクトリ |
| `DEVHUB_CERT_ROOT` | 設定済みの `proxy.certDir` | 証明書のディレクトリ |
| `DEVHUB_DNS_PROVIDER` | 設定済みの `tls.dnsProvider` | DNS プロバイダーを上書き |
| `DEVHUB_DUCKDNS_ENV` / `DUCKDNS_TOKEN` | 設定済みの `tls.duckdnsEnvFile` | DuckDNS の env ファイルのパス。または token を環境変数として直接指定 |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` | なし | 外向きの接続を社内プロキシ経由にします。[https-proxy.md](https-proxy.md#社内プロキシ)を参照 |
| `DEVHUB_ACME_ENV` | `production` | `staging` にすると Let's Encrypt の staging を使います（流れの検証用。証明書は `certs/staging/` に保存され、ブラウザーは信頼しません） |
| `DEVHUB_STATE_DIR` | `./.devhub` | 状態とログのディレクトリ |
| `ORCA_CLI_COMMAND` | `orca` | Orca CLI のコマンド |
| `DEVHUB_URL` | `http://127.0.0.1:4999` | CLI の接続先。127.0.0.1／localhost の http だけを受け付けます。[agents.md](agents.md)を参照 |
| `DEVHUB_ACTOR` / `DEVHUB_SESSION` | `agent` / 自動で導出 | CLI の実行者とセッションのラベル。[agents.md](agents.md)を参照 |

## 設定ファイルのフォーマットバージョン

`services.json` と `state.json` はそれぞれ、最上位に整数の `schemaVersion` を持ちます（ない場合は 0 で、0.4.0 より前のフォーマット）。手で書く必要はなく、devhub が管理します。

- **古いフォーマットは自動で変換されます**：サーバーが起動時に古いフォーマットを見つけると、まず `services.json.bak-<時刻>` としてバックアップし（`state.json` も同様）、そのあと変換して書き戻し、起動メッセージと `server.log` に変換した内容が記録されます。変換は冪等です。現在の変換：古いレスポンスヘッダーのフィールド `rewriteHeaders`（`proxy.rules[].proxy` の中のものを含む）は `responseHeaders` にマージされ、同じヘッダーが両方にあるときは `responseHeaders` が優先されます。古いコンテナのフィールド `readyCmd` は `healthcheck: { "exec": "…", "timeoutSec": 15 }` に書き換えられます（`healthcheck` がすでにあるときは、`readyCmd` は単に捨てられます）。動作は変換前と同じです。`schemaVersion` 2 は、任意の最上位 `worktreeInit`（と状態ファイルの `worktreeInit` の記録）を追加したもので、データの変換は不要です。バージョンを上げたことで、古い devhub は書き込みを拒否し、フィールドを黙って落とすことがありません。`schemaVersion` 3 は、任意のサービス単位の `services.<key>.worktreeInit` を追加したもので、やはりデータの変換は不要です。`schemaVersion` 4 は、任意のサービスの `restartAt`（定時再起動）を追加したもので、やはりデータの変換は不要です。`schemaVersion` 5 は、`worktreeInit`（両方のレベル）に任意の `run` を追加したもので、これもデータの変換は不要です。
- **新しいフォーマットは拒否されます**：新しい devhub が書いたファイルを古いもので開くと（たとえばダウングレードのあと）、サーバーは起動を拒否し、何も書き込まず、バックアップも作らず、メッセージが先に devhub を更新するよう伝えます。`devhub server autostart` や `server token` のような設定を編集するコマンドも拒否されます。ダウングレードするには、対応する `.bak-*` バックアップを復元してください。
- **UI や API からの保存**では、現在の `schemaVersion` が書き込まれます。ディスク上のファイルが古いフォーマットの場合（古いバージョンが書き戻した、または手で復元した場合）は、先にバックアップされます。
