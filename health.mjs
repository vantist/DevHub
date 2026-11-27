// 服務依賴（dependsOn）與健康檢查（healthcheck）：設定驗證、依賴排序、探測與持續狀態（純邏輯，探測與時間皆可注入）。
// 欄位名稱向 docker compose（depends_on.condition、healthcheck interval/timeout/retries/start_period）與
// process-compose（readiness_probe 的 http_get／exec）靠攏；時間欄位一律用秒並以 Sec 結尾，與 stopTimeoutSec 一致。
import http from 'node:http';
import net from 'node:net';

export const CONDITIONS = ['service_started', 'service_healthy'];
const DEFAULT_COND = 'service_started';
export const HC_DEFAULTS = { intervalSec: 5, timeoutSec: 3, retries: 3, startPeriodSec: 0 };
const HC_RANGE = { intervalSec: [1, 3600], timeoutSec: [1, 60], retries: [1, 20], startPeriodSec: [0, 3600] };

/**
 * 標準化 dependsOn。接受 `["db"]`、`{ "db": "service_healthy" }`、`{ "db": { "condition": "service_healthy" } }`。
 * @returns {{service:string, condition:string}[]}
 */
export function parseDependsOn(input, self = '') {
  if (input === undefined || input === null) return [];
  const pairs = Array.isArray(input)
    ? input.map((k) => [k, {}])
    : (typeof input === 'object' ? Object.entries(input) : null);
  if (!pairs) throw new Error('dependsOn 必須是服務 key 清單，或 { 服務: { condition } }');
  const seen = new Set();
  return pairs.map(([k, v]) => {
    const service = typeof k === 'string' ? k.trim() : '';
    if (!service) throw new Error('dependsOn 的服務 key 不可空白');
    if (service === self) throw new Error(`dependsOn 不可依賴自己：${service}`);
    if (seen.has(service)) throw new Error(`dependsOn 重複：${service}`);
    seen.add(service);
    const condition = typeof v === 'string' ? v : (v?.condition ?? DEFAULT_COND);
    if (condition === 'service_completed_successfully') throw new Error(`dependsOn.${service}：尚不支援 service_completed_successfully（devhub 管理的是常駐服務）`);
    if (!CONDITIONS.includes(condition)) throw new Error(`dependsOn.${service}：condition 只能是 ${CONDITIONS.join('、')}`);
    return { service, condition };
  });
}

/** 寫回設定檔的樣子：條件全是預設就存成 key 陣列，否則存成物件。空清單回傳 undefined。 */
export function dependsOnForStore(list) {
  if (!list.length) return undefined;
  return list.every((d) => d.condition === DEFAULT_COND) ? list.map((d) => d.service) : Object.fromEntries(list.map((d) => [d.service, { condition: d.condition }]));
}

/** 某服務設定的依賴清單（設定檔手寫錯誤時丟錯，訊息指明是哪個服務）。 */
export function depsOf(services, key) {
  try { return parseDependsOn(services[key]?.dependsOn, key); } catch (e) { throw new Error(`服務 ${key}：${e.message}`); }
}

/**
 * 依依賴圖排序（依賴先、保留給定順序為次要排序）；依賴但不在 keys 內的服務會被自動帶入（比照 compose）。
 * 依賴不存在或有循環時丟錯。
 * @param {string[]} keys
 * @param {Record<string,object>} services
 */
export function orderByDeps(keys, services) {
  const order = [], state = new Map();
  const visit = (k, chain) => {
    if (state.get(k) === 'done') return;
    if (state.get(k) === 'visiting') throw new Error(`依賴循環：${[...chain.slice(chain.indexOf(k)), k].join(' → ')}`);
    if (!services[k]) throw new Error(`未知的服務：${k}${chain.length ? `（${chain[chain.length - 1]} 依賴它）` : ''}`);
    state.set(k, 'visiting');
    for (const d of depsOf(services, k)) visit(d.service, [...chain, k]);
    state.set(k, 'done');
    order.push(k);
  };
  for (const k of keys) visit(k, []);
  return order;
}

/** 檢查整份服務設定的依賴（存在、無循環）；回傳第一個錯誤訊息或 null。 */
export function dependencyError(services) {
  try { orderByDeps(Object.keys(services), services); return null; } catch (e) { return e.message; }
}

const inRange = (n, [lo, hi]) => Number.isInteger(n) && n >= lo && n <= hi;

/**
 * 標準化 healthcheck；未設定回傳 undefined。探測方式 http / tcp / exec 三擇一：
 * `{ "http": "/health" }`、`{ "http": { "path": "/health", "status": 200 } }`、`{ "tcp": true }`（或 port 數字）、`{ "exec": "pg_isready" }`。
 */
