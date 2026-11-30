// devhub MCP server（stdio）：依類別分組的 tool（devhub_ops、devhub_service…），用 `action` 區分子操作；每個 action 組出 CLI 參數後直接呼叫 cli.mjs 的 main（--json），
// 行為、exit code 與 claim 規則因此和 CLI 完全一致。協定只實作 tools（initialize、ping、tools/list、tools/call），逐行 JSON-RPC；零依賴，plugin 不必 npm install。
// 用官方 @modelcontextprotocol/sdk 的 client 驗證（test/mcp.test.mjs，devDependency）。CLI 與 MCP 的對照見 docs/cli-parity.md（test/cli-parity.test.mjs 強制）。
import readline from 'node:readline';
import { readVersion, ROOT } from './serverctl.mjs';
import { parseDuration } from './cliutil.mjs';

const LATEST = '2025-06-18';
const SUPPORTED = [LATEST, '2025-03-26', '2024-11-05'];
/** 單次 tool 呼叫的總上限（毫秒）：CLI 內部另有各自的等待逾時，這裡是最後防線。 */
export const CALL_LIMIT_MS = 40 * 60_000;
/** waitClaim 的 MCP 端上限（秒）：MCP client 常有數十秒到數分鐘的呼叫逾時，等太久 client 先放棄、結果卻在背景才取得保留。 */
export const MCP_WAIT_CLAIM_MAX_SEC = 5 * 60;
const JSON_INPUT_LIMIT = 256 * 1024;

const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const int = (description) => ({ type: 'integer', minimum: 1, description });
const strs = (description, maxLength = 200) => ({ type: 'array', items: { type: 'string', maxLength }, description });

/** 全部 tool 共用的參數定義；每個 action 只列自己適用的參數名稱（工具說明與 inputSchema 會自動標出適用的 action）。 */
const P = {
  services: strs('服務：key、port（5411 或 :5411）、代理路徑（/demoapi）或顯示名稱；省略時搭配 here'),
  service: str('服務：key、port、代理路徑或顯示名稱（audit 篩選用 key）'),
  name: str('專案、repo 或組合名稱'),
  newName: str('新名稱'),
  container: str('引擎上的容器名稱'),
  key: str('新服務的 key；省略時由容器名稱推導'),
  here: bool('以呼叫端目前 worktree（cwd）所屬 repo 為範圍'),
  worktree: str('指定 worktree 路徑（與 here 擇一）'),
  wait: bool('等服務就緒；false 只受理（預設 true）'),
  timeout: int('等待秒數（預設 120）'),
  switch: bool('組合正在用另一個 worktree 時改切換（需 confirm）'),
  keepExisting: bool('沿用現有 worktree、不切換'),
  takeover: bool('port 被外部程序占用時接管（會停掉占用者）'),
  rebuild: bool('先執行 prestart 建置'),
  force: bool('強制結束「正在停止中」的服務'),
  restart: bool('建置後重啟服務'),
  waitClaim: str('被其他 session 保留時等待多久再放棄，例：30、90、2m（上限 5 分鐘；建議 ≤ 120 秒，並小於 MCP client 的呼叫逾時）；持有者 release 或保留到期後自動取得並繼續，逾時仍 exit 5。省略＝不等待'),
  ttl: str('例：90、30m、2h（預設 30 分鐘，上限 4 小時）'),
  renew: bool('延長既有保留（需 services）；等同 action=renew'),
  override: bool('解除「他人」的保留（需 confirm；只在使用者明說時）'),
  tail: int('行數（預設 50）'),
  since: str('ISO 時間：只回傳此時間之後'),
  limit: int('最多幾筆（預設 50）'),
  repo: str('專案（repo）名稱：worktrees 只列此 repo；worktree_init 為要操作的專案'),
  all: bool('對所有專案一起處理（逐一讀各專案主 checkout 的路徑，不讀檔案內容）'),
  remove: bool('移除該專案的 worktreeInit 設定'),
  overwrite: bool('all 寫入時也覆蓋已有設定的專案（預設略過）'),
  initForce: bool('重做已完成的複製與連結，並重新安裝本工具先前安裝過的相依性'),
  refresh: bool('略過快取，立即向 Orca 重新取得'),
  actor: str('篩選操作者：ui、agent、mcp 或 agent:名稱'),
  members: strs('組合成員：服務 key，或 @其他組合；陣列順序即啟動順序'),
  fromRunning: bool('把目前由 devhub 啟動、執行中的服務存成組合（不可與 members 並用）'),
  set: strs('欄位設定 key=value（a.b 指到巢狀；值能解析成 JSON 就用 JSON，env.* 一律文字）；可重複', 1000),
  json: { type: 'object', description: '整份 JSON 輸入（等同 CLI 的 --file／stdin）；update 時整份取代，再套 set' },
  reissue: bool('允許重新申請憑證（Let\'s Encrypt 模式下主機名稱或供應商變更時必要）'),
  value: { type: 'string', enum: ['on', 'off'], description: 'on／off；省略＝只查詢目前狀態' },
  dryRun: bool('只預覽，不寫入'),
  lang: { type: 'string', enum: ['zh', 'en'], description: '更新內容的語言：zh（預設）或 en' },
  confirm: bool('使用者已明確同意此操作時才傳 true；沒取得同意前不要傳，缺少時回錯誤'),
  op: { type: 'string', enum: ['list', 'add', 'remove', 'set', 'clear'], description: '定時重啟時間的操作：list 查看、add 加入、remove 移除、set 整份取代、clear 清空（clear 與 list 不需要 times）' },
  times: strs('重啟時間 HH:MM（24 小時制、伺服器本機時間），可一次多個，例：["04:00", "13:30"]；已存在的 add、不存在的 remove 會被忽略（冪等）', 20),
  cwd: str('呼叫端的工作目錄；省略時用 MCP server 的 cwd（here 以它找 worktree）'),
};

