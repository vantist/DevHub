// 代理說明頁：語言挑選、沒有對應路由頁、錯誤頁（四語系、自含、不洩漏設定）；整合測試走真的代理處理器。
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { pickLang, noRoutePage, errorPage, PAGE_HEADERS } from '../src/server/proxypages.mjs';
import { buildTable, createProxy, errorBody } from '../src/server/proxy.mjs';

const table = buildTable({ proxy: { host: 'dev.example.com' }, services: {
  api: { path: '/api', port: 4101, stripPrefix: true, env: { SECRET: 'hunter2' } },
  web: { path: '/web', port: 4102 },
  other: { path: '/other', port: 4103, host: 'only.example.com' },
} });

test('pickLang：依 q 值排序、中文歸 zh-TW、不認得用 en', () => {
  assert.equal(pickLang('ja,en;q=0.8'), 'ja');
  assert.equal(pickLang('en;q=0.5, ko;q=0.9'), 'ko');
  assert.equal(pickLang('zh-CN,zh;q=0.9'), 'zh-TW');
  assert.equal(pickLang('fr-FR,de;q=0.8'), 'en');
  assert.equal(pickLang('ja;q=0'), 'en');
  assert.equal(pickLang(undefined), 'en');
});

test('noRoutePage：列出服務路徑與狀態並可點擊、管理介面連結、新增指引；不含 port 與設定值，不列其他主機專屬的服務', () => {
  const h = noRoutePage({ path: '/nothing', host: 'dev.example.com:443', table, states: { api: 'running', web: 'stopped' }, lang: 'zh-TW', adminUrl: 'http://127.0.0.1:4999' });
  assert.match(h, /<html lang="zh-Hant-TW">/);
  assert.match(h, /這個路徑沒有對應的服務/);
  assert.match(h, /<a href="\/api\/">\/api<\/a><span class="st ok">api・執行中</);
  assert.match(h, /<a href="\/web\/">\/web<\/a><span class="st ">web・未啟動</);
  assert.match(h, /href="\/devhub\/"/);
  assert.match(h, /http:\/\/127\.0\.0\.1:4999/);
  assert.match(h, /新增服務/);
  for (const leak of ['4101', '4102', '4103', 'hunter2', 'SECRET', '/other']) assert.ok(!h.includes(leak), leak);
  assert.ok(noRoutePage({ path: '/x', host: 'only.example.com', table, states: {}, lang: 'en', adminUrl: 'u' }).includes('href="/other/"'));
});

test('noRoutePage：沒有服務時顯示空狀態；路徑與服務名稱都經過跳脫；狀態不認得顯示未知', () => {
  const empty = noRoutePage({ path: '/', host: 'h', table: buildTable({ services: {} }), states: {}, lang: 'en', adminUrl: 'u' });
  assert.match(empty, /No services are configured yet\./);
  const xss = noRoutePage({ path: '/<script>alert(1)</script>', host: 'h', table: { services: [{ key: '<b>', path: '/x', host: '' }] }, states: { '<b>': 'weird' }, lang: 'en', adminUrl: 'u' });
  assert.ok(!xss.includes('<script>') && !xss.includes('<b>'));
  assert.match(xss, /&lt;b&gt;・Unknown/);
});

