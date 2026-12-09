// 純邏輯（除 writeJsonAtomic 外無 I/O 副作用），供 devhub.mjs 使用並由 test/devhub.test.mjs 驗證。
import fs from 'node:fs';
import { createHash } from 'node:crypto';

/**
 * 解析 Caddyfile，取出每個 `handle @名稱 { … reverse_proxy 位址 }` 的路由。
 * 規則：沒有 reverse_proxy 的 handle 略過；`reverse_proxy addr {` 也支援。
 * 路徑取自 `@名稱 path /x /x/*` 的第一個路徑。
 * @param {string} text Caddyfile 內容
 * @returns {{key:string, path:string, addr:string, port:number}[]}
 */
export function parseCaddyfile(text) {
  const paths = new Map();
  const routes = [];
  let current = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    let m;
    if ((m = line.match(/^@(\S+)\s+path\s+(\S+)/))) paths.set(m[1], m[2].replace(/\/\*$/, ''));
    else if ((m = line.match(/^handle\s+@(\S+)\s*\{/))) current = { key: m[1], done: false };
    else if (/^handle\b/.test(line)) current = null;
    else if (current && !current.done && (m = line.match(/^reverse_proxy\s+(\S+)/))) {
      const port = Number(m[1].split(':').pop());
      if (Number.isInteger(port)) routes.push({ key: current.key, addr: m[1], port });
      current.done = true;
    }
  }
  return routes.map((r) => ({ ...r, path: paths.get(r.key) ?? `/${r.key}` }));
}

/**
 * 同一個後端位址若被多條路由指到（如 webHmr 與 web 都指 :3000），只留一列：
 * 優先留 services.json 有設定者，否則留最先出現者。
 */
export function dedupeRoutes(routes, services) {
  const byAddr = new Map();
  for (const r of routes) {
    const cur = byAddr.get(r.addr);
    if (!cur || (!(cur.key in services) && r.key in services)) byAddr.set(r.addr, r);
  }
  return routes.filter((r) => byAddr.get(r.addr) === r);
}

/**
 * 展開組合：成員 "@組合名" 遞迴展開，去重並保留首次出現順序；循環引用丟錯。
 * @param {Record<string,string[]>} stacks
 * @param {string} name
 * @returns {string[]} 服務 key 列表
 */
export function expandStack(stacks, name, chain = []) {
  if (!stacks[name]) throw new Error(`找不到組合：${name}`);
  if (chain.includes(name)) throw new Error(`組合循環引用：${[...chain, name].join(' → ')}`);
  const out = [];
  for (const m of stacks[name]) {
    const sub = m.startsWith('@') ? expandStack(stacks, m.slice(1), [...chain, name]) : [m];
    for (const k of sub) if (!out.includes(k)) out.push(k);
  }
  return out;
}

/**
 * 規劃組合啟動。
 * @param {object} p
 * @param {string[]} p.keys 已展開的成員（啟動順序）
 * @param {Record<string,string>} p.want 各成員目標 worktree 路徑
 * @param {Record<string,string>} p.running 本工具啟動且執行中：key → 目前 worktree
 * @param {string[]} [p.occupied] port 被外部程序占用的成員（不動它，視為已就緒）
 * @param {Record<string,string[]>} [p.otherStacks] 其他執行中組合：名稱 → 已展開成員
 * @param {Record<string,'keep'|'switch'>} [p.resolutions] 使用者對衝突的選擇
 * @returns {{steps:{key:string, action:'start'|'skip'|'restart'|'conflict', reason?:string, usedBy?:string[], current?:string, wanted?:string}[], conflicts:object[]}}
 */
