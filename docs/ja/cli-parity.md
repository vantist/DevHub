---
title: "CLI と UI の機能対応"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../cli-parity.md)｜[English](../en/cli-parity.md)

# CLI と UI の機能対応

UI と管理 API のすべての機能は `devhub` CLI から操作できるので、agent が devhub 自身を管理できます。この表が唯一の正（single source of truth）です。`test/cli-parity.test.mjs` が `src/server/main.mjs` の API ルートを解析し、すべてのルートが、ステータス「対応済み」（CLI コマンドが実際に存在し、CLI のソースが実際にそのルートを呼んでいること）か「対象外：理由」でここに載っている必要があります。この表と CLI を更新せずに API を追加すると、テストが失敗します。

「MCP」列は `devhub mcp` との対応です（[agent での使い方](agents.md#mcp-サーバー)を参照）：`tool action`、または「対象外：理由」。テストは `src/cli/mcp.mjs` のツール定義を解析し、セルが存在しないツールやアクションを指している場合、対応する CLI サブコマンドが一致しない場合、CLI コマンドが表にない場合、MCP アクションが表に載っていない場合に失敗します。

コマンドの使い方は [agent での使い方](agents.md)または `devhub <command> --help` を参照してください。

| 機能 | UI での場所 | API | CLI コマンド | MCP | ステータス |
|---|---|---|---|---|---|
| サービスを起動 | サービス行の「起動」 | `POST /api/services/:key/start` | `devhub start <service>` | `devhub_ops start` | 対応済み |
| サービスを再起動 | サービス行の「再起動」 | `POST /api/services/:key/restart` | `devhub restart <service>` | `devhub_ops restart` | 対応済み |
| サービスを停止 | サービス行の「停止」 | `POST /api/services/:key/stop` | `devhub stop <service>` | `devhub_ops stop` | 対応済み |
| 強制停止 | 停止中のサービス行の「強制停止」 | `POST /api/services/:key/forcestop` | `devhub stop <service> --force` | `devhub_ops stop` | 対応済み |
| 使用中の port を引き継ぐ | サービス行の「引き継ぎ」 | `POST /api/services/:key/takeover` | `devhub start <service> --takeover` | `devhub_ops start` | 対応済み |
| 再ビルド（prestart。コンテナはイメージを再ビルド） | サービス行の「再ビルド」 | `POST /api/services/:key/rebuild` | `devhub rebuild <service>` | `devhub_ops rebuild` | 対応済み |
| worktree を選ぶ（起動／停止なし） | サービス行、プロジェクト行、スタックカードの worktree 切り替えメニュー | `POST /api/services/:key/select` | `devhub service select <service> --worktree <path>` | `devhub_service select` | 対応済み |
| 定時再起動の時刻（追加、削除、置き換え、クリア。読み取りは `service list`／`status` または `service restart-at <service>`） | サービスエディターの「定時再起動」セクション | `PUT /api/services/:key/restart-at` | `devhub service restart-at <service> [list\|add\|remove\|set\|clear] [HH:MM ...]` | `devhub_service restart-at` | 対応済み |
| サービス一覧 | サービスマトリクス | `GET /api/state` | `devhub service list` | `devhub_service list` | 対応済み |
| サービスの完全な設定を表示 | サービスエディター | `GET /api/state` | `devhub service show <service>` | `devhub_service show` (always masked; no `--reveal`) | 対応済み |
| 環境スナップショット（cwd、環境変数、envFile、ツールのバージョン、準備完了の確認） | サービスエディターの「環境スナップショット」 | `GET /api/services/:key/env` | `devhub env <service>` | `devhub_observe env` | 対応済み |
| サービスを追加 | サービスエディターの「追加」 | `POST /api/services` | `devhub service add` | `devhub_service add` | 対応済み |
| サービスを編集 | サービスエディターの「保存」 | `PUT /api/services/:key` | `devhub service update <service>` | `devhub_service update` | 対応済み |
| サービスを削除 | サービスエディターの「削除」 | `DELETE /api/services/:key` | `devhub service delete <service> --yes` | `devhub_service delete` (needs confirm) | 対応済み |
| エンジン上のコンテナを一覧 | エディターの「既存のコンテナからインポート」 | `GET /api/containers` | `devhub service containers` | `devhub_service containers` | 対応済み |
| 既存のコンテナをサービスとしてインポート | エディターの「既存のコンテナからインポート」 | `GET /api/containers`<br>`POST /api/services` | `devhub service import-container <container name>` | `devhub_service import-container` | 対応済み |
| worktree の初期化：設定、サービスごとの上書き、マージした有効な設定、worktree ごとの記録を表示 | ヘッダーの「worktree の初期化」 | `GET /api/worktree-init` | `devhub worktree-init show` | `devhub_worktree_init show` | 対応済み |
| worktree の初期化：自動提案（サービスから。1 つまたはすべてのプロジェクト、パスのみ。単一サービスの提案は `serviceProposals`、プロジェクト単位の `proposal` には共有の項目だけ） | ヘッダーの「worktree の初期化」、提案を入力 | `GET /api/worktree-init?suggest=1` | `devhub worktree-init suggest` | `devhub_worktree_init suggest` | 対応済み |
| worktree の初期化：プロジェクト単位の設定（`copy`、`deps`、`run`）を書き込む／削除（1 つまたは複数のプロジェクトを一度に） | ヘッダーの「worktree の初期化」、保存 | `PUT /api/worktree-init` (optional `services` writes the service level in the same call; the CLI uses `service update` for that) | `devhub worktree-init set` | `devhub_worktree_init set` | 対応済み |
| worktree の初期化：単一サービスの提案（その cwd と envFile だけ。未保存の値も可） | サービスエディターの「worktree の初期化」、提案を入力 | `GET /api/worktree-init/suggest?service=<key>` (or `repo` + `cwd` + `envFile`) | `devhub worktree-init suggest --service <service>` | `devhub_worktree_init suggest` (`service`) | 対応済み |
| worktree の初期化：サービス単位の設定（`worktreeInit`：`copy`、`deps`、`run`）を書き込む | サービスエディターの「worktree の初期化」、保存 | `PUT /api/services/:key` | `devhub service update <service> --set 'worktreeInit={...}'` | `devhub_service update` | 対応済み |
| worktree の初期化：指定した worktree でやり直す（手動） | （UI はまだありません） | `POST /api/worktree-init/:repo/apply` | `devhub worktree-init apply` | `devhub_worktree_init apply` | 対応済み |
| プロジェクト行：すべて起動／再起動 | プロジェクト行の「すべて起動」と「すべて再起動」 | `POST /api/groups/:name/start` | `devhub project start <project>`<br>`devhub project restart <project>` | `devhub_project start`<br>`devhub_project restart` | 対応済み |
| プロジェクト行：すべて停止 | プロジェクト行の「すべて停止」 | `POST /api/groups/:name/stop` | `devhub project stop <project>` | `devhub_project stop` | 対応済み |
| プロジェクト一覧 | プロジェクト行 | `GET /api/state` | `devhub project list` | `devhub_project list` | 対応済み |
| repo リスト（ソース、メイン checkout、現在のディレクトリの repo が保存済みか） | ヘッダーの「その他」→「repo リスト」 | `GET /api/repos` | `devhub repo list` | `devhub_repo list` | 対応済み |
| repo をリストに保存（設定の `repos`、メイン checkout を保存） | 「repo リスト」の「リストに保存」と「追加」 | `POST /api/repos` | `devhub repo add [パス] [--name <名前>]` | `devhub_repo add` | 対応済み |
| リストから repo を削除 | 「repo リスト」の「削除」 | `DELETE /api/repos/:name` | `devhub repo remove <名前>` | `devhub_repo remove` | 対応済み |
| 競合時に既存を保つか切り替えるか | プロジェクト行とスタックカードの競合パネル | `POST /api/groups/:name/start`<br>`POST /api/stacks/:name/start` | `devhub project start <project> --keep-existing`<br>`devhub stack start <name> --switch` | `devhub_project start`<br>`devhub_stack start` | 対応済み |
| スタックの一覧と状態 | スタックカード | `GET /api/state` | `devhub stack list`<br>`devhub stack show <name>` | `devhub_stack list`<br>`devhub_stack show` | 対応済み |
| スタック：起動／再起動 | スタックカードの「起動」と「再起動」 | `POST /api/stacks/:name/start` | `devhub stack start <name>`<br>`devhub stack restart <name>` | `devhub_stack start`<br>`devhub_stack restart` | 対応済み |
| スタック：停止 | スタックカードの「停止」 | `POST /api/stacks/:name/stop` | `devhub stack stop <name>` | `devhub_stack stop` | 対応済み |
| スタックを作成（メンバーを指定） | スタックエディター | `POST /api/stacks` | `devhub stack create <name> --members a,b` | `devhub_stack create` | 対応済み |
| 実行中のサービスからスタックを作成 | スタックバーの「スタックとして保存」 | `POST /api/stacks` | `devhub stack create <name> --from-running` | `devhub_stack create` | 対応済み |
| スタックのメンバーと順序を変更 | スタックエディター | `PUT /api/stacks/:name` | `devhub stack update <name> --members a,b` | `devhub_stack update` | 対応済み |
| スタックの名前を変更 | スタックエディター | `PUT /api/stacks/:name` | `devhub stack rename <old name> <new name>` | `devhub_stack rename` | 対応済み |
| スタックを削除 | スタックカードの「削除」 | `DELETE /api/stacks/:name` | `devhub stack delete <name> --yes` | `devhub_stack delete` (needs confirm) | 対応済み |
| サービスの状態の概要 | サービスマトリクス | `GET /api/state` | `devhub status` | `devhub_observe status` | 対応済み |
| worktree の一覧と即時の更新 | ヘッダーの「worktree を更新」 | `GET /api/state` | `devhub worktrees --refresh` | `devhub_observe worktrees` | 対応済み |
| 1 つの repo の各 worktree の未コミット変更と最終コミット時刻 | サービス表とスタックカードの worktree 切り替えメニュー | `GET /api/worktree-details?repo=<名前>` | `devhub worktrees --repo <名前> --details` | `devhub_observe worktrees`（`details`） | 対応済み |
| サービスのログ（tail） | サービス行の「ログ」 | `GET /api/logs/:key/text` | `devhub logs <service> --tail N` | `devhub_observe logs` | 対応済み |
| サービスのログ（follow） | ログドロワー | `GET /api/logs/:key` | `devhub logs <service> --follow` | 対象外：MCP はストリーミングできません。`since` パラメーターを付けて `devhub_observe logs` をポーリングしてください | 対応済み |
| ログ表示をクリア | ログドロワーの「クリア」 | — | — | — | UI のみ：画面上のテキストを消すだけでログファイルには触れないため、CLI に対応するものはありません |
| プロキシのログ（tail） | ヘッダーの Proxy →「ログ」 | `GET /api/proxy/logs/text` | `devhub proxy logs` | `devhub_proxy logs` | 対応済み |
| プロキシのログ（follow） | ヘッダーの Proxy →「ログ」 | `GET /api/proxy/logs` | `devhub proxy logs --follow` | 対象外：MCP はストリーミングできません。`since` パラメーターを付けて `devhub_proxy logs` をポーリングしてください | 対応済み |
| 監査ログの検索と絞り込み | ヘッダーの「アクティビティログ」 | `GET /api/audit` | `devhub audit` | `devhub_observe audit` | 対応済み |
| サービスを claim する | （claim できるのは agent だけ） | `POST /api/claims` | `devhub claim <service>` | `devhub_claim claim` | 対応済み |
| claim の理由 | サービス行の🔖の次の行、ブロック時の確認ダイアログ | `POST /api/claims` の `reason`（必須） | `devhub claim <service> --reason <テキスト>` | `devhub_claim claim` の `reason`（必須） | 対応済み |
| claim を延長 | （agent のみ） | `POST /api/claims/:key/renew` | `devhub claim renew <service>` | `devhub_claim renew` | 対応済み |
| 自分の claim を解放 | サービス行またはスタックカードのサービスチップの 🔖 | `POST /api/claims/:key/release` | `devhub release <service>` | `devhub_claim release` | 対応済み |
| claim の一覧 | サービス行の 🔖 | `GET /api/claims` | `devhub claims` | `devhub_claim list` | 対応済み |
| 他者の claim を待つ | （agent のみ。UI には「このサービスは claim されています」と表示） | `POST /api/claims` (the CLI re-sends by polling; no server change) | `devhub claim <service> --wait-claim 5m` | `devhub_claim claim` (`waitClaim`, max 5 minutes) | 対応済み |
| 他者の claim を手動で解放 | サービス行またはスタックカードのサービスチップの 🔖（2 回クリック） | `POST /api/claims/:key/release` | `devhub release <service> --override --yes` | `devhub_claim release` (`override`, needs confirm) | 対応済み |
| worktree をロック | worktree 横の錠前、ヘッダーの「ワークスペースのロック」 | `POST /api/locks` | `devhub lock <パス> --reason <テキスト>` | `devhub_lock lock` | 対応済み |
| worktree のロック解除（他者のロックは上書き指定） | ヘッダーの「ワークスペースのロック」（2 回クリック） | `POST /api/locks/release` | `devhub unlock <パス> [--override]` | `devhub_lock unlock` | 対応済み |
| ロック中の worktree と固定パスの警告 | ヘッダーの「ワークスペースのロック」 | `GET /api/locks` | `devhub locks` | `devhub_lock list` | 対応済み |
| 設定パネルのパスを選ぶ（env ファイル、独自の証明書ファイル、証明書ディレクトリ） | 設定パネルの env ファイル、証明書ファイル、鍵ファイル、証明書ディレクトリの各フィールドの横の「選択…」 | `POST /api/tls/pick-file` | — | — | 対象外：devhub サーバーが動いているコンピューターでネイティブのファイルダイアログを開くもので、そのコンピューターの前にいる人にしか意味がありません。agent と CLI は `devhub tls apply --set cfEnvFile=…`（または `duckdnsEnvFile=…`）を使い、`devhub tls show` が現在のパスを表示します |
| プロジェクト内のパスを選ぶ（フォルダーまたはファイル） | サービスエディター（作業ディレクトリ、envFile、copy、prestart ステップ、compose ファイル、ビルドコンテキスト）と worktree 初期化ページ（copy、deps ディレクトリ）の各フィールドの横の「選択…」 | `POST /api/pick-path` | — | — | 対象外：devhub サーバーが動いているコンピューターでネイティブのダイアログを開くもので、そのコンピューターの前にいる人にしか意味がありません。プロジェクトで選択中の worktree（またはメイン checkout）のルートから始まり、プロジェクトの外は拒否し、結果を各フィールドが期待する相対パスに変換します。agent と CLI は `devhub service update --set cwd=…`、`devhub worktree-init set` などでパスを直接書きます |
| token ファイル、証明書ファイル、証明書ディレクトリをファイルマネージャーで表示 | 設定パネルの token ラベル、独自の証明書ファイル、証明書ディレクトリのパスリンク | `POST /api/tls/reveal` | — | — | 対象外：ユーザーのデスクトップで Finder／エクスプローラーを開くのは UI からだけ役に立ちます。agent は `devhub tls show` からパスを取得できます |
| claim を上書きして続行 | claim されているときの確認ダイアログ | — (the `overrideClaim` flag of start／restart／stop) | — | — | 対象外：`overrideClaim` は UI（実行者が ui）だけが使えます。agent は常に拒否されます。これはテストで固定された意図的なセキュリティルールです。ほかの人が claim したサービスを操作するには、agent は `release --override --yes` で先に解放してから操作し、監査記録を残します |
| プロキシの状態 | ヘッダーの Proxy ピル | `GET /api/state` | `devhub proxy status` | `devhub_proxy status` | 対応済み |
| 443／80 を再バインド | Proxy →「再バインド」 | `POST /api/proxy/rebind` | `devhub proxy rebind` | `devhub_proxy rebind` | 対応済み |
| 証明書の更新 | 証明書 →「更新」 | `POST /api/proxy/renew` | `devhub proxy renew --yes` | `devhub_proxy renew` (needs confirm) | 対応済み |
| プロキシと証明書の設定を表示 | 設定パネル | `GET /api/tls` | `devhub tls show` | `devhub_tls show` | 対応済み |
| 接続をテスト | 設定パネルの「接続テスト」（「A レコードを今すぐ設定」を含む） | `POST /api/tls/test` | `devhub tls test` (`--set-ip --yes` = "Set A record now") | `devhub_tls test` (`setIp` + `confirm`) | 対応済み |
| 設定を適用、token を書き込む／クリア | 設定パネルの「適用」と「token をクリア」 | `POST /api/tls/apply` | `devhub tls apply --yes` | `devhub_tls apply` (needs confirm; no token, the user enters it in the UI) | 対応済み |
| ローカルのルート CA のパスと信頼の手順を表示 | 設定パネル（証明書のモードがローカル CA のとき） | `GET /api/ca` | `devhub ca path`, `devhub ca trust` | `devhub_ca path`<br>`devhub_ca trust` | 対応済み |
| Podman machine の状態 | ヘッダーの Machine ピル | `GET /api/state` | `devhub machine status` | `devhub_machine status` | 対応済み |
| Podman machine を起動 | Machine →「起動」 | `POST /api/machine/start` | `devhub machine start` | `devhub_machine start` | 対応済み |
| Podman machine を停止 | Machine →「停止」 | `POST /api/machine/stop` | `devhub machine stop --yes` | `devhub_machine stop` (needs confirm) | 対応済み |
| devhub サーバーの情報 | （なし。CLI がインスタンスを識別するため） | `GET /api/server` | `devhub server status` | `devhub_server status` | 対応済み |
| 新バージョンの確認状態、新着情報、即時の確認 | ヘッダーのバージョンタグ、「新バージョン」ピル（各バージョンの変更点付き）、「その他 → 更新を確認」 | `GET /api/update`, `POST /api/update/check` | `devhub plugin check` | `devhub_plugin check` | 対象外：CLI は同じ `refreshCheck` を直接呼び（キャッシュファイルを共有）、サーバーが動いている必要がありません。API はページがバックグラウンド確認の結果を読むためだけのものです |
| プロキシのドメインでの管理 UI の入口のスイッチ | 設定パネルの「プロキシのドメイン（/devhub/）経由での管理 UI の表示を許可」 | `POST /api/server/settings` | `devhub server proxy-admin on` | `devhub_server autostart` | 対象外：CLI は設定の `server.adminViaProxy` を直接書くので（UI と同じフィールド）、サーバーが動いていなくても機能し、この API は経由しません |
| 各 agent にインストールされた devhub plugin を一覧 | 新バージョンピルとバージョンタグのポップオーバーの「インストール済みの plugin」 | `GET /api/plugins` | `devhub plugin list` | `devhub_plugin list` | 対応済み |
| plugin を代わりに更新して再起動 | 新バージョンピルの「更新して再起動」（先に確認し、続いて進捗と出力の概要） | `POST /api/plugins/update` | `devhub plugin update --yes` (`--all` updates every outdated one) | `devhub_plugin update` (needs confirm) | 対応済み |
| 自動起動のスイッチ | 設定パネルの「devhub を自動起動」 | `POST /api/server/autostart` | `devhub server autostart on` | `devhub_server proxy-admin` | 対象外：CLI は設定の `server.autoStart` を直接書くので（UI と同じフィールド）、サーバーが動いていなくても機能し、この API は経由しません |
| devhub サーバーを起動・停止 | （なし。UI 自体がサーバーに依存するため） | — | `devhub server start`<br>`devhub server stop` | `devhub_server start`<br>`devhub_server stop` | CLI のみ：管理 API を経由せず、サーバーが動いていなくても機能します |
| devhub サーバーを再起動 | ヘッダーの「サーバー再起動が必要」ピル →「devhub サーバーを今すぐ再起動」 | `POST /api/server/restart` | `devhub server restart` | `devhub_server restart` (needs confirm) | 対象外：CLI はサーバーをローカルで停止・起動し、動いていなくても機能するので、この API は経由しません。API は UI 専用で、サーバーが独立したプロセスを起動して同じ `devhub server restart` を実行します |
| AI 提案：状態、検出した agent CLI と同意 | 設定パネル「AI 提案」 | `GET /api/ai` | `devhub ai status` | `devhub_ai status` | 対応済み |
| AI 提案：オン／オフ、agent の切り替え、同意と取り消し | 設定パネル「AI 提案」（有効化や未同意の agent への切り替え時に同意事項を表示） | `POST /api/ai/settings` | `devhub ai enable`<br>`devhub ai disable`<br>`devhub ai revoke` | `devhub_ai enable`（confirm 必須）<br>`devhub_ai disable`<br>`devhub_ai revoke` | 対応済み |
| AI 提案：質問とキャンセル | 右下の ✦ チャットパネル（続けて質問可）；サービスの行、スタックカード、サービスエディタ、スタックエディタ、設定パネルの横の ✦ | `POST /api/ai/ask`、`POST /api/ai/cancel` | `devhub ai ask --yes`（`--history` で続けて質問；Ctrl-C でキャンセル） | `devhub_ai ask`（confirm 必須；`history` で続けて質問） | 対応済み |
| Claude Code の plugin の自動更新を表示・設定 | （なし） | — | `devhub plugin autoupdate` | `devhub_plugin autoupdate`（`on`／`off` はユーザーが明示したときだけ） | CLI のみ：ユーザーの Claude Code の `settings.json` を直接編集し、管理 API を経由しません |
| 管理 API の任意の token | （なし。設定パネルはプロキシの入口を切り替えるだけ） | — | `devhub server token` | 対象外：token とログイン URL が出力に現れ、会話の記録に残るため。CLI でのみ操作します | CLI のみ：設定と `admin.token` を直接編集し、管理 API を経由しません |
| 設定ファイルのパス | ページ上部の設定ファイルの通知 | `GET /api/state` | `devhub config path` | `devhub_config path` | 対応済み |
| 現在の設定をエクスポート（秘密情報なし） | （なし） | `GET /api/config` | `devhub config export` | `devhub_config export` | 対応済み |
| プロジェクト行の展開／折りたたみ、ポップオーバー、エディターでのドラッグによる並べ替え、ライト／ダークのテーマ | ページ全体 | — | — | — | UI のみ：サーバーの状態を持たない純粋な表示操作です。スタックのメンバーの順序には `stack update --members` を使います |

## 除外と意図的な違い

- **ログ表示のクリア**と **claim を上書きして続行**：理由は上の表を参照してください。
- DNS token は主にユーザーが UI で入力します。CLI の `--token-stdin` と `--token-file` は、ユーザーが自分のターミナルで実行するための代替手段です（agent がユーザーの代わりに実行することはありません）。コマンドライン引数としては受け付けず、出力もしません。シェルの履歴とプロセス一覧に残らないようにするためです。
- `--yes` が必要な操作：サービスとスタックの削除、証明書の更新、TLS 設定の適用、Podman machine の停止、他者の claim の上書き。非対話モードでは `--yes` がないと常に拒否され（exit 8）、対話型ターミナルでは確認されます。
- **意図的に MCP に含めないもの**：
  - token の書き込み（`tls apply` の `--token-stdin`、`--token-file`、`--clear-token`、および `server token` のすべて）：token とログイン URL は会話の記録に残してはいけません。DNS token はユーザーが UI で入力し、`server token` は CLI のみです。
  - `logs --follow` と `proxy logs --follow`：MCP のツール呼び出しはストリーミングできません。代わりに `since` パラメーターでポーリングしてください（最後の行の時刻を控えて、再度問い合わせます）。
  - `service show --reveal`：MCP は env と秘密の値を常にマスクします（結果は会話の記録に入ります）。現在のルールを維持します。
  - `--file`（ローカルファイルの読み取り）：代わりに `json` パラメーターで JSON オブジェクトを渡してください。`server restart --force-older`（ダウングレード）は CLI のみです。
- MCP での `--yes`：CLI で `--yes` が必要な操作（サービスとスタックの削除、`proxy renew`、`tls apply`、`machine stop`、`release --override`）に加え、`--switch` と `server restart` は、MCP では `confirm: true` が必要です。ない場合、呼び出しは失敗し（`needsConfirm: true`、`exitCode: 8`）、CLI は呼び出されません。呼び出す前にユーザーの明示的な同意を得てください。
