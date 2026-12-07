// devhub 內建反向代理。只用 Node 內建的 http、net；路由比對等純邏輯可獨立測試。
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import http2 from 'node:http2';
import { pickLang, noRoutePage, errorPage, PAGE_HEADERS } from './proxypages.mjs';

/** 不轉送給上游的 hop-by-hop 標頭（升級請求需保留 connection／upgrade）。 */
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
/** 不信任來源帶的 X-Forwarded-*，一律覆寫。 */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host'];

/**
 * 由 services.json 組出路由表。
 * - services：有 path 與 port 的服務；path 同時比對 `/x` 與 `/x/*`；listen 為額外 listener 的 port（null＝主 listener），upstream 為轉送位址
 * - rules：proxy.rules 宣告式特殊規則（respond／redirect／proxy），優先於服務路由
 * - domains：proxy.domains 額外網域（小寫）；proxy.host 與它的子網域不算（手改設定的防呆，避免主網域被當成隔離網域）
 * @returns {{host:string, rules:object[], services:object[], domains:string[]}}
 */
export function buildTable(cfg) {
  const base = cfg.proxy?.host || 'devhub';
  const services = Object.entries(cfg.services || {})
    .filter(([, s]) => s.path && Number.isInteger(s.port))
    .map(([key, s]) => ({ key, path: s.path === '/' ? '' : s.path, host: hostOf(s.host, base), port: s.port, listen: Number.isInteger(s.listen) ? s.listen : null, upstream: s.upstreamHost || '127.0.0.1', stripPrefix: !!s.stripPrefix, ...(s.kind === 'route' ? { forwardOnly: true } : {}), rewritePrefix: s.rewritePrefix, opts: routeOpts(s) }))
    .sort((a, b) => b.path.length - a.path.length); // 最長前綴優先
  const b = String(base).toLowerCase();
  const domains = (Array.isArray(cfg.proxy?.domains) ? cfg.proxy.domains : [])
    .filter((d) => typeof d === 'string').map((d) => d.trim().toLowerCase())
    .filter((d) => d && d !== b && !d.endsWith(`.${b}`));
  return { host: base, rules: cfg.proxy?.rules || [], services, domains };
}

/** Host 標頭去掉 port、轉小寫。 */
const bareHost = (h) => String(h || '').replace(/:\d+$/, '').toLowerCase();

/** 請求打在主 listener 且主機不是額外網域：只有這裡提供管理介面、根路徑轉址與 proxy.rules。 */
export const onMain = (table, hostHeader, listenPort = null) => listenPort === null && !(table.domains || []).includes(bareHost(hostHeader));

/** service.host：沒有「.」的簡寫（`api`）展開成 `api.<proxy.host>`；一律小寫。 */
export function hostOf(h, base) {
  if (typeof h !== 'string' || !h.trim()) return '';
  const v = h.trim().toLowerCase();
  return v.includes('.') ? v : `${v}.${String(base).toLowerCase()}`;
}

/**
 * 回應標頭操作的唯一欄位 responseHeaders：值為字串＝設定、null＝移除、`[{from,to}]`＝子字串替換。
 * 舊欄位 rewriteHeaders（只有子字串替換）讀入時併入；同一標頭兩邊都有時以 responseHeaders 為準。
 * @returns {object|undefined} 合併後的操作；沒有任何操作回 undefined
 */
export function mergeResponseHeaders(o) {
  const out = { ...(o.responseHeaders || {}) };
  const have = new Set(Object.keys(out).map((k) => k.toLowerCase()));
  for (const [n, subs] of Object.entries(o.rewriteHeaders || {})) if (!have.has(n.toLowerCase())) out[n] = subs;
  return Object.keys(out).length ? out : undefined;
}

/** 連線用的 host:port（IPv6 位址加方括號），給 changeOrigin 的 Host 與錯誤訊息。 */
export const hostPort = (host, port) => `${host.includes(':') ? `[${host}]` : host}:${port}`;

