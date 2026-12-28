// devhub MCP server（stdio）：依類別分組的 tool（devhub_ops、devhub_service…），用 `action` 區分子操作；每個 action 組出 CLI 參數後直接呼叫 cli.mjs 的 main（--json），
// 行為、exit code 與 claim 規則因此和 CLI 完全一致。協定只實作 tools（initialize、ping、tools/list、tools/call），逐行 JSON-RPC；零依賴，plugin 不必 npm install。
// 用官方 @modelcontextprotocol/sdk 的 client 驗證（test/mcp.test.mjs，devDependency）。CLI 與 MCP 的對照見 docs/cli-parity.md（test/cli-parity.test.mjs 強制）。
import readline from 'node:readline';
import { readVersion, ROOT } from '../shared/serverctl.mjs';
import { parseDuration } from './cliutil.mjs';
import { CONSENT_POINTS, READ_ONLY, redactText } from '../server/ai.mjs';

const LATEST = '2025-06-18';
const SUPPORTED = [LATEST, '2025-03-26', '2024-11-05'];
/** 單次 tool 呼叫的總上限（毫秒）：CLI 內部另有各自的等待逾時，這裡是最後防線。 */
export const CALL_LIMIT_MS = 40 * 60_000;
/** waitClaim 的 MCP 端上限（秒）：MCP client 常有數十秒到數分鐘的呼叫逾時，等太久 client 先放棄、結果卻在背景才取得保留。 */
export const MCP_WAIT_CLAIM_MAX_SEC = 5 * 60;
const JSON_INPUT_LIMIT = 256 * 1024;

/**
 * initialize 回傳的 server instructions：沒有載入 hook 與 skill 的環境（例如 Codex 新格式）也能知道何時該用 devhub。
 * 寫給 agent 讀：英文、精簡；細節留在 skill。唯讀模式沒有 devhub_ops，只講觀察。
 */
export const instructionsOf = (readOnly) => (readOnly
  ? 'devhub manages this machine\'s local dev servers (this connection is read-only). To see which service owns a port, in which worktree it runs, its test URL and its log output, use devhub_observe status and logs. Never kill the process holding a port or pick another port.'
  : 'devhub manages this machine\'s local dev servers, one running instance per service. Use it instead of starting a server yourself (npm run dev, dotnet run, python manage.py runserver…) whenever you need to run the app, test in a browser or at localhost:<port>, restart a backend, read server logs, or you hit "port already in use" (EADDRINUSE). To run your worktree\'s services: devhub_ops restart with here:true and reason (it moves a service running elsewhere to your directory; no second server, no other port). Which service and worktree own a port, the test URL (url) and readiness: devhub_observe status. Server output: devhub_observe logs. Several services together: devhub_project or devhub_stack start. Never kill the process holding a port or pick another port; report it. Release your claim when done (devhub_claim release). Details: the devhub skill, if installed.');

const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const int = (description) => ({ type: 'integer', minimum: 1, description });
const strs = (description, maxLength = 200) => ({ type: 'array', items: { type: 'string', maxLength }, description });

