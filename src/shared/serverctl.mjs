// devhub server 指令的邏輯：從 CLI 所在的根目錄（plugin 目錄或 clone 目錄）背景啟動、停止、查詢 devhub 伺服器。零依賴。
// 單一實例靠「管理 API port 有沒有 devhub 回應」加「server.json（pid、root、version、startedAt）」判斷；
// 外部相依（HTTP、spawn、平台層）都可注入，測試不必真的起程序。進入點是 cli.mjs 的 `devhub server`。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sanitizeEnv, readEnvPassthrough, SERVER_OWN } from './cleanenv.mjs';
import { ROOT } from './paths.mjs';
import { plat } from './platform.mjs';
import { configPath, ensureConfig } from './config.mjs';
import { writeJsonAtomic } from './lib.mjs';
import { tokenHeader, withServerSetting } from './admintoken.mjs';
import { coreDiffers, needsMigration } from './release.mjs';
import { assertNotNewer, SchemaTooNewError } from '../server/migrate.mjs';
import { prepareRuntime, cleanupRuntimes, runtimeDirOf, runtimeHashOf, hashSource } from './runtime.mjs';
export { hashSource };

/** 這份程式碼所在的根目錄（plugin 目錄或 clone 目錄）。 */
export { ROOT };
/** 等管理 API 就緒的上限；首次啟動可能要等代理初始化。 */
export const START_TIMEOUT_MS = 30_000;
/** 優雅停止的期限；逾時改強制結束（devhub 本身沒有 stopTimeoutSec，沿用服務的預設 10 秒）。 */
export const STOP_GRACE_MS = 10_000;
const LOG_ROTATE_BYTES = 1024 * 1024;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeReal = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/** server 指令的失敗：kind 'fail'（一般失敗）、'busy'（管理 API port 被非 devhub 程序占用）、'down'（沒有在執行）、'unknown'（無法判定 port 上是不是 devhub）。 */
export class ServerError extends Error {
  constructor(message, kind = 'fail') { super(message); this.kind = kind; }
}

/** 設定目錄內的檔案：server.json（實例記錄）、server.log（輸出）；設定目錄跟著 DEVHUB_CONFIG 走。 */
export function serverPaths(env = process.env) {
  const config = configPath(env), dir = path.dirname(config);
  return { dir, config, file: path.join(dir, 'server.json'), log: path.join(dir, 'server.log'), state: path.join(dir, 'state'), runtime: runtimeDirOf(dir) };
}

/** 管理 API 的 port：取自 DEVHUB_URL（與其他指令一致），預設 4999。 */
export function managementPort(env = process.env) {
  let u;
  try { u = new URL(env.DEVHUB_URL || 'http://127.0.0.1:4999'); } catch { throw new ServerError(`DEVHUB_URL 格式錯誤：${env.DEVHUB_URL}`); }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) throw new ServerError(`DEVHUB_URL 只能是本機 http 位址（127.0.0.1 或 localhost）：${env.DEVHUB_URL}`);
  return Number(u.port || 80);
}

// ---------- server.json ----------
/** 讀 server.json；不存在或格式不符回傳 null（視為沒有記錄）。 */
export function readServerInfo(file) {
  let j;
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const ok = j && Number.isInteger(j.pid) && j.pid > 0 && typeof j.root === 'string' && typeof j.version === 'string' && Number.isFinite(j.startedAt);
  if (!ok) return null;
  // 舊版記錄只有 root：來源與執行位置相同
  return { pid: j.pid, root: j.root, sourceRoot: typeof j.sourceRoot === 'string' ? j.sourceRoot : j.root, runtimeRoot: typeof j.runtimeRoot === 'string' ? j.runtimeRoot : j.root, version: j.version, startedAt: j.startedAt };
}
/** 寫 server.json：root 是實際執行的目錄（= runtimeRoot，保留給舊版讀取）；sourceRoot 是 plugin／clone 的來源目錄。 */
export function writeServerInfo(file, info) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const runtimeRoot = info.runtimeRoot ?? info.root;
  writeJsonAtomic(file, { pid: info.pid, root: runtimeRoot, sourceRoot: info.sourceRoot ?? runtimeRoot, runtimeRoot, version: info.version, startedAt: info.startedAt }, { mode: 0o600 });
}
export function clearServerInfo(file) {
  try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}

/** 根目錄的 package.json 版本。 */
export function readVersion(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; } catch { return 'unknown'; }
}