export function planStart({ keys, want, running, occupied = [], protectedKeys = [], otherStacks = {}, resolutions = {} }) {
  const steps = keys.map((key) => {
    const cur = running[key];
    if (cur === undefined) {
      if (protectedKeys.includes(key)) return { key, action: 'skip', reason: 'protected' };
      return occupied.includes(key) ? { key, action: 'skip', reason: 'occupied' } : { key, action: 'start' };
    }
    if (cur === want[key]) return { key, action: 'skip', reason: 'same-worktree' };
    const usedBy = Object.keys(otherStacks).filter((n) => otherStacks[n].includes(key));
    if (usedBy.length === 0 || resolutions[key] === 'switch') return { key, action: 'restart' };
    if (resolutions[key] === 'keep') return { key, action: 'skip', reason: 'keep-existing', current: cur };
    return { key, action: 'conflict', usedBy, current: cur, wanted: want[key] };
  });
  return { steps, conflicts: steps.filter((s) => s.action === 'conflict') };
}

/** 組合／專案啟停同時進行的服務數預設值（`stackConcurrency` 未設或 0 時採用）。 */
export const DEFAULT_STACK_CONCURRENCY = 4;

/** 讀 `stackConcurrency`：正整數照用，未設、0、非數字一律退回預設值；1 即逐一執行（舊行為）。 */
export function stackConcurrency(cfg) {
  const n = Number(cfg?.stackConcurrency);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_STACK_CONCURRENCY;
}

/**
 * 依賴圖排程：prereq 全部成功的成員立即開始，同時進行數不超過 limit。
 * - 預設（正向）：成員依賴的服務先完成；reverse：依賴它的服務（下游）先完成（停止用）。
 * - blockOnFail：前置失敗或被擋下時，該成員不執行並標為 blocked（附原因）；false 時照常執行。
 * - 依賴經過不在 keys 內的服務時，仍依鏈上的先後順序處理。
 * @param {string[]} keys 成員（同時可執行時依此順序優先）
 * @param {{dependsOn?:(k:string)=>string[], reverse?:boolean, limit?:number, blockOnFail?:boolean, blockedMsg?:(k:string, by:string)=>string, run:(k:string)=>Promise<any>}} o
 * @returns {Promise<Map<string,{ok:boolean, error?:string, blocked?:boolean}>>}
 */
export async function runGraph(keys, { dependsOn = () => [], reverse = false, limit = DEFAULT_STACK_CONCURRENCY, blockOnFail = true, blockedMsg = (k, by) => `${k} 未執行：${by} 未成功`, run }) {
  const set = new Set(keys);
  const prereq = new Map(keys.map((k) => [k, []]));
  // 依賴可能經過不在 keys 內的服務（如 c→b→a，只啟停 a、c）：沿依賴鏈往上找，遇到 keys 內的成員即視為直接前置
  const reach = (k) => {
    const found = new Set(), seen = new Set([k]), stack = [k];
    while (stack.length) for (const d of dependsOn(stack.pop()) ?? []) if (!seen.has(d)) { seen.add(d); if (set.has(d)) found.add(d); else stack.push(d); }
    return found;
  };
  for (const k of keys) for (const d of reach(k)) (reverse ? prereq.get(d).push(k) : prereq.get(k).push(d));
  const out = new Map(), pending = new Set(keys);
  let active = 0;
  return new Promise((resolve) => {
    const finish = (k, r) => { out.set(k, r); pending.delete(k); };
    const pump = () => {
      for (let changed = true; changed;) {
        changed = false;
        for (const k of keys) {
          const ps = prereq.get(k);
          if (!pending.has(k) || !ps.every((p) => out.has(p))) continue;
          const bad = blockOnFail ? ps.find((p) => !out.get(p).ok) : undefined;
          if (bad !== undefined) { finish(k, { ok: false, blocked: true, error: blockedMsg(k, bad) }); changed = true; continue; }
          if (active >= Math.max(1, limit)) continue;
          pending.delete(k); active++;
          Promise.resolve().then(() => run(k)).then(() => ({ ok: true }), (e) => ({ ok: false, error: e?.message ?? String(e) })).then((r) => { active--; out.set(k, r); pump(); });
        }
      }
      if (!active && pending.size) for (const k of [...pending]) finish(k, { ok: false, blocked: true, error: `${k} 未執行：依賴關係無法排程（循環？）` });
      if (!active && !pending.size) resolve(out);
    };
    pump();
  });
}