export function normalizeHealthcheck(input) {
  if (input === undefined || input === null || (typeof input === 'object' && !Array.isArray(input) && !Object.keys(input).length)) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('healthcheck 必須是物件');
  const modes = ['http', 'tcp', 'exec'].filter((m) => input[m] !== undefined && input[m] !== null && input[m] !== false && input[m] !== '');
  if (modes.length !== 1) throw new Error('healthcheck 必須指定 http、tcp、exec 其中一種');
  const out = {};
  if (modes[0] === 'http') {
    const h = typeof input.http === 'string' ? { path: input.http } : input.http;
    const p = typeof h?.path === 'string' ? h.path.trim() : '';
    if (!p.startsWith('/') || /\s/.test(p)) throw new Error('healthcheck.http.path 必須以 / 開頭且不可含空白');
    out.http = { path: p };
    if (h.status !== undefined && h.status !== null && h.status !== '') {
      const list = [].concat(h.status);
      if (!list.length || !list.every((s) => Number.isInteger(s) && s >= 100 && s <= 599)) throw new Error('healthcheck.http.status 必須是 100–599 的整數（或整數清單）');
      out.http.status = list.length === 1 ? list[0] : list;
    }
  } else if (modes[0] === 'tcp') {
    if (input.tcp !== true) {
      if (!Number.isInteger(input.tcp) || input.tcp < 1 || input.tcp > 65535) throw new Error('healthcheck.tcp 必須是 true（用服務 port）或 1–65535 的 port');
    }
    out.tcp = input.tcp;
  } else {
    const c = typeof input.exec === 'string' ? input.exec.trim() : '';
    if (!c) throw new Error('healthcheck.exec 必須是非空白的指令');
    out.exec = c;
  }
  for (const f of Object.keys(HC_DEFAULTS)) {
    if (input[f] === undefined || input[f] === null || input[f] === '') continue;
    const n = Number(input[f]);
    if (!inRange(n, HC_RANGE[f])) throw new Error(`healthcheck.${f} 必須是 ${HC_RANGE[f][0]} 到 ${HC_RANGE[f][1]} 的整數`);
    out[f] = n;
  }
  return out;
}

/**
 * 服務的就緒探測（統一模型）：程序與容器都以 `healthcheck` 表達；容器舊欄位 `readyCmd` 視為 `healthcheck: {exec}`（別名，舊設定照常運作）。
 * 手寫設定錯誤時丟 Error。沒有探測回傳 null。
 * @returns {{hc:object, source:'healthcheck'|'readyCmd'}|null}
 */
export function readinessOf(svc) {
  const hc = normalizeHealthcheck(svc?.healthcheck);
  if (hc) return { hc, source: 'healthcheck' };
  const cmd = typeof svc?.readyCmd === 'string' ? svc.readyCmd.trim() : '';
  return cmd ? { hc: { exec: cmd, timeoutSec: 15 }, source: 'readyCmd' } : null; // 舊 readyCmd 的單次逾時是 15 秒，維持不變
}

/** 合併兩個健康狀態（引擎回報＋devhub 探測）：任一 unhealthy → unhealthy；任一 starting → starting；有 healthy → healthy；都沒有 → null。 */
export function mergeHealth(a, b) {
  const l = [a, b].filter(Boolean);
  return l.includes('unhealthy') ? 'unhealthy' : l.includes('starting') ? 'starting' : l[0] ?? null;
}

/** 補上預設值後的探測參數。 */
export const hcOpts = (hc) => ({ ...HC_DEFAULTS, ...Object.fromEntries(Object.entries(hc).filter(([k]) => k in HC_DEFAULTS)) });

/** 人看得懂的探測描述，用於錯誤訊息與介面。 */
export function describeHc(hc, port) {
  if (hc.http) return `http ${hc.http.path}`;
  if (hc.tcp) return `tcp ${hc.tcp === true ? port : hc.tcp}`;
  return `exec ${hc.exec}`;
}

const statusOk = (hc, code) => (hc.http.status === undefined ? code >= 200 && code < 400 : [].concat(hc.http.status).includes(code));

/**
 * 執行一次探測。永遠 resolve，不丟例外；逾時由 timeoutMs 保證。
 * @param {object} hc 已標準化的 healthcheck
 * @param {{port:number, timeoutMs:number, host?:string, runExec?:(cmd:string, timeoutMs:number)=>Promise<{code:number, out?:string}>}} ctx
 * @returns {Promise<{ok:boolean, error?:string}>}
 */
