// 容器服務（Podman／Docker）：全部以 CLI 呼叫，指令一律用參數陣列、不經 shell，零依賴。
// 純邏輯（驗證、參數組裝、輸出解析、就緒判斷）與可注入 exec 的管理器放在一起，供 devhub.mjs 與測試共用。
import path from 'node:path';
import { isSafeRelPath } from './svc.mjs';
import { createHealthTracker, probeOnce, readinessOf, mergeHealth, describeHc, hcOpts } from '../shared/health.mjs';

/** 容器服務的 worktree 佔位值：容器沒有 worktree，這個固定值讓組合的「同 worktree」判斷永遠成立。 */
export const CONTAINER_WT = '(container)';
export const ENGINES = ['podman', 'docker'];
export const KINDS = ['process', 'container', 'compose', 'route'];
const NAME_RE = /^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,127}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PORT_RE = /^(?:(?:\d{1,3}\.){3}\d{1,3}:)?(?:\d{1,5}:)?\d{1,5}(?:\/(?:tcp|udp))?$/;
const TARGET_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const SHELL_FREE_IMAGE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,254}$/;

/** 容器名稱與 compose 專案名稱：只允許 [A-Za-z0-9_.-]，且不得以 - 開頭（避免被當成 CLI 選項）。 */
export const isSafeName = (s) => typeof s === 'string' && NAME_RE.test(s);
export const isImageRef = (s) => typeof s === 'string' && SHELL_FREE_IMAGE_RE.test(s);
export const isContainerKind = (svc) => svc?.kind === 'container' || svc?.kind === 'compose';
/** 只轉送的路由：代理把請求轉到已經在跑的上游，devhub 不啟停任何程式（沒有 cmd、pid、worktree）。 */
export const isRouteKind = (svc) => svc?.kind === 'route';

/** 設定的引擎（containerEngine，預設 podman）；其他值丟錯。 */
export function resolveEngine(cfg) {
  const e = cfg?.containerEngine ?? 'podman';
  if (!ENGINES.includes(e)) throw new Error(`containerEngine 只能是 podman 或 docker：${e}`);
  return e;
}

/** readyCmd 以空白切成參數陣列（不經 shell，不支援引號）；空字串回傳 []。 */
export const splitCommand = (s) => (typeof s === 'string' ? s.trim().split(/\s+/).filter(Boolean) : []);

// ---------- 引擎連不上 ----------
/** CLI 說「連不到引擎」的訊息（docker 各版本、podman、Windows 的 named pipe）。刻意不比對單純的 connection refused：拉映像失敗也會出現。 */
const ENGINE_DOWN_RE = /cannot connect to (the docker daemon|podman)|is the docker daemon running|unable to connect to podman|failed to connect to the docker api|docker daemon is not running|error during connect/i;
export const isEngineDown = (msg) => ENGINE_DOWN_RE.test(String(msg));

/** 帶給介面翻譯的錯誤（admin API 以 status／extra 回應）。 */
const engineError = (message, code, params) => Object.assign(new Error(message), { status: 502, extra: { code, params } });
const lastLine = (s) => String(s).trim().split('\n').at(-1);

// ---------- 參數陣列 ----------
const composeBase = (project, file) => ['compose', '-p', project, ...(file ? ['-f', file] : [])];
export const A = {
  ps: () => ['ps', '-a', '--format', 'json'],
  inspect: (name) => ['inspect', name],
  start: (name) => ['start', name],
  stop: (names, t) => ['stop', '-t', String(t), ...names],
  kill: (names) => ['kill', ...names],
  run: (name, image, extra = []) => ['run', '-d', '--name', name, ...extra, image],
  exec: (name, cmd) => ['exec', name, ...cmd],
  imageInspect: (tag) => ['image', 'inspect', tag],
  /** 只移除指定容器：不加 -f（執行中會失敗）也不加 -v（不碰 volume）。 */
  rm: (name) => ['rm', name],
  logs: (name, tail) => ['logs', '-f', '--tail', String(tail), name],
  logsOnce: (name, tail, since) => ['logs', '--tail', String(tail), ...(since ? ['--since', since] : []), name],
  composeLogsOnce: (project, file, tail, since) => [...composeBase(project, file), 'logs', '--no-color', '--tail', String(tail), ...(since ? ['--since', since] : [])],
  composeUp: (project, file) => [...composeBase(project, file), 'up', '-d'],
  composeLogs: (project, file, tail) => [...composeBase(project, file), 'logs', '-f', '--tail', String(tail)],
  machineList: () => ['machine', 'list', '--format', 'json'],
  machineStart: (name) => ['machine', 'start', ...(name ? [name] : [])],
  machineStop: (name) => ['machine', 'stop', ...(name ? [name] : [])],
  info: () => ['info', '--format', 'json'],
};