/** 把各步驟的圖執行結果整理成 runStart／runRestart 的回傳；results 依 plan 順序（＝依賴順序）。 */
function summarize(steps, out) {
  const results = steps.map((s) => { const r = out.get(s.key) ?? { ok: true }; return { key: s.key, action: s.action, ok: r.ok, ...(r.ok ? {} : { error: r.error }), ...(r.blocked ? { blocked: true } : {}) }; });
  const bad = results.filter((r) => !r.ok), failed = bad.filter((r) => !r.blocked);
  if (!bad.length) return { ok: true, results };
  const first = failed[0] ?? bad[0];
  return { ok: false, failed: first.key, error: first.error, failedKeys: failed.map((r) => r.key), blocked: bad.filter((r) => r.blocked).map((r) => r.key), results };
}

/**
 * 執行啟動計畫：依 dependsOn 排程，依賴就緒的成員同時啟動並等 port UP（同時進行數 ≤ limit）。
 * 某成員失敗時，依賴它的下游不啟動（blocked），不相關的成員照常完成。
 * @param {{steps:object[]}} plan
 * @param {{start:Function, stop:Function, waitUp:Function, gate?:Function, dependsOn?:(k:string)=>string[], limit?:number}} deps dependsOn 回傳成員依賴的 key；缺省＝無依賴（全部同時）
 * @returns {Promise<{ok:boolean, failed?:string, error?:string, failedKeys?:string[], blocked?:string[], results:object[]}>}
 */
export async function runStart(plan, deps) {
  const byKey = new Map(plan.steps.map((s) => [s.key, s]));
  const out = await runGraph(plan.steps.map((s) => s.key), {
    dependsOn: deps.dependsOn, limit: deps.limit,
    blockedMsg: (k, by) => `${k} 未啟動：依賴 ${by} 未就緒`,
    run: async (k) => {
      const s = byKey.get(k);
      if (s.action === 'restart') await deps.stop(k);
      if (s.action === 'start' || s.action === 'restart') { await deps.gate?.(k); await deps.start(k); } // gate：dependsOn 的條件成立才啟動
      if (s.action !== 'skip' || s.reason === 'occupied') await deps.waitUp(k);
    },
  });
  return summarize(plan.steps, out);
}

/**
 * 規劃「全部重啟」：成員一律重啟，沒在跑的直接啟動。
 * - 受保護的系統佔用者：略過（reason 'protected'）
 * - 外部啟動的占用者：接管（takeover，先停再起）
 * - 仍被其他執行中組合使用的成員：沿用衝突保護（keep 略過 / switch 重啟；未選擇則回報 conflict）
 * @returns {{steps:object[], conflicts:object[]}} steps 依組合順序；停止階段由 runRestart 反序處理
 */
export function planRestart({ keys, want, running, occupied = [], protectedKeys = [], otherStacks = {}, resolutions = {} }) {
  const steps = keys.map((key) => {
    const cur = running[key];
    if (cur === undefined) {
      if (protectedKeys.includes(key)) return { key, action: 'skip', reason: 'protected' };
      return occupied.includes(key) ? { key, action: 'restart', takeover: true } : { key, action: 'start' };
    }
    const usedBy = Object.keys(otherStacks).filter((n) => otherStacks[n].includes(key));
    if (usedBy.length === 0 || resolutions[key] === 'switch') return { key, action: 'restart' };
    if (resolutions[key] === 'keep') return { key, action: 'skip', reason: 'keep-existing', current: cur };
    return { key, action: 'conflict', usedBy, current: cur, wanted: want[key] };
  });
  return { steps, conflicts: steps.filter((s) => s.action === 'conflict') };
}