// ---------- autoStart（services.json 頂層 server.autoStart，預設 false） ----------
/** @param {object} raw services.json 解析後的內容 */
export const autoStartOf = (raw) => raw?.server?.autoStart === true;
/** 回傳設定了 server.autoStart 的新設定物件（其餘欄位不動）。 */
export const withAutoStart = (raw, on) => ({ ...raw, server: { ...(raw?.server && typeof raw.server === 'object' ? raw.server : {}), autoStart: !!on } });

/** 讀設定檔的 autoStart；檔案不存在或壞掉都視為關閉（hook 不可因此出錯）。 */
export function readAutoStart(config) {
  try { return autoStartOf(JSON.parse(fs.readFileSync(config, 'utf8'))); } catch { return false; }
}
/** 寫設定檔的 autoStart（沒有設定檔時先從範例建立，與伺服器首次啟動一致）。 */
export function setAutoStart(config, on, root = ROOT) {
  ensureConfig({ file: config, example: path.join(root, 'config', 'services.example.json') });
  let raw;
  try { raw = JSON.parse(fs.readFileSync(config, 'utf8')); } catch (e) { throw new ServerError(`設定檔不是有效的 JSON，未修改：${config}（${e.message}）`); }
  try { assertNotNewer('config', raw, config); } catch (e) { if (e instanceof SchemaTooNewError) throw new ServerError(e.message); throw e; } // 較新版寫的設定：不改
  writeJsonAtomic(config, withAutoStart(raw, on), { mode: 0o600 });
}

/** 讀設定檔的 server.<key>（檔案不存在或壞掉回 undefined）。 */
export function readServerSetting(config, key) {
  try { return JSON.parse(fs.readFileSync(config, 'utf8'))?.server?.[key]; } catch { return undefined; }
}
/** 寫設定檔的 server.<key>（requireToken、adminViaProxy 等；沒有設定檔時先從範例建立，壞掉的設定檔不改）。 */
export function setServerSetting(config, key, value, root = ROOT) {
  ensureConfig({ file: config, example: path.join(root, 'config', 'services.example.json') });
  let raw;
  try { raw = JSON.parse(fs.readFileSync(config, 'utf8')); } catch (e) { throw new ServerError(`設定檔不是有效的 JSON，未修改：${config}（${e.message}）`); }
  try { assertNotNewer('config', raw, config); } catch (e) { if (e instanceof SchemaTooNewError) throw new ServerError(e.message); throw e; }
  writeJsonAtomic(config, withServerSetting(raw, key, value), { mode: 0o600 });
}

// ---------- 偵測 ----------
/** GET 本機管理 API，回傳 {status, json}（非 JSON 時 json 為 null）；連線錯誤原樣 reject。 */
export function httpGetJson(port, p, timeoutMs = 3000, env = process.env) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port, path: p, headers: { 'X-Devhub': '1', ...tokenHeader(env) }, timeout: timeoutMs }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { raw += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(raw); } catch { /* 不是 JSON：只用狀態碼 */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('逾時'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
  });
}

/** 判斷 port 時，逾時或連線錯誤的總重試時間（含最後一次請求）；伺服器忙碌或剛啟動時給它回應的機會。 */
export const PROBE_BUDGET_MS = 3000;
/** 單次請求的逾時；總時間受 PROBE_BUDGET_MS 限制。 */
const PROBE_ATTEMPT_MS = 1000;
const PROBE_RETRY_MS = 150;

/**
 * 判斷管理 API port 上是誰：{kind:'none'}（沒人監聽）、{kind:'other'}（明確回應且不是 devhub）、
 * {kind:'devhub', info}（info 為伺服器自報的 pid／root／version／startedAt；舊版伺服器沒有 /api/server，info 為 null）、
 * {kind:'unknown'}（有程序監聽，但在 budgetMs 內一直逾時或連線失敗：可能是剛啟動或忙碌，不可當成「非 devhub」）。
 * 逾時與連線錯誤（ETIMEDOUT、ECONNRESET 等）會重試；ECONNREFUSED／EHOSTUNREACH 表示沒人監聽，直接回 none。
 * 只看 port 上的 HTTP 回應，不依賴 cwd 或任何路徑。
 */
