import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { parseCaddyfile } from '../src/shared/lib.mjs';
import { buildTable, matchRoute, applyHeaderOps, mergeResponseHeaders, forwardHeaders, httpsRedirectLocation, createProxy, stripPrefix } from '../src/server/proxy.mjs';

after(() => http.globalAgent.destroy());
const cfg = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./fixtures/routes.json', import.meta.url)), 'utf8'));
const table = buildTable(cfg);
const FIXTURE = fs.readFileSync(fileURLToPath(new URL('./fixtures/Caddyfile', import.meta.url)), 'utf8');

/** 從 Caddyfile 取出每個 handle 的 {key, 路徑、是否前綴、port、剝除的前綴}，作為預期結果。 */
function caddyExpectations(text) {
  const matchers = new Map(), strips = new Map();
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    let m;
    if ((m = line.match(/^@(\S+)\s+path\s+(.+)$/))) matchers.set(m[1], m[2].split(/\s+/));
    else if ((m = line.match(/^handle\s+@(\S+)\s*\{/))) cur = m[1];
    else if ((m = line.match(/^uri\s+strip_prefix\s+(\S+)/)) && cur) strips.set(cur, m[1]);
  }
  return parseCaddyfile(text).map((r) => ({ ...r, prefix: matchers.get(r.key).some((t) => t.endsWith('/*')), strip: strips.get(r.key) ?? null }));
}

test('路由表：每個 Caddyfile 路由的轉送結果（port、剝前綴、大小寫）與 Caddyfile 一致', () => {
  const expected = caddyExpectations(FIXTURE);
  assert.ok(expected.length >= 5);
  for (const e of expected) {
    const variants = e.prefix ? [e.path, `${e.path}/`, `${e.path}/a/b?x=1&y=2`] : [e.path];
    for (const v of variants) {
      const got = matchRoute(v, table);
      for (const url of [v, v.toUpperCase().replace('?X=1&Y=2', '?x=1&y=2')]) { // 前綴比對不分大小寫
        const g = matchRoute(url, table);
        if (e.key === 'web' && url.toLowerCase() === '/web') { assert.equal(g.kind, 'redirect', `${url}`); continue; }
        assert.equal(g.kind, 'proxy', `${e.key} ${url}`);
        assert.equal(g.port, e.port, `${e.key} ${url} port`);
        const [p, q] = url.split('?');
        const expectPath = (e.strip ? stripPrefix(p, e.strip) : p) + (q ? `?${q}` : '');
        assert.equal(g.path, expectPath, `${e.key} ${url} path`);
      }
      assert.equal(got.kind === 'redirect' || got.kind === 'proxy', true);
    }
  }
});

test('路由表：前綴以路徑邊界比對、無符合路由為 none', () => {
  assert.equal(matchRoute('/webApi/api/items', table).port, 5102); // 不被 /web 吃掉
  assert.equal(matchRoute('/webApi/api/items', table).path, '/api/items');
  assert.equal(matchRoute('/webXYZ', table).kind, 'none');
  assert.equal(matchRoute('/gatefoo', table).kind, 'none');
  assert.equal(matchRoute('/', table).kind, 'none');
  assert.equal(matchRoute('/gate', table).path, '/'); // 剝完為空則為 /
  assert.equal(matchRoute('/app/x', table).path, '/app/x'); // app 不剝前綴
});

test('特殊規則：env-config 直接回應、/web 補斜線保留 query、HMR 轉 :3000 並剝前綴', () => {
  const env = matchRoute('/web/env-config.js', table);
  assert.equal(env.kind, 'respond');
  assert.equal(env.body, "window.__env__ = { API: 'https://devhub.example.com/webApi/' };");
  assert.equal(env.headers['Content-Type'], 'application/javascript');
  assert.equal(env.headers['Cache-Control'], 'no-store');
  assert.deepEqual(matchRoute('/web?code=abc&state=xyz', table), { kind: 'redirect', status: 302, location: '/web/?code=abc&state=xyz' });
  assert.equal(matchRoute('/web', table).location, '/web/');
  const ws = matchRoute('/web/ws', table);
  assert.deepEqual([ws.kind, ws.port, ws.path], ['proxy', 5201, '/ws']);
  assert.equal(matchRoute('/web/index.html', table).path, '/web/index.html'); // 前端不剝前綴
});