/**
 * 執行重啟計畫：先依反向依賴（下游先）平行停止所有 restart 成員，再依依賴順序平行啟動並等 port UP。
 * 停止失敗的成員不會啟動（避免舊程序還占著 port 就起新的），其上游（尚未停止）與下游也不啟動並標為 blocked；不相關的成員照常重啟。
 * @returns 同 runStart
 */
export async function runRestart(plan, deps) {
  const { dependsOn, limit } = deps;
  const stopKeys = plan.steps.filter((x) => x.action === 'restart').map((s) => s.key);
  const stopped = await runGraph(stopKeys, { dependsOn, limit, reverse: true, blockedMsg: (k, by) => `${k} 未重啟：下游 ${by} 停止失敗`, run: (k) => deps.stop(k) });
  const out = await runGraph(plan.steps.map((s) => s.key), {
    dependsOn, limit,
    blockedMsg: (k, by) => `${k} 未啟動：依賴 ${by} 未就緒`,
    run: async (k) => {
      const sr = stopped.get(k);
      if (sr && !sr.ok) throw new Error(sr.error);
      const s = plan.steps.find((x) => x.key === k);
      if (s.action === 'start' || s.action === 'restart') { await deps.gate?.(k); await deps.start(k); await deps.waitUp(k); }
    },
  });
  for (const [k, r] of stopped) if (!r.ok) out.set(k, r); // 停止階段的失敗／被擋下原樣回報
  return summarize(plan.steps, out);
}

/**
 * 規劃組合停止：反序停止；仍屬其他執行中組合的成員保留。
 * @param {string[]} keys 該組合已展開成員
 * @param {string} name 要停止的組合
 * @param {Record<string,string[]>} activeStacks 執行中組合：名稱 → 已展開成員
 */
export function planStop(keys, name, activeStacks) {
  const stop = [], keep = [];
  for (const key of [...keys].reverse()) {
    const by = Object.keys(activeStacks).filter((n) => n !== name && activeStacks[n].includes(key));
    if (by.length) keep.push({ key, by });
    else stop.push(key);
  }
  return { stop, keep };
}

/** 依反向依賴平行停止（下游先停，同時進行數 ≤ limit）；單一失敗不中斷其餘，最後回報失敗清單。 */
export async function runStop(plan, deps) {
  const out = await runGraph(plan.stop, { dependsOn: deps.dependsOn, limit: deps.limit, reverse: true, blockOnFail: false, run: (k) => deps.stop(k) });
  const failed = plan.stop.filter((k) => !out.get(k).ok).map((k) => ({ key: k, error: out.get(k).error }));
  return { ok: failed.length === 0, failed };
}

/** 絕不接管的系統程序（例如 macOS AirPlay 接收器 ControlCenter 占用 :5000）。 */
export const PROTECTED_COMMANDS = ['ControlCenter', 'launchd', 'kernel_task'];

/** 在 ps 的 comm 輸出中找出受保護程序名稱；沒有則回傳 null。 */
export function protectedHolder(comms) {
  for (const c of comms) {
    const hit = PROTECTED_COMMANDS.find((n) => c.includes(n));
    if (hit) return hit;
  }
  return null;
}

/**
 * 由 Orca 的 gitRemoteIdentity.canonicalKey（如 git.example.com/group/sub/my-app）
 * 或 remote URL 取出 GitLab 專案名；無 remote（canonicalKey 為 repo:<id>）時回傳 null。
 */
export function projectNameFromRemote(key) {
  if (!key || /^repo:/.test(key)) return null;
  const last = key.replace(/\/+$/, '').split('/').pop().replace(/\.git$/, '');
  return last || null;
}

/**
 * 服務顯示名稱：services.json 的 label 優先；否則「專案名 · role」。
 * 專案名取不到時依序退回 Orca repo 名、服務 key。
 */
export function serviceLabel(key, svc = {}, projectName = null) {
  if (svc.label) return svc.label;
  const base = projectName || svc.repo || key;
  return svc.role ? `${base} · ${svc.role}` : base;
}

