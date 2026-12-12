// 側欄按鈕可以直接執行的動作（白名單）與背景工作清單。其他動作一律只填進 agent 輸入框（見 agent.mjs）。
// panel 只能指定「動作代碼＋服務 key」，指令列由這裡組出來，不接受任何自訂指令或參數。

/** 動作代碼 → devhub CLI 的參數；只放低風險、可重來的動作（沒有刪除、改設定、核准、tls、proxy）。 */
export const ACTIONS = {
  start: { service: true, argv: (name) => ['start', name] },
  stop: { service: true, argv: (name) => ['stop', name] },
  restart: { service: true, argv: (name) => ['restart', name] },
  checkUpdate: { service: false, argv: () => ['plugin', 'check'] },
};

/** 在側欄標示操作者，稽核紀錄看得出是從 Orca 側欄按的。 */
export const ACTOR = 'orca-panel';
/** 同時執行的上限。 */
export const MAX_RUNNING = 4;
/** 成功的結果留多久（失敗的留到使用者關掉）。 */
export const OK_KEEP_MS = 15_000;
/** 最多保留幾筆成功紀錄（另有 OK_KEEP_MS 時限）；失敗的不算在內，一律留到使用者關閉。 */
export const KEEP = 10;
/** 服務狀態多久重讀一次（不論有沒有工作在跑）。 */
export const REFRESH_MS = 5000;
/** 有工作在跑時多久讀一次進度。 */
export const JOB_MS = 1500;

/**
 * panel 每輪輪詢要做什麼：進度一律讀；服務狀態在第一次、有工作結束、或距上次讀取超過 REFRESH_MS 時重讀，
 * 所以另一項工作還在跑時，已完成的停止／重啟也會很快反映到按鈕上。
 * @param {{hasData:boolean, running:boolean, done:number, lastDone:number, sinceLoad:number}} s done：已結束的工作數。
 * @returns {{loadServices:boolean, delay:number}}
 */
export function pollPlan({ hasData, running, done, lastDone, sinceLoad }) {
  return { loadServices: !hasData || done !== lastDone || sinceLoad >= REFRESH_MS, delay: running ? JOB_MS : REFRESH_MS };
}

/**
 * 要傳給 CLI 的服務參數；找不到服務回傳 null。CLI 把純數字當 port、斜線開頭當代理路徑，
 * 手動設定成這種 key 的服務不能直接傳 key（會停到別的服務），改傳它獨有的 `:port`；沒有獨有的 port 就不執行。
 */
export function cliTarget(services, key) {
  const svc = services.find((s) => s.key === key);
  if (!svc) return null;
  if (!/^:?\d+$/.test(key) && !key.startsWith('/')) return key;
  return svc.port && services.filter((s) => s.port === svc.port).length === 1 ? `:${svc.port}` : null;
}

/**
 * @param {{run:(argv:string[])=>Promise<object>, services:()=>Promise<{key:string,port?:number}[]>, now?:()=>number}} deps
 *   run：執行 devhub CLI，成功回傳 JSON、失敗丟出原因；services：目前有哪些服務（key 與 port）。
 */
export function createJobs({ run, services, now = Date.now }) {
  const jobs = [];
  let seq = 0;

  /** 驗證後在背景執行；已有同一目標的工作在跑就回傳它。回傳 { ok, job } 或 { ok:false, reason }。 */
  async function start({ action, name } = {}) {
    if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) return { ok: false, reason: 'unknown' };
    const spec = ACTIONS[action];
    let target = name;
    if (spec.service) {
      // 只認得目前存在的服務 key；開頭是 - 的會被 CLI 當成選項
      if (typeof name !== 'string' || !name || name.startsWith('-')) return { ok: false, reason: 'unknown' };
      target = cliTarget(await services(), name);
      if (!target) return { ok: false, reason: 'unknown' };
    } else name = '';
    const same = jobs.find((j) => j.state === 'running' && j.name === name && (spec.service || j.action === action));
    if (same) return { ok: true, job: same };
    if (jobs.filter((j) => j.state === 'running').length >= MAX_RUNNING) return { ok: false, reason: 'busy' };
    const job = { id: `j${++seq}`, action, name, state: 'running', startedAt: now(), endedAt: null, output: '', result: null };
    jobs.unshift(job);
    run(spec.argv(target)).then(
      (json) => Object.assign(job, { state: 'ok', result: action === 'checkUpdate' ? json : null }),
      (e) => Object.assign(job, { state: 'failed', output: String(e?.message ?? e).slice(-4000) }),
    ).finally(() => { job.endedAt = now(); });
    return { ok: true, job };
  }

  /** 顯示用清單：進行中、失敗未關閉的、剛成功的。 */
  function list() {
    const t = now();
    for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].state === 'ok' && t - jobs[i].endedAt > OK_KEEP_MS) jobs.splice(i, 1);
    while (jobs.filter((j) => j.state === 'ok').length > KEEP) jobs.splice(jobs.findLastIndex((j) => j.state === 'ok'), 1);
    return jobs.map((j) => ({ ...j }));
  }

  /** 關掉一筆已結束的結果。 */
  function dismiss(id) {
    const i = jobs.findIndex((j) => j.id === id && j.state !== 'running');
    if (i >= 0) jobs.splice(i, 1);
    return i >= 0;
  }

  return { start, list, dismiss };
}
