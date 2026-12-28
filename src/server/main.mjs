#!/usr/bin/env node
// devhub：本機 Dev Server 啟動器。零依賴，只用 Node stdlib。用法：node devhub.mjs
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { ROOT } from '../shared/paths.mjs';
import { decideRebuildRestart, staticResponse, ADMIN_ASSETS } from '../shared/lib.mjs';
import { terminate } from './stop.mjs';
import { bootTime, rebootedSince, fromBeforeBoot, restoreOnBootOf, pidReused } from './restore.mjs';
import { plat, appendSystemPaths, PROCESS_QUERY_TIMEOUT_MS } from '../shared/platform.mjs';
import { describeLock, formatLockReason, lockAt, repoLocks, rewriteLockReason, worktreeAt } from './locks.mjs';
import { scanPathRefs } from './pathrefs.mjs';
import { gitWorktrees, normalizeRepos, worktreeGone, createGitCache, mergeWorktrees, uniqueRepoName, worktreeDetails } from './worktrees.mjs';
import { createSwr, expandStack, planStart, runStart, planRestart, runRestart, planStop, runStop, stackConcurrency, projectNameFromRemote, serviceLabel, fetchGitlabName, resolveProjectName, compareServices, groupServices, createSnapshotter, createListenerCache, createBackoff, applyStackEdit, deleteStack, writeJsonAtomic, selectLogLines } from '../shared/lib.mjs';
import { expandEnvRefs, envReferrers, hasRefs } from './envref.mjs';
import { validateService, isSafeRelPath, serviceReferrers, runPrestart, normalizePrestart, newestMtime } from './svc.mjs';
import { normalizeEnvFile, loadEnvFiles, mergeServiceEnv, maskEnv, maskServiceConf, normalizeRequires, detectRequires, checkRequires } from './repro.mjs';
import { readinessOf, createHealthTracker, normalizeHealthcheck, probeOnce, orderByDeps, depsOf, hcOpts, describeHc, pollUntil } from '../shared/health.mjs';
import { checkAdminRequest, parseActor, parseOrigin, ADMIN_SECURITY_HEADERS } from './security.mjs';
import { configPath, ensureConfig, redactConfig, expandHome } from '../shared/config.mjs';
import { createAudit, describeOp } from './audit.mjs';
import { createChanges, describeChange, sourceOf, changedKeys } from './changes.mjs';
import { createClaims, ClaimError, publicClaim, describeClaim, cleanReason, requireReason, CLAIM_DEFAULT_TTL_MS } from './claims.mjs';
import { buildTable, createProxy, createFront, httpsRedirectLocation, cleanIp, onMain } from './proxy.mjs';
import { certDir, ensureCert, ensureDomainCerts, sniCallback, issueWithAcme, ensurePrivateDir, DIRECTORY } from './certs.mjs';
import { createDnsProvider, validateTls } from './dnsproviders.mjs';
import { ensureLocalCa, issueLeaf, leafMatchesCa, loadCustomCert, uncoveredHosts, caInfo, trustGuide, caCertPath } from './localca.mjs';
import { enableEnvProxy } from './netproxy.mjs';
import { createContainerManager, isContainerKind, isRouteKind, CONTAINER_WT } from './container.mjs';
import { findContainerfile, hashContext, autoImageTag, buildSpec, buildArgv, managedRun, spawnBuild, ensureImage } from './containerbuild.mjs';
import { sanitizeEnv, readEnvPassthrough } from '../shared/cleanenv.mjs';
import { createUpdateService } from './updatecheck.mjs';
import { createPluginService, PluginError, sourceAgent } from './plugins.mjs';
import { AI_AGENTS, AI_TIMEOUT_MS, RATE as AI_RATE, HISTORY_TURNS as AI_HISTORY_TURNS, HISTORY_MAX as AI_HISTORY_MAX, CONSENT_VERSION, CONSENT_POINTS, AiError, aiSettingsOf, aiSettingsRaw, updateAiSettings, aiGate, detectAgents, defaultAgent, createAiService, redactForAgent, redactText } from './ai.mjs';
import { suggestServices } from './suggest.mjs';
import { readCache as readUpdateCache } from '../cli/pluginupdate.mjs';
import { createAssets } from './assets.mjs';
import { migrate, migrateFile, readVersioned, writeVersioned, SchemaTooNewError, CONFIG_SCHEMA, STATE_SCHEMA } from './migrate.mjs';
import { readRelease, coreHash, API_VERSION, MIN_CLI_API, apiGate } from '../shared/release.mjs';
import { autoStartOf, withAutoStart, readVersion, readServerInfo, serverPaths, launchRestart, restartFailureReason } from '../shared/serverctl.mjs';
import { requireTokenOf, adminViaProxyOf, withServerSetting, tokenFile, ensureToken, tokenAuth, authCookie, tokenHelp, stripTokenParam, sameToken } from '../shared/admintoken.mjs';
import { normalizeWorktreeInit, normalizeServiceWorktreeInit, mergeInits, nearestDepDir, suggestService, suggestRepo, initWorktree, readIncludeFile } from './worktreeinit.mjs';
import { editRestartAt, nextRestartAt, createScheduler, hhmmOf } from './schedule.mjs';
import { tokenGuide } from './tokenguide.mjs';
import { resolveRuntime, currentSettings, tokenStatus, testConnection, applyTlsChange, defaultPaths, checkEnvFilePath, checkHomePath, PanelError } from './tlspanel.mjs';
import { pickFile, pickFolder, pickInRoot, revealPath, OutsideRoot, DialogUnavailable } from './pathpick.mjs';

appendSystemPaths(); // 要在任何外部指令（含啟動恢復）之前
const PORT = Number(process.env.DEVHUB_PORT || 4999);
const VERSION = readVersion(ROOT);
const STARTED_AT = Date.now();
// 新版檢查：只提示、不自動更新；來源根目錄（plugin／clone）才有 plugin.json，執行期複本沒有
const SOURCE_ROOT = process.env.DEVHUB_SOURCE_ROOT || ROOT;
const RELEASE = { ...readRelease(ROOT), coreHash: (() => { try { return coreHash(ROOT); } catch { return null; } })() }; // 執行中核心的版本與內容雜湊（CLI 用來判斷更新要不要重啟）
// 介面資產從「已安裝、核心相容的最新版本目錄」提供：plugin 更新後不必重啟，頁面重新整理即換新（見 assets.mjs）
const ASSETS = createAssets({ runtimeRoot: ROOT, sourceRoot: SOURCE_ROOT, version: VERSION, coreVersion: RELEASE.coreVersion });
const UPDATES = createUpdateService({ root: SOURCE_ROOT, version: VERSION, coreVersion: RELEASE.coreVersion, release: { ...RELEASE, configSchema: CONFIG_SCHEMA, stateSchema: STATE_SCHEMA }, assets: ASSETS });
// 各 agent 的 devhub plugin 偵測與代為更新（只在使用者於介面或 CLI／MCP 確認後才執行官方更新指令）
const PLUGINS = createPluginService({ snapshot: () => ({ sourceRoot: SOURCE_ROOT, running: VERSION, remote: readUpdateCache()?.remote ?? null }) });
const pluginHttp = (e) => (e instanceof PluginError ? new HttpError(e.status, e.message, { code: e.code, params: e.params }) : e);
/** plugin 工作在背景跑完才寫稽核紀錄。 */
const pluginAudit = (op) => (j) => { op.params = { results: Object.fromEntries(j.agents.map((x) => [x.id, x.state])) }; op.finish(j.ok, j.ok ? undefined : j.error ?? j.agents.filter((x) => x.state === 'fail').map((x) => `${x.id}：${x.error}`).join('；')); };
const HOST = '127.0.0.1';
const HTTPS_PORT = Number(process.env.DEVHUB_HTTPS_PORT || 443);
const HTTP_PORT = Number(process.env.DEVHUB_HTTP_PORT || 80);
const ACME_ENV = process.env.DEVHUB_ACME_ENV === 'staging' ? 'staging' : 'production';
const RENEW_CHECK_MS = 12 * 3600_000;
const ORCA = process.env.ORCA_CLI_COMMAND || 'orca';
const STATE_DIR = process.env.DEVHUB_STATE_DIR || path.join(ROOT, '.devhub');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const LOG_DIR = path.join(STATE_DIR, 'logs');
// 使用者設定在 repo 外（POSIX ~/.config/devhub/services.json、Windows %APPDATA%\devhub\services.json，可用 DEVHUB_CONFIG 覆寫）；首次啟動從範例複製
const SERVICES_FILE = configPath(process.env);
const TOKEN_FILE = tokenFile(process.env); // server.requireToken 啟用時的 token 檔（CLI 用同一套規則找到它）
const AUDIT = createAudit({ file: process.env.DEVHUB_AUDIT || path.join(path.dirname(SERVICES_FILE), 'audit.jsonl') }); // 稽核紀錄放在設定檔旁（repo 外）
const CLAIMS = createClaims({ file: process.env.DEVHUB_CLAIMS || path.join(path.dirname(SERVICES_FILE), 'claims.json') });
const CONFIG_CREATED = ensureConfig({ file: SERVICES_FILE, example: path.join(ROOT, 'config', 'services.example.json') }).created;
// 設定檔格式版本：舊格式先備份再自動轉換；比自己新的格式拒絕啟動，不覆蓋（見 migrate.mjs）
function migrateOnDisk(kind, file, label) {
  try {
    const r = migrateFile(kind, file);
    if (r?.migrated) console.log(`${label}已轉換格式 v${r.from} → v${r.to}（${r.steps.join('；')}），原檔備份：${r.backup}`);
  } catch (e) {
    if (!(e instanceof SchemaTooNewError)) throw e;
    console.error(`錯誤：${e.message}`);
    process.exit(1);
  }
}
migrateOnDisk('config', SERVICES_FILE, '設定檔');
const CHANGES = createChanges({ file: SERVICES_FILE, boot: String(STARTED_AT) }); // 給介面的變更事件（見 changes.mjs）；在設定檔遷移之後建立，遷移不算變更
// 代理設定（主機名稱、env 檔路徑、憑證目錄、DNS 供應商）來自使用者設定；沒有 proxy.host 就不啟用代理。
// RT 可由介面的設定面板在執行期替換（見 applyTlsSettings）；token 只在申請憑證時讀取。
let RT = resolveRuntime(loadConfig(), process.env);
const proxyOn = () => process.env.DEVHUB_PROXY !== 'off' && !!RT.host;
const ENV_PROXY = enableEnvProxy();
if (ENV_PROXY.reason) console.error(`警告：${ENV_PROXY.reason}`);
const STOP_GRACE_MS = 10_000;
const LOG_TAIL_BYTES = 64 * 1024;

fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
plat.chmod(STATE_DIR, 0o700); // 狀態、Log（服務輸出可能含秘密）只給目前使用者
plat.chmod(LOG_DIR, 0o700);

// ---------- 小工具 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

/** DEVHUB_PROFILE=1：外部指令與 fullState 子步驟的耗時寫到 stderr，並週期回報 event loop 延遲。 */
const PROFILE = process.env.DEVHUB_PROFILE === '1';
const timed = PROFILE ? async (label, p) => { const t = performance.now(); try { return await p; } finally { console.error(`[profile] ${label} ${(performance.now() - t).toFixed(0)}ms`); } } : (_l, p) => p;
if (PROFILE) {
  let last = performance.now();
  setInterval(() => { const now = performance.now(), lag = now - last - 1000; last = now; if (lag > 50) console.error(`[profile] event-loop lag ${lag.toFixed(0)}ms`); }, 1000).unref();
}

/** 執行外部指令（一律設 timeout），失敗時丟出含 stderr 的錯誤。 */
/** 子程序（外部指令、服務、prestart、容器）一律用清理過的環境：不帶 agent session 的 token 與過期的 session 變數；server.envPassthrough 可放行。 */
const cleanEnv = (base = process.env) => sanitizeEnv(base, { passthrough: readEnvPassthrough(SERVICES_FILE, (f) => fs.readFileSync(f, 'utf8')) });
const run = (cmd, args, o = {}) => {
  const p = plat.run(cmd, args, { ...o, env: o.env ?? cleanEnv() });
  return PROFILE ? timed(`exec ${cmd} ${args.slice(0, 3).join(' ')}`, p) : p;
};

