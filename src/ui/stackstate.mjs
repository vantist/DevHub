// 組合卡片狀態推導（純函式，只相依 ui/i18n.mjs；瀏覽器與測試共用）。
import { t } from './i18n.mjs';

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
  members = members.filter((m) => m.kind !== 'route');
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
  if (ss.total === 0) return { label: t('btn.start'), disabled: true, restart: false };
  if (ss.state === 'all') return { label: t('stack.allRunning'), disabled: true, restart: true };
  if (ss.state === 'partial') return { label: t('stack.startRest', { n: ss.missing }), disabled: ss.missing === 0, restart: false };
  return { label: t('btn.start'), disabled: false, restart: false };
}

/**
 * 單一步驟的結果與原因（顯示給使用者）。
 * @param {{action:string, reason?:string, status:string, error?:string, takeover?:boolean, current?:string}} step
 * @param {{jobState?:string, wtLabel?:(p:string)=>string}} [o]
 * @returns {{kind:'started'|'skipped'|'failed'|'notrun'|'pending', text:string}}
 */
export function stepOutcome(step, { jobState = 'done', wtLabel = (p) => p } = {}) {
  if (step.status === 'failed') return { kind: 'failed', text: t('step.failed', { err: step.error || t('step.unknown') }) };
  if (step.status === 'blocked') return { kind: 'notrun', text: t('step.blocked', { err: step.error || t('step.depFailed') }) };
  if (step.status === 'pending' && jobState !== 'running') return { kind: 'notrun', text: t('step.notRun') };
  if (jobState === 'running' && !['up', 'skipped'].includes(step.status)) return { kind: 'pending', text: ['pending', 'starting', 'stopping', 'waiting'].includes(step.status) ? t(`step.${step.status}`) : step.status };
  if (step.action === 'skip') {
    const text = ['same-worktree', 'occupied', 'protected', 'keep-existing'].includes(step.reason) ? t(`step.skip.${step.reason}`, { wt: step.current ? wtLabel(step.current) : '—' }) : t('step.skip');
    return { kind: 'skipped', text };
  }
  if (step.action === 'restart') return { kind: 'started', text: step.takeover ? t('step.takeover') : t('step.restarted') };
  return { kind: 'started', text: t('step.started') };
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
  const text = t('job.summary', { title, started: counts.started, skipped: counts.skipped, failed }) + (counts.notrun ? t('job.summaryNotRun', { n: counts.notrun }) : '');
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
  return { state: ss.state, running: ss.running, label: ss.state === 'none' ? t('btn.startAll') : sb.label, startDisabled: sb.disabled || locked || !conf.length, restart: sb.restart };
}

/**
 * 下拉選單的 worktree 選項；目前值不在清單（worktree 已被刪除）時補一個標示「已不存在」的選項，不靜默改選別的。
 * @param {{path:string, branch:string, isMain?:boolean}[]} list orca 目前的 worktree
 * @param {string} cur 目前選定的路徑
 * @returns {{path:string, label:string, missing:boolean}[]}
 */
export function wtOptionList(list, cur) {
  const opts = list.map((w) => ({ path: w.path, label: w.branch + (w.isMain ? t('wt.mainSuffix') : ''), missing: false }));
  if (cur && !list.some((w) => w.path === cur)) opts.push({ path: cur, label: t('wt.gone', { name: cur.split('/').pop() }), missing: true });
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
  const by = c.usedBy.join(t('sep'));
  if (c.current === c.wanted) return [
    { value: 'switch', label: t('opt.restartAffects', { by }), checked: true },
    { value: 'keep', label: t('opt.keepCurrent'), checked: false },
  ];
  return [
    { value: 'switch', label: t('opt.switchRestart', { wt: wtLabel(c.wanted), by }), checked: true },
    { value: 'keep', label: t('opt.keepWt', { wt: wtLabel(c.current) }), checked: false },
  ];
}

/**
 * worktree 切換選單（服務表格與組合卡片共用）的項目：只列這個專案（repo）的 worktree。
 * 選定的 worktree 已不在清單時補一項「已不存在」（沿用 wtOptionList）。claims 為該 repo 服務的 agent 保留，依保留的 worktree 對到項目；
 * details 是 /api/worktree-details 的結果（舊伺服器沒有就是空的，欄位顯示為 null）。query 以分支或路徑過濾（不分大小寫）。
 * @param {{path:string, branch:string, isMain?:boolean}[]} list
 * @param {string} cur 目前使用中的路徑
 * @param {{claims?:{worktree:string, label:string, actor:string, reason?:string}[], details?:Record<string,{dirty:boolean|null, lastCommitAt:number|null}>, query?:string}} [o]
 */
