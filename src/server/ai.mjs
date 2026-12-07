// AI 建議（預設關閉）：呼叫本機 agent CLI（Claude Code、Codex、Antigravity）的非互動模式，取得「說明＋建議的設定變更」的結構化 JSON。
// 安全界線：功能要先啟用、且對使用的 agent 明確授權（存在設定檔 server.ai，可撤銷）；API 端一律檢查（aiGate）。
// agent 一律唯讀、不可執行指令與改檔；MCP 只掛 devhub 唯讀 MCP（devhub mcp --read-only），其他 MCP 全關，做不到的 agent 拒絕使用；送出的設定先遮蔽（env 值完全不送）；工作目錄限定為相關專案（沒有就用空的暫存目錄）。
// AI 不直接寫設定：建議由介面以差異預覽呈現，使用者按「套用」才經既有 API（含驗證）寫入。零依賴，執行與偵測可注入以便測試。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findCli, killTree, shellLine } from './plugins.mjs';
import { redactConfig, maskUrlCreds, SECRET_KEY_RE, validateDomains } from '../shared/config.mjs';
import { UPSTREAM_HOSTS } from './svc.mjs';
import { ROOT } from '../shared/paths.mjs';

/** 支援的 agent（順序即介面列出的順序）與各自的 CLI 指令名稱。 */
export const AI_AGENTS = ['claude', 'codex', 'antigravity'];
export const AI_CLI = { claude: 'claude', codex: 'codex', antigravity: 'agy' };
/** 授權說明的版本：說明內容有實質變更時加一，既有授權隨之失效、要重新同意。 */
export const CONSENT_VERSION = 2;
/** 授權說明（CLI、MCP 顯示；介面用 i18n 的 ai.consent.*，內容一致）。 */
export const CONSENT_POINTS = [
  '會在這台電腦上執行所選 agent 的 CLI（非互動模式，限制為唯讀、不可執行指令、不可改檔）；MCP 只開 devhub 的唯讀工具，其他 MCP 一律關閉。',
  'agent 可能讀取相關專案目錄的檔案，以及它自己能取得的系統資訊（例如作業系統、路徑）。',
  '每次提問都會消耗該 agent 帳號的用量或額度。',
  '送出的內容：你的問題、相關服務與組合的設定（env 值不送，名稱像秘密的欄位與網址內的帳密會遮蔽）、專案路徑與自動推敲的候選服務，以及 agent 經 devhub 唯讀工具查到的服務狀態與 Log 尾端（常見寫法的秘密會遮蔽）；agent 會把這些內容送到它的服務供應商。',
  'AI 只提出建議，不會直接寫入設定；套用前會顯示差異，由你確認。',
];
export const AI_TIMEOUT_MS = 5 * 60_000;
export const QUESTION_MAX = 2000;
/** 送給 agent 的內容上限（字元）：Windows 的命令列長度上限約 32K，Antigravity 的提問走參數。 */
export const PROMPT_MAX = 24_000;
export const RATE = { windowMs: 10 * 60_000, max: 10 };
/** 對話模式帶入的前幾輪：最多幾輪、每輪回答的長度、合計長度（字元）；超過時從最舊的丟起。 */
export const HISTORY_TURNS = 6;
export const ANSWER_MAX = 2000;
export const HISTORY_MAX = 8000;
const OUT_MAX = 2 * 1024 * 1024;
const MAX_CHANGES = 20;

export class AiError extends Error {
  constructor(status, message, code, params = {}) { super(message); this.status = status; this.code = code; this.params = params; }
}

// ---------- 設定與授權 ----------
/** server.ai 正規化：{enabled, agent, consents:{id:{version, at}}}；舊版本的授權視為未授權。 */
export function aiSettingsOf(raw) {
  const a = raw?.server?.ai && typeof raw.server.ai === 'object' ? raw.server.ai : {};
  const consents = {};
  for (const id of AI_AGENTS) {
    const c = a.consents?.[id];
    if (c && c.version === CONSENT_VERSION && typeof c.at === 'string') consents[id] = { version: c.version, at: c.at };
  }
  return { enabled: a.enabled === true, agent: AI_AGENTS.includes(a.agent) ? a.agent : null, consents };
}

const agentName = (id) => ({ claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }[id] ?? id);

/**
 * 套用設定變更（純函式）：{enabled?, agent?, consent?:true, revoke?:true}。
 * consent／revoke 作用在 body.agent（沒給則目前的 agent，再沒有則 fallback）；撤銷正在使用的 agent 會一併關閉功能。
 * 啟用或切換到未授權的 agent 必須同時帶 consent:true，否則 403 aiNeedConsent（介面據此顯示授權說明）。
 */
export function updateAiSettings(cur, body, { now = () => new Date().toISOString(), fallback = null } = {}) {
  if (!body || typeof body !== 'object') throw new AiError(400, '設定內容必須是物件', 'aiBadRequest');
  if (body.agent !== undefined && !AI_AGENTS.includes(body.agent)) throw new AiError(400, `未知的 agent：${String(body.agent).slice(0, 40)}（可用：${AI_AGENTS.join('、')}）`, 'aiUnknownAgent', { agent: String(body.agent).slice(0, 40) });
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') throw new AiError(400, 'enabled 必須是 true 或 false', 'aiBadRequest');
  const next = { enabled: cur.enabled, agent: cur.agent, consents: { ...cur.consents } };
  const target = body.agent ?? cur.agent ?? fallback;
  if (body.revoke === true) {
    if (!target) throw new AiError(400, '請指定要撤銷授權的 agent', 'aiBadRequest');
    delete next.consents[target];
    if ((next.agent ?? fallback) === target) next.enabled = false;
    return next;
  }
  if (body.consent === true) {
    if (!target) throw new AiError(400, '請指定要授權的 agent', 'aiBadRequest');
    next.consents[target] = { version: CONSENT_VERSION, at: now() };
  }
  if (body.agent !== undefined) next.agent = body.agent;
  if (body.enabled !== undefined) next.enabled = body.enabled;
  const active = next.agent ?? fallback;
  if (next.enabled && (!active || !next.consents[active])) throw new AiError(403, `啟用前需要先同意 ${agentName(active)} 的授權說明（consent: true）`, 'aiNeedConsent', { agent: active });
  return next;
}