export async function probe(port, get = httpGetJson, { budgetMs = PROBE_BUDGET_MS, retryMs = PROBE_RETRY_MS, now = Date.now } = {}) {
  const end = now() + budgetMs;
  const attempt = (p) => get(port, p, Math.max(200, Math.min(PROBE_ATTEMPT_MS, end - now())));
  for (;;) {
    let r;
    try { r = await attempt('/api/server'); }
    catch (e) {
      if (['ECONNREFUSED', 'EHOSTUNREACH'].includes(e.code)) return { kind: 'none' };
      if (now() + retryMs >= end) return { kind: 'unknown' };
      await sleep(retryMs);
      continue;
    }
    if (r.status === 200 && r.json?.devhub === true) {
      const { pid, root, version, startedAt } = r.json;
      // 舊版伺服器沒有 sourceRoot／runtimeRoot：兩者都等於 root
      // coreVersion／coreHash：舊版伺服器沒有（null＝未知，更新一律視為要重啟）
      return { kind: 'devhub', info: { pid, root, sourceRoot: r.json.sourceRoot ?? root, runtimeRoot: r.json.runtimeRoot ?? root, version, startedAt, coreVersion: r.json.coreVersion ?? null, coreHash: r.json.coreHash ?? null, apiVersion: r.json.apiVersion ?? null, configSchema: r.json.configSchema ?? null, stateSchema: r.json.stateSchema ?? null } };
    }
    // 明確回應但不是 devhub 的新版格式：舊版 devhub 沒有 /api/server，改看 /api/state
    try { r = await attempt('/api/state'); } catch { return { kind: 'unknown' }; }
    return r.status === 200 && Array.isArray(r.json?.services) ? { kind: 'devhub', info: null } : { kind: 'other' };
  }
}

/** 伺服器啟動檔：根目錄的 devhub.mjs（長期入口），以及目錄整理後它轉呼叫的 src/server/main.mjs；兩個都認。 */
const ENTRY_FILES = ['devhub.mjs', 'src/server/main.mjs'];
/** 命令列是否執行 dirs 其中一個目錄（含其 realpath）下的伺服器啟動檔。 */
export function runsDevhubFrom(cmd, dirs) {
  const c = String(cmd ?? '');
  return dirs.filter(Boolean).some((d) => [d, safeReal(d)].some((x) => ENTRY_FILES.some((e) => c.includes(path.join(x, ...e.split('/'))))));
}

/**
 * 目前狀態：running（有 devhub 回應）、occupied（確定 port 被非 devhub 程序占用）、unknown（無法判定，可能剛啟動或忙碌）、
 * managed（pid 與 server.json 記錄相符，即由 server 指令啟動）。
 * 無法判定時用次要依據：監聽者 pid 與 server.json 相符，或命令列執行 runtimeDir／記錄／來源目錄下的 devhub.mjs，成立就視為 devhub。
 * 舊版伺服器或 clone 直接啟動的實例沒有 /api/server 或 server.json，pid 取自 port 監聽者，root／version 未知。
 */
export async function inspect({ port, file, p = plat, get = httpGetJson, runtimeDir, roots = [], probeOpts }) {
  const pr = await probe(port, get, probeOpts), rec = readServerInfo(file);
  if (pr.kind === 'none') return { running: false, occupied: false, port, record: rec };
  const pids = await p.listenerPids(port).catch(() => []);
  if (pr.kind === 'other') return { running: false, occupied: true, port, pid: pids[0] ?? null, holder: pids[0] ? await p.processName(pids[0]).catch(() => '') : '', record: rec };
  if (pr.kind === 'unknown') {
    const byRecord = !!rec && pids.includes(rec.pid);
    const dirs = [runtimeDir, rec?.runtimeRoot, rec?.sourceRoot, ...roots];
    const byCmd = !byRecord && (await Promise.all(pids.map((x) => p.processCommand?.(x).catch(() => '')))).some((c) => runsDevhubFrom(c, dirs));
    if (!byRecord && !byCmd) return { running: false, occupied: false, unknown: true, port, pid: pids[0] ?? null, holder: pids[0] ? await p.processName(pids[0]).catch(() => '') : '', record: rec };
    const pid = byRecord ? rec.pid : pids[0];
    return { running: true, managed: byRecord, confirmedBy: byRecord ? 'server.json' : 'command', port, pid, record: rec, root: byRecord ? rec.root : null, sourceRoot: byRecord ? rec.sourceRoot : null, runtimeRoot: byRecord ? rec.runtimeRoot : null, version: byRecord ? rec.version : null, startedAt: byRecord ? rec.startedAt : null };
  }
  const pid = pr.info?.pid ?? pids[0] ?? null;
  const managed = !!rec && rec.pid === pid;
  return {
    running: true, managed, port, pid, record: rec,
    root: pr.info?.root ?? (managed ? rec.root : null),
    sourceRoot: pr.info?.sourceRoot ?? (managed ? rec.sourceRoot : null),
    runtimeRoot: pr.info?.runtimeRoot ?? (managed ? rec.runtimeRoot : null),
    version: pr.info?.version ?? (managed ? rec.version : null),
    startedAt: pr.info?.startedAt ?? (managed ? rec.startedAt : null),
    coreVersion: pr.info?.coreVersion ?? null, coreHash: pr.info?.coreHash ?? null, apiVersion: pr.info?.apiVersion ?? null, configSchema: pr.info?.configSchema ?? null, stateSchema: pr.info?.stateSchema ?? null,
  };
}