/** Parameter definitions shared by all tools. Each action lists only the parameters it accepts; the tool description and inputSchema mark which actions each applies to. */
const P = {
  services: strs('Services: key, port (5411 or :5411), proxy path (/demoapi) or display name. Omit when using here'),
  service: str('Service: key, port, proxy path or display name (audit filter: key)'),
  name: str('Project, repo or stack name'),
  newName: str('New name'),
  container: str('Container name on the engine'),
  key: str('Key for the new service (default: derived from the container name)'),
  here: bool('Scope to the repo of the worktree that contains cwd. With Codex or Antigravity also pass cwd'),
  worktree: str('Worktree path (use instead of here)'),
  wait: bool('Wait until the services are ready (default true); false only queues the action'),
  timeout: int('Seconds to wait (default 120)'),
  switch: bool('Switch the stack from the worktree it currently uses (needs confirm)'),
  keepExisting: bool('Keep the stack on its current worktree; switch nothing'),
  takeover: bool('Take over a port held by an external process (kills the holder; only after the user agreed)'),
  rebuild: bool('Run the prestart build first'),
  force: bool('Force-end a service stuck in "stopping"'),
  restart: bool('Restart the service after the build'),
  waitClaim: str('How long to wait when another session holds the claim, e.g. 30, 90, 2m (max 5 minutes; keep it at or under 120 seconds). Acquires and continues when the holder releases or expires; still exit 5 on timeout. Omit to not wait'),
  reason: str('Required whenever you claim (claim, or start/restart with here): the call is rejected without it. One short sentence on what you are doing and which PR or branch, e.g. "testing the login flow of PR #60". Shown to the owner and to agents your claim blocks. Max 200 characters'),
  ttl: str('Claim lifetime, e.g. 90, 30m, 2h (default 30 minutes, max 4 hours)'),
  renew: bool('Extend your existing claim (needs services); same as action=renew'),
  override: bool('Drop another session\'s claim (needs confirm; only when the user says so)'),
  tail: int('Number of lines (default 50)'),
  since: str('ISO time: only entries after it'),
  limit: int('Maximum entries (default 50)'),
  repo: str('Project (repo) name; worktrees: list only this repo; worktree_init: the project to act on'),
  all: bool('Apply to all projects (reads each main checkout path, never file contents); for plugin update: every outdated plugin that has an update command; for plugin install: every missing plugin that has an install command'),
  agents: strs('Plugins to install or update: claude, codex, antigravity, orca, clone (update only); see plugin list'),
  remove: bool('Remove the project\'s worktreeInit config'),
  overwrite: bool('With all, also overwrite projects that already have a config (default: skip them)'),
  initForce: bool('Redo copies and links already done, and reinstall dependencies devhub installed before'),
  refresh: bool('Skip the cache and reload from git (and Orca) now'),
  details: bool('Also report per worktree whether it has uncommitted changes (dirty) and the last commit time (lastCommitAt, ms); needs repo'),
  actor: str('Filter by actor: ui, agent, mcp or agent:<name>'),
  members: strs('Stack members: service keys or @other-stack; array order is start order'),
  fromRunning: bool('Save the services devhub is currently running as the stack (not together with members)'),
  set: strs('Field assignments key=value (a.b for nested; JSON-parsable values are JSON; env.* is always text); repeatable', 1000),
  unset: strs('Fields to remove after applying set; use a.b for nested fields', 1000),
  json: { type: 'object', description: 'Whole JSON input (same as CLI --file or stdin); update replaces the whole config, then set applies' },
  setIp: bool('tls test only: also set the DuckDNS A record to 127.0.0.1 and wait for it to take effect (changes public DNS; needs confirm; Let\'s Encrypt + DuckDNS only)'),
  reissue: bool('Allow reissuing the certificate (required in Let\'s Encrypt mode when hostname or provider changes)'),
  value: { type: 'string', enum: ['on', 'off'], description: 'on or off; omit to query the current state' },
  dryRun: bool('Preview only, write nothing'),
  lang: { type: 'string', enum: ['zh', 'en'], description: 'Language of the changelog entries: zh (default) or en' },
  confirm: bool('Pass true only after the user explicitly agreed; without it the call errors'),
  op: { type: 'string', enum: ['list', 'add', 'remove', 'set', 'clear'], description: 'Scheduled restart operation: list, add, remove, set (replace all) or clear (clear and list need no times)' },
  times: strs('Restart times HH:MM (24-hour, server local time), several allowed, e.g. ["04:00", "13:30"]. Adding an existing time or removing a missing one is ignored', 20),
  question: str('The question in natural language, e.g. "How do I add this project to devhub?" (max 2000 characters)'),
  agent: { type: 'string', enum: ['claude', 'codex', 'antigravity'], description: 'Agent CLI to use: claude (Claude Code), codex or antigravity (agy). Default: the configured one' },
  stack: str('Stack name the question is about'),
  proxy: bool('The question is about the proxy and certificate settings'),
  path: str('Directory inside the repo; relative paths resolve against cwd (default: cwd)'),
  history: { type: 'array', maxItems: 100, items: { type: 'object', properties: { question: { type: 'string' }, answer: { type: 'string', description: 'The earlier answer (its summary is enough)' } }, required: ['question'] }, description: 'Earlier turns of this conversation, oldest first, for a follow-up question. The server keeps the last 6 turns (about 8000 characters) and masks secrets' },
  cwd: str('Caller\'s working directory (default: the MCP server\'s cwd); here resolves the worktree from it'),
};

/** 參數 → CLI 旗標。值一律用 `--名稱=值` 的寫法，開頭是 - 的值不會被當成旗標。 */
const flag = (f) => (v) => (v ? [`--${f}`] : []);
const val = (f) => (v) => [`--${f}=${v}`];
const FLAG = {
  here: flag('here'), worktree: val('worktree'), wait: (v) => (v === false ? ['--no-wait'] : []), timeout: val('timeout'),
  switch: flag('switch'), keepExisting: flag('keep-existing'), takeover: flag('takeover'), rebuild: flag('rebuild'), force: flag('force'), restart: flag('restart'),
  waitClaim: val('wait-claim'), reason: val('reason'), ttl: val('ttl'), override: flag('override'), tail: val('tail'), since: val('since'), limit: val('limit'), repo: val('repo'), refresh: flag('refresh'), details: flag('details'), name: val('name'), all: flag('all'), remove: flag('remove'), overwrite: flag('overwrite'), initForce: flag('force'),
  actor: val('actor'), service: val('service'), key: val('key'), fromRunning: flag('from-running'), reissue: flag('reissue'), setIp: flag('set-ip'), dryRun: flag('dry-run'), lang: val('lang'),
  agent: val('agent'), stack: val('stack'), proxy: flag('proxy'), history: () => ['--history=-'],
  members: (v) => [`--members=${v.join(',')}`], set: (v) => v.map((x) => `--set=${x}`), unset: (v) => v.map((x) => `--unset=${x}`), json: () => ['--file=-'],
};

const TGT = ['here', 'worktree'];
const LAUNCH = [...TGT, 'wait', 'timeout', 'waitClaim', 'switch', 'keepExisting'];
const switchConsent = (a) => (a.switch ? '--switch 會把組合正在用的 worktree 換成另一個，可能中斷其他人的工作' : null);
const yes = (what) => () => what;

/** action 定義：doc 說明、params 適用參數（旗標依此順序輸出）、cmd 基礎 CLI 參數、pos 位置參數、names 放在 `--` 之後的服務名稱、required 必填、consent 需使用者同意時回傳說明、yes 同意後是否補 --yes、lines 結果文字用 lines。 */
const A = (doc, params = [], o = {}) => ({ doc, params, ...o });
const launch = (cmd, doc) => A(doc, ['name', ...LAUNCH, 'confirm'], { cmd, pos: ['name'], required: ['name'], consent: switchConsent, yes: false });