/** 每條路由的選用行為（都沒設就是空物件，行為與過去完全相同）。 */
function routeOpts(o) {
  const r = {};
  if (o.rewritePrefix !== undefined && o.rewritePrefix !== null && o.rewritePrefix !== '') r.rewritePrefix = o.rewritePrefix;
  if (o.requestHeaders && Object.keys(o.requestHeaders).length) r.requestHeaders = o.requestHeaders;
  const rh = mergeResponseHeaders(o);
  if (rh) r.responseHeaders = rh;
  if (o.changeOrigin) r.changeOrigin = true;
  if (o.xForwarded === false) r.xForwarded = false;
  if (o.timeout) r.timeoutMs = Math.round(Number(o.timeout) * 1000);
  return r;
}

/** 轉送給上游的路徑：stripPrefix 去掉前綴；rewritePrefix 把前綴換成指定值；否則原樣。 */
function mapPath(pathname, route, prefixLen) {
  if (route.stripPrefix) return stripPrefix(pathname, route.path ?? '');
  if (route.rewritePrefix) return (route.rewritePrefix.replace(/\/+$/, '') + pathname.slice(prefixLen)) || '/';
  return pathname;
}

/** 就地套用標頭操作：null＝移除、字串＝設定、`[{from,to}]`＝子字串替換（標頭不存在就略過；名稱不分大小寫）。 */
export function applyHeaderOps(headers, ops) {
  for (const [name, val] of Object.entries(ops || {})) {
    if (Array.isArray(val)) {
      const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
      if (!key) continue;
      const apply = (v) => val.reduce((acc, { from, to }) => acc.split(from).join(to), String(v));
      headers[key] = Array.isArray(headers[key]) ? headers[key].map(apply) : apply(headers[key]);
      continue;
    }
    for (const k of Object.keys(headers)) if (k.toLowerCase() === name.toLowerCase()) delete headers[k];
    if (val !== null) headers[name] = String(val);
  }
  return headers;
}

/** 不分大小寫比對：prefix=true 時 `/x` 與 `/x/*` 都命中（以 `/` 為邊界），否則必須完全相同。 */
export function pathMatches(pathname, route, prefix) {
  const p = pathname.toLowerCase(), r = route.toLowerCase();
  return p === r || (prefix && p.startsWith(r + '/'));
}

/** 剝去前綴（不分大小寫）；剝完為空則為 "/"。 */
export function stripPrefix(pathname, prefix) {
  const rest = pathname.slice(prefix.length);
  return rest.startsWith('/') ? rest : '/' + rest;
}

/**
 * 決定一個請求的去向。
 * @param {string} url req.url（含 query）
 * @param {number|null} [listenPort] 請求進來的額外 listener port；主 listener 為 null，只比對沒有 listen 的服務
 * @returns {{kind:'respond',status:number,headers:object,body:string}|{kind:'redirect',status:number,location:string}|{kind:'proxy',key:string,upstream:string,port:number,path:string,opts:object,slash?:string}|{kind:'none'}}
 */
