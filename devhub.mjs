#!/usr/bin/env node
// devhub：本機 Dev Server 啟動器。零依賴，只用 Node stdlib。用法：node devhub.mjs
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import { expandStack, planStart, runStart, planStop, runStop, protectedHolder, projectNameFromRemote, serviceLabel, fetchGitlabName, resolveProjectName, compareServices, groupServices, applyStackEdit, deleteStack, writeJsonAtomic } from './lib.mjs';
import { validateService, serviceReferrers, runPrestart, normalizePrestart, newestMtime } from './svc.mjs';
import { checkAdminRequest } from './security.mjs';
import { configPath, ensureConfig, expandHome } from './config.mjs';
import { buildTable, createProxy, httpsRedirectLocation, cleanIp } from './proxy.mjs';
import { certDir, cloudflareDns, ensureCert, issueWithAcme, loadCloudflareToken, DIRECTORY } from './certs.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.DEVHUB_PORT || 4999);
const HOST = '127.0.0.1';
const HTTPS_PORT = Number(process.env.DEVHUB_HTTPS_PORT || 443);
const HTTP_PORT = Number(process.env.DEVHUB_HTTP_PORT || 80);
const ACME_ENV = process.env.DEVHUB_ACME_ENV === 'staging' ? 'staging' : 'production';
const RENEW_CHECK_MS = 12 * 3600_000;
const ORCA = process.env.ORCA_CLI_COMMAND || 'orca';
const STATE_DIR = process.env.DEVHUB_STATE_DIR || path.join(ROOT, '.devhub');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const LOG_DIR = path.join(STATE_DIR, 'logs');
// 使用者設定在 repo 外（~/.config/devhub/services.json，可用 DEVHUB_CONFIG 覆寫）；首次啟動從範例複製
const SERVICES_FILE = configPath(process.env);
const CONFIG_CREATED = ensureConfig({ file: SERVICES_FILE, example: path.join(ROOT, 'services.example.json') }).created;
// 代理設定（主機名稱、cf.env 路徑、憑證目錄）也來自使用者設定；沒有 proxy.host 就不啟用代理
const PROXY_CFG = loadConfig().proxy || {};
const PUBLIC_HOST = PROXY_CFG.host || '';
const PROXY_ENABLED = process.env.DEVHUB_PROXY !== 'off' && !!PUBLIC_HOST;
const CF_ENV_FILE = expandHome(process.env.DEVHUB_CF_ENV || PROXY_CFG.cfEnvFile || '~/.config/devhub/cf.env'); // 只在申請憑證時讀取 token
const CERT_ROOT = expandHome(process.env.DEVHUB_CERT_ROOT || PROXY_CFG.certDir || '~/.config/devhub/certs');
const STOP_GRACE_MS = 10_000;
const LOG_TAIL_BYTES = 64 * 1024;

fs.mkdirSync(LOG_DIR, { recursive: true });

// ---------- 小工具 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

/** 執行外部指令（一律設 timeout），失敗時丟出含 stderr 的錯誤。 */
function run(cmd, args, { timeout = 15_000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, cwd, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { err.message = `${cmd} ${args.join(' ')} 失敗：${(stderr || err.message).trim()}`; err.stdout = stdout; reject(err); }
      else resolve({ stdout, stderr });
    });
  });
}

function isListening(port, timeout = 400) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// ---------- 設定與狀態 ----------
function loadConfig() {
  const cfg = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8'));
  return { stackTimeoutSec: 120, services: {}, stacks: {}, ...cfg };
}

let state = { selected: {}, procs: {}, activeStacks: {}, prestart: {} };
try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; }
catch (e) { if (e.code !== 'ENOENT') throw e; }
function saveState() {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}