/**
 * 標準化 build 設定（比照 compose）：字串 = context；物件 {context, file, args, target}。
 * 有 repo 時路徑相對於 worktree（不可含 ..），否則 context 必須是絕對路徑。只有 context 時存成字串。
 */
export function normalizeBuild(b, hasRepo) {
  const o = typeof b === 'string' ? { context: b } : b;
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('build 必須是 context 路徑字串，或 {context, file, args, target}');
  const extra = Object.keys(o).filter((k) => !['context', 'file', 'args', 'target'].includes(k));
  if (extra.length) throw new Error(`build 不支援欄位：${extra.join('、')}`);
  const context = String(o.context ?? '.').trim() || '.';
  if (hasRepo ? !isSafeRelPath(context) : !path.isAbsolute(context)) throw new Error(hasRepo ? 'build context 必須是 worktree 內的相對路徑（不可含 ..）' : '沒有選專案時，build context 必須是絕對路徑');
  const out = { context };
  const file = String(o.file ?? '').trim();
  if (file) { if (!isSafeRelPath(file)) throw new Error('build file 必須是相對於 context 的路徑（不可含 ..）'); out.file = file; }
  if (o.args !== undefined && o.args !== null) {
    if (typeof o.args !== 'object' || Array.isArray(o.args)) throw new Error('build args 必須是 {名稱: 值} 物件');
    const args = {};
    for (const [k, v] of Object.entries(o.args)) {
      if (!ENV_KEY_RE.test(k)) throw new Error(`build arg 名稱無效：${k}`);
      if (!['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`build arg ${k} 的值必須是文字、數字或布林`);
      args[k] = String(v);
    }
    if (Object.keys(args).length) out.args = args;
  }
  const target = String(o.target ?? '').trim();
  if (target) { if (!TARGET_RE.test(target)) throw new Error('build target 格式無效'); out.target = target; }
  return Object.keys(out).length === 1 ? out.context : out;
}

/** 字串陣列欄位：每項非空白字串並通過 check。 */
function stringList(name, v, check) {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && x.trim())) throw new Error(`${name} 必須是文字陣列（每項一個，不可空白）`);
  const list = v.map((x) => x.trim());
  list.forEach((x) => { const bad = check(x); if (bad) throw new Error(`${name} 格式無效：${x}（${bad}）`); });
  return list.length ? list : undefined;
}

/** volumes 一項：`來源:容器路徑[:選項]`；來源可為具名 volume、絕對路徑或（有 build 時）相對於 worktree 的 ./路徑。 */
const volumeProblem = (v, allowRel) => {
  const [src, dst] = v.split(':');
  if (!src || !dst?.startsWith('/')) return '應為 來源:/容器路徑[:ro]';
  if (src.startsWith('/') || isSafeName(src)) return '';
  if (src.startsWith('.') && allowRel && isSafeRelPath(src)) return '';
  return src.startsWith('.') ? '相對路徑只能搭配 build 使用，且不可含 ..' : '來源必須是 volume 名稱或絕對路徑';
};