/** 無法判定 port 上是不是 devhub 的說明（status／start／stop 共用）。 */
export const unknownMessage = (st) => `無法確認 port ${st.port} 是否為 devhub（連線逾時或失敗，可能剛啟動或忙碌中）${st.pid ? `；監聽者 pid ${st.pid}${st.holder ? `，${st.holder}` : ''}` : ''}。請稍後重試，不會當成被占用`;

/**
 * 比較兩個 semver（忽略 build metadata；有 pre-release 者小於同版本的正式版）。
 * @returns {number|null} 負、0、正；任一邊不是合法 semver 回傳 null
 */
export function compareSemver(a, b) {
  const parse = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v ?? '').trim()); return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null; };
  const x = parse(a), y = parse(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const l = x.pre[i], r = y.pre[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;
    const ln = /^\d+$/.test(l), rn = /^\d+$/.test(r);
    if (ln && rn) return +l < +r ? -1 : 1;
    if (ln !== rn) return ln ? -1 : 1;
    return l < r ? -1 : 1;
  }
  return 0;
}

/**
 * 執行中的實例與目前這份 CLI 的關係與提示。比較的是「來源」（sourceRoot）而不是執行複本。
 * relation 以版本（semver）判定：newer＝本 CLI 比執行中新、same＝相同、older＝本 CLI 比執行中舊、unknown＝任一邊版本未知。
 * 只有「值得重啟」才 restart=true：① 本 CLI 版本較新；② 來源目錄還在，但版本已比執行中的新（clone 被 pull、plugin 原地更新）；
 * ③ 同版本、同來源，但內容雜湊已與執行複本不同（沒升版號的修改）。
 * 版本相同但來源目錄不同（例如 clone 與 plugin 並存）只給資訊，不建議重啟；本 CLI 較舊則警告別用它重啟。
 * @param {{running:boolean, managed?:boolean, root?:string|null, sourceRoot?:string|null, runtimeRoot?:string|null, version?:string|null}} st
 * 核心相同（release.mjs 的 coreDiffers，兩邊都沒宣告視為不同）時，介面資產已由伺服器即時換上，restart=false 並說明不需重啟；
 * 核心不同才 restart=true，並註明只重啟 devhub 伺服器、受管服務不受影響。
 * @param {{root:string, version:string, hash?:string|null, coreVersion?:number|null, coreHash?:string|null}} cli hash：這份 CLI 來源的內容雜湊（選填，給 ③）
 * @returns {{relation:'newer'|'same'|'older'|'unknown', restart:boolean, message:string}|null} 沒有任何值得說的差異回傳 null
 */
export function updateInfo(st, cli, p = plat) {
  if (!st.running) return null;
  const src = st.sourceRoot ?? st.root ?? null, run = st.runtimeRoot ?? st.root ?? null;
  const rootDiff = !!src && !p.samePath(safeReal(src), safeReal(cli.root));
  const cmp = st.version ? compareSemver(cli.version, st.version) : null;
  const srcVer = src && !rootDiff && fs.existsSync(src) ? readVersion(src) : null;
  const srcCmp = st.version && srcVer && srcVer !== 'unknown' ? compareSemver(srcVer, st.version) : null;
  const srcNewer = srcCmp != null && srcCmp > 0;
  const runHash = run ? runtimeHashOf(run) : null;
  const hashDiff = !rootDiff && cmp === 0 && !srcNewer && !!runHash && !!cli.hash && runHash !== cli.hash && !!run && !!src && !p.samePath(safeReal(run), safeReal(src));
  const relation = cmp == null ? (st.version && st.version === cli.version ? 'same' : 'unknown') : cmp > 0 ? 'newer' : cmp < 0 ? 'older' : 'same';
  const where = src && run && src !== run ? `來源 ${src}，執行複本 ${run}` : (src ?? '未知位置');
  const head = `執行中的是 ${st.version ?? '未知版本'}（${where}）`;
  const restartTip = st.managed ? '執行 devhub server restart 換成這份' : '此實例不是 devhub server 指令啟動的，請先自行停止它，再執行 devhub server start';
  if (relation === 'older') return { relation, restart: false, message: `${head}，本 CLI（${cli.version}，${cli.root}）比執行中的舊，不要用它重啟` };
  if (relation === 'newer' || srcNewer || hashDiff) {
    const same = !coreDiffers({ coreVersion: st.coreVersion ?? null, coreHash: st.coreHash ?? null }, { coreVersion: cli.coreVersion ?? null, coreHash: cli.coreHash ?? null });
    const what = hashDiff ? `來源內容已變更（版本仍是 ${cli.version}）` : srcNewer && relation !== 'newer' ? `來源已更新為 ${srcVer}` : `目前這份 CLI 是 ${cli.version}（${cli.root}）`;
    const rel = relation === 'unknown' && srcNewer ? 'newer' : relation;
    if (same) return { relation: rel, restart: false, message: `${head}，${what}；核心相同，不需重啟，管理頁重新整理即可套用新版介面` };
    const mig = needsMigration({ configSchema: st.configSchema, stateSchema: st.stateSchema }, cli) ? '；重啟時會自動轉換設定檔與狀態檔格式（先備份為 .bak-<時間>）' : '';
    return { relation: rel, restart: true, message: `${head}，${what}。${restartTip}（核心有變更，只重啟 devhub 伺服器，它管理的服務不受影響${mig}）` };
  }
  if (rootDiff) return { relation, restart: false, message: `${head}，本 CLI 位於 ${cli.root}；版本${relation === 'same' ? '相同' : '無法比較'}，不建議重啟` };
  return null;
}