/** 參數 → CLI 旗標。值一律用 `--名稱=值` 的寫法，開頭是 - 的值不會被當成旗標。 */
const flag = (f) => (v) => (v ? [`--${f}`] : []);
const val = (f) => (v) => [`--${f}=${v}`];
const FLAG = {
  here: flag('here'), worktree: val('worktree'), wait: (v) => (v === false ? ['--no-wait'] : []), timeout: val('timeout'),
  switch: flag('switch'), keepExisting: flag('keep-existing'), takeover: flag('takeover'), rebuild: flag('rebuild'), force: flag('force'), restart: flag('restart'),
  waitClaim: val('wait-claim'), ttl: val('ttl'), override: flag('override'), tail: val('tail'), since: val('since'), limit: val('limit'), repo: val('repo'), refresh: flag('refresh'), all: flag('all'), remove: flag('remove'), overwrite: flag('overwrite'), initForce: flag('force'),
  actor: val('actor'), service: val('service'), key: val('key'), fromRunning: flag('from-running'), reissue: flag('reissue'), dryRun: flag('dry-run'), lang: val('lang'),
  members: (v) => [`--members=${v.join(',')}`], set: (v) => v.map((x) => `--set=${x}`), json: () => ['--file=-'],
};

const TGT = ['here', 'worktree'];
const LAUNCH = [...TGT, 'wait', 'timeout', 'waitClaim', 'switch', 'keepExisting'];
const switchConsent = (a) => (a.switch ? '--switch 會把組合正在用的 worktree 換成另一個，可能中斷其他人的工作' : null);
const yes = (what) => () => what;

/** action 定義：doc 說明、params 適用參數（旗標依此順序輸出）、cmd 基礎 CLI 參數、pos 位置參數、names 放在 `--` 之後的服務名稱、required 必填、consent 需使用者同意時回傳說明、yes 同意後是否補 --yes、lines 結果文字用 lines。 */
const A = (doc, params = [], o = {}) => ({ doc, params, ...o });
const launch = (cmd, doc) => A(doc, ['name', ...LAUNCH, 'confirm'], { cmd, pos: ['name'], required: ['name'], consent: switchConsent, yes: false });