/** Grouped tools. destructive: some action stops, deletes or overwrites something; readOnly: every action is read-only. */
export const TOOLS = [
  { name: 'devhub_ops', destructive: true, summary: 'Replaces starting a dev server yourself (npm run dev, dotnet run…): start, stop, restart or rebuild the owner\'s managed services. devhub keeps one instance per service: to test in your worktree use restart with here:true, which moves a service running elsewhere (status shows which worktree) to your directory instead of opening another port or starting a second server. It claims the services for you (pass reason: what you are doing and which PR or branch), waits until ready, and on failure returns the failed services\' log tail (logTail). Held by another session (exit 5; claims names the holder and reason) or in use by a stack on another worktree (exit 3): stop and report, do not take over or switch. Release the claim when done (devhub_claim release). switch needs confirm.',
    actions: {
      start: A('Start services (already running: skipped); with here, reason is required', ['services', ...LAUNCH, 'reason', 'takeover', 'rebuild', 'confirm'], { cmd: ['start'], names: 'services', consent: switchConsent, yes: false, needsReason: (a) => !!a.here }),
      restart: A('Restart services and wait until ready; with here, reason is required', ['services', ...LAUNCH, 'reason', 'takeover', 'rebuild', 'confirm'], { cmd: ['restart'], names: 'services', consent: switchConsent, yes: false, needsReason: (a) => !!a.here }),
      stop: A('Stop services; devhub itself keeps running', ['services', ...TGT, 'takeover', 'force', 'waitClaim'], { cmd: ['stop'], names: 'services' }),
      rebuild: A('Run only the prestart build (containers: rebuild the image)', ['service', 'restart', ...TGT], { cmd: ['rebuild'], pos: ['service'], required: ['service'] }),
    } },
  { name: 'devhub_observe', readOnly: true, summary: 'Read-only: service status (per service: port, test url, the worktree it runs from, whether an outside process occupies its port), log tail, environment snapshot, worktree list, audit log. Use status when you hit a port conflict or "port already in use", logs for server output, instead of tailing files yourself. Logs cannot follow; poll with since. Check env first when a service will not start.',
    actions: {
      status: A('Status, port, url (open this in the browser: the HTTPS proxy address when the service has one, so CORS and cookies match real use; else http://localhost:<port>/), worktree (the worktree or main checkout it currently runs from), pid, uptime and ready flag of services and stacks; omit service for all', ['service'], { cmd: ['status'], pos: ['service'] }),
      logs: A('Tail of a service log', ['service', 'tail', 'since'], { cmd: ['logs'], pos: ['service'], required: ['service'], lines: true }),
      env: A('Real cwd, environment variables, envFile, tool-version checks and readiness probe (secrets masked)', ['service', ...TGT], { cmd: ['env'], pos: ['service'], required: ['service'] }),
      worktrees: A('Worktrees of every known repo (git first, Orca adds names); details (needs repo) adds dirty and lastCommitAt per worktree', ['repo', 'refresh', 'details'], { cmd: ['worktrees'] }),
      audit: A('Audit log (filter by actor, service key, time)', ['actor', 'service', 'since', 'limit'], { cmd: ['audit'] }),
    } },
  { name: 'devhub_claim', destructive: true, summary: 'Claims keep other sessions from switching your services away (30 minutes by default, max 4 hours). devhub_ops restart with here already claims; use this to renew, release or inspect. Always pass reason: one sentence on what you are doing and which PR or branch. Release your claim when done. Held by someone else (exit 5; claims shows who and why): never take it over; wait with waitClaim, then report to the user. release with override needs confirm. Omitting action means claim.',
    optionalAction: true,
    actions: {
      claim: A('Claim services (reason required); waitClaim waits for another session\'s claim', ['services', ...TGT, 'reason', 'ttl', 'waitClaim', 'renew'], { cmd: ['claim'], names: 'services', needsReason: () => true }),
      renew: A('Extend your own claim; reason replaces the shown reason', ['services', ...TGT, 'ttl', 'reason'], { cmd: ['claim', 'renew'], names: 'services', required: ['services'] }),
      release: A('Release your claim; override drops someone else\'s', ['services', ...TGT, 'override', 'confirm'], { cmd: ['release'], names: 'services', consent: (a) => (a.override ? '--override 會解除其他 session 的保留（寫入稽核紀錄），擁有者或其他 agent 的工作可能被切走' : null) }),
      list: A('All claims, their holders and reasons', [], { cmd: ['claims'] }),
    } },
  { name: 'devhub_lock', destructive: true, summary: 'Lock a git worktree so it is not cleaned up or deleted (git worktree lock; independent of claims, never expires). Lock worktrees that services or scripts depend on; list also reports hardcoded paths in service configs and scripts that are missing or in an unlocked worktree. Unlocking a lock that is not yours is refused first and shows its reason, creator and time: read them and decide whether it is safe to remove; if you cannot tell, ask the user. Only then retry with override. rm -rf and git worktree remove -f -f bypass locks: never use them on a locked worktree.',
    actions: {
      lock: A('Lock the worktree at path, or your own with here (reason required: why it must not be deleted)', ['path', ...TGT, 'reason'], { cmd: ['lock'], pos: ['path'], needsReason: () => true }),
      unlock: A('Unlock; override only after reading the refused lock message and judging it safe, otherwise ask the user', ['path', ...TGT, 'override'], { cmd: ['unlock'], pos: ['path'] }),
      list: A('Locked worktrees with reason and creator, plus hardcoded paths that are missing or unlocked', [], { cmd: ['locks'] }),
    } },
  { name: 'devhub_project', destructive: true, summary: 'Act on all services of one project (repo) at once. switch needs confirm.',
    actions: {
      list: A('List projects', [], { cmd: ['project', 'list'] }),
      start: launch(['project', 'start'], 'Start every service (name: project or repo)'),
      restart: launch(['project', 'restart'], 'Restart every service'),
      stop: A('Stop every service', ['name', 'waitClaim'], { cmd: ['project', 'stop'], pos: ['name'], required: ['name'] }),
    } },
  { name: 'devhub_repo', summary: 'Repo list that worktrees come from (git; Orca optional). A repo is discovered automatically when you call devhub from it, but only saved repos (config `repos`) are permanent and named. When current is null or current.saved is false, ask the user whether to add it, then add.',
    actions: {
      list: A('Repos with source (orca, config, discovered), main checkout path and saved flag; current is the repo that contains cwd', [], { cmd: ['repo', 'list'] }),
      add: A('Save the repo that contains path to config repos (stores the main checkout); name defaults to the listed or folder name', ['path', 'name'], { cmd: ['repo', 'add'], pos: ['path'] }),
      remove: A('Remove a repo from config repos (or from the discovered list); Orca repos cannot be removed here', ['name'], { cmd: ['repo', 'remove'], pos: ['name'], required: ['name'] }),
    } },
  { name: 'devhub_stack', destructive: true, summary: 'Stacks (named sets of services): list, create, edit, rename, delete, start, stop. delete and switch need confirm.',
    actions: {
      list: A('List stacks', [], { cmd: ['stack', 'list'] }),
      show: A('Members and status of a stack', ['name'], { cmd: ['stack', 'show'], pos: ['name'], required: ['name'] }),
      create: A('Create a stack from exactly one of members, fromRunning or json', ['name', 'members', 'fromRunning', 'json'], { cmd: ['stack', 'create'], pos: ['name'], required: ['name'] }),
      update: A('Change members and order (members or json)', ['name', 'members', 'json'], { cmd: ['stack', 'update'], pos: ['name'], required: ['name'] }),
      rename: A('Rename a stack', ['name', 'newName'], { cmd: ['stack', 'rename'], pos: ['name', 'newName'], required: ['name', 'newName'] }),
      delete: A('Delete a stack (irreversible)', ['name', 'confirm'], { cmd: ['stack', 'delete'], pos: ['name'], required: ['name'], consent: (a) => `刪除組合 ${a.name}（從設定檔移除，無法還原）` }),
      start: launch(['stack', 'start'], 'Start a stack'),
      restart: launch(['stack', 'restart'], 'Restart a stack'),
      stop: A('Stop a stack', ['name', 'waitClaim'], { cmd: ['stack', 'stop'], pos: ['name'], required: ['name'] }),
    } },
  { name: 'devhub_service', destructive: true, summary: 'Service config: show, add, update, delete, suggest (detect an unregistered project), pick a worktree, scheduled restarts, import containers. Changes apply at the next start, except restart-at (immediate). show masks env and secret values (no reveal). delete needs confirm. Optional proxy routing fields: host (route only on that hostname; services on a proxy.domains domain must declare it), listen (1024-65535: devhub opens an extra HTTPS listener on 127.0.0.1:<listen> and the service routes only there), upstreamHost (forward target: 127.0.0.1, ::1 or localhost; default 127.0.0.1; required ::1 when listen equals port and the backend binds [::1]). Example: {action:"update", service:"shell", set:["listen=8444", "upstreamHost=::1"]}. Scheduled restart example: {action:"restart-at", service:"api", op:"add", times:["04:00","13:30"]}.',
    actions: {
      list: A('List services', [], { cmd: ['service', 'list'] }),
      show: A('Status, raw config and expanded env (secrets masked)', ['service'], { cmd: ['service', 'show'], pos: ['service'], required: ['service'] }),
      add: A('Add a service (whole json or set fields). kind: "route" forwards to an existing upstream with path and port, without cmd or worktree. Process env can reference an existing route with ${service:<key>.origin}, .url or .host', ['set', 'json'], { cmd: ['service', 'add'] }),
      update: A('Update a service: set and unset edit the current config unless json replaces it first; unset applies last', ['service', 'set', 'unset', 'json'], { cmd: ['service', 'update'], pos: ['service'], required: ['service'] }),
      delete: A('Delete a service (irreversible; refused while running or used by a stack)', ['service', 'confirm'], { cmd: ['service', 'delete'], pos: ['service'], required: ['service'], consent: (a) => `刪除服務 ${a.service}（從設定檔移除，無法還原）` }),
      suggest: A('Read-only, writes nothing: scan the project (here or worktree) for web services not yet registered; returns prefilled configs (key, cwd, cmd, port, path, healthcheck, envFile, prestart) with evidence and confidence. Show them to the user, add only after they confirm', [...TGT], { cmd: ['service', 'suggest'] }),
      select: A('Change only the selected worktree, no start or stop (needs here or worktree)', ['service', ...TGT], { cmd: ['service', 'select'], pos: ['service'], required: ['service'] }),
      'restart-at': A('Daily restart times (server local time; only running services restart; skipped while claimed): op add, remove, set (replace all), clear or list; times accepts several', ['service', 'op', 'times'], { cmd: ['service', 'restart-at'], pos: ['service', 'op'], names: 'times', required: ['service', 'op'] }),
      containers: A('All containers on the engine', [], { cmd: ['service', 'containers'] }),
      'import-container': A('Import an existing container as a service', ['container', 'key', 'set'], { cmd: ['service', 'import-container'], pos: ['container'], required: ['container'] }),
    } },
  { name: 'devhub_worktree_init', destructive: true, summary: 'First-start setup of new worktrees: copies git-ignored config files from the main checkout, links or installs node_modules, and optionally runs `run` commands once per worktree (env DEVHUB_MAIN_CHECKOUT, DEVHUB_WORKTREE). Flow: suggest (lists paths only) → review → set (json from suggest works as is) → apply (redo for an existing worktree). Projects that already have a config are not overwritten automatically.',
    actions: {
      show: A('Config, main checkout and per-worktree init records; omit repo for all', ['repo'], { cmd: ['worktree-init', 'show'], pos: ['repo'] }),
      suggest: A('Candidates from git-ignored files within each configured service\'s cwd and envFile scope, plus dependencies (paths only; projects without services are skipped). Give one of service, repo, here or all', ['repo', 'service', 'here', 'worktree', 'all'], { cmd: ['worktree-init', 'suggest'], pos: ['repo'] }),
      set: A('Write config: repo with json (or set per field; set alone merges), or all with json for many projects. remove deletes the project-level config. Service-level fields (copy, deps, run) go in the service\'s worktreeInit via devhub_service update', ['repo', 'here', 'worktree', 'all', 'set', 'json', 'remove', 'overwrite'], { cmd: ['worktree-init', 'set'], pos: ['repo'] }),
      apply: A('Redo initialization for a worktree (needs worktree or here; repo is derived from the worktree when omitted)', ['repo', ...TGT, 'initForce'], { cmd: ['worktree-init', 'apply'], pos: ['repo'] }),
    } },
  { name: 'devhub_proxy', destructive: true, summary: 'Built-in HTTPS proxy: status (includes certs: per-domain expiresAt or error, and listeners: 443/80 plus each listen port with state listening, in-use or error), rebind all listeners, certificate renewal, log tail (no follow). renew asks Let\'s Encrypt for a certificate (rate limited) and needs confirm.',
    actions: {
      status: A('Proxy status', [], { cmd: ['proxy', 'status'] }),
      rebind: A('Rebind 443/80 and every extra listener', [], { cmd: ['proxy', 'rebind'] }),
      renew: A('Renew the certificate', ['confirm'], { cmd: ['proxy', 'renew'], consent: yes('續期會向 Let\'s Encrypt 申請新憑證，有次數限制（每週 5 張重複憑證）') }),
      logs: A('Tail of the proxy log', ['tail', 'since'], { cmd: ['proxy', 'logs'], lines: true }),
    } },
  { name: 'devhub_tls', destructive: true, summary: 'Proxy and certificate settings: show, test, apply. DNS provider tokens (Cloudflare, DuckDNS) are entered only by the user in the admin UI: https://<proxy domain>/devhub/ or http://127.0.0.1:4999 → top-right Settings (設定) → Certificate: Let\'s Encrypt → DNS provider → token field. Never ask for, handle or request pasting a token in chat. show reports each token as set or not set and includes that location; test and proxy status errors carry the same guidance, so relay it to the user. apply rewrites proxy config and may reissue the certificate: needs confirm. Extra domains: set ["domains=[\"share.example.dev\"]"] (JSON array; [] clears); each gets its own certificate chosen by SNI and serves only services whose host names it. In Let\'s Encrypt mode adding a domain issues a certificate and needs reissue:true.',
    actions: {
      show: A('Settings and whether each token is set (never the token)', [], { cmd: ['tls', 'show'] }),
      test: A('Test a connection with the settings in set (writes nothing unless setIp)', ['set', 'setIp', 'confirm'], { cmd: ['tls', 'test'], consent: (a) => (a.setIp ? '將 DuckDNS 子網域的 A 紀錄改為 127.0.0.1（對外的 DNS 變更）' : null) }),
      apply: A('Apply settings', ['set', 'reissue', 'confirm'], { cmd: ['tls', 'apply'], consent: yes('套用 TLS 設定會改寫 devhub 設定檔，並可能重新申請憑證') }),
    } },
  { name: 'devhub_ca', readOnly: true, summary: 'Local root CA (tls.mode=local-ca, read-only): its path and per-platform trust commands. The commands are only printed; tell the user to run them.',
    actions: {
      path: A('Root CA certificate path', [], { cmd: ['ca', 'path'] }),
      trust: A('Commands and SHA-256 to trust the root CA on each platform', [], { cmd: ['ca', 'trust'] }),
    } },
  { name: 'devhub_machine', destructive: true, summary: 'Podman machine: status, start, stop. stop halts every container in the machine; list the affected containers for the user, then confirm.',
    actions: {
      status: A('Machine state and running containers', [], { cmd: ['machine', 'status'] }),
      start: A('Start the machine', [], { cmd: ['machine', 'start'] }),
      stop: A('Stop the machine (stops all containers)', ['confirm'], { cmd: ['machine', 'stop'], consent: yes('停止 podman machine 會停掉 machine 內所有容器') }),
    } },
  { name: 'devhub_server', destructive: true, summary: 'The devhub server itself: status, start, stop, restart, autostart, restore services on start, proxy admin entry. Start and stop only when the user asks; restart needs confirm. While it is stopped or restarting every other tool fails with exit 4. The admin API token (`devhub server token`) is CLI-only and unrelated to DNS provider tokens.',
    actions: {
      status: A('Running, pid, version, core version and whether a restart is recommended', [], { cmd: ['server', 'status'] }),
      start: A('Start the devhub server in the background', ['timeout'], { cmd: ['server', 'start'] }),
      stop: A('Stop devhub only; managed services keep running', [], { cmd: ['server', 'stop'] }),
      restart: A('Stop, then start (needed only after core changes)', ['confirm'], { cmd: ['server', 'restart'], consent: yes('重啟 devhub 伺服器會短暫中斷代理與管理介面（受管服務不受影響）'), yes: false }),
      autostart: A('Start devhub when an agent session starts; omit value to query', ['value'], { cmd: ['server', 'autostart'], pos: ['value'] }),
      restore: A('Restore services that were not stopped on purpose but whose process is gone (reboot, OOM kill, devhub killed) when the server starts; omit value to query the setting and the last start\'s results', ['value'], { cmd: ['server', 'restore'], pos: ['value'] }),
      'proxy-admin': A('Switch for the /devhub/ admin entry on the proxy domain; omit value to query', ['value'], { cmd: ['server', 'proxy-admin'], pos: ['value'] }),
    } },
  { name: 'devhub_ai', summary: 'AI suggestions (off by default): ask a local agent CLI (Claude Code, Codex or Antigravity) a devhub config question; it returns an explanation and proposed service/stack changes. Suggestions are never written: show them to the user and apply only after they agree (devhub_service add/update, devhub_stack create/update). Every call except status requires the feature to be enabled and the agent consented. Do not enable it on your own: enable shows the consent terms, which the user must read and accept. ask sends the question and the redacted config (env values are never sent) to the agent and uses its quota: needs confirm. One question at a time, rate limited.',
    actions: {
      status: A('Whether it is enabled, the agent in use, which agent started devhub, detected agent CLIs (installed, version, supported) and consents', [], { cmd: ['ai', 'status'] }),
      enable: A('Enable and consent for an agent (default: the configured one). Read the consent terms to the user first', ['agent', 'confirm'], { cmd: ['ai', 'enable'], consent: (a) => `啟用 AI 建議並授權使用 ${a.agent ?? '目前設定的 agent'}：${CONSENT_POINTS.join(' ')}` }),
      disable: A('Turn the feature off (consents are kept)', [], { cmd: ['ai', 'disable'] }),
      revoke: A('Revoke the consent for an agent (default: the configured one); turns the feature off when it is the active agent', ['agent'], { cmd: ['ai', 'revoke'] }),
      ask: A('Ask a question and wait for the answer (up to 5 minutes). For a follow-up pass the earlier turns as history. Scope with service, stack or proxy; here or worktree points the agent at a project directory (must be a known worktree)', ['question', 'service', 'stack', 'proxy', ...TGT, 'history', 'agent', 'lang', 'confirm'], { cmd: ['ai', 'ask'], pos: ['question'], required: ['question'], consent: (a) => `把問題與遮蔽後的設定（env 值不送）送給 ${a.agent ?? '目前設定的 agent'}，會消耗它的用量` }),
    } },
  { name: 'devhub_config', readOnly: true, summary: 'devhub config file (read-only): path and export. Fields named token, secret, password and similar are masked as ***; secrets written by hand inside a cmd string are not detected, so check before pasting the export.',
    actions: {
      path: A('Config file location', [], { cmd: ['config', 'path'] }),
      export: A('Current config without secrets', [], { cmd: ['config', 'export'] }),
    } },
  { name: 'devhub_plugin', summary: 'devhub agent plugins: check for a newer version, list which agents on this machine have the plugin, install or update it on the user\'s behalf, Claude Code autoupdate setting. autoupdate on/off edits the user\'s settings.json (backed up first); run it only when the user asks. dryRun previews.',
    actions: {
      check: A('Compare the remote and local plugin versions (reports only, does not update); when a newer version exists it returns changes (per-version notes, newest first)', ['lang'], { cmd: ['plugin', 'check'] }),
      list: A('List the devhub plugin each agent has installed (claude, codex, antigravity, orca, clone): version, which one the running server uses, whether it is behind, and whether an update command was found; missing lists agents found on this machine that do not have the plugin', [], { cmd: ['plugin', 'list'] }),
      install: A('Run the official install commands for agents listed as missing (claude, codex, antigravity, orca) and report per-step results; needs the user\'s consent. Never approve permissions for the user: when a result has needsApproval true, show the user the command output and let them approve in the devhub web UI (run the install there) or run the --approve command themselves; never call /api/plugins/approve or press that button for them', ['agents', 'all', 'dryRun', 'confirm'], { cmd: ['plugin', 'install'], names: 'agents', consent: (a) => (a.dryRun ? null : '把 devhub plugin 安裝到本機的 agent（執行 claude／codex／agy／orca 的官方安裝指令）') }),
      update: A('Run the official update commands for the chosen plugins (claude plugin update, codex plugin add, agy plugin install, orca plugin update, git pull) and report per-step results. Changes nothing in any agent settings file; needs the user\'s consent. When the result has restartServer true, devhub_server restart applies the new version', ['agents', 'all', 'dryRun', 'confirm'], { cmd: ['plugin', 'update'], names: 'agents', consent: (a) => (a.dryRun ? null : '代為更新各 agent 的 devhub plugin（執行 claude／codex／agy／orca 的官方更新指令或 git pull；之後需要重啟 devhub 伺服器才會換上新版）') }),
      autoupdate: A('Query or set autoupdate; omit value to query', ['value', 'dryRun'], { cmd: ['plugin', 'autoupdate'], pos: ['value'] }),
    } },
];

