// 組合卡片狀態推導（純函式，無相依；瀏覽器與測試共用）。

/**
 * 依成員的實際狀態推導組合狀態，不看「是不是由組合啟動」。
 * - 全部成員執行中（含被外部程序占用）→ 'all'；部分 → 'partial'；沒有 → 'none'
 * - 成員執行中但 worktree 與卡片選擇不同 → 列入 mismatched（燈仍算執行中）；容器／compose 沒有 worktree 之分，不比較
 * - canStop：只要有成員由本工具啟動（有 runningWorktree）即可停止
 * @param {{key:string, status:string, runningWorktree?:string}[]} members 依組合順序的成員狀態
 * @param {Record<string,string>} want 卡片上各成員選定的 worktree（key → path）
 * @returns {{state:'all'|'partial'|'none', running:number, total:number, canStop:boolean, mismatched:{key:string, current:string}[]}}
 */
export function stackStatus(members, want = {}) {
  const up = members.filter((m) => m.status === 'running' || m.status === 'occupied');
  const state = members.length && up.length === members.length ? 'all' : up.length ? 'partial' : 'none';
  const mismatched = up
    .filter((m) => (m.kind ?? 'process') === 'process' && m.runningWorktree && want[m.key] && m.runningWorktree !== want[m.key])
    .map((m) => ({ key: m.key, current: m.runningWorktree }));
  const missing = members.filter((m) => !up.includes(m) && m.configured !== false).length;
  return { state, running: up.length, total: members.length, missing, canStop: members.some((m) => m.runningWorktree), mismatched };
}

/**
 * 「啟動」按鈕狀態：全部執行中 → 停用並顯示「已全部執行」（另提供全部重啟）；
 * 部分執行中 → 「啟動其餘（n）」；全部停止 → 「啟動」。
 * @param {{state:string, missing:number}} ss stackStatus 的結果
 * @returns {{label:string, disabled:boolean, restart:boolean}} restart=true 表示要顯示「全部重啟」
 */
export function startButton(ss) {
  if (ss.state === 'all') return { label: '已全部執行', disabled: true, restart: true };
  if (ss.state === 'partial') return { label: `啟動其餘（${ss.missing}）`, disabled: ss.missing === 0, restart: false };
  return { label: '啟動', disabled: false, restart: false };
}

/**
 * 單一步驟的結果與原因（顯示給使用者）。
 * @param {{action:string, reason?:string, status:string, error?:string, takeover?:boolean, current?:string}} step
 * @param {{jobState?:string, wtLabel?:(p:string)=>string}} [o]
 * @returns {{kind:'started'|'skipped'|'failed'|'notrun'|'pending', text:string}}
 */
export function stepOutcome(step, { jobState = 'done', wtLabel = (p) => p } = {}) {
  if (step.status === 'failed') return { kind: 'failed', text: `失敗：${step.error || '未知原因'}` };
  if (step.status === 'blocked') return { kind: 'notrun', text: `未執行：${step.error || '依賴失敗'}` };
  if (step.status === 'pending' && jobState !== 'running') return { kind: 'notrun', text: '未執行（前一項失敗）' };
  if (jobState === 'running' && !['up', 'skipped'].includes(step.status)) return { kind: 'pending', text: { pending: '等待', starting: '啟動中', stopping: '停止舊的', waiting: '等待 port' }[step.status] || step.status };
  if (step.action === 'skip') {
    const text = {
      'same-worktree': '已在執行（同 worktree），略過',
      occupied: '已在執行（外部啟動），略過',
      protected: '系統程序占用，不處理，略過',
      'keep-existing': `沿用現有（使用中的 worktree 為 ${step.current ? wtLabel(step.current) : '—'}）`,
    }[step.reason] || '略過';
    return { kind: 'skipped', text };
  }
  if (step.action === 'restart') return { kind: 'started', text: step.takeover ? '已接管並重啟（原為外部啟動）' : '已重啟' };
  return { kind: 'started', text: '已啟動' };
}