/** 分組 tool。destructive：action 含停止、刪除、覆寫等會影響環境的操作；readOnly：全部 action 唯讀。 */
export const TOOLS = [
  { name: 'devhub_ops', destructive: true, summary: '服務操作：啟動、停止、重啟、重新建置。here 時自動 claim 這些服務；失敗時回傳含失敗服務的 Log 尾端。--switch 會換掉組合正在用的 worktree，需 confirm（先取得使用者同意）。',
    actions: {
      start: A('啟動服務（已在執行則略過）', ['services', ...LAUNCH, 'takeover', 'rebuild', 'confirm'], { cmd: ['start'], names: 'services', consent: switchConsent, yes: false }),
      restart: A('重啟服務並等待就緒', ['services', ...LAUNCH, 'takeover', 'rebuild', 'confirm'], { cmd: ['restart'], names: 'services', consent: switchConsent, yes: false }),
      stop: A('停止服務；不會停止 devhub 本身', ['services', ...TGT, 'takeover', 'force', 'waitClaim'], { cmd: ['stop'], names: 'services' }),
      rebuild: A('只執行 prestart 建置（容器為重建映像）', ['service', 'restart', ...TGT], { cmd: ['rebuild'], pos: ['service'], required: ['service'] }),
    } },
  { name: 'devhub_observe', readOnly: true, summary: '觀察（唯讀）：服務狀態、Log 尾端（不支援持續追蹤，用 since 輪詢）、環境快照（敏感值遮蔽）、worktree 清單、稽核紀錄。',
    actions: {
      status: A('服務與組合的狀態、port、worktree、pid、執行時間；省略 service＝全部', ['service'], { cmd: ['status'], pos: ['service'] }),
      logs: A('服務 Log 的尾端', ['service', 'tail', 'since'], { cmd: ['logs'], pos: ['service'], required: ['service'], lines: true }),
      env: A('環境快照：實際的 cwd、環境變數、envFile、工具版本檢查與就緒探測；起不來時先看這個', ['service', ...TGT], { cmd: ['env'], pos: ['service'], required: ['service'] }),
      worktrees: A('Orca 登錄的 worktree 清單', ['repo', 'refresh'], { cmd: ['worktrees'] }),
      audit: A('稽核紀錄查詢（actor 篩選、service 為 key）', ['actor', 'service', 'since', 'limit'], { cmd: ['audit'] }),
    } },
  { name: 'devhub_claim', destructive: true, summary: '保留（claim）：避免其他 session 切走你的服務（預設 30 分鐘，上限 4 小時）。省略 action 時為 claim（舊版相容；renew:true 等同 renew）。release 的 override 解除他人的保留，需 confirm（先取得使用者同意）；被他人保留時（exit 5）不要搶：可用 waitClaim 等待（上限 5 分鐘），仍不行就回報使用者。',
    optionalAction: true,
    actions: {
      claim: A('保留服務；被他人保留時可用 waitClaim 等待', ['services', ...TGT, 'ttl', 'waitClaim', 'renew'], { cmd: ['claim'], names: 'services' }),
      renew: A('延長自己的保留', ['services', ...TGT, 'ttl'], { cmd: ['claim', 'renew'], names: 'services', required: ['services'] }),
      release: A('解除自己的保留；override 解除他人的', ['services', ...TGT, 'override', 'confirm'], { cmd: ['release'], names: 'services', consent: (a) => (a.override ? '--override 會解除其他 session 的保留（寫入稽核紀錄），擁有者或其他 agent 的工作可能被切走' : null) }),
      list: A('目前所有保留與持有者', [], { cmd: ['claims'] }),
    } },
  { name: 'devhub_project', destructive: true, summary: '專案列（同一專案的全部服務）整批操作。--switch 需 confirm（先取得使用者同意）。',
    actions: {
      list: A('專案清單', [], { cmd: ['project', 'list'] }),
      start: launch(['project', 'start'], '整批啟動（name 為專案或 repo）'),
      restart: launch(['project', 'restart'], '整批重啟'),
      stop: A('整批停止', ['name', 'waitClaim'], { cmd: ['project', 'stop'], pos: ['name'], required: ['name'] }),
    } },
  { name: 'devhub_stack', destructive: true, summary: '組合（一組服務）：清單、建立、修改、改名、刪除、啟停。delete 與 --switch 需 confirm（先取得使用者同意）。',
    actions: {
      list: A('組合清單', [], { cmd: ['stack', 'list'] }),
      show: A('組合成員與狀態', ['name'], { cmd: ['stack', 'show'], pos: ['name'], required: ['name'] }),
      create: A('建立組合：給 members、fromRunning 或 json 其中之一', ['name', 'members', 'fromRunning', 'json'], { cmd: ['stack', 'create'], pos: ['name'], required: ['name'] }),
      update: A('修改成員與順序（members 或 json）', ['name', 'members', 'json'], { cmd: ['stack', 'update'], pos: ['name'], required: ['name'] }),
      rename: A('改名', ['name', 'newName'], { cmd: ['stack', 'rename'], pos: ['name', 'newName'], required: ['name', 'newName'] }),
      delete: A('刪除組合（無法還原）', ['name', 'confirm'], { cmd: ['stack', 'delete'], pos: ['name'], required: ['name'], consent: (a) => `刪除組合 ${a.name}（從設定檔移除，無法還原）` }),
      start: launch(['stack', 'start'], '啟動組合'),
      restart: launch(['stack', 'restart'], '重啟組合'),
      stop: A('停止組合', ['name', 'waitClaim'], { cmd: ['stack', 'stop'], pos: ['name'], required: ['name'] }),
    } },
  { name: 'devhub_service', destructive: true, summary: '服務設定：查看、新增、修改、刪除、選擇 worktree、定時重啟時間、匯入容器。定時重啟：每天在指定時間自動重啟執行中的服務（例如授權每日到期的開發伺服器），用 restart-at 增刪查，例：{action:"restart-at", service:"api", op:"add", times:["04:00","13:30"]}。show 一律遮蔽 env 與秘密值（沒有 reveal）；delete 需 confirm（先取得使用者同意）。修改在下次啟動才生效。',
    actions: {
      list: A('服務清單', [], { cmd: ['service', 'list'] }),
      show: A('狀態與完整設定（env、environment、build.args 的值遮成 ***）', ['service'], { cmd: ['service', 'show'], pos: ['service'], required: ['service'] }),
      add: A('新增服務（json 整份，或 set 逐欄）', ['set', 'json'], { cmd: ['service', 'add'] }),
      update: A('修改服務：只給 set＝以目前設定合併；給 json＝整份取代再套 set', ['service', 'set', 'json'], { cmd: ['service', 'update'], pos: ['service'], required: ['service'] }),
      delete: A('刪除服務（無法還原；被組合引用或執行中時拒絕）', ['service', 'confirm'], { cmd: ['service', 'delete'], pos: ['service'], required: ['service'], consent: (a) => `刪除服務 ${a.service}（從設定檔移除，無法還原）` }),
      select: A('只改選擇的 worktree，不啟停（here 或 worktree 必填其一）', ['service', ...TGT], { cmd: ['service', 'select'], pos: ['service'], required: ['service'] }),
      'restart-at': A('定時重啟時間（每天、伺服器本機時間；只有服務執行中才重啟，被他人保留時略過並記錄）：op=add 加入、remove 移除、set 整份取代、clear 清空、list 查看，times 可一次給多個；立即生效，不必重啟服務', ['service', 'op', 'times'], { cmd: ['service', 'restart-at'], pos: ['service', 'op'], names: 'times', required: ['service', 'op'] }),
      containers: A('引擎上的全部容器', [], { cmd: ['service', 'containers'] }),
      'import-container': A('把現有容器匯入為服務', ['container', 'key', 'set'], { cmd: ['service', 'import-container'], pos: ['container'], required: ['container'] }),
    } },
  { name: 'devhub_worktree_init', destructive: true, summary: '新 worktree 自動初始化：第一次在某個 worktree 啟動服務時，從專案主 checkout 複製「git 忽略且符合樣式」的設定檔，並讓 node_modules 在 lockfile 與主 checkout 相同時連結過去、不同時實際安裝；選填 run（專案層或服務層的指令清單）在其後每個 worktree 執行一次，處理複製不了的本機專用設定（例：skip-worktree 的追蹤檔，用 DEVHUB_MAIN_CHECKOUT／DEVHUB_WORKTREE 環境變數）。流程：suggest（all 一次看所有專案，只列路徑）→ 檢視 → set（json 為 { 設定 } 或 all 時 { 專案: 設定 }，也可直接用 suggest 的輸出）→ apply（對現有 worktree 手動重做）。已有設定的專案不會被自動覆蓋。',
    actions: {
      show: A('各專案的設定、主 checkout、各 worktree 的初始化紀錄；省略 repo＝全部', ['repo'], { cmd: ['worktree-init', 'show'], pos: ['repo'] }),
      suggest: A('自動推敲：依已設定的服務，只看各服務 cwd 與 envFile 範圍內被 git 忽略的設定檔候選與相依性（只列路徑；沒有服務的專案不列）；service（單一服務）、repo、here 或 all 擇一', ['repo', 'service', 'here', 'worktree', 'all'], { cmd: ['worktree-init', 'suggest'], pos: ['repo'] }),
      set: A('寫入設定：repo＋json（或 set 逐欄；只給 set 時以目前設定合併），或 all＋json 一次多個專案；remove 移除（專案層；服務層設定（copy、deps、run）寫在服務的 worktreeInit，用 devhub_service update）', ['repo', 'here', 'worktree', 'all', 'set', 'json', 'remove', 'overwrite'], { cmd: ['worktree-init', 'set'], pos: ['repo'] }),
      apply: A('對指定 worktree 手動重做初始化（worktree 或 here 必填其一；repo 省略時由 worktree 推導）', ['repo', ...TGT, 'initForce'], { cmd: ['worktree-init', 'apply'], pos: ['repo'] }),
    } },
  { name: 'devhub_proxy', destructive: true, summary: '內建 HTTPS 代理：狀態、重新綁定 443／80、憑證續期、Log 尾端（不支援持續追蹤）。renew 向 Let\'s Encrypt 申請憑證（有次數限制），需 confirm（先取得使用者同意）。',
    actions: {
      status: A('代理狀態', [], { cmd: ['proxy', 'status'] }),
      rebind: A('重新綁定 443／80', [], { cmd: ['proxy', 'rebind'] }),
      renew: A('憑證續期', ['confirm'], { cmd: ['proxy', 'renew'], consent: yes('續期會向 Let\'s Encrypt 申請新憑證，有次數限制（每週 5 張重複憑證）') }),
      logs: A('代理 Log 的尾端', ['tail', 'since'], { cmd: ['proxy', 'logs'], lines: true }),
    } },
  { name: 'devhub_tls', destructive: true, summary: '代理與憑證設定：查看、測試連線、套用。不處理 DNS 供應商 token（Cloudflare、DuckDNS）：token 只能由使用者本人在管理介面輸入（https://<代理網域>/devhub/ 或 http://127.0.0.1:4999 → 右上角「設定」→ 憑證 Let\'s Encrypt → DNS 供應商 → token 欄位）；agent 不索取、不經手，也不要請使用者把 token 貼進對話。show 顯示 token「已設定／未設定」並附輸入位置，缺少或錯誤時（test、proxy status）的訊息也帶同一段指引，直接轉告使用者即可。apply 改寫代理設定並可能重新申請憑證，需 confirm（先取得使用者同意）。',
    actions: {
      show: A('設定與 token「已設定／未設定」（不含 token 內容）', [], { cmd: ['tls', 'show'] }),
      test: A('以 set 的設定測試連線（不寫入）', ['set'], { cmd: ['tls', 'test'] }),
      apply: A('套用設定', ['set', 'reissue', 'confirm'], { cmd: ['tls', 'apply'], consent: yes('套用 TLS 設定會改寫 devhub 設定檔，並可能重新申請憑證') }),
    } },
  { name: 'devhub_ca', readOnly: true, summary: '本機根 CA（tls.mode=local-ca，唯讀）：路徑與各平台的信任安裝指令（只印指令，不執行；要使用者自行執行）。',
    actions: {
      path: A('根 CA 憑證路徑', [], { cmd: ['ca', 'path'] }),
      trust: A('各平台把根 CA 加入信任的指令與 SHA-256', [], { cmd: ['ca', 'trust'] }),
    } },
  { name: 'devhub_machine', destructive: true, summary: 'Podman machine：狀態、啟動、停止。stop 會停掉 machine 內所有容器，需 confirm（先取得使用者同意並列出受影響的容器）。',
    actions: {
      status: A('machine 狀態與執行中的容器', [], { cmd: ['machine', 'status'] }),
      start: A('啟動 machine', [], { cmd: ['machine', 'start'] }),
      stop: A('停止 machine（停掉所有容器）', ['confirm'], { cmd: ['machine', 'stop'], consent: yes('停止 podman machine 會停掉 machine 內所有容器') }),
    } },
  { name: 'devhub_server', destructive: true, summary: 'devhub 伺服器本身：狀態、啟動、停止、重啟、自動啟動、代理網域管理入口。不處理管理 API token（`devhub server token`，CLI 專屬，與 DNS 供應商 token 是兩回事）。啟動與停止只在使用者要求時；restart 需 confirm（先取得使用者同意）；停止或重啟期間其他 tool 會連不到（exit 4）。',
    actions: {
      status: A('是否執行、pid、版本、核心版本與是否建議重啟', [], { cmd: ['server', 'status'] }),
      start: A('背景啟動 devhub 伺服器', ['timeout'], { cmd: ['server', 'start'] }),
      stop: A('只停 devhub 本身，它管理的服務維持原狀', [], { cmd: ['server', 'stop'] }),
      restart: A('先停再啟動（核心有變更時才需要）', ['confirm'], { cmd: ['server', 'restart'], consent: yes('重啟 devhub 伺服器會短暫中斷代理與管理介面（受管服務不受影響）'), yes: false }),
      autostart: A('agent session 開始時自動啟動；省略 value＝查詢', ['value'], { cmd: ['server', 'autostart'], pos: ['value'] }),
      'proxy-admin': A('代理網域的 /devhub/ 管理入口開關；省略 value＝查詢', ['value'], { cmd: ['server', 'proxy-admin'], pos: ['value'] }),
    } },
  { name: 'devhub_config', readOnly: true, summary: 'devhub 設定檔（唯讀）：路徑與匯出（名稱含 token、secret、password 等的欄位值遮成 ***；cmd 字串內手寫的秘密偵測不到，轉貼前自行檢查）。',
    actions: {
      path: A('設定檔位置', [], { cmd: ['config', 'path'] }),
      export: A('目前設定（不含秘密）', [], { cmd: ['config', 'export'] }),
    } },
  { name: 'devhub_plugin', summary: 'devhub plugin 更新：檢查遠端新版、Claude Code 自動更新設定。autoupdate on／off 會改使用者的 settings.json（寫入前備份），只在使用者明說時執行；dryRun 只預覽。',
    actions: {
      check: A('比對遠端與本機 plugin 版本（只提示，不更新）；有新版時回傳 changes（各版更新內容，新到舊）', ['lang'], { cmd: ['plugin', 'check'] }),
      autoupdate: A('查詢或設定自動更新；省略 value＝查詢', ['value', 'dryRun'], { cmd: ['plugin', 'autoupdate'], pos: ['value'] }),
    } },
];