test('CSP 改寫（舊 rewriteHeaders 讀入併成 responseHeaders）：只替換指定子字串，其他標頭與其他服務不受影響', () => {
  const m = matchRoute('/web/', table);
  const out = applyHeaderOps({ 'content-security-policy': "default-src 'self'; frame-src 'self' http://localhost:4000; img-src *", 'x-a': '1' }, m.opts.responseHeaders);
  assert.equal(out['content-security-policy'], "default-src 'self'; frame-src 'self' http://localhost:4000 https://devhub.example.com; img-src *");
  assert.equal(out['x-a'], '1');
  assert.deepEqual(applyHeaderOps({ a: 'b' }, {}), { a: 'b' });
  assert.equal(matchRoute('/app/', table).opts.responseHeaders, undefined);
});

test('mergeResponseHeaders：舊 rewriteHeaders 併入；同標頭（不分大小寫）以 responseHeaders 為準；新舊混用可同時生效', () => {
  const subs = [{ from: 'a', to: 'b' }];
  assert.equal(mergeResponseHeaders({}), undefined);
  assert.deepEqual(mergeResponseHeaders({ rewriteHeaders: { CSP: subs } }), { CSP: subs });
  assert.deepEqual(mergeResponseHeaders({ rewriteHeaders: { CSP: subs, X: subs }, responseHeaders: { csp: null, Y: '1' } }), { csp: null, Y: '1', X: subs });
  const h = applyHeaderOps({ csp: 'aaa', x: 'a', y: '0' }, mergeResponseHeaders({ rewriteHeaders: { X: subs }, responseHeaders: { Y: '1', csp: null } }));
  assert.deepEqual(h, { x: 'b', Y: '1' });
  assert.deepEqual(applyHeaderOps({ 'set-cookie': ['a=1', 'b=a'] }, { 'Set-Cookie': subs })['set-cookie'], ['b=1', 'b=b']);
  assert.deepEqual(applyHeaderOps({}, { Missing: subs }), {}); // 標頭不存在：替換略過
});

test('forwardHeaders：保留 Host、覆寫偽造的 X-Forwarded-*、移除 hop-by-hop（升級請求保留）', () => {
  const raw = ['Host', 'devhub.example.com', 'X-Forwarded-For', '6.6.6.6', 'x-forwarded-proto', 'http', 'Connection', 'keep-alive', 'Accept', '*/*', 'Upgrade', 'websocket'];
  const plain = Object.fromEntries(forwardHeaders(raw, { remote: '::ffff:127.0.0.1' }).map(([k, v]) => [k.toLowerCase(), v]));
  assert.deepEqual(plain, { host: 'devhub.example.com', accept: '*/*', 'x-forwarded-for': '127.0.0.1', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'devhub.example.com' });
  const up = Object.fromEntries(forwardHeaders(raw, { remote: '::1', upgrade: true }).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(up.upgrade, 'websocket');
  assert.equal(up.connection, 'keep-alive');
  assert.equal(up['x-forwarded-for'], '::1');
});

test('80 port 轉址：沿用 Host 與路徑；非 443 時補 port；過濾可疑字元', () => {
  assert.equal(httpsRedirectLocation('devhub.example.com', '/a?b=1', 443, 'x'), 'https://devhub.example.com/a?b=1');
  assert.equal(httpsRedirectLocation('devhub.example.com:8080', '/', 8443, 'x'), 'https://devhub.example.com:8443/');
  assert.equal(httpsRedirectLocation(undefined, '/', 443, 'devhub.example.com'), 'https://devhub.example.com/');
  assert.equal(httpsRedirectLocation('evil.com/\r\nSet-Cookie: x', '/p', 443, 'fallback'), 'https://evil.com/p');
  assert.equal(httpsRedirectLocation('\r\n', '/p', 443, 'fallback'), 'https://fallback/p');
});

// ---------- 整合：本機後端 + 代理（不經 TLS，處理器與傳輸層無關） ----------
async function setup() {
  const seen = [];
  const backend = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Security-Policy': "frame-src 'self' http://localhost:4000" });
    res.end('ok');
  });
  backend.on('upgrade', (req, socket) => {
    seen.push({ url: req.url, upgrade: true, headers: req.headers });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(Buffer.concat([Buffer.from('echo:'), d])));
    socket.on('end', () => socket.end()); // http server 的 socket 預設 allowHalfOpen，測試後端需自行收尾
  });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  const port = backend.address().port;
  const t = buildTable({ proxy: cfg.proxy, services: {
    api: { path: '/api', port, stripPrefix: true }, web: { path: '/web', port, stripPrefix: false },
    csp: { path: '/csp', port, stripPrefix: false, rewriteHeaders: cfg.services.web.rewriteHeaders },
    dead: { path: '/dead', port: 1, stripPrefix: false },
  } });
  const logs = [];
  const p = createProxy({ getTable: () => t, log: (e) => logs.push(e) });
  const server = http.createServer(p.onRequest);
  server.on('upgrade', p.onUpgrade);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path, headers: { Host: 'devhub.example.com', ...headers } }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    }).on('error', reject);
  });
  return { seen, logs, get, port: server.address().port, close: () => { p.close(); server.close(); backend.close(); server.closeAllConnections?.(); backend.closeAllConnections?.(); } };
}