export function matchRoute(url, table, hostHeader = '', listenPort = null) {
  const q = url.indexOf('?');
  const pathname = q < 0 ? url : url.slice(0, q);
  const query = q < 0 ? '' : url.slice(q + 1);
  const reqHost = bareHost(hostHeader);
  const extraDomain = (table.domains || []).includes(reqHost);
  for (const r of listenPort === null && !extraDomain ? table.rules : []) { // proxy.rules 只在主 listener 加非額外網域生效
    if (!pathMatches(pathname, r.path, !!r.prefix)) continue;
    if (r.respond) return { kind: 'respond', status: r.respond.status ?? 200, headers: r.respond.headers || {}, body: r.respond.body ?? '' };
    if (r.redirect) {
      const keep = r.redirect.keepQuery && query ? `?${query}` : '';
      return { kind: 'redirect', status: r.redirect.status ?? 302, location: r.redirect.to + keep };
    }
    if (r.proxy) {
      const p = r.proxy.stripPrefix ? stripPrefix(pathname, r.proxy.stripPrefix) : r.proxy.rewritePrefix ? mapPath(pathname, { rewritePrefix: r.proxy.rewritePrefix }, r.path.length) : pathname;
      return { kind: 'proxy', key: r.path, upstream: '127.0.0.1', port: r.proxy.port, path: p + (query ? `?${query}` : ''), opts: routeOpts(r.proxy) };
    }
  }
  // 宣告了 host 的服務只在該主機名稱上生效且優先；沒宣告的對所有主機生效（與過去相同），但額外網域只比對明確宣告它的服務（網域隔離）
  for (const onlyHost of extraDomain ? [true] : [true, false]) {
    for (const s of table.services) {
      if (s.listen !== listenPort) continue;
      if (onlyHost ? !s.host || s.host !== reqHost : !!s.host) continue;
      if (!pathMatches(pathname, s.path, true)) continue;
      const out = { kind: 'proxy', key: s.key, upstream: s.upstream, port: s.port, path: mapPath(pathname, s, s.path.length) + (query ? `?${query}` : ''), opts: s.opts };
      // 剝／改寫前綴時 `/x` 會讓上游收到 "/"，頁面的相對資源被解析到網域根目錄；給 onRequest 補斜線用的轉址目標
      if (s.path && (s.stripPrefix || s.opts.rewritePrefix) && pathname.length === s.path.length) out.slash = `${s.path}/${query ? `?${query}` : ''}`;
      if (s.forwardOnly) out.forwardOnly = true;
      return out;
    }
  }
  return { kind: 'none' };
}

/** 去掉 IPv4-mapped IPv6 前綴。 */
export const cleanIp = (a) => (a || '').replace(/^::ffff:/, '');

/**
 * 上游請求標頭：保留原 Host 與其他標頭，覆寫 X-Forwarded-*。
 * @param {string[]} rawHeaders req.rawHeaders（名稱／值交錯）
 * @param {{remote:string, upgrade?:boolean}} opt
 * @returns {[string,string][]} 保留原始大小寫與順序
 */
export function forwardHeaders(rawHeaders, { remote, upgrade = false, authority = '', xForwarded = true }) {
  let hostVal = '';
  for (let i = 0; i < rawHeaders.length; i += 2) if (rawHeaders[i].toLowerCase() === 'host') hostVal = rawHeaders[i + 1];
  hostVal ||= authority; // HTTP/2 沒有 Host，只有 :authority
  const out = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const n = rawHeaders[i].toLowerCase();
    if (n.startsWith(':')) continue; // HTTP/2 偽標頭
    if (FORWARDED.includes(n)) continue;
    if (!upgrade && HOP_BY_HOP.includes(n)) continue;
    out.push([rawHeaders[i], rawHeaders[i + 1]]);
  }
  if (authority && !out.some(([k]) => k.toLowerCase() === 'host')) out.unshift(['Host', authority]);
  if (xForwarded) out.push(['X-Forwarded-For', cleanIp(remote)], ['X-Forwarded-Proto', 'https'], ['X-Forwarded-Host', hostVal]);
  return out;
}

/** 80 port：一律 301 轉 https，沿用請求的 Host（alt port 測試時補上 https port）。 */
export function httpsRedirectLocation(hostHeader, url, httpsPort, fallbackHost) {
  // 只取開頭合法的主機名，其餘（可能的標頭注入）一律丟棄
  const name = (hostHeader || fallbackHost).replace(/:\d+$/, '').match(/^[A-Za-z0-9.-]+/)?.[0];
  return `https://${name || fallbackHost}${httpsPort === 443 ? '' : ':' + httpsPort}${url}`;
}

const NO_ROUTE = (host) => `${host} dev proxy: no route`;
const wantsHtml = (req) => /text\/html/.test(req.headers.accept || '');