/** 舊版 tool 名稱（向下相容，不列在 tools/list）：等同分組 tool 的某個 action，只接受當年的參數（加 confirm 讓需同意的情況可用）。 */
export const ALIASES = [
  ['devhub_status', 'devhub_observe', 'status', ['service', 'cwd']],
  ['devhub_env', 'devhub_observe', 'env', ['service', 'here', 'worktree', 'cwd']],
  ['devhub_logs', 'devhub_observe', 'logs', ['service', 'tail', 'since', 'cwd']],
  ['devhub_restart', 'devhub_ops', 'restart', ['services', 'here', 'worktree', 'cwd', 'wait', 'timeout', 'switch', 'keepExisting', 'takeover', 'rebuild', 'confirm']],
  ['devhub_start', 'devhub_ops', 'start', ['services', 'here', 'worktree', 'cwd', 'wait', 'timeout', 'switch', 'keepExisting', 'takeover', 'rebuild', 'confirm']],
  ['devhub_stop', 'devhub_ops', 'stop', ['services', 'here', 'worktree', 'cwd', 'takeover', 'force']],
  ['devhub_release', 'devhub_claim', 'release', ['services', 'here', 'worktree', 'cwd']],
  ['devhub_claims', 'devhub_claim', 'list', ['cwd']],
].map(([name, of, action, only]) => ({ name, of, action, only }));