/** 唯讀模式的 tool：只留允許的 action，標成 readOnly、不需要 confirm 的動作。 */
export const READ_ONLY_TOOLS = TOOLS.filter((t) => READ_ONLY[t.name]).map((t) => {
  const [summary, acts] = READ_ONLY[t.name];
  return { name: t.name, readOnly: true, summary, actions: Object.fromEntries(acts.map((a) => [a, { ...t.actions[a], params: t.actions[a].params.filter((k) => k !== 'confirm') }])) };
});

const toolsOf = (readOnly) => (readOnly ? READ_ONLY_TOOLS : TOOLS);

/** 舊版 tool 名稱（向下相容，不列在 tools/list）：等同分組 tool 的某個 action，只接受當年的參數（加 confirm 讓需同意的情況可用、reason 供自動保留）。 */
export const ALIASES = [
  ['devhub_status', 'devhub_observe', 'status', ['service', 'cwd']],
  ['devhub_env', 'devhub_observe', 'env', ['service', 'here', 'worktree', 'cwd']],
  ['devhub_logs', 'devhub_observe', 'logs', ['service', 'tail', 'since', 'cwd']],
  ['devhub_restart', 'devhub_ops', 'restart', ['services', 'here', 'worktree', 'cwd', 'wait', 'timeout', 'switch', 'keepExisting', 'takeover', 'rebuild', 'confirm', 'reason']],
  ['devhub_start', 'devhub_ops', 'start', ['services', 'here', 'worktree', 'cwd', 'wait', 'timeout', 'switch', 'keepExisting', 'takeover', 'rebuild', 'confirm', 'reason']],
  ['devhub_stop', 'devhub_ops', 'stop', ['services', 'here', 'worktree', 'cwd', 'takeover', 'force']],
  ['devhub_release', 'devhub_claim', 'release', ['services', 'here', 'worktree', 'cwd']],
  ['devhub_claims', 'devhub_claim', 'list', ['cwd']],
].map(([name, of, action, only]) => ({ name, of, action, only }));