/** 路由清單 = services.json 中有 path 與 port 的服務；每次呼叫重讀，新增服務即自動多一列。 */
function loadRoutes(cfg) {
  return Object.entries(cfg.services).filter(([, svc]) => svc.path && Number.isInteger(svc.port)).map(([key, svc]) => ({ key, path: svc.path, port: svc.port }));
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
async function refreshGitlabNames() {
  const keys = [...new Set(Object.values(loadConfig().services).map(serviceRemote).filter(Boolean))];
  const results = await Promise.all(keys.map(async (k) => [k, await fetchGitlabName(k, glabApi)]));
  let changed = false;
  for (const [k, name] of results) if (name && gitlabNames[k] !== name) { gitlabNames[k] = name; changed = true; }
  if (changed) fs.writeFileSync(NAMES_FILE, JSON.stringify(gitlabNames, null, 2));
}

// ---------- Worktree ----------
let wtCache = null;
let repoKeys = {}; // Orca repo 名 → origin canonicalKey
let orcaError = null; // orca CLI 無法使用時的原因；此時 worktree 清單為空，介面仍可開啟與編輯設定
async function loadWorktrees(force = false) {
  if (wtCache && !force) return wtCache;
  let wt, repos;
  try {
    [wt, repos] = await Promise.all([run(ORCA, ['worktree', 'list', '--json']), run(ORCA, ['repo', 'list', '--json'])]);
  } catch (e) { orcaError = e.message; return {}; }
  orcaError = null;
  const repoList = JSON.parse(repos.stdout).result.repos;
  const names = new Map(repoList.map((r) => [r.id, r.displayName]));
  // 只取 canonicalKey，不碰含認證資訊的 remoteUrl
  repoKeys = Object.fromEntries(repoList.map((r) => [r.displayName, r.gitRemoteIdentity?.canonicalKey]).filter(([, v]) => v));
  const groups = {};
  for (const w of JSON.parse(wt.stdout).result.worktrees) {
    if (w.isArchived) continue;
    const repo = names.get(w.repoId);
    if (!repo) continue;
    (groups[repo] ??= []).push({
      path: w.path,
      branch: (w.branch || '').replace(/^refs\/heads\//, '') || path.basename(w.path),
      isMain: !!w.isMainWorktree,
    });
  }
  for (const g of Object.values(groups)) g.sort((a, b) => b.isMain - a.isMain || a.branch.localeCompare(b.branch));
  return (wtCache = groups);
}

/** 只接受 orca 列出的 worktree 路徑；找不到時重抓一次再判定。 */
async function resolveWorktree(repo, wtPath) {
  for (const force of [false, true]) {
    const found = (await loadWorktrees(force))[repo]?.find((w) => w.path === wtPath);
    if (found) return found;
  }
  throw new HttpError(400, `不是 ${repo} 的有效 worktree：${wtPath}`);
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

async function listenerPids(port) {
  try {
    const { stdout } = await run('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { timeout: 5000 });
    return stdout.split('\n').filter(Boolean).map(Number);
  } catch (e) {
    if (e.code === 1) return []; // lsof 查無結果
    throw e;
  }
}

/** port 的監聽者若是受保護的系統程序，回傳其名稱，否則 null。 */
async function portProtectedHolder(port) {
  const comms = [];
  for (const pid of await listenerPids(port)) comms.push((await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 5000 })).stdout.trim());
  return protectedHolder(comms);
}

async function killPids(pids, port) {
  const holder = await portProtectedHolder(port);
  if (holder) throw new HttpError(409, `port ${port} 被系統程序占用（${holder}），拒絕接管`);
  for (const pid of pids) try { process.kill(pid, 'SIGTERM'); } catch { /* 已結束 */ }
  if (await waitPortFree(port, STOP_GRACE_MS)) return;
  for (const pid of pids) try { process.kill(pid, 'SIGKILL'); } catch { /* 已結束 */ }
  if (!(await waitPortFree(port, 3000))) throw new Error(`port ${port} 仍被占用，無法停止`);
}

async function waitPortFree(port, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (!(await isListening(port))) return true; await sleep(250); }
  return !(await isListening(port));
}

async function stopService(key) {
  const cfg = loadConfig();
  const route = loadRoutes(cfg).find((r) => r.key === key);
  if (!route) throw new HttpError(404, `未知服務：${key}`);
  const p = liveProc(key);
  if (p) {
    try { process.kill(-p.pid, 'SIGTERM'); } catch { /* 已結束 */ }
    const end = Date.now() + STOP_GRACE_MS;
    while (Date.now() < end && pidAlive(p.pid)) await sleep(250);
    if (pidAlive(p.pid)) try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ }
    delete state.procs[key];
    saveState();
    if (!(await waitPortFree(route.port, 5000))) await killPids(await listenerPids(route.port), route.port);
  } else if (await isListening(route.port)) {
    await killPids(await listenerPids(route.port), route.port);
  }
}

const building = new Map(); // 服務 key → { i, n }：正在跑 prestart

/** 服務子程序的環境：把 ~/.local/bin（使用者自行安裝的 CLI 常放這裡）補進 PATH。 */
const svcEnv = (svc) => ({ ...process.env, PATH: `${path.join(os.homedir(), '.local/bin')}:${process.env.PATH}`, FORCE_COLOR: '0', ...svc.env });