/** tool 名稱（含舊名）→ { tool, action?, only? }；找不到回傳 null。 */
export function resolve(name) {
  const tool = TOOLS.find((t) => t.name === name);
  if (tool) return { tool };
  const al = ALIASES.find((x) => x.name === name);
  return al ? { tool: TOOLS.find((t) => t.name === al.of), action: al.action, only: new Set(al.only) } : null;
}

/** tool 的 properties：action 加上各 action 用到的參數；說明自動標出適用的 action。 */
function propsOf(tool) {
  const acts = Object.keys(tool.actions), used = new Set(['cwd']);
  for (const a of Object.values(tool.actions)) a.params.forEach((k) => used.add(k));
  const props = { action: { type: 'string', enum: acts, description: tool.optionalAction ? `子操作（省略＝claim）` : '子操作' } };
  for (const k of Object.keys(P)) {
    if (!used.has(k)) continue;
    const on = acts.filter((a) => tool.actions[a].params.includes(k));
    props[k] = { ...P[k], description: k === 'cwd' || on.length === acts.length ? P[k].description : `${P[k].description}（適用：${on.join('、')}）` };
  }
  return props;
}

const descriptionOf = (tool) => `${tool.summary}\n${Object.entries(tool.actions).map(([n, a]) => `- ${n}：${a.doc}｜參數：${a.params.filter((k) => k !== 'confirm').join('、') || '無'}${a.required?.length ? `｜必填：${a.required.join('、')}` : ''}${a.params.includes('confirm') ? '｜需使用者同意時 confirm:true' : ''}`).join('\n')}`;

