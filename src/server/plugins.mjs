// 各 agent 的 devhub plugin 偵測、代為安裝與更新（零依賴）。
// 偵測只讀檔（Claude Code 的 installed_plugins.json 與快取目錄、Codex 的 plugin 快取、Antigravity 的 plugin 目錄、Orca 的 plugin 目錄、git clone），
// 安裝與更新只執行該 agent 官方的指令（claude／codex／agy／orca／git），絕不改任何 agent 的設定檔、不提權；失敗只回報原因與手動步驟，不留鎖。
// 權限核准只有一條路：Orca 列出權限後，使用者在管理介面按下核准（approve），用的是伺服器自己從那次輸出讀到的 fingerprint。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { compareSemver } from '../shared/serverctl.mjs';

/** Claude Code、Codex 的 plugin 識別（plugin@marketplace）。 */
export const PLUGIN_ID = 'devhub@devhub';
export const MARKETPLACE_NAME = 'devhub';
export const REPO_URL = 'https://github.com/vantist/DevHub';
const REPO_SLUG = 'vantist/DevHub';
/** 可更新的對象；順序即介面列出的順序。 */
export const AGENT_IDS = ['claude', 'codex', 'antigravity', 'orca', 'clone'];
/** 可代為安裝的對象（git clone 不是 plugin，不在其中）。 */
export const INSTALL_IDS = ['claude', 'codex', 'antigravity', 'orca'];
/** Orca CLI 用這個 exit code 表示要使用者看過權限後自行核准。 */
const ORCA_NEEDS_APPROVAL = 3;
/** Orca 的 plugin 識別（<repo owner>.<id>）。 */
export const ORCA_PLUGIN_KEY = 'vantist.devhub';
/** Orca CLI 的指令名稱：Linux 上的 `orca` 是 GNOME 螢幕閱讀器。 */
export const ORCA_BIN = process.platform === 'linux' ? 'orca-ide' : 'orca';
/** 單一步驟的逾時：marketplace 更新要連 GitHub 下載，網路慢時比一般指令久。 */
export const STEP_TIMEOUT_MS = 180_000;
/** 每個步驟回報的輸出摘要上限（字元）；只留尾端，因為錯誤原因通常在最後。 */
export const OUTPUT_MAX = 2000;

/** 錯誤：status 是 HTTP 狀態碼，code 供介面翻譯。 */
export class PluginError extends Error {
  constructor(status, message, code, params = {}) { super(message); this.status = status; this.code = code; this.params = params; }
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
/** 去掉 ANSI 色碼，並遮蔽網址內的帳密。 */
export const cleanOutput = (s) => String(s ?? '').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\/\/[^/@\s]+@/g, '//').replace(/\r/g, '').trim();
const tail = (s) => (s.length > OUTPUT_MAX ? `…${s.slice(-OUTPUT_MAX)}` : s);

/** 目錄裡 devhub 的版本：package.json，沒有就讀各 agent 的 manifest（舊版本目錄結構不同）。 */
export function versionOf(dir) {
  for (const f of ['package.json', '.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json', 'plugin.json', '.codex-plugin/plugin.json']) {
    const v = readJson(path.join(dir, ...f.split('/')))?.version;
    if (typeof v === 'string' && compareSemver(v, '0.0.0') != null) return v;
  }
  return null;
}

/** parent 底下版本最高的 devhub 版本目錄（Claude Code、Codex 的快取都以版本號分資料夾）；沒有回傳 null。 */
function highestVersionDir(parent) {
  let best = null;
  try {
    for (const e of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const root = path.join(parent, e.name), version = versionOf(root);
      if (version && (!best || compareSemver(version, best.version) > 0)) best = { root, version };
    }
  } catch { /* 沒有這個目錄 */ }
  return best;
}

/** Orca 的使用者資料目錄（Electron 的 userData）。 */
const orcaUserData = (env, home) => env.ORCA_USER_DATA_PATH || (process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'orca')
  : process.platform === 'win32' ? path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'orca') : path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca'));