/** 在 fd（Log）上執行一個 shell 指令並等它結束；逾時砍整個 process group。回傳 exit code。 */
function runLogged(cmd, { cwd, env, fd, timeoutMs = 30 * 60_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', cmd], { cwd, env, detached: true, stdio: ['ignore', fd, fd] });
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 已結束 */ } }, timeoutMs);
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
        return runLogged(st.cmd, { cwd, env: svcEnv(svc), fd });
      },
    });
    saveState();
    return r;
  } catch (e) {
    fs.writeSync(fd, `[devhub] ${e.message}\n`);
    throw new HttpError(500, e.message, { prestartFailed: true, key });
  } finally { building.delete(key); }
}

async function startService(key, wtPath, { skipPrestart = false } = {}) {
  const cfg = loadConfig();
  const route = loadRoutes(cfg).find((r) => r.key === key);
  const svc = cfg.services[key];
  if (!route) throw new HttpError(404, `未知服務：${key}`);
  if (!svc?.cmd || !svc.repo || svc.cwd === undefined) throw new HttpError(400, `${key} 未設定啟動方式（services.json）`);
  const wt = await resolveWorktree(svc.repo, wtPath);
  const cwd = path.join(wt.path, svc.cwd);
  if (!fs.existsSync(cwd)) throw new HttpError(400, `目錄不存在：${cwd}`);
  if (liveProc(key) || (await isListening(route.port))) throw new HttpError(409, `${key} 已在執行或 port ${route.port} 被占用`);

  const fd = fs.openSync(logFile(key), 'w');
  try {
    fs.writeSync(fd, `[devhub] ${new Date().toISOString()} 啟動 ${key}\n[devhub] cwd=${cwd}\n[devhub] cmd=${svc.cmd}\n`);
    if (!skipPrestart) await runServicePrestart(key, svc, wt, fd, false); // 失敗即中止啟動，Log 保留
    // detached 讓子孫程序同屬一個 process group
    const child = spawn('/bin/sh', ['-c', svc.cmd], { cwd, env: svcEnv(svc), detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    child.once('error', (e) => fs.appendFileSync(logFile(key), `[devhub] 無法啟動：${e.message}\n`));
    child.once('exit', (code, sig) => fs.appendFileSync(logFile(key), `[devhub] 結束 code=${code} signal=${sig}\n`));
    state.procs[key] = { pid: child.pid, worktree: wt.path, startedAt: Date.now() };
    state.selected[key] = wt.path;
    saveState();
  } finally { fs.closeSync(fd); }
}

/** 「重新建置」：強制執行全部 prestart；服務執行中時由 restart 決定建置完要不要重啟。輸出附加到該服務 Log。 */
async function rebuildService(key, wtPath, restart) {
  const cfg = loadConfig();
  const svc = cfg.services[key];
  if (!svc?.prestart?.length) throw new HttpError(400, `${key} 沒有 prestart 步驟`);
  const wt = await resolveWorktree(svc.repo, wtPath);
  const fd = fs.openSync(logFile(key), 'a');
  try {
    fs.writeSync(fd, `\n[devhub] ${new Date().toISOString()} 重新建置 ${key}\n`);
    await runServicePrestart(key, svc, wt, fd, true);
  } finally { fs.closeSync(fd); }
  if (restart && liveProc(key)) { await stopService(key); await startService(key, wtPath, { skipPrestart: true }); }
}

/** 等 port UP；程序先死、或逾時都丟錯。 */
async function waitUp(key, timeoutSec) {
  const route = loadRoutes(loadConfig()).find((r) => r.key === key);
  const end = Date.now() + timeoutSec * 1000;
  while (Date.now() < end) {
    if (await isListening(route.port)) return;
    if (state.procs[key] && !liveProc(key)) throw new Error(`${key} 啟動後結束，請看 Log`);
    await sleep(500);
  }
  throw new Error(`${key} 在 ${timeoutSec} 秒內未監聽 port ${route.port}`);
}

/** 以 busy 鎖包住單一服務操作。 */
async function exclusive(key, fn) {
  if (busy.has(key)) throw new HttpError(409, `${key} 正在處理中`);
  busy.add(key);
  try { return await fn(); } finally { busy.delete(key); }
}

// ---------- 狀態彙整 ----------
async function serviceStatuses(cfg, routes) {
  return Promise.all(routes.map(async (r) => {
    const svc = cfg.services[r.key];
    const proc = liveProc(r.key);
    const up = await isListening(r.port);
    const status = building.has(r.key) && !proc ? 'building' : proc ? (building.has(r.key) ? 'building' : up ? 'running' : 'starting') : up ? 'occupied' : 'stopped';
    // 受保護的系統程序占用：UI 不提供接管／停止；查詢失敗時視為可接管，後端 killPids 仍會再擋一次
    const protectedBy = status === 'occupied' ? await portProtectedHolder(r.port).catch(() => null) : null;
    return {
      key: r.key, path: r.path, port: r.port, repo: svc?.repo || '', configured: !!(svc?.cmd && svc.repo),
      status, protectedBy, busy: busy.has(r.key), pid: proc?.pid, startedAt: proc?.startedAt,
      runningWorktree: proc?.worktree, selected: state.selected[r.key] || '',
      prestart: !!svc?.prestart?.length, building: building.get(r.key) || null, conf: svc,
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

/** 補上顯示名稱／角色／專案名並排序；GitLab 名稱更新後下一次輪詢即重排。label 覆寫者以 label 當專案名。 */
function decorate(services, cfg) {
  for (const sv of services) {
    const c = cfg.services[sv.key];
    sv.label = serviceLabel(sv.key, c, serviceProject(c));
    sv.role = c?.role;
    sv.project = c?.label || serviceProject(c) || c?.repo || sv.key;
  }
  return services.sort(compareServices);
}

async function fullState(refresh) {
  const cfg = loadConfig();
  const routes = loadRoutes(cfg);
  const [services, worktrees] = await Promise.all([serviceStatuses(cfg, routes), loadWorktrees(refresh)]);
  if (refresh) await refreshGitlabNames();
  decorate(services, cfg);
  const projects = Object.fromEntries([...new Set(services.map((s) => s.repo).filter(Boolean))].map((r) => [r, serviceProject({ repo: r })]));
  const running = services.filter((s) => s.status === 'running' || s.status === 'starting').map((s) => s.key);
  const stacks = {};
  for (const name of Object.keys(cfg.stacks)) {
    try { stacks[name] = { raw: cfg.stacks[name], members: expandStack(cfg.stacks, name), active: name in liveStacks(cfg, running) }; }
    catch (e) { stacks[name] = { raw: cfg.stacks[name], error: e.message, members: [], active: false }; }
  }
  return { services, groups: groupServices(services), worktrees, repos: Object.keys(worktrees).sort(), config: { file: SERVICES_FILE, createdFromExample: CONFIG_CREATED }, orcaError, projects, proxy: proxyStatus(), stacks, jobs };
}

// ---------- 組合 ----------
async function wantMap(cfg, keys, body) {
  const want = {};
  for (const key of keys) {
    const svc = cfg.services[key];
    if (!svc?.cmd || !svc.repo) throw new HttpError(400, `組合成員 ${key} 未設定啟動方式`);
    const wtPath = body.overrides?.[key] ?? body.repoWorktrees?.[svc.repo] ?? state.selected[key]
      ?? (await loadWorktrees())[svc.repo]?.find((w) => w.isMain)?.path;
    if (!wtPath) throw new HttpError(400, `找不到 ${svc.repo} 的 worktree`);
    want[key] = (await resolveWorktree(svc.repo, wtPath)).path;
  }
  return want;
}

async function startStack(name, body) {
  const cfg = loadConfig();
  if (!cfg.stacks[name]) throw new HttpError(404, `未知組合：${name}`);
  let keys;
  try { keys = expandStack(cfg.stacks, name); } catch (e) { throw new HttpError(400, e.message); }
  return launch(cfg, name, keys, body, true);
}

/** 專案內已設定啟動方式的子服務（依排序：後端先）。 */
async function groupKeys(cfg, project) {
  const services = decorate(await serviceStatuses(cfg, loadRoutes(cfg)), cfg);
  const g = groupServices(services).find((x) => x.project === project);
  if (!g) throw new HttpError(404, `未知專案：${project}`);
  return { keys: g.keys, services };
}

/** 專案「全部啟動」：不登記為組合，但沿用組合的衝突保護與 port UP 等待。 */
async function startGroup(project, body) {
  const cfg = loadConfig();
  const { keys, services } = await groupKeys(cfg, project);
  const startable = keys.filter((k) => services.find((s) => s.key === k).configured);
  if (!startable.length) throw new HttpError(400, `${project} 沒有已設定啟動方式的服務`);
  return launch(cfg, `專案：${project}`, startable, body, false);
}

/** 專案「全部停止」：反序停止本工具啟動的子服務；佔用者不動。 */
async function stopGroup(project) {
  const cfg = loadConfig();
  const { keys, services } = await groupKeys(cfg, project);
  const stop = keys.filter((k) => services.find((s) => s.key === k).runningWorktree).reverse();
  return runStop({ stop }, { stop: (k) => exclusive(k, () => stopService(k)) });
}

async function launch(cfg, name, keys, body, register) {
  if (jobs[name]?.state === 'running') throw new HttpError(409, `${name} 正在啟動中`);
  const unknown = keys.filter((k) => !loadRoutes(cfg).some((r) => r.key === k));
  if (unknown.length) throw new HttpError(400, `組合含未知服務：${unknown.join(', ')}`);
  const want = await wantMap(cfg, keys, body);
  const statuses = await serviceStatuses(cfg, loadRoutes(cfg));
  const running = Object.fromEntries(statuses.filter((s) => s.runningWorktree).map((s) => [s.key, s.runningWorktree]));
  const occupied = statuses.filter((s) => s.status === 'occupied').map((s) => s.key);
  const others = { ...liveStacks(cfg, Object.keys(running)) };
  delete others[name];
  const plan = planStart({ keys, want, running, occupied, otherStacks: others, resolutions: body.resolutions || {} });
  if (plan.conflicts.length) throw new HttpError(409, '成員正被其他組合使用且 worktree 不同', { conflicts: plan.conflicts });

  if (register) { state.activeStacks[name] = keys; saveState(); }
  const job = (jobs[name] = { state: 'running', steps: plan.steps.map((s) => ({ key: s.key, action: s.action, reason: s.reason, status: 'pending' })) });
  const stepOf = (k) => job.steps.find((s) => s.key === k);
  // 背景執行：呼叫端立即得到 202，進度由 /api/state 的 jobs 取得
  runStart(plan, {
    start: (k) => { stepOf(k).status = 'starting'; return exclusive(k, () => startService(k, want[k])); },
    stop: (k) => { stepOf(k).status = 'stopping'; return exclusive(k, () => stopService(k)); },
    waitUp: async (k) => { stepOf(k).status = 'waiting'; await waitUp(k, cfg.stackTimeoutSec); stepOf(k).status = 'up'; },
  }).then((r) => {
    for (const x of r.results) { const s = stepOf(x.key); if (x.ok) s.status = s.status === 'pending' ? 'skipped' : s.status; else { s.status = 'failed'; s.error = x.error; } }
    for (const s of job.steps) if (s.status === 'pending' && r.ok) s.status = 'skipped';
    job.state = r.ok ? 'done' : 'failed';
    job.error = r.error;
  }).catch((e) => { job.state = 'failed'; job.error = e.message; });
  return { accepted: true, steps: plan.steps };
}

async function stopStack(name) {
  const cfg = loadConfig();
  if (!cfg.stacks[name]) throw new HttpError(404, `未知組合：${name}`);
  const keys = expandStack(cfg.stacks, name);
  const statuses = await serviceStatuses(cfg, loadRoutes(cfg));
  const runningKeys = statuses.filter((s) => s.runningWorktree).map((s) => s.key);
  const plan = planStop(keys, name, liveStacks(cfg, runningKeys));
  plan.stop = plan.stop.filter((k) => runningKeys.includes(k));
  const result = await runStop(plan, { stop: (k) => exclusive(k, () => stopService(k)) });
  delete state.activeStacks[name];
  saveState();
  return { ...result, stopped: plan.stop, kept: plan.keep };
}

/** 讀寫 services.json 的 stacks：讀原始檔（不補預設值）、改完原子寫回，其他欄位原樣保留。 */
function updateConfig(mutate) {
  const raw = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8'));
  mutate(raw);
  writeJsonAtomic(SERVICES_FILE, raw, { mode: 0o600 }); // 設定可能含環境變數值，維持 600
  return raw;
}
function updateStacks(mutate) {
  return updateConfig((raw) => { raw.stacks = mutate(raw.stacks || {}, raw); }).stacks;
}

/** 新增／編輯服務（key 不可改）。執行中的服務也可編輯，變更於下次啟動才生效。 */
async function saveService(key, body, isNew) {
  const orcaRepos = Object.keys(await loadWorktrees());
  const input = { ...body, key: isNew ? body.key : key };
  const raw = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8'));
  const svc = validated(() => validateService(raw.services, input, { isNew, orcaRepos }));
  updateConfig((r) => { r.services[input.key.trim()] = svc; });
  return { key: input.key.trim(), conf: svc };
}

/** 刪除服務：被組合引用或仍在執行時阻擋。 */
async function removeService(key) {
  const raw = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8'));
  if (!(key in raw.services)) throw new HttpError(404, `找不到服務：${key}`);
  const refs = serviceReferrers(raw.stacks || {}, key);
  if (refs.length) throw new HttpError(409, `服務 ${key} 被組合引用：${refs.join('、')}`, { referrers: refs });
  if (liveProc(key)) throw new HttpError(409, `${key} 執行中，請先停止再刪除`);
  updateConfig((r) => { delete r.services[key]; });
  delete state.selected[key];
  saveState();
  return { ok: true };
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
const proxy = createProxy({
  getTable: () => buildTable(loadConfig()),
  log: (e) => plog(`${e.ip} ${e.method} ${e.host} ${e.path} → ${e.status} ${e.ms}ms ${e.target}`),
});

const ps = { // Proxy 狀態（給 UI）
  enabled: PROXY_ENABLED, disabledReason: process.env.DEVHUB_PROXY === 'off' ? '環境變數 DEVHUB_PROXY=off' : PUBLIC_HOST ? null : '使用者設定沒有 proxy.host', host: PUBLIC_HOST, acmeEnv: ACME_ENV, httpsPort: HTTPS_PORT, httpPort: HTTP_PORT,
  https: { listening: false, error: null }, http: { listening: false, error: null },
  cert: null, phase: 'idle', renewing: false, certError: null,
};
const proxyStatus = () => ({ ...ps, cert: ps.cert && { notAfter: ps.cert.notAfter.toISOString(), daysLeft: Math.floor((ps.cert.notAfter - Date.now()) / 86_400_000) } });

let httpsServer = null, httpServer = null, renewTimer = null, certBusy = null;

/** 申請／沿用憑證；force=true 時一定重新申請。Token 只在此刻讀取，不進 log。 */
function obtainCert(force) {
  certBusy ??= (async () => {
    ps.renewing = true; ps.certError = null;
    try {
      const dir = certDir(ACME_ENV, CERT_ROOT);
      const r = await ensureCert({
        dir, host: PUBLIC_HOST, force,
        issue: async () => {
          plog(`申請憑證（${ACME_ENV}）${PUBLIC_HOST}`);
          const dns = cloudflareDns({ token: loadCloudflareToken({ file: CF_ENV_FILE }) });
          return issueWithAcme({ host: PUBLIC_HOST, dir, directoryUrl: DIRECTORY[ACME_ENV], dns });
        },
      });
      ps.cert = { notAfter: r.notAfter };
      plog(r.renewed ? `憑證已更新，到期 ${r.notAfter.toISOString()}` : `沿用既有憑證，到期 ${r.notAfter.toISOString()}`);
      return r;
    } catch (e) {
      ps.certError = e.message; plog(`ERR 憑證：${e.message}`);
      throw e;
    } finally { ps.renewing = false; }
  })().finally(() => { certBusy = null; });
  return certBusy;
}

/** 綁定失敗時盡量說明是誰占用（例如其他反向代理還在跑）。 */
async function bindError(port, e) {
  if (e.code !== 'EADDRINUSE') return `${port} 綁定失敗：${e.code || e.message}${e.code === 'EACCES' ? '（沒有權限綁定此 port）' : ''}`;
  let who = '';
  try { who = (await Promise.all((await listenerPids(port)).map(async (pid) => `${(await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 5000 })).stdout.trim().split('/').pop()}(pid ${pid})`))).join('、'); } catch { /* 查不到就不指名 */ }
  return `${port} 已被占用${who ? `：${who}` : ''}（是否有其他反向代理，例如 Caddy、nginx，還在執行？）`;
}

// macOS 只允許一般使用者綁定「全部介面」的低號 port（綁 127.0.0.1:443 會 EACCES），所以不指定位址；
// 改在連線層擋掉所有非本機來源，避免開發中的服務暴露到區網。
const isLoopback = (a) => ['127.0.0.1', '::1'].includes(cleanIp(a));
const listen = (server, port) => new Promise((resolve, reject) => {
  server.on('connection', (sock) => { if (!isLoopback(sock.remoteAddress)) sock.destroy(); });
  server.once('error', reject);
  server.listen(port, () => { server.off('error', reject); resolve(); });
});
const closeServer = (s) => new Promise((r) => (s ? s.close(() => r()) : r()));

async function startProxy() {
  if (!PROXY_ENABLED) { ps.phase = 'disabled'; return; }
  ps.phase = 'starting';
  await closeServer(httpsServer); await closeServer(httpServer);
  httpsServer = httpServer = null; ps.https = { listening: false, error: null }; ps.http = { listening: false, error: null };
  let c;
  try { c = await obtainCert(false); } catch (e) { ps.phase = 'error'; return; }

  httpsServer = https.createServer({ key: c.key, cert: c.cert }, (req, res) => {
    if (/^\/devhub(\/|\?|$)/i.test(req.url)) return admin(req, res, true); // /devhub 保留給管理介面
    proxy.onRequest(req, res);
  });
  httpsServer.on('upgrade', proxy.onUpgrade);
  httpsServer.on('tlsClientError', () => {}); // 瀏覽器拒絕憑證等雜訊不記錄
  httpServer = http.createServer((req, res) => {
    res.writeHead(301, { Location: httpsRedirectLocation(req.headers.host, req.url, HTTPS_PORT, PUBLIC_HOST) });
    res.end();
  });
  for (const [name, server, port] of [['https', httpsServer, HTTPS_PORT], ['http', httpServer, HTTP_PORT]]) {
    try { await listen(server, port); ps[name] = { listening: true, error: null }; plog(`監聽 :${port}（${name}，僅接受本機連線）`); }
    catch (e) { ps[name] = { listening: false, error: await bindError(port, e) }; plog(`ERR ${ps[name].error}`); }
  }
  ps.phase = ps.https.listening && ps.http.listening ? 'running' : 'error';
  clearInterval(renewTimer);
  // 每 12 小時檢查；到期前 30 天自動續期並熱更新，不需重啟
  renewTimer = setInterval(() => renewCert(false).catch(() => {}), RENEW_CHECK_MS);
  renewTimer.unref();
}

/** 續期並熱更新憑證；force=手動續期。 */
async function renewCert(force) {
  const r = await obtainCert(force);
  if (r.renewed && httpsServer) httpsServer.setSecureContext({ key: r.key, cert: r.cert });
  return r;
}

// ---------- SSE：tail 檔案 ----------
function sseTail(req, res, file) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const send = (text) => text && res.write(`data: ${JSON.stringify(text)}\n\n`);
  let offset = 0;
  const readFrom = (start, end) => {
    const fd = fs.openSync(file, 'r');
    try { const buf = Buffer.alloc(end - start); fs.readSync(fd, buf, 0, buf.length, start); return buf.toString('utf8'); } finally { fs.closeSync(fd); }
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
    send(readFrom(start, size));
    offset = size;
  } catch (e) { if (e.code === 'ENOENT') send('（尚無 Log）\n'); else throw e; }
  const timer = setInterval(tick, 500);
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  req.on('close', () => { clearInterval(timer); clearInterval(ping); });
}

// ---------- HTTP ----------
async function readJson(req) {
  let raw = '';
  for await (const c of req) { raw += c; if (raw.length > 1e6) throw new HttpError(413, '請求過大'); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'JSON 格式錯誤'); }
}

async function api(req, res, url) {
  const [, , a, b, c] = url.pathname.split('/').map(decodeURIComponent); // /api/<a>/<b>/<c>
  const json = (obj, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const post = req.method === 'POST';
  const knownKey = (k) => { if (!(k in loadConfig().services)) throw new HttpError(404, `找不到服務：${k}`); return k; };
  const knownService = (k) => { if (!loadRoutes(loadConfig()).some((r) => r.key === k)) throw new HttpError(404, `未知服務：${k}`); return k; };

  if (req.method === 'GET' && a === 'state') return json(await fullState(url.searchParams.get('refresh') === '1'));
  if (req.method === 'GET' && a === 'logs' && b) { knownService(b); return sseTail(req, res, logFile(b)); }
  if (req.method === 'GET' && a === 'proxy' && b === 'logs') return sseTail(req, res, PROXY_LOG);
  if (post && a === 'proxy' && b === 'renew') { const r = await renewCert(true).catch((e) => { throw new HttpError(502, e.message); }); return json({ ok: true, notAfter: r.notAfter }); }
  if (post && a === 'proxy' && b === 'rebind') { await startProxy(); return json(proxyStatus()); }

  if (post && a === 'services' && !b) return json(await saveService(null, await readJson(req), true), 201);
  if (req.method === 'PUT' && a === 'services' && b && !c) return json(await saveService(knownKey(b), await readJson(req), false));
  if (req.method === 'DELETE' && a === 'services' && b && !c) return json(await removeService(b));
  if (post && a === 'services' && b && c === 'rebuild') { const body = await readJson(req); const key = knownService(b); return json(await exclusive(key, () => rebuildService(key, body.worktree || state.selected[key], !!body.restart)).then(() => ({ ok: true }))); }

  if (post && a === 'services' && b && c) {
    const key = knownService(b);
    const body = await readJson(req);
    const cfg = loadConfig();
    const svc = cfg.services[key];
    if (c === 'select') { // 只記錄下拉選擇，不啟停
      await resolveWorktree(svc?.repo, body.worktree);
      state.selected[key] = body.worktree; saveState(); return json({ ok: true });
    }
    if (c === 'stop') { await exclusive(key, () => stopService(key)); return json({ ok: true }); }
    if (['start', 'restart', 'takeover'].includes(c)) {
      const wt = body.worktree || state.selected[key];
      if (!wt) throw new HttpError(400, '請先選擇 worktree');
      await exclusive(key, async () => {
        // restart / takeover 先停再起；start 遇占用會被 startService 拒絕
        if (c !== 'start') await stopService(key);
        await startService(key, wt);
      });
      return json({ ok: true });
    }
  }
  if (post && a === 'groups' && b && c === 'start') return json(await startGroup(b, await readJson(req)), 202);
  if (post && a === 'groups' && b && c === 'stop') return json(await stopGroup(b));
  if (post && a === 'stacks' && !b) return json(await createStack(await readJson(req)));
  if (req.method === 'PUT' && a === 'stacks' && b && !c) return json(await editStack(b, await readJson(req)));
  if (req.method === 'DELETE' && a === 'stacks' && b && !c) return json(await removeStack(b));
  if (post && a === 'stacks' && b && c === 'start') return json(await startStack(b, await readJson(req)), 202);
  if (post && a === 'stacks' && b && c === 'stop') return json(await stopStack(b));
  throw new HttpError(404, '找不到 API');
}

/**
 * 管理介面請求處理。viaProxy=true 表示從 https://<proxy.host>/devhub 進來（路徑含 /devhub 前綴），
 * 只接受來自 127.0.0.1 的連線。
 */
async function admin(req, res, viaProxy = false) {
  try {
    // 防 DNS rebinding／跨站請求（啟動指令可由網頁設定，等同本機遠端執行）；細節見 security.mjs
    const denied = checkAdminRequest({ method: req.method, headers: req.headers, remoteAddr: req.socket.remoteAddress, viaProxy, port: PORT, httpsPort: HTTPS_PORT, publicHost: PUBLIC_HOST });
    if (denied) throw new HttpError(denied.status, denied.message);
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (viaProxy) { // 管理介面在 /devhub/（頁面以相對路徑呼叫 API，所以 /devhub 需補斜線）
      if (/^\/devhub$/i.test(url.pathname)) { res.writeHead(302, { Location: '/devhub/' + url.search }); return res.end(); }
      url.pathname = url.pathname.slice('/devhub'.length) || '/';
    }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const asset = { '/stackstate.mjs': ['stackstate.mjs', 'text/javascript; charset=utf-8'], '/favicon.svg': ['icon.svg', 'image/svg+xml'], '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'] }[url.pathname];
    if (req.method === 'GET' && asset) {
      res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': 'public, max-age=3600' });
      return res.end(fs.readFileSync(path.join(ROOT, asset[0])));
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(ROOT, 'index.html')));
    }
    throw new HttpError(404, 'Not found');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(e.status || 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message, ...e.extra }));
  }
}

const server = http.createServer((req, res) => admin(req, res, false));

// 開機順序：先起代理（443/80），再起管理 API；代理失敗（例如 443 被占用）也不影響 127.0.0.1:PORT，作為救援入口並在 Proxy 列顯示原因。
// 首次申請憑證可能要等一分鐘，所以最多等 3 秒就先開管理 API（申請在背景繼續）。
const proxyBoot = startProxy().catch((e) => { ps.phase = 'error'; plog(`ERR ${e.message}`); console.error('proxy 啟動失敗：', e.message); });
await Promise.race([proxyBoot, sleep(3000)]);
server.listen(PORT, HOST, () => {
  console.log(`devhub：http://${HOST}:${PORT}${PROXY_ENABLED ? `（或 https://${PUBLIC_HOST}/devhub/）` : ''}`);
  console.log(`設定檔：${SERVICES_FILE}${CONFIG_CREATED ? '（首次啟動，已從 services.example.json 建立）' : ''}`);
  // 背景更新專案名稱；先用快取／路徑名顯示，不阻塞啟動
  loadWorktrees().then(refreshGitlabNames).catch((e) => console.error('更新 GitLab 專案名稱失敗：', e.message));
});
