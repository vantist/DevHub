// CLI 說明文字（純資料）：`devhub --help` 依類別分組，`devhub <指令> --help` 顯示該指令的子說明。
// subs 同時是 test/cli-parity.test.mjs 驗證「對照表的 CLI 指令真的存在」的依據。

export const GROUPS = ['服務操作', '專案與組合', '服務設定', 'worktree 初始化', '觀察', '保留（claim）', '代理與憑證', '容器引擎', 'devhub 本身'];

/** @type {Record<string,{group:string, summary:string, usage:string[], notes?:string[], subs?:string[]}>} */
export const COMMAND_DOCS = {
  status: { group: '觀察', summary: '服務狀態、port、worktree、pid、執行時間', usage: ['status [服務|組合]'] },
  logs: { group: '觀察', summary: '服務 Log（尾端、自某時間起、持續追蹤）', usage: ['logs <服務> [--tail N] [--since <ISO>] [--follow]'], notes: ['Log 檔由 devhub 或引擎維護，CLI 沒有「清除」：介面的「清除」只清空畫面，不動 Log 檔。'] },
  env: { group: '觀察', summary: '環境快照：服務實際的 cwd、環境變數（敏感值遮蔽）、envFile、工具版本', usage: ['env <服務> [--worktree <路徑> | --here]'], notes: ['程序服務需要 worktree（執行中、已選擇、或用 --worktree／--here 指定）。顯示 envFile／env 合併後的最終值與各自來源、requires 與版本檔偵測到的工具版本是否相符，以及就緒探測；設定有問題時列在 ✘，方便重現。敏感值（名稱含 token、secret、password、key…）以 *** 遮蔽。'] },
  worktrees: { group: '觀察', summary: 'Orca 登錄的 worktree 清單', usage: ['worktrees [--repo <名稱>] [--refresh]'], notes: ['--refresh：略過快取，立即重新向 Orca 取得（等同介面的重新整理）。'] },
  audit: { group: '觀察', summary: '稽核紀錄查詢', usage: ['audit [--actor ui|agent|agent:名稱] [--service <key>] [--since <ISO>] [--limit N]'] },
  start: { group: '服務操作', summary: '啟動服務', usage: ['start <服務...> [--here | --worktree <路徑>] [--no-wait] [--timeout <秒>] [--wait-claim <時間>] [--rebuild] [--takeover] [--switch | --keep-existing]', 'start --here   # 目前 worktree 所屬 repo 的全部服務'], notes: ['--takeover：port 被外部程序占用時接管（先停掉占用者）。', '--switch（或 --force-switch）：組合正在用另一個 worktree 時改切換；--keep-existing：沿用現有 worktree、不切換。兩者都不加遇衝突 exit 3。'] },
  stop: { group: '服務操作', summary: '停止服務', usage: ['stop <服務...> [--takeover] [--force] [--wait-claim <時間>]', 'stop --here'], notes: ['--force：對「正在停止中」的服務強制結束（等同介面的強制停止）；沒有停止中的程序時失敗。'] },
  restart: { group: '服務操作', summary: '重啟服務', usage: ['restart <服務...> [--here | --worktree <路徑>] [--no-wait] [--timeout <秒>] [--wait-claim <時間>] [--rebuild] [--takeover] [--switch | --keep-existing]', 'restart --here   # 目前 repo 全部服務（依角色順序）'] },
  rebuild: { group: '服務操作', summary: '只執行 prestart 建置', usage: ['rebuild <服務> [--restart] [--worktree <路徑> | --here]'] },
  project: { group: '專案與組合', summary: '專案列（同一專案的全部服務）整批操作', subs: ['list', 'start', 'restart', 'stop'], usage: ['project list', 'project start|restart <專案|repo> [--worktree <路徑> | --here] [--no-wait] [--switch | --keep-existing]', 'project stop <專案|repo>'], notes: ['專案 = 介面上的專案列（服務的 label／repo）；寫 repo 名稱則涵蓋該 repo 的全部專案列。'] },
  stack: { group: '專案與組合', summary: '組合（一組服務）管理與啟停', subs: ['list', 'show', 'create', 'update', 'rename', 'delete', 'start', 'stop', 'restart'], usage: ['stack list', 'stack show <名稱>', 'stack create <名稱> [--members a,b,@其他組合 | --from-running | --file <路徑>]', 'stack update <名稱> [--members a,b | --file <路徑>]', 'stack rename <舊名> <新名>', 'stack delete <名稱> --yes', 'stack start|restart <名稱> [--worktree <路徑> | --here] [--no-wait] [--switch | --keep-existing]', 'stack stop <名稱>'], notes: ['--from-running：把目前由 devhub 啟動、執行中的服務（依啟動順序）存成新組合。'] },
  service: { group: '服務設定', summary: '服務設定：查看、新增、修改、刪除、worktree 選擇、匯入容器', subs: ['list', 'show', 'add', 'update', 'delete', 'select', 'containers', 'import-container'], usage: ['service list', 'service show <服務> [--reveal]   # 狀態與完整設定；env／environment／build.args 的值預設遮蔽，--reveal 顯示原值', 'service add [--file <路徑>|stdin] [--set key=value ...]', 'service update <服務> [--file <路徑>|stdin] [--set key=value ...]', 'service delete <服務> --yes', 'service select <服務> (--worktree <路徑> | --here)   # 只改選擇，不啟停', 'service containers   # 引擎上的全部容器', 'service import-container <容器名稱> [--key <key>] [--set key=value ...]'], notes: ['--set 可重複，欄位可用 a.b 指到巢狀（env.PORT=3000）；值能解析成 JSON 就用 JSON，否則當文字，env.* 一律文字。', 'update：只給 --set 時以目前設定為底合併；給 JSON（--file／stdin）時整份取代，再套 --set。', '修改在下次啟動才生效；服務被組合引用或執行中時不能刪除。', '秘密：show 預設把 env 值遮成 ***；存檔拒絕值為 *** 的欄位（會把真實值蓋掉）：用 --reveal 取得原值再編輯，或只用 --set 改單一欄位。'] },
  'worktree-init': { group: 'worktree 初始化', summary: '新 worktree 自動初始化：複製設定檔、相依性（node_modules）連結或安裝', subs: ['show', 'suggest', 'set', 'apply'], usage: ['worktree-init show [<專案>]   # 各專案的設定、主 checkout、各 worktree 是否已初始化', 'worktree-init suggest (<專案> | --here | --all)   # 自動推敲：只列路徑，不讀內容', 'worktree-init set <專案> [--file <路徑>|stdin] [--set copy=[\".env*\"] ...]   # 寫入一個專案的設定；--remove 移除', 'worktree-init set --all [--file <路徑>|stdin] [--overwrite]   # 一次寫入多個專案（輸入可直接用 suggest --all --json 的輸出）', 'worktree-init apply [<專案>] (--worktree <路徑> | --here) [--force]   # 對指定 worktree 手動重做'], notes: ['觸發：第一次在某個 worktree 啟動該專案的服務時（接在 prestart 之前），冪等；主 checkout 不處理。沒設定 worktreeInit 的專案行為與過去完全相同。', '設定（services.json 的 worktreeInit.<專案>）：copy＝gitignore 樣式清單（只複製「git 忽略且符合樣式」的檔案，目的地已存在不覆蓋，不會逃出 worktree，Log 只記路徑）；deps＝[{ path, mode: auto|install|off, cmd? }]，沒設就自動偵測根目錄與各服務 cwd。專案根目錄的 .worktreeinclude（gitignore 語法）也會一併讀取。', 'auto：lockfile 與主 checkout 相同就把 node_modules 連結（Windows 為 junction）到主 checkout，不同就先移除連結再安裝（npm ci --prefer-offline、pnpm install --frozen-lockfile、yarn install --frozen-lockfile／--immutable）；每次啟動前都檢查，切換分支後自動轉換。install＝一律安裝（Next.js／Turbopack 不接受 worktree 外的連結時用）；off＝不處理。dotnet、uv、go 預設只提示建議指令，mode=install 才執行。', 'suggest --all 對每個專案的主 checkout 產生候選；已有設定的專案會標示，set --all 預設略過它們（--overwrite 才覆蓋）。apply 的 --force 會重做複製與連結，並重新安裝本工具先前安裝過的相依性。'] },
  claim: { group: '保留（claim）', summary: '保留服務，避免其他 session 切走', usage: ['claim <服務...|--here> [--ttl 30m] [--wait-claim <時間>] [--worktree <路徑>]', 'claim renew <服務...> [--ttl 30m]'], notes: ['預設 30 分鐘，上限 4 小時。', '--wait-claim：被其他 session 保留時等待（格式同 --ttl：90、30m；上限 30 分鐘），持有者 release 或保留到期後取得並繼續；逾時仍 exit 5。start／stop／restart（含 --here 自動保留）、project、stack 同樣支援。不加時被保留立即 exit 5。輪詢取得（數秒間隔），多個等待者誰先拿到不保證；等待期間不持有保留，Ctrl+C 可直接中斷。JSON 輸出多 waitedMs。'] },
  release: { group: '保留（claim）', summary: '解除自己的保留；--override 解除他人的', usage: ['release [服務...|--here]', 'release <服務...> --override --yes'], notes: ['--override：人工解除其他 session 的保留（等同介面的解除），需要 --yes，並寫入稽核紀錄。只在使用者明說時使用。'] },
  claims: { group: '保留（claim）', summary: '目前所有保留', usage: ['claims'] },
  proxy: { group: '代理與憑證', summary: '內建 HTTPS 代理：狀態、重新綁定、憑證續期、Log', subs: ['status', 'rebind', 'renew', 'logs'], usage: ['proxy status', 'proxy rebind', 'proxy renew --yes', 'proxy logs [--tail N] [--since <ISO>] [--follow]'], notes: ['renew 會向 Let\'s Encrypt 申請憑證，有次數限制（每週 5 張重複憑證），必須 --yes。'] },
  tls: { group: '代理與憑證', summary: '代理與憑證設定面板：查看、測試連線、套用', subs: ['show', 'test', 'apply'], usage: ['tls show', 'tls test [--set key=value ...] [--token-stdin | --token-file <路徑>]', 'tls apply --yes [--set key=value ...] [--token-stdin | --token-file <路徑> | --clear-token] [--reissue]'], notes: ['可設欄位：host、mode（letsencrypt｜local-ca｜custom）、certFile、keyFile（custom 用）、dnsProvider、cfEnvFile、duckdnsEnvFile、certDir、duckdnsSetIp、txtResolvers（JSON）。', 'token 只能從 stdin（--token-stdin）或檔案（--token-file）寫入，不接受命令列參數，也不會輸出；show 只顯示「已設定／未設定」。--clear-token 清除目前供應商的 token。', 'Let\'s Encrypt 模式下，主機名稱或 DNS 供應商變更會重新申請憑證：另加 --reissue 才執行，否則 exit 8。local-ca／custom 不對外申請，不需 --reissue；local-ca 不需要網域與 token。'] },
  ca: { group: '代理與憑證', summary: '本機根 CA（tls.mode=local-ca）：路徑與信任安裝指令', subs: ['path', 'trust'], usage: ['ca path', 'ca trust'], notes: ['trust 只印各平台（macOS、Linux、Windows）把根 CA 加入信任的指令，不自動執行也不提權；私鑰不會顯示。', '尚未啟用 local-ca 時會提示先 tls apply --set mode=local-ca。'] },
  machine: { group: '容器引擎', summary: 'Podman machine：狀態、啟動、停止', subs: ['status', 'start', 'stop'], usage: ['machine status', 'machine start', 'machine stop --yes'], notes: ['stop 會停掉 machine 內所有容器；先列出受影響的容器，必須 --yes。'] },
  plugin: { group: 'devhub 本身', summary: 'plugin 更新：檢查遠端新版、啟用 Claude Code 自動更新', subs: ['check', 'autoupdate'], usage: ['plugin check', 'plugin autoupdate [on|off] [--dry-run]'], notes: ['check：比對遠端與本機 plugin 版本（連線失敗會顯示原因）；只提示，不更新。', 'autoupdate on：在 Claude Code 使用者 settings.json 設定 extraKnownMarketplaces.devhub.autoUpdate = true（冪等、寫入前備份、保留其他設定）；--dry-run 只預覽。'] },
  server: { group: 'devhub 本身', summary: 'devhub 伺服器：啟動、停止、重啟、狀態、自動啟動、token、代理入口', subs: ['start', 'stop', 'restart', 'status', 'autostart', 'token', 'proxy-admin'], usage: ['server start|stop|restart|status [--no-copy] [--force-older]', 'server autostart [on|off]', 'server token [status|on|off|regenerate|url]', 'server proxy-admin [on|off]'], notes: ['start／restart 預設先複製到設定目錄的 runtime/；--no-copy 直接從這份目錄執行。', 'restart 用比執行中舊的 CLI 會被拒絕，確定要降版才加 --force-older。', 'autostart：agent session 開始時自動啟動 devhub（預設 off）。', 'token：管理 API 的選用 token（預設 off，行為與過去相同）；on 產生 0600 的 admin.token，CLI／MCP 自動讀檔帶 X-Devhub-Token，網頁用 token url 的網址登入換 cookie；regenerate 讓舊 token 失效。', 'proxy-admin：off 時代理網域的 /devhub/ 回 404，只能用 http://127.0.0.1:4999（預設 on）。'] },
  mcp: { group: 'devhub 本身', summary: 'MCP server（stdio）：把 CLI 的功能依類別包成 MCP tools', usage: ['mcp'], notes: ['tools（用 action 參數區分子操作）：devhub_ops、devhub_observe、devhub_claim、devhub_project、devhub_stack、devhub_service、devhub_worktree_init、devhub_proxy、devhub_tls、devhub_ca、devhub_machine、devhub_server、devhub_config、devhub_plugin；舊版 devhub_status、devhub_restart 等名稱仍可呼叫。行為、exit code、claim 規則與對應的 CLI 指令一致（內部直接呼叫同一份 CLI 邏輯）。', '活動紀錄的 actor 是 mcp:<client 名稱>；claim 的 session 由 actor 與 cwd 推導，要與 CLI 共用同一個 session 請設 DEVHUB_SESSION。', '需要 --yes 的操作（刪除、--override、TLS 套用、續期…）與 --switch、server restart 在 MCP 改為必填 confirm: true（先取得使用者同意）；不提供寫入 token、logs --follow、service show --reveal（見 docs/cli-parity.md）。'] },
  config: { group: 'devhub 本身', summary: '設定檔路徑與匯出（不含秘密）', subs: ['path', 'export'], usage: ['config path', 'config export'], notes: ['export 會把名稱含 token／secret／password／key／credential／auth 的欄位值遮成 ***；啟動指令字串（cmd）裡手寫的秘密無法偵測，轉貼前自行檢查。'] },
};

