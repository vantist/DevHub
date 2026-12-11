---
title: "Podman / Docker コンテナ"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../containers.md)｜[English](../en/containers.md)

# Podman / Docker コンテナ

コンテナで動くサービス（たとえば PostgreSQL）を、プロセスのサービスと一緒に管理できます。すべてエンジンの CLI（`podman start`、`stop -t`、`kill`、`inspect`、`logs -f`、`compose -p … up -d`）を通して実行します。コマンドは常に引数の配列で、シェルを経由せず、依存パッケージも増えません。

![コンテナサービスの追加：上に必須フィールド、下に折りたたまれたビルドとコンテナのパラメーター](../images/en/container-editor.png)

目次：[設定](#設定)・[Containerfile からビルドする](#containerfile-からビルドする)・[動作](#動作)・[制限事項](#制限事項)

## 設定

サービスの `kind` は `container` または `compose` で、エンジンの既定は `podman` です。Docker を使うには、最上位に `"containerEngine": "docker"` を設定します。フィールド（`container`、`project`、`composeFile`、`readyCmd`、`image`、`createArgs`）と例は [configuration.md](configuration.md#コンテナサービス) を参照してください。

## Containerfile からビルドする

サービスに `build` を設定すると、devhub がイメージをビルドしてコンテナを作成します。設定しない場合は、上記の「既存のコンテナまたはイメージ」モードになります。

```jsonc
"web": { "kind": "container", "container": "my-web", "repo": "my-app", "build": "./web", "port": 8080 }
```

- **最小構成**：`"build": "./web"`。devhub はコンテキスト内で `Containerfile`、次に `Dockerfile` を探します。パスは選択中の worktree からの相対なので、worktree を切り替えるとその worktree の内容でビルドされます。完全な形と `ports`、`environment`、`volumes` は [configuration.md](configuration.md#コンテナサービス) を参照してください。
- **ビルドのタイミング**：起動時に、コンテキストの内容と `file`、`args`、`target` のハッシュを計算し、イメージのラベル `devhub.build-hash` と比べます。同じならスキップし、異なるときかイメージが存在しないときだけビルドします。内容とはファイルの中身のことで（更新時刻は無視）、`<file>.dockerignore`、`.containerignore`、`.dockerignore` に従います（ビルドファイル自体は常に含まれます）。`.git` は除外されます。コンテキストが 20000 ファイルまたは 1 GB を超えると即エラーになるので、`.dockerignore` を追加してください（たとえば `node_modules` を除外します）。
- **再ビルド**：サービス行の「再ビルド」、または `devhub rebuild <service>`（`devhub start／restart --rebuild`）で、常にイメージを再ビルドします。サービスが実行中のときは UI が再起動するかどうかを尋ねます。`--restart` を付けたときだけ古いコンテナを停止して新しいイメージのコンテナに置き換え、付けない場合はビルドだけを行い、次回の起動時に入れ替わります。
- **ログ**：ビルドの出力はサービスのログファイルに書き込まれ、ログパネルにはビルド中とビルド失敗後にそれが表示されます。ビルドが成功してコンテナが動き出すと、コンテナ自身のログが表示されます。失敗した場合はサービスが起動せず、エラーとログで理由がわかります。`restart` も「再ビルドして再起動」も先にビルドし、失敗したときは古いコンテナがそのまま動き続けます。
- **タイムアウトとキャンセル**：1 回のビルドは 20 分までです。ビルド中に「停止」（`devhub stop`）を押すとビルドが終了し、その起動は「ビルドをキャンセルしました」で終わり、コンテナは作成されません。
- **コンテナの削除と再作成**：devhub が作成するコンテナには、ラベル `devhub.managed`、`devhub.service`、`devhub.hash`（イメージ ID とすべての実行パラメーターのハッシュ）が付きます。起動時に、コンテナが停止していて、かつそのハッシュが現在のものと異なる場合（イメージを再ビルドした、`ports`／`environment`／`volumes`／`createArgs` を変更した、別の worktree の相対 volume になった）にだけ、`-f` も `-v` も付けずに `rm` して作り直すため、ボリュームには触れません。**処理するのは、同じサービスに属するこのラベル付きコンテナだけ**です。同じ名前のユーザーのコンテナ（ラベルなし）は、理由を説明して常に拒否し、削除しません。
- **エンジン**：`containerEngine` に従います（既定は podman。Docker は `"containerEngine": "docker"` を設定）。podman machine が動いていない場合は、先に自動で起動します。

## 動作

- **状態**：`ps -a` ですべてのコンテナを一度に取得します（2 秒キャッシュ）。コンテナは動いていても、port、ヘルスチェック、または `healthcheck`（`readyCmd` を含む）がまだ通っていない間は「起動中」と表示されます。compose はメンバーごとにまとめて `n/m running` と表示します（一部だけ動いているときのボタンは「残りを起動」）。状態列にはコンテナのアイコンが付き、稼働時間はコンテナの `StartedAt` から取得します。
- **準備完了**：port があれば port を待ちます。イメージにヘルスチェックがあれば healthy を待ちます。`healthcheck` を設定していれば（`exec` はコンテナ内で実行、`http`／`tcp` はホストから公開 port へ接続）それが通るのを待ちます。タイムアウトは `stackTimeoutSec` に従います。古い `readyCmd` フィールドは `healthcheck.exec` の別名です。その動作と状態の意味は [configuration.md](configuration.md#準備完了モデル) を参照してください。
- **停止**：`stop -t <stopTimeoutSec>` で、停止中はカウントダウンを表示します。「強制停止」は `kill` を使います。再起動は停止してから起動します。compose は `up -d` と `stop` だけを行います。
- **スタック**：コンテナもスタックに参加でき、`dependsOn` のグラフに沿って起動します（`dependsOn` のないメンバーは同時に起動）。状態の導出、「すべて再起動」、競合の保護にも対応しています（コンテナには worktree の区別がないので、worktree は比較しません）。
- **podman machine**：ヘッダーの Podman ピルに machine の状態が表示され、起動と停止ができます。machine が動いていない状態でコンテナを起動すると、devhub がまず `podman machine start` を自動で実行してエンジンを待ち、失敗したら中止して理由を表示します。machine を停止する前にはページ内で確認を求め、一緒に停止するコンテナを一覧します。machine の概念がない Linux や Docker では、これらのボタンは非表示です。
- **ログ**：`podman logs -f --tail 200`（compose は `podman compose logs -f`）をドッキングしたログにパイプします。コンテナが停止するとストリームは終わり、開き直すと再開します。
- **既存のコンテナからインポート**：新しいサービスで「コンテナ」を選んだあと、「既存のコンテナからインポート」を押すと `podman ps -a` の一覧が表示されます。1 つ選ぶと、名前、イメージ、port が入力されます。
- **CLI とアクティビティログ**：`devhub status／start／stop／restart／logs` はコンテナサービスに対応しています（status には種類の列が加わり、コンテナには worktree と pid が表示されません）。コンテナの操作と machine の起動／停止（`machine.start`／`machine.stop`）は、すべてアクティビティログに書き込まれます。
- **削除はしない**：devhub はあなたのコンテナやボリュームを削除せず、`compose down` も提供しません。唯一の例外は [Containerfile からビルドする](#containerfile-からビルドする) で、devhub 自身が作成した古いコンテナ（devhub のラベル付き）だけを削除します。UI の「削除」は設定の項目を消すだけで、イメージやコンテナは消しません。

## コンテナエンジンが停止しているとき

コンテナや compose サービスを起動するとき、devhub はまずエンジンを起動します。

| エンジン | 方法 | 待機の上限 |
|---|---|---|
| podman（macOS、Windows） | `podman machine start` | 3 分 |
| Docker（macOS） | Docker Desktop か OrbStack を開く（現在の docker context に従う） | 3 分 |
| Docker（Windows） | `docker desktop start` | 3 分 |
| Docker（Linux） | `systemctl --user start docker-desktop`。システムの dockerd は sudo が必要なので自分で起動してください | 3 分 |

起動できないかタイムアウトした場合は、エンジンの問題であることを示して起動に失敗します。`DOCKER_HOST` がリモート（`tcp://`、`ssh://`）の場合、ローカルのアプリは開きません。

## 制限事項

ビルド：`secrets`、`ssh`、`cache_from`、マルチプラットフォームなどの高度な `build` フィールドには対応していません（必要なときは自分でビルドして `image` を使ってください）。サービスを停止してもコンテナは自動で削除されません（再作成は次回の起動時だけ）。スタックの再起動は停止してから起動するため、ビルドに失敗したときには古いコンテナがすでに停止しています。エンジンは `containerEngine` の設定だけで選ばれ、podman がなくても Docker へは切り替わりません。devhub がビルドしたイメージは自動では掃除されないので、`podman image prune` を自分で実行してください。

Docker エンジンはコンテナの起動時刻を返さないため、稼働時間の列は空になります。compose の一回限りのコンテナ（初期化ジョブなど、終わると終了するもの）もメンバーとして数えられ、プロジェクトが「一部実行中」と表示されることがあります。`createArgs` は存在しないコンテナを作成するときだけ使われるので、あとから変更するときはエンジン側で自分で処理してください。Windows（WSL バックエンド）の `podman machine` については [windows.md](windows.md) を参照してください。