/** 提示文字（updateInfo 的 message）；沒有差異回傳 null。 */
export function updateHint(st, cli, p = plat) {
  return updateInfo(st, cli, p)?.message ?? null;
}

/** 代理綁定失敗的原因（443/80）；沒有問題回傳空陣列。管理 API 不受影響。 */
export function proxyNotes(proxy) {
  if (!proxy?.enabled) return [];
  return [['https', proxy.httpsPort, proxy.https], ['http', proxy.httpPort, proxy.http]].filter(([, , s]) => !s?.listening && s?.error).map(([n, port, s]) => `代理 ${n} ${port}：${s.error}`);
}

// ---------- start ----------
/**
 * 把目前 node 所在目錄放到 PATH 最前面（Windows 的 PATH 鍵不分大小寫）：只裝 Claude App 的機器沒有系統 PATH 上的 node，
 * 子程序（npm、重啟程序）要靠這個找到與伺服器同一份 node。
 */
export function withNodeOnPath(env = process.env, execPath = process.execPath, sep = path.delimiter) {
  const dir = path.dirname(execPath), key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const cur = env[key] ?? '';
  return { ...env, [key]: cur.split(sep).includes(dir) ? cur : [dir, cur].filter(Boolean).join(sep) };
}

/** 與 node 一起安裝的 npm-cli.js（Windows：<node 目錄>\node_modules\npm；POSIX：<prefix>/lib/node_modules/npm）；找不到回傳 null。 */
export function bundledNpmCli(execPath = process.execPath) {
  const dir = path.dirname(execPath);
  return [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((f) => fs.existsSync(f)) ?? null;
}

/** 安裝相依：先用 PATH 上的 npm；找不到就用 node 隨附的 npm-cli.js；都沒有時說明原因與替代做法（沒有 Node 的機器不一定有 npm）。 */
async function npmCi(root, p) {
  const env = withNodeOnPath(process.env), args = ['ci', '--omit=dev'], opts = { cwd: root, timeout: 10 * 60_000, env };
  try { await p.run('npm', args, opts); }
  catch (e) {
    if (!e.notFound) throw e;
    const cli = bundledNpmCli();
    if (!cli) throw new Error(`找不到 npm（PATH 上沒有，${path.dirname(process.execPath)} 也沒有隨附）。請安裝 Node.js（含 npm），或在有 npm 的電腦上於 ${root} 執行 npm ci --omit=dev 後再啟動`);
    await p.run(process.execPath, [cli, ...args], opts);
  }
}

function logTail(file, n = 15) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-n).join('\n'); } catch { return ''; }
}

