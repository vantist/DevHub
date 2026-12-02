// 管理 API 防跨站／DNS rebinding。啟動指令可由網頁設定，等同本機遠端執行，所以所有請求都要過這關。

/**
 * 檢查一個管理介面請求，通過回傳 null，否則回傳 {status, message}。
 * - Host：只接受 127.0.0.1:<port>、localhost:<port>；經代理時接受設定的公開主機名稱（可帶 https port）
 * - Origin：有帶就必須與 Host 同源（含 "null" 也拒絕）
 * - 非 GET/HEAD：必須有自訂標頭 X-Devhub: 1 與 Content-Type: application/json（跨站簡單請求做不到）
 * - Sec-Fetch-Site：瀏覽器標明是跨站／同站不同源的非導覽請求（fetch、img、script 等）一律拒絕（Origin 之外的第二道防線，也擋沒有 Origin 的跨站 GET）
 * - 經代理（/devhub）：只接受 127.0.0.1／::1 來源
 * @param {{method:string, headers:object, remoteAddr:string, viaProxy:boolean, port:number, httpsPort:number, publicHost:string}} r
 */
export function checkAdminRequest({ method, headers, remoteAddr, viaProxy, port, httpsPort, publicHost }) {
  const host = (headers.host || '').toLowerCase();
  const okHosts = viaProxy
    ? [publicHost, ...(httpsPort === 443 ? [] : [`${publicHost}:${httpsPort}`])]
    : [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!okHosts.includes(host)) return { status: 403, message: 'Host 不允許' };
  if (viaProxy && !['127.0.0.1', '::1'].includes((remoteAddr || '').replace(/^::ffff:/, ''))) return { status: 403, message: '/devhub 只接受 127.0.0.1 來源' };
  const site = headers['sec-fetch-site'];
  if (site !== undefined && !['same-origin', 'none'].includes(site) && headers['sec-fetch-mode'] !== 'navigate') return { status: 403, message: '不接受跨站請求' };
  const origin = headers.origin;
  if (origin !== undefined) {
    let oh = null;
    try { oh = new URL(origin).host.toLowerCase(); } catch { /* 無效或 "null" */ }
    if (oh !== host) return { status: 403, message: 'Origin 不允許' };
  }
  if (!['GET', 'HEAD'].includes(method)) {
    if (headers['x-devhub'] !== '1') return { status: 403, message: '缺少 X-Devhub 標頭' };
    if (!/^application\/json\s*(;|$)/i.test(headers['content-type'] || '')) return { status: 415, message: 'Content-Type 必須是 application/json' };
  }
  return null;
}

/**
 * `X-Devhub-Actor` → 操作來源標示。沒帶＝介面（'ui'）；格式不符＝'unknown'（長度與字元受限，避免塞進介面或狀態檔的內容失控）。
 * 只用於顯示與稽核，絕不作為授權依據：任何通過 checkAdminRequest 的請求權限都相同。
 */
export function parseActor(value) {
  if (value === undefined) return 'ui';
  const v = String(value).trim();
  return /^[a-z]{1,16}(:[\w.@-]{1,40})?$/.test(v) ? v : 'unknown';
}

/**
 * `X-Devhub-Origin`（CLI 送出的所在 worktree 根目錄，encodeURIComponent 過）→ 絕對路徑；缺少或格式不符回傳 null。
 * 與 actor 一樣只用於顯示，讓介面分辨是哪個 worktree 的 agent；長度與控制字元受限，避免塞進狀態檔的內容失控。
 */
export function parseOrigin(value) {
  if (typeof value !== 'string' || !value || value.length > 3000) return null;
  let p;
  try { p = decodeURIComponent(value); } catch { return null; }
  if (p.length > 1024 || /[\u0000-\u001f\u007f]/.test(p)) return null;
  return p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') ? p : null;
}

/**
 * 管理介面每個回應都帶的安全標頭：
 * - frame-ancestors／X-Frame-Options：不能被任何網站嵌入（防 clickjacking：誘導使用者點到「重啟」「停止」）
 * - CSP：只載入同源資源、只連同源 API、不允許 <base>、表單與 <object>；頁面是單檔，所以保留 inline script／style
 * - nosniff、no-referrer、CORP same-origin：不被跨站以 script／img 讀取，也不外洩網址
 */
export const ADMIN_SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