/**
 * 啟動／重啟結果摘要：「名稱：啟動 2、略過 5、失敗 0」＋逐項明細。
 * @param {string} title 組合或專案名稱
 * @param {{key:string}[]} steps 伺服器回傳的 job.steps
 * @param {{jobState?:string, labelOf?:(k:string)=>string, wtLabel?:(p:string)=>string, error?:string}} [o]
 * @returns {{text:string, ok:boolean, counts:{started:number, skipped:number, failed:number, notrun:number}, lines:{key:string, label:string, kind:string, text:string}[]}}
 */
export function jobSummary(title, steps, { jobState = 'done', labelOf = (k) => k, wtLabel, error } = {}) {
  const lines = steps.map((x) => ({ key: x.key, label: labelOf(x.key), ...stepOutcome(x, { jobState, wtLabel }) }));
  const n = (k) => lines.filter((l) => l.kind === k).length;
  const counts = { started: n('started'), skipped: n('skipped'), failed: n('failed'), notrun: n('notrun') };
  const failed = counts.failed + (error && !counts.failed ? 1 : 0);
  const text = `${title}：啟動 ${counts.started}、略過 ${counts.skipped}、失敗 ${failed}${counts.notrun ? `、未執行 ${counts.notrun}` : ''}`;
  return { text, ok: jobState === 'done' && !failed, counts: { ...counts, failed }, lines };
}

/**
 * 專案列按鈕：與組合卡片同一套推導（只看已設定啟動方式的子服務）。
 * @param {{key:string, status:string, configured?:boolean}[]} members 專案的子服務
 * @param {{locked?:boolean}} [o] locked=有子服務正在啟停或啟動作業進行中
 * @returns {{state:string, running:number, label:string, startDisabled:boolean, restart:boolean}}
 */
export function groupButtons(members, { locked = false } = {}) {
  const conf = members.filter((m) => m.configured);
  const ss = stackStatus(conf);
  const sb = startButton(ss);
  return { state: ss.state, running: ss.running, label: sb.label === '啟動' ? '全部啟動' : sb.label, startDisabled: sb.disabled || locked || !conf.length, restart: sb.restart };
}

/**
 * 下拉選單的 worktree 選項；目前值不在清單（worktree 已被刪除）時補一個標示「已不存在」的選項，不靜默改選別的。
 * @param {{path:string, branch:string, isMain?:boolean}[]} list orca 目前的 worktree
 * @param {string} cur 目前選定的路徑
 * @returns {{path:string, label:string, missing:boolean}[]}
 */
export function wtOptionList(list, cur) {
  const opts = list.map((w) => ({ path: w.path, label: w.branch + (w.isMain ? '（主）' : ''), missing: false }));
  if (cur && !list.some((w) => w.path === cur)) opts.push({ path: cur, label: `${cur.split('/').pop()}（已不存在）`, missing: true });
  return opts;
}

/**
 * 點專案列時是否該切換展開／收合：點到互動元素（或其內部）、或使用者正在選取文字時不切換。
 * @param {{closest:(sel:string)=>unknown}|null} target 事件目標
 * @param {string} selection 目前選取的文字
 */
export function shouldToggleRow(target, selection = '') {
  return !!target && !selection && !target.closest('button,select,a,input,label,[data-no-toggle]');
}

/**
 * 衝突面板（成員正被其他組合使用）的選項。使用者已在介面選了 worktree 並按下啟動／重啟，
 * 預設就是套用新選擇（switch 排第一、預選）；沿用現有是次要選項，文字寫明兩者差異。
 * @param {{current:string, wanted:string, usedBy:string[]}} c 伺服器回報的衝突
 * @param {(p:string)=>string} [wtLabel] worktree 路徑 → 顯示名稱
 * @returns {{value:'switch'|'keep', label:string, checked:boolean}[]}
 */
export function conflictOptions(c, wtLabel = (p) => p) {
  const by = c.usedBy.join('、');
  if (c.current === c.wanted) return [
    { value: 'switch', label: `重啟（影響 ${by}）`, checked: true },
    { value: 'keep', label: '不重啟，沿用現有', checked: false },
  ];
  return [
    { value: 'switch', label: `切換到 ${wtLabel(c.wanted)} 並重啟（影響 ${by}）`, checked: true },
    { value: 'keep', label: `保留 ${wtLabel(c.current)}，不切換`, checked: false },
  ];
}
