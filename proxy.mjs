// devhub 內建反向代理。只用 Node 內建的 http、net；路由比對等純邏輯可獨立測試。
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import http2 from 'node:http2';

/** 不轉送給上游的 hop-by-hop 標頭（升級請求需保留 connection／upgrade）。 */
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
/** 不信任來源帶的 X-Forwarded-*，一律覆寫。 */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host'];

/**
 * 由 services.json 組出路由表。
 * - services：有 path 與 port 的服務；path 同時比對 `/x` 與 `/x/*`
 * - rules：proxy.rules 宣告式特殊規則（respond／redirect／proxy），優先於服務路由
 * @returns {{host:string, rules:object[], services:object[]}}
 */
export function buildTable(cfg) {
  const base = cfg.proxy?.host || 'devhub';
  const services = Object.entries(cfg.services || {})
    .filter(([, s]) => s.path && Number.isInteger(s.port))
    .map(([key, s]) => ({ key, path: s.path === '/' ? '' : s.path, host: hostOf(s.host, base), port: s.port, stripPrefix: !!s.stripPrefix, rewritePrefix: s.rewritePrefix, opts: routeOpts(s) }))
    .sort((a, b) => b.path.length - a.path.length); // 最長前綴優先
  return { host: base, rules: cfg.proxy?.rules || [], services };
}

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
 * @returns {{kind:'respond',status:number,headers:object,body:string}|{kind:'redirect',status:number,location:string}|{kind:'proxy',key:string,port:number,path:string,opts:object}|{kind:'none'}}
 */
export function matchRoute(url, table, hostHeader = '') {
  const q = url.indexOf('?');
  const pathname = q < 0 ? url : url.slice(0, q);
  const query = q < 0 ? '' : url.slice(q + 1);
  for (const r of table.rules) {
    if (!pathMatches(pathname, r.path, !!r.prefix)) continue;
    if (r.respond) return { kind: 'respond', status: r.respond.status ?? 200, headers: r.respond.headers || {}, body: r.respond.body ?? '' };
    if (r.redirect) {
      const keep = r.redirect.keepQuery && query ? `?${query}` : '';
      return { kind: 'redirect', status: r.redirect.status ?? 302, location: r.redirect.to + keep };
    }
    if (r.proxy) {
      const p = r.proxy.stripPrefix ? stripPrefix(pathname, r.proxy.stripPrefix) : r.proxy.rewritePrefix ? mapPath(pathname, { rewritePrefix: r.proxy.rewritePrefix }, r.path.length) : pathname;
      return { kind: 'proxy', key: r.path, port: r.proxy.port, path: p + (query ? `?${query}` : ''), opts: routeOpts(r.proxy) };
    }
  }
  const reqHost = hostHeader.replace(/:\d+$/, '').toLowerCase();
  // 宣告了 host 的服務只在該主機名稱上生效且優先；沒宣告的對所有主機生效（與過去相同）
  for (const onlyHost of [true, false]) {
    for (const s of table.services) {
      if (onlyHost ? !s.host || s.host !== reqHost : !!s.host) continue;
      if (!pathMatches(pathname, s.path, true)) continue;
      return { kind: 'proxy', key: s.key, port: s.port, path: mapPath(pathname, s, s.path.length) + (query ? `?${query}` : ''), opts: s.opts };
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
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * 後端沒回應時的錯誤頁：瀏覽器（Accept 含 text/html）看到說明頁，其他用戶端維持純文字。
 * @param {{key:string, port:number, status:number, code:string, state?:string|null}} i
 */
export function errorBody(i, wantsHtml) {
  const why = i.status === 504 ? '後端逾時沒有回應' : '後端沒有回應';
  if (!wantsHtml) return `${i.status} ${i.status === 504 ? 'Gateway Timeout' : 'Bad Gateway'}：${i.key} 後端 127.0.0.1:${i.port} ${i.status === 504 ? '逾時沒有回應' : '沒有回應'}（${i.code}）`;
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>${esc(i.key)}：${esc(why)}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1.2rem;color:#222}code{background:#eee;padding:.1em .35em;border-radius:4px}a.b{display:inline-block;margin-top:.6rem;padding:.45em 1em;background:#1a56db;color:#fff;border-radius:6px;text-decoration:none}@media(prefers-color-scheme:dark){body{background:#16181d;color:#ddd}code{background:#2a2d35}}</style>
<h1>${esc(i.key)}：${esc(why)}</h1>
<p>狀態：<strong>${esc(i.state || '無法取得')}</strong>　後端：<code>127.0.0.1:${i.port}</code>　（${esc(i.code)}）</p>
<p>服務可能還沒啟動，或正在重啟。到 devhub 啟動它後重新整理本頁。</p>
<a class="b" href="/devhub/">開啟 devhub 啟動服務</a></html>`;
}

/**
 * 建立代理處理器。
 * @param {{getTable:()=>object, log?:(e:object)=>void, describe?:(key:string)=>string|null}} deps describe：回傳服務目前狀態文字，給錯誤頁顯示
 * @returns {{onRequest:Function, onUpgrade:Function}}
 */
export function createProxy({ getTable, log = () => {}, describe = () => null }) {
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
    if (o.changeOrigin) applyHeaderOps(headers, { Host: `127.0.0.1:${m.port}` });
    return applyHeaderOps(headers, o.requestHeaders);
  };

  function onRequest(req, res) {
    const t0 = Date.now();
    const table = getTable();
    const m = matchRoute(req.url, table, req.headers.host || req.authority || '');
    if (m.kind === 'respond') { res.writeHead(m.status, m.headers); res.end(m.body); return done(req, res, t0, m.status, 'respond'); }
    if (m.kind === 'redirect') { res.writeHead(m.status, { Location: m.location, 'Cache-Control': 'no-store' }); res.end(); return done(req, res, t0, m.status, 'redirect'); }
    if (m.kind === 'none') { text(res, 404, NO_ROUTE(table.host)); return done(req, res, t0, 404, '-'); }

    const o = m.opts || {};
    const h2 = req.httpVersion.startsWith('2');
    const up = http.request({ agent, host: '127.0.0.1', port: m.port, method: req.method, path: m.path, headers: upstreamHeaders(req, m, false) }, (upRes) => {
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
      const html = /text\/html/.test(req.headers.accept || '');
      text(res, status, errorBody({ key: m.key, port: m.port, status, code, state: describe(m.key) }, html), html ? { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Cache-Control': 'no-store' } : {});
      done(req, res, t0, status, `${m.key}:${m.port} ${e.code || ''}`.trim());
    });
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  }

  function onUpgrade(req, socket, head) {
    const t0 = Date.now();
    const m = matchRoute(req.url, getTable(), req.headers.host || '');
    socket.on('error', () => {});
    if (m.kind !== 'proxy') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return log({ ip: cleanIp(req.socket.remoteAddress), method: 'UPGRADE', host: req.headers.host, path: req.url.split('?')[0], status: 404, ms: 0, target: '-' });
    }
    const up = net.connect({ host: '127.0.0.1', port: m.port });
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