/** MCP tools/list 的內容（舊名不列出，仍可呼叫）。 */
export const toolList = () => TOOLS.map((t) => ({
  name: t.name, description: descriptionOf(t),
  inputSchema: { type: 'object', properties: propsOf(t), required: t.optionalAction ? [] : ['action'], additionalProperties: false },
  annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: false },
}));

class ArgError extends Error {
  constructor(message, extra = {}) { super(message); this.extra = extra; }
}

function checkType(k, p, v) {
  const ok = p.enum ? p.enum.includes(v)
    : p.type === 'string' ? typeof v === 'string' && v.length > 0 && v.length <= 1000
      : p.type === 'boolean' ? typeof v === 'boolean'
        : p.type === 'integer' ? Number.isInteger(v) && v >= (p.minimum ?? 0)
          : p.type === 'object' ? !!v && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= JSON_INPUT_LIMIT
            : Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= (p.items.maxLength ?? 200));
  if (!ok) throw new ArgError(`參數 ${k} 的型別或範圍不正確（需要 ${p.enum ? p.enum.join('／') : p.type}）`);
}

/**
 * 檢查輸入並組出呼叫：{ argv, stdin, cwd }。argv 的順序：基礎指令、`--json`、選項（`--名稱=值`）、`--` 之後才是位置參數與服務名稱（不會被當成選項）。
 * 不合法丟 ArgError；需要使用者同意卻沒給 confirm:true 時 ArgError.extra.needsConfirm 為 true。
 */
