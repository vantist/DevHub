// Log 停靠視窗的純計算（無相依；瀏覽器與測試共用）。

/** 開啟 Log 時預設高度佔視窗高度的比例 */
export const LOG_DEFAULT_RATIO = 0.45;
/** Log 高度下限（px） */
export const LOG_MIN = 120;
/** Log 高度上限佔視窗高度的比例 */
export const LOG_MAX_RATIO = 0.8;

/**
 * 把 Log 高度限制在 [LOG_MIN, 80vh]。
 * @param {number} h 想要的高度（px）
 * @param {number} vh 視窗高度（px）
 * @returns {number}
 */
export function clampLogHeight(h, vh) {
  return Math.round(Math.min(Math.max(h, LOG_MIN), vh * LOG_MAX_RATIO));
}

/** @param {number} vh 視窗高度 @returns {number} 預設高度（45vh，仍受上下限約束） */
export function defaultLogHeight(vh) {
  return clampLogHeight(vh * LOG_DEFAULT_RATIO, vh);
}

/**
 * 計算 Log 停靠後頁面需捲動的量，讓被點擊的列維持原位；
 * 原位會被 Log 蓋到時，改捲到可見區域（視窗扣掉 Log）底部附近。
 * @param {number} rowTop 開啟前該列頂端相對視窗的位置
 * @param {number} rowH 該列高度
 * @param {number} vh 視窗高度
 * @param {number} dockH Log 高度
 * @param {number} [margin] 列底與 Log 之間保留的空隙
 * @returns {number} 要往下捲的量（>=0；0 表示不用捲）
 */
export function dockScrollDelta(rowTop, rowH, vh, dockH, margin = 16) {
  const limit = vh - dockH - margin;
  const need = rowTop + rowH - limit;
  if (need <= 0) return 0;
  // 列比可見區域高時，至少讓列頂端貼齊視窗頂端，不要捲過頭
  return Math.max(0, Math.min(need, rowTop));
}

/**
 * 判斷 Log 是否停在底部附近（是則新內容進來時繼續自動跟隨）。
 * @param {number} scrollHeight 內容總高
 * @param {number} scrollTop 目前捲動位置
 * @param {number} clientHeight 可視高度
 * @param {number} [threshold] 距底部多少 px 內仍視為在底部
 * @returns {boolean}
 */
export function isAtBottom(scrollHeight, scrollTop, clientHeight, threshold = 40) {
  return scrollHeight - scrollTop - clientHeight < threshold;
}
