---
title: "Windows 受け入れチェックリスト"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../windows-acceptance.md)｜[English](../en/windows-acceptance.md)

# Windows 受け入れチェックリスト

devhub の Windows 対応は、これまで macOS 上のモックでしかテストされておらず、実際の Windows では検証されていません。手順を順番に実施して、各手順を「成功」または「失敗と添付すべき情報」として報告してください。

報告には常に次を添付してください：Windows のバージョン（`winver`）、システムの言語、Node のバージョン（`node -v`）、Git のバージョン（`git --version`）、使ったシェル（cmd／PowerShell）、devhub のコミット（`git rev-parse --short HEAD`）。**token、`cf.env` の内容、証明書の秘密鍵は貼り付けないでください。**

## 実際の Windows でまだ検証されていない項目

| 項目 | リスク |
|---|---|
| 各言語での `netstat -ano` の出力 | 解析は状態の文言ではなく「リモートアドレスが `:0`」であることに頼っていますが、列の形式は実機で確認していません |
| `tasklist /FI "PID eq n" /FO CSV /NH` | プロセス名の解析、PID 4 に対して返るもの |
| `npm`／`dotnet` のプロセスツリーに対する `taskkill /PID n /T`（正常）と `/T /F`（強制） | ツリー全体がクリアされるか、孫プロセスが残らないか |
| 正常停止の実際の効果 | ウィンドウのないコンソールプログラムには効かない想定です。待機が想定どおりスキップされることを確認してください |
| `icacls` による設定ディレクトリと token ファイルの制限 | 結果のパーミッション、ドメインアカウントのユーザー名 |
| `127.0.0.1:443／80` のバインド | HTTP.sys／IIS との共存時の動作、ファイアウォールが確認を出すか |
| サービスの `cmd` の `cmd.exe /d /s /c` での実行 | 引用符、`&&`、`set VAR=…` の扱い |
| `.cmd` の shim（`orca`、`glab`、`devhub`） | シェル経由の実行と、文字の拒否ルール |
| `podman machine`（WSL バックエンド） | 起動／停止、コンテナのログのストリーミング |
| パスの比較 | ドライブ文字とパスの大文字小文字（worktree、`--here`） |
| WMI（`Invoke-CimMethod Win32_Process Create`）による、`server start` の agent の Job Object からの切り離し | セッションを閉じたあともサーバーが生き残るか。環境変数が完全に渡されるか（手順 11 を参照） |
| 長いパスでの、実行時のコピーのコピーと後片付け | `%APPDATA%\devhub\runtime\…` が 260 文字を超える場合、ウイルス対策ソフトがファイルをロックしている間のリネーム |
| `git worktree list --porcelain` の `C:/…` のパス | `C:\…` に変換したあと、ほかのパスと等しく比較されるか |

## 受け入れの手順

### 1. インストール

```powershell
git clone <repo-url> devhub
cd devhub
npm ci
node --test test/platform.test.mjs test/gitworktrees.test.mjs
```

- 期待：2 つのファイルのすべてのテストが通ります。
- 注：`node --test test/` 全体のほかのテストは `/bin/sh` と `lsof` を使うので、Windows では失敗する想定で、対応は不要です。
- 失敗した場合に報告するもの：失敗したテストの名前と、エラーの出力全体。

### 2. 起動と設定ディレクトリのパーミッション

```powershell
node devhub.mjs
```

別のウィンドウで：

```powershell
dir $env:APPDATA\devhub
icacls $env:APPDATA\devhub
```

- 期待：ターミナルに `http://127.0.0.1:4999` が表示されます。`%APPDATA%\devhub\services.json` が作成されています。`icacls` の出力にはあなたのアカウントだけが一覧されます（Users、Everyone、継承されたエントリはなし）。ブラウザーで `http://127.0.0.1:4999` を開くと管理 UI が表示されます。
- 失敗した場合に報告するもの：起動時の出力（特に「Warning: unable to use icacls…」）と、`icacls` の出力全体。

### 3. repos（Orca なしで worktree を取得する）

