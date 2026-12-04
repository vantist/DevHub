---
title: "トラブルシューティング"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../troubleshooting.md)｜[English](../en/troubleshooting.md)

# トラブルシューティング

症状から探してください。見つからない場合は、まずヘッダーのピルのポップオーバー、プロキシのログ、各サービスのログを確認してください。

目次：[バインドと証明書](#バインドと証明書)・[ネットワークと DNS](#ネットワークと-dns)・[worktree とサービス](#worktree-とサービス)・[CLI と agent](#cli-と-agent)・[Windows](#windows)

## バインドと証明書

| 症状 | 対処 |
|---|---|
| 443／80 のバインドに失敗し、Proxy ピルに「Proxy の問題」と表示され、ポップオーバーに「すでに使用中」とある | まず使用しているものを特定します：`lsof -nP -iTCP:443 -sTCP:LISTEN`。よくある原因は古いリバースプロキシ（Caddy、nginx）や別の devhub です。停止したあと、プロセスが本当に終了したことを確認してください（たとえば Caddy は `stop` のあと graceful shutdown に入り、port とブラウザの接続を保持したままのことがあります。`pgrep -l caddy` で確認し、必要ならその pid を `kill` します）。そのうえで「再バインド」を押します。バインドに失敗している間も `http://127.0.0.1:4999` は使えます |
| 証明書の発行に失敗する | Proxy／証明書ピルのポップオーバーとプロキシのログのエラーを読みます。よくある原因：`CLOUDFLARE_API_TOKEN` が見つからない（ユーザーが管理 UI の「設定」で入力します。または cf.env のパスと形式を確認します。agent が token を求めることはありません）、token の権限不足（Zone:Read と DNS:Edit が必要で、そのドメインの zone を対象にします）、ドメインがその Cloudflare アカウントにない、Let's Encrypt のレート制限。まず `DEVHUB_ACME_ENV=staging` で流れを検証し、動いたら本番に戻します |
| ブラウザが証明書を信頼しないと表示する | `DEVHUB_ACME_ENV=staging` で動かしていないか確認してください。ブラウザは staging の証明書を決して信頼しません。`tls.mode` が `local-ca` の場合は、先にルート CA を信頼させる必要があります：`devhub ca trust` がコマンドを表示します。インストール後は**ブラウザを再起動**してください（Firefox は独自の証明書ストアを持つので、`ca trust` の `certutil` コマンドを参照してください） |
| `local-ca`：「ローカル CA のファイルが不完全」「期限切れ」「ペアになっていない」 | `~/.config/devhub/ca/` には、対になった `rootCA.pem` と `rootCA-key.pem` の両方が必要です。devhub は自動では作り直しません（すでにインストールした信頼が無効になるため）。作り直したい場合は、両方のファイルを削除し、再起動して、もう一度 `devhub ca trust` を実行します |
| `custom`：「証明書が … をカバーしていません」「秘密鍵が証明書と一致しません」または「期限切れ」 | `tls.certFile`／`tls.keyFile` を確認します：SAN に `proxy.host` が含まれ、秘密鍵が証明書と一致し、暗号化されていない必要があります。ファイルを入れ替えると 12 時間以内にホットリロードされます。手動で更新することもできます |

## ネットワークと DNS

| 症状 | 対処 |
|---|---|
| ブラウザから `dev.example.com`／`<name>.duckdns.org` に接続できない（127.0.0.1 に解決される公開名がブロックされる） | まず設定パネルで「接続テスト」を押します。公開 DNS を問い合わせて原因を切り分けます。**公開 DNS に A レコードがない、または `127.0.0.1` でない**場合：devhub は DuckDNS を自動で設定します（既定でオン）。オフにしている、設定に失敗した、または Cloudflare を使っている場合、devhub は DNS レコードを更新しません（できません）。duckdns.org で IP を `127.0.0.1` に自分で設定するか、Cloudflare の DNS → レコードで A レコードを追加してください（プロキシステータス：DNS のみ）。**公開 DNS はすでに `127.0.0.1` を返しているのに、このマシンでは解決できない**場合：テスト結果が「ネガティブキャッシュ」なら（ローカル DNS が A レコードを設定する前にその名前を問い合わせ、「レコードなし」という古い答えをまだキャッシュしています。通常は最長 10 分）、期限切れを待つか、ローカル DNS キャッシュをフラッシュしてください（Windows `ipconfig /flushdns`、macOS `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`、Linux `sudo resolvectl flush-caches`）。**hosts は編集しないでください**。失敗し続け、キャッシュでもない場合に限り、ルーター、社内 DNS、またはブラウザの DNS リバインディング保護が、プライベート IP に解決される公開ドメインをブロックしています。その場合にだけ、hosts ファイルに `127.0.0.1 <あなたのドメイン>`（たとえば `127.0.0.1 <name>.duckdns.org`）の行を追加します：macOS／Linux は `/etc/hosts`（sudo が必要）、Windows は `C:\Windows\System32\drivers\etc\hosts`（管理者として編集） |
| 社内ネットワークで証明書の発行が外に出られない | `HTTPS_PROXY`（必要なら `NO_PROXY` も）を付けて起動し、Node が 22.21 以上（または 24.5 以上）であることを確認します。[社内プロキシ](https-proxy.md#社内プロキシ)を参照してください。起動時に「HTTPS_PROXY not supported」と表示される場合は、Node が古すぎます |
| DuckDNS：「TXT の伝播がタイムアウトしました」 | DoH と UDP の両方の問い合わせが失敗しています（このマシンから `cloudflare-dns.com`／`dns.google` に届かず、UDP 53 もブロックされています）。`HTTPS_PROXY` を設定するか、DuckDNS の遅延なら再試行で解決します。リゾルバーは `tls.txtResolvers` で上書きできます。たとえば `{ "doh": ["https://dns.example.com/dns-query"], "udp": [] }`（`udp` を空配列にすると UDP を無効化）。DuckDNS：「rejected」は、token が間違っているか、token とサブドメインが同じアカウントのものではありません |
| ブラウザにドメインで「このパスにサービスがありません」と表示される | プロキシは動いていますが、このパスを処理するものがありません。ページには現在設定されているサービスと状態が一覧され、それぞれクリックできます。サービスを追加してから再読み込みしてください：そのページの「サービスを追加」または [https-proxy.md](https-proxy.md#詳細ルーティング) を参照してください。`/` をあるサービスに割り当てると、そのサービスがホームページに応答します。`/` を持つサービスがない間、ホームページは既定で `/devhub/` の管理 UI へリダイレクトします（`server.adminViaProxy` がオフのときは、このページを表示してオンにする方法を説明します） |
| ブラウザに「api: バックエンドが応答していません」と表示される | サービスが起動していないか、まだ起動中です。ページには devhub が把握している状態が表示されます。ページ上のボタンを押し、管理 UI で起動を確認すると元のページに戻ります。ページは自動で確認を続け、接続できしだいサービスを開きます。起動に失敗したときは理由と「Log を見る」が表示されます。ページはブラウザの優先言語に従います |

## worktree とサービス

| 症状 | 対処 |
|---|---|
| 起動または引き継ぎのとき、port がシステムプロセスに使われている | devhub はシステムプロセスを引き継ぎません。典型的なのは、macOS の `ControlCenter`（AirPlay レシーバー）が 5000 を使っているケースです：システム設定 → 一般 → AirDrop と Handoff →「AirPlay レシーバー」をオフにするか、別の port を使ってください |
| サービスが起動せず、ツールのバージョンまたは envFile がないと表示される | `devhub env <service> --here`（またはエディターの「環境スナップショット」）を実行します。実際の cwd、環境変数の出どころ、ツールのバージョン確認が一覧されます。`requires` が合わない場合は、案内に従って nvm／fnm／mise／asdf でバージョンを切り替え、`devhub server restart` を実行してください（devhub は起動時の `PATH` を引き継ぎます）。`.nvmrc` などのファイルから自動検出したバージョンの不一致は、ログに警告するだけで起動を妨げません |
| ヘッダーの「worktree ソース」ピルがオレンジ（worktree のソースがない） | devhub がまだ repo を把握していません：Orca がなく、設定に `repos` もなく、エージェントが repo 内から呼び出したこともありません。ピルを開くと理由と対処法が表示されます：ヘッダーの「その他」メニューの「repo リスト」で repo を追加するか（または `devhub repo add`、設定に `repos` を追加。[getting-started.md](getting-started.md#repo-リストと-worktree-のソース)を参照）、Orca をインストールしてください。直したら、ヘッダーの「その他」メニューの「worktree を更新」を押します |
| ヘッダーに「worktree 一覧が古い可能性があります：…」と表示される | 今回は `orca` が失敗し（devhub はすでに 1 回再試行しています）、最後に成功した一覧を使っています。サービスは引き続き起動できます。メッセージの理由を読んでください。セッション変数に関するエラーの場合は、devhub が 0.3.1 以上であることを確認してください（`devhub server restart`）。古いバージョンは、古くなった agent セッションの環境変数を引き継ぎます |
| ヘッダーの「worktree ソース」ピルに緑の「worktree: git」と表示される | エラーではありません。Orca が使えないので、worktree を git から取得しています（設定の `repos` と自動検出した repo）。Orca を使うには、インストールして起動してください |
| GitLab のプロジェクト名ではなくパス名が表示される | 正常です。`glab` で調べられない場合（未インストール、未ログイン、到達不能）、devhub は origin のパス名にフォールバックします（5 秒のタイムアウト）。直ったら「worktree を更新」を押すと更新されます。結果は `.devhub/gitlab-names.json` にキャッシュされます |

## CLI と agent

| 症状 | 対処 |
|---|---|
| CLI が exit 4（devhub に接続できない）を返す | devhub が動いていないか、`DEVHUB_URL` のアドレスが間違っています。エラーメッセージのコマンドで起動してください。[agents.md](agents.md#終了コード)を参照してください |
| CLI が exit 5（サービスが別のセッションに claim されている）を返す | 奪わないでください。`--wait-claim 5m` を付けて claim の期限切れか保持者の解放を待つか、ユーザーに報告してください。[agents.md](agents.md#claim)を参照してください |

## Windows

| 症状 | 対処 |
|---|---|
| Windows：443／80 が IIS／HTTP.sys に使われている | [windows.md](windows.md#iis-が-443-と-80-を使っている)を参照してください |
| Windows のその他の問題 | [windows.md](windows.md)を参照してください。手順ごとの受け入れ確認と報告の形式は [windows-acceptance.md](windows-acceptance.md)を参照してください |