// ---------- 設定驗證（由 svc.validateService 呼叫） ----------
/** 驗證並標準化容器／compose 專屬欄位；回傳要合併進服務物件的欄位。 */
export function validateContainerFields(input, kind, services, key) {
  const out = { kind };
  const same = (field, v) => { for (const [k, s] of Object.entries(services)) if (k !== key && s[field] === v) throw new Error(`${field === 'container' ? '容器名稱' : 'compose 專案名稱'}與服務 ${k} 重複：${v}`); };
  if (kind === 'container') {
    const name = typeof input.container === 'string' ? input.container.trim() : '';
    if (!isSafeName(name)) throw new Error('容器名稱只能用英數、底線、點、連字號（不可以 - 開頭，最長 128 字）');
    same('container', name);
    out.container = name;
    const image = (input.image ?? '').trim();
    if (image) { if (!isImageRef(image)) throw new Error('image 格式無效（不可含空白，也不可以 - 開頭）'); out.image = image; }
    if (input.createArgs !== undefined && input.createArgs !== null) {
      if (!Array.isArray(input.createArgs) || !input.createArgs.every((a) => typeof a === 'string' && a.trim())) throw new Error('createArgs 必須是文字陣列（每個參數一項，不可空白）');
      if (input.createArgs.length) out.createArgs = input.createArgs.map((a) => a.trim());
    }
    const hasBuild = input.build !== undefined && input.build !== null && input.build !== '';
    if (hasBuild) out.build = normalizeBuild(input.build, !!(input.repo ?? '').trim());
    const ports = stringList('ports', input.ports, (x) => (PORT_RE.test(x) ? '' : '應為 主機:容器，如 8080:80'));
    if (ports) out.ports = ports;
    const volumes = stringList('volumes', input.volumes, (x) => volumeProblem(x, hasBuild));
    if (volumes) out.volumes = volumes;
    if (input.environment !== undefined && input.environment !== null) {
      const e = input.environment;
      if (typeof e !== 'object' || Array.isArray(e)) throw new Error('environment 必須是 {名稱: 值} 物件');
      const env = {};
      for (const [k, v] of Object.entries(e)) {
        if (!ENV_KEY_RE.test(k)) throw new Error(`環境變數名稱無效：${k}`);
        if (typeof v !== 'string') throw new Error(`環境變數 ${k} 的值必須是文字`);
        env[k] = v;
      }
      if (Object.keys(env).length) out.environment = env;
    }
    if (!image && !hasBuild && (out.createArgs || ports || volumes || out.environment)) throw new Error('設了 createArgs／ports／volumes／environment 就要有 image 或 build（只在容器不存在時用來建立）');
    const readyCmd = (input.readyCmd ?? '').trim();
    if (readyCmd) out.readyCmd = readyCmd;
  } else {
    const project = typeof input.project === 'string' ? input.project.trim() : '';
    if (!isSafeName(project)) throw new Error('compose 專案名稱只能用英數、底線、點、連字號（不可以 - 開頭，最長 128 字）');
    same('project', project);
    out.project = project;
    const file = (input.composeFile ?? '').trim();
    const repo = (input.repo ?? '').trim();
    if (!file) throw new Error('composeFile 不可空白');
    if (repo ? !isSafeRelPath(file) : !path.isAbsolute(file)) throw new Error(repo ? 'composeFile 必須是 worktree 內的相對路徑（不可含 ..）' : '沒有選專案時，composeFile 必須是絕對路徑');
    out.composeFile = file;
  }
  return out;
}

// ---------- 輸出解析 ----------
const lc = (s) => String(s ?? '').toLowerCase();

/** 由 `inspect` 的 JSON 取出狀態（不存在時 exists=false）。 */
export function parseInspect(text) {
  let a;
  try { a = JSON.parse(text); } catch { throw new Error('inspect 輸出不是 JSON'); }
  const c = Array.isArray(a) ? a[0] : a;
  if (!c) return { exists: false, state: 'missing', health: null, hasHealthcheck: false, startedAt: null, labels: {} };
  const st = c.State || {};
  const state = st.Running ? (st.Paused ? 'paused' : 'running') : 'stopped';
  const h = lc(st.Health?.Status ?? st.Healthcheck?.Status);
  const test = c.Config?.Healthcheck?.Test;
  const hasHealthcheck = !!h || (Array.isArray(test) && test.length > 0 && test[0] !== 'NONE');
  const t = st.Running && st.StartedAt && !String(st.StartedAt).startsWith('0001') ? Date.parse(st.StartedAt) : NaN;
  return { exists: true, state, health: ['healthy', 'unhealthy', 'starting'].includes(h) ? h : null, hasHealthcheck, startedAt: Number.isFinite(t) ? t : null, labels: c.Config?.Labels ?? c.Labels ?? {} };
}