/** log 超過 1 MiB 就換成 .1（只留一份），避免無限成長。 */
function rotateLog(file) {
  try { if (fs.statSync(file).size > LOG_ROTATE_BYTES) fs.renameSync(file, `${file}.1`); } catch (e) { if (!['ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; } // Windows 上檔案仍被開著寫入時改名會失敗：略過輪替，不可讓啟動中斷
}

/** Windows 以 WMI 建立程序時不繼承環境，只帶 devhub 與服務執行需要的變數（PATH 等系統變數＋全部 DEVHUB_*）。 */
const WIN_ENV_KEEP = /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|USERPROFILE|USERNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|HOMEDRIVE|HOMEPATH|TEMP|TMP|NODE_OPTIONS|NO_COLOR|DEVHUB_.*)$/i;
export const winLaunchEnv = (env, extra = []) => Object.fromEntries(Object.entries(env).filter(([k, v]) => (WIN_ENV_KEEP.test(k) || extra.some((x) => x.toLowerCase() === k.toLowerCase())) && typeof v === 'string' && v !== ''));

/**
 * 在背景啟動 devhub，等管理 API 可以回應才回傳（輸出寫入 server.log）。
 * 預設先把程式複製到設定目錄的 runtime/<version>-<雜湊>/ 再從複本啟動（copy:false 或 --no-copy 則直接從 root 啟動），
 * 伺服器因此不依賴 plugin／clone 目錄；server.json 記錄 sourceRoot（來源）與 runtimeRoot（實際執行位置）。
 * 已在執行就不重複啟動（回傳 already:true 與它的 root／version）；port 被非 devhub 程序占用丟 ServerError('busy')。
 * POSIX 以 detached spawn（setsid，不受 session 結束影響）；Windows 優先用 WMI 建立程序以脫離 agent 的 Job Object，失敗退回 detached spawn。
 * @returns {Promise<{already:boolean, pid:number, root:string|null, sourceRoot:string|null, runtimeRoot:string|null, version:string|null, port:number, log:string, notes:string[]}>}
 */
export async function startServer({ port, paths, root = ROOT, env = process.env, p = plat, get = httpGetJson, spawnFn = spawn, install = npmCi, timeoutMs = START_TIMEOUT_MS, pollMs = 200, copy = true, prepare = prepareRuntime, cleanup = cleanupRuntimes }) {
  const before = await inspect({ port, file: paths.file, p, get, runtimeDir: paths.runtime, roots: [root] });
  if (before.unknown) throw new ServerError(unknownMessage(before) + '，未啟動', 'unknown');
  if (before.running) return { already: true, pid: before.pid, root: before.root, sourceRoot: before.sourceRoot, runtimeRoot: before.runtimeRoot, version: before.version, port, log: paths.log, notes: [], managed: before.managed };
  if (before.occupied) throw new ServerError(`port ${port} 被非 devhub 的程序占用${before.pid ? `（pid ${before.pid}${before.holder ? `，${before.holder}` : ''}）` : ''}，管理 API 無法啟動。請先結束它，或用 DEVHUB_URL 指定其他 port`, 'busy');
  if (!fs.existsSync(path.join(root, 'devhub.mjs'))) throw new ServerError(`找不到伺服器程式：${path.join(root, 'devhub.mjs')}`);
  fs.mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
  let runRoot = root, copied = null;
  if (copy) {
    try { copied = await prepare({ root, runtimeDir: paths.runtime, p, install }); } catch (e) { throw new ServerError(`建立執行期複本失敗，未啟動：${e.message}`); }
    runRoot = copied.runtimeRoot;
  } else if (!fs.existsSync(path.join(root, 'node_modules'))) {
    try { await install(root, p); } catch (e) { throw new ServerError(`${root} 沒有 node_modules，執行 npm ci --omit=dev 失敗，未啟動：${e.message}`); }
  }
  rotateLog(paths.log);
  // 用 appendFileSync 寫完就關：WMI 啟動的 cmd.exe 以 >> 開啟同一個 log，父程序若還握著它，Windows 上 cmd 偶爾因共用衝突開不了檔，整條命令不執行也不留任何訊息
  fs.appendFileSync(paths.log, `--- ${new Date().toISOString()} devhub server start（來源 ${root}${copied ? `，複本 ${runRoot}${copied.reused ? '（沿用）' : ''}` : '，直接執行'}）---\n`, { mode: 0o600 });
  // 複本與 plugin 目錄（沒有 .git）都會被換掉或清理，狀態目錄不能放在裡面：clone 維持 <clone>/.devhub，plugin 放設定目錄，換版後 restart 仍接得上已啟動的服務
  const hasGit = fs.existsSync(path.join(root, '.git'));
  const stateDir = env.DEVHUB_STATE_DIR ? null : copy ? (hasGit ? path.join(root, '.devhub') : paths.state) : hasGit ? null : paths.state;
  // 伺服器只帶清理過的環境：agent session 的 token／session 變數不進長期執行的 daemon（也不會傳給它啟動的服務）
  const userPass = readEnvPassthrough(paths.config, (f) => fs.readFileSync(f, 'utf8'));
  const clean = sanitizeEnv(env, { passthrough: [...userPass, ...SERVER_OWN] });
  const childEnv = { ...clean, ...(stateDir ? { DEVHUB_STATE_DIR: stateDir } : {}), DEVHUB_PORT: String(port), DEVHUB_SOURCE_ROOT: root };
  const script = path.join(runRoot, 'devhub.mjs');
  const launchedAt = Date.now();
  let child = null, exited = null, viaWmi = null;
  if (p.isWin && p.launchBreakaway) {
    // 讓伺服器的父程序不在 agent 的 Job Object 內；失敗（參數不安全、PowerShell／WMI 不可用）就退回 detached spawn
    try { viaWmi = await p.launchBreakaway({ node: process.execPath, args: [script], cwd: runRoot, env: winLaunchEnv(childEnv, [...userPass, ...SERVER_OWN]), logFile: paths.log }); }
    catch (e) { fs.appendFileSync(paths.log, `WMI 脫離啟動失敗，改用 detached spawn：${e.message}\n`); }
  }
  if (!viaWmi) {
    const fd = fs.openSync(paths.log, 'a', 0o600);
    try {
      child = spawnFn(process.execPath, [script], { cwd: runRoot, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: childEnv });
      child.once('exit', (code, signal) => { exited = { code, signal }; });
      child.once('error', (e) => { exited = { error: e.message }; });
      child.unref?.();
    } finally { fs.closeSync(fd); }
  }

  const end = Date.now() + timeoutMs;
  for (;;) {
    if ((await probe(port, get)).kind === 'devhub') break;
    if (exited) throw new ServerError(`devhub 啟動後立即結束（${exited.error || `exit ${exited.code ?? exited.signal}`}）。log：${paths.log}\n${logTail(paths.log)}`);
    if (Date.now() >= end) throw new ServerError(`${Math.round(timeoutMs / 1000)} 秒內管理 API（127.0.0.1:${port}）沒有回應；程序 ${child?.pid ?? viaWmi.pid} 仍在背景執行（首次可能在等憑證）。log：${paths.log}\n${logTail(paths.log)}`);
    await sleep(pollMs);
  }
  const after = await inspect({ port, file: paths.file, p, get, runtimeDir: paths.runtime, roots: [root] });
  // WMI 啟動的 pid 是 cmd.exe 的，改以「啟動時間晚於我們發出指令」判斷這個實例是不是自己啟動的
  const ours = viaWmi ? (after.startedAt ?? 0) >= launchedAt - 2000 : after.pid === child.pid;
  const version = after.version ?? copied?.version ?? readVersion(root);
  if (ours) writeServerInfo(paths.file, { pid: after.pid ?? child?.pid, root: runRoot, sourceRoot: root, runtimeRoot: runRoot, version, startedAt: after.startedAt ?? Date.now() });
  let notes = [];
  try { notes = proxyNotes((await get(port, '/api/state')).json?.proxy); } catch { /* 代理狀態只是附帶資訊 */ }
  if (copied) cleanup({ runtimeDir: paths.runtime, keep: [after.runtimeRoot, runRoot, before.runtimeRoot, before.record?.runtimeRoot], p });
  // 同時有兩個 start 時輸的那個會因 EADDRINUSE 結束；此時回報贏家（already），且不覆寫 server.json
  return { already: !ours, pid: after.pid, root: after.root ?? (ours ? runRoot : null), sourceRoot: after.sourceRoot ?? (ours ? root : null), runtimeRoot: after.runtimeRoot ?? (ours ? runRoot : null), version: after.version ?? (ours ? version : null), port, log: paths.log, notes, managed: ours || after.managed };
}

// ---------- 由管理 API 觸發的重啟 ----------
/**
 * 另啟獨立程序執行 `bin/devhub.mjs server restart`（與 CLI 的 devhub server restart 同一套流程：停止、再從 root 啟動），
 * 呼叫者（執行中的伺服器）會在那個流程裡被停止，所以必須脫離它：POSIX 用 detached spawn，Windows 優先走 WMI 建立程序（失敗退回 detached spawn）。
 * 輸出附加到 server.log。root 是要換上的版本目錄（通常是已安裝的最新版）。
 * @returns {Promise<{pid:number, root:string}>}
 */
export async function launchRestart({ root, paths, port, env = process.env, p = plat, spawnFn = spawn }) {
  const script = path.join(root, 'bin', 'devhub.mjs');
  if (!fs.existsSync(script)) throw new ServerError(`找不到 CLI：${script}`);
  // 一律用絕對路徑：process.execPath（不依賴 PATH 上有 node）與 root 下的 CLI；PATH 補上 node 目錄，讓重啟程序內的 npm 也找得到
  const args = [script, 'server', 'restart'], childEnv = withNodeOnPath({ ...env, DEVHUB_URL: `http://127.0.0.1:${port}` });
  fs.mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
  rotateLog(paths.log); // 子程序會把輸出接到 server.log，先輪替；之後它自己的 start 在 Windows 無法改名被占用的檔案
  let logOffset = 0; try { logOffset = fs.statSync(paths.log).size; } catch { /* 還沒有 log */ }
  fs.appendFileSync(paths.log, `--- ${new Date().toISOString()} 管理介面要求重啟 devhub 伺服器（換成 ${root}）---\n`, { mode: 0o600 }); // 寫完就關，原因同 startServer：不能在 WMI 啟動的 cmd.exe 開 log 時還握著它
  const userPass = readEnvPassthrough(paths.config, (f) => fs.readFileSync(f, 'utf8'));
  if (p.isWin && p.launchBreakaway) {
    try { return { pid: (await p.launchBreakaway({ node: process.execPath, args, cwd: root, env: winLaunchEnv(childEnv, [...userPass, ...SERVER_OWN]), logFile: paths.log })).pid, root, logOffset }; }
    catch (e) { fs.appendFileSync(paths.log, `WMI 脫離啟動失敗，改用 detached spawn：${e.message}\n`); }
  }
  const fd = fs.openSync(paths.log, 'a', 0o600);
  try {
    const child = spawnFn(process.execPath, args, { cwd: root, detached: true, windowsHide: true, stdio: ['ignore', fd, fd], env: childEnv });
    child.once?.('error', (e) => { try { fs.appendFileSync(paths.log, `重啟程序啟動失敗：${e.message}\n`); } catch { /* 寫不了 log 不影響 */ } });
    child.unref?.();
    return { pid: child.pid, root, logOffset };
  } finally { fs.closeSync(fd); }
}

/** 重啟程序結束了、伺服器卻還在：取 server.log 從 offset 之後的最後幾行當失敗原因（沒有輸出時給通用訊息）。 */
export function restartFailureReason(logFile, offset = 0, lines = 6) {
  let text = '';
  try { const b = fs.readFileSync(logFile); text = b.subarray(Math.min(offset, b.length)).toString('utf8'); } catch { /* 讀不到就用通用訊息 */ }
  const tail = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('---')).slice(-lines).join('\n');
  return tail || `重啟程序已結束但伺服器仍在執行（詳見 ${logFile}）`;
}

// ---------- stop ----------
/**
 * 停止「由 server 指令啟動」且確認是 devhub 的程序：只送訊號給 devhub 本身（不含程序樹），
 * 它管理的服務與 devhub 程序分離，維持原狀。先優雅停止，逾期強制結束。沒有在執行時回傳 {stopped:false}。
 */
export async function stopServer({ port, paths, p = plat, get = httpGetJson, graceMs = STOP_GRACE_MS, pollMs = 200 }) {
  const st = await inspect({ port, file: paths.file, p, get, runtimeDir: paths.runtime });
  if (st.unknown) throw new ServerError(unknownMessage(st) + '，未停止任何程序', 'unknown');
  if (st.occupied) throw new ServerError(`port ${port} 被非 devhub 的程序占用${st.pid ? `（pid ${st.pid}${st.holder ? `，${st.holder}` : ''}）` : ''}，不是 devhub，未停止任何程序`, 'busy');
  if (!st.running) {
    if (st.record) clearServerInfo(paths.file); // 記錄的程序已不在：清掉過期記錄
    return { stopped: false };
  }
  if (!st.managed) throw new ServerError(`執行中的 devhub（pid ${st.pid ?? '未知'}）不是由 devhub server 指令啟動的（沒有對應的 server.json），不會停止它；請自行結束該程序`);
  const gone = async () => (await probe(port, get)).kind !== 'devhub' && !p.pidAlive(st.pid);
  let forced = false;
  p.signalProcess(st.pid, 'TERM');
  const end = Date.now() + graceMs;
  while (Date.now() < end && !(await gone())) await sleep(pollMs);
  if (!(await gone())) {
    forced = true;
    p.signalProcess(st.pid, 'KILL');
    const settle = Date.now() + 3000;
    while (Date.now() < settle && !(await gone())) await sleep(100);
    if (!(await gone())) throw new ServerError(`無法停止 devhub（pid ${st.pid}）`);
  }
  clearServerInfo(paths.file);
  return { stopped: true, forced, pid: st.pid, root: st.root, version: st.version };
}