const dirs = (env, home) => ({
  claude: env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'),
  codex: env.CODEX_HOME || path.join(home, '.codex'),
  antigravity: path.join(home, '.gemini', 'config', 'plugins', 'devhub'),
  orca: path.join(orcaUserData(env, home), 'plugins', ORCA_PLUGIN_KEY),
});

/** Orca：每個版本放在以內容雜湊命名的子目錄，`current` 檔記錄使用中的那個；讀不到就取版本最高的。 */
function orcaInstall(dir) {
  let hash = '';
  try { hash = fs.readFileSync(path.join(dir, 'current'), 'utf8').trim(); } catch { /* 沒安裝，或格式改了 */ }
  const root = path.join(dir, hash), version = /^[0-9a-f]+$/.test(hash) ? versionOf(root) : null;
  return version ? { root, version } : highestVersionDir(dir);
}

/** Claude Code：installed_plugins.json 登記的最高版本（以安裝目錄內的版本為準，檔案登記的版本當後備）；登記缺漏時掃快取目錄。 */
function claudeInstall(dir) {
  const rec = readJson(path.join(dir, 'plugins', 'installed_plugins.json'))?.plugins?.[PLUGIN_ID];
  let best = null;
  for (const e of Array.isArray(rec) ? rec : []) {
    if (typeof e?.installPath !== 'string') continue;
    const version = versionOf(e.installPath) ?? (typeof e.version === 'string' ? e.version : null);
    if (version && (!best || compareSemver(version, best.version) > 0)) best = { root: e.installPath, version };
  }
  return best ?? highestVersionDir(path.join(dir, 'plugins', 'cache', MARKETPLACE_NAME, 'devhub'));
}

/** 各 agent 目前安裝的 devhub：{claude, codex, antigravity, orca}，沒裝的是 null（clone 另由來源目錄判斷）。 */
export function installedPlugins({ env = process.env, home = os.homedir() } = {}) {
  const d = dirs(env, home);
  const agy = versionOf(d.antigravity);
  return {
    claude: claudeInstall(d.claude),
    codex: highestVersionDir(path.join(d.codex, 'plugins', 'cache', MARKETPLACE_NAME, 'devhub')),
    antigravity: agy ? { root: d.antigravity, version: agy } : null,
    orca: orcaInstall(d.orca),
  };
}

