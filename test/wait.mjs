// 測試用的條件等待：輪詢到條件成立或逾時（逾時丟錯並說明在等什麼）。取代固定 sleep，高負載下不會因為太早檢查而偶發失敗。
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 反覆呼叫 fn 直到回傳真值（非 undefined／null／false）；fn 丟錯視為尚未成立，逾時時把最後一次的錯誤帶出來。
 * @template T
 * @param {() => T | Promise<T>} fn
 * @param {{timeout?: number, interval?: number, what?: string}} [o] timeout 預設 90 秒（含 orca 失敗後 30 秒的退避再重試）；條件成立就立刻返回，不影響平常的速度
 * @returns {Promise<T>} fn 的回傳值
 */
export async function waitFor(fn, { timeout = 90_000, interval = 100, what = '條件' } = {}) {
  const t0 = Date.now();
  let last;
  for (;;) {
    try { const v = await fn(); if (v !== undefined && v !== null && v !== false) return v; last = undefined; } catch (e) { last = e; }
    if (Date.now() - t0 > timeout) throw new Error(`等待逾時（${timeout}ms）：${what}${last ? `；最後的錯誤：${last.message}` : ''}`);
    await sleep(interval);
  }
}

/** /api/state 的回應（原物件、{body}、{json} 皆可）是否已取得 worktree 清單；啟動後第一次請求可能在背景抓取 orca 完成前就回來，高負載下尤其明顯。 */
export const hasWorktrees = (s) => { const w = (s?.body ?? s?.json ?? s)?.worktrees; return !!w && Object.keys(w).length > 0; };