/**
 * 把 canonicalKey（git.example.com/group/sub/my-app）或 remote URL 拆成 GitLab 主機與專案路徑。
 * 會去掉 scheme、帳密與 .git；沒有主機（如 repo:<id>）時回傳 null。
 * @returns {{host:string, path:string}|null}
 */
export function parseRemote(key) {
  if (!key || /^repo:/.test(key)) return null;
  const rest = key.replace(/^[a-z+]+:\/\//i, '').replace(/^[^@/]*@/, '').replace(/\.git\/?$/, '').replace(/\/+$/, '');
  const i = rest.indexOf('/');
  if (i <= 0 || !rest.slice(0, i).includes('.')) return null;
  return { host: rest.slice(0, i), path: rest.slice(i + 1) };
}

/** 從 glab api 的 stdout 取專案 name；非 JSON 或沒有 name 回傳 null。只解析 stdout（stderr 不混入）。 */
export function parseGitlabName(stdout) {
  try {
    const name = JSON.parse(stdout)?.name;
    return typeof name === 'string' && name.trim() ? name.trim() : null;
  } catch { return null; }
}

/**
 * 查 GitLab 專案顯示名稱；任何失敗（沒有 glab、連不上、逾時、格式錯）都回傳 null，由呼叫端退回路徑名。
 * @param {string} key canonicalKey 或 remote URL
 * @param {(host:string, encodedPath:string)=>Promise<string>} glabApi 取得 stdout 的函式（可注入 mock）
 */
export async function fetchGitlabName(key, glabApi) {
  const r = parseRemote(key);
  if (!r) return null;
  try { return parseGitlabName(await glabApi(r.host, encodeURIComponent(r.path))); } catch { return null; }
}

/** 專案顯示名稱：快取（GitLab name）優先，否則退回 origin 路徑名。 */
export function resolveProjectName(key, cache = {}) {
  return cache[key] || projectNameFromRemote(key);
}

const ROLE_RANK = { '後端': 0, '前端': 1 };

/**
 * 服務表格排序：先比專案名（不分大小寫、數字自然排序），同專案再比角色（後端 → 前端 → 其他依字母）。
 * @param {{project:string, role?:string}} a
 * @param {{project:string, role?:string}} b
 */
export function compareServices(a, b) {
  const cmp = (x, y) => x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
  const rank = (r) => ROLE_RANK[r] ?? 2;
  return cmp(a.project, b.project) || rank(a.role) - rank(b.role) || cmp(a.role || '', b.role || '');
}

/**
 * 把已排序的服務依專案分組（專案名相同者歸一組，保留順序）。
 * 只有一個服務的專案 single=true，UI 維持一列不加子層。
 * @param {{key:string, project:string}[]} sorted
 * @returns {{project:string, keys:string[], single:boolean}[]}
 */
export function groupServices(sorted) {
  const groups = [];
  for (const s of sorted) {
    const g = groups.find((x) => x.project === s.project);
    if (g) g.keys.push(s.key); else groups.push({ project: s.project, keys: [s.key] });
  }
  return groups.map((g) => ({ ...g, single: g.keys.length === 1 }));
}


/** 哪些組合以 "@name" 引用了指定組合。 */
export function stackReferrers(stacks, name) {
  return Object.keys(stacks).filter((n) => n !== name && stacks[n].includes(`@${name}`));
}

/**
 * 新增／編輯（含改名）組合，回傳新的 stacks（不改動輸入）。驗證失敗丟 Error（訊息可直接顯示在編輯器）。
 * - 名稱：去頭尾空白、不可空白、不可以 @ 開頭、不可與其他組合重複
 * - 成員：至少一個、不可重複；服務 key 必須在 knownKeys，"@組合" 必須存在；不可循環引用
 * - 改名時同步改寫其他組合的 "@舊名" 引用；保留組合原本的位置順序
 * @param {Record<string,string[]>} stacks
 * @param {{oldName?:string|null, name:string, members:string[]}} edit oldName 為 null 表示新增
 * @param {string[]} knownKeys Caddyfile 路由（服務 key）
 */
export function applyStackEdit(stacks, { oldName = null, name, members }, knownKeys) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new Error('組合名稱不可空白');
  if (n.length > 60) throw new Error('組合名稱過長（上限 60 字）');
  if (n.startsWith('@')) throw new Error('組合名稱不可以 @ 開頭');
  if (oldName !== null && !(oldName in stacks)) throw new Error(`找不到組合：${oldName}`);
  if (n in stacks && n !== oldName) throw new Error(`組合名稱重複：${n}`);
  if (!Array.isArray(members) || members.length === 0) throw new Error('至少要有一個成員');
  if (new Set(members).size !== members.length) throw new Error('成員不可重複');

  // 依原順序重建；改名時順便改寫其他組合的 @舊名
  const next = {};
  for (const [k, v] of Object.entries(stacks)) {
    if (k === oldName) next[n] = members;
    else next[k] = oldName && n !== oldName ? v.map((m) => (m === `@${oldName}` ? `@${n}` : m)) : [...v];
  }
  if (oldName === null) next[n] = members;

  for (const m of members) {
    if (m.startsWith('@')) { if (!(m.slice(1) in next)) throw new Error(`找不到被引用的組合：${m.slice(1)}`); }
    else if (!knownKeys.includes(m)) throw new Error(`未知服務：${m}`);
  }
  expandStack(next, n); // 循環引用會丟「組合循環引用：A → B → A」
  return next;
}

