# 更新履歴

正本は繁体字中国語版（[`CHANGELOG.md`](CHANGELOG.md)）で、このファイルはその日本語訳です。各バージョンの見出しにはリリース日が付き、各項目の末尾には対応するコミットへのリンクがあります。

## 0.15.6 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いている agent セッションにも影響しません。**動作の変更**：DuckDNS の「A レコードを 127.0.0.1 に自動設定」が既定でオンになりました（`tls.duckdnsSetIp` を書いていない場合はオン扱い）。設定ファイルに `false` と明記している場合はオフのままです。

- **DuckDNS の A レコードを既定で自動設定**：ローカル開発用ドメインは必ず `127.0.0.1` を指すため、接続テストと証明書の申請時にパブリック DNS の A レコードが `127.0.0.1` でなければ、devhub が設定して反映を待ち（最大約 30 秒）、名前解決を再確認します。duckdns.org で自分で設定する必要はありません。このオプションは設定パネルの詳細設定に移り、既定でチェック済みです。そのサブドメインを別の用途で使う場合のみオフにしてください。 (#39)
- **接続テストがホスト名の名前解決に失敗した原因を判別**：パブリック DNS で A レコードを照会し、「パブリック DNS に A レコードがない」「A レコードが `127.0.0.1` ではない」「パブリック DNS はすでに `127.0.0.1` だがこのコンピューターでは解決できない」を区別します。最後の場合はさらにローカルの DNS に直接問い合わせ、A レコード設定前に照会して古い「レコードなし」の応答がまだキャッシュされている（ネガティブキャッシュ）なら、何分ほどで反映されるかと DNS キャッシュの消去コマンドを案内し、hosts の編集は勧めません。解決できない状態が続き、キャッシュでもない場合（DNS リバインディング保護）に限って hosts ファイルの編集を勧めます（以前は原因を問わず勧めていました）。 (#39)
- **devhub が DNS を更新しない（できなかった）場合は明示**：自動設定をオフにした場合、Cloudflare を使う場合（A レコードは常に自分で管理）、または更新に失敗した場合、テスト結果、設定パネル、証明書申請のログとエラーメッセージに「devhub は DNS レコードを更新しません（できませんでした）」と、自分で行うこと（duckdns.org または Cloudflare の DNS → Records で設定）を表示します。自動設定をオフにしている場合、テスト結果に 1 回だけ設定する「今すぐ A レコードを設定」ボタンが表示されます。CLI では `devhub tls test --set-ip --yes`、MCP では `devhub_tls test` に `setIp` と `confirm` を付けます（外部の DNS を変更するため、ユーザーの同意が必要です）。 (#39)
- **hosts ファイルのパスをプラットフォームごとに表示**：Windows は `C:\Windows\System32\drivers\etc\hosts`（管理者として編集）、macOS・Linux は `/etc/hosts`（sudo が必要）です。設定パネル、CLI、MCP、HTTPS プロキシ・トラブルシューティング・Windows の各ドキュメントで説明が一致し、UI は繁体字中国語・英語・日本語・韓国語に対応します。 (#39)

## 0.15.5 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いている agent セッションにも影響はありません。

- **各 agent のプラグインページに作者とサイトを表示**：Claude Code のプラグインページが「不明な開発者」ではなく作者 vantist を表示し、Codex のプラグインページの「Web サイト」が「取得できません」ではなく https://devhub.vantist.dev にリンクします。Antigravity にも作者・サイト・ソース・ライセンスを追加しました。既存のインストールは、このバージョンに更新すると反映されます。 (#38)
- **更新チェックがリポジトリ欄から取得元を判断**：プラグインのサイトが devhub.vantist.dev を指すようになっても、バージョン確認は引き続き GitHub 上の DevHub リポジトリから新バージョンを取得します。 (#38)

## 0.15.4 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いている agent セッションにも影響しません。

- **Claude デスクトップアプリだけを入れた Windows で、管理画面から devhub サーバーを再起動できない問題を修正**：再起動は PATH に頼らず、実行中の node と plugin の絶対パスを常に使います。PATH に `npm` がない場合は node 同梱の npm を使い、どちらもなければ理由と代替手順を表示します。 (#37)
- **再起動に失敗しても「再起動中」のまま固まらない**：再起動プロセスが失敗またはタイムアウトすると、ロックをすぐ解除し、管理画面に失敗理由（`server.log` から取得）を表示し、監査ログと `server.log` にも記録します。そのまま再試行できます。 (#37)
- **`devhub`・`node`・`claude` コマンドがないマシンでも agent が操作可能に**：起動時のヒント、skill、ドキュメントに、PATH に依存しない絶対パスの書き方と MCP での代替手段を追加し、Windows のドキュメントに「Claude デスクトップアプリだけのマシン」を追加しました。`claude` コマンドがない場合、plugin 更新の通知は Claude アプリの `/plugin` 画面での更新を案内します。 (#37)

## 0.15.3 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。このバージョンに機能の変更はなく、今後のソースディレクトリ整理の準備です。

- **ソースディレクトリ整理の準備（使い方は変わりません）**：サーバー、更新チェック、管理ページは、プログラムファイルがすべてルートにあることを前提にしなくなりました。今後ディレクトリ構成を整理しても、インストール済みのバージョンをスムーズに更新でき、管理ページも動き続けます。 (#36)

## 0.15.2 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。再起動するまでは、実行中の古いサーバーが新しいバージョン見出しの形式を読めないため、新バージョンの通知にある「更新内容」はしばらく空になり、再起動後に戻ります。

- **更新履歴をユーザー向けに書き直し、各項目に出典リンクを追加**：各バージョンの見出しにリリース日が付き、各項目があなたにどう影響するか、何をすべきか（たとえば再起動の要否）を説明し、対応するコミットへのリンクを付けます。まだマージされていない新しい項目は PR にリンクします。 (#33)
- **新バージョンの通知と CLI がリリース日とリンクを表示**：管理 UI の「更新内容」と `devhub plugin check` が各バージョンのリリース日を表示し、更新内容の中のコミットや PR のリンクをクリックして開けます（DevHub リポジトリ内のリンクのみ許可）。公式サイトの更新履歴ページにも日付とコミットへのリンクが表示されます。 (#33)

## 0.15.1 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いているエージェントのセッションにも影響はありません。

- **修正：Windows で外部コマンドのエラーメッセージが文字化けする問題**：Orca が未インストールのとき、ヘッダーの案内が文字化けして表示されていました（繁体字中国語の Windows は Big5 でエラーを返すのに UTF-8 として読まれていました）。orca、git、podman、docker、glab などの外部コマンドの出力が、システムの文字コードで正しく表示されるようになり、サービスのログとコンテナーのログも同様です。macOS と Linux は影響を受けません。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **コマンドが見つからないとき、devhub 独自の多言語の案内を表示**：orca コマンドが見つからないとき、ヘッダーに「orca コマンドが見つかりません。インストールされて PATH に含まれているか確認するか、環境変数 `ORCA_CLI_COMMAND` を設定してください」と（4 言語で）表示し、システムの生のメッセージは表示しません。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))
- **選べる worktree がないとき、空のドロップダウンを表示しない**：worktree の取得元がない、またはそのプロジェクトに worktree がない場合、サービス行、プロジェクト行（「混在」を含む）、スタックエディターは「—」を表示します。worktree があるときの動作は変わりません。 ([`453f2b9`](https://github.com/vantist/DevHub/commit/453f2b9))

## 0.15.0 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いているエージェントのセッションにも影響はありません。

- **修正：設定パネルで DNS トークンを入力して「適用」を押すと、欄が空になりラベルが「未設定」のままになる問題**：env ファイルのパスを空にしていると適用全体が拒否され、トークンが書き込まれていませんでした。パスを空にすると既定のパスを使う動作になり（既定値は欄の下に表示）、書き込み後にトークンを読み戻して確認します。失敗（パスに書き込めない、権限、読み戻せない）した場合はファイルパス付きの明確なエラーを表示し、入力したトークンは再試行しやすいよう残します。成功すると入力欄は空になり（表示は戻しません）、ラベルは「設定済み」に変わり、「トークンを書き込みました」と表示され、パネルはその場に残ります。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **env ファイルのパスを選択可能に**：欄の横に「選択…」が加わり、devhub を実行しているコンピューターでシステムのファイル選択ダイアログが開きます（macOS、Windows、Linux は `zenity`／`kdialog`）。取得するのはパスだけで、ファイルの中身は読みません。デスクトップがない、またはプログラムがない場合は、その旨を表示して手入力に切り替えます。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **保存した場所をファイルマネージャーで表示可能に**：トークンのラベルと証明書ディレクトリのパスがリンクになり、クリックすると Finder／エクスプローラーでそのファイルが表示されます。開けるのは設定内の env ファイルと証明書ディレクトリだけで、任意のパスは受け付けません。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **証明書ディレクトリの表示が実際と一致**：パネルには実際に使われているフルパスを表示します。新しく作成する Windows の設定では、既定で証明書をトークンファイルと同じ `%APPDATA%\devhub` に置きます。**既存の設定は変更されません**（すでに `~/.config/devhub/certs` を使っている Windows ユーザーの証明書の場所は変わりません）。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))
- **DuckDNS 専用の項目を明示**：「申請前に A レコードを 127.0.0.1 に設定」と「TXT リゾルバー」の見出しに「DuckDNS 専用」を付けました。 ([`3a88782`](https://github.com/vantist/DevHub/commit/3a88782))

## 0.14.0 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いているエージェントのセッションにも影響はありません。

- **管理 UI が繁体字中国語、英語、日本語、韓国語に対応**：ヘッダーの言語メニューで、再読み込みなしに即座に切り替わります。既定はブラウザーの言語に従い、選択内容はブラウザーに保存されます。サーバーが返すエラーメッセージは当面、繁体字中国語のままです（CLI、MCP、API の出力は変わりません）。 ([`609c35d`](https://github.com/vantist/DevHub/commit/609c35d))

## 0.13.1 — 2026-12-01

**アップグレードの注意**：エージェントが読む説明文だけの変更なので、**devhub サーバーの再起動は不要**です。すでに開いているエージェントのセッションは、開き直すと新しい説明が反映されます。

- **エージェント向けの説明を英語で書き直し**：skill、MCP ツールの説明、`/devhub:*` コマンド、起動時のヒントを英語にしました（エージェントは英語の指示のほうが安定して従います）。CLI のメッセージとユーザー向けドキュメントは変わりません。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **skill をスリム化**：本体ファイルを 128 行から 94 行に縮め、詳細は参照ファイルに分けて、エージェントが必要なときだけ読むようにしました。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **エージェントからの確認が減少**：確認が必要なのはあなたの承認が要る操作だけで、それ以外（再起動、claim、ログの読み取り、`env` など）はエージェントが自分で処理します。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))
- **MCP ツールの説明を簡潔に**：動作、パラメーター、終了コードは変わりません。 ([`c7fffb2`](https://github.com/vantist/DevHub/commit/c7fffb2))

## 0.13.0 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、古い設定ファイルもそのまま動作します。

- **スタックとプロジェクトの「すべて起動／再起動／停止」を並列実行に変更**：互いに依存しないサービスは同時に起動するため高速になります。停止と再起動は逆の依存順（下流が先）で行います。**動作の変更**：`dependsOn` のないサービスは順番待ちをしなくなりました。順序が必要なら `dependsOn` を設定するか、`stackConcurrency` を `1` にして 1 つずつの実行に戻してください。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **失敗の影響は下流だけ**：あるサービスの起動に失敗すると、それに依存するサービスは起動せず理由付きで `blocked` と表示され、無関係なサービスは通常どおり完了します。CLI と MCP の終了コードと出力形式は変わりません。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))
- **新しい設定 `stackConcurrency`**：同時に起動するサービス数の上限（既定 4）で、大きなスタックがマシンに負荷をかけすぎないようにします。[設定リファレンス](docs/en/configuration.md#field-reference)と[使い方](docs/en/usage.md#stacks)を参照してください。 ([`ecd8c91`](https://github.com/vantist/DevHub/commit/ecd8c91))

## 0.12.1 — 2026-12-01

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。すでに開いているエージェントのセッションは、開き直すと新しい MCP と CLI の説明が反映されます。

- **ヘッダーに常にバージョンラベルを表示**：devhub のタイトルの横に実行中のバージョン（例：`v0.12.1`）を常時表示します。クリックするとインストール済みのバージョン（実行中と異なる場合は再起動が必要と表示）と、そのバージョンの GitHub Release および更新履歴へのリンクが表示されます。バージョン確認を無効にしている場合（`DEVHUB_NO_UPDATE_CHECK=1`）もラベルは表示されます。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **新バージョンの通知に更新内容を表示**：「新バージョン」と「サーバーの再起動が必要」の通知に、現在のバージョンから新バージョンまでの各バージョンの要点を一覧し、再起動が必要なバージョンを示し、全文を展開でき、公式サイトの更新履歴へのリンクも付きます。更新履歴を取得できない場合はその欄が表示されないだけで、ほかの機能には影響しません。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **CLI と MCP でも更新内容を確認可能**：`devhub plugin check` は新バージョンがあると各バージョンの要点と更新履歴へのリンクを表示します。`--lang en` で英語版、`--json` で全内容を取得できます。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))
- **ダイアログのタイトルとボタン行を固定**：サービスエディター、スタックエディター、worktree の初期化、設定など内容の多いダイアログで、タイトルと下部のボタンがスクロールで消えなくなり、中央部分だけがスクロールします（モバイルブラウザーでも同様）。 ([`9aab6a7`](https://github.com/vantist/DevHub/commit/9aab6a7))

## 0.12.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、すでに開いているエージェントのセッションにも影響はありません。

- **管理 UI から devhub サーバーを再起動できます**：「サーバーの再起動が必要」の通知に「今すぐ devhub サーバーを再起動」ボタンが加わりました。最初に確認があり（再起動するのは devhub サーバーだけで、管理下のサービスは影響を受けず、プロキシと UI が数秒途切れます）、完了するとページが自動で再読み込みされます。90 秒を超えると `devhub server status` の実行と `server.log` の確認を案内します。`devhub server` コマンドで起動していないサーバーではこのボタンは使えないため、自分で停止して `devhub server start` を実行してください。CLI と MCP にはもともと `server restart` があります。対応表は [CLI と UI の機能対応](docs/en/cli-parity.md)を参照してください。 ([`55691bb`](https://github.com/vantist/DevHub/commit/55691bb))

## 0.11.2 — 2026-11-30

**アップグレードの注意**：文言の変更だけなので、**devhub サーバーの再起動は不要**です。

- **製品の位置づけを言い直し**：ホームページ、README、各 plugin の説明を「AI エージェント駆動開発のためのローカル開発ツール」に改め、入門ページには「定時自動再起動」と「初期化後のコマンド実行」の例文を追加しました。機能自体は変わりません。 ([`786552c`](https://github.com/vantist/DevHub/commit/786552c))

## 0.11.1 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。UI を再読み込みすると新しい表示が見えます。すでに開いているエージェントのセッションは、開き直すと新しい MCP と CLI の説明が反映されます。

- **DNS プロバイダーのトークンは常にあなたが UI で入力し、エージェントは扱いません**：設定パネルの Cloudflare と DuckDNS のトークン欄に「ここでだけ入力してください。会話には貼り付けないでください」と明記しました。MCP とドキュメントも、トークンが必要になったらエージェントがあなたに管理 UI（設定 → 証明書 Let's Encrypt → DNS プロバイダー）での入力を依頼するよう求めています。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **未設定や拒否のときは入力場所をメッセージで案内**：トークンが見つからない、Cloudflare が 401／403 を返す、DuckDNS が拒否した場合、証明書の申請、`tls test`、`proxy status` のエラーメッセージに入力場所を付けました。メッセージにトークンは含まれません。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **2 種類のトークンを整理**：CLI の `--token-stdin`、`--token-file`、`--clear-token` は引き続き使えます（あなた自身がターミナルで使うためのもので、エージェントは代行しません）。管理 API トークン（`devhub server token`）は別のものです。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))
- **ドキュメントの修正**：設定パネルのスクリーンショットを更新し、[HTTPS リバースプロキシ](docs/en/https-proxy.md#settings-panel)の「TLS 設定は CLI から使えない」という実際と異なる説明を修正しました。 ([`5db62ff`](https://github.com/vantist/DevHub/commit/5db62ff))

## 0.11.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは起動時に自動で変換されます（先に `.bak-<時刻>` としてバックアップ。任意フィールドを追加するだけでデータは変わりません）。変換後は、より古い devhub ではそのファイルを開けなくなります。すでに開いているエージェントのセッションは、開き直すと新しい MCP と CLI の説明が反映されます。

- **worktree の初期化で、コピーと依存関係の後にコマンドを実行可能（`run`）**：コピーできないローカル専用の設定を扱うためのものです。たとえば git が追跡しているが、メインのチェックアウトでローカルに変更しているファイルです（新しい worktree には git 上のバージョンが入り、フロントエンドが真っ白になります）。worktree ごとにすべて成功した後に記録して 1 回だけ実行し、`worktree-init apply --force` で再実行します。いずれかのコマンドが失敗するとサービスは起動せず、理由がサービスのログに書かれ、次回の起動で再試行します。プロジェクト単位とサービス単位で設定でき、「worktree の初期化」設定ページとサービスエディターの両方に `run` 欄があります。ルールと例は [worktree の初期化](docs/en/configuration.md#worktree-initialization)を参照してください。 ([`209aee7`](https://github.com/vantist/DevHub/commit/209aee7))

## 0.10.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは起動時に自動で変換されます（先に `.bak-<時刻>` としてバックアップ。任意フィールドを追加するだけでデータは変わりません）。変換後は、より古い devhub ではそのファイルを開けなくなります。すでに開いているエージェントのセッションは、開き直すと新しい MCP と CLI のパラメーターが反映されます。

- **サービスの定時再起動**：サービスに任意フィールド `restartAt`（毎日の固定時刻。例：`["04:00", "13:30"]`）を追加しました。ライセンスが毎日失効する開発サーバーなどに便利です。再起動するのは実行中のサービスだけで、エージェントが claim しているサービスはスキップされ、コンピューターのスリープや devhub の停止で逃した時刻は取り戻しません。自動再起動とスキップはすべてアクティビティログに記録され、サービス行に「次回の再起動」が表示されます。ルールは[定時再起動](docs/en/configuration.md#scheduled-restart)を参照してください。 ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))
- **UI、CLI、MCP のどれからでも設定可能**：サービスエディターに「定時再起動」欄が加わりました。CLI は `devhub service restart-at <サービス> [list|add|remove|set|clear] [HH:MM ...]`、MCP は `devhub_service` の `restart-at` を使い、設定は即座に反映されます。エージェント向けの使い方は[エージェント向けガイド](docs/en/agents.md#scheduled-restart-for-agents)を参照してください。 ([`b5c5b4b`](https://github.com/vantist/DevHub/commit/b5c5b4b))

## 0.9.3 — 2026-11-30

**アップグレードの注意**：管理 UI だけの変更なので、**devhub サーバーの再起動は不要**です。ページを再読み込みしてください。

- **サービス表の行ハイライト**：スタック行、スタック内のサービス行、単独のサービス行にマウスを重ねると、その行の背景がわずかに変わり、いまどの行にいるか分かります。行内のボタンにキーボードフォーカスがあるときも同じ表示になり、タッチ端末ではハイライトが残り続けません。 ([`54cf510`](https://github.com/vantist/DevHub/commit/54cf510))

## 0.9.2 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されず、保存済みのプロジェクト単位の設定もそのまま有効です。

- **worktree 初期化の「提案を取り込む」がサービス単位を優先**：単一のサービスだけに属する設定ファイル（例：そのサービスのフォルダーにある `appsettings.Development.json`）と依存関係フォルダーはサービス単位で提案し、プロジェクト単位には複数のサービスで共有するものだけを残します。設定ページの「提案を取り込む」は、まずサービス単位の提案を各サービス行に置き（「未保存」と表示）、「保存」でまとめて書き込みます。 ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))
- **API、CLI、MCP の提案結果にサービス単位の項目を追加**：`suggest` に `serviceProposals`（`service update` で書き込めます）が加わり、`proposal`、`copy`、`deps` にはプロジェクト単位の項目だけが入ります。 ([`0b5ba3b`](https://github.com/vantist/DevHub/commit/0b5ba3b))

## 0.9.1 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは起動時に自動で変換されます（先に `.bak-<時刻>` としてバックアップ。任意フィールドを追加するだけでデータは変わりません）。変換後は、より古い devhub ではそのファイルを開けなくなります。すでに開いているエージェントのセッションは、開き直すと新しい MCP と CLI のパラメーターが反映されます。

- **worktree 初期化の提案が「サービスごと」に**：サービスが設定されているプロジェクトだけを対象に、リポジトリ全体の無視ファイルを走査する代わりに、各サービスのフォルダーとその `envFile` に範囲を絞ったため、候補が大幅に減ります。単一サービスには `devhub worktree-init suggest --service <サービス>` を使います。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **サービス単位の worktree 初期化設定**：サービスに任意の `worktreeInit` を設定でき、プロジェクト単位の設定とマージされます（コピー一覧は和集合）。サービスエディターに対応する欄が加わり、ワンクリックで「提案を取り込む」こともできます。既存の設定と動作は変わりません。ルールは [worktree の初期化](docs/en/configuration.md#worktree-initialization)を参照してください。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))
- **worktree 初期化の専用設定ページ**：ヘッダーに新しいボタンが加わり、プロジェクトごとのカードで、プロジェクト単位の設定の確認と編集、どのサービスが上書きしているか、マージ後に実際に有効になる内容を確認できます。「提案を取り込む」は補助にすぎず、確認するまで保存されません。 ([`74151ac`](https://github.com/vantist/DevHub/commit/74151ac))

## 0.9.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルと状態ファイルは起動時に自動で変換されます（先に `.bak-<時刻>` としてバックアップ。任意フィールドを追加するだけでデータは変わりません）。変換後は、より古い devhub では開けなくなります。すでに開いているエージェントのセッションは、開き直すと新しい MCP ツールと CLI コマンドが反映されます。

- **新しい worktree を自動で初期化**：worktree でプロジェクトのサービスを初めて起動したときに、メインのチェックアウトから git が無視している設定ファイル（例：`.env*`、`appsettings*.json`。範囲は `worktreeInit.<プロジェクト>.copy` とプロジェクトルートの `.worktreeinclude` で決まり、既存のファイルは上書きしません）をコピーし、`node_modules` も扱います。lockfile がメインのチェックアウトと同じならリンクし（Windows では junction で開発者モード不要）、違えば実際にインストールし、ブランチを切り替えると自動で切り替わります。フォルダーごとに `auto`、`install`（例：Next.js／Turbopack は worktree の外へのリンクを受け付けません）、`off` を選べます。dotnet、uv、go はコマンドの提案だけです。設定のないプロジェクトの動作は従来と完全に同じです。[worktree の初期化](docs/en/configuration.md#worktree-initialization)を参照してください。 ([`5bc7a70`](https://github.com/vantist/DevHub/commit/5bc7a70))
- **`devhub worktree-init` と管理 UI のパネル**：CLI と MCP の `devhub_worktree_init` で、すべてのプロジェクトの提案を一度に生成（パスのみで、ファイルの中身は読みません）、設定の一括書き込み、既存の worktree への手動のやり直しができます。管理 UI の「その他 → worktree の初期化」はすべてのプロジェクトの提案を一覧し、チェックしてまとめて適用できます。設定済みのプロジェクトは上書きされません。 ([`0b796ee`](https://github.com/vantist/DevHub/commit/0b796ee))
- **ウェブサイトに更新履歴ページを追加**：ホームページに現在のバージョン番号を表示し、中国語と英語の更新履歴ページを新設しました。 ([`2b3a88b`](https://github.com/vantist/DevHub/commit/2b3a88b))
- **HTTPS プロキシの推奨を Let's Encrypt に変更**：ドキュメントで Let's Encrypt（DuckDNS／Cloudflare）を推奨とし、ローカルの自己署名 CA は代替として残し、各モードの比較表を追加しました。 ([`0025930`](https://github.com/vantist/DevHub/commit/0025930))

## 0.8.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。すでに開いているエージェントのセッションは、開き直すと新しい MCP と hook を読み込みます。自動登録を使うには、Codex と Antigravity は再インストールが必要です（[エージェント向けガイド](docs/en/agents.md)を参照）。

- **Codex と Antigravity が MCP サーバーを自動登録**：plugin をインストールしたあと、`codex mcp add` や `agy mcp add` を手動で実行する必要がなくなりました。Codex は約 0.147.0 以降が対応で、それより古いバージョンは skill だけで、MCP は手動登録が必要です。注意：Codex は hook を読み込まないため、SessionStart のヒントは引き続きありません。どちらも MCP サーバーを plugin フォルダーで起動するので、`here` を使うときは `cwd` パラメーターを渡してください。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **Antigravity にも SessionStart のヒント**：動作は Claude Code と同じ（autoStart を含む）で、Claude Code には影響しません。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **`SECURITY.md` を追加**：GitHub を通じて脆弱性を非公開で報告する方法を説明しています。サポート対象は最新バージョンのみです。 ([`b9c70ab`](https://github.com/vantist/DevHub/commit/b9c70ab))
- **修正：Windows で devhub サーバーを再起動するとサービスを引き継げない問題**：再起動後にそのサービスが「使用中」と表示されていましたが、今までどおり引き継がれ、pid も変わりません。 ([`a685f3b`](https://github.com/vantist/DevHub/commit/a685f3b))
- **修正：Windows でのコンテナーの相対 volume**：`./seed:/seed` のコンテナー側がバックスラッシュに変換されていましたが、ホスト側だけを変換するようになりました。 ([`a5f911d`](https://github.com/vantist/DevHub/commit/a5f911d))
- **Windows を必須の自動テストに追加**：テストをクロスプラットフォームにし、今後のバージョンは Windows でもすべてのテストに通ります。 ([`379d892`](https://github.com/vantist/DevHub/commit/379d892))

## 0.7.0 — 2026-11-30

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルは変換されません。すでに開いているエージェントのセッションは、開き直すと新しい MCP パラメーターが反映されます。**配布場所が変わりました**：0.7.0 以降は GitHub だけで配布し、古い配布元は更新されません。**すでにインストールしている方は自分で移行してください**（下の「配布を GitHub に移行」を参照）。

- **配布を GitHub に移行**：リポジトリを <https://github.com/vantist/DevHub> に移し、古いコードベースは更新されません。インストールは短縮形を使います：`claude plugin marketplace add vantist/DevHub`、`codex plugin marketplace add vantist/DevHub`、`agy plugin install https://github.com/vantist/DevHub`。**古い配布元からインストールした方**は、0.6.x のバージョン確認では新バージョンに届かず通知されないため、次のコマンドを実行してください： ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

```sh
# Claude Code（開き直すと反映）
claude plugin marketplace remove devhub
claude plugin marketplace add vantist/DevHub
claude plugin install devhub@devhub

# Codex
codex plugin marketplace remove devhub
codex plugin marketplace add vantist/DevHub
codex plugin add devhub@devhub

# Antigravity
agy plugin install https://github.com/vantist/DevHub
```

  設定ファイル、サービス、監査ログ（`~/.config/devhub`）は影響を受けません。`autoUpdate` を有効にしていた方は、移行後にもう一度 `devhub plugin autoupdate on` を実行すると、`settings.json` に残った古い配布元が `vantist/DevHub` に置き換わります（ほかの設定は保持されます）。0.7.0 以降、`devhub plugin check` と SessionStart hook は、Claude Code に登録された marketplace の配布元が `vantist/DevHub` でない場合（ローカルフォルダーを除く）、この移行コマンドを併せて表示します。詳細は[エージェント向けガイド](docs/en/agents.md)の「古い配布元からの移行」を参照してください。
- **バージョン確認が GitHub を直接読むように変更**：`devhub plugin check`、SessionStart hook、管理 UI は git が不要になり、GitHub に接続できないときだけ git にフォールバックします。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **claim を待機可能に：`--wait-claim <時間>`**：ほかのセッションが claim しているとき、相手が release するか期限が切れるまで待って続行できます（形式は `--ttl` と同じ、上限 30 分）。タイムアウトした場合は従来どおり終了コード 5 で、待った時間と保持者を表示します。MCP のパラメーターは `waitClaim`（上限 5 分）です。指定しないときの動作は変わりません。 ([`ae0d5fc`](https://github.com/vantist/DevHub/commit/ae0d5fc))
- **MIT ライセンスを採用**：`LICENSE` を追加し、`package.json`、plugin 情報、README、ホームページに表示しました。 ([`26e63cb`](https://github.com/vantist/DevHub/commit/26e63cb))
- **自動テストとリリース**：GitHub Actions が macOS、Linux、Windows でテストと CodeQL スキャンを実行し、`vX.Y.Z` タグをプッシュすると GitHub Release が自動で作られます。ホームページは GitHub Pages で公開するようになり、アドレスは引き続き `devhub.vantist.dev` です。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))
- **例とドキュメントを中立的な名前に**：例、テスト、ドキュメントで `demoapi`、`web` などの名前を使うようにし、特定のネットワーク環境向けの説明を削除しました。 ([`66b44f6`](https://github.com/vantist/DevHub/commit/66b44f6))

## 0.6.0 — 2026-11-30

**アップグレードの注意**：**devhub サーバーの再起動は不要**で、設定ファイルも変換されません。すでに開いているエージェントのセッションは、開き直すと新しい MCP ツールが反映されます。**動作の厳格化**：古い `devhub_restart` と `devhub_start` が `switch` で worktree を切り替える場合、`confirm: true` が必要になり、ないとエラーを返します。

- **MCP を CLI と同じ機能にし、カテゴリー別にグループ化**：これまでの 9 個のツールは一般的な操作しかカバーしていませんでしたが、13 個のグループ化ツール（`devhub_ops`、`devhub_observe`、`devhub_service` など。サブ操作は `action` で指定）で CLI のすべての機能をカバーします。確認が必要な操作（サービスとスタックの削除、`proxy renew`、`tls apply`、`machine stop`、`switch`、`server restart` など）には `confirm: true` が必須です。あえて提供しないもの：トークンの書き込み、`logs --follow`（`since` によるポーリングで代用）、`service show --reveal`。古い 9 個のツール名とパラメーターは引き続き動作します。ドキュメントと skill では、MCP があるクライアントは MCP を優先し、CLI は予備とし、同じエージェントで両方を混ぜないよう勧めています。 ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))
- **修正：「テスト通知を送信」を押しても反応も案内もない問題**：押した時点で権限を再確認し、結果をパネル内で説明します（ブロックされている、安全でないオリジン、ブラウザーが拒否、ブラウザーが表示済みと報告しない）。macOS の通知がオフ、集中モードなど、ブラウザーが検出できない場合にはチェックリストも表示します。 ([`90dc672`](https://github.com/vantist/DevHub/commit/90dc672))

## 0.5.0 — 2026-11-28

**アップグレードの注意**：更新後は **devhub サーバーの再起動が必要**です（管理下のサービスは影響を受けません）。設定ファイルと状態ファイルは起動時に自動で変換されます（先に `<ファイル名>.bak-<時刻>` としてバックアップ）。

- **更新に再起動は不要、コアの変更のときだけ再起動**：管理 UI はインストール済みの最新バージョンから直接提供されるため、plugin の更新後にページに「UI が更新されました」と表示され、再読み込みで反映されます。再起動が必要なのはコアの変更のときだけで、再起動しても管理下のサービスは止まりません（pid は同じ、接続も維持）。更新通知は「再起動不要」「再起動が必要」「UI が更新されました」を区別して表示します。**この更新は再起動が必要です。** ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **設定ファイルと状態ファイルにフォーマットバージョンを導入し、古い形式は自動変換**：古い形式は読み込み時にバックアップしてから変換します。実行中のバージョンより新しい形式は、アップグレードを促して起動を拒否します。更新通知には「起動時に設定が自動変換されます」と表示されます。**この更新は設定ファイルと状態ファイルを変換します**（バックアップ後）。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **管理 API のプロトコルバージョン**：新しい CLI が、ある API を持たない古いサーバーに当たった場合は、`devhub server restart` の実行を案内します。古い CLI は新しいサーバーでも従来どおり動作します。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **ホームページとドキュメントが繁体字中国語と英語に対応**：英語のホームページ `/en/`、`README.en.md`、`docs/en/` を追加し、ヘッダーで言語を切り替えられます。訳語を統一する[用語集](docs/en/glossary.md)も加わりました。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **管理 API トークン（任意）**：`devhub server token on|off|regenerate|url`。既定はオフで従来どおりに動作します。オンにすると CLI、MCP、plugin が自動でトークンを送り、Web ページは `?token=` で最初に 1 回ログインします。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **プロキシのドメインで管理 UI を無効化可能**：`server.adminViaProxy` の既定は `true` です。`false` にする（`devhub server proxy-admin off` または設定パネルのチェック）と、プロキシのドメインの `/devhub/` は 404 を返し、管理 UI は `http://127.0.0.1:4999` からのみ使えます。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **env の値を既定でマスク**：管理 UI と `devhub service show` は `env`、`environment`、`build.args` の値を `***` で表示します。実際の値は `--reveal` を付けると表示されます。編集フォームは実際の値を自動で取得し、`***` を保存してしまうことはありません。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))
- **セキュリティレビューによる修正**：管理 UI に埋め込みとクロスサイトリクエストへの保護を追加し、Windows のドライブパスを拒否し、設定のエクスポートと環境スナップショットで URL 内の認証情報をマスクし、状態ファイルとログファイルの権限を厳しくしました。脅威モデルは[開発とメンテナンス](docs/en/development.md#security-model)を参照してください。 ([`a0e96ff`](https://github.com/vantist/DevHub/commit/a0e96ff))

## 0.4.0 — 2026-11-28

このバージョンは 0.3.3 と同じ日にリリースされました。MCP サーバー、サービスの依存関係とヘルスチェック、ローカル自己署名 CA、新バージョンの通知、plugin の自動更新は 0.3.3 を参照してください。

- **リバースプロキシの高度な機能**：サブドメインのルーティング、プレフィックスの書き換え、リクエストとレスポンスのヘッダー操作、Host と `X-Forwarded-*` のオプション、上流のタイムアウト、ブラウザー側 HTTP/2、バックエンドが起動していないときの説明ページ。すべて管理 UI で編集できます。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **コンテナーを Containerfile／Dockerfile からビルド可能**：新しい `build` フィールド、コンテキストの内容が変わったときだけ再ビルド、ビルド出力をログパネルに表示、タイムアウトとキャンセルに対応します。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **コンテナーにも準備完了チェックを設定でき、環境を確認可能**：コンテナーは `healthcheck` を設定できます。プロセスサービスは `envFile` と `requires`（`.nvmrc`、`global.json`、`.tool-versions`、`mise.toml` を読み、警告のみ）を設定できます。`devhub env`、UI の環境スナップショット、MCP の `devhub_env` で環境を確認できます（機密値はマスク）。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **サービス編集フォームをスリム化**：既定では必須フィールドだけを表示し、任意フィールドはテーマ別の展開可能なセクションにまとめ、見出しの横に設定済みの数を表示し、値があると自動で展開します。保存される内容は変わりません。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **修正：worktree を切り替えた後の「すべて再起動」での競合処理**：スタックカードで新しい worktree を選び、メンバーがほかのスタックで使用中のまま「すべて再起動」または「残りを起動」を押すと、競合パネルの既定が「新しい worktree に切り替えて再起動」になり、「現在の worktree を維持」は第二の選択肢になります。プロジェクト行の競合パネルも同じです。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))
- **レスポンスヘッダーのフィールドを統合**：古い `rewriteHeaders` を `responseHeaders`（文字列、`null`、`[{from,to}]`）に統合しました。古い設定ファイルは修正なしで動作し、UI で保存すると新しいフィールドだけが残ります。 ([`488be42`](https://github.com/vantist/DevHub/commit/488be42))

## 0.3.3 — 2026-11-28

- **MCP サーバー、plugin の自動更新、新バージョンの確認**：`devhub mcp` でエージェントがサービスを直接照会・操作できます。`devhub plugin autoupdate`、`check`、`/devhub:update` で plugin の更新を管理し、SessionStart hook と管理 UI のヘッダーが新バージョンを知らせます（`DEVHUB_NO_UPDATE_CHECK=1` で無効化）。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **サービスの依存関係とヘルスチェック**：新しい `dependsOn`（`service_started`、`service_healthy`）と `healthcheck`（http、tcp、exec）。スタックは依存順に起動します。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))
- **ローカル自己署名 CA**：`tls.mode` に `local-ca`（devhub 自前の CA。ドメインもトークンも不要）と `custom`（自前の証明書）を追加し、Let's Encrypt と並ぶ 3 択になりました。 ([`3edd410`](https://github.com/vantist/DevHub/commit/3edd410))

## 0.3.2 — 2026-11-26

このバージョンは番号が付いた最初のバージョンで、バージョン表記を始める前に作られたすべての機能を含みます。

- **ローカル開発サーバーランチャー**：サービスマトリクス、スタックの起動・停止、複数 worktree の切り替え、管理 UI、ログビューアー。 ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **内蔵 HTTPS リバースプロキシ**：Let's Encrypt（Cloudflare と DuckDNS の DNS-01）に対応し、Caddy の代わりになります。 ([`34a167e`](https://github.com/vantist/DevHub/commit/34a167e))
- **Podman／Docker のコンテナーサービス**：プロセスサービスと起動・停止、状態、スタックの流れを共有します。 ([`f283336`](https://github.com/vantist/DevHub/commit/f283336))
- **`devhub` CLI と skill**：エージェントがサービスを再起動・管理できます。アクターの表示、監査ログ、claim の仕組みを追加しました。 ([`ff9353d`](https://github.com/vantist/DevHub/commit/ff9353d))
- **エージェント plugin**：Claude Code、Codex、Antigravity に skill、CLI、コマンドをインストールできます。plugin フォルダーからサーバーを起動・停止・再起動する `devhub server` コマンドを追加しました。 ([`40d0bff`](https://github.com/vantist/DevHub/commit/40d0bff))
- **Windows ネイティブ対応**：OS の違いを 1 か所で扱い、Windows の受け入れチェックリストを付けました。 ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
- **共通デザインシステムとホームページ**：管理 UI とホームページが同じデザインを使います。 ([`a8ea282`](https://github.com/vantist/DevHub/commit/a8ea282))