/** host 是服務的 upstreamHost：後端綁 [::1] 時，127.0.0.1 上同號 port 可能是 devhub 自己的額外 listener。 */
function isListening(port, timeout = 400, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

const pidAlive = plat.pidAlive;

// ---------- 設定與狀態 ----------
/** 讀設定檔（磁碟上的舊格式在記憶體內轉成目前格式；比自己新的格式丟 SchemaTooNewError，HTTP 409）。 */
function readRawConfig() { return migrate('config', JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8')), SERVICES_FILE).data; }
/** 寫設定檔：蓋上目前 schemaVersion；磁碟上是舊格式先備份、是較新格式則拒絕。 */
const writeConfig = (raw) => { CHANGES.checkFile(); writeVersioned('config', SERVICES_FILE, raw); CHANGES.rebase(); };
function loadConfig() {
  const cfg = readRawConfig();
  return { stackTimeoutSec: 120, services: {}, stacks: {}, ...cfg };
}
/** 組合／專案啟停的排程參數：依賴圖（key → 依賴的 key）與同時進行上限。設定的依賴有誤時視為無依賴（啟動前的 orderByDeps 已擋下）。 */
function schedOf(cfg) {
  return { limit: stackConcurrency(cfg), dependsOn: (k) => { try { return depsOf(cfg.services, k).map((d) => d.service); } catch { return []; } } };
}

let state = { selected: {}, procs: {}, activeStacks: {}, prestart: {}, lastOp: {}, worktreeInit: {}, desired: {}, unverified: {} };
migrateOnDisk('state', STATE_FILE, '狀態檔');
try { state = { ...state, ...readVersioned('state', STATE_FILE)?.data }; }
catch (e) { if (e.code !== 'ENOENT') throw e; }
/**
 * 記錄服務最近一次操作的來源（actor 只是標示，不是授權依據）；job=true 表示由組合／專案啟動流程觸發，介面改由 job 摘要通知。
 * session、origin（呼叫者所在的 worktree）讓介面認得出是哪個 agent；舊版 CLI 不會帶，介面要容許缺少。
 */
function noteOp(keys, name, { actor, session, origin }, job = false) {
  state.lastOp ??= {};
  for (const k of keys) state.lastOp[k] = { actor, op: name, at: Date.now(), ...(session ? { session } : {}), ...(origin ? { origin } : {}), ...(job ? { job: true } : {}) };
  saveState();
}
/** 使用者（介面、CLI、MCP）主動停止的服務：之後不恢復。重啟、定時重啟、程序自己結束不算。 */
function forget(keys) {
  for (const k of keys) delete state.desired[k];
  saveState();
}
function saveState() {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...state, schemaVersion: STATE_SCHEMA }, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STATE_FILE);
}

/**
 * 服務清單包含 services.json 的所有服務；
 * 每次呼叫重讀，新增服務即自動多一列。代理路由由 proxy.buildTable 另外只取有 path 與 port 者。
 */
function loadRoutes(cfg) {
  return Object.entries(cfg.services).map(([key, svc]) => ({ key, path: svc.path, port: svc.port, upstreamHost: svc.upstreamHost, kind: svc.kind || 'process' }));
}
/** 服務的 port 是否在它的 upstreamHost 上監聽。 */
const routeUp = (r) => Number.isInteger(r.port) ? isListening(r.port, 400, r.upstreamHost) : false;

// ---------- 容器引擎（Podman／Docker） ----------
// 關掉 podman 呼叫外部 compose provider 時印的警告（含 ANSI 色碼），免得塞滿 Log 與錯誤訊息
const composeEnv = () => ({ ...cleanEnv(), PODMAN_COMPOSE_WARNING_LOGS: 'false' });
const ctr = createContainerManager({
  exec: (engine, args, o) => run(engine, args, { ...o, env: composeEnv() }),
  getConfig: loadConfig, isListening, startDocker: () => plat.startDocker(cleanEnv()),
});
const hasContainers = (cfg) => Object.values(cfg.services).some(isContainerKind);

/** compose 服務用哪個 worktree 的 compose 檔：已選的，否則該專案的主 worktree；沒有 repo 時 composeFile 本身是絕對路徑。 */
async function composeFileOf(key, svc) {
  if (!svc.repo) return { file: svc.composeFile, cwd: path.dirname(svc.composeFile) };
  const wtPath = state.selected[key] || (await loadWorktrees())[svc.repo]?.find((w) => w.isMain)?.path;
  if (!wtPath) throw new HttpError(400, `找不到 ${svc.repo} 的 worktree`, { code: 'wtNotFound', params: { repo: svc.repo } });
  const file = path.join((await resolveWorktree(svc.repo, wtPath)).path, svc.composeFile);
  if (!fs.existsSync(file)) throw new HttpError(400, `compose 檔不存在：${file}`);
  return { file, cwd: path.dirname(file) };
}

// ---------- GitLab 專案名稱 ----------
const NAMES_FILE = path.join(STATE_DIR, 'gitlab-names.json');
let gitlabNames = {}; // canonicalKey → GitLab 專案 name
try { gitlabNames = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('gitlab-names.json 讀取失敗，忽略：', e.message); }

/** 沿用 glab 的登入；devhub 不碰 token。逾時 5 秒，連不上時 DNS 失敗會很快回來。 */
const glabApi = async (host, encodedPath) => (await run('glab', ['api', '--hostname', host, `projects/${encodedPath}`], { timeout: 5000 })).stdout;

/** 服務對應的 remote key：優先 Orca repo 的 origin，其次 services.json 的 remote。 */
const serviceRemote = (svc) => (svc?.repo && repoKeys[svc.repo]) || svc?.remote || null;
const serviceProject = (svc) => { const k = serviceRemote(svc); return k ? resolveProjectName(k, gitlabNames) : null; };

/** 更新用得到的 remote 的名稱快取；失敗的保留舊值，永不丟錯。 */
const glabBackoff = createBackoff(); // glab 逾時／失敗（例如連不上 GitLab）時退避，不因輪詢或重新整理反覆呼叫（每次最多等 5 秒）
async function refreshGitlabNames(all = true) {
  if (glabBackoff.blocked()) return;
  const keys = [...new Set(Object.values(loadConfig().services).map(serviceRemote).filter(Boolean))].filter((k) => all || !namesTried.has(k));
  keys.forEach((k) => namesTried.add(k));
  const results = await Promise.all(keys.map(async (k) => [k, await fetchGitlabName(k, glabApi)]));
  if (results.some(([, name]) => !name)) glabBackoff.fail(); else glabBackoff.ok();
  let changed = false;
  for (const [k, name] of results) if (name && gitlabNames[k] !== name) { gitlabNames[k] = name; changed = true; }
  if (changed) fs.writeFileSync(NAMES_FILE, JSON.stringify(gitlabNames, null, 2));
}

// ---------- Worktree ----------
let repoKeys = {}; // repo 名 → origin canonicalKey（Orca）或 remote URL（git）
let orcaError = null; // orca CLI 無法使用時的原因；沿用舊清單（沒有舊清單則為空），介面仍可開啟與編輯設定
let orcaMissing = null; // orca 指令不存在時為指令名稱（介面顯示多語系的安裝提示，不顯示系統原始訊息）
let orcaStale = null; // orca 這次失敗、沿用上次成功的清單時的原因（清單可能過期）；null＝清單是新的
let lastOrca = null; // 上一次成功取得的 orca 清單 { groups, keys, hidden }
let worktreeSource = 'none'; // worktree 來源：orca／orca+git（Orca 加上 git 才看得到的 repo 或 worktree）／git（沒有 Orca）／none（都沒有）
let repoErrors = []; // 設定的 repos 讀取失敗的原因
let wtFreshAt = 0; // 最近一次「來源完整且是新的」（orca 成功、沒有 repos 錯誤）的取得時間；已刪除 worktree 的清單比對只採信這種清單
const WT_TTL_MS = 30_000;
const orcaBackoff = createBackoff({ baseMs: WT_TTL_MS }); // orca 失敗（例如繼承過期的 session 變數）：30s→60s→…上限 5 分鐘，期間沿用上次成功的清單，resolveWorktree 的強制重抓也受限
const namesTried = new Set(); // 已查過 GitLab 名稱的 remote key；worktree 自動更新只查新出現的
const GIT_CACHE = createGitCache(); // 各 repo 的 git worktree 結果：.git 沒變動就不重跑 git
let wtForceGit = false; // 重新整理（介面、--refresh、找不到 worktree 時的重抓）：這一輪略過 git 快取

// 自動探索的 repo（名稱 → 主 checkout 路徑）：agent 從某個 worktree 呼叫 devhub、或服務選過的 worktree 所在的 git repo。
// 只是讓清單不必手填；長期、具名的清單是設定檔的 repos（devhub repo add）。
const DISCOVERED_FILE = path.join(STATE_DIR, 'discovered-repos.json');
let discovered = {};
try { discovered = JSON.parse(fs.readFileSync(DISCOVERED_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.error('discovered-repos.json 讀取失敗，忽略：', e.message); }
if (!discovered || typeof discovered !== 'object' || Array.isArray(discovered)) discovered = {};
const saveDiscovered = () => fs.writeFileSync(DISCOVERED_FILE, JSON.stringify(discovered, null, 2));

/** Orca 的 worktree 與 repo 清單；失敗丟錯。 */
async function orcaWorktrees() {
  // 循序執行：worktree list 失敗就不再跑 repo list（orca CLI 是 Node 程式，每次要 0.3–0.8 秒 CPU）
  const wt = await run(ORCA, ['worktree', 'list', '--json']);
  const repos = await run(ORCA, ['repo', 'list', '--json']);
  const repoList = JSON.parse(repos.stdout).result.repos;
  const names = new Map(repoList.map((r) => [r.id, r.displayName]));
  // 只取 canonicalKey，不碰含認證資訊的 remoteUrl
  const keys = Object.fromEntries(repoList.map((r) => [r.displayName, r.gitRemoteIdentity?.canonicalKey]).filter(([, v]) => v));
  const groups = {}, hidden = [];
  for (const w of JSON.parse(wt.stdout).result.worktrees) {
    if (w.isArchived) { hidden.push({ path: w.path }); continue; } // 封存的：git 也列出時同樣不顯示
    const repo = names.get(w.repoId);
    if (!repo) continue;
    (groups[repo] ??= []).push({
      path: w.path,
      branch: (w.branch || '').replace(/^refs\/heads\//, '') || path.basename(w.path),
      isMain: !!w.isMainWorktree,
    });
  }
  return { groups, keys, hidden };
}

/**
 * worktree 來源以 git 為準、Orca 為輔：Orca 提供 repo 名稱與它知道的 worktree；設定檔 repos、自動探索的 repo、
 * 以及 Orca 各 repo 的主 checkout 都以 `git worktree list` 補上（Claude Code、Codex 以 git 開的 worktree 也看得到），以路徑去重。
 */
async function fetchWorktrees() {
  const force = wtForceGit; wtForceGit = false;
  let orca = null;
  if (!orcaBackoff.blocked()) {
    // 失敗不在這裡立即重試（重試由退避機制 30s 後進行）：有舊清單就沿用並標示過期，不讓服務因此失去 worktree 來源
    try { orca = await orcaWorktrees(); lastOrca = orca; orcaError = null; orcaMissing = null; orcaStale = null; orcaBackoff.ok(); }
    catch (e) { orcaBackoff.fail(); orcaMissing = e.notFound ? ORCA : null; if (lastOrca) { orca = lastOrca; orcaError = null; orcaStale = e.message; } else orcaError = e.message; }
  } else if (lastOrca) orca = lastOrca; // 退避中：不呼叫 orca，沿用上次成功的清單（orcaStale／orcaError 維持上次失敗的原因）
  const { ok: configured, errors: cfgErrors } = normalizeRepos(loadConfig().repos);
  const wanted = Object.fromEntries(Object.entries(configured).filter(([n]) => !orca?.groups[n]));
  const orcaMains = Object.fromEntries(Object.entries(orca?.groups ?? {}).map(([n, l]) => [n, l.find((w) => w.isMain)?.path]).filter(([, p]) => p));
  const opts = { run, cache: GIT_CACHE, force };
  const [git, fromOrca, found] = await Promise.all([gitWorktrees({ repos: wanted, ...opts }), gitWorktrees({ repos: orcaMains, ...opts }), gitWorktrees({ repos: discovered, ...opts })]);
  let pruned = false; // 自動探索的 repo 目錄已不存在：移除（其他讀取失敗只略過，不當成設定錯誤）
  for (const [n, p] of Object.entries(discovered)) if (!found.groups[n] && !fs.existsSync(p)) { delete discovered[n]; pruned = true; }
  if (pruned) saveDiscovered();
  repoErrors = [...cfgErrors, ...git.errors];
  const groups = Object.fromEntries(Object.entries(orca?.groups ?? {}).map(([n, l]) => [n, [...l]])); // 複製：合併會就地加入，不能動到 lastOrca
  Object.assign(groups, git.groups);
  const extra = mergeWorktrees(groups, [
    ...Object.entries(fromOrca.groups).map(([name, list]) => ({ name, list, into: name })),
    ...Object.entries(found.groups).map(([name, list]) => ({ name, list })),
  ], { samePath: plat.samePath, hidden: orca?.hidden });
  if (!orca) for (const [n, l] of Object.entries(wtSwr.peek() ?? {})) if (wanted[n] && !groups[n]) groups[n] = l; // 設定的 repo 這次讀取失敗：沿用上次的清單
  const hasGit = Object.keys(git.groups).length > 0 || extra; // 自動探索的 repo 已被 Orca 完整涵蓋時不算 git 來源
  worktreeSource = orca ? (hasGit ? 'orca+git' : 'orca') : hasGit ? 'git' : 'none';
  // 不在這一輪等：登記會再觸發一次重抓。在 setImmediate 裡丟錯會讓整個 devhub 結束，設定檔寫到一半（讀到不完整的 JSON）時只記錄、下次重抓再試
  setImmediate(() => { try { discoverFromServices(groups); } catch (e) { console.error('從服務探索 repo 失敗：', e.message); } });
  if (!orca && !hasGit) return wtSwr.peek() ?? {};
  wtFreshAt = orcaStale || (!orca && repoErrors.length) ? 0 : Date.now(); // 沿用過期的 Orca 清單、或只靠 git 而有 repo 讀取失敗（會退回舊清單）時不採信；沒有 Orca、git 全部成功是新的清單
  repoKeys = { ...found.remotes, ...(orca?.keys ?? repoKeys), ...git.remotes }; // orca 失敗／退避中沿用上次的 remote 對照
  for (const g of Object.values(groups)) g.sort((a, b) => b.isMain - a.isMain || a.branch.localeCompare(b.branch));
  refreshGitlabNames(false).catch((e) => console.error('更新 GitLab 專案名稱失敗：', e.message)); // 只查新 repo，不阻塞
  return groups;
}
const wtSwr = createSwr({ fetch: fetchWorktrees, ttlMs: WT_TTL_MS });
/** 預設讀快取（過期則背景重抓，不等 orca）；force 才等重抓完成（連 git 快取一起略過）。 */
const loadWorktrees = (force = false) => { if (force) wtForceGit = true; return force ? wtSwr.refresh() : wtSwr.get(); };

/** 路徑屬於哪個 repo（等於或位於某個 worktree 之下）；巢狀 repo（monorepo 內的獨立 repo、submodule）取最深的那個，與 CLI 的 findWorktree 一致；找不到回傳 null。 */
function repoOwning(groups, p) {
  let best = null, depth = -1;
  for (const [n, l] of Object.entries(groups)) for (const w of l) if ((plat.samePath(w.path, p) || plat.isUnder(p, w.path)) && w.path.length > depth) { best = n; depth = w.path.length; }
  return best;
}
/** 有 worktree 正好在路徑 p 的 repo；巢狀 repo 的主 checkout 位於外層 repo 之下，所以登記時不能用 repoOwning。 */
const repoAt = (groups, p) => Object.entries(groups).find(([, l]) => l.some((w) => plat.samePath(w.path, p)))?.[0] ?? null;

/**
 * 自動探索：登記 dir 所在的 git repo。name 為服務的 repo 名稱（從服務選過的 worktree 探索）時以它命名，否則用主 checkout 的資料夾名稱。
 * 已在清單內就不動（先前以資料夾名稱探索、而服務要用另一個名稱時改名）。不在 git repo 內回傳 null；成功回傳 repo 名稱。
 */
async function discoverRepo(dir, name = null) {
  const groups = wtSwr.peek() ?? await loadWorktrees();
  if (!name) { const o = repoAt(groups, dir); if (o) return o; } // dir 是 git 根目錄：只在外層 repo 之下時可能是巢狀 repo，要跑 git 才知道
  const list = (await gitWorktrees({ repos: { x: dir }, run, cache: GIT_CACHE })).groups.x;
  if (!list) return null;
  const main = list.find((w) => w.isMain)?.path ?? list[0].path;
  const known = repoAt(groups, main), cfg = normalizeRepos(loadConfig().repos).ok;
  if (known) {
    if (!name || Object.hasOwn(groups, name) || !discovered[known] || !plat.samePath(discovered[known], main)) return known;
    delete discovered[known]; // 服務的 repo 名稱還沒有來源：改用服務的名稱，服務才找得到 worktree
  } else if (name && (Object.hasOwn(groups, name) || Object.hasOwn(cfg, name))) return null;
  const n = name ?? uniqueRepoName(main, (x) => Object.hasOwn(groups, x) || Object.hasOwn(cfg, x) || Object.hasOwn(discovered, x));
  discovered[n] = main;
  saveDiscovered();
  await loadWorktrees(true);
  SNAP.invalidate();
  return n;
}

/** agent 呼叫時帶的 X-Devhub-Origin（呼叫者所在的 worktree）：第一次看到時登記它的 repo，之後的請求不再跑 git。 */
const triedOrigins = new Set();
async function noteOrigin(origin) {
  const k = plat.pathKey(origin);
  if (triedOrigins.has(k)) return;
  triedOrigins.add(k);
  try { await discoverRepo(origin); } catch (e) { console.error("登記 %s 的 repo 失敗：%s", origin, e.message); }
}

/** 服務的 repo 沒有任何來源時，從它選過或正在執行的 worktree 找出 git repo，以服務的 repo 名稱登記（例如從 Orca 換成只用 git）。 */
const triedServices = new Set();
function discoverFromServices(groups) {
  const cfg = loadConfig();
  for (const [key, svc] of Object.entries(cfg.services ?? {})) {
    if (!svc?.repo || groups[svc.repo]) continue;
    for (const p of [state.selected[key], state.procs[key]?.worktree]) {
      if (!p || triedServices.has(`${svc.repo}|${p}`) || !fs.existsSync(p)) continue;
      triedServices.add(`${svc.repo}|${p}`);
      discoverRepo(p, svc.repo).catch((e) => console.error("從 %s 的 worktree 探索 repo 失敗：%s", key, e.message));
      break;
    }
  }
}

/** 只接受 worktree 清單內的路徑；找不到時重抓一次再判定，服務的 repo 還沒有任何來源時以該路徑所在的 git repo 登記。 */
async function resolveWorktree(repo, wtPath) {
  for (const force of [false, true]) {
    const found = (await loadWorktrees(force))[repo]?.find((w) => plat.samePath(w.path, wtPath)); // Windows 路徑不分大小寫
    if (found) return found;
  }
  if (wtPath && !(await loadWorktrees())[repo] && fs.existsSync(wtPath) && (await discoverRepo(wtPath, repo)) === repo) {
    const found = (await loadWorktrees())[repo]?.find((w) => plat.samePath(w.path, wtPath));
    if (found) return found;
  }
  throw new HttpError(400, `不是 ${repo} 的有效 worktree：${wtPath}`, { code: 'wtInvalid', params: { repo, path: wtPath } });
}

/** repo 清單（devhub repo list）：名稱、主 checkout、來源（orca／config／discovered）與是否已存進清單；current 是呼叫者所在的 repo。 */
async function repoList(origin) {
  const groups = await loadWorktrees(), cfg = normalizeRepos(loadConfig().repos).ok;
  const repos = Object.entries(groups).sort(([x], [y]) => x.localeCompare(y)).map(([name, list]) => {
    const source = lastOrca?.groups[name] ? 'orca' : cfg[name] ? 'config' : 'discovered';
    return { name, path: list.find((w) => w.isMain)?.path ?? list[0]?.path ?? null, source, saved: source !== 'discovered', worktrees: list.length };
  });
  const cur = origin ? repoOwning(groups, origin) : null;
  return { repos, current: repos.find((r) => r.name === cur) ?? null };
}

/** 把 repo 存進設定檔的 repos（devhub repo add）：path 為 repo 內任一目錄，存的是主 checkout；name 預設沿用清單上的名稱或資料夾名稱。 */
async function addRepo(body) {
  const dir = typeof body?.path === 'string' ? body.path.trim() : '';
  if (!dir || !path.isAbsolute(dir)) throw new HttpError(400, 'path 必須是 repo 內的絕對路徑');
  const want = typeof body.name === 'string' ? body.name.trim() : '';
  if (body.name !== undefined && body.name !== null && typeof body.name !== 'string') throw new HttpError(400, 'name 必須是文字');
  if (want.length > 100 || /[\u0000-\u001f\u007f]/.test(want)) throw new HttpError(400, 'name 無效（最多 100 字、不可含控制字元）');
  const list = (await gitWorktrees({ repos: { x: dir }, run, cache: GIT_CACHE, force: true })).groups.x;
  if (!list) throw new HttpError(400, `不是 git repo：${dir}`, { code: 'repoNotGit', params: { path: dir } });
  const main = list.find((w) => w.isMain)?.path ?? list[0].path;
  const groups = await loadWorktrees(), cfg = normalizeRepos(loadConfig().repos).ok;
  const same = Object.entries(cfg).find(([, p]) => plat.samePath(expandHome(p), main))?.[0];
  if (same && (!want || want === same)) return { ok: true, name: same, path: main, existed: true };
  if (same) throw new HttpError(409, `這個 repo 已以 ${same} 存進 repo 清單`, { code: 'repoSaved', params: { repo: same } });
  const name = want || repoAt(groups, main) || uniqueRepoName(main, (x) => Object.hasOwn(groups, x) || Object.hasOwn(cfg, x));
  if (Object.hasOwn(cfg, name)) throw new HttpError(409, `repo 清單已有同名的 ${name}`, { code: 'repoNameTaken', params: { repo: name } });
  updateConfig((r) => { r.repos = { ...(r.repos && typeof r.repos === 'object' && !Array.isArray(r.repos) ? r.repos : {}), [name]: main }; });
  let changed = false;
  for (const [n, p] of Object.entries(discovered)) if (plat.samePath(p, main)) { delete discovered[n]; changed = true; }
  if (changed) saveDiscovered();
  await loadWorktrees(true);
  return { ok: true, name, path: main, existed: false };
}

/** 從 repos（或自動探索的清單）移除；Orca 的專案不在這裡管理。 */
async function removeRepo(name) {
  const raw = loadConfig().repos;
  if (raw && typeof raw === 'object' && Object.hasOwn(raw, name)) updateConfig((r) => { delete r.repos[name]; if (!Object.keys(r.repos).length) delete r.repos; });
  else if (Object.hasOwn(discovered, name)) { delete discovered[name]; saveDiscovered(); }
  else throw new HttpError(404, `repo 清單沒有 ${name}（Orca 的專案請在 Orca 移除）`, { code: 'repoNotSaved', params: { repo: name } });
  await loadWorktrees(true);
  return { ok: true, name };
}

// ---------- 程序管理 ----------
const logFile = (key) => path.join(LOG_DIR, `${key}.log`);
const busy = new Set(); // 正在啟停的服務，避免同時操作

function liveProc(key) {
  const p = state.procs[key];
  if (!p) return null;
  if (pidAlive(p.pid)) return p;
  delete state.procs[key];
  saveState();
  return null;
}

// 額外 listener 讓 devhub 自己也可能監聽服務的 port（服務綁 [::1]）：一律排除自己，免得被當成服務或占用者砍掉
const notSelf = (pids) => pids.filter((pid) => pid !== process.pid);
const listenerPids = async (port) => notSelf(await plat.listenerPids(port));

// 狀態彙整用：全部 port 的監聽者一次查完（POSIX 一次 lsof、Windows 一次 netstat），TTL 內共用；停止／接管等要精確的路徑仍逐 port 即時查
const LISTENERS = createListenerCache({ load: async () => new Map([...(await timed('listenerMap', plat.listenerMap()))].map(([port, pids]) => [port, notSelf(pids)]).filter(([, pids]) => pids.length)) });
const pidInfo = new Map(); // `${kind}:${pid}` → { value, at }：程序名稱／工作目錄短期快取，避免每次輪詢都跑 ps／lsof
const PID_NAME_TTL_MS = 30_000;
async function cachedPid(kind, pid, load) {
  const k = `${kind}:${pid}`, hit = pidInfo.get(k);
  if (hit && Date.now() - hit.at < PID_NAME_TTL_MS) return hit.value;
  const value = await load(pid);
  pidInfo.set(k, { value, at: Date.now() });
  if (pidInfo.size > 500) for (const [key, v] of pidInfo) if (Date.now() - v.at >= PID_NAME_TTL_MS) pidInfo.delete(key);
  return value;
}
const cachedProcessName = (pid) => cachedPid('name', pid, plat.processName);

/** port 被外部程序佔用時，介面顯示是誰：pid、程序名稱、工作目錄（查不到的欄位留空，查詢失敗不影響狀態）。 */
async function portOccupant(port) {
  const pid = ((await LISTENERS.get()).get(port) ?? [])[0];
  if (!pid) return null;
  const [name, cwd] = await Promise.all([cachedProcessName(pid).catch(() => ''), cachedPid('cwd', pid, plat.processCwd).catch(() => '')]);
  return { pid, name: name || undefined, cwd: cwd || undefined };
}

/** port 的監聽者若是受保護的系統程序，回傳其名稱，否則 null。cached=true 用於狀態彙整（共用快取的監聽者清單）；預設即時逐 port 查。 */
async function portProtectedHolder(port, cached = false) {
  const pids = cached ? ((await LISTENERS.get()).get(port) ?? []) : await listenerPids(port);
  return plat.protectedHolder(await Promise.all(pids.map(cached ? cachedProcessName : plat.processName)));
}

/** 砍監聽者前的保護：port 被系統程序占用時拒絕接管。 */
async function guardProtected(port) {
  const holder = await portProtectedHolder(port);
  if (holder) throw new HttpError(409, `port ${port} 被系統程序占用（${holder}），拒絕接管`, { code: 'portHeld', params: { port: String(port), holder } });
}

const stopping = new Map(); // 服務 key → { since, timeoutSec, ctl }：正在停止中

/**
 * 啟動時身分驗證沒過（逾時、查不到、或確定 pid 已被別的程式重用）而被移除程序紀錄的服務，存在 state.unverified（舊狀態檔沒有此欄位照舊）。
 * 這些服務的 port 若還有程序在監聽，那個程序可能是無關程式，普通停止不可依 port 送訊號；要明確接管（takeover）才行。
 * 持久化：devhub 再重啟時已沒有程序紀錄可驗證，標記必須留著；清除時機見 guardUnverified、stopService、啟動服務與重開機。
 */
const unverified = {
  has: (k) => !!state.unverified?.[k],
  add: (k) => { (state.unverified ??= {})[k] = Date.now(); saveState(); },
  delete: (k) => { if (state.unverified?.[k]) { delete state.unverified[k]; saveState(); } },
};

/**
 * 普通停止／重啟遇到 unverified 的服務：port 被監聽就拒絕（409，code unverified）；port 空閒回傳 'free'，呼叫端直接返回、不可再探測 port
 * （再探測時若剛好有別的程式開始監聽，會被當成服務本身送訊號）；其餘情況（沒有標記、已有新的程序紀錄、明確接管）回傳 'ok'。
 * 一次停止流程只檢查一次：呼叫端把結果交給 stopService（verdict），stopService 不會重查。標記不因 port 空閒而清除，
 * 要到明確接管或服務正常啟動才清；已有新的程序紀錄（服務被正常重新啟動）清除標記。
 */
async function guardUnverified(key, takeover) {
  if (!unverified.has(key)) return 'ok';
  if (liveProc(key)) { unverified.delete(key); return 'ok'; }
  if (takeover) return 'ok';
  const route = loadRoutes(loadConfig()).find((r) => r.key === key);
  if (!route || !(await routeUp(route))) return 'free';
  throw new HttpError(409, `${key} 的程序身分無法確認（devhub 啟動時驗證沒通過：逾時、查不到身分，或 pid 已被別的程式重用），port ${route.port} 上的程式可能不是服務本身，已拒絕依 port 停止；確定要停止請明確接管（介面按「接管」、CLI 加 --takeover、MCP 帶 takeover）`, { code: 'unverified', params: { key, port: String(route.port) }, key });
}

/** 單一總期限停止：SIGTERM 後等群組與 port 都清空，逾時或按「強制停止」就 SIGKILL。 */
async function stopService(key, { takeover = false, verdict } = {}) {
  const cfg = loadConfig();
  const route = loadRoutes(cfg).find((r) => r.key === key);
  if (!route) throw new HttpError(404, `未知服務：${key}`, { code: 'svcUnknown', params: { key } });
  if (isRouteKind(cfg.services[key])) throw new HttpError(400, '只轉送的路由沒有程序可操作');
  if (isContainerKind(cfg.services[key])) return stopContainerService(key, cfg.services[key]);
  const p = liveProc(key);
  if ((verdict ?? await guardUnverified(key, takeover)) === 'free') return; // 帶標記且 port 空閒：沒東西可停，也不再探測（路由層已檢查過就用它的結果，不重查）
  if (!p && !(await routeUp(route))) { if (takeover) unverified.delete(key); return; } // 明確接管但 port 已空：標記到此結束
  const timeoutSec = cfg.services[key].stopTimeoutSec ?? STOP_GRACE_MS / 1000;
  const ctl = { force: false };
  stopping.set(key, { since: Date.now(), timeoutSec, ctl });
  try {
    await terminate({
      pgid: p?.pid ?? null, port: route.port, graceMs: timeoutSec * 1000, ctl, isListening: () => routeUp(route),
      listenerPids: () => listenerPids(route.port), beforeKill: () => guardProtected(route.port),
    });
  } finally {
    stopping.delete(key);
    if (p) { delete state.procs[key]; saveState(); }
  }
  unverified.delete(key); // 明確接管並停止成功
}

/** 停止容器／compose：`stop -t <stopTimeoutSec>`，逾期或按「強制停止」改用 kill。 */
async function stopContainerService(key, svc) {
  ctr.invalidate();
  if ((await ctr.statusOf(svc)).status === 'stopped') return;
  const timeoutSec = svc.stopTimeoutSec ?? STOP_GRACE_MS / 1000;
  const ctl = { force: false };
  stopping.set(key, { since: Date.now(), timeoutSec, ctl });
  try { await ctr.stop(svc, { timeoutSec, ctl }); } finally { stopping.delete(key); }
}

/** 啟動容器／compose：machine 沒在執行會自動啟動；compose 用已選 worktree 的 compose 檔；有 build 的容器先確認映像是最新的。 */
async function startContainerService(key, svc, wtPath, { force = false } = {}) {
  if (wtPath && svc.repo) { await resolveWorktree(svc.repo, wtPath); state.selected[key] = wtPath; saveState(); }
  const cf = svc.kind === 'compose' ? await composeFileOf(key, svc) : {};
  ctr.invalidate();
  if (svc.kind === 'container' && ['running', 'starting'].includes((await ctr.statusOf(svc)).status)) throw new HttpError(409, `${key} 已在執行`, { code: 'svcRunning', params: { key } });
  const managed = svc.build ? await ensureBuilt(key, svc, force) : null;
  await ctr.start(svc, { composeFile: cf.file, cwd: cf.cwd, managed });
}

/** 重啟前先確認映像（有變更才建置）；之後的啟動流程看到雜湊相同就略過建置。 */
async function prebuildContainer(key, svc, wtPath) {
  if (wtPath && svc.repo) { await resolveWorktree(svc.repo, wtPath); state.selected[key] = wtPath; saveState(); }
  await ensureBuilt(key, svc, false);
}

const buildFailed = new Set(); // 最近一次建置失敗的服務：Log 面板繼續顯示建置輸出，直到下次建置成功
const buildCtl = new Map(); // 服務 key → AbortController：進行中的映像建置（可取消）

/** 容器服務所屬的 worktree 路徑：已選的，否則主 worktree；沒有 repo 回傳 null（build context 為絕對路徑）。 */
async function worktreeRootOf(key, svc) {
  if (!svc.repo) return null;
  const p = state.selected[key] || (await loadWorktrees())[svc.repo]?.find((w) => w.isMain)?.path;
  if (!p) throw new HttpError(400, `找不到 ${svc.repo} 的 worktree`, { code: 'wtNotFound', params: { repo: svc.repo } });
  return (await resolveWorktree(svc.repo, p)).path;
}

/**
 * 依 build 設定確保映像是最新（context 雜湊與映像標籤相同就略過；force 一律建置），回傳 ctr.start 用的 managed 參數。
 * 建置輸出寫進該服務的 Log；失敗、逾時、取消都丟錯，呼叫端不會繼續啟動容器。
 */
async function ensureBuilt(key, svc, force) {
  const root = await worktreeRootOf(key, svc);
  const spec = buildSpec(svc.build);
  const contextDir = path.resolve(root ?? '', spec.context);
  if (!fs.existsSync(contextDir)) throw new HttpError(400, `build context 不存在：${contextDir}`);
  let file, hash;
  try { file = findContainerfile(contextDir, spec.file); hash = hashContext({ contextDir, file, args: spec.args, target: spec.target }); } catch (e) { throw new HttpError(400, e.message); }
  const tag = svc.image || autoImageTag({ repo: svc.repo, key, worktreePath: root });
  await ctr.ensureMachine();
  const ctl = new AbortController();
  buildCtl.set(key, ctl);
  building.set(key, { i: 0, n: 1 });
  let fd = null;
  const log = (t) => { fd ??= fs.openSync(logFile(key), 'w', 0o600); fs.writeSync(fd, t); };
  try {
    const r = await ensureImage({
      imageInfo: ctr.imageInfo, hash, tag, force, log,
      argvOf: (h) => buildArgv({ tag, hash: h, contextDir, file, args: spec.args, target: spec.target }),
      build: (argv) => { log(`[devhub] ${new Date().toISOString()} ${ctr.engine()} ${argv.join(' ')}\n`); return spawnBuild({ spawn, cmd: ctr.engine(), args: argv, cwd: contextDir, env: composeEnv(), fd, signal: ctl.signal }); },
    });
    buildFailed.delete(key);
    return { key, image: tag, ...managedRun({ key, svc, root, imageId: r.imageId }) };
  } catch (e) {
    if (fd !== null) buildFailed.add(key);
    if (fd !== null) fs.writeSync(fd, `[devhub] ${e.message}\n`);
    throw new HttpError(500, e.message, fd !== null ? { prestartFailed: true, key } : {});
  } finally {
    if (fd !== null) fs.closeSync(fd);
    building.delete(key); buildCtl.delete(key);
  }
}

const building = new Map(); // 服務 key → { i, n }：正在跑 prestart

/** 服務子程序的環境：POSIX 把 ~/.local/bin（使用者自行安裝的 CLI 常放這裡）補進 PATH；Windows 不補，且 Path 大小寫不分。 */
const readText = (p) => fs.readFileSync(p, 'utf8');
/** 服務宣告的環境變數：envFile（相對 worktree，後面的檔覆蓋前面）再被設定檔的 env 覆蓋；envFile 有誤丟 Error。 */
function declaredEnv(svc, wtPath) {
  const files = normalizeEnvFile(svc.envFile);
  if (files && !wtPath) throw new Error('envFile 需要 worktree（服務尚未選擇或執行於任何 worktree）');
  return mergeServiceEnv(files ? loadEnvFiles(wtPath, files, { read: readText }) : { vars: {}, sources: {} }, resolveServiceEnv(svc.env).vars);
}
function resolveServiceEnv(env, cfg) {
  if (!Object.values(env ?? {}).some(hasRefs)) return { vars: env, expanded: [] };
  cfg ??= loadConfig();
  return expandEnvRefs(env, cfg.services, { ...cfg.proxy, httpsPort: HTTPS_PORT });
}

const svcEnv = (svc, wtPath) => plat.svcEnv(cleanEnv(), declaredEnv(svc, wtPath).vars);

/** 檢查服務的工具版本：設定檔 requires 不符為 errors（擋下啟動）；版本檔自動偵測不符只是 warnings（舊設定沒宣告過）。 */
async function checkSvcRequires(svc, wtPath, cwd) {
  const explicit = normalizeRequires(svc.requires) ?? {}, warnings = [];
  let detected = [];
  try { detected = detectRequires([...new Set([cwd, wtPath])], { read: readText }); } catch (e) { warnings.push(e.message); }
  const r = await checkRequires({
    explicit, detected, run: (f, a, o) => run(f, a, o), runOpts: { env: svcEnv(svc, wtPath), cwd },
    hasMise: () => run('mise', ['--version'], { timeout: 3000 }).then(() => true, () => false),
  });
  return { ...r, warnings: [...warnings, ...r.warnings] };
}

/** 在 fd（Log）上執行一個 shell 指令並等它結束；逾時砍整個 process group（Windows 為程序樹）。回傳 exit code。 */
function runLogged(cmd, { cwd, env, fd, timeoutMs = 30 * 60_000 }) {
  return new Promise((resolve, reject) => {
    const child = plat.spawnShell(cmd, { cwd, env, fd });
    const timer = setTimeout(() => plat.signalGroup(child.pid, 'KILL'), timeoutMs);
    child.once('error', (e) => { clearTimeout(timer); reject(e); });
    child.once('exit', (code, sig) => { clearTimeout(timer); resolve(code ?? (sig ? 128 : 1)); });
  });
}

const realFs = {
  list: (d) => fs.readdirSync(d, { withFileTypes: true }).map((e) => ({ name: e.name, isDir: e.isDirectory() })),
  mtime: (p) => fs.statSync(p).mtimeMs,
};

/**
 * 執行服務的 prestart 步驟，輸出寫進該服務的 Log（fd）。失敗丟 HttpError（含失敗步驟），成功才記錄。
 * @param {boolean} force true = 全部強制執行（重新建置）
 */
async function runServicePrestart(key, svc, wt, fd, force) {
  const steps = normalizePrestart(svc.prestart);
  if (!steps.length) return { ran: [], skipped: [] };
  state.prestart ??= {};
  building.set(key, { i: 0, n: steps.length });
  try {
    const r = await runPrestart({
      steps, force, keyPrefix: `${wt.path}::${key}`, records: state.prestart, now: Date.now,
      getHead: async () => { try { return (await run('git', ['-C', wt.path, 'rev-parse', 'HEAD'], { timeout: 5000 })).stdout.trim(); } catch { return null; } },
      newest: (patterns) => newestMtime(wt.path, patterns, realFs),
      onStep: (i, n, st) => { building.set(key, { i, n }); fs.writeSync(fd, `[devhub] prestart ${i + 1}/${n}：${st.cmd}\n`); },
      exec: async (st) => {
        const cwd = path.join(wt.path, st.cwd || '');
        if (!fs.existsSync(cwd)) { fs.writeSync(fd, `[devhub] 目錄不存在：${cwd}\n`); return 127; }
        return runLogged(st.cmd, { cwd, env: svcEnv(svc, wt.path), fd });
      },
    });
    saveState();
    return r;
  } catch (e) {
    fs.writeSync(fd, `[devhub] ${e.message}\n`);
    throw new HttpError(500, e.message, { prestartFailed: true, key });
  } finally { building.delete(key); }
}

// ---------- worktree 初始化（見 worktreeinit.mjs） ----------
const wtInitLocks = new Map(); // worktree 路徑 → 進行中的 Promise：同一個 worktree 同時只跑一個初始化（兩個服務同時啟動不會互相搶著安裝）
const gitOut = (args, cwd) => run('git', ['-C', cwd, ...args], { timeout: 60_000 }).then((r) => r.stdout);
const WTI_RUN_TIMEOUT_MS = 10 * 60_000; // init.run 單一指令的逾時（超過就終止，視為失敗）
const WTI_LOG = () => path.join(LOG_DIR, 'worktree-init.log');

/** repo 的 worktreeInit 設定（標準化）；沒設定回傳 null；手寫設定有誤丟 400（比照 envFile：說明哪裡錯，不默默略過）。 */
function worktreeInitOf(cfg, repo) {
  try { return normalizeWorktreeInit(cfg.worktreeInit?.[repo], `worktreeInit.${repo}`); } catch (e) { throw new HttpError(400, e.message); }
}

/** repo 底下的程序服務（有 cwd）與各自的服務層 worktreeInit（標準化；手寫有誤丟 400）。 */
function repoServiceInits(cfg, repo) {
  // 依 key 排序：同一目錄有多個服務設定時「最後一個為準」要有確定的順序（不依設定檔的書寫順序）
  return Object.entries(cfg.services).filter(([, s]) => s.repo === repo && s.cmd && typeof s.cwd === 'string').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, s]) => {
    try { return { key, cwd: s.cwd, envFile: normalizeEnvFile(s.envFile)?.map((f) => f.path) ?? [], init: normalizeServiceWorktreeInit(s.worktreeInit, `services.${key}.worktreeInit`) }; } catch (e) { throw new HttpError(400, e.message); }
  });
}

/**
 * 初始化一個 worktree：複製設定檔（沒有紀錄或樣式變了才做）＋同步相依性（每次檢查）。輸出寫進 fd；主 checkout 與未設定的 repo 回傳 null。
 * 複製失敗只記警告（不擋啟動）；相依性安裝失敗由呼叫端決定。
 */
async function runWorktreeInit(repo, wt, { svc = null, fd, force = false }) {
  const cfg = loadConfig(), wi = worktreeInitOf(cfg, repo), sInits = repoServiceInits(cfg, repo);
  if (!wi && !sInits.some((s) => s.init)) return null;
  const main = (await loadWorktrees())[repo]?.find((w) => w.isMain);
  const prev = wtInitLocks.get(wt.path) ?? Promise.resolve();
  const job = prev.catch(() => {}).then(async () => {
    state.worktreeInit ??= {};
    const env = () => { try { return svc ? svcEnv(svc, wt.path) : plat.svcEnv(cleanEnv(), {}); } catch { return plat.svcEnv(cleanEnv(), svc?.env ?? {}); } }; // envFile 尚未補齊（要靠複製）時不擋安裝
    try {
      return await initWorktree({
        cfg: wi, wt, main: main?.path, store: state.worktreeInit, git: gitOut, force, repo,
        serviceCwds: sInits.map((s) => s.cwd), serviceInits: sInits,
        log: (l) => fs.writeSync(fd, `${l}\n`),
        install: (cmd, cwd) => runLogged(cmd, { cwd, env: env(), fd }),
        exec: (cmd, cwd, extra) => runLogged(cmd, { cwd, env: { ...env(), ...extra }, fd, timeoutMs: WTI_RUN_TIMEOUT_MS }),
      });
    } finally { saveState(); }
  });
  wtInitLocks.set(wt.path, job);
  try { return await job; } finally { if (wtInitLocks.get(wt.path) === job) wtInitLocks.delete(wt.path); }
}

/** 相依性安裝失敗的訊息；沒有失敗回傳 null。 */
const wtInitFailure = (r) => {
  const f = [...(r?.deps?.filter((d) => d.action === 'failed').map((d) => `${d.path || '.'}：${d.detail}`) ?? [])];
  if (r?.run?.failed) { const x = r.run.failed; f.push(`run 第 ${x.index + 1}/${r.run.total} 個指令失敗（exit ${x.code}${x.service ? `，服務 ${x.service}` : ''}）：${x.cmd}`); }
  return f.length ? f.join('；') : null;
};

/**
 * 管理 API：各 repo 的專案層設定、各服務的服務層設定、合併後實際生效的設定（以主 checkout 為準）、`.worktreeinclude`、各 worktree 的初始化紀錄；
 * suggest=1 另附「依服務」的自動推敲（只看有服務的 repo、各服務 cwd 與 envFile 範圍；只讀路徑，不讀內容）。
 */
/** 單一 repo 各 worktree 的未提交變更與最後 commit 時間（介面的切換選單打開時才查）；只查清單內的路徑。 */
async function worktreeDetailsOf(repo) {
  const list = repo ? (await loadWorktrees())[repo] : null;
  if (!list) throw new HttpError(404, `找不到 repo：${repo ?? ''}`);
  return { repo, worktrees: await worktreeDetails(list, run) };
}

async function worktreeInitOverview(q) {
  const groups = await loadWorktrees(), cfg = loadConfig(), only = q.get('repo');
  if (only && !groups[only]) throw new HttpError(404, `找不到專案：${only}`, { code: 'repoNotFound', params: { repo: only } });
  const names = Object.keys(groups).filter((n) => !only || n === only).sort();
  const wantSuggest = q.get('suggest') === '1';
  const one = async (repo) => {
    const main = groups[repo].find((w) => w.isMain);
    const raw = cfg.worktreeInit?.[repo] ?? null;
    let config = null, configError, sInits = [];
    try { config = normalizeWorktreeInit(raw, `worktreeInit.${repo}`); } catch (e) { configError = e.message; }
    try { sInits = repoServiceInits(cfg, repo); } catch (e) { configError ??= e.message; }
    const e = {
      repo, main: main?.path ?? null, configured: raw !== null, config, ...(configError ? { configError } : {}),
      services: sInits.map((s) => ({ key: s.key, cwd: s.cwd, envFile: s.envFile, config: s.init, depDir: main ? nearestDepDir(main.path, s.cwd) : null })), // depDir：服務的 deps 策略實際作用的相依性目錄
      include: main ? readIncludeFile(main.path) : [],
      worktrees: groups[repo].map((w) => { const r = state.worktreeInit?.[w.path]; return { path: w.path, branch: w.branch, isMain: w.isMain, init: r ? { copiedAt: r.copy?.at ?? null, copied: r.copy?.copied ?? 0, runAt: r.run?.at ?? null, deps: Object.fromEntries(Object.entries(r.deps ?? {}).map(([d, v]) => [d, v.kind ?? 'hint'])) } : null }; }),
    };
    if (!configError && (config || sInits.some((s) => s.init))) e.effective = mergeInits(config, sInits, { root: main?.path ?? '', serviceCwds: sInits.map((s) => s.cwd) });
    if (wantSuggest && sInits.length) { // 沒有服務的 repo 不推敲
      if (!main) e.suggestError = '找不到主 checkout';
      else {
        try {
          const s = await suggestRepo({ git: gitOut, root: main.path, services: sInits });
          e.suggest = s;
        } catch (err) { e.suggestError = err.message; }
      }
    }
    return e;
  };
  const repos = [];
  for (let i = 0; i < names.length; i += 3) repos.push(...await Promise.all(names.slice(i, i + 3).map(one))); // 同時最多 3 個 repo 在跑 git
  return { repos };
}

/** 單一服務的推敲（編輯器「帶入建議」與 CLI）：`service=<key>` 讀已儲存的服務，或 `repo`＋`cwd`＋`envFile`（可重複）用尚未儲存的值；只讀主 checkout 的路徑。 */
async function serviceWorktreeSuggest(q) {
  const cfg = loadConfig(), key = q.get('service');
  let repo = q.get('repo'), cwd = q.get('cwd') ?? '', envFile = q.getAll('envFile').map((f) => f.replace(/\?$/, '').trim()).filter(Boolean), current = null;
  if (key) {
    const svc = cfg.services[key];
    if (!svc) throw new HttpError(404, `找不到服務：${key}`, { code: 'svcNotFound', params: { key } });
    if (!svc.cmd || typeof svc.cwd !== 'string') throw new HttpError(400, `${key} 不是程序服務（容器沒有 worktree）`);
    ({ repo, cwd } = svc);
    try { envFile = normalizeEnvFile(svc.envFile)?.map((f) => f.path) ?? []; current = normalizeServiceWorktreeInit(svc.worktreeInit, `services.${key}.worktreeInit`); } catch (e) { throw new HttpError(400, e.message); }
  }
  if (!repo) throw new HttpError(400, '需要 service，或 repo（加 cwd、envFile）');
  const main = (await loadWorktrees())[repo]?.find((w) => w.isMain);
  if (!main) throw new HttpError(404, `找不到專案或其主 checkout：${repo}`);
  if (!isSafeRelPath(cwd) || envFile.some((f) => !isSafeRelPath(f))) throw new HttpError(400, 'cwd、envFile 必須是 worktree 內的相對路徑');
  return { repo, ...(key ? { service: key } : {}), main: main.path, current, suggest: await suggestService({ git: gitOut, root: main.path, svc: { cwd, envFile } }) };
}

/** 寫入各 repo 的 worktreeInit（null＝移除）；全部驗證過才寫入一次。 */
async function setWorktreeInit(body) {
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v), repoMap = body?.repos ?? {}, svcMap = body?.services ?? {};
  if (!isMap(body) || !isMap(repoMap) || !isMap(svcMap) || !(Object.keys(repoMap).length + Object.keys(svcMap).length)) throw new HttpError(400, 'repos 必須是 { 專案名稱: 設定或 null } 的物件（services 可選：{ 服務 key: 服務層設定或 null }）');
  const groups = await loadWorktrees(), next = {}, nextSvc = {}, cur0 = loadConfig();
  for (const [repo, v] of Object.entries(repoMap)) {
    if (!groups[repo]) throw new HttpError(400, `找不到專案：${repo}`, { code: 'repoNotFound', params: { repo } });
    try { next[repo] = v === null ? null : (normalizeWorktreeInit(v, `worktreeInit.${repo}`) ?? {}); } catch (e) { throw new HttpError(400, e.message); }
  }
  for (const [key, v] of Object.entries(svcMap)) { // 服務層：與專案層一起一次寫入（管理介面的「帶入建議」把單一服務的設定放在服務層）
    const svc = cur0.services?.[key];
    if (!svc) throw new HttpError(400, `找不到服務：${key}`, { code: 'svcNotFound', params: { key } });
    if (!svc.cmd || typeof svc.cwd !== 'string') throw new HttpError(400, `${key} 不是程序服務（容器沒有 worktree）`);
    try { nextSvc[key] = v === null ? null : normalizeServiceWorktreeInit(v, `services.${key}.worktreeInit`); } catch (e) { throw new HttpError(400, e.message); }
  }
  updateConfig((r) => {
    const cur = { ...(r.worktreeInit && typeof r.worktreeInit === 'object' ? r.worktreeInit : {}) };
    for (const [repo, v] of Object.entries(next)) { if (v === null) delete cur[repo]; else cur[repo] = v; }
    if (Object.keys(cur).length) r.worktreeInit = cur; else delete r.worktreeInit;
    for (const [key, v] of Object.entries(nextSvc)) { if (v) r.services[key].worktreeInit = v; else delete r.services[key].worktreeInit; }
  });
  return { ok: true, repos: next, ...(Object.keys(nextSvc).length ? { services: nextSvc } : {}) };
}

