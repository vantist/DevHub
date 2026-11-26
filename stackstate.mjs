// 組合卡片狀態推導（純函式，無相依；瀏覽器與測試共用）。

/**
 * 依成員的實際狀態推導組合狀態，不看「是不是由組合啟動」。
 * - 全部成員執行中（含被外部程序占用）→ 'all'；部分 → 'partial'；沒有 → 'none'
 * - 成員執行中但 worktree 與卡片選擇不同 → 列入 mismatched（燈仍算執行中）
 * - canStop：只要有成員由本工具啟動（有 runningWorktree）即可停止
 * @param {{key:string, status:string, runningWorktree?:string}[]} members 依組合順序的成員狀態
 * @param {Record<string,string>} want 卡片上各成員選定的 worktree（key → path）
 * @returns {{state:'all'|'partial'|'none', running:number, total:number, canStop:boolean, mismatched:{key:string, current:string}[]}}
 */
export function stackStatus(members, want = {}) {
  const up = members.filter((m) => m.status === 'running' || m.status === 'occupied');
  const state = members.length && up.length === members.length ? 'all' : up.length ? 'partial' : 'none';
  const mismatched = up
    .filter((m) => m.runningWorktree && want[m.key] && m.runningWorktree !== want[m.key])
    .map((m) => ({ key: m.key, current: m.runningWorktree }));
  return { state, running: up.length, total: members.length, canStop: members.some((m) => m.runningWorktree), mismatched };
}