`%APPDATA%\devhub\services.json` を編集して、次を追加します（パスは自分の repo に置き換えます。複数の worktree が必要なので、先に `git worktree add ..\my-app-feat -b feat` を実行しても構いません）。

```json
"repos": { "my-app": "C:\\Users\\me\\code\\my-app" }
```

ヘッダーの「worktree を更新」を押します。

- 期待：Orca がインストールされていない状態で、ヘッダーの「worktree ソース」ピルに緑の「worktree: git」と表示されます。worktree の切り替えメニューには、メイン checkout とほかの worktree のブランチ名が含まれます。パスは `C:\…` と書かれます。
- バリエーション：`repos` のパスを存在しないフォルダーに変えます。その repo のエラーが表示され、ほかの repo には影響しないはずです。
- 失敗した場合に報告するもの：ヘッダーの通知の全文、`git worktree list --porcelain` の出力、`curl http://127.0.0.1:4999/api/state` の `worktreeSource` と `repoErrors`（先にほかの機密性のあるフィールドを削除しても構いません）。

### 4. サービスの起動と停止

UI でサービスを追加します：`repo` には前の手順のプロジェクトを選び、`cwd` を `.` にし、`cmd` に固定の port で待ち受けるコマンド（たとえば `npm run dev`、または `node -e "require('http').createServer((q,r)=>r.end('ok')).listen(3999)"`）を設定し、`port` にその port を設定します。

1. 「起動」を押します：port が実行中と表示され、ログに出力があるはずです。
2. 「停止」を押します：数秒以内に停止になるはずです。`netstat -ano | findstr :3999` で port が解放されたこと、タスクマネージャーで node／cmd のプロセスが残っていないことを確認します。かかった時間を記録してください。
3. もう一度起動して停止を押し、カウントダウン中に「強制停止」を押します：すぐに終了するはずです。

- 期待（正常停止）：ウィンドウのないコンソールプログラムは `taskkill /T` を受け取らないので、devhub は `stopTimeoutSec` の待機をスキップして強制的に終了させるはずで、10 秒よりはるかに短く済みます。
- 失敗した場合に報告するもの：かかった時間、プロセスが残っているか（`tasklist | findstr node`）、devhub のターミナルの出力とサービスのログ。

### 5. worktree の切り替え

手順 4 のサービスで、別の worktree を選んで「再起動」を押します。

- 期待：同じ port で新しいディレクトリから起動します。ログの先頭の `cwd=` が新しい worktree のパスです。
- 失敗した場合に報告するもの：ログの最初の 5 行と選択したパス（大文字小文字とスラッシュの向きに注意）。

### 6. 外部の使用者の引き継ぎ

別のウィンドウで `node -e "require('http').createServer((q,r)=>r.end('x')).listen(3998)"` を手動で実行し、port 3998 のサービスを追加します。

- 期待：行に「使用中」と表示されます。停止を押すと引き継いで port が解放されます。
- 失敗した場合に報告するもの：`netstat -ano | findstr :3998` と `tasklist /FI "PID eq <pid>" /FO CSV /NH` の出力。

### 7. 80／443 と HTTPS

設定に `proxy.host` と DNS プロバイダーを設定して（[https-proxy.md](https-proxy.md)を参照）、devhub を再起動します。

- 期待：Proxy ピルに「実行中」と表示されます。ブラウザーで `https://<host>/devhub/` が開きます。どの時点でも Windows のファイアウォールの確認は出ません（devhub は `127.0.0.1` にだけバインドするため）。
- 失敗した場合に報告するもの：Proxy ピルのポップオーバーの全文、`.devhub\proxy.log` の最後の 20 行（先に機密データがないことを確認してください）、ファイアウォールの確認が出たかどうか。

### 8. IIS／HTTP.sys が port を使っている（マシンに IIS または HTTP.sys がある場合）

- 期待：Proxy ピルに「Windows のシステムサービスが使用中」と表示され、その文言に `net stop w3svc` と `netsh http show servicestate` が含まれ、devhub は IIS を**停止していません**。
- 失敗した場合に報告するもの：ピルの全文と、`netstat -ano | findstr :443` および `netsh http show servicestate` の出力。