export function wtPickItems(list, cur, { claims = [], details = {}, query = '' } = {}) {
  const q = query.trim().toLowerCase();
  return wtOptionList(list, cur).map((o) => {
    const w = list.find((x) => x.path === o.path), d = details[o.path];
    return { path: o.path, branch: w ? w.branch : o.label, isMain: !!w?.isMain, missing: o.missing, current: o.path === cur,
      dirty: d?.dirty ?? null, lastCommitAt: d?.lastCommitAt ?? null, claims: claims.filter((c) => c.worktree === o.path) };
  }).filter((x) => !q || x.branch.toLowerCase().includes(q) || x.path.toLowerCase().includes(q));
}

/**
 * 組合卡片依專案分段：同一個 repo 的成員一段（依第一次出現的順序），不需要 worktree 的成員（容器、沒有 repo）放最後一段（repo 為 null）。
 * @param {{key:string, repo?:string, project?:string}[]} members 依組合順序
 * @returns {{repo:string|null, project:string, members:object[]}[]}
 */
export function stackSections(members) {
  const out = [], rest = [];
  for (const m of members) {
    if (!m.repo) { rest.push(m); continue; }
    const s = out.find((x) => x.repo === m.repo);
    if (s) s.members.push(m); else out.push({ repo: m.repo, project: m.project || m.repo, members: [m] });
  }
  return rest.length ? [...out, { repo: null, project: '', members: rest }] : out;
}

/**
 * 兩段式確認的共用步驟：第一次只標記待確認，第二次才放行並清掉標記。
 * 服務列與組合 chip 的「解除保留」共用，兩處的確認狀態（以服務 key 為單位）因此同步。
 * @param {Record<string, boolean>} pending 待確認標記
 * @param {string} key 服務 key
 * @returns {boolean} true＝已確認可執行；false＝剛標記，等使用者再按一次
 */
export const confirmTwice = (pending, key) => {
  if (!pending[key]) { pending[key] = true; return false; }
  delete pending[key];
  return true;
};

/**
 * 保留（claim）的完整說明。介面每個顯示保留的地方（服務列、組合 chip、worktree 切換器、覆寫確認）都用這一份，內容才會一致。
 * 保留只會到期或被解除（和 agent session 是否還在無關），所以寫到期時刻；舊資料沒有的欄位略過。
 * @param {{actor:string, origin?:string, session?:string, reason?:string, createdAt:number, expiresAt:number}} c
 * @param {{actor:string, worktree:string, time:(ms:number)=>string}} o actor 與被保留 worktree 的顯示文字、時刻格式
 * @returns {string[]} 一行一項
 */
export const claimLines = (c, { actor, worktree, time }) => [
  actor,
  c.origin && t('who.where', { wt: c.origin }),
  c.session && t('who.session', { session: c.session }),
  t('claim.worktree', { wt: worktree }),
  c.reason ? t('claim.reason', { reason: c.reason }) : t('claim.noReason'),
  t('who.since', { at: time(c.createdAt) }),
  t('claim.expiresAt', { at: time(c.expiresAt) }),
  t('claim.howRelease'),
].filter(Boolean);

/** 分支色票數量（tokens.css 的 --wt-0 … --wt-5）。 */
export const BRANCH_COLORS = 6;

/**
 * 分支名稱 → 色票編號：服務表格、組合卡片與切換選單共用，同名分支同色。以名稱雜湊決定起點，被占用就往後找空位，
 * 所以同一組分支名稱每次結果相同，分支數不超過色票數時不會撞色；超過才開始重複（分支名稱一律以文字呈現，顏色只是輔助）。
 * @param {string[]} names 目前所有分支名稱（可重複、順序不拘）
 * @param {number} [n] 色票數量
 * @returns {Map<string, number>}
 */
export function branchSlots(names, n = BRANCH_COLORS) {
  const out = new Map(); let used = new Set();
  for (const name of [...new Set(names)].sort()) {
    let h = 0;
    for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
    let i = h % n;
    for (let k = 0; k < n && used.has(i); k++) i = (i + 1) % n;
    used.add(i); if (used.size >= n) used = new Set();
    out.set(name, i);
  }
  return out;
}