/** 寫回設定檔的 server.ai（只留有效欄位）。 */
export const aiSettingsRaw = (s) => ({ enabled: s.enabled, ...(s.agent ? { agent: s.agent } : {}), consents: s.consents });

/** API 閘門：未啟用或該 agent 未授權一律拒絕（介面隱藏之外的第二道防線）。回傳要使用的 agent。 */
export function aiGate(settings, agent, fallback = null) {
  if (!settings.enabled) throw new AiError(403, 'AI 建議尚未啟用：請在管理介面「設定」啟用並同意授權說明，或執行 devhub ai enable', 'aiDisabled');
  const id = agent ?? settings.agent ?? fallback;
  if (!AI_AGENTS.includes(id)) throw new AiError(400, `未知的 agent：${String(id).slice(0, 40)}`, 'aiUnknownAgent', { agent: String(id).slice(0, 40) });
  if (!settings.consents[id]) throw new AiError(403, `尚未授權使用 ${agentName(id)}：請先同意授權說明（devhub ai enable --agent ${id}）`, 'aiNotConsented', { agent: id });
  return id;
}

// ---------- 偵測 ----------
/** 每個 agent 需要的參數（以 --help 的輸出檢查；缺少代表版本太舊）。 */
export const REQUIRED_FLAGS = {
  claude: { help: ['--help'], flags: ['--print', '--output-format', '--json-schema', '--permission-mode', '--tools', '--disallowedTools', '--strict-mcp-config', '--mcp-config'] },
  codex: { help: ['exec', '--help'], flags: ['--output-schema', '--output-last-message', '--sandbox', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--disable', '--config'] },
  antigravity: { help: ['--help'], flags: ['--print', '--output-format', '--json-schema', '--mode', '--sandbox'] },
};
/**
 * 能否只掛 devhub 唯讀 MCP、關掉其他 MCP（含 plugin 註冊的）：Claude Code 用 --strict-mcp-config＋--mcp-config；Codex 用 --ignore-user-config（不讀 config.toml 的 MCP 與 plugin）＋停用 plugins、apps。
 * Antigravity 的 --settings 不接受 MCP 與 plugin 設定，改用 --gemini_dir 指向暫存目錄（設定只有唯讀 devhub 的 mcp_config.json，沒有使用者的 MCP、plugin、hook）；
 * 登入狀態不在該目錄（沿用系統鑰匙圈），不需複製憑證。--gemini_dir 不在 --help 裡，所以偵測時實際跑一次 `agy mcp list` 確認只看得到暫存設定，看不到就照舊拒絕。
 */
export const MCP_ISOLATED = { claude: true, codex: true, antigravity: 'probe' };
/** Antigravity 隔離用的設定目錄參數與探測用的 MCP 名稱。 */
export const AGY_DIR_FLAG = '--gemini_dir';
const PROBE_MCP = 'devhub-isolation-probe';
/** 在 Antigravity 的設定目錄（--gemini_dir）放 mcp_config.json，只含給定的 MCP。 */
export function writeAgyConfig(dir, servers) {
  fs.mkdirSync(path.join(dir, 'config'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: servers }));
}
/** `agy mcp list` 的輸出是否只有探測用的 MCP（表頭之外恰好一列）：代表 --gemini_dir 生效、使用者的 MCP 沒載入。 */
export const onlyProbeMcp = (text) => {
  const rows = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^NAME\s/.test(l));
  return rows.length === 1 && rows[0].split(/\s+/)[0] === PROBE_MCP;
};
/** 實測 Antigravity 能否隔離 MCP：暫存 --gemini_dir 只放探測用 MCP，`agy mcp list` 只列出它才算成立。不呼叫模型。 */
async function probeAgyIsolation(cli, { env, exec, tmp }) {
  const dir = fs.mkdtempSync(path.join(tmp, 'devhub-agy-probe-'));
  try {
    writeAgyConfig(dir, { [PROBE_MCP]: { command: process.execPath, args: ['--version'] } });
    const r = await exec({ cmd: cli, args: [`${AGY_DIR_FLAG}=${dir}`, 'mcp', 'list'], env: agentEnv(env), timeoutMs: 10_000 });
    return r.code === 0 && onlyProbeMcp(r.stdout);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 暫存檔留著無妨 */ } }
}
export const missingFlags = (id, help) => REQUIRED_FLAGS[id].flags.filter((f) => !new RegExp(`(^|[\\s,])${f.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}(?![\\w-])`, 'm').test(help));
export const versionOf = (text) => /(\d+\.\d+(?:\.\d+)?)/.exec(String(text))?.[1] ?? null;

/**
 * 偵測本機的 agent CLI：{id, cli, installed, version, supported, missing}。以「路徑＋修改時間」快取，CLI 更新後自動重查。
 * @param {{env?:object, home?:string, platform?:string, system?:boolean, exec?:Function, cache?:Map}} o
 */
