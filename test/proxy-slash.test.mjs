// 剝前綴的服務在路徑沒有結尾斜線時，瀏覽器開 HTML 頁面自動 302 補斜線（避免相對資源被解析到網域根目錄）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buildTable, matchRoute, createProxy } from '../src/server/proxy.mjs';

after(() => http.globalAgent.destroy());

const HTML = 'text/html,application/xhtml+xml,*/*;q=0.8';

/** 假後端 + 代理（純 HTTP）；回傳 request(method, path, headers)。 */
async function rig(cfg) {
  const seen = [];
  const backend = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.end('ok'); });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  const port = backend.address().port;
  const services = Object.fromEntries(Object.entries(cfg.services).map(([k, s]) => [k, { port, ...s }]));
  const table = buildTable({ ...cfg, services });
  const p = createProxy({ getTable: () => table });
  const front = http.createServer((req, res) => p.onRequest(req, res));
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  const request = (method, path, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: front.address().port, method, path, headers: { host: 'dev.localhost', ...headers }, agent: false }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    });
    req.on('error', reject); req.end();
  });
  return { seen, request, close: () => { p.close(); front.close(); front.closeAllConnections(); backend.close(); backend.closeAllConnections?.(); } };
}

test('matchRoute：只在剝前綴或改寫前綴、且路徑剛好等於服務 path 時標記補斜線', () => {
  const t = buildTable({ services: {
    sb: { path: '/aicoStorybook', port: 1, stripPrefix: true },
    rw: { path: '/rw', port: 2, rewritePrefix: '/v2' },
    plain: { path: '/plain', port: 3 },
    root: { host: 'api', path: '/', port: 4, stripPrefix: true },
  } });
  assert.equal(matchRoute('/aicoStorybook', t).slash, '/aicoStorybook/');
  assert.equal(matchRoute('/aicoStorybook?a=1&b=2', t).slash, '/aicoStorybook/?a=1&b=2');
  assert.equal(matchRoute('/AICOSTORYBOOK', t).slash, '/aicoStorybook/'); // 比對不分大小寫；轉址目標用設定的 path（不回填使用者輸入）
  assert.equal(matchRoute('/rw', t).slash, '/rw/');
  assert.equal(matchRoute('/aicoStorybook/', t).slash, undefined);
  assert.equal(matchRoute('/aicoStorybook/x.js', t).slash, undefined);
  assert.equal(matchRoute('/plain', t).slash, undefined);
  assert.equal(matchRoute('/', t, 'api.devhub').slash, undefined); // path 為 "/" 不轉
});

test('matchRoute：額外 listener 與額外網域以實際命中的路由為準', () => {
  const t = buildTable({ proxy: { host: 'dev.localhost', domains: ['other.test'] }, services: {
    onListener: { path: '/l', port: 1, listen: 8444, upstreamHost: '::1', stripPrefix: true },
    onDomain: { host: 'other.test', path: '/d', port: 2, stripPrefix: true },
    mainPlain: { path: '/l', port: 3 },
  } });
  assert.equal(matchRoute('/l', t, 'dev.localhost:8444', 8444).slash, '/l/');
  assert.equal(matchRoute('/l', t, 'dev.localhost').slash, undefined); // 主 listener 命中的是沒剝前綴的服務
  assert.equal(matchRoute('/d?x=1', t, 'other.test').slash, '/d/?x=1');
});

test('整合：瀏覽器 GET／HEAD 開剝前綴服務沒有結尾斜線的路徑 → 302 補斜線、保留 query、不快取', async () => {
  const r = await rig({ services: { sb: { path: '/aicoStorybook', stripPrefix: true } } });
  try {
    const g = await r.request('GET', '/aicoStorybook?path=/story/a', { accept: HTML });
    assert.equal(g.res.statusCode, 302);
    assert.equal(g.res.headers.location, '/aicoStorybook/?path=/story/a');
    assert.equal(g.res.headers['cache-control'], 'no-store');
    const h = await r.request('HEAD', '/aicoStorybook', { accept: HTML });
    assert.equal(h.res.statusCode, 302);
    assert.equal(h.res.headers.location, '/aicoStorybook/');
    // 惡意 query 只能出現在 `?` 之後，Location 仍是同源的相對路徑
    for (const q of ['?//evil.example', '?/\\evil.example', '?@evil.example', '?http://evil.example/']) {
      const e = await r.request('GET', `/aicoStorybook${q}`, { accept: HTML });
      assert.equal(e.res.statusCode, 302);
      assert.equal(e.res.headers.location, `/aicoStorybook/${q}`);
      const u = new URL(e.res.headers.location, 'https://dev.localhost');
      assert.equal(u.origin, 'https://dev.localhost');
      assert.equal(u.pathname, '/aicoStorybook/');
    }
    const upper = await r.request('GET', '/AICOSTORYBOOK?x=1', { accept: HTML });
    assert.equal(upper.res.headers.location, '/aicoStorybook/?x=1'); // 不回填請求路徑
    assert.deepEqual(r.seen, []); // 都沒有轉給上游
    const ok = await r.request('GET', '/aicoStorybook/', { accept: HTML });
    assert.equal(ok.res.statusCode, 200);
    assert.deepEqual(r.seen, ['GET /']);
  } finally { r.close(); }
});

test('整合：POST、Accept 不含 text/html、沒剝前綴的服務照常轉發', async () => {
  const r = await rig({ services: { sb: { path: '/sb', stripPrefix: true }, plain: { path: '/plain' } } });
  try {
    assert.equal((await r.request('POST', '/sb', { accept: HTML })).res.statusCode, 200);
    assert.equal((await r.request('GET', '/sb', { accept: 'application/json' })).res.statusCode, 200);
    assert.equal((await r.request('GET', '/sb')).res.statusCode, 200); // curl 預設沒有 text/html
    assert.equal((await r.request('GET', '/plain', { accept: HTML })).res.statusCode, 200);
    assert.deepEqual(r.seen, ['POST /', 'GET /', 'GET /', 'GET /plain']);
  } finally { r.close(); }
});

test('整合：proxy.rules 優先於自動補斜線', async () => {
  const r = await rig({
    proxy: { rules: [{ path: '/sb', respond: { status: 200, body: 'rule' } }, { path: '/sb2', redirect: { to: '/elsewhere' } }] },
    services: { sb: { path: '/sb', stripPrefix: true }, sb2: { path: '/sb2', stripPrefix: true } },
  });
  try {
    const a = await r.request('GET', '/sb', { accept: HTML });
    assert.equal(a.res.statusCode, 200); assert.equal(a.body, 'rule');
    const b = await r.request('GET', '/sb2', { accept: HTML });
    assert.equal(b.res.statusCode, 302); assert.equal(b.res.headers.location, '/elsewhere');
    assert.deepEqual(r.seen, []);
  } finally { r.close(); }
});
