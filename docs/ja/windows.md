---
title: "Windows"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../windows.md)｜[English](../en/windows.md)

# Windows

devhub は Windows 10／11 でネイティブに動作します。WSL は不要です。

> 実際の Windows での検証はまだ完了していません。Windows 向けの分岐はモックでテストしている段階（出力の解析、コマンドの引数、パス）なので、まず小さな範囲で試し、動作の詳細を報告してください。手順ごとの受け入れ確認と報告の形式は [windows-acceptance.md](windows-acceptance.md) を参照してください。

目次：[要件](#要件)・[インストールと起動](#インストールと起動)・[Claude デスクトップアプリだけのマシン](#claude-デスクトップアプリだけのマシン)・[設定ファイルの場所](#設定ファイルの場所)・[repo リストと worktree のソース](#repo-リストと-worktree-のソース)・[443 と 80 とファイアウォール](#443-と-80-とファイアウォール)・[hosts ファイル](#hosts-ファイル)・[IIS が 443 と 80 を使っている](#iis-が-443-と-80-を使っている)・[サーバーと agent セッションの関係](#サーバーと-agent-セッションの関係)・[正常停止の限界](#正常停止の限界)・[既知の違い](#既知の違い)

## 要件

- Node.js：バージョン要件は他のプラットフォームと同じです。[getting-started.md](getting-started.md#要件) を参照してください（社内プロキシ経由で接続するには 22.21 以上または 24.5 以上が必要です。[https-proxy.md](https-proxy.md#社内プロキシ) を参照）。
- Git（`git` が `PATH` にあること。`repos` による worktree の取得も、リモートの読み取りも git に依存します）。
- 任意：[Podman Desktop](https://podman-desktop.io/)（コンテナサービス用。`podman machine` は WSL バックエンドを使うので、先に WSL2 を有効にしてください）。Docker を使うには `"containerEngine": "docker"` を設定します。[containers.md](containers.md) を参照してください。
- 任意：Orca。ない場合は `repos` を使います（後述）。

## インストールと起動

PowerShell でも cmd でも使えます。

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node devhub.mjs
npm link        # 任意：devhub コマンドをインストールします（devhub.cmd が作られるので、cmd／PowerShell から devhub と入力できます）
```

`http://127.0.0.1:4999` を開きます。サービスの `cmd` は `cmd.exe /d /s /c` で実行されるので、cmd の構文で書いてください（たとえば `npm run dev`、`set PORT=3000 && node server.js`）。

## Claude デスクトップアプリだけのマシン

Node.js を別にインストールしていないと、PATH に `node`、`devhub`、`claude` コマンドがありません（Claude デスクトップアプリに同梱のランタイムは PATH に入っていません）。devhub はこれらが存在することを前提にしていません。

- **サーバー自身の再起動**（管理 UI の「今すぐ devhub サーバーを再起動」）は、常に実行中の node の絶対パス（`process.execPath`）と、plugin ディレクトリ内の `bin\devhub.mjs` の絶対パスを使い、node のディレクトリを PATH に追加します。再起動に失敗した場合（たとえば依存パッケージのインストールが必要なのに npm がないとき）、UI は理由（`server.log` から取得）を表示し、「再起動中」のロックを解除するので、もう一度試せます。監査ログにも、失敗した `server.restart` が理由付きで記録されます。
- **依存パッケージのインストール**：`npm` が `PATH` にないときは、node の隣にある `npm-cli.js` を使います。どちらもない場合は、理由と代わりの手順（npm のあるマシンでそのディレクトリに対して `npm ci --omit=dev` を実行する）をメッセージで案内します。
- **agent に devhub を操作させる**：MCP ツールを優先してください（たとえば `devhub_server {action: "restart", confirm: true}`）。CLI の場合、SessionStart のヒントがそのまま実行できる絶対パスの形を表示します：`"<node.exe の絶対パス>" "<plugin ディレクトリ>\bin\devhub.mjs" <コマンド>`（plugin ディレクトリは通常 `%USERPROFILE%\.claude\plugins\cache\devhub\devhub\<バージョン>` の下です）。
- **plugin の更新**：`claude` コマンドがない場合、新バージョンの通知は、`claude plugin ...` を求める代わりに、Claude アプリの `/plugin` 画面からマーケットプレイスと plugin を更新するよう agent に伝えます。

## 設定ファイルの場所

`%APPDATA%\devhub\services.json` です。証明書、監査ログ、claim、token ファイルも同じディレクトリにあり、`DEVHUB_CONFIG` で変更できます。このディレクトリと token ファイルは `icacls` で現在のユーザーだけに制限されます。失敗した場合は警告を表示するだけで止まらないので、権限は自分で確認してください。パスの比較（worktree、`--here`）では、大文字小文字とドライブ文字の大文字小文字を区別しません。

## repo リストと worktree のソース

worktree は `git worktree list --porcelain` から取得し、エージェントが呼び出した repo は自動検出されます。恒久的で名前付きのリストにするには、各プロジェクトのメイン checkout を設定に追加します（または `devhub repo add`）：

```jsonc
{
  "repos": {
    "my-app": "C:\\Users\\me\\code\\my-app",
    "my-api": "C:\\Users\\me\\code\\my-api"
  }
}
```

一般的なルールは [getting-started.md](getting-started.md#repo-リストと-worktree-のソース) を参照してください。

## 443 と 80 とファイアウォール

Windows では、一般ユーザーが管理者権限なしで 443／80 にバインドできます。Windows 上の devhub は `127.0.0.1` だけにバインドする（LAN には公開しない）ので、通常はファイアウォールのプロンプトは出ません。出た場合は「キャンセル」を選んでも、プライベートネットワークだけを許可しても構いません。外部に対して待ち受けているものはないからです。

## hosts ファイル

カスタムドメイン（DuckDNS の `<name>.duckdns.org` など）が `127.0.0.1` に解決されると、ルーター、社内 DNS、セキュリティソフトの DNS リバインディング保護にブロックされることがあります。設定パネルの「接続テスト」はまず公開 DNS を問い合わせて原因を切り分けます。**hosts を編集する必要があるのは、公開 DNS がすでに `127.0.0.1` を返していて、このコンピューターでは解決に失敗し続け、しかもローカル DNS のネガティブキャッシュではない場合だけ**です（ネガティブキャッシュなら、期限切れを待つか `ipconfig /flushdns` を実行してください）。公開 DNS に A レコードがない場合は devhub が DuckDNS を自動で設定するので、hosts の編集は不要です。

Windows の hosts ファイルは `C:\Windows\System32\drivers\etc\hosts` で、**管理者として編集する必要があります**（スタートメニューでメモ帳を検索 → 右クリックで「管理者として実行」→ ファイル → 開く、ファイルの種類は「すべてのファイル」）。`127.0.0.1 <name>.duckdns.org` という行を追加して保存します。macOS／Linux では `/etc/hosts` で、`sudo` で編集します。その後 devhub を再起動する必要はありません。

## IIS が 443 と 80 を使っている

Windows でよくあるのは `System`（PID 4、HTTP.sys）、`svchost`、IIS の `w3wp` です。Proxy ピルに原因と対処法が明示されます。devhub が IIS を自動で停止することも、これらのシステムプロセスを引き継ぐこともありません。次のいずれかを選んでください。

1. 管理者として IIS を停止します：`net stop w3svc`（恒久的に無効にするには、「サービス」で World Wide Web Publishing Service を手動または無効にします）。
2. IIS サイトのバインドを別の port に移します。
3. `netsh http show servicestate` と `netsh http show urlacl` で、その port を登録しているものを調べてから対処を決めます。

`DEVHUB_HTTPS_PORT`／`DEVHUB_HTTP_PORT` で回避することもできます。

## サーバーと agent セッションの関係

Windows では、子プロセスは既定で親の Job Object の中にとどまります。agent が kill-on-job-close の Job を作成していると、セッションが終了したときに Job 内のすべてのプロセスが終了します。Windows での Node の `detached: true` は「コンソールにアタッチしない、新しいプロセスグループ」を意味するだけで、Job から抜けられるかどうかは Job が breakaway を許可しているかに依存するため、確実ではありません。

そのため、Windows の `devhub server start` は WMI 経由でサーバーを作成します：`powershell -NoProfile -EncodedCommand`（`Invoke-CimMethod -ClassName Win32_Process -MethodName Create`）。WMI 経由で作成されたプロセスは、親が WmiPrvSE サービスになり、呼び出し元の Job には入りません。採用しなかった方法：`Start-Process` は同じ Job に残ります。`schtasks` はタスクの作成と後片付けが必要で、権限が要ることもあります。`wmic` は新しい Windows では削除されています。

- WMI 経由で作成したプロセスは環境変数を引き継がないため、コマンドラインで許可リスト（`PATH` などのシステム変数とすべての `DEVHUB_*`）を `set` で渡し、出力は `>>` で `server.log` に追記します。`%`、`^`、`&` など cmd.exe の特殊文字を含む値は、安全にエスケープできません。
- PowerShell や WMI が使えないとき、または引数が安全でないときは、通常の detached な spawn にフォールバックします（`server.log` に理由を 1 行記録します）。その場合、サーバーは agent の Job と一緒に終了することがあります。
- 受け入れ確認の手順は [windows-acceptance.md](windows-acceptance.md#11-サーバーが-agent-セッションの-job-object-から離れて生き残る) を参照してください。

## 正常停止の限界

Windows には SIGTERM がありません。サービスを停止するとき、devhub はまずルートプロセスに `taskkill /PID <pid> /T`（`/F` なし、子プロセスを含む）を実行します。これが効くのはウィンドウを持つプログラムだけで、**ウィンドウのないコンソールプログラム（Node や .NET のサービスの大半）には届かず、Ctrl+C／SIGINT による後片付けも起動しません**。devhub は、正常停止を届けられないと判断すると、`stopTimeoutSec` の待機を省略し、`taskkill /PID <pid> /T /F` でプロセスツリーをすぐに終了させます。その結果、終了前にファイルを保存したり接続を閉じたりする必要があるサービスには、Windows 上で確実な正常停止の手段がありません（サービスと devhub がコンソールを共有しないため `GenerateConsoleCtrlEvent` は使いません）。「強制停止」ボタンは常に `/T /F` です。コンテナの `stop -t` はエンジンが処理するので影響を受けません。

## 既知の違い

- **worktree の初期化での `node_modules` のリンク**は junction です（開発者モードも管理者権限も不要）。作成に失敗した場合は、実際のインストールにフォールバックします。[configuration.md](configuration.md#worktree-の初期化) を参照してください。
- **外部コマンドの出力エンコーディング**：cmd.exe とネイティブプログラムは、エラーメッセージをシステムの OEM コードページ（繁体字中国語の Windows では CP950）で出力します。devhub は `chcp` が返すコードページ（CP950／936／932／949 などに対応）でデコードし、有効な UTF-8 の出力はそのままにします。コマンドが存在しない場合（たとえば Orca が未インストール）、ヘッダーとエラーメッセージには、システムの生のメッセージではなく devhub 自身のローカライズされたヒントが表示されます。

サービスのプロセスには独立したプロセスグループがなく、devhub はルートプロセスの pid を記録してプロセスツリーを処理します。サービスが自分でプロセスツリーから切り離した場合（たとえば `start` が別のウィンドウを開く場合）、停止は、あとで port のリスナーを終了させることに頼るしかありません。`stopTimeoutSec` が Windows で意味を持つのは、正常停止が届けられたときだけです。

受け入れチェックリストは [windows-acceptance.md](windows-acceptance.md) を参照してください。