export async function detectAgents({ env = process.env, home = os.homedir(), platform = process.platform, system = true, exec = runCapture, cache = new Map(), tmp = os.tmpdir() } = {}) {
  return Promise.all(AI_AGENTS.map(async (id) => {
    const cli = findCli(AI_CLI[id], { env, home, platform, system });
    if (!cli) return { id, cli: null, installed: false, version: null, supported: false, missing: [], mcpIsolation: MCP_ISOLATED[id] === true };
    let mtime = 0; try { mtime = fs.statSync(cli).mtimeMs; } catch { /* 剛被移除 */ }
    const key = `${cli}|${mtime}`;
    if (!cache.has(key)) {
      cache.set(key, (async () => {
        const [v, h] = await Promise.all([exec({ cmd: cli, args: ['--version'], env: agentEnv(env), timeoutMs: 10_000 }), exec({ cmd: cli, args: REQUIRED_FLAGS[id].help, env: agentEnv(env), timeoutMs: 10_000 })]);
        const help = `${h.stdout}\n${h.stderr}`;
        const missing = help.trim() ? missingFlags(id, help) : REQUIRED_FLAGS[id].flags;
        const mcpIsolation = MCP_ISOLATED[id] === 'probe' ? await probeAgyIsolation(cli, { env, exec, tmp }) : MCP_ISOLATED[id];
        return { version: versionOf(`${v.stdout}\n${v.stderr}`), supported: !missing.length && mcpIsolation, missing, mcpIsolation };
      })());
    }
    try { return { id, cli, installed: true, ...(await cache.get(key)) }; }
    catch (e) { cache.delete(key); return { id, cli, installed: true, version: null, supported: false, missing: [], mcpIsolation: MCP_ISOLATED[id] === true, error: e.message }; }
  }));
}

/**
 * devhub 唯讀 MCP（`devhub mcp --read-only`，src/cli/mcp.mjs）提供的 tool 與 action，AI 建議呼叫 agent 時掛的就是它：只列出、只接受這些 tool 與 action，其餘一律拒絕，tools/list 與 schema 也不出現。
 * 只收讀取：observe env（非秘密的 env 值）、config export、audit（操作參數）不收，因為 AI 建議承諾 env 值不送；舊版 tool 名稱也不收。
 * 第二道防線：唯讀模式呼叫 CLI 時帶 DEVHUB_READ_ONLY=1，CLI 的 HTTP client 拒絕所有非 GET 請求。
 */
export const READ_ONLY = {
  devhub_observe: ['Read-only: service status (port, worktree, pid, ready flag, port holder, claim holder and reason), log tail and worktree list.', ['status', 'logs', 'worktrees']],
  devhub_service: ['Read-only: service list, one service\'s config (env, environment and build.args values masked as ***), and a scan of the project for services not yet registered.', ['list', 'show', 'suggest']],
  devhub_stack: ['Read-only: stacks and their members and status.', ['list', 'show']],
  devhub_project: ['Read-only: projects (repos) that have services.', ['list']],
  devhub_repo: ['Read-only: repos that worktrees come from.', ['list']],
  devhub_claim: ['Read-only: current claims, their holders and reasons (what each holder is doing).', ['list']],
  devhub_proxy: ['Read-only: built-in HTTPS proxy status.', ['status']],
  devhub_tls: ['Read-only: proxy and certificate settings; tokens are reported only as set or not set.', ['show']],
  devhub_worktree_init: ['Read-only: worktree initialization config and per-worktree records.', ['show']],
  devhub_server: ['Read-only: devhub server status and version.', ['status']],
};

/** 預設 agent：啟動 devhub 的 agent（偵測為無法隔離 MCP 的不算，否則啟用時會先被要求授權一個不能用的 agent），再來是第一個可用、第一個已安裝的。 */
export const defaultAgent = (source, agents) => (AI_AGENTS.includes(source) && agents.find((a) => a.id === source)?.mcpIsolation !== false ? source : agents.find((a) => a.supported)?.id ?? agents.find((a) => a.installed)?.id ?? AI_AGENTS[0]);

// ---------- 指令組裝 ----------
/** agent 回覆的結構：codex 的 strict schema 不接受自由形態的物件，所以設定值放在 json 字串裡。 */
export const SUGGESTION_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'steps', 'changes'],
  properties: {
    summary: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    changes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['target', 'action', 'key', 'json', 'reason'],
        properties: { target: { type: 'string', enum: ['domain', 'service', 'stack'] }, action: { type: 'string', enum: ['add', 'update'] }, key: { type: 'string' }, json: { type: 'string' }, reason: { type: 'string' } },
      },
    },
  },
};
const READ_TOOLS = 'Read,Grep,Glob';
const DENY_TOOLS = 'Bash,Edit,Write,MultiEdit,NotebookEdit,WebFetch,WebSearch,Task,Agent';
/** agent 端的 MCP server 名稱與唯讀 tool（Claude Code 的工具名稱是 mcp__<server>__<tool>）。 */
export const MCP_NAME = 'devhub';
export const MCP_TOOLS = Object.keys(READ_ONLY);

/**
 * 給 agent 掛的 devhub 唯讀 MCP：{command, args, env}。用執行中伺服器的 node 與程式碼（執行期複本只有 src），連回同一個伺服器（port、設定檔、token 檔）。
 * @param {object} env 伺服器的環境變數
 */
export function readOnlyMcp(env = process.env, root = ROOT) {
  const e = { DEVHUB_URL: `http://127.0.0.1:${Number(env.DEVHUB_PORT) || 4999}` };
  for (const k of ['DEVHUB_CONFIG', 'DEVHUB_TOKEN_FILE']) if (env[k]) e[k] = env[k];
  return { command: process.execPath, args: [path.join(root, 'src', 'cli', 'bin.mjs'), 'mcp', '--read-only'], env: e };
}

