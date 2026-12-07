// 反向代理進階功能：主機名稱路由、路徑改寫、標頭操作、逾時、SSE／WebSocket、HTTP/2（ALPN）、友善錯誤頁。
// 每項都起真的假後端驗證；TLS 用 localca 簽發的憑證。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import { buildTable, matchRoute, hostOf, applyHeaderOps, forwardHeaders, errorBody, createProxy, createFront } from '../src/server/proxy.mjs';
import { createRootCa, issueLeaf } from '../src/server/localca.mjs';
import { validateService } from '../src/server/svc.mjs';

after(() => http.globalAgent.destroy());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 純邏輯 ----------
test('hostOf：簡寫展開成 <label>.<proxy.host>、完整名稱不變、一律小寫、空值為空', () => {
  assert.equal(hostOf('api', 'dev.localhost'), 'api.dev.localhost');
  assert.equal(hostOf('API.Dev.Localhost', 'dev.localhost'), 'api.dev.localhost');
  assert.equal(hostOf('', 'x'), '');
  assert.equal(hostOf(undefined, 'x'), '');
});

test('主機名稱路由：host 服務只在該名稱生效且優先；沒宣告 host 的服務維持對所有主機生效', () => {
  const t = buildTable({ proxy: { host: 'dev.localhost' }, services: {
    api: { host: 'api', path: '/', port: 5001 },
    web: { path: '/web', port: 5002 },
    docs: { host: 'docs', path: '/d', port: 5004 },
    adminApi: { host: 'api', path: '/admin', port: 5003, stripPrefix: true },
  } });
  const m = (url, host) => matchRoute(url, t, host);
  assert.equal(m('/x/y?q=1', 'api.dev.localhost').port, 5001);
  assert.equal(m('/x/y?q=1', 'API.dev.localhost:8443').path, '/x/y?q=1'); // 主機不分大小寫、忽略 port
  assert.equal(m('/admin/u', 'api.dev.localhost').port, 5003); // 較長前綴優先
  assert.equal(m('/admin/u', 'api.dev.localhost').path, '/u');
  assert.equal(m('/web/a', 'api.dev.localhost').port, 5001); // host 的 "/" 涵蓋該名稱底下全部路徑
  assert.equal(m('/web/a', 'docs.dev.localhost').port, 5002); // host 服務沒命中就退回全域路徑服務
  assert.equal(m('/d/a', 'docs.dev.localhost').port, 5004);
  assert.equal(m('/d/a', 'dev.localhost').kind, 'none');
  assert.equal(m('/x', 'dev.localhost').kind, 'none'); // 裸網域不會命中 host 服務
  assert.equal(m('/web', 'dev.localhost').port, 5002);
  assert.equal(m('/web', '').port, 5002); // 沒有 Host 標頭
});

test('路徑改寫：rewritePrefix 取代前綴；與 stripPrefix 互不影響；沒設行為不變', () => {
  const t = buildTable({ services: {
    a: { path: '/a', port: 1, rewritePrefix: '/v2/' },
    b: { path: '/b', port: 2, stripPrefix: true },
    c: { path: '/c', port: 3 },
  } });
  assert.equal(matchRoute('/a/x/y?k=1', t).path, '/v2/x/y?k=1');
  assert.equal(matchRoute('/a', t).path, '/v2'); // 前綴完全相同時只剩 /v2
  assert.equal(matchRoute('/b/x', t).path, '/x');
  assert.equal(matchRoute('/c/x', t).path, '/c/x');
  assert.deepEqual(matchRoute('/c/x', t).opts, {});
});

test('applyHeaderOps：設定、覆寫（不分大小寫）、null 移除', () => {
  const h = { 'X-A': '1', cookie: 'c', Keep: 'k' };
  applyHeaderOps(h, { 'x-a': '2', Cookie: null, New: 5, Missing: null });
  assert.deepEqual(h, { Keep: 'k', 'x-a': '2', New: '5' });
});

