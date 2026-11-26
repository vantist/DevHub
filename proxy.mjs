// devhub 內建反向代理。只用 Node 內建的 http、net；路由比對等純邏輯可獨立測試。
import http from 'node:http';
import net from 'node:net';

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
  const services = Object.entries(cfg.services || {})
    .filter(([, s]) => s.path && Number.isInteger(s.port))
    .map(([key, s]) => ({ key, path: s.path, port: s.port, stripPrefix: !!s.stripPrefix, rewriteHeaders: s.rewriteHeaders || {} }))
    .sort((a, b) => b.path.length - a.path.length); // 最長前綴優先
  return { host: cfg.proxy?.host || 'devhub', rules: cfg.proxy?.rules || [], services };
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
 * @returns {{kind:'respond',status:number,headers:object,body:string}|{kind:'redirect',status:number,location:string}|{kind:'proxy',key:string,port:number,path:string,rewriteHeaders:object}|{kind:'none'}}
 */
export function matchRoute(url, table) {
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
      const p = r.proxy.stripPrefix ? stripPrefix(pathname, r.proxy.stripPrefix) : pathname;
      return { kind: 'proxy', key: r.path, port: r.proxy.port, path: p + (query ? `?${query}` : ''), rewriteHeaders: r.proxy.rewriteHeaders || {} };
    }
  }
  for (const s of table.services) {
    if (!pathMatches(pathname, s.path, true)) continue;
    const p = s.stripPrefix ? stripPrefix(pathname, s.path) : pathname;
    return { kind: 'proxy', key: s.key, port: s.port, path: p + (query ? `?${query}` : ''), rewriteHeaders: s.rewriteHeaders };
  }
  return { kind: 'none' };
}

/** 把回應標頭中符合 from 的子字串換成 to。 */
export function rewriteResponseHeaders(headers, rewrites) {
  const out = { ...headers };
  for (const [name, subs] of Object.entries(rewrites || {})) {
    const key = Object.keys(out).find((k) => k.toLowerCase() === name.toLowerCase());
    if (!key) continue;
    const apply = (v) => subs.reduce((acc, { from, to }) => acc.split(from).join(to), String(v));
    out[key] = Array.isArray(out[key]) ? out[key].map(apply) : apply(out[key]);
  }
  return out;
}

/** 去掉 IPv4-mapped IPv6 前綴。 */
export const cleanIp = (a) => (a || '').replace(/^::ffff:/, '');

/**
 * 上游請求標頭：保留原 Host 與其他標頭，覆寫 X-Forwarded-*。
 * @param {string[]} rawHeaders req.rawHeaders（名稱／值交錯）
 * @param {{remote:string, upgrade?:boolean}} opt
 * @returns {[string,string][]} 保留原始大小寫與順序
 */
export function forwardHeaders(rawHeaders, { remote, upgrade = false }) {
  let hostVal = '';
  for (let i = 0; i < rawHeaders.length; i += 2) if (rawHeaders[i].toLowerCase() === 'host') hostVal = rawHeaders[i + 1];
  const out = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const n = rawHeaders[i].toLowerCase();
    if (FORWARDED.includes(n)) continue;
    if (!upgrade && HOP_BY_HOP.includes(n)) continue;
    out.push([rawHeaders[i], rawHeaders[i + 1]]);
  }
  out.push(['X-Forwarded-For', cleanIp(remote)], ['X-Forwarded-Proto', 'https'], ['X-Forwarded-Host', hostVal]);
  return out;
}

/** 80 port：一律 301 轉 https，沿用請求的 Host（alt port 測試時補上 https port）。 */
export function httpsRedirectLocation(hostHeader, url, httpsPort, fallbackHost) {
  // 只取開頭合法的主機名，其餘（可能的標頭注入）一律丟棄
  const name = (hostHeader || fallbackHost).replace(/:\d+$/, '').match(/^[A-Za-z0-9.-]+/)?.[0];
  return `https://${name || fallbackHost}${httpsPort === 443 ? '' : ':' + httpsPort}${url}`;
}

const NO_ROUTE = (host) => `${host} dev proxy: no route`;

/**
 * 建立代理處理器。
 * @param {{getTable:()=>object, log?:(e:object)=>void}} deps
 * @returns {{onRequest:Function, onUpgrade:Function}}
 */
export function createProxy({ getTable, log = () => {} }) {
  const agent = new http.Agent({ keepAlive: true }); // 專用連線池，close() 時可完整釋放
  const done = (req, res, t0, status, target) => {
    // 只記路徑，不記 query／標頭（query 可能帶 OIDC code、token）
    log({ ip: cleanIp(req.socket.remoteAddress), method: req.method, host: req.headers.host, path: req.url.split('?')[0], status, ms: Date.now() - t0, target });
  };
  const text = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...extra });
    res.end(body);
  };

  function onRequest(req, res) {
    const t0 = Date.now();
    const table = getTable();
    const m = matchRoute(req.url, table);
    if (m.kind === 'respond') { res.writeHead(m.status, m.headers); res.end(m.body); return done(req, res, t0, m.status, 'respond'); }
    if (m.kind === 'redirect') { res.writeHead(m.status, { Location: m.location, 'Cache-Control': 'no-store' }); res.end(); return done(req, res, t0, m.status, 'redirect'); }
    if (m.kind === 'none') { text(res, 404, NO_ROUTE(table.host)); return done(req, res, t0, 404, '-'); }

    const headers = {};
    for (const [k, v] of forwardHeaders(req.rawHeaders, { remote: req.socket.remoteAddress })) headers[k] = k in headers ? `${headers[k]}, ${v}` : v;
    const up = http.request({ agent, host: '127.0.0.1', port: m.port, method: req.method, path: m.path, headers }, (upRes) => {
      const h = rewriteResponseHeaders(upRes.headers, m.rewriteHeaders);
      delete h.connection; delete h['keep-alive']; delete h['transfer-encoding'];
      res.writeHead(upRes.statusCode, upRes.statusMessage, h);
      upRes.pipe(res);
      done(req, res, t0, upRes.statusCode, `${m.key}:${m.port}`);
    });
    up.on('error', (e) => {
      if (res.headersSent) return res.destroy();
      text(res, 502, `502 Bad Gateway：${m.key} 後端 127.0.0.1:${m.port} 沒有回應（${e.code || e.message}）`);
      done(req, res, t0, 502, `${m.key}:${m.port} ${e.code || ''}`.trim());
    });
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  }

  function onUpgrade(req, socket, head) {
    const t0 = Date.now();
    const m = matchRoute(req.url, getTable());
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
      const lines = forwardHeaders(req.rawHeaders, { remote: req.socket.remoteAddress, upgrade: true }).map(([k, v]) => `${k}: ${v}\r\n`).join('');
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