/** TOML 的值（codex -c 用）：字串沿用 JSON 的跳脫（TOML basic string 相容），陣列與 inline table 遞迴。 */
const toml = (v) => (Array.isArray(v) ? `[${v.map(toml).join(', ')}]` : v && typeof v === 'object' ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)} = ${toml(x)}`).join(', ')}}` : JSON.stringify(v));

/**
 * 各 agent 的非互動呼叫：唯讀、不可執行工具，MCP 只有 devhub 唯讀 MCP。回傳 {cmd, args, stdin}；提問經 stdin。
 * @param {string} id agent
 * Antigravity 另回傳 configDir：呼叫端要先用 writeAgyConfig 在該目錄寫入只含唯讀 devhub 的 MCP 設定。
 * @param {{cli:string, prompt:string, schemaFile:string, outFile:string, configDir?:string, mcp:{command:string, args:string[], env:object}}} o mcp 見 readOnlyMcp；configDir 是 Antigravity 的暫存設定目錄
 */
export function buildCommand(id, { cli, prompt, schemaFile, outFile, configDir, mcp }) {
  switch (id) {
    case 'claude': {
      const allowed = [READ_TOOLS, ...MCP_TOOLS.map((t) => `mcp__${MCP_NAME}__${t}`)].join(',');
      return { cmd: cli, stdin: prompt, args: ['--print', '--output-format', 'json', '--json-schema', JSON.stringify(SUGGESTION_SCHEMA), '--permission-mode', 'dontAsk', '--tools', READ_TOOLS, '--allowedTools', allowed, '--disallowedTools', DENY_TOOLS, '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { [MCP_NAME]: { type: 'stdio', ...mcp } } }), '--no-session-persistence'] };
    }
    case 'codex': return { cmd: cli, stdin: prompt, args: ['exec', '--ignore-user-config', '--disable', 'plugins', '--disable', 'apps', '-c', `mcp_servers.${MCP_NAME}=${toml({ ...mcp, default_tools_approval_mode: 'approve' })}`, '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '--output-schema', schemaFile, '--output-last-message', outFile, '-'] };
    case 'antigravity': {
      if (!configDir) throw noIsolation(id);
      // 非互動模式無法詢問權限，被拒就結束這一輪：只允許唯讀 devhub 的 tool，以及讀取 agy 自己放 MCP tool 說明的目錄（暫存設定目錄沒有使用者的 settings.json，其餘權限維持預設）
      return { cmd: cli, stdin: null, configDir, mcpServers: { [MCP_NAME]: mcp }, args: [`${AGY_DIR_FLAG}=${configDir}`, '--output-format', 'json', '--json-schema', schemaFile, '--mode', 'plan', '--sandbox', '--settings', JSON.stringify({ permissions: { allow: [...MCP_TOOLS.map((t) => `mcp(${MCP_NAME}/${t})`), `read_file(${path.join(configDir, 'antigravity-cli', 'mcp')})`] } }), '--print', prompt] };
    }
    default: throw new AiError(400, `未知的 agent：${id}`, 'aiUnknownAgent', { agent: id });
  }
}
const noIsolation = (id) => new AiError(424, `${agentName(id)} 無法只開 devhub 唯讀 MCP、關閉其他 MCP（含 plugin 註冊的完整版 devhub），為避免 agent 能變更設定或啟停服務，AI 建議不使用它：請更新 ${AI_CLI[id]} 或改用 Claude Code、Codex`, 'aiNoMcpIsolation', { agent: id });

/** 子程序的環境：拿掉呼叫端 agent 的 session 變數（避免被當成巢狀 session），保留登入位置（CLAUDE_CONFIG_DIR、CODEX_HOME）。 */
export function agentEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!/^(CLAUDECODE|CLAUDE_CODE_|CODEX_(THREAD|SESSION|SANDBOX|MANAGED)|ANTIGRAVITY_|ORCA_|DEVHUB_)/.test(k)) out[k] = v;
  const pk = Object.keys(out).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  out[pk] = [path.dirname(process.execPath), out[pk]].filter(Boolean).join(path.delimiter); // codex 等 node 腳本要找得到 node
  return out;
}

/**
 * npm 產生的 .cmd 包裝實際執行的 Node 腳本（%dp0% 換成包裝所在目錄）；不是這種包裝或腳本不存在則回傳 null。
 * cmd.exe 無法安全傳遞含引號的參數（shellLine 會拒絕），而 claude 的 --json-schema、agy 的提問都是這種參數。
 */
export function shimScript(cmd, read = (f) => fs.readFileSync(f, 'utf8')) {
  let text; try { text = read(cmd); } catch { return null; }
  const m = /"([^"\r\n]*\.(?:js|mjs|cjs))"/i.exec(text);
  if (!m) return null;
  const file = m[1].replace(/%~?dp0%?\\?/gi, `${path.dirname(cmd)}${path.sep}`).replace(/[\\/]/g, path.sep);
  return path.isAbsolute(file) && fs.existsSync(file) ? file : null;
}