test('整合：剝前綴、保留 Host 與 query、加 X-Forwarded-*、記錄不含 query', async () => {
  const s = await setup();
  try {
    const { res, body } = await s.get('/api/v1/x?token=SECRET', { 'X-Forwarded-For': '9.9.9.9' });
    assert.equal(res.statusCode, 200); assert.equal(body, 'ok');
    const h = s.seen[0];
    assert.equal(h.url, '/v1/x?token=SECRET');
    assert.equal(h.headers.host, 'devhub.example.com');
    assert.equal(h.headers['x-forwarded-for'], '127.0.0.1');
    assert.equal(h.headers['x-forwarded-proto'], 'https');
    assert.equal(h.headers['x-forwarded-host'], 'devhub.example.com');
    assert.equal((await s.get('/web/a')).res.statusCode, 200);
    assert.equal(s.seen[1].url, '/web/a');
    assert.ok(!JSON.stringify(s.logs).includes('SECRET'), 'log 不可含 query');
  } finally { s.close(); }
});

test('整合：CSP 改寫、env-config 與補斜線直接由代理回應、無路由 404、後端不通 502', async () => {
  const s = await setup();
  try {
    const csp = await s.get('/csp/');
    assert.equal(csp.res.headers['content-security-policy'], "frame-src 'self' http://localhost:4000 https://devhub.example.com");
    const env = await s.get('/web/env-config.js');
    assert.equal(env.res.headers['content-type'], 'application/javascript');
    assert.equal(env.res.headers['cache-control'], 'no-store');
    const redir = await s.get('/web?code=1');
    assert.equal(redir.res.statusCode, 302); assert.equal(redir.res.headers.location, '/web/?code=1');
    const none = await s.get('/nothing');
    assert.equal(none.res.statusCode, 404); assert.equal(none.body, 'devhub.example.com dev proxy: no route');
    const dead = await s.get('/dead/x');
    assert.equal(dead.res.statusCode, 502); assert.match(dead.body, /502 Bad Gateway.*dead.*127\.0\.0\.1:1/);
  } finally { s.close(); }
});

test('整合：WebSocket upgrade 轉送（含剝前綴後的路徑與 forwarded 標頭），雙向傳資料', async () => {
  const s = await setup();
  try {
    const sock = net.connect(s.port, '127.0.0.1');
    const chunks = [];
    sock.on('data', (d) => chunks.push(d));
    sock.write('GET /api/socket?x=1 HTTP/1.1\r\nHost: devhub.example.com\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: abc\r\n\r\n');
    await new Promise((r) => setTimeout(r, 200));
    sock.write('hello');
    await new Promise((r) => setTimeout(r, 200));
    sock.destroy();
    const out = Buffer.concat(chunks).toString();
    assert.match(out, /^HTTP\/1.1 101/);
    assert.ok(out.endsWith('echo:hello'));
    const u = s.seen.find((x) => x.upgrade);
    assert.equal(u.url, '/socket?x=1');
    assert.equal(u.headers.host, 'devhub.example.com');
    assert.equal(u.headers['x-forwarded-proto'], 'https');
    assert.equal(u.headers.upgrade, 'websocket');
  } finally { s.close(); }
});

test('整合：無路由的 upgrade 回 404、後端不通回 502', async () => {
  const s = await setup();
  try {
    const ask = (path) => new Promise((resolve) => {
      const sock = net.connect(s.port, '127.0.0.1'); let out = '';
      sock.on('data', (d) => (out += d)); sock.on('close', () => resolve(out));
      sock.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`);
    });
    assert.match(await ask('/nothing'), /^HTTP\/1.1 404/);
    assert.match(await ask('/dead/ws'), /^HTTP\/1.1 502/);
  } finally { s.close(); }
});
