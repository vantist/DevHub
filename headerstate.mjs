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

/** 新版提示膠囊：沒新版且沒有持續性錯誤時回傳 null（不佔版面）；停用檢查也是 null。 */
export function updatePill(u) {
  if (!u || !u.enabled) return null;
  if (u.updateAvailable) return { text: `新版 ${u.remote}`, level: 'warn' };
  if (u.showError) return { text: '版本檢查失敗', level: 'off' };
  return null;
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