export function probeOnce(hc, { port, timeoutMs, host = '127.0.0.1', runExec }) {
  if (hc.http) {
    return new Promise((resolve) => {
      const req = http.get({ host, port, path: hc.http.path, timeout: timeoutMs, headers: { 'user-agent': 'devhub-healthcheck' } }, (res) => {
        res.resume();
        resolve(statusOk(hc, res.statusCode) ? { ok: true } : { ok: false, error: `HTTP ${res.statusCode}` });
      });
      req.once('timeout', () => { req.destroy(); resolve({ ok: false, error: `逾時（${timeoutMs / 1000} 秒）` }); });
      req.once('error', (e) => resolve({ ok: false, error: e.code || e.message }));
    });
  }
  if (hc.tcp) {
    return new Promise((resolve) => {
      const s = net.connect({ host, port: hc.tcp === true ? port : hc.tcp });
      const done = (r) => { s.destroy(); resolve(r); };
      s.setTimeout(timeoutMs, () => done({ ok: false, error: `逾時（${timeoutMs / 1000} 秒）` }));
      s.once('connect', () => done({ ok: true }));
      s.once('error', (e) => done({ ok: false, error: e.code || e.message }));
    });
  }
  if (!runExec) return Promise.resolve({ ok: false, error: '無法執行 exec 探測' });
  return runExec(hc.exec, timeoutMs).then(
    (r) => (r.code === 0 ? { ok: true } : { ok: false, error: `exit ${r.code}${r.out ? `：${String(r.out).trim().slice(0, 120)}` : ''}` }),
    (e) => ({ ok: false, error: e.message }),
  );
}

/**
 * 持續健康狀態追蹤（docker 語意）：
 * 通過一次即 healthy；start_period 內的失敗不計次；連續失敗達 retries 次才 unhealthy；首次通過前為 starting。
 * observe() 不阻塞：到期才在背景探測，立即回傳目前狀態。runId 改變（重啟）會重置。
 * @param {{probe:(hc:object, ctx:object)=>Promise<{ok:boolean,error?:string}>, now?:()=>number}} deps
 */
export function createHealthTracker({ probe, now = Date.now }) {
  const map = new Map();
  const view = (e) => ({ status: e.status, failures: e.failures, lastError: e.lastError, lastCheck: e.lastCheck });
  const apply = (e, hc, r) => {
    const o = hcOpts(hc), t = now();
    e.lastCheck = t;
    if (r.ok) { e.status = 'healthy'; e.failures = 0; e.lastError = null; e.everHealthy = true; return; }
    e.lastError = r.error ?? '失敗';
    if (!e.everHealthy && t - e.startedAt < o.startPeriodSec * 1000) return; // 啟動寬限期內的失敗不計次
    e.failures += 1;
    if (e.failures >= o.retries) e.status = 'unhealthy';
  };
  return {
    /** @param {string} key @param {object|undefined} hc @param {string|number|null} runId 目前這次執行的識別（沒在執行傳 null） */
    observe(key, hc, runId, ctx, startedAt = now()) {
      if (!hc || runId === null || runId === undefined) { map.delete(key); return null; }
      let e = map.get(key);
      if (!e || e.runId !== runId) { e = { runId, startedAt, status: 'starting', failures: 0, lastError: null, lastCheck: null, everHealthy: false, probing: false, due: 0 }; map.set(key, e); }
      const t = now();
      if (!e.probing && t >= e.due) {
        e.probing = true;
        e.due = t + hcOpts(hc).intervalSec * 1000;
        probe(hc, { ...ctx, timeoutMs: hcOpts(hc).timeoutSec * 1000 })
          .then((r) => apply(e, hc, r), (err) => apply(e, hc, { ok: false, error: err.message }))
          .finally(() => { e.probing = false; });
      }
      return view(e);
    },
    forget: (key) => map.delete(key),
  };
}

/**
 * 輪詢直到條件成立、逾時或 alive() 回傳假。回傳 {ok, why}；why 為最後一次失敗原因。
 * @param {()=>Promise<{ok:boolean, why?:string}>} check
 * @param {{timeoutSec:number, intervalMs?:number, alive?:()=>boolean, sleep?:(ms:number)=>Promise<void>, now?:()=>number}} o
 */
export async function pollUntil(check, { timeoutSec, intervalMs = 500, alive = () => true, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  const end = now() + timeoutSec * 1000;
  let why = '尚未通過';
  for (;;) {
    const r = await check();
    if (r.ok) return { ok: true };
    why = r.why ?? why;
    if (!alive()) return { ok: false, why: `程序已結束（${why}）`, died: true };
    if (now() >= end) return { ok: false, why: `${timeoutSec} 秒內未通過（${why}）` };
    await sleep(intervalMs);
  }
}