/** `image inspect` → {id, labels}；空陣列（映像不存在）回傳 null。 */
export function parseImage(text) {
  let a;
  try { a = JSON.parse(text); } catch { throw new Error('image inspect 輸出不是 JSON'); }
  const c = Array.isArray(a) ? a[0] : a;
  return c ? { id: String(c.Id ?? ''), labels: c.Config?.Labels ?? c.Labels ?? {} } : null;
}

const parseLabels = (l) => (l && typeof l === 'object' ? l : Object.fromEntries(String(l || '').split(',').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)]; })));
const hostPorts = (p) => (Array.isArray(p) ? p.map((x) => x.host_port).filter(Number.isInteger) : [...String(p || '').matchAll(/:(\d+)->/g)].map((m) => Number(m[1])));

/** 解析 `ps -a --format json`（podman 為 JSON 陣列、docker 為逐行 JSON）。 */
export function parsePs(text) {
  const t = String(text).trim();
  if (!t) return [];
  let rows;
  try { rows = t.startsWith('[') ? JSON.parse(t) : t.split('\n').map((l) => JSON.parse(l)); } catch { throw new Error('ps 輸出不是 JSON'); }
  return rows.map((r) => {
    const m = /\((?:health: )?(healthy|unhealthy|starting)\)/.exec(r.Status || '');
    const state = lc(r.State);
    return {
      names: Array.isArray(r.Names) ? r.Names : String(r.Names || '').split(',').filter(Boolean),
      image: r.Image || '', state, status: r.Status || '', health: m ? m[1] : null,
      startedAt: state === 'running' && r.StartedAt > 0 ? r.StartedAt * 1000 : null,
      labels: parseLabels(r.Labels), ports: hostPorts(r.Ports),
    };
  });
}

/** compose 專案的成員（以 compose 標籤比對，podman-compose 與 docker-compose 的標籤都認）。 */
export const composeMembers = (entries, project) => entries.filter((e) => e.labels['com.docker.compose.project'] === project || e.labels['io.podman.compose.project'] === project);

/**
 * 單一容器的服務狀態。running＋port 還沒通或健康檢查中 → starting。
 * @returns {{status:'running'|'starting'|'stopped', health:string|null, startedAt:number|null, exists:boolean}}
 */
export function containerStatus(entry, { portUp = true } = {}) {
  if (!entry) return { status: 'stopped', health: null, startedAt: null, exists: false };
  const up = entry.state === 'running' || entry.state === 'paused';
  if (!up) return { status: 'stopped', health: null, startedAt: null, exists: true };
  return { status: entry.health === 'starting' || !portUp ? 'starting' : 'running', health: entry.health, startedAt: entry.startedAt, exists: true };
}

/** compose 專案的彙總狀態：全部執行 running、部分 partial（n/m）、無 stopped。 */
export function composeStatus(members, { portUp = true } = {}) {
  const up = members.filter((m) => m.state === 'running' || m.state === 'paused');
  const total = members.length;
  const starts = up.map((m) => m.startedAt).filter(Boolean);
  const startedAt = starts.length ? Math.min(...starts) : null;
  const health = up.some((m) => m.health === 'unhealthy') ? 'unhealthy' : null;
  if (!up.length) return { status: 'stopped', health: null, startedAt: null, members: { running: 0, total } };
  if (up.length < total) return { status: 'partial', health, startedAt, members: { running: up.length, total } };
  return { status: up.some((m) => m.health === 'starting') || !portUp ? 'starting' : 'running', health, startedAt, members: { running: up.length, total } };
}