/** 手動初始化（`worktree-init apply`）：對指定 worktree 重做；force 連已記錄的複製與相依性連結一併重做。輸出寫進 worktree-init.log。 */
async function applyWorktreeInit(repo, wtPath, force) {
  if (typeof wtPath !== 'string' || !wtPath.trim()) throw new HttpError(400, 'worktree 必須是路徑');
  const groups = await loadWorktrees();
  if (!groups[repo]) throw new HttpError(404, `找不到專案：${repo}`, { code: 'repoNotFound', params: { repo } });
  { const c = loadConfig(); if (!worktreeInitOf(c, repo) && !repoServiceInits(c, repo).some((x) => x.init)) throw new HttpError(400, `${repo} 尚未設定 worktreeInit（專案層用 devhub worktree-init set，服務層用 devhub service update）`); }
  const wt = await resolveWorktree(repo, wtPath);
  if (wt.isMain) throw new HttpError(400, '主 checkout 不做初始化（它是複製與相依性的來源）');
  const fd = fs.openSync(WTI_LOG(), 'a', 0o600);
  try {
    fs.writeSync(fd, `\n[devhub] ${new Date().toISOString()} worktree 初始化 ${repo} ${wt.path}${force ? '（force）' : ''}\n`);
    const result = await runWorktreeInit(repo, wt, { fd, force });
    const failure = wtInitFailure(result);
    if (failure) fs.writeSync(fd, `[devhub] 失敗：${failure}\n`);
    const out = { ok: !failure, repo, worktree: wt.path, result, log: WTI_LOG() };
    if (failure) throw new HttpError(500, `worktree 初始化失敗：${failure}（Log：${WTI_LOG()}）`, { result, log: WTI_LOG() });
    return out;
  } finally { fs.closeSync(fd); }
}

/** 服務最近一次啟動失敗或程序意外結束（key → {at, error}）：給代理錯誤頁的自動偵測顯示原因；再次啟動就清掉。只在記憶體，伺服器重啟即消失。 */
const startFails = new Map();
async function startService(key, wtPath, opts) {
  startFails.delete(key);
  try {
    await launchService(key, wtPath, opts);
    const worktree = state.procs[key]?.worktree ?? state.selected[key];
    state.desired[key] = worktree ? { worktree } : {};
    saveState();
  } catch (e) {
    if (e.status !== 409) startFails.set(key, { at: Date.now(), error: e.message }); // 409＝已在執行或被占用，不算啟動失敗
    throw e;
  }
}

async function launchService(key, wtPath, { skipPrestart = false } = {}) {
  const cfg = loadConfig();
  const route = loadRoutes(cfg).find((r) => r.key === key);
  const svc = cfg.services[key];
  if (!route) throw new HttpError(404, `未知服務：${key}`, { code: 'svcUnknown', params: { key } });
  if (isContainerKind(svc)) { await assertDepsReady(key, cfg); return startContainerService(key, svc, wtPath); }
  if (!svc?.cmd || !svc.repo || svc.cwd === undefined) throw new HttpError(400, `${key} 未設定啟動方式（services.json）`);
  const wt = await resolveWorktree(svc.repo, wtPath);
  const cwd = path.join(wt.path, svc.cwd);
  if (!fs.existsSync(cwd)) throw new HttpError(400, `目錄不存在：${cwd}`);
  if (liveProc(key) || (await routeUp(route))) throw new HttpError(409, `${key} 已在執行或 port ${route.port} 被占用`);
  await assertDepsReady(key, cfg);
  const fd = fs.openSync(logFile(key), 'w', 0o600);
  try {
    fs.writeSync(fd, `[devhub] ${new Date().toISOString()} 啟動 ${key}\n`);
    // worktree 初始化（複製設定檔、相依性）要在 envFile／requires 檢查之前：必填的 .env 可能就是靠複製補上的；主 checkout 與沒設定 worktreeInit 的 repo 不做任何事
    building.set(key, { i: 0, n: 1 });
    try {
      const failure = wtInitFailure(await runWorktreeInit(svc.repo, wt, { svc, fd }));
      if (failure) { fs.writeSync(fd, `[devhub] worktree 初始化失敗：${failure}\n`); throw new HttpError(500, `${key} 未啟動：worktree 初始化失敗：${failure}`, { prestartFailed: true, key }); }
    } finally { building.delete(key); }
    let req;
    try { declaredEnv(svc, wt.path); req = await checkSvcRequires(svc, wt.path, cwd); } catch (e) { throw new HttpError(400, `${key} 未啟動：${e.message}`, { envFailed: true, key }); }
    if (req.errors.length) throw new HttpError(400, `${key} 未啟動：${req.errors.join('；')}`, { requiresFailed: true, key });
    fs.writeSync(fd, `[devhub] cwd=${cwd}\n[devhub] cmd=${svc.cmd}\n`);
    for (const w of req.warnings) fs.writeSync(fd, `[devhub] 警告：${w}\n`);
    if (!skipPrestart) await runServicePrestart(key, svc, wt, fd, false); // 失敗即中止啟動，Log 保留
    // POSIX 以 detached 讓子孫程序同屬一個 process group；Windows 記錄根 pid，停止時以 taskkill /T 處理程序樹
    const child = plat.spawnShell(svc.cmd, { cwd, env: svcEnv(svc, wt.path), fd });
    child.unref();
    child.once('error', (e) => fs.appendFileSync(logFile(key), `[devhub] 無法啟動：${e.message}\n`));
    child.once('exit', (code, sig) => {
      fs.appendFileSync(logFile(key), `[devhub] 結束 code=${code} signal=${sig}\n`);
      if (!stopping.has(key) && state.procs[key]?.pid === child.pid) startFails.set(key, { at: Date.now(), error: `程序結束（code=${code} signal=${sig}）` }); // 不是 devhub 停的
    });
    state.procs[key] = { pid: child.pid, worktree: wt.path, startedAt: Date.now() };
    unverified.delete(key);
    state.selected[key] = wt.path;
    saveState();
    // 記下作業系統回報的程序啟動時間：之後 devhub 重啟時用同一個來源比對，才分得出 pid 被別的程式重用（查不到就不記，舊判斷照常）
    const started = await plat.processStart(child.pid);
    if (started && state.procs[key]?.pid === child.pid) { state.procs[key].identity = started.raw; saveState(); }
  } finally { fs.closeSync(fd); }
}

/** 「重新建置」：強制執行全部 prestart；服務執行中時由 restart 決定建置完要不要重啟。輸出附加到該服務 Log。 */
async function rebuildService(key, wtPath, restart) {
  const cfg = loadConfig();
  const svc = cfg.services[key];
  if (svc?.build) return rebuildContainer(key, svc, restart);
  if (!svc?.prestart?.length) throw new HttpError(400, `${key} 沒有 prestart 步驟`);
  const wt = await resolveWorktree(svc.repo, wtPath);
  const fd = fs.openSync(logFile(key), 'a', 0o600);
  try {
    fs.writeSync(fd, `\n[devhub] ${new Date().toISOString()} 重新建置 ${key}\n`);
    await runServicePrestart(key, svc, wt, fd, true);
  } finally { fs.closeSync(fd); }
  // 建置失敗已在上方丟錯，不會走到這裡；以建置完成當下的狀態決定重啟方式
  const route = loadRoutes(cfg).find((r) => r.key === key);
  const proc = liveProc(key);
  const listening = await routeUp(route);
  const protectedBy = !proc && listening ? await portProtectedHolder(route.port).catch(() => null) : null;
  const decision = decideRebuildRestart({ restart, hasProc: !!proc, listening, protectedBy });
  if (decision.action === 'restart' || decision.action === 'takeover') {
    await stopService(key);
    await startService(key, wtPath, { skipPrestart: true });
  }
  return decision;
}

/** 容器「重新建置」：先強制重建映像（舊容器照常執行）；執行中且要求重啟才停止，再以新映像移除舊容器並重建。 */
async function rebuildContainer(key, svc, restart) {
  await ensureBuilt(key, svc, true);
  const running = ['running', 'starting'].includes((await ctr.statusOf(svc)).status);
  if (!(running && restart)) return { action: 'build-only' }; // 沒重啟：下次啟動時容器標籤的雜湊與新映像不同，devhub 會移除舊容器重建
  await stopContainerService(key, svc);
  await startContainerService(key, svc);
  return { action: 'restart' };
}

/** 等 port UP；程序先死、或逾時都丟錯。 */
async function waitUp(key, timeoutSec) {
  const cfg = loadConfig();
  if (isContainerKind(cfg.services[key])) return ctr.ready(cfg.services[key], key, timeoutSec);
  const route = loadRoutes(cfg).find((r) => r.key === key);
  const end = Date.now() + timeoutSec * 1000;
  while (Date.now() < end) {
    if (await routeUp(route)) return;
    if (state.procs[key] && !liveProc(key)) throw new Error(`${key} 啟動後結束，請看 Log`);
    await sleep(500);
  }
  throw new Error(`${key} 在 ${timeoutSec} 秒內未監聽 port ${route.port}`);
}

