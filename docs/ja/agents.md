---
title: "agent での使い方"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../agents.md)｜[English](../en/agents.md)

# agent での使い方

Claude Code や Codex などの agent は、実装中にテストのためサーバーを再起動する必要があるとき、UI の操作を人に頼まず、`devhub` CLI を直接呼び出します。CLI は管理 API の薄いクライアントにすぎず（依存パッケージなし、ローカル接続のみ）、検証と競合の保護はすべてサーバー側にあります。

目次：[agent plugin としてインストールする](#agent-plugin-としてインストールする)・[旧ソースからの移行](#旧ソースからの移行)・[自動更新](#自動更新)・[更新後に再起動は必要か](#更新後に再起動は必要か)・[サーバーの起動と自動起動](#サーバーの起動と自動起動)・[CLI と skill をインストールする（plugin を使わない場合）](#cli-と-skill-をインストールするplugin-を使わない場合)・[よく使うコマンド](#よく使うコマンド)・[ユーザーの同意が必要な操作](#ユーザーの同意が必要な操作)・[サービスの指定](#サービスの指定)・[終了コード](#終了コード)・[自分の-worktree-で検証する（agent-向け）](#自分の-worktree-で検証するagent-向け)・[devhub にまだないプロジェクトを追加する（agent 向け）](#devhub-にまだないプロジェクトを追加するagent-向け)・[定時再起動（agent 向け）](#定時再起動agent-向け)・[claim](#claim)・[管理 API token とプロキシの入口](#管理-api-token-とプロキシの入口)・[監査](#監査)・[MCP サーバー](#mcp-サーバー)

## agent plugin としてインストールする

推奨：repo からインストールします。skill と CLI が一緒に入るので、`npm link` は不要です。repo は GitHub で公開されています。

ワンコマンドでのインストール：`npx @vantist/devhub install` は PATH 上の `claude`、`codex`、`agy` を探し、見つかったそれぞれに下の表のインストールコマンドを実行し、見つからないものはスキップします。`--claude`／`--codex`／`--agy` で対象のエージェントを指定、`--dry-run` はコマンドを表示するだけ、`update`、`uninstall` は表の更新・削除コマンドを実行します。エージェントの設定ファイルは一切読み書きせず、公式コマンドを代わりに実行するだけです。ソースは [`packages/installer/`](https://github.com/vantist/DevHub/tree/main/packages/installer) にあり、plugin と同じバージョンで npm provenance 付きで公開されます。

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| インストール | `claude plugin marketplace add vantist/DevHub`<br>`claude plugin install devhub@devhub` | `codex plugin marketplace add vantist/DevHub`<br>`codex plugin add devhub@devhub` | `agy plugin install https://github.com/vantist/DevHub` |
| 更新 | `claude plugin marketplace update devhub`<br>`claude plugin update devhub@devhub` | `codex plugin marketplace upgrade devhub`<br>`codex plugin add devhub@devhub`（新しいバージョンを反映するには再インストール） | 同じインストールコマンドをもう一度実行 |
| 削除 | `claude plugin uninstall devhub@devhub`<br>`claude plugin marketplace remove devhub` | `codex plugin remove devhub@devhub`<br>`codex plugin marketplace remove devhub` | `agy plugin uninstall devhub` |

- `owner/repo` の省略形は常に github.com を指します。ブランチやタグを固定するには `vantist/DevHub#<ref>`（Claude Code）または `vantist/DevHub@<ref>`（Codex）を使います。
- Claude Code では、セッション内で `/plugin marketplace add vantist/DevHub` と `/plugin install devhub@devhub` も使えます。
- Antigravity の CLI は GitHub の URL を直接 clone し、Release からはインストールしません。`agy plugin install <ローカルディレクトリ>` も使えます。
- Claude Code のセッション内でのインストールと更新は HTTPS で行われます。GitHub の SSH key がなくて失敗する場合は、`CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` を設定してください。
- インストール後、agent は `devhub` skill を自動で認識します。Claude Code ではさらに `/devhub:restart`、`/devhub:status`、`/devhub:logs`、`/devhub:start`、`/devhub:stop`、`/devhub:update` コマンドと SessionStart のヒントも使えます（既定では devhub が動いているかどうかを知らせるだけで、何も起動しません。自動起動をオンにしたときだけ起動します。次のセクションを参照）。Antigravity はコマンドを skill に変換し、SessionStart のヒントもあります（下の表を参照）。
- plugin には CLI（`bin/devhub.mjs`、依存パッケージなし、Node だけで動作）が含まれ、plugin から呼び出すときは常に plugin 自身のコピーを使います。Claude Code のコマンドと skill は `node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs"` を実行します。その変数がない Codex と Antigravity は、skill のディレクトリからの相対で `../../bin/devhub.mjs` を使います。clone から手動で使う場合だけ、グローバルの `devhub` を使います。
- プラットフォームごとの設定ファイル：`.claude-plugin/` と `.mcp.json`（Claude Code）、ルートの `plugin.json` と `mcp.json`、`.codex-plugin/` と `.agents/plugins/`（Codex）、`.antigravity-plugin/`、`mcp_config.json`、`hooks.json`（Antigravity）。skill とコマンドは 1 つだけ（`skills/`、`commands/`）で、3 つで共有します。バージョンは `package.json` が正で、テストが 5 つの設定ファイルのバージョンの一致を確認します。

| インストール後に自動で読み込まれるもの | Claude Code | Codex | Antigravity |
|---|---|---|---|
| skill | ✔ | ✔ | ✔ |
| MCP サーバー | ✔ `.mcp.json` | ✔ ルートの `mcp.json` | ✔ `mcp_config.json` |
| SessionStart のヒント | ✔ `hooks/hooks.json` | ✘ | ✔ ルートの `hooks.json` |
| `/devhub:*` コマンド | ✔ | ✘（skill がカバー） | skill に変換 |

- 3 つとも、MCP の手動登録は不要で、`codex mcp add` や `agy mcp add` も要りません。実機で確認済み：Codex 0.172.0（分離した `CODEX_HOME`、app-server 経由で skill と MCP の状態を確認）、Antigravity 1.5.16（インストール後にセッションを開き、SessionStart のヒントを実際に受け取り、13 個の MCP ツールを読み込みました）。
- **Codex**：MCP には、ルートの `plugin.json`（[Agent Plugins](https://agent-plugins.org) 形式。Codex 固有の設定は `extensions.com.openai` の下）とルートの `mcp.json` が必要で、これでパスが展開されます（`${PLUGIN_ROOT}`）。古い `.codex-plugin/plugin.json` と `.mcp.json` の組み合わせは、変数をまったく展開しない（`${CLAUDE_PLUGIN_ROOT}` も展開されない）ので、サーバーが起動に失敗します。この形式は Codex 0.147.0 あたりからサポートされています。それより古い Codex は `.codex-plugin/plugin.json` だけを読みます（フォールバックとして残してあり、2 つの内容が一致することはテストが保証します）。skill は使えますが、MCP は手動で登録する必要があります：`codex mcp add devhub -- node <plugin ディレクトリ>/bin/devhub.mjs mcp`。Agent Plugins 形式は hook を読み込まないので、Codex には SessionStart のヒントがありません（Codex の plugin の hook は、ユーザーが 1 つずつ確認して信頼する必要もあります）。
- **Antigravity**：`mcp_config.json`（`${PLUGIN_ROOT}`）とルートの `hooks.json` を読みます（SessionStart の hook は JSON を出力する必要があるため、コマンドに `--agy` を付けます）。`.antigravity-plugin/plugin.json` はルートの `plugin.json` より優先され、後者は安全に無視されます。`agy plugin validate` が `.mcp.json`、`mcp.json`、`hooks/hooks.json`、`commands/` について出す「never loaded」警告は想定どおりです（それらのファイルはほかの agent 向けです）。
- Codex と Antigravity は、MCP サーバーをプロジェクトのディレクトリではなく plugin のディレクトリを cwd として起動します。`here` を使うときは `cwd` パラメーターを渡してください（[MCP サーバー](#mcp-サーバー)を参照）。

### Orca plugin

[Orca](https://github.com/stablyai/orca) 内で使うもう 1 つのインストール方法です。右サイドバーでサービスとスタックを確認し、ステータスバーから管理 UI を開けます。Orca が起動した agent には devhub の MCP ツールが渡ります。Orca 1.4.276 以上と Node.js 20 以上が必要で、Settings → Plugins で plugin 機能を有効にしておきます。上の 3 つの agent plugin には影響せず、併用できます。

| 操作 | コマンド（Linux では `orca` を `orca-ide` に置き換えます） |
|---|---|
| インストール | `orca plugin install vantist/DevHub` |
| 更新 | `orca plugin update vantist.devhub` |
| 削除 | `orca plugin uninstall vantist.devhub` |

- `npx @vantist/devhub install --orca` でも同じです（`--orca` を付けないとインストーラーは Orca に触れません）。
- インストール時に Orca が権限を表示して承認を求めます。plugin はあなたのアカウントでコードを実行し、デスクトップ通知を表示し、workspace と agent の状態を読み取り、agent を起動し、ターミナルに入力します。内容を確認してから、表示された `--approve` コマンドを実行するか、管理画面からインストールして画面上で承認してください（下の「Orca の権限を承認する」）。新しい権限が必要な更新では、もう一度承認します。
- **サイドバー panel**：上部の「要対応」に、異常または起動に失敗したサービスと devhub の新しいバージョンが表示されます。「サービス」タブでは状態、ポート、URL、worktree、依存、予約、環境変数（秘密値は伏せ字）、ログを、「スタック」タブではスタックとプロジェクトを確認できます。「Proxy」タブではドメイン、証明書の期限、待ち受け状態、ルートを、「アクティビティ」タブでは通知のタイムライン（Orca の起動中のみ、メモリに保持）と監査ログを、「システム」タブではバージョン、自動起動、起動時の復元、AI 提案、コンテナエンジン、リポジトリと worktree の初期化を確認できます。言語とライト／ダークは Orca に従います。
- **panel のボタン**：サービスの起動・停止・再起動と devhub の更新確認は低リスクの操作なので、plugin が直接実行します（`devhub start`／`stop`／`restart <サービス>`、`devhub plugin check` と同じで、監査ログの操作者は `orca-panel`）。進行状況と結果（失敗時は原因つき）はサイドバーの上部に表示され、成功は数秒で消え、失敗は「閉じる」を押すまで残ります。plugin が受け付けるのはこれらの操作と既存のサービス名だけです。それ以外のボタン（設定変更、予約、スタック、Proxy、TLS、オン／オフの切り替えなど）は何も実行せず、現在の workspace の agent の入力欄に指示を入れるだけで、内容を確認して Enter を押すのはあなたです。使える agent がなければ新しく開き、agent が質問や確認画面で待っている間は入力しません。入力できるのは、ターミナルで動いていて一度でも指示を受けた agent だけです。ネイティブチャットの agent には入力できません。
- **MCP**：plugin は `devhub` という名前の MCP server を提供します（`PATH` に `node` が必要）。Orca の Settings → MCP servers に表示されます。
- **ステータスバー**：緑は実行中、グレーは停止中、黄色は新しいバージョンの適用に再起動が必要、赤は管理 UI のポートを別のプログラムが使用中です。クリックすると必要に応じてサーバーを起動し、管理 UI を開きます。Orca のタブを開けない場合はシステムのブラウザーを使います。
- **コマンドパレット**（名称は繁体字中国語です）：`devhub: 開啟管理介面`（開く）、`devhub: 啟動`（起動）、`devhub: 停止`（停止）、`devhub: 重新啟動`（再起動）。停止と再起動は devhub サーバーだけが対象で、管理中のサービスには影響しません。
- **自動起動**：`devhub server autostart on` の設定に従います（既定はオフ）。オンにすると、Orca の起動時や plugin の有効化時に devhub も起動します。
- 管理 API トークンが有効な場合は、初回にターミナルで `devhub server token url` を実行してログインします。plugin はトークンを URL に含めません。
- Orca plugin に skill は含まれません。skill、`/devhub:*` コマンド、SessionStart のヒントが必要な場合は、上の agent plugin をインストールしてください。
- Linux と Windows の実機では未検証です。

### 旧ソースからの移行

0.6.x までは、plugin は非公開の GitLab からインストールしていましたが、そこはもう更新されません。0.6.x のバージョン確認は新しいリリースに届かず、通知も出ません。そこからインストールした場合は GitHub に切り替えてください。設定、サービス、監査ログ（`~/.config/devhub`）は影響を受けません。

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

- 0.7.0 以降、`devhub plugin check` と SessionStart の hook は、Claude Code の `settings.json`（`extraKnownMarketplaces.devhub`）と `plugins/known_marketplaces.json` に登録されたソースを確認します。ソースが `vantist/DevHub` でない場合（ローカルディレクトリは対象外）は、上の Claude Code のコマンドを付け加えます。リモートに接続できないときも同様です。
- `autoUpdate` をオンにしたことがある場合、`settings.json` の `extraKnownMarketplaces.devhub` に古いソースが残っています。移行後にもう一度 `devhub plugin autoupdate on`（または `off`）を実行すると、古いソースが `vantist/DevHub` に置き換わり、ほかの設定は保たれます。

### 自動更新

| | 方法 |
|---|---|
| Claude Code | サードパーティのマーケットプレイスは既定では自動更新**されず**、`marketplace.json` で既定をオンにすることもできません。Claude Code で `/devhub:update`（`devhub plugin autoupdate on` と `plugin check` に相当）を実行すると、以降は Claude Code の起動時にバックグラウンドで更新され、**再起動後に反映**されます |
| Codex | git ベースのマーケットプレイスは Codex の起動時に自動でアップグレードされます（オン／オフの設定はありません）。今すぐ更新するには上の表のコマンドを使います |
| Antigravity | 自動更新はありません。`agy plugin install https://github.com/vantist/DevHub` をもう一度実行します |

```sh
# plugin のみのユーザーにはグローバルな devhub がありません：/devhub:update、または node "<plugin ディレクトリ>/bin/devhub.mjs" plugin ... を使います
devhub plugin autoupdate on [--dry-run]   # ~/.claude/settings.json に書き込みます（CLAUDE_CONFIG_DIR があればそれを使用）
devhub plugin autoupdate                  # 現在の状態を表示します。off は明示的に false として書き込まれます
devhub plugin check                       # リモートとローカルのバージョンを今すぐ比較します。失敗すると理由を表示し、新しい各バージョンの変更の概要を一覧します
devhub plugin check --lang en            # 変更内容を英語で表示（既定は繁体字中国語）。--json の changes には全文が入ります
```

- `autoupdate on` は冪等です。すでに設定されていれば何も書き込みません。書き込む前に、元のファイルを `settings.json.devhub-bak-<時刻>` としてバックアップします。触れるのは `extraKnownMarketplaces.devhub.autoUpdate` だけで、ほかの設定、既存の `source`、インデントは保たれます。ファイルが有効な JSON でないときは、上書きせずに中止します。devhub CLI がない場合（一度も起動していない場合）は、`extraKnownMarketplaces.devhub` に `"autoUpdate": true` を手で追加できます。
- 更新は `.claude-plugin/plugin.json` の `version` で判断されます。バージョンが変わっていなければ何も更新されません（確認済み：バージョンを上げずに内容だけ変えると、`plugin update` は already at the latest version と報告します）。そのため、リリースのたびにバージョンを上げる必要があります。[リリースとバージョニング](development.md#リリースとバージョニング)を参照してください。
- **新バージョンの通知**：SessionStart の hook が、リモートの `main` の plugin バージョンとローカルのバージョンを比較し、新しいバージョンがあるときは、agent にあなたへ更新コマンドを伝えるよう求めます。**通知するだけで、自動では何も変更しません**。バージョンファイルは `raw.githubusercontent.com` から `fetch` で読みます（`.claude-plugin/plugin.json` と `package.json`。git は不要）。それが失敗した場合（オフライン、プロキシによるブロック）だけ git の shallow fetch にフォールバックします。hook はキャッシュだけを読み（ネットワークアクセスは 1 時間に最大 1 回、バックグラウンドで、15 秒のタイムアウト）、新バージョンの通知は次のセッションで表示されます。git clone（開発者）は確認されません。`DEVHUB_NO_UPDATE_CHECK=1` でオフにできます。
- **管理 UI も通知します**：devhub サーバーがバックグラウンドで確認し（hook とキャッシュと 1 時間のスロットルを共有）、ヘッダーに「新バージョン x.y.z」ピルが現れます（ポップオーバーには、インストール済みのバージョンディレクトリまたはバックグラウンド確認のキャッシュの CHANGELOG から読んだ各バージョンの変更点が一覧され、実行中のバージョンはタイトルの横にタグとして常に表示されます）。ポップオーバーはインストール方法に応じた手順を説明します（plugin：`/devhub:update` か更新コマンド、そのあと Claude Code を再起動してから、ポップオーバーがコアの変更を伝えたときだけ `devhub server restart`。clone：`git pull`、同様）。「今すぐ確認」もあります（同じ確認は 10 秒以内には再びネットワークにアクセスしません）。3 回続けて失敗したときだけ、目立たない「バージョン確認に失敗」が理由付きで表示されます（URL 内の認証情報はマスク）。`GET /api/update` と `POST /api/update/check` がデータを提供します。`DEVHUB_NO_UPDATE_CHECK=1` のときはページも確認しません。hook と違い、clone も確認されます。![新バージョンピル](../images/en/update-pill.png)
- バックグラウンド更新の失敗は**通知されません**（よくある原因：GitHub に届かない（ネットワークまたはプロキシ）、環境変数 `DISABLE_AUTOUPDATER` や `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` が設定されている。どちらも plugin の自動更新も一緒に無効にします）。リモート確認が 1 回オフラインで失敗しても気にされず、3 回続けて失敗すると hook が理由を知らせます。いつでも `devhub plugin check` で実際のエラーを確認できます。
- 更新後に devhub がすでに動いている場合：UI、CLI、MCP、hook、skill だけを変える更新では**再起動は不要**です。コアが変わったときだけ `devhub server restart` が必要です（SessionStart のヒントと管理 UI のピルがはっきり知らせます。[更新後に再起動は必要か](#更新後に再起動は必要か)を参照）。

### 管理 UI から plugin を更新する

「新バージョン x.y.z」ピルのポップオーバーには、このコンピューターの各 agent にインストールされた devhub（Claude Code、Codex、Antigravity、devhub が git clone から動いている場合はその clone）が一覧されます。バージョン、「サーバーが使用中」かどうか（この devhub サーバーがどの plugin ディレクトリから起動されたか）、「古い」かどうかが表示されます。Antigravity には自動更新がなく、よく古いバージョンのままになっているので、ここにも表示されます。ヘッダーのバージョンタグのポップオーバーにも同じ一覧があります。

1. 古く、更新コマンドが見つかった agent は、既定でチェックされています。「更新して再起動」を押します（サーバーが使っているソースにチェックがないときは、ボタンは「選択したものを更新」になります）。
2. ページがまず確認を求め、実行するコマンドを一覧します。確認すると、各ステップの進捗と出力の概要が表示されます。
3. サーバーが使っているソースの更新が終わり、新しいバージョンの準備ができると、そのまま既存の「devhub サーバーを今すぐ再起動」の確認に進みます（再起動するのは devhub だけで、管理下のサービスは影響を受けません）。ソースが変わらなければ再起動は不要で、ページを再読み込みするだけで済みます。

| agent | 代わりに実行されるコマンド |
|---|---|
| Claude Code | `claude plugin marketplace update devhub`、`claude plugin update devhub@devhub` |
| Codex | `codex plugin marketplace upgrade devhub`、`codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub`（インストールをその場で置き換え） |
| Orca | `orca plugin update vantist.devhub`（新しい権限が必要な場合は「承認待ち」になります。下の「Orca の権限を承認する」） |
| git clone | `git -C <clone ディレクトリ> pull --ff-only`（ローカルの変更があって fast-forward できないときは、理由を表示して失敗します。マージも上書きもしません） |

- コマンドは絶対パスで探されます（PATH のほか、一般的なインストール先）。Claude アプリだけがインストールされていて `claude` コマンドがない場合、その行には「Claude アプリで `/plugin` を使って更新」と表示されます。`codex`、`agy`、`git` がない場合は、手で実行するコマンドが一覧されます。
- **どの agent の設定ファイルも変更せず、権限の昇格もしません**。更新されるのはチェックした agent だけで、更新ジョブは一度に 1 つしか動きません。
- 各 agent は独立しています。1 つが失敗しても、ほかには影響しません。失敗すると、理由（終了コード、または 180 秒のタイムアウト）、出力の概要、手動の手順が表示され、ロックは残りません。コマンドは成功したがバージョンが変わらなかった場合（ソースにまだ新しいバージョンがない）は、そう明示されます。
- ほかの管理操作と同様、ローカルのオリジンだけを受け付け（token が有効なときは token も必要）、監査ログに書き込まれます（`plugin.update`、各 agent の結果付き）。
- CLI と MCP：`devhub plugin list` で一覧を表示します。`devhub plugin update claude --yes`（古いものをすべて更新するには `--all`、プレビューだけなら `--dry-run`）。MCP では `devhub_plugin` の `list` と `update`（`confirm: true` が必要）。skill は、オーナーが devhub の更新を求めたときだけ、どの agent を更新するかを先に説明してから使うよう agent に指示しています。結果の `restartServer` が `true` のときは、`devhub server restart` を実行するかどうかを尋ねます。

![新バージョンピルに各 agent の plugin が一覧される](../images/en/plugin-update.png)
![更新の進捗](../images/en/plugin-update-progress.png)

### 管理 UI から plugin をインストールする

devhub はこのマシンに Claude Code、Codex、Antigravity、Orca があるかを検出します。agent があるのに devhub plugin が入っていない場合は、ヘッダーのバージョンタグの一覧に「未インストール」と表示します。持っていない agent は表示しません。

1. その行の「インストール」を押すと、実行するコマンドが表示されます。
2. 「インストールする」を押して、各ステップの結果を確認します。plugin は新しい agent セッションで読み込まれます。
3. Orca は権限の承認が必要です。結果が「承認待ち」になるので、下の「Orca の権限を承認する」を参照してください。

| agent | 代わりに実行するコマンド |
|---|---|
| Claude Code | `claude plugin marketplace add vantist/DevHub`、`claude plugin install devhub@devhub` |
| Codex | `codex plugin marketplace add vantist/DevHub`、`codex plugin add devhub@devhub` |
| Antigravity | `agy plugin install https://github.com/vantist/DevHub` |
| Orca | `orca plugin install vantist/DevHub` |

- 「agent がある」とは、そのコマンドが見つかることです。Claude アプリや Orca だけでコマンドがない場合は、手動の方法を表示し、ボタンはありません。
- CLI と MCP：`devhub plugin list` で未インストールを確認し、`devhub plugin install codex --yes`（または `--all`。`--dry-run` はプレビューのみ）。MCP は `devhub_plugin` の `install`（`confirm: true` が必要）。監査ログに記録します（`plugin.install`）。

![バージョンタグにインストール済みと未インストールの plugin が並ぶ](../images/en/plugin-install.png)

### Orca の権限を承認する

Orca プラグインのインストールや更新に承認が必要な場合、結果の画面に Orca が要求する権限、プラグインが追加する項目、取得元が表示されます（権限の説明は Orca の英語の原文です）。「承認してインストール」または「承認して更新」を押したときにだけ、devhub は `--approve <fingerprint>` を付けたコマンドを実行し、結果を同じ画面に表示します。

![Orca が要求する権限と承認ボタン](../images/en/plugin-approve.png)

- fingerprint は devhub サーバーが直前の Orca の出力から取得します。画面はどの結果を承認するかを伝えるだけで、一度使った結果は無効になります。
- 承認前にプラグインの内容が変わると Orca は新しい fingerprint を返すので、権限をもう一度表示します。もう一度押してください。
- 権限一覧や取得元がない、形式が不明（新しい Orca で形式が変わったなど）、または 1 項目が 2000 文字を超える場合は承認ボタンを出しません。結果の画面に表示されるコマンドをターミナルで実行し、権限を確認してから、表示された `--approve` コマンドを実行してください。
- CLI と MCP には承認機能がありません。`POST /api/plugins/approve` は、`X-Devhub-Actor` が付いたリクエストや、ブラウザーの管理画面から送られていないリクエストを拒否します。監査ログに記録します（`plugin.approve`）。
- **制限**：これらの確認は誤操作を防ぐもので、意図的な偽装は防げません。あなたのアカウントで動くローカルプロセス（任意のコマンドを実行できる agent を含む）は、ブラウザーのヘッダーを偽装したり、ブラウザーを操作してボタンを押したりでき、管理 API では区別できません。そのようなプロセスは `orca plugin install --approve` を直接実行することもできます。

### 更新後に再起動は必要か

ほとんどの更新では**devhub サーバーの再起動は不要**で、コアが変わったときだけ必要です。各バージョンは `package.json` に `devhub.coreVersion` を宣言し、更新の通知と `devhub server status` はそれを使って、今回の更新に再起動が必要か、設定を変換するかを知らせます。

| 部分 | 更新後の反映のされ方 | 再起動？ |
|---|---|---|
| 管理 UI（`src/ui/`（`index.html`、フロントエンドのモジュール、ロケールファイル）） | サーバーは数秒ごとにインストール済みの plugin バージョンのディレクトリを確認し、コアが同じ新しいものが現れると、すぐにそこから提供します。開いているページはそれを検知して、ヘッダーに「画面を更新済み」と表示し、再読み込みで反映されます | 不要 |
| CLI、MCP サーバー、SessionStart の hook、skill、コマンド | 呼び出しやセッションのたびに新しいプロセスになり、新しい plugin ディレクトリをそのまま使います | 不要 |
| サーバーのコア（プロセス管理、プロキシ、TLS、管理 API、設定と状態のフォーマット） | 実行中のプロセスにすでに読み込まれています。切り替えには `devhub server restart` が必要です（再起動されるのは devhub サーバーだけです） | 必要 |

![再起動が不要な新バージョン](../images/en/update-pill.png)
実行中のバージョンは devhub のタイトルの横に常に表示され、ポップオーバーにはインストール済みのバージョン、コアバージョン、そのバージョンの Release ページと更新履歴へのリンクが表示されます。インストール済みのバージョンが実行中のものと異なるときは「devhub サーバーを今すぐ再起動」も表示され、ほかのエージェントのプラグインが古いときはチェックを入れて「更新して再起動」を押せます。![ヘッダーのバージョンタグ](../images/en/version-tag.png)
「サーバー再起動が必要」ピルのポップオーバーには「devhub サーバーを今すぐ再起動」ボタンもあります。ページ内で確認すると `POST /api/server/restart` が呼ばれ、サーバーが独立したプロセスを起動して（Windows では WMI 経由）`devhub server restart` と同じ流れを実行し、インストール済みの最新バージョンに切り替えます。再起動するのは devhub だけで、管理下のサービスは影響を受けません。新しいサーバーの準備ができると、ページがポーリングして自動で再読み込みします。`devhub server` コマンドで起動していないインスタンスは 409 になります。

![devhub サーバーの再起動が必要な新バージョン](../images/en/update-pill-restart.png)
![再起動前のページ内の確認](../images/en/restart-confirm.png)

- **通知の 3 種類の文言**：新バージョンがまだインストールされていないとき、ピルと SessionStart のヒントは「再起動は不要です。ページを再読み込みするだけです」または「devhub サーバーの再起動が必要です（サービスは影響を受けません）」と言います。新バージョンがインストール済みなのに実行中のサーバーが古いままのとき（コアが異なる、またはコアは同じで UI だけ入れ替わった）は、ピルに「サーバー再起動が必要」と表示されます。UI がすでに入れ替わったときは「画面を更新済み」と表示されます。リモートが `coreVersion` を宣言していない場合（古いバージョン）は、再起動が必要だと見なします。更新に設定や状態のフォーマットのアップグレードが含まれるときは、通知に「起動時に自動で変換されます（先に `.bak-<時刻>` としてバックアップ）」が加わります。
- **再起動してもサービスは止まりません**：管理下のプロセスは独自のプロセスグループで起動し、出力をログファイルに直接書き込み、pid は `state.json` に記録されます。`devhub server stop／restart` が信号を送るのは devhub 自身だけで、新しいサーバーは `state.json` からそれらを引き継ぎます（同じ pid、同じログ）。コンテナはもともとエンジンが管理しています。claim、アクティビティログ、worktree の選択、スタックの状態はすべてファイルにあり、再起動後も続きます。テストでは、再起動中もサービスへの接続は途切れず、pid も変わりませんでした。
- **再起動で一時的に影響を受けるもの**：HTTPS プロキシ（443／80）と管理 UI は、古いサーバーが停止してから新しいサーバーの準備ができるまでの間、到達できません（通常は数秒。1 つの port で待ち受けられるプロセスは 1 つだけなので、古いものを閉じる前に新しいものを起動することはできません）。進行中のスタック起動の概要とヘルスの履歴はメモリ上にあり、再起動後に再計算されます。進行中の prestart とイメージのビルドはもう追跡されないので、終わるのを待ってから再起動してください。
- **Windows**：サービスはプロセスグループを使わず、devhub を停止するときに、起動したサービスを意図的に巻き添えにしません（`/T` なし）。引き継ぎも `state.json` の pid に頼ります。この流れはまだ実際の Windows では検証されていません。受け入れ項目は [windows-acceptance.md](windows-acceptance.md)を参照してください。
- **古いバージョンとの互換性**：新しいサーバーは、古い `services.json` や `state.json` を読み込むとき、バックアップしてから自動で変換します（[設定リファレンス](configuration.md#設定ファイルのフォーマットバージョン)を参照）。自分より新しいフォーマットは、説明付きで拒否します。新しい CLI と古いサーバー、古い CLI と新しいサーバーの組み合わせも、挙動が明確です（互換、または更新や再起動を促す明確なメッセージ）。

## サーバーの起動と自動起動

plugin のディレクトリにはサーバープログラムが一式含まれているので、インストールしたあと clone せずに起動できます。

```sh
devhub server start      # ~/.config/devhub/runtime/ にコピーしてバックグラウンドで起動します。node_modules がなければ、コピーの中で npm ci --omit=dev を実行します
devhub server status     # pid、sourceRoot、runtimeRoot、バージョン、稼働時間。この CLI やソースが実行中のものより新しいときは再起動を提案します
devhub server restart    # コアが変わったときに必要（通知が知らせます）：コピーを作り直して新しいバージョンに切り替えます。管理下のサービスは影響を受けません
devhub server stop       # devhub 自体だけを停止します。管理しているサービスは動き続けます
```

サーバーは **agent セッションに縛られません**。セッションが終わったり閉じられたりしても動き続け、停止するには `devhub server stop` を使います。また plugin ディレクトリから直接実行されるのではなく、設定ディレクトリの `runtime/<バージョン>-<短いハッシュ>/` のコピーから実行されます（macOS／Linux では `~/.config/devhub/runtime`、Windows では `%APPDATA%\devhub\runtime`）。そのため、plugin の更新も、古いディレクトリが掃除されることも、実行中のサーバーには影響しません。新しいバージョンに切り替えるために `devhub server restart` が必要なのは、コアが変わった plugin の更新だけです（[更新後に再起動は必要か](#更新後に再起動は必要か)を参照）。コマンドの詳細、単一インスタンスのルール、ファイルの場所は [getting-started.md](getting-started.md#server-コマンドで管理する)を参照してください。

**既定では手動でしか起動できません。** agent セッションの開始時に自動で起動するには、自動起動をオンにします（既定は `false`）。

```sh
devhub server autostart on     # または、管理 UI のヘッダーの「設定」で「agent セッション開始時に devhub を自動起動」にチェック
devhub server autostart off
```

これは `~/.config/devhub/services.json`（Windows では `%APPDATA%\devhub\services.json`）の最上位フィールド `"server": { "autoStart": true }` で、UI のスイッチと CLI は同じ場所に書き込みます。

| autoStart | SessionStart の hook（`scripts/session-hint.mjs`）の動作 |
|---|---|
| `false`（既定） | ヒントを出すだけです。devhub が動いていないときは、agent にユーザーへ尋ねるよう伝え、ユーザーが `/devhub:start` か `devhub server start` を実行する（または許可を得て agent が代わりに実行する）よう案内し、自動起動のオンの方法を説明します |
| `true` | devhub が動いていないとき、バックグラウンドで `devhub server start` を実行し（detached。使用可能になるまで最大 8 秒待ちます。hook のタイムアウトは 12 秒）、結果を 1 行出力します。すでに動いている場合はヒントだけです |

- hook の失敗（読み込み、検出、設定の読み取り、起動）はヒントを出力するだけで、exit 0 で終了し、セッションを壊すことはありません。
- Claude Code と Antigravity には SessionStart の hook があります（同じスクリプト。Antigravity は `--agy` で JSON を取得）。Codex の plugin 形式は hook を読み込まないので、そこでは**手動でしか起動できません**（`devhub server start`）。skill は、devhub が動いていないとき、勝手に起動せず、まずユーザーに尋ねるよう agent に指示します（自動起動がオンの Claude Code や Antigravity のセッションを除く）。
- 複数の agent が同時にセッションを開いても、サーバーは 1 つだけ動きます（単一インスタンス）。plugin の更新後も、動いているのはまだ古いコピーです。`devhub server status` と SessionStart のヒントが、ソースが更新されたことを知らせ、`devhub server restart` で新しいものに切り替わります。

### 環境変数のクリーンアップ

`devhub server start`、SessionStart の hook、および devhub がサービス、prestart ステップ、コンテナ、`orca`／`git`／`glab` などの外部コマンドを起動するたびに、agent セッションの環境変数は引き継がれません。

- 削除されるもの：プレフィックス `ORCA_`、`CLAUDE_`、`CLAUDECODE`、`CODEX_`、`ANTHROPIC_`、`AGY_`、`ANTIGRAVITY_`、および `*_TOKEN`、`*_SECRET`、`*_API_KEY`。
- 残されるもの：`PATH`、`HOME`、`USER`、`LANG`、`TMPDIR`、`SHELL`、プロキシ（`HTTPS_PROXY`、`NO_PROXY` など）、`NODE_*`、`DEVHUB_*`。上のどのルールにも当てはまらないほかの変数は通常どおり残されます。サービスが `services.json` の `env` で設定した変数は通常どおり注入されます。
- 理由：これらの値はセッションが終わると無効になるので、引き継ぐと `orca` などの CLI が失敗します。また、token を長時間動くデーモンや、それが起動するすべての開発サーバーに残しておくべきではありません。
- devhub サーバー自身が読む必要のある `ORCA_CLI_COMMAND`、`CLOUDFLARE_API_TOKEN`、`DUCKDNS_TOKEN` は、サーバープロセスには残されますが、サービスや外部コマンドには渡されません。
- 特定の変数を通すには（たとえばサービスが `GITHUB_TOKEN` を必要とする、`glab` が `GITLAB_TOKEN` でログインする場合）：`services.json` に `"server": { "envPassthrough": ["GITHUB_TOKEN"] }` を設定します（名前は大文字小文字を区別しません）。以降に起動したサーバーと子プロセスだけが取り込み、すでに動いているサーバーには `devhub server restart` が必要です。

### plugin と npm link の併用

clone で `npm link` を実行している場合、グローバルの `devhub` は clone を指し、plugin のものとは別の CLI になります。どちらが優先されるか：

- **agent が plugin（コマンド、skill）経由で呼び出すとき**：常に plugin のコピーで、グローバルの `devhub` の影響を受けません。
- **ターミナルで `devhub` と入力するとき**：グローバルのもの（clone）です。plugin と同じバージョンのときは、`server status` は「ソースが異なる」という情報だけを表示し、再起動は提案しません。JSON の `relation` は `same` です。
- `relation` が `newer`（この CLI のほうが新しい）のときだけ `devhub server restart` を提案します。`older`（この CLI のほうが古い）のときは、これで再起動しないよう警告し、`server restart` も拒否します。本当にダウングレードしたいときだけ `--force-older` を付けます。
- ターミナルの `devhub` を plugin と一致させるには：`npm unlink -g devhub`、または `node <plugin ディレクトリ>/bin/devhub.mjs` を直接使います。

## CLI と skill をインストールする（plugin を使わない場合）

CLI：

```sh
cd <devhub ディレクトリ> && npm link      # 以降、どのディレクトリからでも devhub を実行できます
devhub --help
```

既定では `http://127.0.0.1:4999` に接続し、`DEVHUB_URL` で上書きできます（127.0.0.1／localhost の http だけを受け付けます）。devhub が動いていないときは、exit 4 と起動コマンド（`devhub server start`）を報告します。

skill は repo の `skills/devhub/SKILL.md` にあります。各 agent が読めるように symlink を張ってください（パスは自分の devhub ディレクトリに置き換えます）。

```sh
ln -s <devhub ディレクトリ>/skills/devhub ~/.claude/skills/devhub     # Claude Code
ln -s <devhub ディレクトリ>/skills/devhub ~/.agents/skills/devhub     # Codex など
```

## よく使うコマンド

カテゴリ別です。どのコマンドにも `devhub <コマンド> --help` があります。UI の機能と CLI の完全な対応（意図的に除外した項目を含む）は [cli-parity.md](cli-parity.md)を参照してください。

**サービスの操作**

```sh
devhub restart --here --reason "PR #60 の動作確認"            # worktree ディレクトリの中で：その repo のすべてのサービスを（バックエンドを先に）再起動し、port の準備完了を待ちます
devhub restart api --here --reason "PR #60 の動作確認"        # 指定したサービスだけを再起動します（--worktree <パス> で別の worktree を指定）
devhub restart 5411              # サービスは port（5411 または :5411）、プロキシパス（/demoapi）、表示名（"Demo API"）でも指定できます
devhub start|stop <サービス...>  # --takeover は外部プロセスが使っている port を引き継ぎます
devhub stop <サービス> --force   # 「停止中」のサービスを強制終了します（UI の強制停止と同じ）
devhub stop <サービス> --exact-key  # 引数を厳密な key として扱う（空白除去・port／パス／名前の解決なし。key がなければ失敗）。プログラム向けで、似た別のサービスに当たらない
devhub rebuild api --restart     # prestart を強制実行します（コンテナサービスはイメージを再ビルド）。--rebuild は start／restart に付けられます
```

**プロジェクトとスタック**

```sh
devhub project list                                  # プロジェクト行（UI のプロジェクトのグループ）
devhub project start|restart|stop <プロジェクト|repo>  # 一括操作。--worktree <パス> か --here で worktree を指定
devhub repo list|add|remove                         # repo リスト。add [パス] [--name <名前>] で設定の repos に保存
devhub stack list|show|start|stop|restart <名前>
devhub stack create <名前> --members a,b,@他のスタック  # または --from-running（実行中のサービスをスタックとして保存）、--file <パス>
devhub stack update <名前> --members a,b    devhub stack rename <古い名前> <新しい名前>    devhub stack delete <名前> --yes
```

スタックやプロジェクトが別の worktree を求めて、実行中のスタックと競合するときは、既定で exit 3 になります。`--switch` で切り替え、`--keep-existing` で今のものを保ちます。

**サービスの設定**

```sh
devhub service list|show <サービス> [--reveal]       # show：状態と完全な設定。env の値は既定で *** にマスクされ、--reveal で元の値を表示
devhub service add --set key=foo --set path=/foo --set port=3000 --set cwd=. --set cmd="npm run dev"
devhub service update <サービス> --set env.PORT=3000  # --set だけ：現在の設定にマージ。--file／標準入力の JSON：設定全体を置き換え
devhub service delete <サービス> --yes
devhub service select <サービス> --worktree <パス>    # 選択だけを変更し、起動／停止はしません
devhub service suggest [--here] [--json]             # 読み取り専用：まだ devhub にないプロジェクトをスキャンし、サービスを提案（下を参照）
devhub service restart-at <サービス> [list|add|remove|set|clear] [HH:MM ...]   # 定時再起動の時刻（次のセクションを参照）
devhub service containers                            # エンジン上のすべてのコンテナ
devhub service import-container <コンテナ名> [--key <key>] [--set key=value ...]
```

`--set` は繰り返し指定でき、フィールドは `a.b` で入れ子の中まで指定できます。値は JSON として解析できれば JSON、そうでなければテキストです。`env.*` は常にテキストです。検証は UI と同じです。

`service show` と `GET /api/state` の `conf` では、`env`、`environment`、`build.args` の秘密の値が `***` にマスクされます（`postgres://u:***@h`）。agent が読んだ内容は会話の記録に残るためです。元の値が必要なときは `--reveal`（API：`?reveal=1`）を付けます。保存時に値が `***` のフィールドは拒否されます（マスクされた値を書き戻して本当の秘密を上書きしないため）。理由はメッセージで説明されます。`--set` だけの `service update` は自動で元の値を土台にするので影響を受けません。`--file`／標準入力で設定全体を置き換えるときは、先に `service show <サービス> --reveal --json` から `conf` を取得します。MCP の `devhub_service show` と `devhub_observe env` は常にマスクされ、`--reveal` はありません。

**worktree の初期化**

```sh
devhub worktree-init suggest --all --json > suggest.json   # 設定済みのサービス（cwd／envFile の範囲）から、サービスのあるすべてのプロジェクトの提案を作ります（パスだけで、内容は読みません）。1 つのプロジェクトだけなら suggest <プロジェクト>
devhub worktree-init suggest --service api                 # 1 つのサービス。サービス単位への書き込み：devhub service update api --set 'worktreeInit={"copy":[".env"],"deps":"auto"}'
devhub worktree-init set --all --file suggest.json         # 確認し、不要なものを削ってから、まとめて書き込みます。すでに設定のあるプロジェクトは --overwrite がなければスキップされます
devhub worktree-init set my-app --file my-app.json         # 1 つのプロジェクト。--set 'copy=[".env*"]' で 1 つのフィールドだけ変更、--remove で削除
devhub worktree-init show [<プロジェクト>]                 # 設定、メイン checkout、各 worktree が初期化済みかどうか
devhub worktree-init apply my-app --worktree <パス>        # 既存の worktree でやり直します（手動）。--force は記録済みのコピー、リンク、run コマンドもやり直します
# 初期化後のコマンド run（worktree ごとに 1 回。環境変数 DEVHUB_MAIN_CHECKOUT、DEVHUB_WORKTREE。サービス単位ではさらに DEVHUB_SERVICE、DEVHUB_SERVICE_CWD）。
# 例：next.config.ts が git に追跡されていて、メイン checkout が skip-worktree でローカルの変更を隠している場合、新しい worktree にはそれが必要です：
devhub service update web --set 'worktreeInit={"run":["cp \"$DEVHUB_MAIN_CHECKOUT/src/frontend/next.config.ts\" next.config.ts","git update-index --skip-worktree next.config.ts"]}'
```

自動で実行されるのは、新しい worktree でサービスを初めて起動するときだけです（[configuration.md](configuration.md#worktree-の初期化)を参照）。`suggest` を使うと、agent がすべてのプロジェクトを一度に設定できます。各プロジェクトの `suggest.proposal` は、そのまま `set` できるプロジェクト単位の設定です（複数のサービスが共有する項目か、サービスの `cwd` の外にある項目だけで、空のこともあります）。単一のサービスに属する提案は `suggest.serviceProposals`（key → `{ copy, deps }`、`service update` で書き込みます。`suggest` のテキスト出力にすぐ使えるコマンドが一覧されます）にあり、`configured: true` はすでに設定があることを意味します。

**状態の確認**

```sh
devhub status [サービス|スタック]  # 状態、port、worktree、pid、稼働時間、外部で使用中か、worktree が削除済みか（worktreeMissing）
devhub logs api --tail 100       # 既定は --tail 50。--since <ISO>、--follow もあります
devhub worktrees [--repo <名前>] [--refresh] [--details]   # --refresh はキャッシュを飛ばしてすぐに再取得します。--details（--repo が必要）は未コミットの変更と最終コミット時刻を加えます
devhub audit                     # 下の「監査」を参照
devhub env api [--here|--worktree <パス>]            # 環境スナップショット：実際の cwd、環境変数（機密値はマスク）、envFile、ツールのバージョン、準備完了の確認。起動しないときは、まずここを見ます
```

CLI にログの「クリア」はありません。UI の「クリア」は画面を空にするだけで、ログファイルには触れません。

**claim**

```sh
devhub claim --here --reason "PR #60 のログインフローを検証"       # 理由を添えて claim。下の「claim」を参照
devhub release --here / devhub claims
devhub release <サービス> --override --yes           # 他者の claim を手動で解放します（監査ログに書き込まれます）
```

**プロキシと証明書**

```sh
devhub proxy status|rebind|logs [--tail N] [--follow]
devhub proxy renew --yes         # Let's Encrypt に証明書を要求します。回数制限があります
devhub tls show                  # 設定と、token が「設定済み／未設定」か（内容は決して表示しません。未設定のときは入力場所を添えます）
devhub tls test [--set key=value ...] [--set-ip --yes]   # ホスト名の解決に失敗したとき原因を切り分けます。DuckDNS の A レコードは既定で自動設定され、--set-ip は自動設定がオフのときの 1 回限りの設定です（公開 DNS を変更するので、同意が必要です）
devhub tls apply --yes [--set host=... --set dnsProvider=...] [--token-stdin | --token-file <パス> | --clear-token] [--reissue]
devhub tls apply --yes --set mode=local-ca --set host=dev.localhost   # ローカルの自己署名 CA。ドメインも token も不要
devhub ca path                   # ルート CA 証明書のパス
devhub ca trust                  # 各プラットフォームの信頼のインストールコマンドを表示するだけで、権限の昇格はしません
```

`--set` で使えるフィールド：`host`、`mode`（`letsencrypt`｜`local-ca`｜`custom`）、`certFile` と `keyFile`（custom 用）、`dnsProvider`、`cfEnvFile`、`duckdnsEnvFile`、`certDir`、`duckdnsSetIp`、`txtResolvers`（JSON）、`domains`（その他のドメイン、JSON 配列。[https-proxy.md](https-proxy.md#追加ドメイン)を参照）。DNS token はユーザーが管理 UI で入力します。[DNS プロバイダー token（agent 向け）](#dns-プロバイダー-tokenagent-向け)を参照してください。`--token-stdin`（標準入力）と `--token-file`（ファイル）は、ユーザーが自分のターミナルで実行するための代替手段で、agent がユーザーの代わりに実行してはならず、どちらも**コマンドライン引数を受け付けず**（シェルの履歴とプロセス一覧に残るため）、出力もしません。`--clear-token` は現在のプロバイダーの token をクリアします。Let's Encrypt モードでは、ホスト名やプロバイダーを変更すると証明書を再度要求するので、`--reissue` も必要で、なければ exit 8 です。`local-ca` と `custom` は外部に要求しないので不要です。`devhub ca trust` のコマンドはユーザーが実行する必要があり（sudo が必要なものもあります）、agent がユーザーの代わりにシステムの信頼をインストールしてはいけません。

**コンテナエンジン**

```sh
devhub machine status            # Podman machine と実行中のコンテナ
devhub machine start
devhub machine stop --yes        # machine 内のすべてのコンテナを停止します。先に影響を受けるコンテナを一覧します
```

**devhub 自体**

```sh
devhub server start|stop|restart|status|autostart [on|off]|restore [on|off]   # 前のセクションを参照
devhub server token [on|off|regenerate|url]     # 管理 API の任意の token。下の「管理 API token」を参照
devhub server proxy-admin [on|off]              # プロキシのドメイン上の /devhub/ の入口（既定はオン）
devhub config path               # 設定ファイルの場所
devhub config export             # 現在の設定。名前に token／secret／password／key／credential／auth を含む値は *** にマスクされます
devhub ai status|enable|disable|revoke|ask   # AI 提案（既定はオフ）。下の「AI 提案」を参照
devhub mcp                      # stdio MCP サーバー（下の「MCP サーバー」を参照。通常はクライアントが起動し、手動では実行しません）
```

`config export` は、`cmd` 文字列の中に手で書かれた秘密は検出できないので、どこかに貼る前に自分で確認してください。

### ユーザーの同意が必要な操作

ユーザーの明示的な同意なしに、次の操作を実行してはいけません。CLI は `--yes` がないと常に拒否して理由を説明します（exit 8。対話型ターミナルでは確認されます）：`proxy renew`、`service delete`、`stack delete`、`machine stop`、`tls apply`（証明書の再要求）、`release --override`。

`--here` は、現在のディレクトリ（サブディレクトリを含む）を repo と worktree に対応づけます（git から取得。リストにまだない repo は最初の呼び出しで自動検出されます）。`--wait`（既定でオン）は port が待ち受けを始めるか失敗するまで待ち、`--no-wait` は待たず、`--timeout <秒>` でタイムアウトを設定します（既定は 120）。外部プロセスが使っている port に触れるのは `--takeover` だけです。失敗したときは、そのサービスのログの最後の 50 行が表示されます。

すべてのコマンドが `--json` に対応しています（成功でも失敗でも単一の JSON オブジェクト）。

```sh
$ devhub restart --here --reason "PR #60 の動作確認" --json
{"project":"acme-shop","ok":true,"state":"done","steps":[{"service":"shopApi","action":"restart","status":"up"},{"service":"shopWeb","action":"restart","status":"up"}],"claim":{"session":"s-5ec06e534b","expiresAt":1795679055152,"services":["shopApi","shopWeb"],"reason":"PR #60 の動作確認"}}
$ devhub status shopApi --json
{"ok":true,"services":[{"key":"shopApi","status":"running","port":5601,"external":false,"pid":75466,"uptimeSec":42,"worktreeBranch":"main","lastOp":{"actor":"agent:claude","op":"restart","at":1795677255152}, ...}]}
```

## サービスの指定

サービスを受け取るすべてのコマンド（status、start、stop、restart、logs、rebuild、claim、release）は、key（`demoapi`）、port（`5411` または `:5411`。数字だけの値は常に port として扱われます）、プロキシパス（`/demoapi`。大文字小文字を区別せず、プロキシと同じ規則で照合されます）、表示名（`"Demo API"`。大文字小文字を区別しません）を受け付けます。見つからない場合や複数のサービスに一致する場合は exit 1 を返して候補を一覧します。`--here` と組み合わせられます（`devhub restart 3000 --here`）。コンテナサービスも port で指定できます。port が設定済みのどのサービスにも属さないときは、それを使っているプロセスには触れません。

## 終了コード

| 終了コード | 意味 |
|---|---|
| 0 | 成功 |
| 1 | 失敗（起動後に終了した、タイムアウト、検証エラー、見つからない、複数のサービスに一致したなど）。エラーメッセージは読めます |
| 2 | 使い方のエラー |
| 3 | 競合：サービスが、別の worktree で実行中のスタックに使われている。黙って切り替えることはなく、競合の内容を返します。確認したうえで `--switch`（旧名 `--force-switch`）か `--keep-existing` を付けます |
| 4 | devhub に接続できない |
| 5 | サービスがほかのセッションに claim されている。`--force-switch` では上書きできません。`--wait-claim` がタイムアウトしたときも返ります |
| 6 | `devhub server`：管理 API の port を devhub 以外のプロセスが使っている（そのプロセスは決して停止しません）。6 を返すのは、`/api/server` が明示的に応答し、かつ devhub でないときだけです |
| 7 | `devhub server`：port にあるのが devhub かどうか確認できない（リクエストが約 3 秒間タイムアウトまたは失敗し続けた。起動直後か、混雑している可能性）。「使用中」ではないので、あとで再試行してください。`start`／`stop` はどのプロセスにも触れません |
| 8 | 確認が必要：破壊的な操作や外部に影響する操作に `--yes` がない、または証明書を再度要求する操作に `--reissue` がない |

`devhub server status` は、devhub が動いていないとき exit 4 を返します（JSON の `running` は `false`）。

同じ worktree での再起動は、サービスが実行中のスタックに属していても、そのまま進みます。別の worktree に切り替えるときだけ競合になります。

## 自分の worktree で検証する（agent 向け）

devhub はオーナーのローカルのサーバーを管理し、サービスごとにインスタンスは 1 つです。変更を検証するとき、agent は**サービスを自分の worktree に切り替え**ます。別の port を開いたり、2 つ目のサーバーを手で起動したりはしません。

```sh
devhub status                  # worktree 列：いまどの worktree（またはメイン checkout）で動いているか
devhub restart --here --reason "PR #60 の動作確認"          # サービスをこの worktree に切り替えて再起動し、claim します。終わったら：
devhub release --here          # ほかの人が戻せるようにします
```

- 境界：サービスがほかのセッションに claim されている（exit 5）か、別の worktree のスタックに使われている（exit 3）場合、agent は止まって報告します。奪うことも、自分で `--force-switch` を付けることもしません。exit 5 は `--wait-claim` で待てます。
- セッション開始時、devhub が動いていて現在のプロジェクトにサービスがあると、SessionStart のヒントが各サービスの key、port、動いている worktree を一覧し、テストの前に `devhub restart --here` を実行するよう促します。devhub が動いていないときや問い合わせられないときは、何も加えません。確認には `/api/state` の呼び出しが 1 回かかるだけです（hook がすでに行っているもの）。

## devhub にまだないプロジェクトを追加する（agent 向け）

プロジェクトにまだサービスがないとき、agent は自分で設定を決めません。検出 → 事前入力された提案 → ユーザーに尋ねる → 確認後に追加 → 検証、という流れです。

```sh
devhub service suggest --here [--json]    # 読み取り専用。devhub が動いていなくても使えます（その場合は repo と競合の表示がありません）
# ユーザーが確認して変更を決めたあと：
echo '<候補の config JSON>' | devhub service add
devhub restart --here --reason "PR #60 の動作確認"                      # 検証
```

- 各候補には `config`（そのまま `service add` に渡せる JSON：key、label、repo、cwd、cmd、port、path、healthcheck、envFile、prestart…）、`evidence`、`confidence`（`high`／`medium`／`low`）、`notes`（名前を変えた key や port の競合、再確認すべき点）があります。agent は各フィールドの値を根拠とともにユーザーに見せます。**ユーザーの確認なしにサービスを追加してはいけません**。
- 対象：Node（`package.json` の `dev`／`start`／`serve` スクリプト。Vite、Next、Nuxt、Astro、SvelteKit、Angular、Remix、CRA、Express、Fastify、NestJS の既定の port と port フラグ。lockfile から `prestart` のインストールステップ）、.NET（`Properties/launchSettings.json` の `applicationUrl`）、Python（Django の `manage.py`、FastAPI／uvicorn、Flask）、compose ファイル（公開された port）、Procfile の `web:` プロセス、`.env` の `PORT`。ルート、第 1 階層のサブディレクトリ、`src`、`apps`、`packages`、`services` などの 1 階層下をスキャンし、モノレポではアプリごとに 1 つの候補です。読むのは小さな設定ファイルだけで（`.env` からは `PORT` だけ）、何も書き込みません。
- SessionStart：devhub が動いていて、現在のディレクトリが既知の repo に属し、その repo にサービスがなく、候補が見つかったとき、ヒントは、検証用のサーバーが必要なときや初期化するときに `service suggest` を実行し、結果をユーザーに見せて追加するかどうかを尋ねるよう、agent に伝えます。Web でないプロジェクトにはヒントは出ません。
- MCP：`devhub_service` の `suggest`（`here`/`worktree`）。管理 UI のサービス追加フォームを同じ検出結果で事前入力することは、まだ行っておらず、あとの課題です。

## 定時再起動（agent 向け）

サービスには、毎日自動で再起動する時刻を設定できます（たとえばライセンスが毎日失効する開発サーバー）。agent は CLI や MCP で、追加、削除、一覧、置き換え、クリアでき、一度に複数の時刻を指定できます。時刻は `HH:MM`（24 時間制、**devhub サーバーのローカル時刻**）です。すぐに有効になり、サービスや devhub を再起動する必要はありません。

```sh
devhub service restart-at api                   # list（操作を省略）：時刻と次回の再起動
devhub service restart-at api add 04:00 13:30   # 複数を追加します。すでにあるものは無視されます（冪等）。結果に added／ignored が一覧されます
devhub service restart-at api remove 13:30      # 削除します。なかったものは無視されます
devhub service restart-at api set 04:00 16:00   # 一覧全体を置き換えます
devhub service restart-at api clear             # すべてクリアします（定時再起動をオフにします）
```

MCP（`devhub_service`。`op` と `times` は `restart-at` にだけ適用されます）：

```json
{"action": "restart-at", "service": "api", "op": "add", "times": ["04:00", "13:30"]}
{"action": "restart-at", "service": "api", "op": "list"}
```

- `--json`／MCP の結果：`restartAt`（現在の一覧）、`added`、`removed`、`ignored`、`nextRestartAt`（ミリ秒のタイムスタンプ。サービスが動いていないときは `null`）。形式が正しくない場合（`25:00`、`7pm`）は、説明付きで exit 1 を返し、何も変更しません。
- ルール：**実行中のサービスだけが再起動されます**（停止中のものは起動されません）。**claim されているサービスはスキップ**されて記録され、あとから補われません。**逃した時刻（devhub が動いていない、コンピューターがスリープ）は補われません**。自動の再起動とスキップはすべて監査ログ（実行者は `system`、アクションは `schedule.restart`／`schedule.skip`）とプロセスサービスのログに残ります。設定の変更自体も監査されます（`service.restart-at`）。完全なルールは [configuration.md](configuration.md#定時再起動)にあります。
- `service update` を経由する必要はありません。`restart-at` はこのフィールドだけを変更し、`--reveal` は不要で、env の秘密にも触れません。

## claim

複数の agent がそれぞれ自分の worktree で作業するとき、claim によって、互いに同じサービスを切り替えてしまうのを防ぎます。`devhub restart --here` は既定で、まずその repo のサービスを claim し（`--no-claim` でオフ）、TTL（既定は 30 分。`--ttl` で指定、上限は 4 時間）か `devhub release` まで保持します。保持者は `devhub claim renew` で延長できます。claim されたサービスは、ほかのセッションが停止、再起動、worktree の切り替えをできません（409 が返り、CLI は exit 5 で、保持者と期限が示されます）。同じ worktree での start は影響を受けません。セッションは既定で実行者と worktree から導かれ、`--session` か `DEVHUB_SESSION` で指定できます。データは設定ファイルの隣の `claims.json` に保存され、自動で失効します。

**claim の理由（必須）**：`--reason "<一文>"`（MCP と API は `reason`）で、何をしているか、どの PR／ブランチかを書きます。例：`--reason "PR #60 のログイン確認"`。`claim` と `start`／`restart --here` の自動 claim は、理由がないか空白だけだと拒否されます（CLI は exit 2、API は 400。`--no-claim` なら claim しないので不要）。`claim renew` では省略でき（今の理由のまま）、指定すれば置き換えます。ブロックされた他のセッションへのメッセージ、`claims`、`status`（JSON の `claim.reason`）、読み取り専用 MCP、管理画面に表示されます。最大 200 文字で、サーバーが制御文字を除き、空白をまとめ、超過分を切り詰めます。アップグレード前からある理由なしの claim はそのまま読み込まれ、「理由の記載なし」と表示されます。

**claim を待つ**：`--wait-claim <時間>`（`--ttl` と同じ形式：`90`、`30m`、`2h`。上限は 30 分）を付けると、他者の claim にブロックされても、すぐには exit 5 になりません。CLI は保持者が解放するか claim が期限切れになるまで待ち、取得したら元の操作を続けます。タイムアウトしたときは、どれだけ待ったかと現在の保持者を示して、やはり exit 5 になります。`claim`、`start`／`stop`／`restart`（`--here` の自動 claim を含む）、`project`、`stack` で使えます。付けなければ何も変わりません。例：`devhub restart api --here --wait-claim 5m`。
- キューではありません。CLI は数秒ごとに（ゆらぎを加え、保持者の claim が期限切れになった瞬間にも）リクエストを再送し、誰が取得するかはサーバーがアトミックに決めます。待っている人が複数いるとき、誰が勝つかは保証されません（先着順にするには FIFO のキューが必要です）。devhub サーバーの再起動は不要です。
- 待っている間は何も保持していないので、Ctrl+C でそのまま終了できます。自分で再試行のループを書かないでください。claim を奪わないでください。JSON でないモードでは stderr に保持者と期限が表示されます。`--json` は最後に単一の JSON を出力し、`waitedMs` が加わります（失敗時も）。
- このオプションが `--wait-claim` なのは、`--wait`／`--no-wait` がすでに「サービスの準備完了を待つ」という意味だからです。MCP のパラメーターは `waitClaim` で、上限は 5 分です（MCP クライアントには呼び出しのタイムアウトがあることが多いので、120 秒以下で、クライアントのタイムアウトより小さくしてください。クライアントが呼び出しをキャンセル（`notifications/cancelled`）したり切断したりすると、待機はすぐに止まり、元の操作は実行されず、claim も残りません）。

他者の claim を手動で解放するには、UI ではサービス行またはスタックカードのサービスチップの 🔖 を 2 回クリックし、CLI では `devhub release <サービス> --override --yes` を使います（監査ログに書き込まれ、解放された保持者が記録されます）。UI での人の操作は制限されませんが、まずページ内で「このサービスは agent：X により hh:mm まで claim されています。それでも操作しますか？」と確認され、確認すると claim は無効になって監査ログに書き込まれます。サービス行とスタックカードのサービスチップにはしおりアイコンのアイコンと期限までのカウントダウンが表示され、2 回クリックすると手動で解放できます（どちらも同じ解放 API と 2 段階の確認を使います）。claim は期限切れか解除でのみ終わり、agent のセッションが生きているかは関係ありません。サービス行、スタックカードのサービスチップ、worktree 切り替えメニューには残り時間が出ます。しおりアイコン、スタックカードのサービスチップ、worktree 切り替えメニューの claim にマウスを重ねると、同じ詳細（保持者、セッション、ブランチ、理由、予約と期限の時刻、解除方法）が表示されます。

## ワークスペースのロック

サービスやスクリプトが依存する worktree はロックして、整理で削除されないようにします。`git worktree lock` で保存し、claim とは別で期限はありません。

```bash
devhub lock <path> --reason "prestart がこの kit を使う"   # --here, --worktree <path>
devhub locks
devhub unlock <path> [--override]
```

MCP は `devhub_lock`（`lock`／`unlock`／`list`）です。

**解除のルール**：同じ session のロックはそのまま解除できます。他者のロック（UI や他のツールのものを含む）はまず exit 5 になり、理由、作成者、時刻が返ります（JSON の `lock`）。agent はその内容から解除してよいか判断し、**判断できなければ利用者に尋ねます**。解除すると決めたときだけ `--override`（MCP は `override: true`）を付けます。上書きは監査ログに残ります。

これはアクセス制御ではありません。`rm -rf` と `git worktree remove -f -f` は止められないので、ロック中の worktree には使わないでください。

## DNS プロバイダー token（agent 向け）

Cloudflare と DuckDNS の token、およびユーザーの秘密が必要なその他の設定は、**ユーザー本人が管理 UI で入力するだけ**です。agent は求めず、扱わず、読まず、ユーザーに token を会話に貼り付けるよう頼むこともしません（会話の記録と agent の環境に残ってしまうため）。

- **場所**：`https://<プロキシのホスト>/devhub/`（プロキシがない場合や `proxy-admin` がオフの場合は `http://127.0.0.1:4999`）を開き、右上の「設定」ボタン → 証明書で「Let's Encrypt」 → DNS プロバイダー → そのプロバイダーの token フィールド →「適用」。フィールドには「ここでだけ入力してください。agent は扱いません（扱うべきではありません）」とラベルが付いていて、書き込み専用で、画面には「設定済み／未設定」しか表示されません。
- **不足または誤りがあるとき**：`devhub tls show`（MCP の `devhub_tls show`）は、token が未設定の間、この場所の案内を添えます。`tls test`、`proxy status`／`proxy logs`、証明書の発行失敗のメッセージ（token が見つからない、Cloudflare 401／403、DuckDNS の拒否）にも同じ案内が付きます。そのままユーザーに伝え、入力したと言われるまで待ってから、`tls test` で確認してください。
- **`--token-stdin`／`--token-file`／`--clear-token`**：ユーザーが自分のターミナルで実行する代替手段として残してあります（たとえばブラウザーが使えない環境）。agent は**ユーザーの代わりにそれらを実行してはならず、ユーザーに token を求めてもいけません**。MCP は意図的に提供しません。
- **管理 API token（`devhub server token`）は別のものです**：devhub 自身の管理 API を保護するもので、CLI 専用です。CLI と MCP は `admin.token` を自動で読み、agent もやはりその内容を表示も転記もしません。次のセクションを参照してください。

## 管理 API token とプロキシの入口

このセクションの token は devhub の**管理 API** のアクセス token で、DNS プロバイダーの token とは関係ありません（前のセクションを参照）。どちらも既定ではオフです（これまでと同じ動作）。共有ホストの場合や、同じマシンのほかのプロセスが管理 API を直接呼び出さないようにしたい場合：

```sh
devhub server token on           # 0600 の admin.token を作成し、server.requireToken を有効にします
devhub server token url          # Web のログイン URL（一度開くと、HttpOnly／SameSite=Strict の cookie になります）
devhub server token regenerate   # 新しい token にします。古いものと cookie はすぐに無効になります
devhub server token off
devhub server proxy-admin off    # プロキシのドメイン上の /devhub/ は 404 を返します。管理 UI は http://127.0.0.1:4999 だけになります
```

- **agent に設定は不要です**：CLI、MCP（同じ CLI）、SessionStart の hook が自動で `admin.token` を読み（`DEVHUB_TOKEN_FILE` でパスを指定可能）、`X-Devhub-Token` を送ります。token がないときは、エラーメッセージが取得方法を説明します。自分で curl を呼ぶときは `X-Devhub: 1` と `X-Devhub-Token` を送ってください。
- `server token on／off／regenerate` と `proxy-admin` は設定ファイルを直接編集し、サーバーはリクエストのたびに読み直すので、すぐに反映されます。UI では token を有効にできません（自分で自分を締め出すことになるため）が、設定パネルで `proxy-admin` を切り替えられます。
- 詳細とトレードオフは [development.md](development.md#管理-api-token任意)を参照してください。

## AI 提案

既定はオフです。所有者が有効にすると、devhub はローカルの agent CLI（Claude Code、Codex、Antigravity）に設定の質問を投げ、説明とサービス／スタックの変更案を返します。**提案だけで、書き込みはしません。**

```sh
devhub ai status                                  # 有効か、使用する agent、devhub を起動した agent、検出した CLI とバージョン、同意状況
devhub ai enable [--agent claude|codex|antigravity] --yes   # 同意事項を表示し、同意後に有効化。未同意の agent に切り替えるときも再度同意
devhub ai disable                                 # オフ（同意は保持）
devhub ai revoke [--agent …]                      # 同意を取り消す。使用中の agent を取り消すと機能もオフ
devhub ai ask "このプロジェクトを devhub に追加するには？" --here --yes   # --service／--stack／--proxy で範囲指定も可
devhub ai ask "ではポートは何にすればいい？" --history turns.json --yes   # 追加の質問：前のやり取り [{"question","answer"}]（- は stdin）
```

- **同意**：同意事項には、このコンピューターで agent CLI を実行すること、プロジェクトディレクトリとシステム情報を読む可能性、その agent の利用枠を消費すること、送信するデータが書かれています。同意は設定ファイルの `server.ai` に保存され、取り消せます。内容に実質的な変更があれば再同意が必要です。
- **API でも拒否**：オフ、またはその agent に未同意なら `POST /api/ai/ask` は常に 403（`aiDisabled`／`aiNotConsented`）を返します。UI を隠すだけではありません。送信には `confirm: true` も必要です。
- **送信する内容**：質問、マスク済みのサービスとスタックの設定（**env の値は一切送らない**。秘密らしい名前のフィールドと URL 内の認証情報はマスク）、関連プロジェクトのパスと `service suggest` の候補、agent が読み取り専用 MCP で取得したサービスの状態とログの末尾（ログ内のよくある書き方の秘密はマスク）。
- **agent の制限**：Claude Code は `--print --permission-mode dontAsk`、Read／Grep／Glob のみ許可し Bash と書き込み系ツールを禁止。Codex は `exec --sandbox read-only`。作業ディレクトリは関連プロジェクトだけ（`--here`／`--worktree` は既知の worktree であること）で、なければ空の一時ディレクトリです。CLI が古く必要なオプションがない場合は不足分を示して更新を求め、未インストールや未ログインもそのように伝えます。
- **MCP は devhub の読み取り専用ツールだけ**：agent には `devhub mcp --read-only`（同じ devhub に接続）だけを渡し、ほかの MCP はすべて無効にします。サービスの状態、port の占有、ログの末尾、マスク済みの設定、worktree と repo の一覧を確認できますが、起動・停止や設定の変更はできません。Claude Code は `--strict-mcp-config --mcp-config`、Codex は `--ignore-user-config`（`config.toml` を読まないため、モデルと provider は Codex の既定値）に加えて plugins と apps を無効にします。Antigravity は `--gemini_dir` で一時ディレクトリを指定し、その `mcp_config.json` には読み取り専用の devhub だけを置くため、ユーザーの MCP、plugin（完全版の devhub を含む）、hook は読み込まれません。ログイン状態はシステムのキーチェーンをそのまま使い、認証情報はコピーしません。`--mode plan --sandbox` で実行し、`--settings` で読み取り専用 devhub の tool だけを許可するので、ファイルの書き込みとコマンドの実行は拒否されます。`--gemini_dir` は `agy --help` に載っていないため、検出時に一時設定で `agy mcp list` を実際に実行し、一時設定の MCP だけが表示されたときに使用可能とし、そうでなければ「MCP を分離できません」と表示して使用を拒否します（`aiNoMcpIsolation`）。
- **制限**：同時に 1 件、10 分あたり最大 10 回、1 回のタイムアウトは 5 分。キャンセル可能（CLI は Ctrl-C）。管理 API は既定で token 不要なので、AI 提案を有効にするときは `devhub server token on` を推奨します。
- **会話モード**：UI のチャットパネルと `ask --history`（MCP の `history` パラメーター）は前のやり取りも一緒に送ります。サーバーは最後の 6 往復、回答ごとに 2000 文字、合計約 8000 文字までを古い順に削って残し、URL 内の認証情報と秘密らしい名前の `NAME=値` をマスクします。会話そのものはブラウザの localStorage に保存され（サーバーには置かない）、CLI／MCP は呼び出し側が保持します。サービスについての質問には現在の状態（状態、ヘルスチェックのエラー、占有しているプロセスの pid と名前。ログは添えず、必要なら agent が読み取り専用 MCP で確認）も添えます。
- **適用**：UI は各提案を差分で表示し、チェックして「適用」を押し、もう一度確認して初めて既存の API（`POST`／`PUT /api/services`、`/api/stacks`）で書き込み、完全に検証します。CLI と MCP は提案を返すだけで、agent がユーザーの同意を得てから `service add／update`、`stack create／update` で適用します。
- 監査には `ai.settings`、`ai.ask`（agent、範囲、結果。質問の内容は記録しない）が残ります。


## 監査

状態を変えるすべての操作（起動、停止、再起動、引き継ぎ、再ビルド、スタックとサービスの作成／編集／削除、プロキシの設定、更新、claim の作成／延長／解放／期限切れ／上書き）は、設定ファイルの隣の `audit.jsonl`（JSON Lines、600）に追記されます：時刻、実行者（`ui`／`agent:<名前>`／`mcp:<クライアント名>`）、ソース、アクション、対象、worktree、パラメーターの概要、結果と理由、所要時間。token は記録されず、env の値も記録されません（サービスの設定は、どのフィールドが変わったかだけが記録されます）。読み取り専用の問い合わせは記録されません。ファイルは 5000 件または 30 日でローテーションし、`audit.1.jsonl` を 1 つ残します。

CLI：`devhub audit [--actor ui|agent|mcp|agent:名前] [--service <key>] [--since <ISO>] [--limit N]`。API：`GET /api/audit?limit&actor&target&since`。UI のアクティビティログパネルは [usage.md](usage.md#アクティビティログ)を参照してください。

## MCP サーバー

`devhub mcp` は stdio の MCP サーバーです。CLI の操作をカテゴリごとに 17 個のツールにまとめ、それぞれが `action` パラメーターでサブ操作を選びます。MCP に対応したクライアントが直接呼び出せます。各 action は CLI の引数を組み立てて、同じ `src/cli/cli.mjs` の `main` を呼ぶだけ（`--json`）なので、動作、終了コード、claim のルールは CLI とまったく同じで、別のロジックはありません。CLI と MCP の項目ごとの対応は [cli-parity.md](cli-parity.md)を参照してください（テストで強制されます）。

| ツール | アクション | 対応する CLI | 備考 |
|---|---|---|---|
| `devhub_ops` | `start`、`restart`、`stop`、`rebuild` | `start`、`restart`、`stop`、`rebuild` | `services`、`here`、`worktree`、`wait`、`timeout`、`switch`、`keepExisting`、`takeover`、`rebuild`、`force` |
| `devhub_observe` | `status`、`logs`、`env`、`worktrees`、`audit` | 同名 | 読み取り専用。`logs` は `since` でポーリング（`--follow` はありません） |
| `devhub_claim` | `claim`、`renew`、`release`、`list` | `claim`、`claim renew`、`release`、`claims` | `action` を省略すると `claim`。`claim` には `reason`（claim の理由）が必須。`release` の `override` には `confirm` が必要。`claim` の `waitClaim` は他者の claim を待ちます（上限 5 分） |
| `devhub_worktree_init` | `show`、`suggest`、`set`、`apply` | `worktree-init …` | `repo`、`service`、`all`、`here`/`worktree`、`set`、`json`、`remove`、`overwrite`、`initForce`。`suggest` に `all` を付けるとすべてのプロジェクトを一度に見られ、`service` を付けると 1 つのサービスだけを提案します。`set` に `all` を付けると複数のプロジェクトを一度に書き込みます（プロジェクト単位。サービス単位は `devhub_service update` を使います） |
| `devhub_project` | `list`、`start`、`restart`、`stop` | `project …` | `name` はプロジェクトまたは repo |
| `devhub_repo` | `list`、`add`、`remove` | `repo …` | `add` は `path`（既定は cwd）と `name`。`list` の `current` が null か `saved: false` なら、追加するかを先にユーザーに確認 |
| `devhub_stack` | `list`、`show`、`create`、`update`、`rename`、`delete`、`start`、`restart`、`stop` | `stack …` | `members`、`fromRunning`、`json`。`delete` には `confirm` が必要 |
| `devhub_service` | `list`、`show`、`add`、`update`、`delete`、`select`、`suggest`、`restart-at`、`containers`、`import-container` | `service …` | `set`、`json`。`restart-at` は `service`、`op`（`list`／`add`／`remove`／`set`／`clear`）、`times`（1 つ以上の HH:MM）を取ります。`show` は常にマスクされます。`delete` には `confirm` が必要 |
| `devhub_proxy` | `status`、`rebind`、`renew`、`logs` | `proxy …` | `renew` には `confirm` が必要 |
| `devhub_tls` | `show`、`test`、`apply` | `tls …` | DNS token は扱いません（ユーザーが UI で入力。`show` とエラーメッセージが場所を案内）。`apply` には `confirm` が必要 |
| `devhub_ca` | `path`、`trust` | `ca …` | 読み取り専用で、コマンドを表示するだけ |
| `devhub_machine` | `status`、`start`、`stop` | `machine …` | `stop` には `confirm` が必要 |
| `devhub_server` | `status`、`start`、`stop`、`restart`、`autostart`、`restore`、`proxy-admin` | `server …` | `restart` には `confirm` が必要。管理 API の `token` は含まれません（CLI 専用で、DNS token とは無関係） |
| `devhub_config` | `path`、`export` | `config …` | 読み取り専用 |
| `devhub_plugin` | `check`、`list`、`install`、`update`、`autoupdate` | `plugin …` | `install`、`update` は `confirm` が必要。`autoupdate on／off` はユーザーが明示したときだけ |
| `devhub_ai` | `status`、`enable`、`disable`、`revoke`、`ask` | `ai …` | `status` 以外は有効化と同意が必要。`enable`、`ask` は `confirm` が必要 |

- パラメーターは各ツールの `inputSchema` にあり、ツールの説明にはすべての action のパラメーターと必須のものが一覧されています。その action に当てはまらないパラメーターは拒否されます。サービスの書き方は CLI と同じです（key、port、プロキシパス、表示名）。`here` は MCP サーバーの cwd（または `cwd` パラメーター）から worktree を見つけます。Claude Code が stdio サーバーを起動するとき、cwd はプロジェクトのディレクトリです。ほかのクライアントがそうでない場合は `cwd` を渡してください。
- **ユーザーの同意が必要な操作**（サービスとスタックの削除、`proxy renew`、`tls apply`、`machine stop`、`release` の `override`、`switch`、`server restart`）：CLI の `--yes` は MCP では必須の `confirm: true` になります。ないときは CLI は呼ばれず、結果は `isError`（`needsConfirm: true`、`exitCode: 8`）になります。**ユーザーに説明して明示的な同意を得てから渡してください**。自分で付け足してはいけません。
- **意図的に提供しないもの**：token の書き込み（`tls apply` の token はユーザーが UI で入力し、agent を経由しません。`server token` は会話の記録に残さないよう CLI 専用のままです）、`logs --follow`（MCP はストリーミングできないので、`since` でポーリングします）、`service show --reveal`（MCP は常にマスクします）。理由は [cli-parity.md](cli-parity.md#除外と意図的な違い)にあります。
- **読み取り専用モード**：`devhub mcp --read-only` は読み取り用の tool と action だけを一覧に出し、受け付けます（`devhub_observe` の `status`／`logs`／`worktrees`、`devhub_service` の `list`／`show`／`suggest`、`devhub_stack` の `list`／`show`、`devhub_project`／`devhub_repo`／`devhub_claim` の `list`、`devhub_proxy`／`devhub_server` の `status`、`devhub_tls`／`devhub_worktree_init` の `show`）。ほかの action、旧 tool 名、`devhub_ai` は tools/list にも schema にも出ず、呼び出しはすべて拒否します。`devhub_observe env`、`devhub_config export`、`devhub_observe audit` は秘密でない env の値や操作のパラメーターが出るため提供しません。`logs` の内容はよくある書き方の秘密を先にマスクします。内部では CLI に `DEVHUB_READ_ONLY=1` も渡し、GET だけを送ります。AI 提案が agent に渡すのはこのモードで、通常の `devhub mcp` は変わりません。
- アノテーション：`devhub_observe`、`devhub_ca`、`devhub_config` には `readOnlyHint` が付き、停止、削除、上書きなどの操作を含むツールには `destructiveHint` が付きます。
- 結果：`structuredContent` は CLI の `--json` の出力に `exitCode` を加えたものです。CLI が 0 以外で終了すると `isError` が `true` になり、内容には `error`、`conflicts`、`claims`（exit 5 のときは奪わず、ユーザーに報告）、`logTail` も含まれます。不正なパラメーターも、プロトコルエラーではなく `isError` を返します。
- 実行者は `mcp:<クライアント名>`（initialize の `clientInfo.name` から取得）で、監査ログと UI には「mcp：名前」と表示されます。
- **後方互換**：古い 9 個のツール名とパラメーターは引き続き動作します（`devhub_status`、`devhub_env`、`devhub_logs`、`devhub_restart`、`devhub_start`、`devhub_stop`、`devhub_claim`、`devhub_release`、`devhub_claims`）が、`tools/list` にはもう載りません（`devhub_claim` はグループ化されたツールのままで、`action` を省略すると以前と同じ動作です）。唯一の厳格化：`switch` で worktree を変えるには、`confirm: true` が必要になりました（もともと先に同意を得るべき操作でした）。
- 1 回のツール呼び出しは 40 分が上限です（CLI には内部に独自の `timeout` があります）。devhub が動いていないときは exit 4 を返します。

**登録**

- Claude Code：plugin の `.mcp.json` が自動で登録します（`node "${CLAUDE_PLUGIN_ROOT}/bin/devhub.mjs" mcp`）。plugin をインストールすればあり、`/mcp` で確認できます。
- Codex（0.147.0 あたりから）：plugin のルートの `mcp.json` が自動で登録します（`${PLUGIN_ROOT}`。ルートの `plugin.json` と組み合わせ）。手動が必要なのは古いバージョンだけです：`codex mcp add devhub -- node <plugin ディレクトリ>/bin/devhub.mjs mcp`。
- Antigravity：plugin の `mcp_config.json` が自動で登録します（`${PLUGIN_ROOT}`）。ツール名には plugin のプレフィックスが付きます。`agy plugin list` で確認できます。
- Codex と Antigravity は stdio サーバーを plugin のディレクトリを cwd として起動します。`here` を使うときは `cwd` パラメーターを渡してください。
- そのほかのクライアント：その MCP 設定に、コマンド `node`、引数 `["<plugin または clone のディレクトリ>/bin/devhub.mjs", "mcp"]` を追加します。
- plugin がない場合：clone して `npm link` し、コマンドに `devhub`、引数に `["mcp"]` を使います。

**実装上のトレードオフ**：サーバーは MCP の stdio プロトコル（initialize、ping、tools/list、tools/call。約 200 行）を自前で実装し、公式の `@modelcontextprotocol/sdk` を実行時の依存パッケージにはしていません。それは express、hono、zod など数十のパッケージを引き込み、git からインストールした plugin では `npm install` が実行されないため、CLI と plugin は依存パッケージなしでそのまま実行できる状態を保つ必要があるからです。公式 SDK は devDependency としてだけ挙げられ、`test/mcp.test.mjs` がそのクライアントを使ってグループ化されたすべてのツールを実際に呼び出し、プロトコルの互換性を確認します。

## skill と MCP を併用する理由

skill と CLI の組み合わせは、シェルを実行できるすべての agent で機能します。MCP はスキーマ付きの構造化されたツール呼び出しを提供し、いまでは CLI と同じ機能をカバーしています（除外項目は上を参照）。どちらも同じ CLI のロジックを通ります。

- **MCP があるクライアントでは MCP を優先**してください（パラメーターにスキーマがあり、エラーや同意が必要な操作に構造化されたレスポンスがあります）。CLI は代替として使います：クライアントに MCP がない、MCP が接続されていない、または MCP が意図的に省いていること（`logs --follow`、`--reveal`）をしたいとき。
- **同じ agent で MCP と CLI を混ぜないでください**：両者の実行者は異なり（MCP は `mcp:<client>`、CLI は `agent`。名前を指定しないと `agent:claude-code`、`agent:codex` などと自動で表示されますが、セッションは引き続き `agent` から導かれます）、claim のセッションは実行者と worktree から導かれるので、MCP で claim したサービスを同じ agent が CLI で操作するとブロックされます（exit 5）。逆も同様です。どうしても混ぜるときは、MCP サーバーの環境と CLI の両方に同じ `DEVHUB_SESSION` を設定してください。