/** tool 名稱（含舊名）→ { tool, action?, only? }；找不到回傳 null。 */
export function resolve(name, { readOnly = false } = {}) {
  const tool = toolsOf(readOnly).find((t) => t.name === name);
  if (tool) return { tool };
  const al = readOnly ? null : ALIASES.find((x) => x.name === name);
  return al ? { tool: TOOLS.find((t) => t.name === al.of), action: al.action, only: new Set(al.only) } : null;
}

/** tool 的 properties：action 加上各 action 用到的參數；說明自動標出適用的 action。 */
function propsOf(tool) {
  const acts = Object.keys(tool.actions), used = new Set(['cwd']);
  for (const a of Object.values(tool.actions)) a.params.forEach((k) => used.add(k));
  const props = { action: { type: 'string', enum: acts, description: tool.optionalAction ? 'Operation (default: claim)' : 'Operation' } };
  for (const k of Object.keys(P)) {
    if (!used.has(k)) continue;
    const on = acts.filter((a) => tool.actions[a].params.includes(k));
    props[k] = { ...P[k], description: k === 'cwd' || on.length === acts.length ? P[k].description : `${P[k].description} (applies to: ${on.join(', ')})` };
  }
  return props;
}

const descriptionOf = (tool) => `${tool.summary}\n${Object.entries(tool.actions).map(([n, a]) => `- ${n}: ${a.doc} | params: ${a.params.filter((k) => k !== 'confirm').join(', ') || 'none'}${a.required?.length ? ` | required: ${a.required.join(', ')}` : ''}${a.params.includes('confirm') ? ' | confirm:true when consent is needed' : ''}`).join('\n')}`;