test('forwardHeaders：HTTP/2 偽標頭不外送、以 :authority 補 Host；xForwarded:false 不加也不留偽造值', () => {
  const raw = [':method', 'GET', ':authority', 'dev.localhost', ':path', '/', 'accept', '*/*', 'x-forwarded-for', '6.6.6.6'];
  const h = Object.fromEntries(forwardHeaders(raw, { remote: '127.0.0.1', authority: 'dev.localhost' }).map(([k, v]) => [k.toLowerCase(), v]));
  assert.deepEqual(h, { host: 'dev.localhost', accept: '*/*', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'dev.localhost' });
  const none = forwardHeaders(raw, { remote: '127.0.0.1', authority: 'dev.localhost', xForwarded: false }).map(([k]) => k.toLowerCase());
  assert.deepEqual(none, ['host', 'accept']);
});

test('errorBody：瀏覽器拿到 HTML（轉義服務名稱、有 devhub 連結），其他用戶端維持純文字；逾時為 504', () => {
  const html = errorBody({ key: '<b>x</b>', port: 5000, status: 502, code: 'ECONNREFUSED', state: 'stopped' }, true);
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x</b>'));
  assert.ok(html.includes('未啟動') && html.includes('127.0.0.1:5000') && html.includes('href="/devhub/"'));
  assert.equal(errorBody({ key: 'k', port: 1, status: 502, code: 'ECONNREFUSED' }, false), '502 Bad Gateway：k 後端 127.0.0.1:1 沒有回應（ECONNREFUSED）');
  assert.match(errorBody({ key: 'k', port: 1, status: 504, code: 'ETIMEDOUT' }, false), /^504 Gateway Timeout.*逾時/);
});

test('svc 驗證：host／rewritePrefix／標頭／timeout 的正常、邊界與錯誤；沒設時不寫入任何新欄位', () => {
  const v = (extra, services = {}) => validateService(services, { key: 'k', kind: 'process', cwd: '', cmd: 'x', path: '/k', port: 5000, ...extra }, { isNew: true });
  const plain = v({});
  assert.deepEqual(Object.keys(plain).sort(), ['cmd', 'cwd', 'path', 'port', 'stripPrefix']);
  const full = v({ host: 'API', path: '/', rewritePrefix: '/v2', requestHeaders: { 'X-E': 'dev', Cookie: null }, responseHeaders: { Server: null }, changeOrigin: true, xForwarded: false, timeout: 30 });
  assert.deepEqual([full.host, full.path, full.rewritePrefix, full.changeOrigin, full.xForwarded, full.timeout], ['api', '/', '/v2', true, false, 30]);
  assert.throws(() => v({ path: '/' }), /單獨的 \//); // 沒 host 不可用 /
  assert.throws(() => v({ host: 'a b' }), /host 必須/);
  assert.throws(() => v({ rewritePrefix: 'v2' }), /rewritePrefix/);
  assert.throws(() => v({ rewritePrefix: '/v2', stripPrefix: true }), /擇一/);
  assert.throws(() => v({ requestHeaders: { 'bad name': 'x' } }), /標頭名稱無效/);
  assert.throws(() => v({ requestHeaders: { A: 'x\r\nSet-Cookie: y' } }), /不含換行/);
  assert.throws(() => v({ timeout: 0 }), /timeout/);
  // 同 path 不同 host 可並存；同 host 同 path 衝突
  const other = { a: { path: '/x', host: 'one', port: 6001 } };
  assert.doesNotThrow(() => v({ path: '/x', host: 'two' }, other));
  assert.throws(() => v({ path: '/x', host: 'one', port: 6002 }, other), /衝突/);
});

test('upstreamHost rejected：只接受 127.0.0.1、::1、localhost；沒設不寫入', () => {
  const v = (extra) => validateService({}, { key: 'k', kind: 'process', cwd: '', cmd: 'x', path: '/k', port: 5000, ...extra }, { isNew: true });
  assert.equal(v({}).upstreamHost, undefined);
  for (const h of ['127.0.0.1', '::1', 'localhost']) assert.equal(v({ upstreamHost: h }).upstreamHost, h);
  for (const h of ['10.0.0.5', 'example.com']) assert.throws(() => v({ upstreamHost: h }), (e) => ['127.0.0.1', '::1', 'localhost'].every((x) => e.message.includes(x)));
});

test('upstreamHost ::1：matchRoute 帶出上游位址，HTTP、WebSocket 與偵測都連 [::1]', async () => {
  const t = buildTable({ services: { a: { path: '/a', port: 1 }, b: { path: '/b', port: 2, upstreamHost: '::1' }, c: { path: '/c', port: 3, upstreamHost: 'localhost' } } });
  assert.equal(matchRoute('/a/x', t).upstream, '127.0.0.1');
  assert.equal(matchRoute('/b/x', t).upstream, '::1');
  assert.equal(matchRoute('/c/x', t).upstream, 'localhost');

  const seen = [];
  const backend = http.createServer((req, res) => { seen.push(req.url); res.end('v6'); });
  backend.on('upgrade', (req, socket) => { seen.push(`ws ${req.url}`); socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'); });
  await new Promise((r) => backend.listen(0, '::1', r));
  const port = backend.address().port;
  const table = buildTable({ proxy: { host: 'dev.localhost' }, services: { v6: { path: '/v6', port, upstreamHost: '::1' } } });
  const p = createProxy({ getTable: () => table });
  const ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.localhost' });
  const front = createFront({ key: leaf.key, cert: leaf.cert }, p);
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  const fport = front.address().port;
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port: fport, path, ca: ca.cert, servername: 'dev.localhost', headers: { host: 'dev.localhost', ...headers }, agent: false }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    }).on('error', reject);
  });
  try {
    const r = await get('/v6/x');
    assert.equal(r.res.statusCode, 200); assert.equal(r.body, 'v6');
    const probe = await get('/v6/x', { 'X-Devhub-Probe': '1' });
    assert.equal(JSON.parse(probe.body).reachable, true);
    const { connect } = await import('node:tls');
    const sock = connect({ host: '127.0.0.1', port: fport, ca: ca.cert, servername: 'dev.localhost', ALPNProtocols: ['http/1.1'] });
    const chunks = []; sock.on('data', (d) => chunks.push(d));
    await new Promise((r) => sock.once('secureConnect', r));
    sock.write('GET /v6/ws HTTP/1.1\r\nHost: dev.localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    await sleep(200); sock.destroy();
    assert.match(Buffer.concat(chunks).toString(), /^HTTP\/1.1 101/);
    assert.deepEqual(seen, ['/v6/x', 'ws /v6/ws']);
  } finally { p.close(); front.close(); front.closeAllConnections(); backend.close(); backend.closeAllConnections?.(); }
});

