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
/** 最多保留幾筆。 */
export const KEEP = 10;

/**
 * @param {{run:(argv:string[])=>Promise<object>, keys:()=>Promise<string[]>, now?:()=>number}} deps
 *   run：執行 devhub CLI，成功回傳 JSON、失敗丟出原因；keys：目前有哪些服務。
 */
export function createJobs({ run, keys, now = Date.now }) {
  const jobs = [];
  let seq = 0;

  /** 驗證後在背景執行；已有同一目標的工作在跑就回傳它。回傳 { ok, job } 或 { ok:false, reason }。 */
  async function start({ action, name } = {}) {
    if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) return { ok: false, reason: 'unknown' };
    const spec = ACTIONS[action];
    if (spec.service) {
      // 只認得目前存在的服務 key；開頭是 - 的會被 CLI 當成選項
      if (typeof name !== 'string' || !name || name.startsWith('-') || !(await keys()).includes(name)) return { ok: false, reason: 'unknown' };
    } else name = '';
    const same = jobs.find((j) => j.state === 'running' && j.name === name && (spec.service || j.action === action));
    if (same) return { ok: true, job: same };
    if (jobs.filter((j) => j.state === 'running').length >= MAX_RUNNING) return { ok: false, reason: 'busy' };
    const job = { id: `j${++seq}`, action, name, state: 'running', startedAt: now(), endedAt: null, output: '', result: null };
    jobs.unshift(job);
    run(spec.argv(name)).then(
      (json) => Object.assign(job, { state: 'ok', result: action === 'checkUpdate' ? json : null }),
      (e) => Object.assign(job, { state: 'failed', output: String(e?.message ?? e).slice(-4000) }),
    ).finally(() => { job.endedAt = now(); });
    return { ok: true, job };
  }

  /** 顯示用清單：進行中、失敗未關閉的、剛成功的。 */
  function list() {
    const t = now();
    for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].state === 'ok' && t - jobs[i].endedAt > OK_KEEP_MS) jobs.splice(i, 1);
    while (jobs.length > KEEP) { const i = jobs.findLastIndex((j) => j.state !== 'running'); if (i < 0) break; jobs.splice(i, 1); }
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