### 9. コンテナ（Podman Desktop と WSL2 がある場合）

コンテナサービスと compose サービスを 1 つずつ追加します（[containers.md](containers.md)を参照）。

- 期待：ヘッダーの Podman ピルに machine の状態が表示されます。machine が停止しているときにコンテナを起動すると、`podman machine start` が自動で実行されます。コンテナの起動／停止とログのストリーミングが機能します。
- 失敗した場合に報告するもの：`podman machine list`、`podman info` の概要、ヘッダーのピルのポップオーバーの全文、devhub のターミナルの出力。

### 10. CLI

```powershell
npm link
devhub status
devhub worktrees
cd C:\Users\me\code\my-app\src      # プロジェクト内の任意のサブディレクトリ
devhub restart --here --reason "PR #60 の動作確認"
```

それぞれを cmd で 1 回、PowerShell で 1 回実行します。大文字小文字の違うパスでも `--here` を 1 回試してください（たとえば `cd c:\users\ME\code\MY-APP`）。

- 期待：`devhub` コマンドが実行されます（npm が `devhub.cmd` を作成します）。`status` と `worktrees` が通常どおり出力されます。`--here` は、パスの大文字小文字やドライブ文字の大文字小文字に関係なく、属する worktree を解決します。
- 失敗した場合に報告するもの：コマンドとその出力全体、`where devhub` と `npm prefix -g`。

### 11. サーバーが agent セッションの Job Object から離れて生き残る

Windows では、Claude Code がセッションのプロセスを Job Object に入れること（閉じるときにまとめて終了）があります。そのため `server start` は、まず WMI 経由でサーバープロセスを作成し（その親はその Job に入っていません）、それが失敗したときだけ detached な spawn にフォールバックします。

1. まずほかの devhub を停止します：`devhub server stop`（または、4999 を使っているものがないことを確認します：`netstat -ano | findstr :4999`）。
2. Claude Code のセッション（devhub plugin がインストール済み）で `/devhub:start` を実行するか、agent に `devhub server start --json` を実行するよう頼みます。
3. 起動の方法とコピーを確認します。

   ```powershell
   Get-Content $env:APPDATA\devhub\server.log -Tail 5
   devhub server status
   dir $env:APPDATA\devhub\runtime
   ```

   期待：`server.log` の末尾に `WMI 脫離啟動失敗，改用 detached spawn` は**含まれません**（ログの文言は中国語で、「WMI による切り離しの起動に失敗したため、detached spawn を使う」という意味です）。`status` に `sourceRoot`（plugin のディレクトリ）と `runtimeRoot`（`%APPDATA%\devhub\runtime\<バージョン>-<ハッシュ>`）が表示され、`runtime` にはバージョンのフォルダーが 1〜2 個だけあります。
4. **Claude Code を完全に閉じ**（新しい会話を始めるだけでなく、ウィンドウとプロセス全体を終了）、10 秒待ってから、新しい PowerShell で確認します。

   ```powershell
   devhub server status
   curl.exe -s -H "X-Devhub: 1" http://127.0.0.1:4999/api/server
   tasklist /FI "IMAGENAME eq node.exe"
   ```

   期待：サーバーはまだ動いています（`status` が、閉じる前と同じ pid で実行中と表示し、`/api/server` が `sourceRoot` と `runtimeRoot` を含む JSON を返します）。
5. サーバーが管理しているサービスでも試します：サービスを起動して手順 4 を繰り返し、サービスがまだ実行中であることを確認します（サービスは devhub が起動したもので、セッションの Job とは無関係です）。
6. 後片付け：`devhub server stop`。

- フォールバックの経路：手順 3 のログに `WMI 脫離啟動失敗…` があると、手順 4 は失敗するかもしれません（サーバーがセッションと一緒に終了します）。そのログの行の理由を報告してください。
- 失敗した場合に報告するもの：`server.log` の最後の 20 行、`devhub server status` の出力、Claude Code のバージョン（`claude --version`）、手順 4 のあとの `tasklist` の出力、`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select ProcessId,ParentProcessId,CommandLine"`（node の親が Claude Code でないことを確認するため）。