/** MCP tools/list 的內容（舊名不列出，仍可呼叫）。 */
export const toolList = ({ readOnly = false } = {}) => toolsOf(readOnly).map((t) => ({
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
            : p.items?.type === 'object' ? Array.isArray(v) && v.length <= (p.maxItems ?? 50) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x) && (p.items.required ?? []).every((r) => typeof x[r] === 'string')) && JSON.stringify(v).length <= JSON_INPUT_LIMIT
            : Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= (p.items.maxLength ?? 200));
  if (!ok) throw new ArgError(`參數 ${k} 的型別或範圍不正確（需要 ${p.enum ? p.enum.join('／') : p.type}）`);
}

/**
 * 檢查輸入並組出呼叫：{ argv, stdin, cwd }。argv 的順序：基礎指令、`--json`、選項（`--名稱=值`）、`--` 之後才是位置參數與服務名稱（不會被當成選項）。
 * 不合法丟 ArgError；需要使用者同意卻沒給 confirm:true 時 ArgError.extra.needsConfirm 為 true。
 */
export function buildCall(name, args = {}, { readOnly = false } = {}) {
  const r = resolve(name, { readOnly });
  if (!r) throw new ArgError(readOnly ? `唯讀模式不提供 ${name}` : `未知的 tool：${name}`);
  const { tool } = r, props = propsOf(tool);
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ArgError('arguments 必須是物件');
  for (const [k, v] of Object.entries(args)) {
    if (!props[k] || (r.only && !r.only.has(k))) throw new ArgError(`未知參數：${k}`);
    if (readOnly && k === 'action' && !Object.hasOwn(tool.actions, v)) throw new ArgError(`唯讀模式不提供 ${tool.name} ${String(v).slice(0, 40)}（可用：${Object.keys(tool.actions).join('、')}）`);
    checkType(k, props[k], v);
  }
  let action = r.action ?? args.action;
  if (tool.optionalAction && (!action || action === 'claim') && args.renew) {
    if (!args.services?.length) throw new ArgError('renew 需要 services');
    action = 'renew';
  }
  action ??= tool.optionalAction ? 'claim' : undefined;
  if (!action) throw new ArgError('缺少必要參數：action');
  const spec = Object.hasOwn(tool.actions, action) ? tool.actions[action] : null;
  if (!spec) throw new ArgError(readOnly ? `唯讀模式不提供 ${tool.name} ${action}（可用：${Object.keys(tool.actions).join('、')}）` : `未知的 action：${action}`);
  for (const k of Object.keys(args)) if (k !== 'action' && k !== 'cwd' && !spec.params.includes(k) && !(k === 'renew' && action === 'renew')) throw new ArgError(`參數 ${k} 不適用於 action ${action}（適用：${spec.params.join('、') || '無'}）`);
  for (const k of spec.required ?? []) if (args[k] === undefined) throw new ArgError(`缺少必要參數：${k}`);
  // 保留原因必填（含舊名 alias）：伺服器也會拒絕，這裡先擋下，訊息指向 MCP 參數
  if (spec.needsReason?.(args) && !args.reason?.trim()) throw new ArgError('缺少必要參數：reason（保留原因：一句話說明在做什麼、哪個 PR／分支，例如 "testing the login flow of PR #60"）');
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
  return { argv, stdin: args.json && spec.params.includes('json') ? JSON.stringify(args.json) : args.history && spec.params.includes('history') ? JSON.stringify(args.history) : '', cwd: args.cwd, lines: !!spec.lines };
}