test('四語系：沒有對應路由頁與錯誤頁都換語言、<html lang> 正確、自含（沒有外部資源與腳本）', () => {
  const cases = { 'zh-TW': ['zh-Hant-TW', '這個路徑沒有對應的服務', '後端沒有回應'], en: ['en', 'No service on this path', 'the backend is not responding'], ja: ['ja', 'このパスに対応するサービスがありません', 'バックエンドが応答しません'], ko: ['ko', '이 경로에 해당하는 서비스가 없습니다', '백엔드가 응답하지 않습니다'] };
  for (const [lang, [html, none, err]] of Object.entries(cases)) {
    const a = noRoutePage({ path: '/x', host: 'h', table, states: { api: 'starting' }, lang, adminUrl: 'u' });
    const b = errorPage({ key: 'api', port: 4101, status: 502, code: 'ECONNREFUSED', state: 'stopped' }, lang);
    assert.ok(a.includes(`lang="${html}"`) && a.includes(none), lang);
    assert.ok(b.includes(`lang="${html}"`) && b.includes(err), lang);
    for (const p of [a, b]) assert.ok(!/<script|src=|@import|url\(|https?:\/\//.test(p), `${lang} 不得載入外部資源`);
  }
  assert.match(PAGE_HEADERS['Content-Security-Policy'], /default-src 'none'/);
});

test('errorPage／errorBody：狀態碼翻成語系文字、逾時用 504 文案；非 HTML 維持簡短文字', () => {
  assert.match(errorPage({ key: 'api', port: 1, status: 504, code: 'ETIMEDOUT', state: 'starting' }, 'en'), /the backend timed out[\s\S]*Starting \(process is up/);
  assert.match(errorPage({ key: 'api', port: 1, status: 502, code: 'X', state: null }, 'ko'), /확인할 수 없음/);
  assert.match(errorBody({ key: 'api', port: 1, status: 502, code: 'ECONNREFUSED' }, false), /^502 Bad Gateway：api 後端 127\.0\.0\.1:1/);
  assert.match(errorBody({ key: 'api', port: 1, status: 502, code: 'X', state: 'stopped' }, true, 'ja'), /停止/);
});

test('整合：瀏覽器（Accept text/html）得到依語言的 404 說明頁並帶服務狀態；curl 等維持純文字；錯誤頁跟著語言；狀態取不到仍出頁', async () => {
  const logs = [];
  let failStates = false;
  const p = createProxy({
    getTable: () => table, log: (e) => logs.push(e), describe: () => 'stopped', adminUrl: 'http://127.0.0.1:4999',
    states: async () => { if (failStates) throw new Error('snapshot down'); return { api: 'running' }; },
  });
  const server = http.createServer(p.onRequest);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path, headers: { Host: 'dev.example.com', ...headers } }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    }).on('error', reject);
  });
  try {
    const html = await get('/start', { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ja,en;q=0.5' });
    assert.equal(html.res.statusCode, 404);
    assert.match(html.res.headers['content-type'], /text\/html/);
    assert.match(html.res.headers['content-security-policy'], /default-src 'none'/);
    assert.match(html.body, /このパスに対応するサービスがありません/);
    assert.match(html.body, /api・実行中/);
    const txt = await get('/nothing', { Accept: '*/*' });
    assert.equal(txt.res.statusCode, 404); assert.equal(txt.body, 'dev.example.com dev proxy: no route');
    assert.match(txt.res.headers['content-type'], /text\/plain/);
    const dead = await get('/api/x', { Accept: 'text/html', 'Accept-Language': 'en' });
    assert.equal(dead.res.statusCode, 502); assert.match(dead.body, /lang="en"[\s\S]*Stopped/);
    failStates = true;
    const noState = await get('/zzz?token=SECRET', { Accept: 'text/html', 'Accept-Language': 'en' });
    assert.equal(noState.res.statusCode, 404); assert.match(noState.body, /api・Unknown/);
    assert.ok(logs.some((l) => /states: snapshot down/.test(l.target)), '快照失敗要記進 log');
    assert.ok(!JSON.stringify(logs).includes('SECRET'));
  } finally { p.close(); server.close(); server.closeAllConnections?.(); }
});

test('server.adminViaProxy 關閉時：不放 /devhub/ 連結，只提示本機網址（說明頁與錯誤頁）', () => {
  const a = noRoutePage({ path: '/x', host: 'h', table, states: {}, lang: 'en', adminUrl: 'http://127.0.0.1:4999', adminViaProxy: false });
  const b = errorPage({ key: 'api', port: 1, status: 502, code: 'X', state: 'stopped' }, 'zh-TW', { adminUrl: 'http://127.0.0.1:4999', adminViaProxy: false });
  for (const h of [a, b]) { assert.ok(!h.includes('href="/devhub/"')); assert.ok(h.includes('http://127.0.0.1:4999')); }
  assert.match(b, /不允許經代理網域開啟/);
});

test('整合：沒有服務佔用 / 時，瀏覽器 302 到 /devhub/（已允許經代理）；未允許則顯示教學頁；有服務佔用 / 照常轉給服務；非瀏覽器與其他路徑不轉址', async () => {
  const backend = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('from-svc'); });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  let allowed = true, rootSvc = false;
  const mk = () => buildTable({ proxy: { host: 'dev.example.com' }, services: { api: { path: '/api', port: 4101 }, ...(rootSvc ? { web: { path: '/', port: backend.address().port } } : {}) } });
  const p = createProxy({ getTable: mk, adminViaProxy: () => allowed, adminUrl: 'http://127.0.0.1:4999' });
  const server = http.createServer(p.onRequest);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const req = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers: { Host: 'dev.example.com', ...headers } }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    }).on('error', reject).end();
  });
  const html = { Accept: 'text/html', 'Accept-Language': 'en' };
  try {
    const r = await req('/?x=1', html);
    assert.equal(r.res.statusCode, 302); assert.equal(r.res.headers.location, '/devhub/'); assert.equal(r.res.headers['cache-control'], 'no-store');
    assert.equal((await req('/', html, 'HEAD')).res.statusCode, 302);
    assert.equal((await req('/nothing', html)).res.statusCode, 404, '其他路徑不轉址');
    assert.equal((await req('/', { Accept: '*/*' })).res.statusCode, 404, '非瀏覽器維持 404 純文字');
    assert.equal((await req('/', html, 'POST')).res.statusCode, 404);
    allowed = false;
    const off = await req('/', html);
    assert.equal(off.res.statusCode, 404);
    assert.ok(!off.body.includes('href="/devhub/"'));
    assert.match(off.body, /\/devhub\/[\s\S]*is turned off[\s\S]*http:\/\/127\.0\.0\.1:4999[\s\S]*proxy-admin on/);
    allowed = true; rootSvc = true;
    const svc = await req('/', html);
    assert.equal(svc.res.statusCode, 200); assert.equal(svc.body, 'from-svc');
  } finally { p.close(); server.close(); backend.close(); server.closeAllConnections?.(); backend.closeAllConnections?.(); }
});