/** 執行指令並收集輸出：{code, stdout, stderr, timedOut, aborted, error}；不丟例外。Windows 的 .cmd 經 cmd.exe（含特殊字元的參數會被拒絕）。 */
export function runCapture({ cmd, args, stdin = null, env = process.env, cwd, timeoutMs = AI_TIMEOUT_MS, signal, onData = () => {}, spawnFn = spawn }) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false, timedOut = false, aborted = false, timer = null, child;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); resolve({ stdout: out, stderr: err.slice(-4000), timedOut, aborted, ...r }); } };
    const onAbort = () => { aborted = true; if (child) killTree(child); };
    try {
      const batch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
      const script = batch ? shimScript(cmd) : null; // npm 的 .cmd 包裝：直接用 node 執行，JSON schema 等參數不經 cmd.exe 轉義
      child = script ? spawnFn(process.execPath, [script, ...args], { env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
        : batch ? spawnFn(shellLine(cmd, args), [], { env, cwd, windowsHide: true, shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
          : spawnFn(cmd, args, { env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) { return finish({ code: null, error: e.message }); }
    if (signal?.aborted) onAbort(); else signal?.addEventListener?.('abort', onAbort, { once: true });
    timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.stdout?.setEncoding?.('utf8'); child.stderr?.setEncoding?.('utf8');
    child.stdout?.on('data', (d) => { if (out.length < OUT_MAX) out += d; onData(d.length); });
    child.stderr?.on('data', (d) => { err = (err + d).slice(-8000); onData(d.length); });
    child.stdin?.on('error', () => {}); // 子程序提早結束時寫入 stdin 會 EPIPE，結果以結束碼為準
    if (stdin !== null) child.stdin?.end(stdin); else child.stdin?.end();
    child.on('error', (e) => finish({ code: null, error: e.code === 'ENOENT' ? `找不到指令：${cmd}` : e.message }));
    child.on('close', (code) => finish({ code }));
  });
}

// ---------- 遮蔽與提問 ----------
/** 送給 agent 的服務設定：env、容器 environment、build.args 只留變數名稱（值完全不送），其餘依秘密規則遮蔽。 */
export function redactForAgent(conf) {
  if (!conf || typeof conf !== 'object') return conf;
  const out = redactConfig(conf);
  const names = (o) => Object.fromEntries(Object.keys(o).map((k) => [k, '<redacted>']));
  for (const k of ['env', 'environment']) if (conf[k] && typeof conf[k] === 'object') out[k] = names(conf[k]);
  if (conf.build && typeof conf.build === 'object' && conf.build.args && typeof conf.build.args === 'object') out.build = { ...out.build, args: names(conf.build.args) };
  return out;
}

/**
 * 自由文字的秘密遮蔽（前幾輪的問題與回答）：網址內的帳密、名稱像秘密的 `NAME=值`、`NAME: 值`、`"name": "值"` 的值換成 ***。
 * 只能擋常見寫法；送出前介面也提示使用者不要貼秘密。
 */
export function redactText(s) {
  const kv = /(["']?)([A-Za-z_][\w.-]{0,63})\1(\s*[:=]\s*)(["']?)([^\s"',;}]+)\4/g;
  return maskUrlCreds(String(s ?? '')).replace(kv, (m, q, k, sep, q2, v) => (SECRET_KEY_RE.test(k) && v !== '***' ? `${q}${k}${q}${sep}${q2}***${q2}` : m));
}

/**
 * 對話模式的前幾輪（{question, answer}[]，舊到新）：驗證型別、截斷、遮蔽秘密，只留最後 HISTORY_TURNS 輪且合計不超過 HISTORY_MAX。
 * 格式不符丟 400；沒給回傳空陣列（單次提問，與 0.20.0 相同）。
 */
export function normalizeHistory(h) {
  if (h === undefined || h === null) return [];
  if (!Array.isArray(h) || h.length > 100 || !h.every((x) => x && typeof x === 'object' && typeof x.question === 'string' && (x.answer === undefined || typeof x.answer === 'string'))) {
    throw new AiError(400, 'history 必須是 {question, answer} 的陣列', 'aiBadRequest');
  }
  const out = h.slice(-HISTORY_TURNS).map((x) => ({ question: redactText(x.question.trim().slice(0, QUESTION_MAX)), answer: redactText((x.answer ?? '').trim().slice(0, ANSWER_MAX)) })).filter((x) => x.question);
  while (out.length && out.reduce((n, x) => n + x.question.length + x.answer.length, 0) > HISTORY_MAX) out.shift();
  return out;
}

const FIELD_GUIDE = `devhub service config fields (services.json → services.<key>):
- key: letters first, then letters, digits, _ or -. repo: project (repo) name as listed by Orca or the "repos" setting.
- Process service: cwd (path relative to the worktree), cmd (shell command), port (integer), path (proxy route like "/app"), stripPrefix (bool; with stripPrefix or rewritePrefix, a browser GET/HEAD for the bare path without a trailing slash is redirected 302 to "<path>/" so relative assets resolve; proxy.rules take precedence), label, role.
- env {NAME: value}, envFile (relative path or list), prestart [{cmd, cwd, when: "always"|"changed", watch: [paths]}], dependsOn [keys], healthcheck {http: "/health"} | {tcp: true} | {exec: "cmd"}, requires {node: ">=20"}, restartAt ["04:00"].
- worktreeInit {copy: [glob], deps: "path"|[...], run: [cmd]}.
- Forward-only service: kind "route", path and port are required, host/listen/upstreamHost are optional. Use it for an independent upstream. Routes can share a port; never add cmd, repo, env, or lifecycle settings. To serve a whole hostname, set host and path "/". Preserve the original Host by default. When sharing a devhub listener port, bind the upstream to [::1] and set upstreamHost to "::1".
- Process env supports \${service:<key>.origin} (HTTPS origin), \${service:<key>.url} (including path) and \${service:<key>.host} (hostname and optional port). Reference only existing services with proxy routes, or add the referenced routes first. Other dollar expressions are literal. For ASP.NET Core use Section__Key or Section__0__Key. For Node, declare the reference in devhub env and read process.env; env values override envFile defaults.
- Container service: kind "container" with image or build {context, file}, ports ["host:container"], environment {...}, volumes; kind "compose" with composeFile and project.
- Proxy routing (all optional): host (serve only on this host; a bare name like "api" means api.<proxy.host>), listen (integer 1024-65535: extra HTTPS port on 127.0.0.1; the service is then served only on that port, never on 443), upstreamHost ("127.0.0.1" default, "::1" or "localhost" only: the address the proxy forwards to).
- proxy.domains (target "domain"): extra domains, each with its own certificate; only services whose host equals that domain are served there. Not proxy.host itself or its subdomains.
Stacks (stacks.<name>): {"members": ["key", "@other-stack"]} in start order.
Scenarios:
1. Split by FQDN (e.g. a share shell and a content origin on separate domains): add the domain, then a service with {"host": "share.example.dev", "path": "/"}.
2. Split by port on the same domain: {"listen": 8444, "path": "/"} serves https://<proxy.host>:8444/.
3. Backend binds only [::1] (e.g. launchSettings https://[::1]:8444): {"upstreamHost": "::1"}.
4. App decides its mode by the Host port (the proxy keeps Host, e.g. dev.example.com:8444): use the same number for listen and port with {"upstreamHost": "::1"}; listen equal to port with 127.0.0.1 is rejected (it would loop back to the proxy).`;

/**
 * 組出提問：規則、欄位說明、遮蔽過的設定、前幾輪對話與使用者的問題。lang 決定回覆語言。超過 PROMPT_MAX 時截掉設定內容（問題、對話與規則保留）。
 * @param {{question:string, context:object, lang?:string, history?:{question:string, answer:string}[]}} o history 須先經 normalizeHistory
 */
export function buildPrompt({ question, context, lang = 'zh-TW', history = [] }) {
  const head = `You are an assistant inside devhub, a local dev-server launcher with a built-in reverse proxy. Answer the user's question about configuring devhub.
Rules:
- You are read-only. Never modify files, never run commands, never call tools that write or execute. You may read files in the current directory to understand the project.
- The read-only devhub MCP tools (${MCP_TOOLS.join(', ')}) show the actual state: service status, ports and port holders, log tails, masked config, worktrees and repos. Use them when the answer depends on what is running or why something fails; they cannot change anything.
- devhub applies nothing automatically: propose config changes in "changes"; the user reviews a diff and applies them.
- Each change: target "service" or "stack", action "add" (new key) or "update" (existing key; give only the fields to change), key, json (a JSON object string with the fields), reason.
- To add an extra domain to proxy.domains: target "domain", action "add", key = the domain, json "{}". Domains can only be added, never updated or removed. Put it before the services that use it.
- Environment variable values shown as "<redacted>" are hidden from you; never output "<redacted>", "***" or guessed secrets. Leave existing env values out of updates.
- Never propose deleting anything. Keep the list short (at most ${MAX_CHANGES} changes); use an empty list when no config change is needed.
- "summary" answers the question in plain language; "steps" lists what the user should do, in order.
- Write summary, steps and reason in the language with BCP 47 tag "${lang}".
- When an earlier conversation is given, treat the new question as a follow-up; the current context below is the latest state (earlier suggestions may already be applied).

${FIELD_GUIDE}`;
  const past = history.length ? `\n\nEarlier conversation (oldest first; answers are summaries):\n${history.map((x, i) => `[${i + 1}] User: ${x.question}\n[${i + 1}] Assistant: ${x.answer || '(no answer)'}`).join('\n')}` : '';
  const tail = `${past}\n\nUser question:\n${question}`;
  let ctx = JSON.stringify(context, null, 1);
  const room = PROMPT_MAX - head.length - tail.length - 80;
  if (ctx.length > room) ctx = `${ctx.slice(0, Math.max(0, room))}\n…(truncated)`;
  return `${head}\n\nCurrent devhub context (JSON):\n${ctx}${tail}`;
}

// ---------- 結果解析 ----------
const LOGIN_RE = /not logged in|please (run )?\/?login|login required|run `?(codex|agy|claude) login|unauthori[sz]ed|invalid api key|authentication (failed|required)|sign in to|credentials? (not found|expired)/i;
const tailText = (s, n = 600) => { const t = String(s ?? '').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim(); return t.length > n ? `…${t.slice(-n)}` : t; };
const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
/** 文字中最後一個可解析的 JSON 物件（agent 有時在說明後附上 JSON）。 */
function lastJsonObject(text) {
  const s = String(text ?? '');
  for (let i = s.lastIndexOf('{'); i >= 0; i = s.lastIndexOf('{', i - 1)) { const j = tryJson(s.slice(i).trim()); if (j && typeof j === 'object') return j; }
  return null;
}
const failed = (id, detail) => (LOGIN_RE.test(detail)
  ? new AiError(401, `${agentName(id)} 尚未登入或登入已失效：請先在終端機執行 ${AI_CLI[id]} 並完成登入`, 'aiNotLoggedIn', { agent: id, cli: AI_CLI[id] })
  : new AiError(502, `${agentName(id)} 執行失敗：${tailText(detail) || '沒有輸出'}`, 'aiFailed', { agent: id, detail: tailText(detail) }));

/**
 * 解析 agent 的輸出，取得結構化結果（尚未驗證內容）。失敗丟 AiError（未登入、執行失敗、格式不符）。
 * @param {string} id agent
 * @param {{code:number|null, stdout:string, stderr:string, outText?:string|null, error?:string}} r
 */
export function parseResult(id, r) {
  if (r.error) throw failed(id, r.error);
  if (id === 'codex') {
    if (r.code !== 0) throw failed(id, `${r.stderr}\n${r.stdout}`);
    const j = tryJson(String(r.outText ?? '').trim()) ?? lastJsonObject(r.outText);
    if (!j) throw new AiError(502, 'Codex 沒有回傳可解析的 JSON', 'aiBadOutput', { agent: id });
    return j;
  }
  const j = tryJson(String(r.stdout ?? '').trim()) ?? lastJsonObject(r.stdout);
  if (!j) throw r.code === 0 ? new AiError(502, `${agentName(id)} 沒有回傳可解析的 JSON`, 'aiBadOutput', { agent: id }) : failed(id, `${r.stderr}\n${r.stdout}`);
  if (id === 'claude') {
    if (j.is_error || r.code !== 0) throw failed(id, `${j.result ?? ''}\n${r.stderr}`);
    const out = j.structured_output ?? tryJson(j.result) ?? lastJsonObject(j.result);
    if (!out) throw new AiError(502, 'Claude Code 沒有回傳結構化結果', 'aiBadOutput', { agent: id });
    return out;
  }
  if (j.status && j.status !== 'SUCCESS') throw failed(id, `${j.status} ${j.response ?? ''}\n${r.stderr}`);
  if (r.code !== 0 && !j.structured_output) throw failed(id, `${r.stderr}\n${r.stdout}`);
  const out = j.structured_output ?? lastJsonObject(j.response);
  if (!out) throw new AiError(502, 'Antigravity 沒有回傳結構化結果', 'aiBadOutput', { agent: id });
  return out;
}

const KEY_RE = /^[A-Za-z][\w-]{0,79}$/;
const STACK_RE = /^[^\u0000-\u001f/\\]{1,60}$/;
const isPlaceholder = (v) => typeof v === 'string' && (v === '<redacted>' || v === '***' || /:\*\*\*@/.test(v));
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/**
 * 驗證並整理建議：只接受 service／stack 的 add／update；值必須是物件；拿掉遮蔽用的佔位值；不合法的放進 rejected（附原因），不丟例外。
 * 寫入時仍由既有 API 完整驗證，這裡只擋格式與明顯的錯誤。
 * @param {any} raw agent 回傳的物件
 * @param {{services:object, stacks:object}} cfg 目前設定（判斷 add／update 的 key 是否存在）
 */
export function normalizeSuggestion(raw, { services = {}, stacks = {}, proxy = {} } = {}) {
  if (!raw || typeof raw !== 'object') throw new AiError(502, 'agent 回傳的結果不是物件', 'aiBadOutput');
  const changes = [], rejected = [], domains = Array.isArray(proxy?.domains) ? [...proxy.domains] : [];
  for (const c of (Array.isArray(raw.changes) ? raw.changes : []).slice(0, MAX_CHANGES)) {
    const key = str(c?.key, 253).trim(), reject = (why) => rejected.push({ target: str(c?.target, 20), action: str(c?.action, 20), key, reason: why });
    if (c?.target === 'domain') {
      if (c.action !== 'add') { reject('只接受 domain 的 add'); continue; }
      const d = key.toLowerCase();
      if (domains.includes(d)) { reject('網域已存在'); continue; }
      try { validateDomains([...domains, key], proxy?.host); } catch (e) { reject(e.message); continue; } // 與 tls apply 同一套驗證
      domains.push(d);
      changes.push({ target: 'domain', action: 'add', key: d, value: {}, reason: str(c.reason, 500) });
      continue;
    }
    if (!['service', 'stack'].includes(c?.target) || !['add', 'update'].includes(c?.action)) { reject('只接受 service／stack 的 add／update'); continue; }
    let value = typeof c.json === 'string' ? tryJson(c.json) : c.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) { reject('json 不是物件'); continue; }
    const exists = c.target === 'service' ? Object.hasOwn(services, key) : Object.hasOwn(stacks, key);
    if (c.target === 'service' && !KEY_RE.test(key)) { reject('服務 key 格式不符'); continue; }
    if (c.target === 'stack' && !STACK_RE.test(key)) { reject('組合名稱格式不符'); continue; }
    if (c.action === 'update' && !exists) { reject(`${key} 不存在，無法修改`); continue; }
    if (c.action === 'add' && exists) { reject(`${key} 已存在，無法新增`); continue; }
    if (c.target === 'service') {
      value = { ...value };
      delete value.key;
      for (const k of ['env', 'environment']) {
        if (value[k] && typeof value[k] === 'object') value[k] = Object.fromEntries(Object.entries(value[k]).filter(([, v]) => !isPlaceholder(v)));
        if (value[k] && !Object.keys(value[k]).length) delete value[k];
      }
      if (!Object.keys(value).length) { reject('沒有可套用的欄位'); continue; }
      // 與 validateService 同一條規則：預覽階段就擋下，不讓使用者套用必定失敗的變更
      if (value.upstreamHost !== undefined && !UPSTREAM_HOSTS.includes(String(value.upstreamHost).trim().toLowerCase())) { reject(`upstreamHost 只能是 ${UPSTREAM_HOSTS.join('、')}`); continue; }
    } else {
      const members = Array.isArray(value) ? value : value.members;
      if (!Array.isArray(members) || !members.length || !members.every((m) => typeof m === 'string' && m)) { reject('members 必須是非空的字串陣列'); continue; }
      value = { members };
    }
    changes.push({ target: c.target, action: c.action, key, value, reason: str(c.reason, 500) });
  }
  const rank = { domain: 0, service: 1, stack: 2 }; // 套用順序：網域先寫，服務的 host 才有自己的憑證與隔離
  changes.sort((a, b) => rank[a.target] - rank[b.target]);
  return { summary: str(raw.summary, 4000), steps: (Array.isArray(raw.steps) ? raw.steps : []).filter((s) => typeof s === 'string').slice(0, 20).map((s) => s.slice(0, 500)), changes, rejected };
}

// ---------- 工作（一次一個）與限流 ----------
/**
 * AI 建議的執行服務：一次只跑一個、每 10 分鐘最多 RATE.max 次；可取消、逾時。
 * @param {{detect:()=>Promise<object[]>, run?:Function, now?:()=>number, timeoutMs?:number, rate?:{windowMs:number,max:number}, env?:object, tmp?:string}} o
 */
export function createAiService({ detect, run = runCapture, now = Date.now, timeoutMs = AI_TIMEOUT_MS, rate = RATE, env = process.env, tmp = os.tmpdir(), mcp = readOnlyMcp(env) }) {
  let job = null, ctl = null, seq = 0, starting = false; // starting：偵測 CLI 期間（await）也算忙碌，避免兩個請求同時通過檢查
  const asked = []; // 限流：視窗內的提問時間
  const view = () => (job ? { ...structuredClone(job), elapsedMs: (job.endedAt ?? now()) - job.startedAt } : null);

  /**
   * 開始一次提問（背景執行，回傳工作快照）。呼叫前必須已通過 aiGate。
   * @param {{agent:string, question:string, context:object, cwd?:string|null, lang?:string, history?:object[], cfg:{services:object, stacks:object}, onDone?:Function}} o
   */
  async function ask({ agent, question, context, cwd = null, lang, history, cfg, onDone = () => {} }) {
    if (job?.state === 'running' || starting) throw new AiError(409, '已有 AI 建議進行中，請等它完成或取消', 'aiBusy');
    const q = typeof question === 'string' ? question.trim() : '';
    if (!q) throw new AiError(400, '請輸入問題', 'aiNoQuestion');
    if (q.length > QUESTION_MAX) throw new AiError(400, `問題太長（上限 ${QUESTION_MAX} 字）`, 'aiQuestionTooLong', { max: QUESTION_MAX });
    const past = normalizeHistory(history);
    const t = now();
    while (asked.length && asked[0] <= t - rate.windowMs) asked.shift();
    if (asked.length >= rate.max) throw new AiError(429, `提問太頻繁：每 ${Math.round(rate.windowMs / 60_000)} 分鐘最多 ${rate.max} 次`, 'aiRateLimited', { max: rate.max, minutes: Math.round(rate.windowMs / 60_000), retryAfterSec: Math.ceil((asked[0] + rate.windowMs - t) / 1000) });
    starting = true;
    let info;
    try { info = (await detect()).find((a) => a.id === agent); } finally { starting = false; }
    if (!info?.installed) throw new AiError(424, `找不到 ${AI_CLI[agent]} 指令：請先安裝 ${agentName(agent)} 並登入`, 'aiNotInstalled', { agent, cli: AI_CLI[agent] });
    if (info.mcpIsolation === false) throw noIsolation(agent);
    if (!info.supported) throw new AiError(424, `${agentName(agent)} ${info.version ?? ''} 不支援需要的參數（${info.missing.join('、') || '無法讀取 --help'}）：請更新 ${AI_CLI[agent]}`, 'aiUnsupported', { agent, version: info.version ?? '?', missing: info.missing.join(', ') });
    asked.push(t);
    const mine = job = { id: `${(++seq).toString(36)}-${t.toString(36)}`, state: 'running', agent, version: info.version, phase: 'starting', question: q, turns: past.length, startedAt: t, endedAt: null, outputBytes: 0, ok: null, cancelled: false, result: null, error: null, code: null, params: null };
    const c = ctl = new AbortController();
    (async () => {
      const dir = fs.mkdtempSync(path.join(tmp, 'devhub-ai-'));
      try {
        const schemaFile = path.join(dir, 'schema.json'), outFile = path.join(dir, 'answer.json');
        fs.writeFileSync(schemaFile, JSON.stringify(SUGGESTION_SCHEMA));
        const work = cwd && fs.existsSync(cwd) ? cwd : fs.mkdtempSync(path.join(dir, 'cwd-')); // 沒有相關專案：空目錄，agent 讀不到其他專案
        const { configDir, mcpServers, ...spec } = buildCommand(agent, { cli: info.cli, prompt: buildPrompt({ question: q, context, lang, history: past }), schemaFile, outFile, configDir: path.join(fs.realpathSync(dir), 'agy'), mcp }); // 實際路徑：agy 以 /private/var 比對權限，macOS 的 tmp 是 /var 的連結
        if (configDir) writeAgyConfig(configDir, mcpServers);
        mine.phase = 'running';
        const r = await run({ ...spec, env: agentEnv(env), cwd: work, timeoutMs, signal: c.signal, onData: (n) => { mine.outputBytes += n; } });
        if (r.aborted) throw new AiError(499, '已取消', 'aiCancelled');
        if (r.timedOut) throw new AiError(504, `${agentName(agent)} 逾時（${Math.round(timeoutMs / 1000)} 秒）`, 'aiTimeout', { agent, sec: Math.round(timeoutMs / 1000) });
        mine.phase = 'parsing';
        let outText = null; try { outText = fs.readFileSync(outFile, 'utf8'); } catch { /* 只有 codex 會寫 */ }
        mine.result = normalizeSuggestion(parseResult(agent, { ...r, outText }), cfg);
        mine.ok = true;
      } catch (e) {
        mine.ok = false; mine.cancelled = e.code === 'aiCancelled';
        mine.error = e.message; mine.code = e.code ?? 'aiFailed'; mine.params = e.params ?? null;
      } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 暫存檔留著無妨 */ }
        mine.state = 'done'; mine.phase = 'done'; mine.endedAt = now();
        if (ctl === c) ctl = null;
        try { onDone(structuredClone(mine)); } catch { /* 稽核失敗不影響結果 */ }
      }
    })();
    return view();
  }

  /** 取消進行中的提問；沒有進行中的回傳 false。 */
  function cancel() {
    if (job?.state !== 'running' || !ctl) return false;
    ctl.abort();
    return true;
  }

  return { ask, cancel, status: view };
}