/** podman machine list 輸出 → [{name, running, starting}]；解析失敗回傳空陣列（視為沒有 machine 概念）。 */
export function parseMachines(text) {
  try { return JSON.parse(text).map((m) => ({ name: String(m.Name).replace(/\*$/, ''), running: !!m.Running, starting: !!m.Starting })); } catch { return []; }
}

/** 單一容器就緒判斷（依序：存在、執行中、健康檢查、port、readyCmd；readyOk 為惰性函式，最後才執行）。 */
export async function evaluateReady({ info, port, portUp, readyOk }) {
  if (!info.exists) return { fatal: '容器不存在' };
  if (info.state !== 'running') return { fatal: '容器啟動後結束，請看 Log' };
  if (info.hasHealthcheck && info.health !== 'healthy') return { ok: false, why: `健康檢查 ${info.health || 'starting'}` };
  if (port && !portUp) return { ok: false, why: `port ${port} 尚未監聽` };
  if (readyOk) {
    const r = await readyOk(); // 布林（舊式）或 {ok, why}（統一探測）
    if (r === false || r?.ok === false) return { ok: false, why: r?.why ?? 'readyCmd 尚未通過' };
  }
  return { ok: true };
}

/** compose 就緒判斷：成員全部執行、沒有健康檢查進行中或失敗、port（若設定）已監聽。 */
export function evaluateComposeReady({ members, port, portUp }) {
  if (!members.length) return { fatal: '找不到 compose 成員容器' };
  const up = members.filter((m) => m.state === 'running');
  if (up.length < members.length) return { ok: false, why: `${up.length}/${members.length} 執行中` };
  const bad = members.find((m) => m.health && m.health !== 'healthy');
  if (bad) return { ok: false, why: `${bad.names[0]} 健康檢查 ${bad.health}` };
  if (port && !portUp) return { ok: false, why: `port ${port} 尚未監聽` };
  return { ok: true };
}

/** 輪詢 check() 直到就緒；fatal 立即丟錯，逾時丟出最後一次的原因。 */
export async function waitReady({ check, timeoutSec, label, sleep, now = Date.now, pollMs = 500 }) {
  const end = now() + timeoutSec * 1000;
  let why = '';
  for (;;) {
    const r = await check();
    if (r.fatal) throw new Error(`${label}：${r.fatal}`);
    if (r.ok) return;
    why = r.why || why;
    if (now() >= end) break;
    await sleep(pollMs);
  }
  throw new Error(`${label} 在 ${timeoutSec} 秒內未就緒${why ? `（${why}）` : ''}`);
}

/**
 * 停止容器：`stop -t N` 單一總期限；ctl.force 被設成 true 時改用 `kill`（stop 隨即返回）。
 * @param {{exec:Function, names:string[], timeoutSec:number, ctl:{force:boolean}, pollMs?:number}} o
 */
export async function stopContainers({ exec, names, timeoutSec, ctl = { force: false }, pollMs = 200 }) {
  let killed = false;
  const stopP = exec(A.stop(names, timeoutSec), { timeout: (timeoutSec + 30) * 1000 });
  const iv = setInterval(() => { if (ctl.force && !killed) { killed = true; exec(A.kill(names), { timeout: 30_000 }).catch(() => {}); } }, pollMs);
  try { await stopP; } catch (e) { if (!killed) throw e; } finally { clearInterval(iv); }
  return { forced: killed };
}

/**
 * 容器管理器。exec(engine, args, {timeout, cwd}) 回傳 {stdout}，失敗丟含原因的 Error；其餘 I/O 皆可注入，便於 mock 測試。
 * 快取一份 `ps -a` 快照（預設 2 秒），多個服務、多個分頁輪詢只會呼叫一次引擎。
 */
