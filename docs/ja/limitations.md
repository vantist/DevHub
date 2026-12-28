---
title: "制限"
---

[← README に戻る](../../README.ja.md)｜[ドキュメント一覧](README.md)｜[繁體中文](../limitations.md)｜[English](../en/limitations.md)

# 制限

<dl class="limits">
<dt>プラットフォーム</dt>
<dd>macOS、Linux、Windows で動作します。Windows には SIGTERM がないため、ウィンドウのないコンソールのサービスは穏やかに停止できず、devhub は常に <code>taskkill /T /F</code> でプロセスツリーを終了させます。実機の Windows での完全な検証もまだ必要です。Windows では IIS／HTTP.sys が 443/80 を占有していることがあり、devhub は理由を説明しますが、IIS を自動で止めることはありません。</dd>
<dt>worktree</dt>
<dd>worktree は常に <code>git worktree list</code> から取得し、Orca は名前を補うだけで、Orca がなくてもすべて使えます。devhub が認識するのは把握している repo だけです：設定の <code>repos</code>、エージェントが devhub を呼び出したことのある repo（自動検出、devhub の状態にのみ記録）、サービスが使った worktree、Orca のプロジェクト。それ以外の repo は管理画面の「repo リスト」か <code>devhub repo add</code> で追加します。git ソースには Orca の「アーカイブ」がなく、<code>git worktree prune</code> 後に消えます。</dd>
<dt>依存とヘルスチェック</dt>
<dd>依存条件は <code>service_started</code> と <code>service_healthy</code> だけで、<code>service_completed_successfully</code> はまだ対応していません。ヘルスチェックは誰かが状態を問い合わせたとき（UI を開いている、または CLI／API の呼び出し）にだけ確認し、unhealthy は表示のみで、自動再起動（<code>restart</code> ポリシー）はありません。</dd>
<dt>ツールバージョン</dt>
<dd>再現できる環境は <code>envFile</code> とツールバージョンの<em>確認</em>だけです。インストール、バージョンの切り替え、ツールチェーンの固定は行いません（それには devenv、mise、asdf を使ってください）。バージョンは devhub 起動時の <code>PATH</code> から取得するため、切り替えたら devhub を再起動してください。<code>envFile</code> は変数展開をせず、プロセスのサービスにだけ対応します。自動検出したバージョンファイルは警告だけで、<code>global.json</code> の rollForward は「同じメジャーで、それより低くない」と近似しています。</dd>
<dt>MCP</dt>
<dd>MCP サーバーはグループ化された 17 のツールです（サービス、スタック、設定、プロキシ、TLS などをカバー）。token の書き込み、<code>logs --follow</code>、<code>service show --reveal</code>（MCP は常に秘密をマスク）は意図的に省いており、同意が必要な操作には <code>confirm</code> が必要です。Claude Code、Codex、Antigravity の plugin はいずれも自動で登録し、約 0.147.0 より前の Codex だけが設定を手動で追加する必要があります。</dd>
<dt>AI 提案</dt>
<dd>Codex は <code>--ignore-user-config</code> で実行し、<code>config.toml</code> を読みません（モデルや provider などは Codex の既定値）。Antigravity は一時的な設定ディレクトリで実行し、あなたの <code>settings.json</code>、<code>mcp_config.json</code>、plugin を読みません（モデルは Antigravity の既定値）。これは Antigravity のヘルプに載っていない <code>--gemini_dir</code> パラメーターに頼っているため検出時に実際に試し、将来のバージョンで使えなくなったら「MCP を分離できません」と表示して使用を拒否します。ログの秘密のマスクはよくある書き方だけが対象です。</dd>
<dt>ブラウザー通知</dt>
<dd>ブラウザー通知は管理画面のタブが開いている間だけ動作します（service worker もサーバープッシュもありません）。バックグラウンドのタブはブラウザーがタイマーを間引くため（Chrome は約 5 分後に 1 分に 1 回になります）、通知が最大 1 分遅れることがあります。https か localhost が必要です。</dd>
<dt>管理 API</dt>
<dd>管理 API は既定では token がありません。守りは、127.0.0.1 だけにバインドすること、Host／Origin／<code>Sec-Fetch-Site</code> の確認、独自ヘッダー、CSP で、ブラウザー上のほかの Web サイトを防ぎます。同じマシン上のほかのプロセスやユーザー、プロキシのドメインとオリジンを共有するほかの開発サイトは、それでも呼び出せます。それを防ぐには <code>server.requireToken</code>（固定の token が 1 つで、アカウント、ロール、有効期限はありません）を有効にし、<code>server.adminViaProxy</code> をオフにします。どちらも既定ではオフなので、共用ホストでは既定のままはおすすめしません。token の Cookie は port に関係なくホスト名に限定されます。</dd>
<dt>秘密のマスク</dt>
<dd>サービス設定の env の値は、API と CLI では既定でマスクされます（フィールド名と URL 内の認証情報で判断するため、名前が秘密らしくない値はマスクされません）。ただし <code>--reveal</code> に追加の認可はなく、API を呼べる人なら誰でも元の値を取得できます。</dd>
<dt>更新</dt>
<dd>新バージョンの通知は、リモートの <code>main</code> にあるバージョン番号とコアのバージョンを比べるだけで、自動で更新や再起動をすることはありません。コアが変わる更新では今でも devhub サーバーの再起動が必要で、その間プロキシと管理画面は数秒間つながらなくなります（管理中のサービスには影響しません）。再起動時の管理プロセスの引き継ぎは、実機の Windows ではまだ検証されていません。オフライン中の単発の失敗は表示されず、3 回続けて失敗したときだけヘッダーに表示されます。</dd>
<dt>コンテナのビルド</dt>
<dd>コンテナのビルドは <code>context</code>、<code>file</code>、<code>args</code>、<code>target</code> だけに対応し、secret、ssh、マルチプラットフォームには対応しません。変更は内容のハッシュで検出します。コンテキストが大きすぎる（2 万ファイルまたは 1 GB 超）場合は、先に <code>.dockerignore</code> を追加してください。エンジン（podman または Docker）は設定からのみ選び、自動のフォールバックはなく、devhub がビルドしたイメージは自動では片付けません。</dd>
<dt>プロキシ</dt>
<dd>プロキシは意図的に小さくしてあります。ブラウザー側は HTTP/2、バックエンドへは常に HTTP/1.1 で、HTTP/3 はありません。ルートごとの複数のアップストリーム（負荷分散）、圧縮、キャッシュもなく、HTTP/2 上の WebSocket は転送されません（HTTP/1.1 を使います）。</dd>
<dt>サブドメイン</dt>
<dd>サブドメインのルートには <code>*.ホスト名</code> をカバーする証明書が必要です。ローカル CA は含みますが、Let's Encrypt モードでは devhub は単一のホスト名の証明書だけを申請し、ワイルドカードは扱いません。サブドメインを使うには、ローカル CA に切り替えるか、自前のワイルドカード証明書を使ってください。</dd>
<dt>ローカル CA</dt>
<dd>ローカル CA は単一の <code>proxy.host</code> とそのサブドメインだけに発行します。ルート CA の信頼は自分でインストールし（devhub はコマンドを表示するだけで、権限を昇格させません）、失効やローテーションはありません。Let's Encrypt モードが対応するのは Cloudflare と DuckDNS だけです。</dd>
<dt>ワークスペースのロックはアクセス制御ではありません</dt>
<dd><code>git worktree lock</code> そのものです。<code>rm -rf</code> と <code>git worktree remove -f -f</code> は止められず、誰でも <code>git worktree unlock</code> できます。固定パスの調査は文字列の照合で、サービス設定とそこから直接呼ぶスクリプトだけを見ます。</dd>
</dl>