/**
 * 後端沒回應時的錯誤頁：瀏覽器（Accept 含 text/html）看到四語系說明頁，其他用戶端維持純文字。
 * @param {{key:string, upstream?:string, port:number, status:number, code:string, state?:string|null}} i state 為狀態碼（見 proxypages.mjs）
 * @param {boolean} wantsHtml @param {string} [lang] pickLang 的結果
 */
export function errorBody(i, wantsHtml, lang = 'zh-TW', admin = {}) {
  if (wantsHtml) return errorPage(i, lang, admin);
  return `${i.status} ${i.status === 504 ? 'Gateway Timeout' : 'Bad Gateway'}：${i.key} 後端 ${hostPort(i.upstream || '127.0.0.1', i.port)} ${i.status === 504 ? '逾時沒有回應' : '沒有回應'}（${i.code}）`;
}

/**
 * 建立代理處理器。
 * @param {{getTable:()=>object, log?:(e:object)=>void, adminProxyUrl?:()=>string, describe?:(key:string)=>string|null, states?:()=>Promise<Record<string,string>>, adminUrl?:string}} deps
 *   describe：回傳服務目前狀態碼（starting、stopped、stopping、building），給錯誤頁顯示；states：全部服務的狀態碼（key → status），給「沒有對應路由」頁列表；adminUrl：本機管理介面網址；adminViaProxy：目前是否開放經代理網域（/devhub/）開啟管理介面；adminProxyUrl：主網域的管理介面絕對網址（額外網域與額外 listener 的說明頁用）；
 *   failure：服務最近一次啟動失敗或程序意外結束 {at, error}（之後又啟動就清掉），沒有回 null，給錯誤頁的自動偵測
 * @returns {{onRequest:Function, onUpgrade:Function}}
 */