const INTRO = `devhub — 控制本機 devhub（預設 http://127.0.0.1:4999，可用 DEVHUB_URL 覆寫）

  <服務> 可寫：key（demoapi）、port（5411 或 :5411）、代理路徑（/demoapi，不分大小寫）、顯示名稱（"Demo API"，不分大小寫）
  純數字一律視為 port；找不到或對應多個服務時列出候選（exit 1）。例：devhub restart 3000 --here`;

const OUTRO = `通用：--json 輸出單一 JSON（失敗為 {ok:false,error}）；--actor <名稱>（或 DEVHUB_ACTOR）標示呼叫者，預設 agent。
破壞性或對外的操作（刪除、續期、停止 machine、覆寫他人 claim、套用 TLS 設定）必須 --yes；非互動模式沒有 --yes 一律拒絕（exit 8）。
exit code：0 成功、1 失敗、2 用法錯誤、3 衝突、4 連不到 devhub、5 被其他 session 保留（可用 --wait-claim 等待；仍不行就回報使用者，不要搶）、6 管理 API 的 port 被非 devhub 的程序占用、7 無法確認 port 上是不是 devhub（稍後重試）、8 需要確認（缺 --yes／--reissue）。
詳細說明：devhub <指令> --help`;

/** `devhub --help`：依類別分組。 */
export function renderHelp() {
  const w = Math.max(...Object.keys(COMMAND_DOCS).map((n) => n.length));
  const body = GROUPS.map((g) => `${g}\n${Object.entries(COMMAND_DOCS).filter(([, d]) => d.group === g).map(([n, d]) => `  ${n.padEnd(w)}  ${d.summary}`).join('\n')}`).join('\n\n');
  return `${INTRO}\n\n${body}\n\n${OUTRO}`;
}

/** `devhub <指令> --help`；未知指令回傳 null。 */
export function renderCommandHelp(name) {
  const d = COMMAND_DOCS[name];
  if (!d) return null;
  return [`devhub ${name} — ${d.summary}`, '', ...d.usage.map((u) => `  devhub ${u}`), ...(d.notes?.length ? ['', ...d.notes.map((n) => `  ${n}`)] : [])].join('\n');
}
