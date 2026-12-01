/** 經過時間顯示：<1 分 `16s`、<1 小時 `4m`、其餘 `1h23m`。 */
export function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h${Math.floor(s % 3600 / 60)}m`;
}

/** 「停止中」固定以秒顯示（逾 60 秒仍是 `90s`）。 */
export const formatSeconds = (ms) => `${Math.max(0, Math.floor(ms / 1000))}s`;

/** 計時元素的文字：data-fmt="s" 用秒，否則用 formatElapsed；data-pre 為前綴。 */
export function elapsedText(since, now, fmt, pre = '') {
  return pre + (fmt === 's' ? formatSeconds(now - since) : formatElapsed(now - since));
}

/**
 * 只更新 root 內 `[data-since]`（已經過）與 `[data-until]`（剩餘倒數，到 0 為止）元素的文字，且文字真的改變才寫入 DOM（不重繪、不影響下拉／編輯器／Log）。
 * @returns 實際寫入的元素數
 */
export function tickElapsed(root, now = Date.now()) {
  let n = 0;
  for (const el of root.querySelectorAll('[data-since],[data-until]')) {
    const t = el.dataset.until ? formatElapsed(Number(el.dataset.until) - now) : elapsedText(Number(el.dataset.since), now, el.dataset.fmt, el.dataset.pre);
    if (el.textContent !== t) { el.textContent = t; n++; }
  }
  return n;
}