/** 只要 argv 的簡便版（測試與除錯用）。 */
export const buildArgv = (name, args, o) => buildCall(name, args, o).argv;

/** 把字串暫存器包成 CLI 的輸出串流。 */
const sink = () => { const o = { buf: '', write(s) { o.buf += s; return true; } }; return o; };
const stdinOf = (text) => ({ isTTY: false, [Symbol.asyncIterator]: async function* () { if (text) yield text; } });

/** 清理 clientInfo.name 成 actor 名稱（只留安全字元、最長 40）。 */
export const actorOf = (clientName) => `mcp:${String(clientName || 'unknown').replace(/[^\w.@-]/g, '-').slice(0, 40) || 'unknown'}`;

/**
 * 執行一次 tool：呼叫 CLI main，回傳 MCP tools/call 的結果。CLI 失敗（非 0）→ isError，內容仍是 CLI 的 JSON（含 error、conflicts、claims、logTail）。
 * @param {typeof import('./cli.mjs').main} main
 */
export async function callTool(main, { name, arguments: args }, { env = process.env, cwd = process.cwd(), actor, signal, readOnly = false }) {
  if (!resolve(name, { readOnly })) return { error: { code: -32602, message: readOnly ? `唯讀模式不提供 ${name}` : `未知的 tool：${name}` } };
  let call;
  try { call = buildCall(name, args ?? {}, { readOnly }); } catch (e) {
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
      main(call.argv, { env: { ...env, DEVHUB_ACTOR: actor, ...(readOnly ? { DEVHUB_READ_ONLY: '1' } : {}) }, cwd: call.cwd ?? cwd, stdin: stdinOf(call.stdin), stdout: out, stderr: err, signal: ac.signal }),
      new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error(`超過 ${CALL_LIMIT_MS / 60_000} 分鐘仍未完成（devhub 可能仍在背景處理，用 devhub_observe status 查看）`)))),
    ]);
    let j;
    try { j = JSON.parse(out.buf); } catch { return { result: fail(`CLI 輸出不是 JSON（exit ${code}）：${(out.buf || err.buf).slice(0, 500)}`) }; }
    if (readOnly && Array.isArray(j.lines)) j.lines = j.lines.map((l) => redactText(l)); // 唯讀模式給 AI 建議的 agent：Log 內常見寫法的秘密先遮蔽（text 與 structuredContent 都用遮蔽後的）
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
      return reply({ protocolVersion: SUPPORTED.includes(want) ? want : LATEST, capabilities: { tools: {} }, instructions: instructionsOf(deps.readOnly), serverInfo: { name: deps.readOnly ? 'devhub-read-only' : 'devhub', version: deps.version } });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: toolList({ readOnly: deps.readOnly }) });
    case 'tools/call': {
      if (typeof msg.params?.name !== 'string') return error(-32602, '缺少 tool 名稱');
      const ac = new AbortController(), inflight = (state.inflight ??= new Map());
      inflight.set(msg.id, ac);
      try {
        const r = await callTool(deps.main, msg.params, { env: deps.env, cwd: deps.cwd, actor: actorOf(state.clientName), signal: ac.signal, readOnly: deps.readOnly });
        return r.error ? error(r.error.code, r.error.message) : reply(r.result);
      } finally { inflight.delete(msg.id); }
    }
    default: return error(-32601, `Method not found：${msg.method}`);
  }
}

/** 跑 stdio server 直到 stdin 結束；stdout 只輸出協定訊息，診斷一律走 stderr。 */
export async function runStdio({ main, env = process.env, cwd = process.cwd(), input = process.stdin, output = process.stdout, version = readVersion(ROOT), readOnly = false } = {}) {
  const state = {}, deps = { main, env, cwd, version, readOnly }, pending = new Set();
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