export function createProxy({ getTable, log = () => {}, describe = () => null, states = async () => ({}), adminUrl = 'http://127.0.0.1:4999', adminViaProxy = () => true, adminProxyUrl = () => '/devhub/', failure = () => null }) {
  const agent = new http.Agent({ keepAlive: true }); // 專用連線池，close() 時可完整釋放
  const done = (req, res, t0, status, target) => {
    // 只記路徑，不記 query／標頭（query 可能帶 OIDC code、token）
    log({ ip: cleanIp(req.socket.remoteAddress), method: req.method, host: req.headers.host, path: req.url.split('?')[0], status, ms: Date.now() - t0, target });
  };
  const text = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...extra });
    res.end(body);
  };
  /** 請求標頭：保留 Host 與原始大小寫、覆寫 X-Forwarded-*，再套路由的 requestHeaders／changeOrigin。 */
  const upstreamHeaders = (req, m, upgrade) => {
    const o = m.opts || {};
    const headers = {};
    for (const [k, v] of forwardHeaders(req.rawHeaders, { remote: req.socket.remoteAddress, upgrade, authority: req.authority, xForwarded: o.xForwarded !== false })) {
      headers[k] = k in headers ? `${headers[k]}${k.toLowerCase() === 'cookie' ? '; ' : ', '}${v}` : v;
    }
    if (o.changeOrigin) applyHeaderOps(headers, { Host: hostPort(m.upstream, m.port) });
    return applyHeaderOps(headers, o.requestHeaders);
  };

  /**
   * 錯誤頁的自動偵測（`X-Devhub-Probe: 1` 的 GET）：代理自己回 JSON，不轉給後端（後端起來前後都不增加它的負擔）。
   * 只回本來錯誤頁就看得到的資訊（能否連線、狀態碼）；失敗原因可能含本機路徑，只回給 127.0.0.1／::1 來源。
   * 跨站網頁讀不到：自訂標頭需要 CORS 預檢，這個回應不帶任何 Access-Control-* 標頭。
   */
  const probe = (req, res, m) => {
    const sock = net.connect({ host: m.upstream, port: m.port });
    const finish = (reachable) => {
      sock.destroy();
      if (res.headersSent) return;
      const f = reachable || m.forwardOnly ? null : failure(m.key);
      const local = ['127.0.0.1', '::1'].includes(cleanIp(req.socket.remoteAddress));
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Devhub-Probe': '1' });
      res.end(JSON.stringify({ reachable, state: reachable ? null : m.forwardOnly ? 'external' : describe(m.key), ...(f ? { failed: { at: f.at, ...(local ? { error: f.error } : {}) } } : {}) }));
    };
    sock.setTimeout(1000, () => finish(false));
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  };

  /** listenPort：請求進來的額外 listener port；主 listener 不帶（null）。 */
  function onRequest(req, res, listenPort = null) {
    const t0 = Date.now();
    const table = getTable();
    const host = req.headers.host || req.authority || '';
    const m = matchRoute(req.url, table, host, listenPort);
    // 額外網域與額外 listener 不提供 /devhub/：說明頁的管理入口改用主網域的絕對網址
    const main = onMain(table, host, listenPort);
    const adminHref = main ? '/devhub/' : adminProxyUrl();
    if (m.kind === 'respond') { res.writeHead(m.status, m.headers); res.end(m.body); return done(req, res, t0, m.status, 'respond'); }
    if (m.kind === 'redirect') { res.writeHead(m.status, { Location: m.location, 'Cache-Control': 'no-store' }); res.end(); return done(req, res, t0, m.status, 'redirect'); }
    if (m.kind === 'none') {
      if (!wantsHtml(req)) { text(res, 404, NO_ROUTE(table.host)); return done(req, res, t0, 404, '-'); }
      // 沒有服務佔用 / 時，瀏覽器開網域首頁就是要管理介面：已允許經代理開啟就導過去（有服務佔用 / 時走不到這裡，照常轉給服務）；
      // 未允許則顯示說明頁，教使用者怎麼開。302 不快取，之後把 / 配給服務立即生效
      if (['GET', 'HEAD'].includes(req.method) && req.url.split('?')[0] === '/' && main && adminViaProxy()) { res.writeHead(302, { Location: '/devhub/', 'Cache-Control': 'no-store' }); res.end(); return done(req, res, t0, 302, 'devhub'); }
      // 狀態取不到（快照失敗）時照樣出頁，只是狀態顯示「未知」；錯誤寫進 proxy.log
      return void states().catch((e) => { log({ ip: cleanIp(req.socket.remoteAddress), method: req.method, host: req.headers.host, path: req.url.split('?')[0], status: 404, ms: 0, target: `states: ${e.message}` }); return {}; }).then((st) => {
        const path = req.url.split('?')[0];
        text(res, 404, noRoutePage({ path, host, table, states: st, lang: pickLang(req.headers['accept-language']), adminUrl, adminViaProxy: adminViaProxy(), listenPort, adminHref }), PAGE_HEADERS);
        done(req, res, t0, 404, '-');
      });
    }

    if (req.method === 'GET' && req.headers['x-devhub-probe'] === '1') return probe(req, res, m); // 不記 proxy.log：輪詢會洗版
    if (m.slash && ['GET', 'HEAD'].includes(req.method) && wantsHtml(req)) { res.writeHead(302, { Location: m.slash, 'Cache-Control': 'no-store' }); res.end(); return done(req, res, t0, 302, `${m.key} slash`); }
    const o = m.opts || {};
    const h2 = req.httpVersion.startsWith('2');
    const up = http.request({ agent, host: m.upstream, port: m.port, method: req.method, path: m.path, headers: upstreamHeaders(req, m, false) }, (upRes) => {
      const h = applyHeaderOps({ ...upRes.headers }, o.responseHeaders);
      for (const n of HOP_BY_HOP) delete h[n]; // 同時滿足 HTTP/2 不可帶連線層標頭的限制
      delete h['proxy-connection'];
      if (h2) res.writeHead(upRes.statusCode, h); else res.writeHead(upRes.statusCode, upRes.statusMessage, h);
      upRes.pipe(res);
      done(req, res, t0, upRes.statusCode, `${m.key}:${m.port}`);
    });
    if (o.timeoutMs) up.setTimeout(o.timeoutMs, () => up.destroy(Object.assign(new Error(`上游 ${o.timeoutMs / 1000} 秒沒有資料`), { code: 'ETIMEDOUT' })));
    up.on('error', (e) => {
      if (res.headersSent) return res.destroy();
      const status = e.code === 'ETIMEDOUT' ? 504 : 502;
      const code = e.code || e.message;
      const html = wantsHtml(req);
      text(res, status, errorBody({ key: m.key, upstream: m.upstream, port: m.port, status, code, state: m.forwardOnly ? 'external' : describe(m.key) }, html, pickLang(req.headers['accept-language']), { adminUrl, adminViaProxy: adminViaProxy(), adminHref, poll: req.method === 'GET' }), html ? PAGE_HEADERS : {});
      done(req, res, t0, status, `${m.key}:${m.port} ${e.code || ''}`.trim());
    });
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  }

  function onUpgrade(req, socket, head, listenPort = null) {
    const t0 = Date.now();
    const m = matchRoute(req.url, getTable(), req.headers.host || '', listenPort);
    socket.on('error', () => {});
    if (m.kind !== 'proxy') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return log({ ip: cleanIp(req.socket.remoteAddress), method: 'UPGRADE', host: req.headers.host, path: req.url.split('?')[0], status: 404, ms: 0, target: '-' });
    }
    const up = net.connect({ host: m.upstream, port: m.port });
    up.on('error', (e) => {
      socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      log({ ip: cleanIp(req.socket.remoteAddress), method: 'UPGRADE', host: req.headers.host, path: req.url.split('?')[0], status: 502, ms: Date.now() - t0, target: `${m.key}:${m.port} ${e.code || ''}`.trim() });
    });
    up.on('connect', () => {
      const lines = Object.entries(upstreamHeaders(req, m, true)).map(([k, v]) => `${k}: ${v}\r\n`).join('');
      up.write(`${req.method} ${m.path} HTTP/${req.httpVersion}\r\n${lines}\r\n`);
      if (head?.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
      log({ ip: cleanIp(req.socket.remoteAddress), method: 'UPGRADE', host: req.headers.host, path: req.url.split('?')[0], status: 101, ms: Date.now() - t0, target: `${m.key}:${m.port}` });
    });
    socket.on('close', () => up.destroy());
    up.on('close', () => socket.destroy());
  }

  return { onRequest, onUpgrade, close: () => agent.destroy() };
}

/**
 * 瀏覽器端的前門：同一個 TLS 埠依 ALPN 分流，h2 給 HTTP/2、其餘給 HTTP/1.1（WebSocket upgrade 走 1.1）。
 * 後端一律維持 HTTP/1.1。回傳 tls.Server，可直接 listen／setSecureContext／close。
 * @param {{key:string, cert:string}} secure
 * @param {{onRequest:Function, onUpgrade:Function}} h
 */
export function createFront(secure, { onRequest, onUpgrade }) {
  const h1 = http.createServer(onRequest);
  h1.on('upgrade', onUpgrade);
  const h2 = http2.createServer({}, (req, res) => {
    req.headers.host ||= req.authority; // 讓後面的 Host 判斷（路由、管理介面）與 HTTP/1.1 一致
    onRequest(req, res);
  });
  const sockets = new Set();
  const server = tls.createServer({ ...secure, ALPNProtocols: ['h2', 'http/1.1'] }, (sock) => {
    sockets.add(sock); sock.on('close', () => sockets.delete(sock));
    (sock.alpnProtocol === 'h2' ? h2 : h1).emit('connection', sock);
  });
  server.closeAllConnections = () => { for (const s of sockets) s.destroy(); };
  return server;
}
