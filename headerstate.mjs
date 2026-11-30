/**
 * 頁首狀態膠囊與 popover 的純邏輯（不碰 DOM，方便測試）。
 * level：ok＝正常、warn＝需注意、bad＝異常、off＝未啟用／未執行。
 */

/** 憑證剩餘天數 ≤ 此值顯示警告色；≤ CERT_BAD_DAYS 顯示異常色。 */
export const CERT_WARN_DAYS = 14;
export const CERT_BAD_DAYS = 3;

/** @param {{enabled:boolean, phase?:string, https:{listening:boolean,error?:string}, http:{listening:boolean,error?:string}}} p */
export function proxyPill(p) {
  if (!p.enabled) return { text: 'Proxy 停用', level: 'off' };
  if (p.https.error || p.http.error || p.phase === 'error') return { text: 'Proxy 異常', level: 'bad' };
  if (p.phase === 'starting') return { text: 'Proxy 啟動中', level: 'warn' };
  if (!p.https.listening && !p.http.listening) return { text: 'Proxy 未監聽', level: 'warn' };
  return { text: 'Proxy', level: 'ok' };
}

/** 沒有憑證資訊（代理停用或尚未申請）回傳 null，頁首不顯示這顆膠囊。 */
export function certPill(p) {
  if (!p.enabled) return null;
  if (p.certError) return { text: '憑證異常', level: 'bad' };
  if (!p.cert) return null;
  const d = p.cert.daysLeft;
  if (d < 0) return { text: '憑證已過期', level: 'bad' };
  const level = d <= CERT_BAD_DAYS ? 'bad' : d <= CERT_WARN_DAYS || p.acmeEnv === 'staging' ? 'warn' : 'ok';
  return { text: `憑證 ${d} 天`, level };
}

/** 沒有容器服務（machine 為 null）時回傳 null。 */
export function machinePill(m) {
  if (!m) return null;
  const name = m.engine === 'docker' ? 'Docker' : 'Podman';
  if (m.busy) return { text: `${name} ${m.busy === 'starting' ? '啟動中' : '停止中'}`, level: 'warn' };
  if (m.error) return { text: `${name} 異常`, level: 'bad' };
  return m.running ? { text: name, level: 'ok' } : { text: `${name} 未執行`, level: 'off' };
}

/**
 * 版本提示膠囊（優先序：需重啟伺服器 > 新版 > 介面已更新 > 檢查失敗）；沒有要說的回傳 null（不佔版面）。
 * uiStale：頁面載入後伺服器的介面資產已換新（不需重啟，重新整理即可）；這項與版本檢查是否停用無關。
 */
export function updatePill(u, uiStale = false) {
  if (u?.enabled && u.restartNeeded) return { text: '需重啟伺服器', level: 'warn' };
  if (u?.enabled && u.updateAvailable) return { text: `新版 ${u.remote}`, level: 'warn' };
  if (uiStale) return { text: '介面已更新', level: 'ok' };
  if (u?.enabled && u.showError) return { text: '版本檢查失敗', level: 'off' };
  return null;
}

/**
 * 版本膠囊 popover 的內容描述（純資料，index.html 負責轉成 HTML）：title 與 steps（步驟文字，code 以 {code} 標記由呼叫端處理）。
 * 三種更新提示：介面已換新（重新整理）、需要重啟 devhub 伺服器（服務不受影響）、新版尚未安裝（先更新 plugin；依 u.restart 說明要不要重啟）。
 * @returns {{title:string, note:string, reload:boolean}|null}
 */
export function updateNote(u, uiStale = false) {
  if (u?.enabled && u.restartNeeded) return { title: '需要重啟 devhub 伺服器', note: '已安裝的新版含核心變更。重啟只會換掉 devhub 伺服器；它管理的服務與容器維持原狀，代理會短暫中斷數秒。', reload: false };
  if (u?.enabled && u.updateAvailable) return { title: `新版 ${u.remote}`, note: u.restart === 'none' ? '不需重啟：更新 plugin 後，重新整理本頁即可套用。' : '更新後需要重啟 devhub 伺服器（服務不受影響）。', reload: false };
  if (uiStale) return { title: '介面已更新', note: '伺服器已換上新版介面，不需重啟；重新整理本頁即可套用。', reload: true };
  return null;
}

/** 版本膠囊 popover 是否提供「立即重啟 devhub 伺服器」：只在需要重啟時（已安裝的新版含核心變更，或來源已更新但執行中的仍是舊版）。 */
export const canRestartServer = (u) => !!(u?.enabled && (u.restartNeeded || u.restartOnly));

/** 重啟後新伺服器是否就緒：GET /api/server 有回應且 startedAt 與重啟前不同（舊伺服器還在時 startedAt 相同）。 */
export const serverRestarted = (before, cur) => !!(cur?.devhub && before?.startedAt != null && cur.startedAt != null && cur.startedAt !== before.startedAt);

const REPO_URL = 'https://github.com/vantist/DevHub';
/** 某版的 GitHub Release 頁。 */
export const releaseUrl = (v) => `${REPO_URL}/releases/tag/v${v}`;
/** 官網更新紀錄頁（lang：zh／en）；給版本就帶該版的錨點。 */
export const changelogUrl = (lang = 'zh', v = null) => `https://devhub.vantist.dev/${lang === 'en' ? 'en/' : ''}changelog/${v ? `#v${String(v).replace(/\./g, '-')}` : ''}`;

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = (s) => escHtml(s).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
/** CHANGELOG 一版的 markdown 轉成安全的 HTML（先跳脫再加標記）：列點、段落、粗體、行內程式碼；連結只留文字，程式碼區塊以 pre 呈現。 */
export function changeHtml(body) {
  const out = [];
  let list = false, fence = null;
  const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of String(body ?? '').split(/\r?\n/)) {
    if (fence) { if (line.startsWith('```')) { out.push(`<pre>${escHtml(fence.join('\n'))}</pre>`); fence = null; } else fence.push(line); continue; }
    if (line.startsWith('```')) { close(); fence = []; continue; }
    const li = /^- (.*)$/.exec(line);
    if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(li[1])}</li>`); continue; }
    close();
    if (line.trim()) out.push(`<p>${inline(line.trim())}</p>`);
  }
  close();
  return out.join('');
}

/**
 * popover 開關狀態機：state 為目前開著的 id 或 null。
 * restoreFocus：是否要把焦點還給觸發按鈕（只有 Esc 需要；點外面或點觸發鈕本身不需要）。
 * @param {string|null} state
 * @param {{type:'toggle',id:string}|{type:'escape'}|{type:'outside'}|{type:'close'}} ev
 */
export function popReduce(state, ev) {
  if (ev.type === 'toggle') return { open: state === ev.id ? null : ev.id, restoreFocus: false };
  if (ev.type === 'escape') return { open: null, restoreFocus: state !== null };
  return { open: null, restoreFocus: false };
}