// ---------- 整合：假後端 + 代理 ----------
async function rig(services, { describe } = {}) {
  const seen = [];
  const backend = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    if (req.url.startsWith('/sse')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Secret': 'drop-me' });
      res.write('data: one\n\n');
      setTimeout(() => { res.write('data: two\n\n'); res.end(); }, 400);
      return;
    }
    if (req.url.startsWith('/slow')) return; // 永遠不回應
    res.writeHead(200, { 'Content-Type': 'text/plain', Server: 'fake', 'X-Secret': 'drop-me' });
    res.end('ok');
  });
  backend.on('upgrade', (req, socket) => {
    seen.push({ url: req.url, upgrade: true, headers: req.headers });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(Buffer.concat([Buffer.from('echo:'), d])));
    socket.on('end', () => socket.end());
  });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  const port = backend.address().port;
  const table = buildTable({ proxy: { host: 'dev.localhost' }, services: Object.fromEntries(Object.entries(services).map(([k, s]) => [k, { port, ...s }])) });
  const p = createProxy({ getTable: () => table, describe });
  const ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.localhost' });
  const front = createFront({ key: leaf.key, cert: leaf.cert }, p);
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  const fport = front.address().port;
  return {
    seen, port, fport, ca: ca.cert,
    /** HTTP/1.1 over TLS */
    get: (path, headers = {}) => new Promise((resolve, reject) => {
      https.get({ host: '127.0.0.1', port: fport, path, ca: ca.cert, servername: 'dev.localhost', headers: { host: 'dev.localhost', ...headers }, agent: false }, (res) => {
        let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
      }).on('error', reject);
    }),
    close: () => { p.close(); front.close(); front.closeAllConnections(); backend.close(); backend.closeAllConnections?.(); },
  };
}

