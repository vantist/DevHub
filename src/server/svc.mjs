// 服務設定驗證與 prestart 判斷／執行（純邏輯，檔案系統與外部指令皆可注入以便測試）。
import { mergeResponseHeaders } from './proxy.mjs';
import { KINDS, validateContainerFields } from './container.mjs';
import { validateEnvRefs, envReferrers } from './envref.mjs';
import { parseDependsOn, dependsOnForStore, normalizeHealthcheck, orderByDeps } from '../shared/health.mjs';
import { normalizeServiceWorktreeInit } from './worktreeinit.mjs';
import { normalizeRestartAt } from './schedule.mjs';
import { normalizeEnvFile, envFileForStore, normalizeRequires, isMaskedValue } from './repro.mjs';

const KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const WHEN = ['always', 'changed'];

/** 相對路徑必須留在 worktree 內：不可為絕對路徑（含 Windows 的 `C:\`、`\\server` 與開頭反斜線）、不可含 `..` 區段或 NUL。 */
export const isSafeRelPath = (p) => typeof p === 'string' && !/^[/\\]|^[A-Za-z]:|\0/.test(p) && !p.split(/[\\/]/).includes('..');

/** 標準化 prestart 步驟並驗證；回傳乾淨的步驟陣列，錯誤丟 Error（訊息可直接顯示在編輯器）。 */
export function normalizePrestart(steps) {
  if (steps === undefined || steps === null) return [];
  if (!Array.isArray(steps)) throw new Error('prestart 必須是步驟清單');
  return steps.map((s, i) => {
    const n = `prestart 第 ${i + 1} 步`;
    const cmd = typeof s?.cmd === 'string' ? s.cmd.trim() : '';
    if (!cmd) throw new Error(`${n}：cmd 不可空白`);
    const cwd = (s.cwd ?? '').trim();
    if (cwd && !isSafeRelPath(cwd)) throw new Error(`${n}：cwd 必須是 worktree 內的相對路徑`);
    if (!WHEN.includes(s.when)) throw new Error(`${n}：when 必須是 always 或 changed`);
    const out = { cmd, when: s.when };
    if (cwd) out.cwd = cwd;
    if (s.when === 'changed') {
      const watch = (Array.isArray(s.watch) ? s.watch : []).map((w) => String(w).trim()).filter(Boolean);
      if (!watch.length) throw new Error(`${n}：when=changed 需要至少一個 watch 路徑`);
      if (!watch.every(isSafeRelPath)) throw new Error(`${n}：watch 必須是 worktree 內的相對路徑`);
      out.watch = watch;
    }
    return out;
  });
}

/**
 * 驗證並標準化一個服務設定。
 * @param {Record<string,object>} services 目前全部服務
 * @param {{key:string, [k:string]:any}} input 編輯器送來的內容
 * @param {{isNew:boolean, orcaRepos?:string[], devhubPorts?:number[]}} opt devhubPorts：devhub 自己的管理、HTTPS、HTTP port，listen 不可與之相同
 * @returns {object} 可直接寫入 services.json 的服務物件（不含 key）
 */