/** 刪除組合；被其他組合以 @ 引用時丟錯並列出引用者。 */
export function deleteStack(stacks, name) {
  if (!(name in stacks)) throw new Error(`找不到組合：${name}`);
  const refs = stackReferrers(stacks, name);
  if (refs.length) throw Object.assign(new Error(`組合 ${name} 被其他組合引用：${refs.join('、')}`), { referrers: refs });
  const { [name]: _, ...rest } = stacks;
  return rest;
}

/** 原子寫入 JSON：先寫暫存檔再 rename，失敗時清掉暫存檔並往上丟。格式固定為 2 空格縮排加結尾換行。 */
export function writeJsonAtomic(file, obj, { mode } = {}) {
  const tmp = `${file}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', mode ? { mode } : undefined);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* 暫存檔可能不存在 */ }
    throw e;
  }
}

/**
 * 重新建置成功後要不要重啟：devhub 啟動者停→啟；外部佔用者接管重啟；受保護的系統程序一律不碰。
 * @returns {{action:'build-only'|'restart'|'takeover'|'skip', reason?:string}}
 */
export function decideRebuildRestart({ restart, hasProc, listening, protectedBy }) {
  if (!restart) return { action: 'build-only' };
  if (hasProc) return { action: 'restart' };
  if (!listening) return { action: 'skip', reason: '服務已不在執行' };
  if (protectedBy) return { action: 'skip', reason: `port 被系統程序占用（${protectedBy}），不可接管` };
  return { action: 'takeover' };
}

/**
 * 靜態檔回應標頭與狀態。程式碼類（html／mjs／js／css）每次都要向伺服器驗證（no-cache + ETag），
 * 避免瀏覽器拿新版 index.html 配舊版模組；圖片類才用長快取。
 * @param {string} type Content-Type
 * @param {Buffer} body 檔案內容
 * @param {string|undefined} ifNoneMatch 請求的 If-None-Match 標頭
 * @returns {{status: number, headers: Record<string,string>}} 命中 ETag 時 status 為 304
 */
/**
 * 管理介面提供的靜態檔：請求路徑 → [專案內檔案, Content-Type]。頁面以相對路徑引用，
 * 所以 127.0.0.1:PORT 與 https://<host>/devhub/ 兩個入口都用同一張表（後者先剝掉 /devhub 前綴）。
 * 其餘路徑一律 404，不會把專案其他檔案（設定、token 路徑等）served 出去。
 */
export const ADMIN_ASSETS = {
  '/ui/stackstate.mjs': ['src/ui/stackstate.mjs', 'text/javascript; charset=utf-8'],
  '/ui/logdock.mjs': ['src/ui/logdock.mjs', 'text/javascript; charset=utf-8'],
  '/ui/uptime.mjs': ['src/ui/uptime.mjs', 'text/javascript; charset=utf-8'],
  '/ui/svcinfo.mjs': ['src/ui/svcinfo.mjs', 'text/javascript; charset=utf-8'],
  '/ui/notify.mjs': ['src/ui/notify.mjs', 'text/javascript; charset=utf-8'],
  '/ui/changes.mjs': ['src/ui/changes.mjs', 'text/javascript; charset=utf-8'],
  '/ui/toastq.mjs': ['src/ui/toastq.mjs', 'text/javascript; charset=utf-8'],
  '/ui/theme.mjs': ['src/ui/theme.mjs', 'text/javascript; charset=utf-8'],
  '/ui/headerstate.mjs': ['src/ui/headerstate.mjs', 'text/javascript; charset=utf-8'],
  '/ui/aisuggest.mjs': ['src/ui/aisuggest.mjs', 'text/javascript; charset=utf-8'],
  '/ui/i18n.mjs': ['src/ui/i18n.mjs', 'text/javascript; charset=utf-8'],
  '/ui/i18n/zh-TW.mjs': ['src/ui/i18n/zh-TW.mjs', 'text/javascript; charset=utf-8'],
  '/ui/i18n/en.mjs': ['src/ui/i18n/en.mjs', 'text/javascript; charset=utf-8'],
  '/ui/i18n/ja.mjs': ['src/ui/i18n/ja.mjs', 'text/javascript; charset=utf-8'],
  '/ui/i18n/ko.mjs': ['src/ui/i18n/ko.mjs', 'text/javascript; charset=utf-8'],
  '/ui/tokens.css': ['src/ui/tokens.css', 'text/css; charset=utf-8'],
  '/favicon.svg': ['src/ui/assets/icon.svg', 'image/svg+xml'],
  '/apple-touch-icon.png': ['src/ui/assets/apple-touch-icon.png', 'image/png'],
};

export function staticResponse(type, body, ifNoneMatch) {
  const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
  const isImage = /^image\//.test(type);
  const headers = { 'Content-Type': type, ETag: etag, 'Cache-Control': isImage ? 'public, max-age=86400' : 'no-cache' };
  const hit = ifNoneMatch && ifNoneMatch.split(',').some((t) => t.trim().replace(/^W\//, '') === etag);
  return { status: hit ? 304 : 200, headers };
}

/**
 * stale-while-revalidate 快取：有值就立即回傳，過期則在背景重抓；同一時間只會有一個重抓在進行。
 * fetch 應自行處理失敗（回傳要快取的值，例如沿用舊值）；若仍丟錯，保留舊值並把錯誤丟給等待者。
 * @template T
 * @param {{fetch:()=>Promise<T>, ttlMs:number, now?:()=>number}} o
 * @returns {{get:()=>Promise<T>, refresh:()=>Promise<T>, peek:()=>T|null, inflight:()=>boolean}}
 */
export function createSwr({ fetch, ttlMs, now = Date.now }) {
  let value = null, at = 0, pending = null;
  const refresh = () => (pending ??= (async () => fetch())().then((v) => { value = v; at = now(); return v; }).finally(() => { pending = null; }));
  return {
    refresh,
    peek: () => value,
    inflight: () => !!pending,
    async get() {
      if (value === null) return refresh();
      if (now() - at >= ttlMs) refresh().catch(() => {}); // 背景重抓，失敗時沿用舊值
      return value;
    },
  };
}

const LOG_STAMP = /^(?:\[devhub\] )?(\d{4}-\d{2}-\d{2}T[\d:.]+Z)/;

/**
 * 從 Log 文字取行：since 以行首的 ISO 時間判斷（devhub 自己寫的「啟動／重新建置」行都有），
 * 沒有時間的行沿用前一個時間（所以粒度是「每次啟動」）；開頭就沒有時間的行以檔案 mtime 判斷。再取最後 tail 行（0＝全部）。
 * @param {string} text
 * @param {{tail?:number, since?:number|null, mtimeMs?:number}} o since 為毫秒時間戳
 */
export function selectLogLines(text, { tail = 50, since = null, mtimeMs = 0 } = {}) {
  let lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (since != null) {
    let cur = null;
    lines = lines.filter((l) => { const m = LOG_STAMP.exec(l); if (m) cur = Date.parse(m[1]); return (cur ?? mtimeMs) >= since; });
  }
  return tail > 0 ? lines.slice(-tail) : lines;
}

/**
 * 外部指令失敗的指數退避：失敗後 baseMs、2×、4×…（上限 maxMs）內 blocked() 為 true，呼叫端應沿用上次成功的快取、不再呼叫外部指令；成功即重置。
 */
export function createBackoff({ baseMs = 30_000, maxMs = 300_000, now = Date.now } = {}) {
  let fails = 0, until = 0;
  return {
    blocked: () => now() < until,
    ok() { fails = 0; until = 0; },
    fail() { fails++; until = now() + Math.min(maxMs, baseMs * 2 ** (fails - 1)); },
    fails: () => fails,
  };
}

/**
 * 狀態快照：背景算好一份，讀取者直接拿，不在請求中計算。
 * 同一時間只有一個 compute 在跑；跑的當中又被要求更新，只會排一次接續的更新。
 * invalidate()（操作前後呼叫）讓之後的 get() 等到「操作之後才開始」的那次計算，避免讀到操作前的舊狀態。
 * compute 失敗時 get() 丟出該錯誤（例如設定檔壞掉），下一次成功即恢復。
 * @param {{compute:(refresh:boolean)=>Promise<any>, intervalMs?:number, idleMs?:number}} o idleMs 內沒人讀取就停止定時更新（分頁隱藏／無人使用時不耗 CPU）
 */
export function createSnapshotter({ compute, intervalMs = 2500, idleMs = 15_000, now = Date.now }) {
  let value = null, error = null, running = null, queued = null, queuedRefresh = false, waitFor = null, timer = null, lastRead = 0;
  const run = (arg) => {
    return (running = (async () => { try { value = await compute(arg); error = null; } catch (e) { error = e; } })().finally(() => { running = null; }));
  };
  /** 要求一次新計算；refresh=true 表示連 worktree 等快取一併重抓。回傳的 Promise 在「呼叫之後才開始」的那次計算完成時 resolve。 */
  const refresh = (arg = false) => {
    if (!running) return run(arg);
    queuedRefresh ||= arg;
    queued ??= running.then(() => { const a = queuedRefresh; queued = null; queuedRefresh = false; return run(a); });
    return queued;
  };
  const tick = () => { if (!running && now() - lastRead < idleMs) run(false); };
  return {
    refresh,
    invalidate: () => { const p = (waitFor = refresh()); p.finally(() => { if (waitFor === p) waitFor = null; }); return p; },
    async get() {
      lastRead = now();
      if (waitFor) await waitFor; else if (value === null && error === null) await (running ?? refresh());
      if (error) throw error;
      return value;
    },
    start() { timer ??= setInterval(tick, intervalMs); timer.unref?.(); },
    stop() { clearInterval(timer); timer = null; },
    tick,
  };
}

/**
 * 一次查出全部 port 監聽者的快取：TTL 內共用同一份，同時間只查一次（single-flight）。
 * @param {()=>Promise<Map<number,number[]>>} load
 */
export function createListenerCache({ load, ttlMs = 3000, now = Date.now }) {
  let map = null, at = 0, pending = null;
  return {
    async get() {
      if (map && now() - at < ttlMs) return map;
      pending ??= load().then((m) => { map = m; at = now(); return m; }).finally(() => { pending = null; });
      return pending;
    },
    invalidate() { map = null; },
  };
}