test('整合：主機名稱路由 + 路徑改寫 + 請求／回應標頭 + changeOrigin（經 TLS）', async () => {
  const s = await rig({
    api: { host: 'api', path: '/', rewritePrefix: '/v2', requestHeaders: { 'X-Env': 'dev', Cookie: null }, responseHeaders: { 'X-Secret': null, 'X-Added': 'yes' } },
    web: { path: '/web' },
    origin: { path: '/origin', changeOrigin: true },
    nofwd: { path: '/nofwd', xForwarded: false },
  });
  try {
    const a = await s.get('/users?x=1', { host: 'api.dev.localhost', Cookie: 'sid=1' });
    assert.equal(a.res.statusCode, 200);
    assert.equal(s.seen[0].url, '/v2/users?x=1');
    assert.equal(s.seen[0].headers['x-env'], 'dev');
    assert.equal(s.seen[0].headers.cookie, undefined);
    assert.equal(s.seen[0].headers.host, 'api.dev.localhost');
    assert.equal(a.res.headers['x-secret'], undefined);
    assert.equal(a.res.headers['x-added'], 'yes');
    assert.equal(a.res.headers.server, 'fake');
    // 同一個網域的路徑路由不受影響
    await s.get('/web/p');
    assert.equal(s.seen[1].url, '/web/p'); assert.equal(s.seen[1].headers.host, 'dev.localhost'); assert.equal(s.seen[1].headers['x-env'], undefined);
    assert.equal((await s.get('/users', { host: 'dev.localhost' })).res.statusCode, 404); // api 路由不會出現在裸網域
    await s.get('/origin/x');
    assert.equal(s.seen[2].headers.host, `127.0.0.1:${s.port}`); assert.equal(s.seen[2].headers['x-forwarded-host'], 'dev.localhost');
    await s.get('/nofwd/x', { 'X-Forwarded-For': '6.6.6.6' });
    assert.equal(s.seen[3].headers['x-forwarded-for'], undefined); assert.equal(s.seen[3].headers['x-forwarded-proto'], undefined);
  } finally { s.close(); }
});

test('整合：SSE 逐筆即時送達（不被緩衝）', async () => {
  const s = await rig({ web: { path: '/web' }, sse: { path: '/sse' } });
  try {
    const arrivals = await new Promise((resolve, reject) => {
      const t0 = Date.now(), got = [];
      https.get({ host: '127.0.0.1', port: s.fport, path: '/sse', ca: s.ca, servername: 'dev.localhost', headers: { host: 'dev.localhost' }, agent: false }, (res) => {
        assert.equal(res.headers['content-type'], 'text/event-stream');
        res.on('data', (c) => got.push([String(c).trim(), Date.now() - t0]));
        res.on('end', () => resolve(got));
      }).on('error', reject);
    });
    assert.deepEqual(arrivals.map((a) => a[0]), ['data: one', 'data: two']);
    assert.ok(arrivals[0][1] < 300 && arrivals[1][1] >= 350, `第一筆應立即到、第二筆約 400ms 後：${JSON.stringify(arrivals)}`);
  } finally { s.close(); }
});

test('整合：WebSocket（HTTP/1.1 upgrade）經 ALPN 前門轉送，含 host 服務的路徑改寫', async () => {
  const s = await rig({ hmr: { host: 'hmr', path: '/', rewritePrefix: '/_hmr' } });
  try {
    const { connect } = await import('node:tls');
    const sock = connect({ host: '127.0.0.1', port: s.fport, ca: s.ca, servername: 'dev.localhost', ALPNProtocols: ['http/1.1'] });
    const chunks = []; sock.on('data', (d) => chunks.push(d));
    await new Promise((r) => sock.once('secureConnect', r));
    assert.equal(sock.alpnProtocol, 'http/1.1');
    sock.write('GET /ws?x=1 HTTP/1.1\r\nHost: hmr.dev.localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: abc\r\n\r\n');
    await sleep(200); sock.write('hello'); await sleep(200); sock.destroy();
    const out = Buffer.concat(chunks).toString();
    assert.match(out, /^HTTP\/1.1 101/); assert.ok(out.endsWith('echo:hello'));
    assert.equal(s.seen.find((x) => x.upgrade).url, '/_hmr/ws?x=1');
  } finally { s.close(); }
});

