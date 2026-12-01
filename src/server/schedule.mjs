// 服務定時重啟（restartAt）的純邏輯：HH:MM 清單的驗證與標準化、下一次時間、某段時間內到期的時間點（零依賴，時間一律是伺服器本機時間）。
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** 到期寬限（毫秒）：排程點過了這麼久才被看到（電腦睡眠、事件迴圈卡住）就視為錯過、不補跑。 */
export const RESTART_GRACE_MS = 2 * 60_000;
/** 一個服務最多幾個時間點。 */
export const RESTART_AT_MAX = 24;

/** 兩位數補零的 HH:MM（"4:00" → "04:00"）。 */
const pad = (h, m) => `${String(h).padStart(2, '0')}:${m}`;

/**
 * 標準化並驗證重啟時間清單：每項 "HH:MM"（24 小時制），去重、由早到晚排序；未設或空清單回傳 undefined（不寫入設定檔）。
 * @param {unknown} v
 * @returns {string[]|undefined}
 * @throws {Error} 格式錯誤（訊息可直接顯示在編輯器與 CLI）
 */
export function normalizeRestartAt(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (!Array.isArray(v)) throw new Error('restartAt 必須是 HH:MM 清單，例如 ["04:00", "13:30"]');
  const out = new Set();
  for (const x of v) {
    const m = HHMM.exec(typeof x === 'string' ? x.trim() : '');
    if (!m) throw new Error(`restartAt 的時間格式必須是 HH:MM（00:00–23:59，24 小時制）：${JSON.stringify(x)}`);
    out.add(pad(m[1], m[2]));
  }
  if (out.size > RESTART_AT_MAX) throw new Error(`restartAt 最多 ${RESTART_AT_MAX} 個時間`);
  return out.size ? [...out].sort() : undefined;
}

/** 某天（以 base 的本機日期為準）的 HH:MM 對應的毫秒時間。 */
const atOnDay = (base, hhmm, dayOffset = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, h, m, 0, 0).getTime();
};

/**
 * 嚴格晚於 fromMs 的下一個排程時間（毫秒）；沒有設定時間回傳 null。
 * @param {string[]|undefined} times 已標準化的 HH:MM 清單
 * @param {number} fromMs
 */
export function nextRestartAt(times, fromMs) {
  if (!times?.length) return null;
  const base = new Date(fromMs);
  for (const d of [0, 1]) for (const t of times) { const at = atOnDay(base, t, d); if (at > fromMs) return at; }
  return null; // 不會發生：明天的第一個時間一定晚於現在
}

/**
 * 落在 (fromMs, toMs] 的排程時間（毫秒，由早到晚）。跨日時一併檢查前一天。
 * @param {string[]|undefined} times
 */
export function dueRestarts(times, fromMs, toMs) {
  if (!times?.length || toMs <= fromMs) return [];
  const out = [];
  for (const d of [-1, 0]) for (const t of times) { const at = atOnDay(new Date(toMs), t, d); if (at > fromMs && at <= toMs) out.push(at); }
  return out.sort((a, b) => a - b);
}

/** 本機時間的 HH:MM（稽核紀錄與 Log 用）。 */
export const hhmmOf = (ms) => new Date(ms).toTimeString().slice(0, 5);

/**
 * 依操作改寫時間清單（PUT /api/services/:key/restart-at 與 CLI／MCP 共用）。
 * set＝整份取代、add＝加入、remove＝移除、clear＝清空；add 與 remove 對已存在／不存在的項目是冪等的。
 * @param {string[]|undefined} current 目前已標準化的清單
 * @param {'set'|'add'|'remove'|'clear'} mode
 * @param {unknown} times
 * @returns {{restartAt: string[]|undefined, added: string[], removed: string[], ignored: string[]}} ignored：add 時已存在、remove 時本來就沒有的項目
 */
export function editRestartAt(current, mode, times) {
  const cur = current ?? [];
  if (mode === 'clear') return { restartAt: undefined, added: [], removed: [...cur], ignored: [] };
  if (!['set', 'add', 'remove'].includes(mode)) throw new Error('mode 必須是 set、add、remove 或 clear');
  const given = normalizeRestartAt(times);
  if (!given) throw new Error(`${mode} 需要至少一個 HH:MM 時間（要全部移除請用 clear）`);
  if (mode === 'set') return { restartAt: given, added: given.filter((t) => !cur.includes(t)), removed: cur.filter((t) => !given.includes(t)), ignored: [] };
  if (mode === 'add') return { restartAt: normalizeRestartAt([...cur, ...given]), added: given.filter((t) => !cur.includes(t)), removed: [], ignored: given.filter((t) => cur.includes(t)) };
  return { restartAt: normalizeRestartAt(cur.filter((t) => !given.includes(t))), added: [], removed: given.filter((t) => cur.includes(t)), ignored: given.filter((t) => !cur.includes(t)) };
}

/**
 * 定時重啟排程器（時間與所有副作用都由呼叫端注入，方便測試）。每次 tick 檢查「上次 tick 之後、且不超過寬限」的排程點：
 * - 沒有執行中的服務（running 回傳 null）：什麼都不做，也不記錄（停止中的服務不會被啟動）
 * - 被保留（claimOf 有值）：略過並以 record 記下（action 'skip'）
 * - 其餘呼叫 restart；成功或失敗都以 record 記下（action 'restart'），失敗不會中斷其他服務
 * 啟動時以當下為起點、超過寬限的排程點不補跑：devhub 沒在跑或電腦睡眠錯過的時間直接略過。
 * @param {object} o
 * @param {()=>number} [o.now]
 * @param {()=>Record<string,{restartAt?:string[]}>} o.services 目前設定的服務（讀不到設定時丟錯，該輪略過）
 * @param {(key:string, svc:object)=>Promise<{worktree?:string}|null>} o.running 服務執行中回傳要重啟的目標（worktree），否則 null
 * @param {(key:string)=>object|null} o.claimOf 目前有效的保留
 * @param {(key:string, svc:object, target:{worktree?:string})=>Promise<void>} o.restart 沿用手動重啟的流程；失敗丟錯
 * @param {(r:{key:string, svc:object, at:number, action:'restart'|'skip', ok:boolean, error?:string, claim?:object, worktree?:string, ms:number})=>void} o.record
 * @param {number} [o.graceMs]
 */
export function createScheduler({ now = Date.now, services, running, claimOf, restart, record, graceMs = RESTART_GRACE_MS }) {
  let last = now();
  const one = async (key, svc, at) => {
    const t0 = now();
    const target = await running(key, svc);
    if (!target) return;
    const claim = claimOf(key);
    if (claim) return record({ key, svc, at, action: 'skip', ok: true, claim, worktree: target.worktree, ms: now() - t0 });
    try { await restart(key, svc, target); record({ key, svc, at, action: 'restart', ok: true, worktree: target.worktree, ms: now() - t0 }); }
    catch (e) { record({ key, svc, at, action: 'restart', ok: false, error: String(e?.message ?? e).slice(0, 300), worktree: target.worktree, ms: now() - t0 }); }
  };
  return {
    /** 先推進起點再執行：重啟可能很久，期間的下一輪各自處理自己的時間窗，不會重複也不會漏。 */
    async tick() {
      const t = now(), from = Math.max(last, t - graceMs);
      last = t;
      let all;
      try { all = services(); } catch { return; }
      await Promise.all(Object.entries(all).flatMap(([key, svc]) => dueRestarts(svc.restartAt, from, t).slice(-1).map((at) => one(key, svc, at).catch(() => {}))));
    },
  };
}