// ---------- 依賴（dependsOn）與健康檢查（healthcheck） ----------
/** exec 探測：在服務執行的 worktree（＋cwd）下以 shell 執行，逾時由 timeout 終止。 */
const execProbeFor = (key, svc) => (cmd, timeoutMs) => Promise.resolve().then(() => { // envFile 有誤時以 rejected promise 回報，探測記為失敗而不是丟出例外
  const base = state.procs[key]?.worktree;
  const cwd = base ? path.join(base, svc.cwd || '') : undefined;
  const [file, args] = plat.isWin ? ['cmd.exe', ['/d', '/s', '/c', cmd]] : ['/bin/sh', ['-c', cmd]];
  return run(file, args, { cwd, env: svcEnv(svc, base), timeout: timeoutMs }).then(() => ({ code: 0 }), (e) => (typeof e.code === 'number' ? { code: e.code, out: e.stdout } : Promise.reject(e)));
});
const HEALTH = createHealthTracker({ probe: probeOnce });
/** 標準化服務的 healthcheck（手寫設定可能用簡寫或寫錯）；回傳 {hc} 或 {error}，不丟例外以免拖垮整份狀態。 */
function hcOf(svc) {
  try { return { hc: normalizeHealthcheck(svc?.healthcheck) }; } catch (e) { return { error: `設定錯誤：${e.message}` }; }
}

/** 單次檢查依賴 depKey 是否達到 condition；回傳 {ok, why}。healthy 且沒設 healthcheck 時與 started 相同（port 就緒）。 */
async function depReady(depKey, condition, cfg) {
  const svc = cfg.services[depKey];
  if (isContainerKind(svc)) {
    const cs = await ctr.statusOf(svc);
    if (cs.status !== 'running') return { ok: false, why: `狀態 ${cs.status}` };
    return condition === 'service_healthy' && cs.health && cs.health !== 'healthy' ? { ok: false, why: `健康檢查 ${cs.health}` } : { ok: true };
  }
  const port = svc?.port;
  if (!(await isListening(port, 400, svc?.upstreamHost))) return { ok: false, why: `port ${port} 未監聽` };
  const { hc, error } = hcOf(svc);
  if (error) return { ok: false, why: error };
  if (condition !== 'service_healthy' || !hc) return { ok: true };
  const r = await probeOnce(hc, { port, host: svc?.upstreamHost, timeoutMs: hcOpts(hc).timeoutSec * 1000, runExec: execProbeFor(depKey, svc) });
  return r.ok ? { ok: true } : { ok: false, why: `${describeHc(hc, port)} ${r.error}` };
}

/** 單一服務啟動前：依賴必須已達條件，否則 409 並指出哪個依賴、哪個條件。 */
async function assertDepsReady(key, cfg) {
  for (const d of depsOf(cfg.services, key)) {
    const r = await depReady(d.service, d.condition, cfg);
    if (!r.ok) throw new HttpError(409, `${key} 的依賴 ${d.service} 尚未就緒（${d.condition}：${r.why}）。請先啟動 ${d.service}，或改用含它的組合`, { dependencyBlocked: true, dependency: d.service });
  }
}

/** 組合啟動時，等 key 的每個依賴達條件（逾時＝stackTimeoutSec）；失敗丟錯，下游不啟動。 */
async function gateDeps(key, timeoutSec) {
  const cfg = loadConfig();
  for (const d of depsOf(cfg.services, key)) {
    const r = await pollUntil(() => depReady(d.service, d.condition, cfg), { timeoutSec, alive: () => !(state.procs[d.service] && !liveProc(d.service)) });
    if (!r.ok) throw new Error(`${key} 未啟動：依賴 ${d.service} 未達 ${d.condition}，${r.why}`);
  }
}

/** 以 busy 鎖包住單一服務操作。 */
async function exclusive(key, fn) {
  if (busy.has(key)) throw new HttpError(409, `${key} 正在處理中`);
  busy.add(key);
  try { return await fn(); } finally { busy.delete(key); }
}

// ---------- 環境快照 ----------
/**
 * 服務實際會用的執行環境（給人與 agent 重現問題）：cwd、宣告的環境變數（敏感值遮蔽、標示來源）、envFile、工具版本檢查。
 * 程序服務需要 worktree（參數、執行中、或已選擇的）；env／envFile／requires 有問題時不丟錯，列在 errors，方便看出為什麼起不來。
 */
async function envSnapshot(key, wtParam) {
  const svc = loadConfig().services[key];
  const rdOf = () => { try { const r = readinessOf(svc); return r ? { source: r.source, probe: describeHc(r.hc, svc.port) } : null; } catch (e) { return { error: e.message }; } };
  if (isContainerKind(svc)) {
    return { key, kind: svc.kind, engine: ctr.engine(), ...(svc.kind === 'compose' ? { project: svc.project } : { container: svc.container, image: svc.image ?? null }), ports: svc.ports ?? [], volumes: svc.volumes ?? [], environment: maskEnv(svc.environment ?? {}), ready: rdOf(), errors: [], warnings: [] };
  }
  const wtPath = wtParam || state.procs[key]?.worktree || state.selected[key];
  if (!wtPath) throw new HttpError(400, `${key} 尚未選擇 worktree：請指定 worktree，或先在介面選擇／啟動一次`);
  const wt = await resolveWorktree(svc.repo, wtPath);
  const cwd = path.join(wt.path, svc.cwd || '');
  const out = { key, kind: 'process', worktree: wt.path, branch: wt.branch ?? null, cwd, cwdExists: fs.existsSync(cwd), cmd: svc.cmd, port: svc.port, env: {}, envSources: {}, envFiles: [], requires: [], ready: rdOf(), errors: [], warnings: [] };
  try {
    const d = declaredEnv(svc, wt.path);
    out.env = maskEnv(d.vars); out.envSources = d.sources;
    out.envFiles = (normalizeEnvFile(svc.envFile) ?? []).map((f) => ({ ...f, exists: fs.existsSync(path.join(wt.path, f.path)) }));
  } catch (e) { out.errors.push(e.message); }
  try { const r = await checkSvcRequires(svc, wt.path, cwd); out.requires = r.checks; out.errors.push(...r.errors); out.warnings.push(...r.warnings); } catch (e) { out.errors.push(e.message); }
  for (const r of scanPathRefs({ [key]: svc }, { worktreeOf: () => wt.path })) {
    const where = r.via ? `（寫在 ${r.via}）` : '';
    if (r.status === 'missing') out.errors.push(`設定指到不存在的路徑：${r.path}${where}`);
    else out.warnings.push(`用到沒上鎖的工作區，建議鎖定：${r.worktree}${where}（devhub lock ${r.worktree} --reason "<原因>"）`);
  }
  return out;
}

// ---------- 狀態彙整 ----------
async function serviceStatuses(cfg, routes) {
  return Promise.all(routes.map(async (r) => {
    const svc = cfg.services[r.key];
    if (isContainerKind(svc)) {
      const cs = await timed(`ctr.statusOf ${r.key}`, ctr.statusOf(svc));
      return {
        key: r.key, kind: svc.kind, path: r.path, port: r.port, repo: svc.repo || '', configured: true,
        status: stopping.has(r.key) ? 'stopping' : building.has(r.key) ? 'building' : cs.status, health: cs.health, healthError: cs.healthError, members: cs.members, engineError: cs.engineError, protectedBy: null, busy: busy.has(r.key),
        stoppingSince: stopping.get(r.key)?.since, stopTimeoutSec: stopping.get(r.key)?.timeoutSec, startedAt: cs.startedAt,
        runningWorktree: cs.status === 'stopped' ? undefined : CONTAINER_WT, selected: state.selected[r.key] || '', prestart: !!svc.build, building: building.get(r.key) || null, conf: svc,
      };
    }
    if (isRouteKind(svc)) {
      const up = await timed(`isListening ${r.key}`, routeUp(r));
      return { key: r.key, kind: svc.kind, path: r.path, port: r.port, configured: true, status: up ? 'running' : 'stopped', conf: svc };
    }
    const proc = liveProc(r.key);
    const up = await timed(`isListening ${r.key}`, routeUp(r));
    const status = stopping.has(r.key) ? 'stopping' : building.has(r.key) && !proc ? 'building' : proc ? (building.has(r.key) ? 'building' : up ? 'running' : 'starting') : up ? 'occupied' : 'stopped';
    // 受保護的系統程序占用：UI 不提供接管／停止；查詢失敗時視為可接管，後端 killPids 仍會再擋一次
    const protectedBy = status === 'occupied' ? await timed(`protectedHolder ${r.key}`, portProtectedHolder(r.port, true).catch(() => null)) : null;
    const occupant = status === 'occupied' ? await timed(`occupant ${r.key}`, portOccupant(r.port).catch(() => null)) : null;
    const { hc, error: hcError } = hcOf(svc);
    const h = hcError ? { status: 'unhealthy', lastError: hcError } : HEALTH.observe(r.key, hc, proc ? `${proc.pid}:${proc.startedAt}` : null, { port: r.port, host: r.upstreamHost, runExec: execProbeFor(r.key, svc || {}) }, proc?.startedAt);
    return {
      health: proc ? h?.status : undefined, healthError: h?.status === 'healthy' ? undefined : h?.lastError, healthFailures: h?.failures,
      key: r.key, kind: 'process', path: r.path, port: r.port, repo: svc?.repo || '', configured: !!(svc?.cmd && svc.repo),
      status, protectedBy, occupant, unverified: status === 'occupied' && unverified.has(r.key) ? true : undefined, busy: busy.has(r.key), stoppingSince: stopping.get(r.key)?.since, stopTimeoutSec: stopping.get(r.key)?.timeoutSec, pid: proc?.pid, startedAt: proc?.startedAt,
      runningWorktree: proc?.worktree, selected: state.selected[r.key] || '',
      prestart: !!svc?.prestart?.length, building: building.get(r.key) || null, lastOp: state.lastOp?.[r.key] || null, claim: publicClaim(CLAIMS.get(r.key)), conf: svc,
    };
  }));
}

/** 仍有成員在跑的執行中組合（名稱 → 已展開成員）。 */
function liveStacks(cfg, runningKeys) {
  const out = {};
  for (const [name, keys] of Object.entries(state.activeStacks)) {
    if (cfg.stacks[name] && keys.some((k) => runningKeys.includes(k))) out[name] = keys;
  }
  return out;
}

const jobs = {}; // 組合啟動進度（記憶體）
let jobSeq = 0; // job 流水號：前端用來判斷「這個結果是否已顯示過」

/** 補上顯示名稱／角色／專案名並排序；GitLab 名稱更新後下一次輪詢即重排。label 覆寫者以 label 當專案名。 */
function decorate(services, cfg) {
  for (const sv of services) {
    const c = cfg.services[sv.key];
    sv.label = serviceLabel(sv.key, c, serviceProject(c));
    sv.role = c?.role;
    sv.project = c?.label || serviceProject(c) || c?.repo || sv.key;
    // 下一次定時重啟：只有服務正在執行才會重啟，停止中的服務不顯示
    sv.nextRestartAt = c?.restartAt?.length && ['running', 'starting', 'partial'].includes(sv.status) ? nextRestartAt(c.restartAt, Date.now()) : null;
  }
  return services.sort(compareServices);
}

/** 頁首 machine 狀態；沒有容器服務時為 null（不呼叫引擎）。running 為 machine 執行中；managed=false 表示沒有 machine 概念（Linux、docker），不顯示啟停按鈕。 */
async function machineInfo(cfg) {
  if (!hasContainers(cfg)) return null;
  try {
    const [m, s] = await Promise.all([ctr.machine(), ctr.snapshot()]);
    return { engine: ctr.engine(), name: m?.name ?? null, managed: !!m, running: m ? m.running : s.up, busy: m?.busy ?? null, error: s.error ?? null, containers: s.entries.filter((e) => e.state === 'running').map((e) => e.names[0]) };
  } catch (e) { return { engine: null, name: null, managed: false, running: false, busy: null, error: e.message, containers: [] }; }
}

/** 執行中的程序服務所在的 worktree 已被刪除時，標上 worktreeMissing（'dir'｜'source'）；偵測規則見 worktreeGone。 */
function missingWorktreeOf(repo, wt, startedAt, groups = wtSwr.peek() ?? {}) {
  return worktreeGone({ wt, list: groups[repo], trusted: wtFreshAt > 0 && wtFreshAt > (startedAt || 0), dirExists: fs.existsSync(wt), samePath: plat.samePath });
}
function markMissingWorktrees(services, groups) {
  for (const s of services) {
    if (s.kind !== 'process' || !s.runningWorktree || !['running', 'starting', 'building'].includes(s.status)) continue;
    const why = missingWorktreeOf(s.repo, s.runningWorktree, s.startedAt, groups);
    if (why) s.worktreeMissing = why;
  }
}

async function computeState(refresh) {
  const cfg = loadConfig();
  const routes = loadRoutes(cfg);
  const [services, worktrees] = await Promise.all([timed('serviceStatuses', serviceStatuses(cfg, routes)), timed('loadWorktrees', loadWorktrees(refresh))]);
  if (refresh) await refreshGitlabNames();
  markMissingWorktrees(services, worktrees);
  decorate(services, cfg);
  const projects = Object.fromEntries([...new Set(services.map((s) => s.repo).filter(Boolean))].map((r) => [r, serviceProject({ repo: r })]));
  const running = services.filter((s) => s.status === 'running' || s.status === 'starting').map((s) => s.key);
  const stacks = {};
  for (const name of Object.keys(cfg.stacks)) {
    try { stacks[name] = { raw: cfg.stacks[name], members: expandStack(cfg.stacks, name), active: name in liveStacks(cfg, running) }; }
    catch (e) { stacks[name] = { raw: cfg.stacks[name], error: e.message, members: [], active: false }; }
  }
  const locks = listLocks(worktrees).map(publicLock);
  return { services, locks, pathRefs: pathRefs(cfg, worktrees), groups: groupServices(services), worktrees, repos: Object.keys(worktrees).sort(), config: { file: SERVICES_FILE, createdFromExample: CONFIG_CREATED }, orcaError, orcaMissing, orcaStale, worktreeSource, repoErrors, projects, proxy: proxyStatus(), machine: await timed('machineInfo', machineInfo(cfg)), stacks, jobs, restore: restoreReport };
}

// 狀態快照：背景每 2.5 秒更新一份（無人讀取 15 秒後暫停），GET /api/state 直接回傳，不在請求中計算
const SNAP = createSnapshotter({ compute: computeState });
const fullState = (refresh) => (refresh ? SNAP.refresh(true).then(() => SNAP.get()) : SNAP.get());

// ---------- 組合 ----------
/**
 * 各成員的目標：程序服務為 worktree 路徑；容器／compose 的規劃值固定為 CONTAINER_WT（沒有 worktree 之分），
 * 有 repo 的 compose 另在 paths 記下要用哪個 worktree 的 compose 檔。
 */
async function wantMap(cfg, keys, body) {
  const want = {}, paths = {};
  for (const key of keys) {
    const svc = cfg.services[key];
    const container = isContainerKind(svc);
    if (container && !svc.repo) { want[key] = CONTAINER_WT; continue; }
    if (!container && (!svc?.cmd || !svc.repo)) throw new HttpError(400, `組合成員 ${key} 未設定啟動方式`);
    const wtPath = body.overrides?.[key] ?? body.repoWorktrees?.[svc.repo] ?? state.selected[key]
      ?? (await loadWorktrees())[svc.repo]?.find((w) => w.isMain)?.path;
    if (!wtPath) throw new HttpError(400, `找不到 ${svc.repo} 的 worktree`, { code: 'wtNotFound', params: { repo: svc.repo } });
    const resolved = (await resolveWorktree(svc.repo, wtPath)).path;
    if (container) { want[key] = CONTAINER_WT; paths[key] = resolved; } else want[key] = resolved;
  }
  return { want, paths };
}

async function startStack(name, body, op) {
  const cfg = loadConfig();
  if (!cfg.stacks[name]) throw new HttpError(404, `未知組合：${name}`);
  let keys;
  try { keys = expandStack(cfg.stacks, name); } catch (e) { throw new HttpError(400, e.message); }
  return launch(cfg, name, keys, body, true, op);
}

/** 專案內已設定啟動方式的子服務（依排序：後端先）。 */
async function groupKeys(cfg, project) {
  const services = decorate(await serviceStatuses(cfg, loadRoutes(cfg)), cfg);
  const g = groupServices(services).find((x) => x.project === project);
  if (!g) throw new HttpError(404, `未知專案：${project}`);
  return { keys: g.keys, services };
}

/** 專案「全部啟動」：不登記為組合，但沿用組合的衝突保護與 port UP 等待。 */
async function startGroup(project, body, op) {
  const cfg = loadConfig();
  const { keys, services } = await groupKeys(cfg, project);
  const startable = keys.filter((k) => !isRouteKind(cfg.services[k]) && services.find((s) => s.key === k).configured);
  if (!startable.length) throw new HttpError(400, `${project} 沒有已設定啟動方式的服務`);
  return launch(cfg, `專案：${project}`, startable, body, false, op);
}

/** 專案「全部停止」：反序停止本工具啟動的子服務；佔用者不動。 */
async function stopGroup(project, op) {
  const cfg = loadConfig();
  const { keys, services } = await groupKeys(cfg, project);
  const stop = keys.filter((k) => services.find((s) => s.key === k).runningWorktree).reverse();
  enforceClaims(op, stop.map((k) => ({ key: k, action: 'stop' })));
  noteOp(stop, 'stop', op); op.services = stop;
  forget(keys);
  return runStop({ stop }, { ...schedOf(cfg), stop: (k) => exclusive(k, () => stopService(k)) });
}

// ---------- 工作區鎖定（見 locks.mjs） ----------
/** 對外樣子（介面與 API 回應用）。 */
const publicLock = (l) => ({ path: l.path, source: l.source, reason: l.reason, by: l.by, session: l.session, at: l.at, ...(l.repo ? { repo: l.repo, branch: l.branch, missing: l.missing } : {}) });

/** 所有已知 repo 上鎖中的工作區。直接讀 git 的管理目錄，外部解鎖立刻看得到。 */
function listLocks(groups) {
  const out = new Map();
  for (const [repo, list] of Object.entries(groups)) {
    const main = list.find((w) => w.isMain);
    if (!main) continue;
    try {
      for (const l of repoLocks(main.path).map((x) => ({ ...x, path: plat.nativePath(x.path) }))) if (!out.has(l.adminDir)) out.set(l.adminDir, { ...l, repo, branch: list.find((w) => plat.samePath(w.path, l.path))?.branch ?? path.basename(l.path) });
    } catch (e) { console.error('讀取 %s 的鎖定失敗：%s', repo, e.message); }
  }
  return [...out.values()].sort((a, b) => a.repo.localeCompare(b.repo) || a.path.localeCompare(b.path));
}

let refsCache = { at: 0, refs: [] };
/** 寫死路徑的掃描結果；要讀腳本，快取 10 秒。 */
function pathRefs(cfg, groups, fresh = false) {
  // 相對腳本以服務實際會執行的工作區解析：執行中、選定的，都沒有就主 checkout
  const worktreeOf = (key, svc) => state.procs[key]?.worktree || state.selected[key] || groups[svc.repo]?.find((w) => w.isMain)?.path;
  if (fresh || Date.now() - refsCache.at > 10_000) refsCache = { at: Date.now(), refs: scanPathRefs(cfg.services, { worktreeOf }) };
  return refsCache.refs;
}

/**
 * 鎖定／解鎖的目標工作區。目錄已被刪掉（仍上鎖）時從各 repo 的鎖定清單找。
 * 主 checkout 與非 git 資料夾不能鎖（git 的限制）。
 */
async function lockTarget(input) {
  if (typeof input !== 'string' || !path.isAbsolute(input)) throw new HttpError(400, 'path 必須是絕對路徑');
  if (fs.existsSync(input)) {
    const w = worktreeAt(input);
    if (!w) throw new HttpError(400, `不是 git 工作區，無法鎖定：${input}`, { code: 'lockNotGit', params: { path: input } });
    if (w.main) throw new HttpError(400, `主 checkout 無法鎖定（git 本來就不讓 worktree remove 刪它）：${w.root}`, { code: 'lockMain', params: { path: w.root } });
    return { path: w.root, commonDir: w.commonDir, adminDir: w.adminDir, lock: lockAt(w.adminDir) };
  }
  const hit = listLocks(await loadWorktrees()).find((l) => plat.samePath(l.path, input));
  if (!hit) throw new HttpError(404, `找不到工作區：${input}`);
  return { path: hit.path, commonDir: hit.commonDir, adminDir: hit.adminDir, lock: hit };
}

const gitLock = (t, args) => run('git', ['-C', t.commonDir, 'worktree', ...args, t.path], { timeout: 10_000 });
const ownsLock = (lock, op) => (op.actor === 'ui' ? lock.by === 'ui' : !!lock.session && lock.session === op.session);
const lockedError = (lock, how) => new HttpError(409, `此工作區已鎖定。${describeLock(lock)}。${how}`, { lockBlocked: true, lock: publicLock(lock) });

async function lockWorktree(body, op) {
  const reason = cleanReason(body.reason);
  if (!reason) throw new HttpError(400, '鎖定需要 reason（原因）：一句話說明為什麼不能刪（CLI：--reason "<文字>"；MCP：reason）');
  const t = await lockTarget(body.path);
  op.worktree = t.path;
  if (t.lock && !ownsLock(t.lock, op)) throw lockedError(t.lock, '要改原因請先解鎖');
  const raw = formatLockReason(reason, { actor: op.actor, session: op.session, at: new Date().toISOString() });
  if (t.lock) rewriteLockReason(t.adminDir, raw); // 自己的鎖：改寫原因
  else await gitLock(t, ['lock', '--reason', raw]);
  try { await discoverRepo(t.path); } catch (e) { console.error('登記 %s 的 repo 失敗：%s', t.path, e.message); } // 沒有服務用到的 repo 也要列得出來
  return { lock: publicLock({ path: t.path, ...lockAt(t.adminDir) }) };
}

/** 解鎖：不是自己的鎖要帶 override，先把鎖定訊息給呼叫端判斷；介面是使用者本人，直接解。 */
async function unlockWorktree(body, op) {
  const t = await lockTarget(body.path);
  op.worktree = t.path;
  if (!t.lock) return { ok: true, released: false };
  const other = op.actor !== 'ui' && !ownsLock(t.lock, op);
  if (other && body.override !== true) throw lockedError(t.lock, '先看原因、建立者與時間判斷能不能解除；判斷不了就問使用者。確定要解除時加 override（CLI：--override；MCP：override）');
  await gitLock(t, ['unlock']);
  if (other) op.params = { override: true, heldBy: t.lock.by ?? 'external', lockReason: t.lock.reason.slice(0, 200) };
  return { ok: true, released: true, lock: publicLock({ ...t.lock, path: t.path }) };
}

/** 移除到期的保留並寫稽核。 */
function sweepClaims() {
  for (const c of CLAIMS.sweep()) AUDIT.append({ ts: new Date().toISOString(), actor: 'system', source: 'server', action: 'claim.expire', target: c.service, worktree: c.worktree, params: { heldBy: c.actor }, result: 'ok', ms: 0 });
}

/**
 * 保留（claim）檢查：服務被別的 session 保留時，不可停止、重啟，也不可切到不同的 worktree（同 worktree 的 start 放行）。
 * 介面的人工操作（沒有 X-Devhub-Actor）帶 overrideClaim 重送即可覆寫，該保留失效並寫稽核；agent 一律不可覆寫。
 * @param {{key:string, action:'start'|'restart'|'stop', wanted?:string}[]} items
 */