test('整合：HTTP/2（ALPN h2）瀏覽器端，後端仍是 HTTP/1.1；Host、X-Forwarded-Host、cookie、串流與多工', async () => {
  const s = await rig({ web: { path: '/web' }, sse: { path: '/sse' }, api: { host: 'api', path: '/' } });
  try {
    const c = http2.connect(`https://127.0.0.1:${s.fport}`, { ca: s.ca, servername: 'dev.localhost' });
    await new Promise((r, j) => { c.once('connect', r); c.once('error', j); });
    assert.equal(c.alpnProtocol, 'h2');
    const req = (path, authority = 'dev.localhost', extra = {}) => new Promise((resolve, reject) => {
      const r = c.request({ ':path': path, ':authority': authority, ...extra });
      let status, headers, body = ''; const marks = [];
      r.on('response', (h) => { status = h[':status']; headers = h; });
      r.on('data', (d) => { body += d; marks.push(Date.now()); });
      r.on('end', () => resolve({ status, headers, body, marks })); r.on('error', reject); r.end();
    });
    const a = await req('/web/hi?x=1', 'dev.localhost', { cookie: ['a=1', 'b=2'] });
    assert.equal(a.status, 200); assert.equal(a.body, 'ok');
    const h = s.seen[0];
    assert.equal(h.url, '/web/hi?x=1'); assert.equal(h.headers.host, 'dev.localhost'); assert.equal(h.headers['x-forwarded-host'], 'dev.localhost');
    assert.equal(h.headers.cookie, 'a=1; b=2'); // HTTP/2 拆開的 cookie 要以 "; " 合併
    assert.equal(h.headers[':authority'], undefined);
    assert.equal((await req('/x', 'api.dev.localhost')).status, 200); // host 路由在 h2 也生效
    assert.equal((await req('/nope')).status, 404);
    const [sse, w] = await Promise.all([req('/sse'), req('/web/parallel')]); // 同一條連線多工
    assert.equal(w.status, 200);
    assert.equal(sse.body, 'data: one\n\ndata: two\n\n');
    assert.ok(sse.marks.length >= 2 && sse.marks.at(-1) - sse.marks[0] >= 350, 'h2 上 SSE 也要分批送達');
    c.close();
  } finally { s.close(); }
});

test('整合：timeout 逾時回 504（HTML／純文字）；後端未啟動的錯誤頁含服務狀態與 devhub 連結', async () => {
  const s = await rig({ slow: { path: '/slow', timeout: 1 }, dead: { path: '/dead', port: 1 } }, { describe: (k) => (k === 'dead' ? 'stopped' : null) });
  try {
    const t0 = Date.now();
    const slow = await s.get('/slow/x');
    assert.equal(slow.res.statusCode, 504); assert.match(slow.body, /504 Gateway Timeout/);
    assert.ok(Date.now() - t0 < 4000);
    const text = await s.get('/dead/x');
    assert.equal(text.res.statusCode, 502); assert.match(text.res.headers['content-type'], /text\/plain/); assert.match(text.body, /502 Bad Gateway.*dead.*127\.0\.0\.1:1/);
    const html = await s.get('/dead/x', { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-TW' });
    assert.equal(html.res.statusCode, 502); assert.match(html.res.headers['content-type'], /text\/html/);
    assert.match(html.res.headers['content-security-policy'], /default-src 'none'/);
    assert.ok(html.body.includes('dead') && html.body.includes('未啟動') && html.body.includes('/devhub/'));
    const slowHtml = await s.get('/slow/x', { Accept: 'text/html', 'Accept-Language': 'zh-TW' });
    assert.equal(slowHtml.res.statusCode, 504); assert.ok(slowHtml.body.includes('逾時'));
  } finally { s.close(); }
});

test('整合：沒設進階選項的服務行為與過去相同（Host 保留、X-Forwarded-*、後端標頭原樣）', async () => {
  const s = await rig({ web: { path: '/web' } });
  try {
    const r = await s.get('/web/a');
    assert.equal(s.seen[0].headers.host, 'dev.localhost'); assert.equal(s.seen[0].headers['x-forwarded-proto'], 'https'); assert.equal(s.seen[0].headers['x-forwarded-for'], '127.0.0.1');
    assert.equal(r.res.headers['x-secret'], 'drop-me');
  } finally { s.close(); }
});