export function validateService(services, input, { isNew, orcaRepos = null, devhubPorts = [4999, 443, 80] }) {
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (!KEY_RE.test(key)) throw new Error('key 只能用英數、底線、連字號，且以英文字母開頭（最長 40 字）');
  if (isNew && Object.hasOwn(services, key)) throw new Error(`key 重複：${key}`);
  if (!isNew && !Object.hasOwn(services, key)) throw new Error(`找不到服務：${key}`);

  // 顯示用的遮蔽值（***）不可存回：編輯要用 reveal 取得的原值，否則會把真實秘密蓋成 ***
  for (const [field, obj] of [['env', input.env], ['environment', input.environment], ['build.args', input.build?.args]]) {
    for (const [k, v] of Object.entries(obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {})) {
      if (isMaskedValue(v)) throw new Error(`${field}.${k} 的值是遮蔽後的 ***（/api/state 與 service show 預設遮蔽秘密）：請用 devhub service show ${key} --reveal（API：GET /api/state?reveal=1）取得原值再編輯，或直接填入真實值`);
    }
  }

  const kind = input.kind ?? 'process';
  if (!KINDS.includes(kind)) throw new Error(`kind 只能是 ${KINDS.join('、')}`);
  const isProc = kind === 'process', isRoute = kind === 'route';
  if (isRoute) for (const f of ROUTE_ONLY_REJECTS) if (!isBlank(input[f])) throw new Error(`${f} 不能用在只轉送的路由（kind: "route"）：devhub 不啟動任何程式，只把請求轉到已經在跑的上游；要由 devhub 啟動請改用程序或容器服務`);
  // 代理路由是選填的（例如 postgres 這類 TCP 服務、背景 worker 只顯示 port）；只轉送的路由必填
  const path = typeof input.path === 'string' ? input.path.trim() : '';
  const hasRoute = isRoute || path !== '';
  const host = typeof input.host === 'string' ? input.host.trim().toLowerCase() : '';
  if (host && !HOST_RE.test(host)) throw new Error('host 必須是主機名稱（如 api 或 api.dev.localhost），只能用英數、連字號與 .');
  // 額外 listener 的 port（null＝主 listener）；範圍等驗證在 validateUpstream
  const listen = isSet(input.listen) ? Number(input.listen) : null;
  // 宣告 host 或 listen 時 path 可用 "/" 代表該主機名稱／listener 底下全部路徑
  const pathOk = path === '/' ? !!host || listen !== null : path.length >= 2 && !path.endsWith('/');
  if ((hasRoute || (isSet(input.path) && typeof input.path !== 'string')) && (!path.startsWith('/') || !pathOk || /[\s?#]/.test(path))) throw new Error('path 必須以 / 開頭、不可含空白或 ?#、不可以 / 結尾（只有設了 host 或 listen 才能用單獨的 /）');
  if (/^\/devhub(\/|$)/i.test(path)) throw new Error('/devhub 保留給 devhub 管理介面，不能當作服務路徑');
  const hasPort = isProc || isRoute || (input.port !== undefined && input.port !== null && input.port !== '');
  const port = hasPort ? Number(input.port) : undefined;
  if (hasPort && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('port 必須是 1 到 65535 的整數');
  if (path && !hasPort) throw new Error('設了 path 就必須有 port（代理要轉送到哪個 port）');
  for (const [k, s] of Object.entries(services)) {
    if (k === key) continue;
    // 各 listener 各自比對路由，只有同 listen + host + path 才衝突
    if (path && s.path && s.path.toLowerCase() === path.toLowerCase() && (s.host || '').toLowerCase() === host && (isSet(s.listen) ? Number(s.listen) : null) === listen) throw new Error(`path 與服務 ${k} 衝突：${s.path}${host ? `（host ${host}）` : ''}${listen !== null ? `（listen ${listen}）` : ''}`);
    // 只轉送的路由不占用 port（上游由別人啟動）：多條路由可指向同一個上游，也可指向另一個服務的 port
    if (hasPort && !isRoute && s.kind !== 'route' && s.port === port) throw new Error(`port 與服務 ${k} 衝突：${port}`);
  }

  const cmd = typeof input.cmd === 'string' ? input.cmd.trim() : '';
  if (isProc && !cmd) throw new Error('cmd 不可空白');
  const repo = (input.repo ?? '').trim();
  if (repo && orcaRepos && !orcaRepos.includes(repo)) throw new Error(`找不到這個專案（Orca 沒有，設定的 repos 也沒有）：${repo}`);
  const cwd = (input.cwd ?? '').trim();
  if (isProc && !isSafeRelPath(cwd)) throw new Error('cwd 必須是 worktree 內的相對路徑（不可含 ..）');

  const env = {};
  for (const [k, v] of Object.entries(input.env || {})) {
    if (!ENV_KEY_RE.test(k)) throw new Error(`環境變數名稱無效：${k}`);
    if (typeof v !== 'string') throw new Error(`環境變數 ${k} 的值必須是文字`);
    env[k] = v;
  }


  const routeExtra = hasRoute ? validateRouteOptions(input, { stripPrefix: !!input.stripPrefix, host }) : {};
  Object.assign(routeExtra, validateUpstream(input, { hasRoute, port, devhubPorts }));
  // devhub 自己的 listener 綁在 127.0.0.1：轉到同號 port 的 127.0.0.1（或可能解析成它的 localhost）會轉回 devhub
  if (isRoute && (devhubPorts.includes(port) || Object.values(services).some((s) => s.listen === port)) && routeExtra.upstreamHost !== '::1') throw new Error(`port ${port} 是 devhub 自己的 port，轉送到 127.0.0.1 會轉回 devhub：上游請綁 [::1]，並設 upstreamHost: "::1"`);
  if (listen !== null && Object.entries(services).some(([k, s]) => k !== key && s.kind === 'route' && s.port === listen && s.upstreamHost !== '::1')) throw new Error(`listen ${listen} 會讓同號上游的路由轉回 devhub，請先調整該路由的 upstreamHost 或 port`);
  if (!hasRoute) { const refs = envReferrers(services, key).filter((k) => k !== key); if (refs.length) throw new Error(`服務 ${refs.join('、')} 的 env 引用了這個服務的對外網址（\${service:${key}.…}），不能拿掉 path`); }
  const out = isProc ? { ...(hasRoute ? { path } : {}), port, stripPrefix: !!input.stripPrefix } : isRoute ? { kind, path, port, stripPrefix: !!input.stripPrefix } : { ...validateContainerFields(input, kind, services, key), ...(hasRoute ? { path, stripPrefix: !!input.stripPrefix } : {}), ...(hasPort ? { port } : {}) };
  for (const f of ['label', 'role']) { const v = (input[f] ?? '').trim(); if (v.length > 60) throw new Error(`${f} 過長（上限 60 字）`); if (v) out[f] = v; }
  if (repo) out.repo = repo;
  if (input.stopTimeoutSec !== undefined && input.stopTimeoutSec !== null && input.stopTimeoutSec !== '') {
    const t = Number(input.stopTimeoutSec);
    if (!Number.isInteger(t) || t < 1 || t > 300) throw new Error('stopTimeoutSec 必須是 1 到 300 的整數（秒）');
    out.stopTimeoutSec = t;
  }
  if (input.remote && String(input.remote).trim()) out.remote = String(input.remote).trim();
  Object.assign(out, routeExtra);
  if (isRoute) return out;
  const restartAt = normalizeRestartAt(input.restartAt); // 程序、容器、compose 都可定時重啟
  if (restartAt) out.restartAt = restartAt;
  const deps = dependsOnForStore(parseDependsOn(input.dependsOn, key));
  if (deps) {
    out.dependsOn = deps;
    orderByDeps([key], { ...services, [key]: out }); // 依賴必須存在且不可循環（錯誤訊息含路徑）
  }
  if (!isProc) {
    for (const f of ['envFile', 'requires', 'worktreeInit']) if (input[f] !== undefined && input[f] !== null && input[f] !== '' && !(typeof input[f] === 'object' && !Object.keys(input[f]).length)) throw new Error(`${f} 只能用在程序服務（容器請用 environment；工具版本由映像決定；容器沒有 worktree）`);
    const hc = normalizeHealthcheck(input.healthcheck);
    if (hc) {
      if (kind === 'compose') throw new Error('compose 服務的健康檢查請寫在 compose 檔（devhub 讀取其結果），不能在這裡設 healthcheck');
      if (out.readyCmd) throw new Error('readyCmd 是 healthcheck.exec 的舊寫法，兩者擇一（建議只用 healthcheck）');
      if ((hc.http || hc.tcp === true) && !hasPort) throw new Error('容器的 healthcheck.http／tcp 從主機探測已發布的 port，請設定 port（或用 healthcheck.exec 在容器內執行）');
      out.healthcheck = hc;
    }
    return out;
  }
  const healthcheck = normalizeHealthcheck(input.healthcheck);
  if (healthcheck) out.healthcheck = healthcheck;
  const envFile = envFileForStore(normalizeEnvFile(input.envFile));
  if (envFile) out.envFile = envFile;
  const requires = normalizeRequires(input.requires);
  if (requires) out.requires = requires;
  const wti = normalizeServiceWorktreeInit(input.worktreeInit);
  if (wti) out.worktreeInit = wti;
  out.cwd = cwd;
  out.cmd = cmd;
  validateEnvRefs(env, { ...services, [key]: out });
  if (Object.keys(env).length) out.env = env;
  const prestart = normalizePrestart(input.prestart);
  if (prestart.length) out.prestart = prestart;
  return out;
}

/** 只轉送的路由用不到的欄位：填了就報錯，避免以為 devhub 會啟動或監看什麼。 */
const ROUTE_ONLY_REJECTS = ['cmd', 'cwd', 'repo', 'readyCmd', 'container', 'composeFile', 'environment', 'build', 'env', 'envFile', 'requires', 'prestart', 'worktreeInit', 'healthcheck', 'dependsOn', 'restartAt', 'stopTimeoutSec', 'remote'];
const isBlank = (v) => v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v).length);

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/** 標頭操作 `{名稱: 值|null}`；回應標頭另可用 `[{from,to}]` 做子字串替換（allowSubs）。 */
function validateHeaderOps(v, field, allowSubs = false) {
  if (v === undefined || v === null || !Object.keys(v).length) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`${field} 必須是 {標頭名稱: 值或 null} 物件`);
  for (const [n, val] of Object.entries(v)) {
    if (!/^[A-Za-z0-9-]+$/.test(n)) throw new Error(`${field} 的標頭名稱無效：${n}`);
    if (allowSubs && Array.isArray(val)) {
      if (!val.every((x) => x && typeof x.from === 'string' && x.from && typeof x.to === 'string' && !/[\r\n]/.test(x.to))) throw new Error(`${field}.${n} 的子字串替換必須是 [{from,to}] 清單（from 不可空白）`);
      continue;
    }
    if (val !== null && (typeof val !== 'string' || /[\r\n]/.test(val))) throw new Error(`${field}.${n} 必須是不含換行的文字、null（移除）${allowSubs ? '或 [{from,to}]（子字串替換）' : ''}`);
  }
  return v;
}

/** 路由進階選項（全部選填；沒設就不寫入，行為與過去相同）。 */
function validateRouteOptions(input, { stripPrefix, host }) {
  const out = {};
  if (host) out.host = host;
  const rp = input.rewritePrefix;
  if (rp !== undefined && rp !== null && rp !== '') {
    if (typeof rp !== 'string' || !rp.startsWith('/') || /[\s?#]/.test(rp)) throw new Error('rewritePrefix 必須以 / 開頭、不可含空白或 ?#');
    if (stripPrefix) throw new Error('stripPrefix 與 rewritePrefix 擇一使用（stripPrefix 等同改寫成 /）');
    out.rewritePrefix = rp;
  }
  const rq = validateHeaderOps(input.requestHeaders, 'requestHeaders'); if (rq) out.requestHeaders = rq;
  // 舊欄位 rewriteHeaders 併入 responseHeaders（寫回時只留新欄位）
  const rs = validateHeaderOps(mergeResponseHeaders(input), 'responseHeaders', true); if (rs) out.responseHeaders = rs;
  if (input.changeOrigin) out.changeOrigin = true;
  if (input.xForwarded === false) out.xForwarded = false;
  if (input.timeout !== undefined && input.timeout !== null && input.timeout !== '') {
    const t = Number(input.timeout);
    if (!Number.isFinite(t) || t < 1 || t > 3600) throw new Error('timeout 必須是 1 到 3600 的數字（秒，上游多久沒有資料就回 504）');
    out.timeout = t;
  }
  return out;
}

/** 代理只轉送到本機：開放任意主機會讓代理變成對外跳板。 */
export const UPSTREAM_HOSTS = ['127.0.0.1', '::1', 'localhost'];
const isSet = (v) => v !== undefined && v !== null && v !== '';

/** 上游位址 upstreamHost 與額外 listener 的 listen（全部選填；沒設就不寫入）。 */
function validateUpstream(input, { hasRoute, port, devhubPorts }) {
  const out = {};
  if (isSet(input.upstreamHost)) {
    const h = String(input.upstreamHost).trim().toLowerCase();
    if (!UPSTREAM_HOSTS.includes(h)) throw new Error(`upstreamHost 只能是 ${UPSTREAM_HOSTS.join('、')}`);
    out.upstreamHost = h;
  }
  if (isSet(input.listen)) {
    const l = Number(input.listen);
    if (!hasRoute) throw new Error('設了 listen 就必須有 path（額外 listener 依 path 轉送）');
    if (!Number.isInteger(l) || l < 1024 || l > 65535) throw new Error('listen 必須是 1024 到 65535 之間的整數');
    if (devhubPorts.includes(l)) throw new Error(`listen 與 devhub 自己的 port 衝突：${l}`);
    // 額外 listener 綁 127.0.0.1:<listen>；轉回 127.0.0.1（或可能解析成它的 localhost）的同號 port 會轉給自己
    if (l === port && (out.upstreamHost ?? '127.0.0.1') !== '::1') throw new Error(`listen 與 port 相同（${l}）會轉回自己：後端請綁 [::1]，並設 upstreamHost: "::1"`);
    out.listen = l;
  }
  return out;
}

/** 哪些組合以服務 key 為成員。 */
export function serviceReferrers(stacks, key) {
  return Object.keys(stacks).filter((n) => stacks[n].includes(key));
}

/**
 * 該步驟這次要不要跑。
 * always：一律跑；changed：沒有上次成功紀錄（含換了 worktree）、git HEAD 不同、
 * 或 watch 路徑下有檔案比上次成功時間新就跑。
 * @param {{when:string}} step
 * @param {{at:number, head:string|null}|undefined} last 上次成功紀錄
 * @param {{head:string|null, newest:number}} now 目前 HEAD 與 watch 範圍內最新的 mtime（毫秒）
 */
export function shouldRunPrestart(step, last, now, force = false) {
  if (force || step.when === 'always') return true;
  if (!last) return true;
  if (last.head !== now.head) return true;
  return now.newest > last.at;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'bin', 'obj']);
const globToRe = (g) => new RegExp('^' + g.split('**').map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('.*') + '$');

/**
 * 掃描 watch 路徑（資料夾遞迴、檔案或含 * 的 glob），回傳最新的 mtime（毫秒）；沒有檔案回傳 0。
 * @param {string} root worktree 路徑
 * @param {string[]} patterns 相對 root 的路徑
 * @param {{list:(dir:string)=>{name:string,isDir:boolean}[], mtime:(p:string)=>number}} fsx 檔案系統（可注入）
 */
export function newestMtime(root, patterns, fsx) {
  let newest = 0;
  const walk = (rel, onFile) => {
    let entries;
    try { entries = fsx.list(rel ? `${root}/${rel}` : root); } catch { return; }
    for (const e of entries) {
      if (e.isDir) { if (!SKIP_DIRS.has(e.name)) walk(rel ? `${rel}/${e.name}` : e.name, onFile); }
      else onFile(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  const take = (rel) => { try { newest = Math.max(newest, fsx.mtime(`${root}/${rel}`)); } catch { /* 檔案剛被刪掉就略過 */ } };
  for (const p of patterns) {
    if (/[*?]/.test(p)) { const re = globToRe(p); walk('', (f) => re.test(f) && take(f)); continue; }
    const clean = p.replace(/\/+$/, '');
    try { newest = Math.max(newest, fsx.mtime(`${root}/${clean}`)); } catch { continue; } // 不存在
    walk(clean, take); // 若 p 是檔案，list 會失敗而直接略過（上面已取過 mtime）
  }
  return newest;
}

/**
 * 依序執行 prestart；任一步失敗即中止並丟出帶步驟資訊的錯誤。成功才寫入紀錄。
 * @param {object} o
 * @param {object[]} o.steps 已標準化的步驟
 * @param {string} o.keyPrefix 紀錄 key 前綴（worktree + 服務）
 * @param {boolean} [o.force] 強制全部執行
 * @param {()=>Promise<string|null>} o.getHead 取得 git HEAD
 * @param {(patterns:string[])=>number} o.newest watch 範圍最新 mtime
 * @param {Record<string,{at:number,head:string|null}>} o.records 紀錄表（會被更新）
 * @param {(step:object, i:number)=>Promise<number>} o.exec 執行步驟，回傳 exit code
 * @param {()=>number} o.now 目前時間（毫秒）
 * @param {(i:number, n:number, step:object)=>void} [o.onStep]
 * @returns {Promise<{ran:number[], skipped:number[]}>}
 */
export async function runPrestart({ steps, keyPrefix, force = false, getHead, newest, records, exec, now, onStep = () => {} }) {
  const head = steps.some((s) => s.when === 'changed') ? await getHead() : null;
  const ran = [], skipped = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const rk = `${keyPrefix}#${i}:${s.cmd}`; // 指令改了就視為新步驟
    const run = shouldRunPrestart(s, records[rk], { head, newest: s.when === 'changed' ? newest(s.watch) : 0 }, force);
    if (!run) { skipped.push(i); continue; }
    onStep(i, steps.length, s);
    const startedAt = now(); // 以開始時間記錄：建置期間才改的檔案下次仍會被視為較新
    const code = await exec(s, i);
    if (code !== 0) throw Object.assign(new Error(`prestart 第 ${i + 1}/${steps.length} 步失敗（exit ${code}）：${s.cmd}`), { step: i, code });
    records[rk] = { at: startedAt, head };
    ran.push(i);
  }
  return { ran, skipped };
}