export function buildCall(name, args = {}) {
  const r = resolve(name);
  if (!r) throw new ArgError(`未知的 tool：${name}`);
  const { tool } = r, props = propsOf(tool);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ArgError('arguments 必須是物件');
  for (const [k, v] of Object.entries(args)) {
    if (!props[k] || (r.only && !r.only.has(k))) throw new ArgError(`未知參數：${k}`);
    checkType(k, props[k], v);
  }
  let action = r.action ?? args.action;
  if (tool.optionalAction && (!action || action === 'claim') && args.renew) {
    if (!args.services?.length) throw new ArgError('renew 需要 services');
    action = 'renew';
  }
  action ??= tool.optionalAction ? 'claim' : undefined;
  if (!action) throw new ArgError('缺少必要參數：action');
  const spec = tool.actions[action];
  for (const k of Object.keys(args)) if (k !== 'action' && k !== 'cwd' && !spec.params.includes(k) && !(k === 'renew' && action === 'renew')) throw new ArgError(`參數 ${k} 不適用於 action ${action}（適用：${spec.params.join('、') || '無'}）`);
  for (const k of spec.required ?? []) if (args[k] === undefined) throw new ArgError(`缺少必要參數：${k}`);
  if (args.waitClaim !== undefined) {
    let sec;
    try { sec = parseDuration(args.waitClaim, 'wait-claim'); } catch (e) { throw new ArgError(e.message.replace('--wait-claim', '參數 waitClaim')); }
    if (sec > MCP_WAIT_CLAIM_MAX_SEC) throw new ArgError(`waitClaim 上限 ${MCP_WAIT_CLAIM_MAX_SEC / 60} 分鐘`);
  }
  if (args.here && args.worktree) throw new ArgError('here 與 worktree 不能同時使用');
  const what = spec.consent?.(args);
  if (what && args.confirm !== true) throw new ArgError(`「${what}」需要使用者明確同意：請先向使用者說明並取得同意，再以 confirm: true 重新呼叫`, { needsConfirm: true });
  const pos = (spec.pos ?? []).map((k) => args[k]).filter((v) => v !== undefined);
  const flags = spec.params.filter((k) => FLAG[k] && args[k] !== undefined && !spec.pos?.includes(k)).flatMap((k) => FLAG[k](args[k]));
  const names = spec.names ? args[spec.names] ?? [] : [];
  const argv = [...spec.cmd, '--json', ...flags, ...(what && spec.yes !== false ? ['--yes'] : []), ...(pos.length || names.length ? ['--', ...pos, ...names] : [])];
  return { argv, stdin: args.json && spec.params.includes('json') ? JSON.stringify(args.json) : '', cwd: args.cwd, lines: !!spec.lines };
}

/** 只要 argv 的簡便版（測試與除錯用）。 */
export const buildArgv = (name, args) => buildCall(name, args).argv;

/** 把字串暫存器包成 CLI 的輸出串流。 */
const sink = () => { const o = { buf: '', write(s) { o.buf += s; return true; } }; return o; };
const stdinOf = (text) => ({ isTTY: false, [Symbol.asyncIterator]: async function* () { if (text) yield text; } });

/** 清理 clientInfo.name 成 actor 名稱（只留安全字元、最長 40）。 */
export const actorOf = (clientName) => `mcp:${String(clientName || 'unknown').replace(/[^\w.@-]/g, '-').slice(0, 40) || 'unknown'}`;

/**
 * 執行一次 tool：呼叫 CLI main，回傳 MCP tools/call 的結果。CLI 失敗（非 0）→ isError，內容仍是 CLI 的 JSON（含 error、conflicts、claims、logTail）。
 * @param {typeof import('./cli.mjs').main} main
 */