function enforceClaims(op, items) {
  sweepClaims();
  const blocked = items.map((i) => ({ ...i, claim: CLAIMS.get(i.key) })).filter(({ claim, action, wanted }) => claim && claim.session !== op.session && !(action === 'start' && wanted === claim.worktree));
  if (!blocked.length) return;
  const cs = blocked.map((b) => b.claim);
  if (op.actor === 'ui' && op.req.parsedBody?.overrideClaim) {
    for (const c of cs) {
      CLAIMS.release({ service: c.service, force: true });
      AUDIT.append({ ts: new Date().toISOString(), actor: 'ui', source: 'ui', action: 'claim.override', target: c.service, worktree: c.worktree, params: { heldBy: c.actor }, result: 'ok', ms: 0 });
    }
    return;
  }
  throw new HttpError(409, `${cs.map(describeClaim).join('；')}`, { claimBlocked: true, claims: cs.map(publicClaim) });
}
const claimHttp = (e) => (e instanceof ClaimError ? new HttpError(e.status, e.message, { claimBlocked: e.status === 409, claims: e.claims.map(publicClaim) }) : e);

async function launch(cfg, name, keys, body, register, op) {
  if (jobs[name]?.state === 'running') throw new HttpError(409, `${name} 正在啟動中`);
  const unknown = keys.filter((k) => !loadRoutes(cfg).some((r) => r.key === k));
  if (unknown.length) throw new HttpError(400, `組合含未知服務：${unknown.join(', ')}`);
  try { keys = orderByDeps(keys, cfg.services); } catch (e) { throw new HttpError(400, e.message); } // 依賴先啟動；依賴不在組合內也會帶入
  keys = keys.filter((k) => !isRouteKind(cfg.services[k]));
  const { want, paths } = await wantMap(cfg, keys, body);
  const statuses = await serviceStatuses(cfg, loadRoutes(cfg));
  const running = Object.fromEntries(statuses.filter((s) => s.runningWorktree).map((s) => [s.key, s.runningWorktree]));
  const occupied = statuses.filter((s) => s.status === 'occupied').map((s) => s.key);
  const protectedKeys = statuses.filter((s) => s.protectedBy).map((s) => s.key);
  const others = { ...liveStacks(cfg, Object.keys(running)) };
  delete others[name];
  const restart = !!body.restart; // 「全部重啟」：成員一律重啟，外部占用者先接管
  const plan = (restart ? planRestart : planStart)({ keys, want, running, occupied, protectedKeys, otherStacks: others, resolutions: body.resolutions || {} });
  enforceClaims(op, plan.steps.filter((s) => s.action !== 'skip').map((s) => ({ key: s.key, action: s.action === 'start' ? 'start' : 'restart', wanted: want[s.key] })));
  if (plan.conflicts.length) throw new HttpError(409, '成員正被其他組合使用且 worktree 不同', { conflicts: plan.conflicts });

  if (register) { state.activeStacks[name] = keys; saveState(); }
  noteOp(plan.steps.filter((s) => s.action !== 'skip').map((s) => s.key), restart ? 'restart' : 'start', op, true);
  op.services = plan.steps.filter((s) => s.action !== 'skip').map((s) => s.key); op.deferred = true; // 稽核紀錄等整個啟動流程結束再寫
  const job = (jobs[name] = { id: ++jobSeq, state: 'running', actor: op.actor, restart, steps: plan.steps.map((s) => ({ key: s.key, action: s.action, reason: s.reason, takeover: s.takeover, current: s.current, status: 'pending' })) });
  const stepOf = (k) => job.steps.find((s) => s.key === k);
  // 背景執行：呼叫端立即得到 202，進度由 /api/state 的 jobs 取得
  (restart ? runRestart : runStart)(plan, {
    ...schedOf(cfg), // 依賴就緒即平行啟動（上限 stackConcurrency）；失敗只擋下游
    gate: (k) => { stepOf(k).status = 'waiting'; return gateDeps(k, cfg.stackTimeoutSec); },
    start: (k) => { stepOf(k).status = 'starting'; return exclusive(k, () => startService(k, paths[k] ?? want[k])); },
    stop: (k) => { stepOf(k).status = 'stopping'; return exclusive(k, () => stopService(k)); },
    waitUp: async (k) => { stepOf(k).status = 'waiting'; await waitUp(k, cfg.stackTimeoutSec); stepOf(k).status = 'up'; },
  }).then((r) => {
    for (const x of r.results) { const s = stepOf(x.key); if (x.ok) s.status = s.status === 'pending' ? 'skipped' : s.status; else { s.status = x.blocked ? 'blocked' : 'failed'; s.error = x.error; } }
    for (const s of job.steps) if (s.status === 'pending' && r.ok) s.status = 'skipped';
    job.state = r.ok ? 'done' : 'failed';
    const failedAll = r.ok ? [] : r.results.filter((x) => !x.ok && !x.blocked); // 平行時可能同時有多個服務失敗，全部列出
    job.error = r.ok ? undefined : [failedAll.length > 1 ? failedAll.map((x) => `${x.key}：${x.error}`).join('；') : r.error, r.blocked?.length && `因依賴的服務失敗而未執行：${r.blocked.join('、')}`].filter(Boolean).join('；'); // 列出失敗與被擋下的服務
    op.finish(r.ok, job.error);
  }).catch((e) => { job.state = 'failed'; job.error = e.message; op.finish(false, e.message); });
  return { accepted: true, jobId: job.id, steps: plan.steps };
}

async function stopStack(name, op) {
  const cfg = loadConfig();
  if (!cfg.stacks[name]) throw new HttpError(404, `未知組合：${name}`);
  let keys = expandStack(cfg.stacks, name);
  try { keys = orderByDeps(keys, cfg.services); } catch (e) { throw new HttpError(400, e.message); } // 與啟動同序（含自動帶入的依賴）
  const statuses = await serviceStatuses(cfg, loadRoutes(cfg));
  const runningKeys = statuses.filter((s) => s.runningWorktree).map((s) => s.key);
  const plan = planStop(keys, name, liveStacks(cfg, runningKeys));
  plan.stop = plan.stop.filter((k) => runningKeys.includes(k));
  enforceClaims(op, plan.stop.map((k) => ({ key: k, action: 'stop' })));
  noteOp(plan.stop, 'stop', op); op.services = plan.stop;
  forget(keys.filter((k) => !plan.keep.some((x) => x.key === k))); // 含這時沒在跑的成員（例如已經當掉的）
  const result = await runStop(plan, { ...schedOf(cfg), stop: (k) => exclusive(k, () => stopService(k)) });
  delete state.activeStacks[name];
  saveState();
  return { ...result, stopped: plan.stop, kept: plan.keep };
}

/** 讀寫 services.json 的 stacks：讀原始檔（不補預設值）、改完原子寫回，其他欄位原樣保留。 */
function updateConfig(mutate) {
  const raw = readRawConfig();
  mutate(raw);
  writeConfig(raw); // 設定可能含環境變數值，維持 600
  syncListeners(); // 服務的 listen 增減時只開關差異，不重啟
  return raw;
}
function updateStacks(mutate) {
  return updateConfig((raw) => { raw.stacks = mutate(raw.stacks || {}, raw); }).stacks;
}

/** 新增／編輯服務（key 不可改）。執行中的服務也可編輯，變更於下次啟動才生效。 */
async function saveService(key, body, isNew, res) {
  const orcaRepos = Object.keys(await loadWorktrees());
  const input = { ...body, key: isNew ? body.key : key };
  const raw = readRawConfig();
  if (!isNew && (raw.services[key]?.kind || 'process') !== (body.kind || 'process')) throw new HttpError(400, 'kind 建立後不可變更');
  const svc = validated(() => validateService(raw.services, input, { isNew, orcaRepos, devhubPorts: [PORT, HTTPS_PORT, HTTP_PORT] }));
  updateConfig((r) => { r.services[input.key.trim()] = svc; });
  if (usesSharedPort(svc) && !sharesMainPort(raw.services, svc.port)) {
    // 經 /devhub/ 儲存時，先送完回應，重綁才不會切掉本次 HTTPS 連線。
    res.once('finish', () => {
      startProxy().catch((e) => { ps.phase = 'error'; plog(`ERR ${e.message}`); }).finally(() => SNAP.invalidate());
    });
  }
  return { key: input.key.trim(), conf: svc };
}

/** 刪除服務：被組合引用或仍在執行時阻擋。 */
async function removeService(key) {
  const raw = readRawConfig();
  if (!Object.hasOwn(raw.services, key)) throw new HttpError(404, `找不到服務：${key}`, { code: 'svcNotFound', params: { key } });
  const refs = serviceReferrers(raw.stacks || {}, key);
  if (refs.length) throw new HttpError(409, `服務 ${key} 被組合引用：${refs.join('、')}`, { referrers: refs });
  const dependents = Object.keys(raw.services).filter((k) => k !== key && depsOf(raw.services, k).some((d) => d.service === key));
  if (dependents.length) throw new HttpError(409, `服務 ${key} 被 dependsOn 引用：${dependents.join('、')}`, { referrers: dependents });
  const envUsers = envReferrers(raw.services, key).filter((k) => k !== key);
  if (envUsers.length) throw new HttpError(409, `服務 ${key} 被 env 引用：${envUsers.join('、')}`, { referrers: envUsers });
  if (liveProc(key)) throw new HttpError(409, `${key} 執行中，請先停止再刪除`);
  updateConfig((r) => { delete r.services[key]; });
  delete state.selected[key];
  forget([key]);
  return { ok: true };
}

/** 改寫服務的定時重啟時間（set／add／remove／clear；只動 restartAt，不經過整份服務的驗證，所以不必取得含秘密的原始設定）。 */
async function editServiceRestartAt(key, mode, times) {
  const r = validated(() => editRestartAt(readRawConfig().services[key].restartAt, mode, times));
  updateConfig((raw) => { if (r.restartAt) raw.services[key].restartAt = r.restartAt; else delete raw.services[key].restartAt; });
  // 與 /api/state 一致：服務沒在執行就沒有下一次
  const next = r.restartAt && (await runningTarget(key, loadConfig().services[key])) ? nextRestartAt(r.restartAt, Date.now()) : null;
  return { key, restartAt: r.restartAt ?? [], added: r.added, removed: r.removed, ignored: r.ignored, nextRestartAt: next };
}

/**
 * 定時重啟的目標：服務正在執行回傳 { worktree }，否則 null。停止中與建置中（busy 鎖會讓重啟失敗）也視為沒在執行，不觸發、不記失敗。
 * @returns {Promise<{worktree?:string}|null>}
 */
async function runningTarget(key, svc) {
  if (stopping.has(key) || building.has(key)) return null;
  if (isContainerKind(svc)) return (await ctr.statusOf(svc)).status === 'stopped' ? null : { worktree: state.selected[key] };
  const p = liveProc(key);
  return p ? { worktree: p.worktree } : null;
}

/** 以 applyStackEdit 的驗證錯誤轉成 400。 */
function validated(fn) {
  try { return fn(); } catch (e) { throw new HttpError(e.referrers ? 409 : 400, e.message, e.referrers ? { referrers: e.referrers } : {}); }
}

/** 新增組合（members）或把目前執行中的服務（依啟動時間）存成新組合（只給 name）。 */
async function createStack({ name, members }) {
  if (!members) {
    members = Object.entries(state.procs).filter(([k]) => liveProc(k)).sort((a, b) => a[1].startedAt - b[1].startedAt).map(([k]) => k);
    if (!members.length) throw new HttpError(400, '目前沒有由本工具啟動的執行中服務');
  }
  const known = loadRoutes(loadConfig()).map((r) => r.key);
  const stacks = updateStacks((cur) => validated(() => applyStackEdit(cur, { name, members }, known)));
  return { name: name.trim(), members: stacks[name.trim()] };
}

/** 編輯／改名。執行中的組合也可編輯，變更於下次啟動才生效，不自動啟停。 */
async function editStack(oldName, { name, members }) {
  const known = loadRoutes(loadConfig()).map((r) => r.key);
  const stacks = updateStacks((cur) => validated(() => applyStackEdit(cur, { oldName, name, members }, known)));
  const n = name.trim();
  if (n !== oldName) { // 執行中記錄與進度跟著改名
    if (state.activeStacks[oldName]) { state.activeStacks[n] = state.activeStacks[oldName]; delete state.activeStacks[oldName]; saveState(); }
    if (jobs[oldName]) { jobs[n] = jobs[oldName]; delete jobs[oldName]; }
  }
  return { name: n, members: stacks[n] };
}

async function removeStack(name) {
  updateStacks((cur) => validated(() => deleteStack(cur, name)));
  delete state.activeStacks[name]; delete jobs[name]; saveState();
  return { ok: true };
}

