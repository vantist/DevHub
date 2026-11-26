// 管理 API 防跨站／DNS rebinding。啟動指令可由網頁設定，等同本機遠端執行，所以所有請求都要過這關。

/**
 * 檢查一個管理介面請求，通過回傳 null，否則回傳 {status, message}。
 * - Host：只接受 127.0.0.1:<port>、localhost:<port>；經代理時接受設定的公開主機名稱（可帶 https port）
 * - Origin：有帶就必須與 Host 同源（含 "null" 也拒絕）
 * - 非 GET/HEAD：必須有自訂標頭 X-Devhub: 1 與 Content-Type: application/json（跨站簡單請求做不到）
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