export function createContainerManager({ exec, getConfig, isListening, startDocker = async () => null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, ttlMs = 2000, errorTtlMs = 15_000, machineTimeoutMs = 180_000 }) {
  const engine = () => resolveEngine(getConfig());
  const x = (args, o) => {
    const name = engine();
    return exec(name, args, o).catch((e) => {
      if (!isEngineDown(e.message)) throw e;
      const detail = lastLine(e.message);
      throw engineError(`連不上容器引擎 ${name}，請確認它已啟動：${detail}`, 'engineDown', { engine: name, detail });
    });
  };
  // 就緒探測（healthcheck，或舊欄位 readyCmd）與程序服務共用同一個追蹤器：starting → healthy／unhealthy
  const tracker = createHealthTracker({ probe: probeOnce, now });
  /** 在容器內執行探測指令（不經 shell，空白分隔）；失敗回傳非 0 code 與原因。 */
  const execIn = (name) => (cmd, timeoutMs) => x(A.exec(name, splitCommand(cmd)), { timeout: timeoutMs }).then(() => ({ code: 0 }), (e) => ({ code: typeof e.code === 'number' ? e.code : 1, out: e.message }));
  const readinessCtx = (svc) => ({ port: svc.port, runExec: execIn(svc.container) });
  let snap = null, snapAt = 0, snapTtl = ttlMs, snapP = null, mach = null, machAt = 0, machTtl = ttlMs, machP = null, busy = null, ensureP = null;

  /** machine 清單（僅 podman；沒有 machine 概念、或 podman 不存在時回傳空陣列）。 */
  async function machines(force = false) {
    if (engine() !== 'podman') return [];
    if (!force && mach && now() - machAt < machTtl) return mach;
    let failed = false; // 引擎不存在／出錯時快取久一點，輪詢不會反覆 spawn
    machP ??= x(A.machineList(), { timeout: 15_000 }).then((r) => parseMachines(r.stdout), () => { failed = true; return []; }).then((m) => { mach = m; machAt = now(); machTtl = failed ? errorTtlMs : ttlMs; return m; }).finally(() => { machP = null; });
    return machP;
  }
  /** 目前使用的 machine（預設取第一個）；沒有則 null。 */
  async function machine(force = false) {
    const m = (await machines(force))[0];
    return m ? { ...m, busy } : null;
  }
  const invalidate = () => { snap = null; mach = null; };

  /** `ps -a` 快照；machine 沒在執行就不呼叫引擎（會卡住或報連線錯誤）。 */
  async function snapshot(force = false) {
    if (!force && snap && now() - snapAt < snapTtl) return snap;
    snapP ??= (async () => {
      const m = (await machines(force))[0];
      if (m && !m.running) return { up: false, entries: [] };
      try { return { up: true, entries: parsePs((await x(A.ps(), { timeout: 15_000 })).stdout) }; } catch (e) { return { up: false, entries: [], error: e.message }; }
    })().then((s) => { snap = s; snapAt = now(); snapTtl = s.error ? errorTtlMs : ttlMs; return s; }).finally(() => { snapP = null; });
    return snapP;
  }

  /** 服務目前狀態（由快照＋port 探測推導）。 */
  async function statusOf(svc) {
    const s = await snapshot();
    const portUp = svc.port ? await isListening(svc.port) : true;
    if (svc.kind === 'compose') return { ...composeStatus(composeMembers(s.entries, svc.project), { portUp }), engineError: s.error };
    const cs = containerStatus(s.entries.find((e) => e.names.includes(svc.container)), { portUp });
    let rd = null, rdError;
    try { rd = readinessOf(svc); } catch (e) { rdError = `設定錯誤：${e.message}`; }
    if (rdError) return { ...cs, health: 'unhealthy', healthError: rdError, engineError: s.error };
    if (cs.status === 'stopped' || !rd) tracker.forget(svc.container);
    else if (cs.status === 'running') { // 探測沒通過前顯示「啟動中」；通過後 healthy，連續失敗達 retries 次為 unhealthy（狀態仍是執行中）
      const h = tracker.observe(svc.container, rd.hc, String(cs.startedAt), readinessCtx(svc), cs.startedAt ?? now());
      return { ...cs, status: h.status === 'starting' ? 'starting' : cs.status, health: mergeHealth(cs.health, h.status), ...(h.status === 'healthy' ? {} : { healthError: h.lastError ?? undefined }), engineError: s.error };
    }
    return { ...cs, engineError: s.error };
  }

  /** 啟動 machine 並等引擎就緒；失敗丟錯（含原因）。 */
  async function startMachine() {
    const [m] = await machines(true);
    if (!m || m.running) return { started: false };
    busy = 'starting';
    try {
      try { await x(A.machineStart(m.name), { timeout: machineTimeoutMs }); } catch (e) { throw new Error(`podman machine 啟動失敗：${e.message}`); }
      const end = now() + machineTimeoutMs;
      for (;;) {
        try { await x(A.info(), { timeout: 15_000 }); break; } catch (e) { if (now() >= end) throw new Error(`podman machine 已啟動，但引擎在 ${machineTimeoutMs / 1000} 秒內未就緒：${e.message}`); await sleep(1000); }
      }
      return { started: true };
    } finally { busy = null; invalidate(); }
  }
  /** Docker 沒在回應就開啟 Docker Desktop／OrbStack，最多等 machineTimeoutMs；開不了或逾時丟出說明怎麼處理的錯誤。 */
  async function startDockerEngine() {
    let down;
    try { await x(A.ps(), { timeout: 15_000 }); return { started: false }; } catch (e) { if (e.extra?.code !== 'engineDown') throw e; down = e; }
    const app = await startDocker();
    if (!app) throw down;
    try {
      const end = now() + machineTimeoutMs;
      for (;;) {
        await sleep(2000);
        try { await x(A.ps(), { timeout: 15_000 }); return { started: true }; } catch {
          const sec = machineTimeoutMs / 1000;
          if (now() >= end) throw engineError(`已開啟 ${app}，但 Docker 引擎在 ${sec} 秒內未就緒，請確認 ${app} 的狀態後再試`, 'engineTimeout', { app, sec });
        }
      }
    } finally { invalidate(); }
  }

  /** 啟動容器前呼叫：podman machine 或 Docker 沒在執行就自動啟動（同時多個呼叫共用同一次啟動）。 */
  const ensureMachine = () => (ensureP ??= (engine() === 'docker' ? startDockerEngine() : startMachine()).finally(() => { ensureP = null; }));

  async function stopMachine() {
    const [m] = await machines(true);
    if (!m) throw new Error('沒有 podman machine');
    if (!m.running) return { stopped: false };
    busy = 'stopping';
    try { await x(A.machineStop(m.name), { timeout: machineTimeoutMs }); } finally { busy = null; invalidate(); }
    return { stopped: true };
  }

  // 引擎連不上的訊息常含「no such file or directory」（socket 不在），不能當成「容器／映像不存在」
  const inspect = async (name) => {
    try { return parseInspect((await x(A.inspect(name), { timeout: 15_000 })).stdout); }
    catch (e) { if (e.extra?.code !== 'engineDown' && /no such|not found|does not exist/i.test(e.message)) return parseInspect('[]'); throw e; }
  };

  /** 映像資訊 {id, labels}；映像不存在回傳 null。 */
  async function imageInfo(tag) {
    try { return parseImage((await x(A.imageInspect(tag), { timeout: 30_000 })).stdout); }
    catch (e) { if (e.extra?.code !== 'engineDown' && /no such|not known|not found|does not exist/i.test(e.message)) return null; throw e; }
  }

  /**
   * 啟動 devhub 建置的容器。只處理有 devhub 標籤（devhub.managed=1 且 devhub.service 相符）的容器：
   * 內容雜湊（devhub.hash）與目前不同就先 `rm`（不加 -f／-v）再重建；沒有標籤的同名容器視為使用者的，丟錯、絕不刪除。
   * @param {{key:string, image:string, hash:string, runArgs:string[]}} m
   */
  async function startManaged(svc, m) {
    const info = await inspect(svc.container);
    if (info.exists) {
      if (info.labels['devhub.managed'] !== '1' || info.labels['devhub.service'] !== m.key) throw new Error(`容器 ${svc.container} 已存在，但不是 devhub 為 ${m.key} 建立的；為避免誤刪，請改 container 名稱或自行移除`);
      if (info.state === 'running') return;
      if (info.labels['devhub.hash'] === m.hash) { await x(A.start(svc.container), { timeout: 60_000 }); return; }
      await x(A.rm(svc.container), { timeout: 60_000 }); // 映像或執行參數已變：移除舊容器重建（volume 不動）
    }
    await x(A.run(svc.container, m.image, m.runArgs), { timeout: 15 * 60_000 });
  }

  /** 啟動服務：container 已存在就 start，不存在且有 image 才 run 建立；compose 執行 up -d；有 managed（build）走 startManaged。 */
  async function start(svc, { composeFile, cwd, managed } = {}) {
    await ensureMachine();
    try {
      if (svc.kind === 'compose') { await x(A.composeUp(svc.project, composeFile), { cwd, timeout: 15 * 60_000 }); return; }
      if (managed) return await startManaged(svc, managed);
      const info = await inspect(svc.container);
      if (info.state === 'running') return;
      const extra = [...(svc.ports || []).flatMap((p) => ['-p', p]), ...Object.entries(svc.environment || {}).flatMap(([k, v]) => ['-e', `${k}=${v}`]), ...(svc.volumes || []).flatMap((v) => ['-v', v]), ...(svc.createArgs || [])];
      if (info.exists) await x(A.start(svc.container), { timeout: 60_000 });
      else if (svc.image) await x(A.run(svc.container, svc.image, extra), { timeout: 15 * 60_000 }); // 含拉取映像，給較長時間
      else throw new Error(`容器 ${svc.container} 不存在，且服務沒有設定 image，無法建立`);
    } finally { invalidate(); }
  }

  /** 停止服務（compose 以成員容器名稱停止，不需要 compose 檔）；回傳是否被強制停止。 */
  async function stop(svc, { timeoutSec, ctl }) {
    const s = await snapshot(true);
    const names = svc.kind === 'compose' ? composeMembers(s.entries, svc.project).filter((e) => e.state === 'running').map((e) => e.names[0]) : [svc.container];
    if (!names.length) return { forced: false };
    try { return await stopContainers({ exec: (a, o) => x(a, o), names, timeoutSec, ctl }); } finally { invalidate(); }
  }

  /** 等服務就緒（port／健康檢查／readyCmd，逾時秒數由呼叫端給）。 */
  function ready(svc, label, timeoutSec) {
    const check = async () => {
      const portUp = svc.port ? await isListening(svc.port) : true;
      if (svc.kind === 'compose') return evaluateComposeReady({ members: composeMembers((await snapshot(true)).entries, svc.project), port: svc.port, portUp });
      const rd = readinessOf(svc); // 設定錯誤會丟出，由 waitReady 顯示
      const readyOk = rd ? () => probeOnce(rd.hc, { ...readinessCtx(svc), timeoutMs: hcOpts(rd.hc).timeoutSec * 1000 }).then((r) => (r.ok ? { ok: true } : { ok: false, why: `${describeHc(rd.hc, svc.port)} ${r.error}` })) : null;
      return evaluateReady({ info: await inspect(svc.container), port: svc.port, portUp, readyOk });
    };
    return waitReady({ check, timeoutSec, label, sleep, now });
  }

  /** Log 串流用的指令（由呼叫端 spawn）。 */
  const logCommand = (svc, tail, composeFile) => ({ cmd: engine(), args: svc.kind === 'compose' ? A.composeLogs(svc.project, composeFile, tail) : A.logs(svc.container, tail) });

  /** 一次性取得 Log 文字（CLI 用；stdout 與 stderr 合併）。 */
  async function logsOnce(svc, { tail, since, composeFile, cwd }) {
    const args = svc.kind === 'compose' ? A.composeLogsOnce(svc.project, composeFile, tail, since) : A.logsOnce(svc.container, tail, since);
    const r = await x(args, { cwd, timeout: 30_000 });
    return `${r.stdout || ''}${r.stderr || ''}`;
  }

  return { engine, imageInfo, logsOnce, machine, snapshot, statusOf, startMachine, ensureMachine, stopMachine, start, stop, ready, logCommand, invalidate, inspect };
}