// ---------- 內建反向代理 ----------
const PROXY_LOG = path.join(STATE_DIR, 'proxy.log');
try { if (fs.statSync(PROXY_LOG).size > 5 * 1024 * 1024) fs.renameSync(PROXY_LOG, `${PROXY_LOG}.1`); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const proxyLogStream = fs.createWriteStream(PROXY_LOG, { flags: 'a' });
const plog = (line) => proxyLogStream.write(`${new Date().toISOString()} ${line}\n`);
/** server.adminViaProxy 目前值（每次重讀，改了立即生效）；設定檔壞掉用預設（開），與管理入口一致。 */
const adminViaProxyNow = () => { try { return adminViaProxyOf(JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8'))); } catch { return true; } };
const proxy = createProxy({
  getTable: () => buildTable(loadConfig()),
  log: (e) => plog(`${e.ip} ${e.method} ${e.host} ${e.path} → ${e.status} ${e.ms}ms ${e.target}`),
  // 後端沒回應時，錯誤頁顯示服務目前狀態（狀態碼，文字由代理頁依語言翻譯）
  describe: (key) => (stopping.has(key) ? 'stopping' : building.has(key) ? 'building' : liveProc(key) ? 'starting' : 'stopped'),
  // 「沒有對應路由」頁列出各服務目前狀態：取自狀態快照
  states: async () => Object.fromEntries((await SNAP.get()).services.map((s) => [s.key, s.status])),
  adminUrl: `http://${HOST}:${PORT}`,
  adminViaProxy: adminViaProxyNow,
  adminProxyUrl: () => `https://${RT.host}${HTTPS_PORT === 443 ? '' : ':' + HTTPS_PORT}/devhub/`,
  failure: (key) => startFails.get(key) || null,
});

const ps = { // Proxy 狀態（給 UI）
  enabled: proxyOn(), disabledReason: process.env.DEVHUB_PROXY === 'off' ? '環境變數 DEVHUB_PROXY=off' : RT.host ? null : '使用者設定沒有 proxy.host', host: RT.host, mode: RT.mode, acmeEnv: ACME_ENV, httpsPort: HTTPS_PORT, httpPort: HTTP_PORT,
  https: { listening: false, error: null }, http: { listening: false, error: null },
  cert: null, phase: 'idle', renewing: false, certError: null,
};
/** 額外 listener：port → {server, state:'listening'|'in-use'|'error', error?}。 */
const extraListeners = new Map();
/** 額外網域（proxy.domains）：host → SecureContext（只有 Let's Encrypt 的各自憑證）與 host → {expiresAt}|{error}（狀態用）。 */
const domainCtx = new Map(), domainState = new Map();
let curMain = null; // 目前的主憑證 {cert, notAfter}
/** 主 listener（443/80）一筆：兩個都綁上才算 listening；還沒嘗試綁定（沒有憑證、代理關閉）時不列。 */
function mainListener() {
  const { https: a, http: b } = ps, error = a.error || b.error, inUse = [a, b].find((x) => x.code === 'inUse');
  if (!a.listening && !b.listening && !error) return [];
  return [{ port: `${HTTPS_PORT}/${HTTP_PORT}`, state: a.listening && b.listening ? 'listening' : inUse ? 'in-use' : 'error', ...(error ? { error } : {}), ...(inUse ? { code: 'inUse', holders: inUse.holders } : {}) }];
}
/** 每個網域的憑證：主網域在前，額外網域依設定順序。 */
const certsStatus = () => (ps.host ? [
  { host: ps.host, ...(ps.certError ? { error: ps.certError } : ps.cert ? { expiresAt: ps.cert.notAfter.toISOString() } : {}) },
  ...(RT.domains || []).map((host) => ({ host, ...(domainState.get(host) || {}) })),
] : []);
const proxyStatus = () => ({ ...ps, certs: certsStatus(), listeners: [...mainListener(), ...[...extraListeners].sort(([a], [b]) => a - b).map(([port, l]) => ({ port, state: l.state, ...(l.error ? { error: l.error } : {}), ...(l.code ? { code: l.code, holders: l.holders } : {}) }))], adminViaProxy: adminViaProxyNow(), cert: ps.cert && { notAfter: ps.cert.notAfter.toISOString(), daysLeft: Math.floor((ps.cert.notAfter - Date.now()) / 86_400_000) } });

let httpsServer = null, httpServer = null, renewTimer = null, certBusy = null, lastCustomCert = null, secureCtx = null;

/** 以指定的執行期設定申請／沿用憑證（不動 Proxy 狀態）；force=true 時一定重新申請。 */
async function issueCert(rt, force) {
  if (rt.mode === 'custom') { // 自備憑證：每次重讀檔案，換檔後 12 小時內（或手動續期）熱更新
    const r = loadCustomCert({ certFile: rt.certFile, keyFile: rt.keyFile, host: rt.host });
    const renewed = r.cert !== lastCustomCert;
    lastCustomCert = r.cert;
    return { ...r, renewed };
  }
  if (rt.mode === 'local-ca') {
    const ca = ensureLocalCa(rt.caDir);
    if (ca.created) plog(`已建立本機根 CA：${caCertPath(rt.caDir)}（請依「設定」頁或 devhub ca trust 安裝信任）`);
    return ensureCert({
      dir: certDir(ACME_ENV, rt.certRoot, 'local-ca'), host: rt.host, force,
      isValid: (c) => leafMatchesCa(c, ca.cert, rt.host, rt.domains), // 額外網域增減後舊憑證不涵蓋 → 重簽
      issue: async () => { plog(`以本機 CA 簽發憑證 ${[rt.host, ...rt.domains].join('、')}`); return issueLeaf({ ca, host: rt.host, domains: rt.domains }); },
    });
  }
  validateTls(rt.tls, rt.host);
  const dir = certDir(ACME_ENV, rt.certRoot);
  return ensureCert({
    dir, host: rt.host, force,
    issue: async () => {
      plog(`申請憑證（${ACME_ENV}）${rt.host}`);
      const dns = createDnsProvider({ tls: rt.tls, host: rt.host, files: { cloudflare: rt.cfEnvFile, duckdns: rt.duckdnsEnvFile }, log: plog });
      return issueWithAcme({ host: rt.host, dir, directoryUrl: DIRECTORY[ACME_ENV], dns });
    },
  });
}

/** Let's Encrypt 申請一個額外網域的憑證：與主網域共用 ACME 帳號金鑰（放在主憑證目錄）與 DNS 供應商設定。 */
async function issueDomainCert(rt, host) {
  validateTls(rt.tls, rt.host, process.env, [host]);
  plog(`申請憑證（${ACME_ENV}）${host}`);
  const dns = createDnsProvider({ tls: rt.tls, host, files: { cloudflare: rt.cfEnvFile, duckdns: rt.duckdnsEnvFile }, log: plog });
  return issueWithAcme({ host, dir: certDir(ACME_ENV, rt.certRoot), directoryUrl: DIRECTORY[ACME_ENV], dns });
}

/** Let's Encrypt 的額外網域依序申請／沿用，各自放在 certDir/<網域>/。 */
const issueDomains = (rt, domains) => ensureDomainCerts({ root: certDir(ACME_ENV, rt.certRoot), domains, issue: (d) => issueDomainCert(rt, d) });

/**
 * 依設定更新額外網域的憑證與狀態（依序執行，不與自己重疊）。一個網域失敗只記在它自己的狀態。
 * - letsencrypt：每個網域一張；issue=false 時只讀既有檔案，沒有的沿用先前的錯誤（套用後不重複申請剛失敗的網域）
 * - local-ca：伺服器憑證已涵蓋全部網域，到期日同主憑證
 * - custom：主憑證沒涵蓋的網域標示「憑證未涵蓋」
 */
let domainOps = Promise.resolve();
/** 額外網域憑證的已知錯誤：error 文字給 CLI 與 Log，code 給介面依語系顯示。 */
const CERT_ERR = { uncovered: '憑證未涵蓋', notIssued: '尚未申請憑證（執行續期會再申請）' };
function refreshDomains(rt, main, issue = true) {
  domainOps = domainOps.then(() => doRefreshDomains(rt, main, issue)).catch((e) => plog(`ERR 額外網域憑證：${e.message}`));
  return domainOps;
}
async function doRefreshDomains(rt, main, issue) {
  const ds = rt.domains || [];
  let results;
  if (rt.mode === 'letsencrypt') {
    const fail = async (d) => { throw new Error(domainState.get(d)?.error || CERT_ERR.notIssued); };
    results = await ensureDomainCerts({ root: certDir(ACME_ENV, rt.certRoot), domains: ds, issue: issue ? (d) => issueDomainCert(rt, d) : fail });
  } else {
    const miss = rt.mode === 'custom' && main ? uncoveredHosts(main.cert, ds) : [];
    results = ds.map((host) => (miss.includes(host) ? { host, error: CERT_ERR.uncovered } : { host, notAfter: main?.notAfter }));
  }
  domainCtx.clear(); domainState.clear();
  for (const r of results) {
    if (r.error || !r.notAfter) { const code = Object.keys(CERT_ERR).find((k) => CERT_ERR[k] === r.error); domainState.set(r.host, { error: r.error || '沒有憑證', ...(code ? { code } : {}) }); plog(`ERR 憑證 ${r.host}：${r.error || '沒有憑證'}`); continue; }
    if (r.key) domainCtx.set(r.host, tls.createSecureContext({ key: r.key, cert: r.cert }));
    domainState.set(r.host, { expiresAt: r.notAfter.toISOString() });
  }
}

/** 所有 listener 共用：servername 是額外網域且有自己的憑證就用它，其餘用主憑證。 */
const SNI = sniCallback((name) => domainCtx.get(name));
const frontOpts = (ctx) => ({ ...ctx, SNICallback: SNI });

/** 申請／沿用目前設定的憑證，並更新 Proxy 狀態。Token 只在此刻讀取，不進 log。 */
function obtainCert(force) {
  certBusy ??= (async () => {
    ps.renewing = true; ps.certError = null;
    try {
      const r = await issueCert(RT, force);
      ps.cert = { notAfter: r.notAfter }; curMain = { cert: r.cert, notAfter: r.notAfter };
      plog(r.renewed ? `憑證已更新，到期 ${r.notAfter.toISOString()}` : `沿用既有憑證，到期 ${r.notAfter.toISOString()}`);
      return r;
    } catch (e) {
      ps.certError = e.message; plog(`ERR 憑證：${e.message}`);
      throw e;
    } finally { ps.renewing = false; }
  })().finally(() => { certBusy = null; });
  return certBusy;
}

/** 綁定失敗時盡量說明是誰占用（例如其他反向代理、Windows 的 HTTP.sys／IIS 還在跑），並附上解法。 */
async function bindError(port, e) {
  let holders = [];
  if (e.code === 'EADDRINUSE') {
    try { holders = await Promise.all((await listenerPids(port)).map(async (pid) => `${(await plat.processName(pid)).split('/').pop()}(pid ${pid})`)); } catch { /* 查不到就不指名 */ }
  }
  // error 文字給 CLI 與 Log；code／holders 給介面依語系顯示
  return { error: plat.bindError(port, e, holders), ...(e.code === 'EADDRINUSE' ? { code: 'inUse', holders } : {}) };
}

// macOS 只允許一般使用者綁定「全部介面」的低號 port（綁 127.0.0.1:443 會 EACCES），所以不指定位址（plat.bindHost 回傳 undefined）；
// 改在連線層擋掉所有非本機來源，避免開發中的服務暴露到區網。Windows 可直接綁 127.0.0.1，同時避免防火牆提示。
const isLoopback = (a) => ['127.0.0.1', '::1'].includes(cleanIp(a));
const listen = (server, port, host = plat.bindHost()) => new Promise((resolve, reject) => {
  server.on('connection', (sock) => { if (!isLoopback(sock.remoteAddress)) sock.destroy(); });
  server.once('error', reject);
  server.listen(port, host, () => { server.off('error', reject); resolve(); });
});
const closeServer = (s) => new Promise((r) => { if (!s) return r(); s.close(() => r()); s.closeAllConnections?.(); });

/** 開一個額外 listener：一律綁 127.0.0.1，把 [::1] 的同號 port 留給後端；失敗只記在它自己的狀態。 */
async function openListener(port) {
  const server = createFront(frontOpts(secureCtx), { onRequest: (req, res) => proxy.onRequest(req, res, port), onUpgrade: (req, sock, head) => proxy.onUpgrade(req, sock, head, port) });
  server.on('tlsClientError', () => {});
  const l = { server, state: 'listening' };
  extraListeners.set(port, l);
  try { await listen(server, port, '127.0.0.1'); plog(`監聽 127.0.0.1:${port}（額外 listener）`); }
  catch (e) { Object.assign(l, { server: null, state: e.code === 'EADDRINUSE' ? 'in-use' : 'error', ...(await bindError(port, e)) }); plog(`ERR ${l.error}`); }
}

/**
 * 依設定同步額外 listener：不再需要的關掉，新出現的打開；rebind=true 時全部重綁（例如占用解除後）。
 * 代理沒在跑（沒有憑證）時只關不開。依序執行，連續儲存設定不會重複開同一個 port。
 */
let listenerOps = Promise.resolve();
function syncListeners(rebind = false) {
  listenerOps = listenerOps.then(() => doSyncListeners(rebind)).catch((e) => plog(`ERR 額外 listener：${e.message}`)); // 一次失敗不卡住之後的同步
  return listenerOps;
}
async function doSyncListeners(rebind) {
  let want = new Set();
  try { want = new Set(buildTable(loadConfig()).services.map((s) => s.listen).filter((p) => p !== null)); } catch (e) { plog(`ERR 額外 listener：讀設定失敗 ${e.message}`); return; }
  if (!secureCtx) want.clear();
  for (const [port, l] of [...extraListeners]) {
    if (want.has(port) && !rebind) continue;
    extraListeners.delete(port);
    await closeServer(l.server);
    if (!want.has(port)) plog(`關閉 127.0.0.1:${port}（額外 listener）`);
  }
  for (const port of want) if (!extraListeners.has(port)) await openListener(port);
}

const usesSharedPort = (svc) => isRouteKind(svc) && svc.upstreamHost === '::1' && [HTTPS_PORT, HTTP_PORT].includes(svc.port);
const sharesMainPort = (services, port) => Object.values(services).some((svc) => usesSharedPort(svc) && svc.port === port);

let proxyBinding = Promise.resolve();
function startProxy() {
  const binding = proxyBinding.then(bindProxy);
  proxyBinding = binding.catch(() => {});
  return binding;
}

async function bindProxy() {
  if (!proxyOn()) { ps.phase = 'disabled'; return; }
  ps.phase = 'starting';
  await closeServer(httpsServer); await closeServer(httpServer);
  secureCtx = null; await syncListeners();
  httpsServer = httpServer = null; ps.https = { listening: false, error: null }; ps.http = { listening: false, error: null };
  let services = {};
  try { const cfg = loadConfig(); services = cfg.services; RT = { ...RT, domains: resolveRuntime(cfg, process.env).domains }; } catch { /* 設定檔壞掉：沿用先前的額外網域 */ }
  let c;
  try { c = await obtainCert(false); } catch (e) { ps.phase = 'error'; return; }
  secureCtx = { key: c.key, cert: c.cert };

  // ALPN：瀏覽器端 HTTP/2，WebSocket upgrade 走 HTTP/1.1；後端維持 HTTP/1.1
  httpsServer = createFront(frontOpts(secureCtx), {
    onRequest: (req, res) => {
      if (/^\/devhub(\/|\?|$)/i.test(req.url) && !onExtraDomain(req)) return admin(req, res, true); // /devhub 保留給管理介面（額外網域不提供）
      proxy.onRequest(req, res);
    },
    onUpgrade: proxy.onUpgrade,
  });
  httpsServer.on('tlsClientError', () => {}); // 瀏覽器拒絕憑證等雜訊不記錄
  httpServer = http.createServer((req, res) => {
    res.writeHead(301, { Location: httpsRedirectLocation(req.headers.host, req.url, HTTPS_PORT, RT.host) });
    res.end();
  });
  // 共用連接埠時，主 listener 只占 IPv4，讓上游在相同 port 監聽 [::1]。
  for (const [name, server, port] of [['https', httpsServer, HTTPS_PORT], ['http', httpServer, HTTP_PORT]]) {
    try { await listen(server, port, sharesMainPort(services, port) ? plat.bindHost() ?? '0.0.0.0' : undefined); ps[name] = { listening: true, error: null }; plog(`監聽 :${port}（${name}，僅接受本機連線）`); }
    catch (e) { ps[name] = { listening: false, ...(await bindError(port, e)) }; plog(`ERR ${ps[name].error}`); }
  }
  await syncListeners(true);
  const doms = refreshDomains(RT, curMain);
  if (RT.mode !== 'letsencrypt') await doms; // 本機 CA／自備憑證只是讀檔；Let's Encrypt 可能要等 DNS 傳播，在背景進行，不擋代理啟動
  ps.phase = ps.https.listening && ps.http.listening ? 'running' : 'error';
  clearInterval(renewTimer);
  // 每 12 小時檢查；到期前 30 天自動續期並熱更新，不需重啟
  renewTimer = setInterval(() => renewCert(false).catch(() => {}), RENEW_CHECK_MS);
  renewTimer.unref();
}

/** 請求主機是額外網域（proxy.domains）。設定檔壞掉時視為主網域：管理介面仍要能開來修設定。 */
function onExtraDomain(req) {
  try { return !onMain(buildTable(loadConfig()), req.headers.host || '', null); } catch { return false; }
}

/** 熱更新主 listener 與所有額外 listener 的憑證。 */
function setSecure(ctx) {
  secureCtx = ctx;
  httpsServer?.setSecureContext(ctx);
  for (const l of extraListeners.values()) l.server?.setSecureContext(ctx);
}

/** 續期並熱更新憑證；force=手動續期。 */
async function renewCert(force) {
  const r = await obtainCert(force);
  if (r.renewed) setSecure({ key: r.key, cert: r.cert });
  await refreshDomains(RT, curMain); // 額外網域逐一檢查續期；先前失敗的網域在此重試（不強制重新申請未到期的）
  return r;
}

// ---------- 代理與憑證設定面板 ----------
let tlsBusy = false;
const asHttp = (e) => (e instanceof PanelError ? new HttpError(e.status, e.message, e.extra) : e instanceof HttpError ? e : new HttpError(502, e.message));
const LOCK_ENVS = { cfEnvFile: 'DEVHUB_CF_ENV', duckdnsEnvFile: 'DEVHUB_DUCKDNS_ENV', certDir: 'DEVHUB_CERT_ROOT', dnsProvider: 'DEVHUB_DNS_PROVIDER' };

/** 本機 CA 資訊（只有路徑、到期、指紋與信任指引，絕不含私鑰）。 */
function caStatus() {
  let i;
  try { i = caInfo(RT.caDir); } catch (e) { return { dir: RT.caDir, exists: false, error: `無法讀取根 CA：${e.code || e.message}`, mode: RT.mode, guide: null }; }
  return { ...i, mode: RT.mode, guide: i.exists ? trustGuide(i.file) : null };
}

/** 面板讀取：目前設定與 token 狀態（只有「已設定／未設定」與路徑，絕不含 token 內容）。 */
function tlsInfo() {
  const raw = readRawConfig();
  const settings = currentSettings(raw);
  return {
    settings,
    tokenGuide: tokenGuide({ provider: settings.dnsProvider, host: settings.host }),
    tokens: { cloudflare: tokenStatus('cloudflare', RT.cfEnvFile), duckdns: tokenStatus('duckdns', RT.duckdnsEnvFile) },
    defaults: defaultPaths(),
    resolved: { cfEnvFile: RT.cfEnvFile, duckdnsEnvFile: RT.duckdnsEnvFile, certDir: RT.certRoot, certFile: RT.mode === 'custom' ? RT.certFile : '', keyFile: RT.mode === 'custom' ? RT.keyFile : '' }, // 實際使用中的絕對路徑（顯示值可能是 ~/ 寫法）
    envLocked: Object.fromEntries(Object.entries(LOCK_ENVS).filter(([, v]) => process.env[v]).map(([k, v]) => [k, v])),
    acmeEnv: ACME_ENV, ca: caStatus(), busy: tlsBusy || !!certBusy, autoStart: autoStartOf(raw), restoreOnBoot: restoreOnBootOf(raw), adminViaProxy: adminViaProxyOf(raw), requireToken: requireTokenOf(raw), tokenFile: requireTokenOf(raw) ? TOKEN_FILE : null,
  };
}

let pickBusy = false;
// 設定面板的路徑欄位：選取模式與驗證（與設定儲存時相同）；標題只用來辨識是哪個欄位
const PICK_TARGETS = { cfEnvFile: ['file', checkEnvFilePath, 'Cloudflare env'], duckdnsEnvFile: ['file', checkEnvFilePath, 'DuckDNS env'], certFile: ['file', checkHomePath, 'Certificate'], keyFile: ['file', checkHomePath, 'Private key'], certDir: ['dir', checkHomePath, 'Certificate folder'] };
/** 介面的「選取…」：在伺服器所在的本機開原生選檔／選資料夾對話框，只回傳路徑（不讀檔案內容），且路徑須通過與設定相同的驗證。 */
async function pickEnvFile(body) {
  if (!Object.hasOwn(PICK_TARGETS, body.target)) throw new HttpError(400, `target 必須是 ${Object.keys(PICK_TARGETS).join('、')} 其中之一`);
  if (pickBusy) throw new HttpError(409, '選檔對話框已開啟，請先在執行 devhub 的那台電腦上完成或取消');
  const [mode, check, title] = PICK_TARGETS[body.target];
  pickBusy = true;
  try {
    const start = expandHome(typeof body.current === 'string' && body.current.trim() ? body.current.trim() : ({ ...RT, certDir: RT.certRoot })[body.target] || os.homedir());
    const dialog = mode === 'dir' ? pickFolder({ start, title }) : pickFile({ start, title });
    const picked = await dialog.catch((e) => { throw e instanceof DialogUnavailable ? new HttpError(501, `這台電腦無法開啟選檔對話框，請手動輸入路徑（${e.message}）`, { code: 'pickUnavailable', params: { reason: e.message } }) : new HttpError(502, e.message); });
    if (!picked) return { cancelled: true };
    try { return { path: check(picked) }; } catch (e) { throw asHttp(e); }
  } finally { pickBusy = false; }
}

/**
 * 服務編輯器路徑欄位的「選取…」：起始於專案（repo）目前選定的 worktree（沒給就用主 checkout）根目錄，
 * 開原生選檔／選資料夾對話框，只回傳路徑；選到專案外拒絕。給 base（服務 cwd）時依欄位語意轉成相對 cwd。
 */
async function pickProjectPath(body) {
  const { repo, worktree, mode, current, base } = body;
  if (!['file', 'dir'].includes(mode)) throw new HttpError(400, 'mode 必須是 file 或 dir');
  const absolute = body.absolute === true; // 沒有專案可依據的欄位（例如沒選專案的 compose 檔）：回傳絕對路徑
  if (!absolute && (typeof repo !== 'string' || !repo)) throw new HttpError(400, '請先選擇專案，才能從專案目錄選取路徑', { code: 'pickNoRepo' });
  const wt = absolute ? { path: null } : worktree ? await resolveWorktree(repo, worktree) : (await loadWorktrees())[repo]?.find((w) => w.isMain);
  if (!wt) throw new HttpError(400, `找不到專案 ${repo} 的 worktree，無法選取`, { code: 'pickNoRoot', params: { repo } });
  if (pickBusy) throw new HttpError(409, '選檔對話框已開啟，請先在執行 devhub 的那台電腦上完成或取消');
  pickBusy = true;
  try {
    return { ...(await pickInRoot({ root: wt.path, mode, current: typeof current === 'string' ? current : '', base: typeof base === 'string' ? base : '' })), root: wt.path };
  } catch (e) {
    if (e instanceof OutsideRoot) throw new HttpError(400, `選到的路徑不在專案目錄內：${e.message}（專案根目錄 ${wt.path}）。請選專案目錄底下的項目`, { code: 'pickOutside', params: { path: e.message, root: wt.path } });
    if (e instanceof DialogUnavailable) throw new HttpError(501, `這台電腦無法開啟選檔對話框，請手動輸入路徑（${e.message}）`, { code: 'pickUnavailable', params: { reason: e.message } });
    throw e instanceof HttpError ? e : new HttpError(502, e.message);
  } finally { pickBusy = false; }
}

/** 介面的路徑連結：只接受固定的名稱，對應到目前生效設定中的 env 檔與憑證目錄；絕不接受任意路徑。 */
async function revealKnown(body) {
  const known = { cfEnvFile: RT.cfEnvFile, duckdnsEnvFile: RT.duckdnsEnvFile, certDir: RT.certRoot, ...(RT.certFile ? { certFile: RT.certFile } : {}), ...(RT.keyFile ? { keyFile: RT.keyFile } : {}) };
  if (!Object.hasOwn(known, body.target)) throw new HttpError(400, `target 必須是 ${Object.keys(known).join('、')} 其中之一`);
  const r = await revealPath(known[body.target]).catch((e) => { throw new HttpError(502, e.message); });
  return { ok: true, ...r };
}

/** 憑證目錄變更時把現有憑證與 ACME 帳號金鑰搬過去，避免下次續期被當成沒有憑證而重新申請。 */
function copyCertFiles(oldRt, newRt) {
  const from = certDir(ACME_ENV, oldRt.certRoot, newRt.mode), to = certDir(ACME_ENV, newRt.certRoot, newRt.mode);
  ensurePrivateDir(to);
  for (const [f, mode] of [[`${oldRt.host}.key`, 0o600], [`${oldRt.host}.crt`, 0o644], ['account.key', 0o600]]) {
    try { fs.writeFileSync(path.join(to, f), fs.readFileSync(path.join(from, f)), { mode }); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}

/** 套用設定：成功才切換執行期設定並熱更新憑證；失敗保留舊設定與舊憑證（回滾見 applyTlsChange）。 */
async function applyTlsSettings(body) {
  if (tlsBusy || certBusy) throw new HttpError(409, '憑證作業進行中，請稍後再試');
  tlsBusy = true;
  try {
    const raw = readRawConfig();
    const oldHost = RT.host;
    const r = await applyTlsChange({
      rt: RT, raw, input: body,
      deps: { issue: issueCert, issueDomains, copyCerts: copyCertFiles, commit: (next) => writeConfig(next) },
    }).catch((e) => { throw asHttp(e); });
    RT = r.rt;
    Object.assign(ps, { host: RT.host, enabled: proxyOn(), disabledReason: process.env.DEVHUB_PROXY === 'off' ? '環境變數 DEVHUB_PROXY=off' : null, certError: null });
    if (r.cert) {
      ps.cert = { notAfter: r.cert.notAfter }; curMain = { cert: r.cert.cert, notAfter: r.cert.notAfter };
      plog(`設定已套用，憑證到期 ${r.cert.notAfter.toISOString()}`);
      if (httpsServer?.listening) setSecure({ key: r.cert.key, cert: r.cert.cert }); else await startProxy();
    } else plog('設定已套用（不需重新申請憑證）');
    for (const d of r.domainCerts) if (d.error) domainState.set(d.host, { error: d.error });
    if (curMain) await refreshDomains(RT, curMain, false); // 剛申請的已寫檔，這裡只載入；失敗的保留錯誤，不在同一次套用重複申請
    const newUrl = RT.host !== oldHost ? `https://${RT.host}${HTTPS_PORT === 443 ? '' : ':' + HTTPS_PORT}/devhub/` : null;
    return { ok: true, reissued: r.reissued, newUrl };
  } finally { tlsBusy = false; }
}

// ---------- SSE：tail 檔案 ----------
/** initial=false 時不送既有內容，只送之後新增的（給 CLI 先以 tail 取得歷史再追蹤）。 */
function sseTail(req, res, file, initial = true) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const send = (text) => text && res.write(`data: ${JSON.stringify(text)}\n\n`);
  let offset = 0;
  const readFrom = (start, end) => {
    const fd = fs.openSync(file, 'r');
    try { const buf = Buffer.alloc(end - start); fs.readSync(fd, buf, 0, buf.length, start); return plat.decode(buf, true); } finally { fs.closeSync(fd); }
  };
  const tick = () => {
    let size;
    try { size = fs.statSync(file).size; } catch { return; }
    if (size < offset) offset = 0; // 檔案被截斷（服務重啟）
    if (size > offset) { send(readFrom(offset, size)); offset = size; }
  };
  try {
    const size = fs.statSync(file).size;
    const start = Math.max(0, size - LOG_TAIL_BYTES);
    if (initial) send(readFrom(start, size));
    offset = size;
  } catch (e) { if (e.code === 'ENOENT') send('（尚無 Log）\n'); else throw e; }
  const timer = setInterval(tick, 500);
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  req.on('close', () => { clearInterval(timer); clearInterval(ping); });
}

/** 把外部指令（podman logs -f 等）的輸出以 SSE 串流給 Log 停靠視窗；連線關閉就結束子程序。 */
function sseCommand(req, res, cmd, args, { cwd } = {}) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const send = (text) => text && res.write(`data: ${JSON.stringify(text)}\n\n`);
  const child = spawn(cmd, args, { cwd, env: composeEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const out of [child.stdout, child.stderr]) {
    const sd = new StringDecoder('utf8'); // POSIX：串流分段可能切在多位元組字元中間
    out.on('data', (b) => send(plat.isWin ? plat.decode(b, true) : sd.write(b)));
  }
  child.once('error', (e) => send(`[devhub] 無法執行 ${cmd}：${e.message}\n`));
  child.once('exit', (code) => send(`[devhub] ${cmd} 已結束 code=${code}（容器停止或 machine 未執行時會結束，重新開啟 Log 即可再接）\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  req.on('close', () => { clearInterval(ping); child.kill(); });
}

/** 有 build 的容器：建置中、最近一次建置失敗、或容器還不存在時，Log 顯示 devhub 的建置輸出而不是引擎的容器 Log。 */
async function showBuildLog(key, svc) {
  if (!svc.build || !fs.existsSync(logFile(key))) return false;
  return building.has(key) || buildFailed.has(key) || !(await ctr.snapshot(true)).entries.some((e) => e.names.includes(svc.container));
}

/** 容器／compose 的 Log：`podman logs -f --tail N` 或 `podman compose logs -f`。 */
async function containerLogs(req, res, key, svc, initial = true) {
  if (await showBuildLog(key, svc)) return sseTail(req, res, logFile(key), initial);
  const cf = svc.kind === 'compose' ? await composeFileOf(key, svc) : {};
  const { cmd, args } = ctr.logCommand(svc, initial ? 200 : 0, cf.file); // CLI --follow 傳 initial=0：只接新輸出
  sseCommand(req, res, cmd, args, { cwd: cf.cwd });
}

// ---------- AI 建議（預設關閉；見 src/server/ai.mjs） ----------
const AI_DETECT_CACHE = new Map();
const aiDetect = () => detectAgents({ cache: AI_DETECT_CACHE });
const AI = createAiService({ detect: aiDetect });
const aiHttp = (e) => (e instanceof AiError ? new HttpError(e.status, e.message, { code: e.code, params: e.params }) : e);
const aiSettings = () => aiSettingsOf(readRawConfig());
/** 預設 agent：啟動 devhub 的 plugin 所屬的 agent（sourceRoot 在 ~/.claude、~/.codex、~/.gemini 底下）；clone 或自訂路徑時取第一個可用的。 */
async function aiDefaults() {
  const agents = await aiDetect(), source = sourceAgent(SOURCE_ROOT);
  const fallback = defaultAgent(source, agents);
  return { agents, source, fallback };
}
async function aiStatus() {
  const raw = readRawConfig(), s = aiSettingsOf(raw), { agents, source, fallback } = await aiDefaults();
  return {
    enabled: s.enabled, agent: s.agent ?? fallback, defaultAgent: fallback, source, consentVersion: CONSENT_VERSION, consentPoints: CONSENT_POINTS,
    agents: agents.map((a) => ({ ...a, consented: !!s.consents[a.id], consentedAt: s.consents[a.id]?.at ?? null })),
    requireToken: requireTokenOf(raw), rate: AI_RATE, history: { turns: AI_HISTORY_TURNS, max: AI_HISTORY_MAX }, timeoutSec: AI_TIMEOUT_MS / 1000, job: AI.status(),
  };
}
/** repo 的某個 worktree（repo 清單中的）；找不到回傳 null。 */
async function knownWorktree(p) {
  for (const force of [false, true]) {
    for (const [repo, list] of Object.entries(await loadWorktrees(force))) { const w = list.find((x) => plat.samePath(x.path, p)); if (w) return { repo, path: w.path }; }
  }
  return null;
}
/**
 * 送給 agent 的內容：遮蔽過的服務與組合（env 值不送）、焦點（服務／組合／代理）、相關專案目錄與自動推敲的候選服務。
 * 工作目錄只會是設定或 worktree 清單裡的專案路徑；沒有就由 ai.mjs 用空的暫存目錄。
 */
async function aiContext(body) {
  const cfg = loadConfig(), c = body.context && typeof body.context === 'object' ? body.context : {};
  const kind = c.kind ?? 'general';
  if (!['general', 'service', 'stack', 'proxy'].includes(kind)) throw new HttpError(400, 'context.kind 必須是 general、service、stack 或 proxy', { code: 'aiBadRequest' });
  const out = { kind, services: Object.fromEntries(Object.entries(cfg.services).map(([k, v]) => [k, redactForAgent(v)])), stacks: cfg.stacks, proxy: { host: RT.host || null, enabled: proxyOn(), domains: Array.isArray(cfg.proxy?.domains) ? cfg.proxy.domains : [] } };
  let dir = null;
  if (kind === 'service') {
    if (typeof c.key !== 'string' || !Object.hasOwn(cfg.services, c.key)) throw new HttpError(404, `找不到服務：${String(c.key).slice(0, 80)}`, { code: 'svcNotFound', params: { key: String(c.key).slice(0, 80) } });
    const svc = cfg.services[c.key];
    out.focus = { service: c.key };
    try { // 目前狀態（失敗原因常在這裡）：只給狀態、健康檢查與佔用者，不送 Log
      const [x] = await serviceStatuses(cfg, loadRoutes(cfg).filter((r) => r.key === c.key));
      if (x) out.observed = { status: x.status, health: x.health ?? null, healthError: x.healthError ? redactText(x.healthError).slice(0, 500) : null, occupant: x.occupant ? { pid: x.occupant.pid, name: x.occupant.name ?? null } : null, engineError: x.engineError ? redactText(x.engineError).slice(0, 500) : null };
    } catch { /* 狀態取不到不影響提問 */ }
    dir = state.selected[c.key] || liveProc(c.key)?.worktree || (svc.repo ? (await loadWorktrees())[svc.repo]?.find((w) => w.isMain)?.path : null) || null;
  }
  if (kind === 'stack') {
    if (typeof c.key !== 'string' || !Object.hasOwn(cfg.stacks, c.key)) throw new HttpError(404, `找不到組合：${String(c.key).slice(0, 80)}`, { code: 'aiBadRequest' });
    out.focus = { stack: c.key };
  }
  if (kind === 'proxy') out.focus = { proxy: true };
  if (c.path !== undefined && c.path !== null && c.path !== '') {
    const w = typeof c.path === 'string' && c.path.length <= 1024 ? await knownWorktree(c.path) : null;
    if (!w) throw new HttpError(400, '專案路徑必須是 repo 清單中的 worktree', { code: 'aiBadPath' });
    dir = w.path; out.project = w;
    const existing = Object.fromEntries(Object.entries(cfg.services).map(([k, s]) => [k, { port: s.port, path: s.path }]));
    try { out.detected = suggestServices(w.path, { repo: w.repo, existing }).candidates.map((x) => ({ key: x.key, confidence: x.confidence, evidence: x.evidence, config: redactForAgent(x.config) })); } catch { /* 推敲失敗不影響提問 */ }
  }
  if (dir) out.projectDir = dir;
  return { context: out, cwd: dir, cfg };
}

// ---------- HTTP ----------
async function readJson(req) {
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > 1e6) throw new HttpError(413, '請求過大'); }
  try { return (req.parsedBody = raw ? JSON.parse(raw) : {}); } catch { throw new HttpError(400, 'JSON 格式錯誤'); } // parsedBody 給稽核紀錄取用
}

/** 服務正由執行中的組合使用，且要換成不同 worktree 時丟 409（內容同組合啟動的衝突）；同 worktree 重啟不算。 */
function guardStackSwitch(cfg, key, wantWt) {
  const p = liveProc(key);
  if (!p || p.worktree === wantWt) return;
  const runningKeys = Object.keys(state.procs).filter((k) => liveProc(k));
  const usedBy = Object.entries(liveStacks(cfg, runningKeys)).filter(([, keys]) => keys.includes(key)).map(([n]) => n);
  if (usedBy.length) throw new HttpError(409, `${key} 正被執行中的組合使用且 worktree 不同`, { conflicts: [{ key, action: 'conflict', usedBy, current: p.worktree, wanted: wantWt }] });
}

/**
 * 管理 API 入口：所有非 GET 的操作結束後寫一筆稽核紀錄（描述見 describeOp）。
 * 組合／專案啟動是背景流程，launch 會把 op.deferred 設為 true 並在流程結束時呼叫 op.finish。
 */
async function api(req, res, url) {
  let route;
  try { route = url.pathname.split('/').map(decodeURIComponent).slice(2, 5); } catch { throw new HttpError(400, '路徑編碼無效'); }
  const session = String(req.headers['x-devhub-session'] ?? '').trim();
  const op = { req, actor: parseActor(req.headers['x-devhub-actor']), session: /^[\w.:@-]{1,64}$/.test(session) ? session : null, origin: parseOrigin(req.headers['x-devhub-origin']), t0: Date.now(), deferred: false, services: null, worktree: null };
  const client = String(req.headers['x-devhub-client'] ?? '');
  op.finish = (ok, error) => {
    if (req.method !== 'GET') { LISTENERS.invalidate(); SNAP.invalidate(); } // 操作完成立即重算快照（組合啟動的 finish 在流程結束時才呼叫）
    const change = ok && describeChange(req.method, route, req.parsedBody || {}); // 在 SNAP.invalidate 之後：看到事件的讀取一定拿得到新資料
    if (change) {
      const tab = /^[\w-]{1,40}$/.test(client) ? client : undefined;
      CHANGES.emit({ ...change, target: op.target ?? change.target, fields: op.changed, source: sourceOf(op.actor, tab), actor: op.actor, client: tab });
    }
    try {
      const d = describeOp(req.method, route, req.parsedBody || {});
      if (!d) return;
      AUDIT.append({ ts: new Date().toISOString(), actor: op.actor, source: op.actor === 'ui' ? 'ui' : 'cli', action: d.action, target: d.target, worktree: op.worktree || d.worktree, services: op.services || d.services, params: op.params ? { ...d.params, ...op.params } : d.params, result: ok ? 'ok' : 'fail', error: ok ? undefined : String(error).slice(0, 300), ms: Date.now() - op.t0 });
    } catch (e) { console.error('寫入稽核紀錄失敗：', e.message); } // 稽核失敗不影響操作本身
  };
  if (op.origin) await noteOrigin(op.origin); // agent 呼叫：登記它所在的 repo（第一次才跑 git），清單不必手填
  if (req.method !== 'GET') SNAP.invalidate(); // 操作開始即標記快照過期：之後的讀取會等到操作後的新計算
  try { await apiRoutes(req, res, url, op); if (!op.deferred) op.finish(true); }
  catch (e) { op.finish(false, e.message); throw e; }
}

/** 讀 Log 檔尾端（最多 4MB）並依 tail／since 查詢參數取行；檔案不存在回空。 */
function tailLines(file, q) {
  const tail = Number(q.get('tail') ?? 50), since = q.get('since');
  if (!Number.isInteger(tail) || tail < 0) throw new HttpError(400, 'tail 必須是非負整數');
  if (since && Number.isNaN(Date.parse(since))) throw new HttpError(400, 'since 必須是 ISO 時間');
  let text = '', mtimeMs = 0;
  try {
    const st = fs.statSync(file), start = Math.max(0, st.size - 4 * 1024 * 1024), fd = fs.openSync(file, 'r');
    try { const buf = Buffer.alloc(st.size - start); fs.readSync(fd, buf, 0, buf.length, start); text = plat.decode(buf, true); } finally { fs.closeSync(fd); }
    mtimeMs = st.mtimeMs;
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return selectLogLines(text, { tail, since: since ? Date.parse(since) : null, mtimeMs });
}

/** 介面觸發的重啟進行中（成功後伺服器會被停止；RESTART_LOCK_MS 後仍在執行代表重啟沒成功，解除鎖定）。 */
let restartingServer = false;
/** 最近一次介面重啟的失敗原因（重啟程序結束或逾時，伺服器卻還在）；GET /api/server 回報給介面顯示，下一次重啟開始時清掉。 */
let restartFailure = null;
const RESTART_LOCK_MS = 2 * 60_000;
const RESTART_POLL_MS = 1000;
/** 重啟失敗：解除防重入鎖、寫 server.log 與稽核紀錄、留下原因給介面。 */
function failRestart(reason, logFile, audit = true) {
  restartingServer = false;
  restartFailure = { error: reason, at: new Date().toISOString() };
  try { fs.appendFileSync(logFile, `${restartFailure.at} 重啟 devhub 伺服器失敗：${reason}\n`); } catch { /* 寫不了 log 不影響回報 */ }
  if (audit) AUDIT.append({ ts: restartFailure.at, actor: 'ui', source: 'ui', action: 'server.restart', target: 'devhub', params: {}, result: 'fail', error: reason.slice(0, 300), ms: 0 });
}
/** 盯著重啟程序：它先結束（或逾時）而我們還活著，代表重啟沒成功；成功時我們會被它停掉，不會走到這裡。 */
function watchRestart({ pid, logOffset }, logFile, alive = plat.pidAlive) {
  const t0 = Date.now();
  const timer = setInterval(() => {
    if (!restartingServer) return clearInterval(timer);
    if (alive(pid)) { if (Date.now() - t0 >= RESTART_LOCK_MS) { clearInterval(timer); failRestart(`重啟程序在 ${RESTART_LOCK_MS / 1000} 秒內沒有完成（pid ${pid} 仍在執行）；${restartFailureReason(logFile, logOffset)}`, logFile); } return; }
    clearInterval(timer);
    setTimeout(() => { if (restartingServer) failRestart(restartFailureReason(logFile, logOffset), logFile); }, 500).unref(); // 給剛結束的程序一點時間把輸出寫進 log
  }, RESTART_POLL_MS);
  timer.unref();
}
async function apiRoutes(req, res, url, op) {
  const actor = op.actor;
  const [, , a, b, c] = url.pathname.split('/').map(decodeURIComponent); // /api/<a>/<b>/<c>（api() 已確認編碼有效）
  const json = (obj, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const post = req.method === 'POST';
  const knownKey = (k) => { if (!Object.hasOwn(loadConfig().services, k)) throw new HttpError(404, `找不到服務：${k}`, { code: 'svcNotFound', params: { key: k } }); return k; };
  const knownService = (k) => { if (!loadRoutes(loadConfig()).some((r) => r.key === k)) throw new HttpError(404, `未知服務：${k}`, { code: 'svcUnknown', params: { key: k } }); return k; };
  const serviceOperation = a === 'services' && b && c && (post || c === 'env' || c === 'restart-at');
  if (serviceOperation && isRouteKind(loadConfig().services[b])) throw new HttpError(400, '只轉送的路由沒有程序可操作');

  if (req.method === 'GET' && a === 'audit') {
    const q = url.searchParams, limit = Number(q.get('limit') ?? 100);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, 'limit 必須是 1–1000 的整數');
    if (q.get('since') && Number.isNaN(Date.parse(q.get('since')))) throw new HttpError(400, 'since 必須是 ISO 時間');
    return json({ entries: AUDIT.query({ limit, actor: q.get('actor') || undefined, target: q.get('target') || undefined, since: q.get('since') || undefined }) });
  }
  // devhub 本身：CLI 的 server 指令靠它辨識執行中的實例（pid、root、version）與讀寫 autoStart
  if (req.method === 'GET' && a === 'server' && !b) return json({ devhub: true, pid: process.pid, root: ROOT, sourceRoot: process.env.DEVHUB_SOURCE_ROOT || ROOT, runtimeRoot: ROOT, version: VERSION, coreVersion: RELEASE.coreVersion, coreHash: RELEASE.coreHash, assetVersion: ASSETS.current().version, apiVersion: API_VERSION, minCliApi: MIN_CLI_API, configSchema: CONFIG_SCHEMA, stateSchema: STATE_SCHEMA, startedAt: STARTED_AT, autoStart: autoStartOf(loadConfig()), requireToken: requireTokenOf(loadConfig()), adminViaProxy: adminViaProxyOf(loadConfig()), restoreOnBoot: restoreOnBootOf(loadConfig()), restart: restartingServer ? { state: 'restarting' } : restartFailure ? { state: 'failed', ...restartFailure } : null });
  if (req.method === 'GET' && a === 'repos' && !b) return json(await repoList(op.origin));
  if (post && a === 'repos' && !b) { const r = await addRepo(await readJson(req)); op.target = r.name; return json(r, 201); } // CLI 只給路徑，名稱以結果為準
  if (req.method === 'DELETE' && a === 'repos' && b && !c) return json(await removeRepo(b));
  if (req.method === 'GET' && a === 'update' && !b) return json(UPDATES.status(url.searchParams.get('lang') === 'en' ? 'en' : 'zh'));
  if (post && a === 'update' && b === 'check') return json(await UPDATES.check(url.searchParams.get('lang') === 'en' ? 'en' : 'zh'));
  if (req.method === 'GET' && a === 'plugins' && !b) return json(PLUGINS.status());
  if (post && a === 'plugins' && (b === 'install' || b === 'update')) { // 代為執行各 agent 的官方安裝／更新指令：背景進行，進度由 GET /api/plugins 的 job 讀取；結束時才寫稽核
    const body = await readJson(req), install = b === 'install';
    const pick = () => { const st = PLUGINS.status(); return (install ? st.missing.filter((x) => x.canInstall) : st.agents.filter((x) => x.behind && x.canUpdate)).map((x) => x.id); };
    const agents = body.all === true ? pick() : body.agents;
    if (body.all === true && !agents.length) throw install ? new HttpError(400, '沒有可安裝的 plugin（偵測到的 agent 都已安裝，或缺少安裝用的指令）', { code: 'pluginNothingToInstall' }) : new HttpError(400, '沒有需要更新的 plugin（都已是最新，或缺少更新用的指令）', { code: 'pluginNothing' });
    let job;
    try { job = PLUGINS.start(agents, { action: b, onDone: pluginAudit(op) }); } catch (e) { throw pluginHttp(e); }
    op.deferred = true;
    return json({ ok: true, job }, 202);
  }
  if (post && a === 'plugins' && b === 'approve') { // 使用者看過 Orca 列出的權限後按下核准
    const body = await readJson(req);
    // 擋 CLI／MCP（一定帶 X-Devhub-Actor，不論值是什麼）與不是瀏覽器發出的請求。本機程序可以偽造這些標頭，這不是安全邊界（見 docs/agents.md）
    if ('x-devhub-actor' in req.headers || req.headers['sec-fetch-site'] !== 'same-origin') throw new HttpError(403, '權限只能由使用者在管理介面按下核准', { code: 'pluginApproveUiOnly' });
    let job;
    try { job = PLUGINS.approve(body.jobId, { onDone: pluginAudit(op) }); } catch (e) { throw pluginHttp(e); }
    op.deferred = true;
    return json({ ok: true, job }, 202);
  }
  if (req.method === 'GET' && a === 'ai' && !b) return json(await aiStatus());
  if (post && a === 'ai' && b === 'settings') { // 開關、選 agent、授權與撤銷；啟用或切換到未授權的 agent 必須同時帶 consent:true
    const body = await readJson(req), { fallback } = await aiDefaults();
    let next;
    try { next = updateAiSettings(aiSettings(), body, { fallback }); } catch (e) { throw aiHttp(e); }
    writeConfig(withServerSetting(readRawConfig(), 'ai', aiSettingsRaw(next)));
    return json({ ok: true, ...(await aiStatus()) });
  }
  if (post && a === 'ai' && b === 'ask') { // 背景執行，進度與結果由 GET /api/ai 的 job 讀取；未啟用、未授權、未確認一律拒絕
    const body = await readJson(req);
    if (body.confirm !== true) throw new HttpError(400, '送出前需要確認（confirm: true）：問題與遮蔽後的設定會送到所選的 agent', { code: 'aiNeedConfirm' });
    const { fallback } = await aiDefaults();
    let agent;
    try { agent = aiGate(aiSettings(), body.agent, fallback); } catch (e) { throw aiHttp(e); }
    const { context, cwd, cfg } = await aiContext(body);
    const lang = typeof body.lang === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(body.lang) ? body.lang : 'zh-TW';
    let job;
    try { job = await AI.ask({ agent, question: body.question, history: body.history, context, cwd, lang, cfg, onDone: (j) => { op.params = { agent: j.agent, result: j.ok ? 'ok' : j.code }; op.finish(j.ok, j.ok ? undefined : j.error); } }); } catch (e) { throw aiHttp(e); }
    op.deferred = true;
    return json({ ok: true, job }, 202);
  }
  if (post && a === 'ai' && b === 'cancel') { await readJson(req); return json({ ok: true, cancelled: AI.cancel() }); }
  if (post && a === 'server' && b === 'restart') { // 介面的「立即重啟 devhub 伺服器」：另啟程序執行 devhub server restart，只重啟 devhub 本身，受管服務不受影響
    await readJson(req);
    if (restartingServer) throw new HttpError(409, 'devhub 伺服器正在重啟中');
    const sp = serverPaths(process.env);
    if (readServerInfo(sp.file)?.pid !== process.pid) throw new HttpError(409, '這個 devhub 不是由 devhub server 指令啟動的，無法從介面重啟；請自行停止它，再執行 devhub server start');
    const root = ASSETS.current().installed?.root ?? SOURCE_ROOT;
    let r;
    restartingServer = true; // 防重入：兩個重啟程序同時跑，後者會把剛啟動的新伺服器又停掉
    restartFailure = null;
    try { r = await launchRestart({ root, paths: sp, port: PORT }); } catch (e) { failRestart(`無法啟動重啟程序：${e.message}`, sp.log, false); // 這次 POST 本身會被記成失敗，不重複寫稽核
       throw new HttpError(500, `無法啟動重啟程序：${e.message}`); }
    watchRestart(r, sp.log);
    return json({ ok: true, restarting: true, pid: r.pid, root: r.root, from: VERSION }, 202);
  }
  if (post && a === 'server' && b === 'autostart') {
    const { enabled } = await readJson(req);
    if (typeof enabled !== 'boolean') throw new HttpError(400, 'enabled 必須是 true 或 false');
    writeConfig(withAutoStart(readRawConfig(), enabled));
    return json({ ok: true, autoStart: enabled });
  }
  if (post && a === 'server' && b === 'settings') { // adminViaProxy、restoreOnBoot；requireToken 不開放給 API（啟用後 UI 會立刻被鎖在外面，只能用 CLI）
    const body = await readJson(req);
    const given = ['adminViaProxy', 'restoreOnBoot'].filter((k) => body[k] !== undefined);
    if (!given.length || given.some((k) => typeof body[k] !== 'boolean')) throw new HttpError(400, 'adminViaProxy、restoreOnBoot 必須是 true 或 false');
    writeConfig(given.reduce((raw, k) => withServerSetting(raw, k, body[k]), readRawConfig()));
    return json({ ok: true, ...Object.fromEntries(given.map((k) => [k, body[k]])) });
  }
  if (req.method === 'GET' && a === 'locks' && !b) { const groups = await loadWorktrees(true); return json({ locks: listLocks(groups).map(publicLock), pathRefs: pathRefs(loadConfig(), groups, true) }); }
  if (post && a === 'locks' && !b) { const r = await lockWorktree(await readJson(req), op); refsCache.at = 0; return json(r, 201); }
  if (post && a === 'locks' && b === 'release' && !c) { const r = await unlockWorktree(await readJson(req), op); refsCache.at = 0; return json(r); }
  if (req.method === 'GET' && a === 'claims') { sweepClaims(); return json({ claims: CLAIMS.list().map(publicClaim) }); }
  if (post && a === 'claims' && !b) {
    const body = await readJson(req);
    const services = body.services;
    if (!Array.isArray(services) || !services.length || !services.every((k) => typeof k === 'string')) throw new HttpError(400, 'services 必須是服務 key 的清單');
    op.services = services; op.worktree = body.worktree;
    if (!/^(agent|mcp)(:|$)/.test(op.actor)) throw new HttpError(400, '只有 agent 能保留服務（介面請直接操作）');
    if (!op.session) throw new HttpError(400, '保留需要 X-Devhub-Session（CLI 會自動帶）');
    if (typeof body.worktree !== 'string') throw new HttpError(400, 'worktree 必須是路徑');
    let reason; // 必填；先驗證，被他人保留時也不會吞掉格式錯誤
    try { reason = requireReason(body.reason); } catch (e) { throw claimHttp(e); }
    const cfg = loadConfig();
    for (const k of services) { knownService(k); await resolveWorktree(cfg.services[k].repo, body.worktree); }
    sweepClaims();
    const held = services.map((k) => CLAIMS.get(k)).filter((c) => c && c.session !== op.session);
    if (held.length) throw new HttpError(409, held.map(describeClaim).join('；'), { claimBlocked: true, claims: held.map(publicClaim) });
    const ttlMs = body.ttlSec === undefined ? CLAIM_DEFAULT_TTL_MS : Number(body.ttlSec) * 1000;
    try { return json({ claims: services.map((k) => publicClaim(CLAIMS.claim({ service: k, worktree: body.worktree, actor: op.actor, session: op.session, origin: op.origin, reason, ttlMs }))) }, 201); } catch (e) { throw claimHttp(e); }
  }
  if (post && a === 'claims' && b && (c === 'renew' || c === 'release')) {
    const body = await readJson(req);
    knownService(b);
    sweepClaims();
    try {
      if (c === 'renew') return json({ claim: publicClaim(CLAIMS.renew({ service: b, session: op.session, reason: body.reason, ttlMs: body.ttlSec === undefined ? CLAIM_DEFAULT_TTL_MS : Number(body.ttlSec) * 1000 })) });
      // 介面的人工解除可解除他人的；CLI 要明確帶 override（並由稽核紀錄標出被解除的持有者）
      const override = body.override === true && op.actor !== 'ui';
      const r = CLAIMS.release({ service: b, session: op.session, force: op.actor === 'ui' || override });
      op.worktree = r?.worktree;
      if (override && r && r.session !== op.session) op.params = { override: true, heldBy: r.actor };
      return json({ ok: true, released: !!r });
    } catch (e) { throw claimHttp(e); }
  }
  if (req.method === 'GET' && a === 'state') {
    if (CHANGES.checkFile()) { LISTENERS.invalidate(); SNAP.invalidate(); } // 直接改設定檔：這次回應就帶新資料
    const changes = CHANGES.snapshot(); // 先取清單再等快照：清單裡的事件，快照一定已反映
    const st = await fullState(url.searchParams.get('refresh') === '1');
    const reveal = url.searchParams.get('reveal') === '1';
    const cfg = url.searchParams.get('expandEnv') === '1' ? loadConfig() : null;
    const services = st.services.map((s) => {
      const conf = reveal ? s.conf : maskServiceConf(s.conf);
      if (!cfg) return { ...s, conf };
      try {
        const { vars, expanded } = resolveServiceEnv(s.conf?.env, cfg);
        const values = Object.fromEntries(expanded.map((key) => [key, vars[key]]));
        return { ...s, conf, expandedEnv: reveal ? values : maskEnv(values) };
      } catch (e) {
        return { ...s, conf, envExpansionError: reveal ? e.message : '環境變數的服務網址無法展開' };
      }
    });
    return json({ ...st, ...(reveal ? {} : { assets: ASSETS.current().hash, changes }), services });
  }
  if (req.method === 'GET' && a === 'logs' && b && c === 'text') { // CLI：純文字取尾端／自某時間起，不串流
    knownService(b);
    const file = logFile(b), tail = Number(url.searchParams.get('tail') ?? 50), since = url.searchParams.get('since');
    if (!Number.isInteger(tail) || tail < 0) throw new HttpError(400, 'tail 必須是非負整數');
    if (since && Number.isNaN(Date.parse(since))) throw new HttpError(400, 'since 必須是 ISO 時間');
    const csvc = loadConfig().services[b];
    if (isContainerKind(csvc) && !(await showBuildLog(b, csvc))) { // 容器的 Log 由引擎提供（--tail／--since），不是 devhub 的 Log 檔
      const cf = csvc.kind === 'compose' ? await composeFileOf(b, csvc) : {};
      const text = await ctr.logsOnce(csvc, { tail: tail || 1000, since, composeFile: cf.file, cwd: cf.cwd }).catch((e) => { throw new HttpError(502, e.message); });
      return json({ lines: selectLogLines(text, { tail, since: null }) });
    }
    return json({ lines: tailLines(file, url.searchParams) });
  }
  if (req.method === 'GET' && a === 'logs' && b) {
    knownService(b);
    const svc = loadConfig().services[b];
    return isContainerKind(svc) ? await containerLogs(req, res, b, svc, url.searchParams.get('initial') !== '0') : sseTail(req, res, logFile(b), url.searchParams.get('initial') !== '0');
  }
  if (req.method === 'GET' && a === 'containers' && !b) { // 「從現有容器匯入」：列出引擎上的全部容器
    const s = await ctr.snapshot(true);
    if (s.error) throw new HttpError(502, s.error);
    return json({ containers: s.entries.map((e) => ({ name: e.names[0], image: e.image, state: e.state, port: e.ports[0] ?? null, project: e.labels['com.docker.compose.project'] || e.labels['io.podman.compose.project'] || null })) });
  }
  if (post && a === 'machine' && b === 'start') { await ctr.startMachine().catch((e) => { throw new HttpError(502, e.message); }); return json({ ok: true }); }
  if (post && a === 'machine' && b === 'stop') { // 會停掉 machine 內所有容器，必須明確帶 confirm
    if ((await readJson(req)).confirm !== true) throw new HttpError(400, '停止 podman machine 需要確認（confirm: true）');
    await ctr.stopMachine().catch((e) => { throw new HttpError(502, e.message); });
    const { services } = loadConfig();
    forget(Object.keys(services).filter((k) => isContainerKind(services[k]))); // machine 內的容器是使用者一起停掉的
    return json({ ok: true });
  }
  if (req.method === 'GET' && a === 'proxy' && b === 'logs' && c === 'text') return json({ lines: tailLines(PROXY_LOG, url.searchParams) });
  if (req.method === 'GET' && a === 'proxy' && b === 'logs') return sseTail(req, res, PROXY_LOG, url.searchParams.get('initial') !== '0');
  if (req.method === 'GET' && a === 'worktree-details' && !b) return json(await worktreeDetailsOf(url.searchParams.get('repo')));
  if (req.method === 'GET' && a === 'worktree-init' && !b) return json(await worktreeInitOverview(url.searchParams));
  if (req.method === 'GET' && a === 'worktree-init' && b === 'suggest') return json(await serviceWorktreeSuggest(url.searchParams));
  if (req.method === 'PUT' && a === 'worktree-init' && !b) return json(await setWorktreeInit(await readJson(req)));
  if (post && a === 'worktree-init' && b && c === 'apply') { const body = await readJson(req); op.worktree = body.worktree; return json(await applyWorktreeInit(b, body.worktree, body.force === true)); }
  if (req.method === 'GET' && a === 'config') return json({ file: SERVICES_FILE, config: redactConfig(readRawConfig()) }); // 匯出：不含秘密
  if (post && a === 'proxy' && b === 'renew') { const r = await renewCert(true).catch((e) => { throw new HttpError(502, e.message); }); return json({ ok: true, notAfter: r.notAfter }); }
  if (req.method === 'GET' && a === 'tls' && !b) return json(tlsInfo());
  if (req.method === 'GET' && a === 'ca' && !b) return json(caStatus());
  if (post && a === 'tls' && b === 'test') {
    if (certBusy) throw new HttpError(409, '憑證作業進行中，請稍後再試');
    const body = await readJson(req);
    return json({ checks: await testConnection({ settings: body.settings, token: body.token || null, setIp: body.setIp === true }).catch((e) => { throw asHttp(e); }) });
  }
  if (post && a === 'pick-path' && !b) return json(await pickProjectPath(await readJson(req)));
  if (post && a === 'tls' && b === 'pick-file') return json(await pickEnvFile(await readJson(req)));
  if (post && a === 'tls' && b === 'reveal') return json(await revealKnown(await readJson(req)));
  if (post && a === 'tls' && b === 'apply') return json(await applyTlsSettings(await readJson(req)));
  if (post && a === 'proxy' && b === 'rebind') { await startProxy(); return json(proxyStatus()); }

  if (req.method === 'GET' && a === 'services' && b && c === 'env') return json(await envSnapshot(knownKey(b), url.searchParams.get('worktree') || undefined));
  if (post && a === 'services' && !b) return json(await saveService(null, await readJson(req), true, res), 201);
  if (req.method === 'PUT' && a === 'services' && b && !c) { const was = readRawConfig().services[knownKey(b)], r = await saveService(b, await readJson(req), false, res); op.changed = changedKeys(was, r.conf); return json(r); }
  if (req.method === 'DELETE' && a === 'services' && b && !c) return json(await removeService(b));
  if (req.method === 'PUT' && a === 'services' && b && c === 'restart-at') { const body = await readJson(req); return json(await editServiceRestartAt(knownKey(b), body.mode, body.times)); }
  if (post && a === 'services' && b && c === 'rebuild') { const body = await readJson(req); const key = knownService(b); if (body.restart) enforceClaims(op, [{ key, action: 'restart' }]);
 noteOp([key], 'rebuild', op); op.worktree = body.worktree || state.selected[key]; return json(await exclusive(key, () => rebuildService(key, body.worktree || state.selected[key], !!body.restart)).then((outcome) => ({ ok: true, outcome }))); }

  // 單一服務的動作：每條路由各自一個 if（test/cli-parity.test.mjs 逐行解析這些條件，新增路由務必沿用 `a === … && b && c === …` 的寫法）
  if (post && a === 'services' && b && c === 'select') { // 只記錄下拉選擇，不啟停
    const key = knownService(b), body = await readJson(req);
    await resolveWorktree(loadConfig().services[key]?.repo, body.worktree);
    state.selected[key] = body.worktree; saveState(); return json({ ok: true });
  }
  if (post && a === 'services' && b && c === 'forcestop') {
    const key = knownService(b); await readJson(req);
    const st = stopping.get(key); if (!st) throw new HttpError(409, `${key} 不在停止中`); enforceClaims(op, [{ key, action: 'stop' }]); noteOp([key], 'forcestop', op); st.ctl.force = true; return json({ ok: true });
  }
  if (post && a === 'services' && b && c === 'stop') { const key = knownService(b), body = await readJson(req); enforceClaims(op, [{ key, action: 'stop' }]);
    const takeover = body.takeover === true;
    // 建置中按「停止」＝取消建置（啟動流程隨即失敗、不啟動容器）：獨立路徑，不經服務鎖
    if (buildCtl.has(key)) { noteOp([key], 'stop', op); forget([key]); buildCtl.get(key).abort(); return json({ ok: true, cancelledBuild: true }); }
    // 拿到服務鎖才 forget（鎖被占用的 409 不會動到 desired）；任何拒絕（身分未確認、系統程序占 port 等 HttpError）都把 desired 還回去。
    // forget 在檢查 port 之前：檢查要連 port，期間恢復流程不可搶先把這個服務啟動。整個停止流程只做一次未驗證檢查（結果交給 stopService）
    await exclusive(key, async () => {
      const prev = state.desired[key];
      forget([key]);
      try {
        const verdict = await guardUnverified(key, takeover);
        noteOp([key], 'stop', op);
        const p = liveProc(key);
        if (p && missingWorktreeOf(loadConfig().services[key]?.repo, p.worktree, p.startedAt)) op.params = { reason: 'worktreeMissing', from: p.worktree };
        await stopService(key, { takeover, verdict });
      } catch (e) {
        if (prev && e instanceof HttpError) { state.desired[key] = prev; saveState(); }
        throw e;
      }
    });
    return json({ ok: true }); }
  if (post && a === 'services' && b && c === 'takeover' && isContainerKind(loadConfig().services[knownService(b)])) throw new HttpError(400, '容器服務沒有接管，請直接啟動');
  if (post && a === 'services' && b && ['start', 'restart', 'takeover'].includes(c)) {
    const key = knownService(b), body = await readJson(req), cfg = loadConfig(), svc = cfg.services[key];
    const wt = body.worktree || state.selected[key];
    if (!wt && !isContainerKind(svc)) throw new HttpError(400, '請先選擇 worktree');
    op.worktree = wt;
    const prev = liveProc(key); // 從已刪除的 worktree 切走：稽核記下原路徑，之後查得到為什麼切換
    if (prev && !plat.samePath(prev.worktree, wt) && missingWorktreeOf(svc.repo, prev.worktree, prev.startedAt)) op.params = { reason: 'worktreeMissing', from: prev.worktree };
    enforceClaims(op, [{ key, action: c === 'start' ? 'start' : 'restart', wanted: wt }]);
    if (body.guardStack) guardStackSwitch(cfg, key, wt); // CLI 專用：不靜默切換執行中組合正在用的 worktree
    noteOp([key], c, op);
    await exclusive(key, async () => {
      // restart / takeover 先停再起；start 遇占用會被 startService 拒絕
      if (c === 'restart' && svc.build) await prebuildContainer(key, svc, wt); // 先建置：失敗時舊容器維持執行，不會停了又起不來
      if (c !== 'start') await stopService(key, { takeover: c === 'takeover' });
      await startService(key, wt);
    });
    return json({ ok: true });
  }
  if (post && a === 'groups' && b && c === 'start') return json(await startGroup(b, await readJson(req), op), 202);
  if (post && a === 'groups' && b && c === 'stop') { await readJson(req); return json(await stopGroup(b, op)); }
  if (post && a === 'stacks' && !b) return json(await createStack(await readJson(req)));
  if (req.method === 'PUT' && a === 'stacks' && b && !c) return json(await editStack(b, await readJson(req)));
  if (req.method === 'DELETE' && a === 'stacks' && b && !c) return json(await removeStack(b));
  if (post && a === 'stacks' && b && c === 'start') return json(await startStack(b, await readJson(req), op), 202);
  if (post && a === 'stacks' && b && c === 'stop') { await readJson(req); return json(await stopStack(b, op)); }
  throw new HttpError(404, '找不到 API');
}

/**
 * server.requireToken 啟用時的驗證。通過回傳 true；否則已回應（401、或 ?token= 換 cookie 的 302）並回傳 false。
 * - 標頭 X-Devhub-Token 或 HttpOnly cookie 正確即通過
 * - GET 帶 ?token=<正確>：設 cookie 並轉址到沒有 token 的網址（網頁第一次開啟用）
 * - GET /api/server 沒帶 token 仍可回應最小資訊（devhub: true），讓 devhub server status／start 辨認這個 port 是 devhub
 */
function passToken(req, res, url, viaProxy) {
  const token = ensureToken(TOKEN_FILE);
  if (tokenAuth(req.headers, token)) return true;
  if (req.method === 'GET' && sameToken(url.searchParams.get('token'), token)) {
    res.writeHead(302, { 'Set-Cookie': authCookie(token, { viaProxy }), Location: (viaProxy ? '/devhub' : '') + stripTokenParam(url.pathname + url.search), 'Cache-Control': 'no-store' });
    res.end();
    return false;
  }
  const msg = tokenHelp(TOKEN_FILE, PORT);
  if (req.method === 'GET' && url.pathname === '/api/server') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ devhub: true, tokenRequired: true, version: VERSION })); return false; }
  const html = req.method === 'GET' && !url.pathname.startsWith('/api/') && /text\/html/.test(req.headers.accept || '');
  res.writeHead(401, { 'Content-Type': html ? 'text/html; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store' });
  res.end(html ? `<!doctype html><meta charset="utf-8"><title>devhub 需要 token</title><body style="font:15px/1.7 system-ui;max-width:36rem;margin:12vh auto;padding:0 1.2rem"><h1>需要 token</h1><p>${msg.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : JSON.stringify({ error: msg, tokenRequired: true }));
  return false;
}

/**
 * 管理介面請求處理。viaProxy=true 表示從 https://<proxy.host>/devhub 進來（路徑含 /devhub 前綴），
 * 只接受來自 127.0.0.1 的連線。
 */
async function admin(req, res, viaProxy = false) {
  for (const [k, v] of Object.entries(ADMIN_SECURITY_HEADERS)) res.setHeader(k, v); // 含被拒絕與錯誤回應
  try {
    // 防 DNS rebinding／跨站請求（啟動指令可由網頁設定，等同本機遠端執行）；細節見 security.mjs
    const denied = checkAdminRequest({ method: req.method, headers: req.headers, remoteAddr: req.socket.remoteAddress, viaProxy, port: PORT, httpsPort: HTTPS_PORT, publicHost: RT.host });
    if (denied) throw new HttpError(denied.status, denied.message);
    // 每個請求重讀：server.requireToken／adminViaProxy 改了立即生效，不必重啟。設定檔壞掉時 adminViaProxy 用預設，
    // requireToken 以「token 檔存在」為準（寧可多擋，不可因為設定檔壞掉就放行）。
    let settings;
    try { settings = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8')); } catch { settings = fs.existsSync(TOKEN_FILE) ? { server: { requireToken: true } } : {}; }
    if (viaProxy && !adminViaProxyOf(settings)) throw new HttpError(404, 'Not found'); // server.adminViaProxy=false：代理網域不提供管理入口
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (viaProxy) { // 管理介面在 /devhub/（頁面以相對路徑呼叫 API，所以 /devhub 需補斜線）
      if (/^\/devhub$/i.test(url.pathname)) { res.writeHead(302, { Location: '/devhub/' + url.search }); return res.end(); }
      url.pathname = url.pathname.slice('/devhub'.length) || '/';
    }
    if (requireTokenOf(settings) && !passToken(req, res, url, viaProxy)) return;
    const gate = url.pathname.startsWith('/api/') ? apiGate(req.headers) : null; // 舊到不被接受的 CLI：回清楚的 426，不是難懂的錯誤
    if (gate) throw new HttpError(gate.status, gate.message, { apiVersion: API_VERSION, minCliApi: MIN_CLI_API });
    if (url.pathname.startsWith('/api/')) { if (req.method !== 'GET' && req.method !== 'HEAD') await startupGate(); return await api(req, res, url); }
    const asset = ADMIN_ASSETS[url.pathname];
    const file = asset ? asset : url.pathname === '/' ? ['src/ui/index.html', 'text/html; charset=utf-8'] : null;
    if (req.method === 'GET' && file) {
      let body = ASSETS.read(file[0]);
      // 頁面記下載入時的介面雜湊，之後與 /api/state 回報的比對：不同就提示重新整理（見 index.html）
      if (file[0] === 'src/ui/index.html') body = Buffer.from(body.toString('utf8').replace('<head>', `<head>\n<meta name="devhub-assets" content="${ASSETS.current().hash}">`));
      const r = staticResponse(file[1], body, req.headers['if-none-match']);
      res.writeHead(r.status, r.headers);
      return res.end(r.status === 304 ? undefined : body);
    }
    throw new HttpError(404, 'Not found');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message, ...e.extra }));
  }
}

// ---------- 定時重啟（restartAt） ----------
/** 在服務 Log 補一行（容器的 Log 來自引擎，沒有 devhub 的 Log 檔，略過）。 */
const appendSvcLog = (key, svc, text) => {
  if (isContainerKind(svc)) return; // 容器的 Log 來自引擎；不替它建立 devhub 的 Log 檔
  try { fs.appendFileSync(logFile(key), `[devhub] ${new Date().toISOString()} ${text}\n`, { mode: 0o600 }); } catch { /* 寫不了不影響重啟本身 */ }
};

/**
 * 定時重啟沿用手動重啟的流程（prestart 規則、依賴、容器預建置，同一把 busy 鎖）；結果寫稽核（actor system）與服務 Log。
 * 停止或啟動失敗時服務可能維持停止，Log 與稽核會記下原因。規則與錯過時間的處理見 schedule.mjs 的 createScheduler。
 */
const SCHEDULER = createScheduler({
  services: () => loadConfig().services,
  running: runningTarget,
  claimOf: (key) => { sweepClaims(); return CLAIMS.get(key); },
  restart: (key, svc, { worktree }) => exclusive(key, async () => {
    if (svc.build) await prebuildContainer(key, svc, worktree); // 先建置：失敗時舊容器維持執行
    await stopService(key);
    await startService(key, worktree);
  }),
  record: ({ key, svc, at, action, ok, error, claim, worktree, ms }) => {
    const label = hhmmOf(at);
    appendSvcLog(key, svc, action === 'skip' ? `定時重啟（${label}）略過：${describeClaim(claim)}` : ok ? `定時重啟（${label}）完成` : `定時重啟（${label}）失敗：${error}`);
    AUDIT.append({ ts: new Date().toISOString(), actor: 'system', source: 'server', action: action === 'skip' ? 'schedule.skip' : 'schedule.restart', target: key, worktree, params: { at: label, ...(claim ? { reason: 'claimed', heldBy: claim.actor } : {}) }, result: ok ? 'ok' : 'fail', error, ms });
    LISTENERS.invalidate(); SNAP.invalidate();
  },
});
setInterval(() => Promise.resolve(startupGate()).then(() => SCHEDULER.tick()).catch((e) => console.error('定時重啟檢查失敗：', e)), 30_000).unref();

// 啟動時驗證 state.procs 的 pid 還沒完成前，停止、重啟等會動到程序的請求要等：舊 pid 可能已被別的程式重用，停止會對它送訊號。
// 驗證本身有上限（查詢逾時加一點餘裕），逾時或查不到身分的 pid 一律從 state.procs 移除（fail closed）：之後不會對它送訊號。
const VERIFY_TIMEOUT_MS = Number(process.env.DEVHUB_VERIFY_TIMEOUT_MS) || PROCESS_QUERY_TIMEOUT_MS + 2_000, VERIFY_DELAY_MS = Number(process.env.DEVHUB_VERIFY_DELAY_MS) || 0;
let procsVerified = false, verifiedDone;
const verified = new Promise((r) => { verifiedDone = r; });
const startupGate = () => (procsVerified ? undefined : verified);

// ---------- 伺服器啟動時恢復（server.restoreOnBoot；設定名稱沿用舊的，行為已涵蓋重開機以外的情況） ----------
/** 這次伺服器啟動的恢復進度與結果，隨 /api/state 回給介面與 CLI；沒有要恢復的為 null。只在記憶體。 */
let restoreReport = null;

/**
 * 伺服器啟動後的狀態整理：開機前的程序紀錄作廢（pid 可能被重用）；設定開啟時，把 state.desired（使用者沒有主動停止的服務）
 * 裡程序已經不在的恢復——不論是重開機、程式被 OOM 殺掉，或 devhub 自己被殺後重新啟動。
 * 沒有重開機時，把正在執行的容器補進清單（升級前就在跑的容器沒有紀錄；程序服務由狀態檔轉換 v3 補）。
 */
/**
 * 驗證 state.procs 的 pid 還是原本的服務（平行查：Windows 每次要開一個 PowerShell）。
 * 身分不符、查不到、或超過 VERIFY_TIMEOUT_MS 還沒查完的，都不能當成服務自己：從 state.procs 移除，不再對它的 pid 送訊號
 * （服務若真的還在，會顯示成「被占用」，由使用者決定接管）。
 */
async function verifyProcs() {
  const pending = new Map();
  // 一律標成 unverified：逾時或查不到身分，或確定 pid 已被重用，port 上若還有程序都不能當成服務本身
  const drop = (k, why) => { console.error(`${k} 的程序（pid ${state.procs[k]?.pid}）${why}，不當作服務自己`); delete state.procs[k]; unverified.add(k); };
  const check = Promise.all(Object.entries(state.procs).filter(([, p]) => pidAlive(p.pid)).map(async ([k, p]) => {
    pending.set(k, p.pid);
    if (VERIFY_DELAY_MS) await sleep(VERIFY_DELAY_MS); // 測試用：拉長驗證時間，確認驗證完成前的停止請求會等
    const now = await plat.processStart(p.pid);
    if (pending.get(k) !== p.pid) return; // 已因逾時移除
    pending.delete(k);
    if (state.procs[k]?.pid !== p.pid) return;
    if (!now) drop(k, '查不到啟動時間，無法確認身分');
    else if (pidReused(p, now)) drop(k, '已不是當初啟動的程序');
  })).catch((e) => console.error('驗證服務程序失敗：', e));
  try { await Promise.race([check, sleep(VERIFY_TIMEOUT_MS)]); }
  finally {
    for (const [k, pid] of pending) if (state.procs[k]?.pid === pid) drop(k, '驗證逾時，無法確認身分');
    pending.clear(); procsVerified = true; verifiedDone();
  }
}

async function onServerStart() {
  const boot = bootTime(), rebooted = rebootedSince(state.bootAt, boot), cfg = loadConfig(), restore = restoreOnBootOf(cfg);
  // 確認重開機過就全清：開機前 60 秒內啟動的落在容許誤差內，只看啟動時間會漏掉
  for (const [k, p] of Object.entries(state.procs)) if (rebooted || fromBeforeBoot(p, boot)) delete state.procs[k];
  if (rebooted) state.unverified = {}; // 重開機後舊程序都不在了，上次的未驗證標記作廢
  // 同一次開機內服務被結束後，pid 也可能被別的程式重用：只看 pid 存活會把它當成服務在執行，恢復就會略過它，停止時甚至會砍到別的程式
  await verifyProcs();
  if (rebooted && !restore) state.desired = {}; // 沒恢復＝上次狀態到此為止，之後才開啟設定也不會把更早的服務叫起來
  state.bootAt = boot;
  if (!rebooted) {
    for (const [key, svc] of Object.entries(cfg.services)) {
      if (isContainerKind(svc) && !state.desired[key] && (await ctr.statusOf(svc)).status === 'running') state.desired[key] = state.selected[key] ? { worktree: state.selected[key] } : {};
    }
  }
  saveState();
  if (restore) return restoreServices(cfg, rebooted ? 'boot' : 'start');
}

/**
 * 依 dependsOn 順序啟動 state.desired 中程序已不在的服務（用當時的 worktree）；已在執行的略過，個別失敗不影響其他服務，
 * 失敗留在 desired（下次啟動再試）。全部都在執行（只是重啟 devhub）就不建立報告。
 */
async function restoreServices(cfg, trigger) {
  const keys = Object.keys(state.desired).filter((k) => cfg.services[k] && !isRouteKind(cfg.services[k]));
  if (!keys.length) return;
  const statuses = await serviceStatuses(cfg, loadRoutes(cfg));
  const up = new Set(statuses.filter((s) => ['running', 'starting'].includes(s.status)).map((s) => s.key));
  const missing = keys.filter((k) => !up.has(k));
  if (!missing.length) return;
  restoreReport = { at: Date.now(), state: 'running', trigger, keys: missing, results: [] };
  const wanted = (k) => !!state.desired[k]; // 恢復途中被使用者停止就不再啟動
  const { limit, dependsOn } = schedOf(cfg), codes = {}; // 錯誤代碼讓介面能用自己的語言顯示原因
  const r = await runStart({ steps: keys.map((key) => ({ key, action: up.has(key) ? 'skip' : 'start' })) }, {
    limit, dependsOn,
    // 依賴不在恢復清單（使用者停掉的）不必等：啟動時的依賴檢查會立刻說明缺哪個
    gate: async (k) => { if (wanted(k) && dependsOn(k).every((d) => keys.includes(d))) await gateDeps(k, cfg.stackTimeoutSec); },
    start: (k) => exclusive(k, async () => {
      if (!wanted(k)) return;
      const { worktree } = state.desired[k];
      noteOp([k], 'start', { actor: 'system' }, true);
      const t0 = Date.now(), entry = { ts: new Date().toISOString(), actor: 'system', source: 'server', action: 'restore.start', target: k, worktree, params: { trigger } };
      try {
        if (worktree && !fs.existsSync(worktree)) throw Object.assign(new Error(`目錄已不存在：${worktree}`), { extra: { code: 'dirMissing', params: { path: worktree } } });
        await startService(k, worktree);
        AUDIT.append({ ...entry, result: 'ok', ms: Date.now() - t0 });
      } catch (e) {
        AUDIT.append({ ...entry, result: 'fail', error: e.message.slice(0, 300), ms: Date.now() - t0 });
        if (e.extra?.code) codes[k] = { code: e.extra.code, params: e.extra.params };
        throw e;
      } finally { LISTENERS.invalidate(); SNAP.invalidate(); }
    }),
    stop: () => {},
    waitUp: async (k) => { if (wanted(k)) await waitUp(k, cfg.stackTimeoutSec); },
  });
  // 不列入結果：原本就在執行的（devhub 只是重啟時，沒掛掉的服務不需要一行行寫），以及恢復途中被使用者停止的（已不在 desired；runStart 仍把它算成功）
  restoreReport = { ...restoreReport, state: 'done', results: r.results.filter((x) => x.action !== 'skip' && wanted(x.key)).map(({ key, ok, error }) => ({ key, ok, ...(error ? { error, ...codes[key] } : {}) })) };
  for (const x of restoreReport.results.filter((x) => !x.ok)) { appendSvcLog(x.key, cfg.services[x.key], `啟動時恢復失敗：${x.error}`); console.error(`啟動時恢復 ${x.key} 失敗：${x.error}`); }
  SNAP.invalidate();
}

const server = http.createServer((req, res) => admin(req, res, false));
setInterval(sweepClaims, 15_000).unref();
setTimeout(() => UPDATES.maybeRefresh(), 5_000).unref(); // 開機後背景檢查一次，之後每 10 分鐘看是否過了一小時
setInterval(() => UPDATES.maybeRefresh(), 10 * 60_000).unref(); // 到期的保留定期清除並寫稽核

// 開機順序：先起代理（443/80），再起管理 API；代理失敗（例如 443 被占用）也不影響 127.0.0.1:PORT，作為救援入口並在 Proxy 列顯示原因。
// 首次申請憑證可能要等一分鐘，所以最多等 3 秒就先開管理 API（申請在背景繼續）。
const proxyBoot = startProxy().catch((e) => { ps.phase = 'error'; plog(`ERR ${e.message}`); console.error('proxy 啟動失敗：', e.message); });
await Promise.race([proxyBoot, sleep(3000)]);
server.listen(PORT, HOST, () => {
  SNAP.start();
  SNAP.refresh().catch(() => {}); // 開機即預熱快照，第一個讀取者不必等
  console.log(`devhub：http://${HOST}:${PORT}${proxyOn() ? `（或 https://${RT.host}/devhub/）` : ''}`);
  console.log(`設定檔：${SERVICES_FILE}${CONFIG_CREATED ? '（首次啟動，已從 services.example.json 建立）' : ''}`);
  // 背景更新專案名稱；先用快取／路徑名顯示，不阻塞啟動
  loadWorktrees().catch((e) => console.error('更新 GitLab 專案名稱失敗：', e.message));
  onServerStart().catch((e) => console.error('恢復上次執行中的服務失敗：', e)).finally(() => { procsVerified = true; verifiedDone(); }); // 在 listen 之後：port 被占（已有一個 devhub）時不動狀態檔
});
