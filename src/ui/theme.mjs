/**
 * 外觀（淺色／深色／跟隨系統）的純邏輯，瀏覽器與測試共用。
 * 「系統」不寫入 <html data-theme>，tokens.css 的 prefers-color-scheme 自然生效，所以作業系統切換時會即時跟上。
 * index.html <head> 的行內小段程式（避免載入時閃一下錯的主題）與這裡的 THEME_KEY、規則保持一致。
 */

/** localStorage 的鍵；沒有值＝系統。 */
export const THEME_KEY = 'devhub.theme';
/** 選項順序：系統（預設）、淺色、深色；icon 是 24 格 SVG 內容。 */
export const THEMES = [
  { value: 'system', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>' },
  { value: 'light', icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>' },
  { value: 'dark', icon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>' },
];

/** 不認得的值（壞資料、舊版）一律當作系統。 */
export const normalizeTheme = (v) => (v === 'light' || v === 'dark' ? v : 'system');

/** 讀取已存的選擇；storage 可能不存在或丟例外（私密模式、被停用），一律退回系統。 */
export function readTheme(storage) {
  try { return normalizeTheme(storage?.getItem(THEME_KEY)); } catch { return 'system'; }
}

/** 寫入選擇；系統＝移除鍵。失敗不丟例外，回傳是否存成功（失敗時本次仍有效，只是不記住）。 */
export function writeTheme(storage, theme) {
  try {
    if (normalizeTheme(theme) === 'system') storage?.removeItem(THEME_KEY); else storage?.setItem(THEME_KEY, theme);
    return true;
  } catch { return false; }
}

/** 套用到 <html>：light／dark 設 data-theme，系統則移除（交給 prefers-color-scheme）。 */
export function applyTheme(root, theme) {
  const v = normalizeTheme(theme);
  if (v === 'system') delete root.dataset.theme; else root.dataset.theme = v;
  return v;
}