/** 真實路徑（解開 symlink、Windows 8.3 短檔名）；路徑本身不存在時解開最近的既有上層再接回其餘，兩邊才能互相比較。 */
const real = (p) => {
  let cur = path.resolve(p), rest = '';
  for (;;) {
    try { cur = fs.realpathSync.native(cur); break; } catch { const up = path.dirname(cur); if (up === cur) break; rest = path.join(path.basename(cur), rest); cur = up; }
  }
  const r = path.join(cur, rest);
  return process.platform === 'win32' ? r.toLowerCase() : r;
};
const inside = (child, parent) => { const rel = path.relative(real(parent), real(child)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

/**
 * 伺服器的來源目錄（sourceRoot）屬於哪個 agent：claude／codex／antigravity／orca／clone；都不是（自訂路徑）回傳 null。
 * 先看 git clone（有 .git），其餘看是否落在各 agent 的 plugin 目錄底下。
 */
export function sourceAgent(sourceRoot, { env = process.env, home = os.homedir() } = {}) {
  if (!sourceRoot) return null;
  if (fs.existsSync(path.join(sourceRoot, '.git'))) return 'clone';
  const d = dirs(env, home);
  if (inside(sourceRoot, path.join(d.claude, 'plugins'))) return 'claude';
  if (inside(sourceRoot, path.join(d.codex, 'plugins'))) return 'codex';
  if (inside(sourceRoot, d.antigravity)) return 'antigravity';
  if (inside(sourceRoot, d.orca)) return 'orca';
  return null;
}

/** 找 CLI 的絕對路徑：PATH 加上常見安裝位置（從 hook 或 Claude App 啟動的伺服器 PATH 可能很精簡）；找不到回傳 null。 */
export function findCli(name, { env = process.env, home = os.homedir(), platform = process.platform, system = true } = {}) {
  const win = platform === 'win32';
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const extra = win
    ? [env.APPDATA && path.join(env.APPDATA, 'npm'), env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'), path.join(home, '.local', 'bin'), system && env.ProgramFiles && path.join(env.ProgramFiles, 'Git', 'cmd')]
    : [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), ...(system ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'] : [])]; // system:false 只給測試用：不讓本機已安裝的 CLI 影響結果
  // macOS 的 Orca 沒把 CLI 註冊到 PATH 時，用 app 內附的
  if (name === 'orca' && platform === 'darwin') extra.push(...[home, ...(system ? ['/'] : [])].map((d) => path.join(d, 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin')));
  const names = win ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`] : [name];
  for (const d of [...String(env[key] ?? '').split(path.delimiter), ...extra].filter(Boolean)) {
    for (const n of names) { const f = path.join(d, n); try { if (fs.statSync(f).isFile()) return f; } catch { /* 下一個 */ } }
  }
  return null;
}

/** 安裝或更新某個 agent 要執行的步驟：[{cmd, args, label}]；label 是給人看的指令字串（手動步驟與進度顯示都用它）。 */
export function stepsFor(id, { cli = null, root = null, action = 'update' } = {}) {
  const c = (bin, ...args) => ({ cmd: cli ?? bin, args, label: [bin, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ') });
  if (action === 'install') {
    switch (id) {
      case 'claude': return [c('claude', 'plugin', 'marketplace', 'add', REPO_SLUG), c('claude', 'plugin', 'install', PLUGIN_ID)];
      case 'codex': return [c('codex', 'plugin', 'marketplace', 'add', REPO_SLUG), c('codex', 'plugin', 'add', PLUGIN_ID)];
      case 'antigravity': return [c('agy', 'plugin', 'install', REPO_URL)];
      case 'orca': return [c(ORCA_BIN, 'plugin', 'install', REPO_SLUG)];
      default: return [];
    }
  }
  switch (id) {
    case 'claude': return [c('claude', 'plugin', 'marketplace', 'update', MARKETPLACE_NAME), c('claude', 'plugin', 'update', PLUGIN_ID)];
    case 'codex': return [c('codex', 'plugin', 'marketplace', 'upgrade', MARKETPLACE_NAME), c('codex', 'plugin', 'add', PLUGIN_ID)];
    case 'antigravity': return [c('agy', 'plugin', 'install', REPO_URL)];
    case 'orca': return [c(ORCA_BIN, 'plugin', 'update', ORCA_PLUGIN_KEY)];
    case 'clone': return [c('git', '-C', root, 'pull', '--ff-only')];
    default: return [];
  }
}
/** 讀不懂權限清單時，Orca 原始輸出保留的上限；手動指令接在截斷之後，一定看得到。 */
const UNREAD_OUTPUT_MAX = 20_000;
/** 核准畫面單一欄位的上限；超過就不提供介面核准（權限說明絕不截短）。 */
const FIELD_MAX = 2000;
/** 開頭一定是英數字：不可能被 Orca CLI 當成另一個旗標，也不含 cmd.exe 的特殊字元。 */
const FINGERPRINT = /^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$/;

const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** 能完整呈現的字串；不是字串、空白或過長回傳 null。 */
const text = (v) => { const s = typeof v === 'string' ? cleanOutput(v) : ''; return s && s.length <= FIELD_MAX ? s : null; };
/** 選填欄位：沒給是 null；給了卻無法呈現是 undefined（整份作廢，不能默默漏掉）。 */
const optional = (v) => (v == null || v === '' ? null : text(v) ?? undefined);
const strings = (v) => { const out = v == null ? [] : Array.isArray(v) ? v.map(text) : null; return out?.every(Boolean) ? out : null; };
/** 每一筆都讀得懂才回傳；漏掉任何一筆，使用者看到的就不是完整的權限。 */
const entries = (list, required, extra = []) => {
  if (!Array.isArray(list)) return null;
  const out = list.map((e) => {
    const must = required.map((k) => [k, text(e?.[k])]), may = extra.map((k) => [k, optional(e?.[k])]);
    return must.every(([, v]) => v) && may.every(([, v]) => v !== undefined) ? Object.fromEntries([...must, ...may].filter(([, v]) => v)) : null;
  });
  return out.every(Boolean) ? out : null;
};

/** plugin 從哪裡來；沒有來源就無法判斷該不該信任，回傳 null。 */
function approvalSource(s) {
  const repository = text(s?.repository ?? s?.url ?? s?.path), ref = optional(s?.ref), commit = optional(s?.commit);
  if (!repository || ref === undefined || commit === undefined) return null;
  return { repository, ref, commit: commit?.slice(0, 12) ?? null, official: s.official === true };
}

/** 更新時多要求的存取；格式不明回傳 undefined。 */
function approvalUpdate(u) {
  if (u == null) return null;
  const g = u.growth ?? {}, moved = u.repositoryMoved;
  if (!isObject(u) || !isObject(g)) return undefined;
  const from = optional(u.fromVersion), capabilities = strings(g.capabilities), execution = optional(g.execution), contributions = strings(g.contributions);
  const movedTo = moved == null ? null : text(moved.to) ?? undefined;
  if (!capabilities || !contributions || [from, execution, movedTo].includes(undefined)) return undefined;
  return { from, added: [...capabilities, ...(execution ? [execution] : []), ...contributions], movedTo };
}

/**
 * 從 `orca plugin install|update --json` 的錯誤回應取出要使用者核准的內容。
 * 任何一部分缺少或無法完整呈現（Orca 改了格式、不是 devhub 的 plugin、沒有來源、欄位過長）都回傳 null：不提供介面核准。
 */
export function parseOrcaApproval(stdout) {
  const err = parseJson(stdout)?.error, d = err?.data, g = d?.grants;
  if (!['approval_required', 'approval_stale'].includes(err?.code) || typeof err.message !== 'string' || d?.pluginKey !== ORCA_PLUGIN_KEY) return null;
  const fingerprint = d.approvalFingerprint, version = text(d.version), access = text(g?.executionDescription);
  const capabilities = entries(g?.capabilities, ['kind', 'description']), contributions = entries(g?.contributions, ['kind', 'name'], ['detail']), replacements = entries(g?.replacements ?? [], ['command', 'action']);
  const source = approvalSource(d.source), update = approvalUpdate(d.update);
  if (typeof fingerprint !== 'string' || !FINGERPRINT.test(fingerprint) || !version || !access || !capabilities || !contributions || !replacements || !source || update === undefined) return null;
  return { fingerprint, stale: err.code === 'approval_stale', name: text(d.name) ?? ORCA_PLUGIN_KEY, version, access, capabilities, contributions, replacements, source, update };
}

/** Orca 的 --json 回應轉成給人看的輸出（舊版介面與 CLI 直接顯示它）；看不懂的原樣保留。 */
function orcaOutput(r, approval, label) {
  const j = parseJson(r.stdout), message = typeof j?.error?.message === 'string' ? j.error.message : null;
  if (j?.ok && typeof j.result?.pluginKey === 'string') return [j.result.pluginKey, j.result.version, j.result.status ?? 'installed'].filter((v) => typeof v === 'string').join(' ');
  const next = j?.error?.data?.nextSteps;
  const said = message && cleanOutput([message, ...(Array.isArray(next) ? next.filter((s) => typeof s === 'string') : [])].join('\n'));
  if (r.code !== ORCA_NEEDS_APPROVAL) return said ? tail(said) : r.output ?? '';
  if (approval) return `${cleanOutput(message)}\n\nTo approve, run: ${label} --approve ${approval.fingerprint}`;
  const raw = said || cleanOutput(r.stdout) || (r.output ?? '');
  // 權限可能不完整，所以只給不帶 --approve 的指令：在終端機跑一次就看得到完整清單與核准指令
  return `${raw.length > UNREAD_OUTPUT_MAX ? `${raw.slice(0, UNREAD_OUTPUT_MAX)}…` : raw}\n\nTo review the permissions and approve, run in a terminal: ${label}`;
}

const CLI_NAME = { claude: 'claude', codex: 'codex', antigravity: 'agy', orca: ORCA_BIN, clone: 'git' };

/**
 * 偵測本機所有 devhub 來源，附上與最新版的關係與可用的更新方式；missing 是本機有該環境但還沒裝 devhub plugin 的 agent。
 * @param {{sourceRoot?:string, running?:string, remote?:string|null, env?:object, home?:string, platform?:string}} o
 *   running：執行中伺服器的版本；remote：背景檢查得到的遠端最新版（沒有就以 running 為準）。
 * @returns {{agents: object[], missing: object[], source: string|null, latest: string|null}}
 */
export function detectPlugins({ sourceRoot = null, running = null, remote = null, env = process.env, home = os.homedir(), platform = process.platform, system = true } = {}) {
  const inst = installedPlugins({ env, home }), source = sourceAgent(sourceRoot, { env, home });
  if (sourceRoot && fs.existsSync(path.join(sourceRoot, '.git'))) inst.clone = { root: sourceRoot, version: versionOf(sourceRoot) ?? running };
  const latest = [running, remote].filter((v) => v && compareSemver(v, '0.0.0') != null).reduce((a, b) => (a && compareSemver(a, b) >= 0 ? a : b), null);
  const agents = AGENT_IDS.filter((id) => inst[id]).map((id) => {
    const { root, version } = inst[id], cli = findCli(CLI_NAME[id], { env, home, platform, system });
    return {
      id, version, root, current: source === id, behind: !!latest && compareSemver(version, latest) < 0,
      cli, canUpdate: !!cli, cmds: stepsFor(id, { root }).map((s) => s.label),
      hint: cli ? null : id === 'claude' ? 'app' : 'noCli', // 只裝 Claude App 沒有 claude 指令：請在 App 內用 /plugin 更新
    };
  });
  // 「有這個環境」＝找得到它的 CLI；只裝 App 沒有 CLI 的（Claude、Orca）看資料目錄。兩者都沒有就不列，不打擾使用者
  const appData = { claude: dirs(env, home).claude, orca: orcaUserData(env, home) };
  const missing = INSTALL_IDS.filter((id) => !inst[id]).flatMap((id) => {
    const cli = findCli(CLI_NAME[id], { env, home, platform, system });
    if (!cli && !(appData[id] && fs.existsSync(appData[id]))) return [];
    return [{ id, cli, canInstall: !!cli, cmds: stepsFor(id, { action: 'install' }).map((s) => s.label), hint: cli ? null : id === 'claude' ? 'app' : 'noCli' }];
  });
  return { agents, missing, source, latest };
}

/** Windows 的 .cmd／.bat 必須經 cmd.exe：比照 platform.mjs 的 cmdSpec 拼成單一命令字串（args 為空，避免 Node 的 DEP0190）；含 cmd.exe 特殊字元的參數拒絕。 */
export function shellLine(cmd, args) {
  const all = [cmd, ...args];
  if (all.some((a) => /[%"^&|<>!\r\n]/.test(a))) throw new Error(`參數含不允許的字元：${all.join(' ')}`);
  return all.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
}

/** 結束整個程序樹：Windows 用 taskkill /T /F（只殺 cmd.exe 會留下子程序占住 pipe），其餘直接 SIGKILL。 */
export function killTree(child) {
  try {
    if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    else child.kill('SIGKILL');
  } catch { /* 已結束 */ }
}

/** 執行一個外部指令：回傳 {ok, code, output, error}；逾時、找不到指令都不丟例外。captureStdout 另外回傳完整的 stdout（解析 JSON 用）。 */
export function runStep({ cmd, args, env, cwd, timeoutMs = STEP_TIMEOUT_MS, spawnFn = spawn, captureStdout = false }) {
  return new Promise((resolve) => {
    const childEnv = { ...env, GIT_TERMINAL_PROMPT: '0' };
    const pk = Object.keys(childEnv).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    childEnv[pk] = [path.dirname(process.execPath), childEnv[pk]].filter(Boolean).join(path.delimiter); // codex 等 node 腳本要找得到 node
    let buf = '', stdout = '', done = false, timedOut = false, timer = null;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve({ output: tail(cleanOutput(buf)), ...(captureStdout ? { stdout } : {}), ...r }); } };
    const batch = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
    let child;
    try {
      child = batch ? spawnFn(shellLine(cmd, args), [], { env: childEnv, cwd, windowsHide: true, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
        : spawnFn(cmd, args, { env: childEnv, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { return finish({ ok: false, code: null, error: e.message }); }
    timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    const take = (d) => { buf = (buf + d).slice(-8000); };
    for (const s of [child.stdout, child.stderr]) { s?.setEncoding?.('utf8'); s?.on('data', take); } // 以字串解碼，多位元組字元跨 chunk 不會亂碼
    if (captureStdout) child.stdout?.on('data', (d) => { if (stdout.length < 200_000) stdout += d; });
    child.on('error', (e) => finish({ ok: false, code: null, error: e.code === 'ENOENT' ? `找不到指令：${cmd}` : e.message }));
    child.on('close', (code, sig) => finish(code === 0 && !timedOut ? { ok: true, code } : { ok: false, code, error: timedOut ? `逾時（${Math.round(timeoutMs / 1000)} 秒）` : sig ? `被中止（${sig}）` : `結束碼 ${code}` }));
  });
}

/**
 * 安裝與更新服務：一次只跑一個工作，逐個 agent 依序執行它的步驟；每個 agent 獨立，一個失敗不影響其餘。
 * @param {{env?:object, home?:string, snapshot:()=>{sourceRoot:string|null, running:string, remote:string|null}, run?:Function, now?:()=>number}} o
 */
export function createPluginService({ env = process.env, home = os.homedir(), system = true, snapshot, run = runStep, now = Date.now, timeoutMs = STEP_TIMEOUT_MS }) {
  let job = null, seq = 0;
  const detect = () => detectPlugins({ ...snapshot(), env, home, system });
  const view = () => (job ? structuredClone(job) : null);

  function status() { return { ...detect(), job: view() }; }

  /** 啟動安裝或更新工作；回傳工作的快照，實際執行在背景，完成時呼叫 onDone(job)。fingerprint 只由 approve 傳入。 */
  function start(ids, { action = 'update', onDone = () => {}, fingerprint = null } = {}) {
    const install = action === 'install';
    if (job?.state === 'running') throw new PluginError(409, '已有安裝或更新工作進行中', 'pluginBusy');
    if (!Array.isArray(ids) || !ids.length || ids.some((i) => typeof i !== 'string')) throw new PluginError(400, 'agents 必須是非空的 agent 名稱陣列', 'pluginBadAgents');
    const want = [...new Set(ids)], found = detect(), known = install ? found.missing : found.agents, valid = install ? INSTALL_IDS : AGENT_IDS;
    for (const id of want) {
      if (!valid.includes(id)) throw new PluginError(400, `未知的 agent：${id.slice(0, 40)}（可用：${valid.join('、')}）`, 'pluginUnknownAgent', { agent: id.slice(0, 40) });
      const a = known.find((x) => x.id === id);
      if (!a && install && found.agents.some((x) => x.id === id)) throw new PluginError(409, `${id} 已經裝了 devhub plugin；要換新版請用更新`, 'pluginInstalled', { agent: id });
      if (!a && install) throw new PluginError(404, `這台沒有偵測到 ${id}`, 'pluginNoEnv', { agent: id });
      if (!a) throw new PluginError(404, `這台沒有偵測到 ${id} 的 devhub plugin`, 'pluginNotInstalled', { agent: id });
      if (!(install ? a.canInstall : a.canUpdate)) throw new PluginError(409, `找不到 ${CLI_NAME[id]} 指令，無法代為${install ? '安裝' : '更新'}；請手動執行：${a.cmds.join(' && ')}`, install ? 'pluginNoInstallCli' : 'pluginNoCli', { agent: id, cmd: a.cmds.join(' && ') });
    }
    const mine = job = { id: `${now().toString(36)}-${++seq}`, action, state: 'running', ok: null, startedAt: now(), endedAt: null, agents: want.map((id) => ({ id, state: 'pending', from: known.find((x) => x.id === id).version ?? null, to: null, unchanged: false, needsApproval: false, approval: null, error: null, steps: [] })) };
    (async () => {
      for (const ag of mine.agents) {
        ag.state = 'running';
        try {
          const cur = install ? known.find((x) => x.id === ag.id) : detect().agents.find((x) => x.id === ag.id);
          for (const s of stepsFor(ag.id, { cli: cur.cli, root: cur.root, action })) {
            const orca = ag.id === 'orca', approve = orca && fingerprint ? ['--approve', fingerprint] : [];
            const st = { cmd: [s.label, ...approve].join(' '), state: 'running', code: null, output: '' };
            ag.steps.push(st);
            const r = await run({ cmd: s.cmd, args: [...s.args, ...approve, ...(orca ? ['--json'] : [])], env, cwd: ag.id === 'clone' ? cur.root : undefined, timeoutMs, captureStdout: orca });
            const approval = orca && r.code === ORCA_NEEDS_APPROVAL ? parseOrcaApproval(r.stdout) : null;
            Object.assign(st, { state: r.ok ? 'ok' : 'fail', code: r.code, output: orca ? orcaOutput(r, approval, s.label) : r.output ?? '' });
            if (!r.ok) {
              ag.needsApproval = orca && r.code === ORCA_NEEDS_APPROVAL; // state 仍是 fail：舊版 CLI／介面才不會當成成功
              ag.approval = approval;
              ag.error = ag.needsApproval ? 'Orca 需要你看過權限後核准' : r.error ?? `結束碼 ${r.code}`;
              break;
            }
          }
          const after = detect().agents.find((x) => x.id === ag.id);
          ag.to = after?.version ?? null;
          if (!ag.error && !install) ag.unchanged = ag.to === ag.from && !!snapshot().remote && compareSemver(ag.to, snapshot().remote) < 0; // 指令成功但版本沒變：來源（marketplace）還沒有新版
          ag.state = ag.error ? 'fail' : 'ok';
        } catch (e) { ag.state = 'fail'; ag.error = e.message; for (const st of ag.steps) if (st.state === 'running') st.state = 'fail'; }
      }
    })().catch((e) => { mine.error = e.message; }).finally(() => {
      mine.ok = !mine.error && mine.agents.every((a) => a.state === 'ok'); mine.state = 'done'; mine.endedAt = now(); // 無論如何收尾：不留執行中的鎖
      try { onDone(structuredClone(mine)); } catch { /* 稽核失敗不影響結果 */ }
    });
    return view();
  }

  /**
   * 使用者在介面按下核准：用上一個工作從 Orca 讀到的 fingerprint 重跑同一個動作。呼叫端只指定要核准哪一次結果（jobId），
   * 指令內容與 fingerprint 都不由它決定；開新工作後舊的 jobId 就失效。Orca 發現內容變了會回新的 fingerprint，使用者要重看重按。
   */
  function approve(jobId, { onDone } = {}) {
    const ag = job && job.id === jobId && job.state === 'done' ? job.agents.find((a) => a.approval) : null;
    if (!ag) throw new PluginError(409, '沒有等待核准的內容（可能已經過期）；請重新安裝或更新，看過權限後再核准', 'pluginNoApproval');
    return start([ag.id], { action: job.action, fingerprint: ag.approval.fingerprint, onDone });
  }

  return { status, start, approve };
}