export async function callTool(main, { name, arguments: args }, { env = process.env, cwd = process.cwd(), actor, signal }) {
  if (!resolve(name)) return { error: { code: -32602, message: `未知的 tool：${name}` } };
  let call;
  try { call = buildCall(name, args ?? {}); } catch (e) {
    if (e instanceof ArgError) return { result: fail(e.message, e.extra.needsConfirm ? { needsConfirm: true, exitCode: 8 } : {}) };
    throw e;
  }
  const out = sink(), err = sink();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CALL_LIMIT_MS);
  // client 取消（notifications/cancelled）或斷線時中止；--wait-claim 的等待因此不會在 client 放棄後才取得保留並執行動作
  if (signal) signal.aborted ? ac.abort() : signal.addEventListener('abort', () => ac.abort(), { once: true });
  try {
    const code = await Promise.race([
      main(call.argv, { env: { ...env, DEVHUB_ACTOR: actor }, cwd: call.cwd ?? cwd, stdin: stdinOf(call.stdin), stdout: out, stderr: err, signal: ac.signal }),
      new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error(`超過 ${CALL_LIMIT_MS / 60_000} 分鐘仍未完成（devhub 可能仍在背景處理，用 devhub_observe status 查看）`)))),
    ]);
    let j;
    try { j = JSON.parse(out.buf); } catch { return { result: fail(`CLI 輸出不是 JSON（exit ${code}）：${(out.buf || err.buf).slice(0, 500)}`) }; }
    const structured = { ...j, exitCode: code };
    const text = call.lines && Array.isArray(j.lines) ? j.lines.join('\n') || '（沒有 Log）' : JSON.stringify(j, null, 2);
    return { result: { content: [{ type: 'text', text }], structuredContent: structured, isError: code !== 0 } };
  } catch (e) {
    return { result: fail(e.message) };
  } finally { clearTimeout(timer); }
}

const fail = (message, extra = {}) => ({ content: [{ type: 'text', text: message }], structuredContent: { ok: false, error: message, ...extra }, isError: true });

/**
 * 處理一則 JSON-RPC 訊息；回傳要送回的回應，通知（沒有 id）回傳 null。
 * state.clientName 在 initialize 時記下，之後每次 tool 呼叫的 actor 都是 `mcp:<client>`。
 */
export async function handleMessage(msg, state, deps) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') return error(-32600, 'Invalid Request');
  if (msg.method === 'notifications/cancelled') state.inflight?.get(msg.params?.requestId)?.abort();
  if (msg.id === undefined) return null; // 通知（notifications/initialized、cancelled…）：不回應
  switch (msg.method) {
    case 'initialize': {
      state.clientName = msg.params?.clientInfo?.name;
      const want = msg.params?.protocolVersion;
      return reply({ protocolVersion: SUPPORTED.includes(want) ? want : LATEST, capabilities: { tools: {} }, serverInfo: { name: 'devhub', version: deps.version } });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: toolList() });
    case 'tools/call': {
      if (typeof msg.params?.name !== 'string') return error(-32602, '缺少 tool 名稱');
      const ac = new AbortController(), inflight = (state.inflight ??= new Map());
      inflight.set(msg.id, ac);
      try {
        const r = await callTool(deps.main, msg.params, { env: deps.env, cwd: deps.cwd, actor: actorOf(state.clientName), signal: ac.signal });
        return r.error ? error(r.error.code, r.error.message) : reply(r.result);
      } finally { inflight.delete(msg.id); }
    }
    default: return error(-32601, `Method not found：${msg.method}`);
  }
}

/** 跑 stdio server 直到 stdin 結束；stdout 只輸出協定訊息，診斷一律走 stderr。 */
export async function runStdio({ main, env = process.env, cwd = process.cwd(), input = process.stdin, output = process.stdout, version = readVersion(ROOT) } = {}) {
  const state = {}, deps = { main, env, cwd, version }, pending = new Set();
  const send = (m) => output.write(JSON.stringify(m) + '\n');
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    // 不等前一個 tool 完成：restart 可能等數十秒，期間 ping 與其他呼叫仍要回應
    const p = handleMessage(msg, state, deps).then((r) => r && send(r), (e) => send({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message: e.message } }));
    pending.add(p); p.finally(() => pending.delete(p));
  }
  for (const ac of state.inflight?.values() ?? []) ac.abort(); // stdin 關閉＝client 已離開：中止仍在等待的呼叫
  await Promise.all(pending);
}
