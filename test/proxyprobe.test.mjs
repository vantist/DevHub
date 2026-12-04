// 後端沒回應頁的自動偵測：頁面腳本（pollPage，以假的 window 執行）、代理的探測回應（不轉給後端、不放寬跨站）、管理介面的回程網址檢查。
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { errorPage, pollPage, PAGE_HEADERS } from '../src/server/proxypages.mjs';
import { buildTable, createProxy } from '../src/server/proxy.mjs';
import { parseLaunch, safeBack } from '../src/ui/svcinfo.mjs';

const unesc = (v) => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** 從錯誤頁取出 #dh 的 data-*（與瀏覽器 dataset 相同的鍵）。 */
const datasetOf = (html) => Object.fromEntries([...html.match(/<div id="dh" hidden ([^>]*)>/)[1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, unesc(v)]));

/** 假的 window：fetch 依序回 replies（{probe:false} 代表不是探測回應），計時器手動執行。 */
function fakeWin(html, replies, { href = 'https://dev.example.com/web/a?b=1', hidden = false, store = {} } = {}) {
  const els = { dh: { dataset: datasetOf(html) }, dhs: { textContent: '' }, dhst: { textContent: '' }, dhl: { hidden: true, href: '' }, dhb: { href: '' } };
  const w = {
    timers: [], reloads: 0, fetches: [], vis: null,
    document: { hidden, getElementById: (id) => els[id], addEventListener: (ev, fn) => { if (ev === 'visibilitychange') w.vis = fn; } },
    location: { href, reload: () => { w.reloads++; } },
    fetch: async (url, opt) => {
      w.fetches.push({ url, opt });
      const r = replies.shift();
      if (r instanceof Error) throw r;
      return { headers: { get: (n) => (n === 'X-Devhub-Probe' && r.probe !== false ? '1' : null) }, json: async () => r };
    },
    setTimeout: (fn, ms) => { w.timers.push({ fn, ms }); return w.timers.length; },
    clearTimeout: () => { w.timers.length = 0; },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  };
  w.els = els;
  w.step = async () => { const t = w.timers.shift(); await t.fn(); return t.ms; };
  return w;
}

const T0 = 1_700_000_000_000;
const page = (o = {}) => errorPage({ key: 'web', port: 6006, status: 502, code: 'ECONNREFUSED', state: 'stopped' }, 'zh-TW', { adminUrl: 'http://127.0.0.1:4999', poll: true, now: T0, ...o });
function withNow(t, fn) { const real = Date.now; Date.now = () => t.v; return fn().finally(() => { Date.now = real; }); }

test('錯誤頁：GET 502 才有自動偵測腳本，CSP 以雜湊只允許這段腳本、只能連回同源；504 與非 GET 維持沒有腳本', () => {
  const h = page();
  const a = h.indexOf('<script>'), b = h.lastIndexOf('</script>');
  const js = h.slice(a + '<script>'.length, b);
  const hash = createHash('sha256').update(js).digest('base64');
  assert.ok(PAGE_HEADERS['Content-Security-Policy'].includes(`script-src 'sha256-${hash}'`));
  assert.match(PAGE_HEADERS['Content-Security-Policy'], /connect-src 'self'/);
  assert.ok(!/unsafe-inline'[^;]*;?\s*$/.test(PAGE_HEADERS['Content-Security-Policy'].split(';').find((x) => x.includes('script-src'))));
  assert.ok(!/src=|https?:\/\/(?!127\.0\.0\.1)/.test((h.slice(0, a) + h.slice(b))), '不載入外部資源');
  assert.match(h, /id="dhb" href="\/devhub\/"/);
  assert.match(h, /本頁會自動偵測/);
  for (const o of [{ poll: false }, {}]) {
    const x = errorPage({ key: 'web', port: 1, status: o.poll === false ? 502 : 504, code: 'X', state: 'stopped' }, 'en', { poll: o.poll ?? true });
    assert.ok(!x.includes('<script'), JSON.stringify(o));
  }
  // 不允許經代理開管理介面：按鈕改指本機網址，並保留說明
  const off = page({ adminViaProxy: false });
  assert.match(off, /id="dhb" href="http:\/\/127\.0\.0\.1:4999\/"/);
  assert.equal(datasetOf(off).admin, 'http://127.0.0.1:4999/');
});

test('pollPage：按鈕帶本頁完整網址到管理介面詢問；啟動中顯示進度，可連線就重新整理（＝轉到服務）', () => withNow({ v: T0 }, async () => {
  const w = fakeWin(page(), [{ reachable: false, state: 'stopped' }, { reachable: false, state: 'starting' }, { reachable: true, state: null }]);
  pollPage(w);
  assert.equal(w.els.dhb.href, `/devhub/#launch=web&back=${encodeURIComponent('https://dev.example.com/web/a?b=1')}`);
  assert.equal(w.els.dhs.textContent, '等待服務啟動…');
  await w.step();
  assert.equal(w.fetches[0].url, 'https://dev.example.com/web/a?b=1');
  assert.equal(w.fetches[0].opt.headers['X-Devhub-Probe'], '1');
  assert.equal(w.fetches[0].opt.cache, 'no-store');
  await w.step();
  assert.equal(w.els.dhs.textContent, '啟動中，等待 port 開始監聽…');
  assert.equal(w.els.dhst.textContent, '啟動中（程序已啟動，port 尚未監聽）', '頁首狀態跟著更新');
  await w.step();
  assert.equal(w.els.dhs.textContent, '服務已可連線，正在轉過去…');
  assert.equal(w.reloads, 1);
  assert.equal(w.timers.length, 0, '轉址後不再輪詢');
}));

test('pollPage：退避 1 秒起 ×1.5、上限 10 秒，狀態一變回到 1 秒；背景分頁 30 秒；切回分頁立即檢查', () => withNow({ v: T0 }, async () => {
  const replies = Array.from({ length: 12 }, () => ({ reachable: false, state: 'stopped' }));
  replies[8] = { reachable: false, state: 'building' };
  const w = fakeWin(page(), replies);
  pollPage(w);
  const delays = [];
  for (let i = 0; i < 10; i++) delays.push(await w.step());
  assert.deepEqual(delays.slice(0, 8), [1000, 1000, 1500, 2250, 3375, 5062.5, 7593.75, 10000], '第一次回應帶來狀態，也算一次變化');
  assert.equal(delays[9], 1000, '狀態變了（stopped → building）回到 1 秒');
  w.document.hidden = true;
  await w.step();
  assert.equal(w.timers[0].ms, 30000);
  w.document.hidden = false; w.vis();
  assert.equal(w.fetches.length, 12, '切回分頁立即檢查');
}));

test('pollPage：啟動失敗顯示原因與看 Log 並停止；頁面產生前很久的舊失敗不算', () => withNow({ v: T0 }, async () => {
  const w = fakeWin(page(), [{ reachable: false, state: 'stopped', failed: { at: T0 + 5000, error: '程序結束（code=1 signal=null）' } }]);
  pollPage(w);
  await w.step();
  assert.equal(w.els.dhs.textContent, '啟動失敗：程序結束（code=1 signal=null）');
  assert.equal(w.els.dhl.hidden, false);
  assert.equal(w.els.dhst.textContent, '啟動失敗');
  assert.equal(w.els.dhl.href, '/devhub/#log=web');
  assert.equal(w.timers.length, 0, '失敗後停止輪詢');
  const old = fakeWin(page(), [{ reachable: false, state: 'stopped', failed: { at: T0 - 10 * 60000, error: 'x' } }]);
  pollPage(old);
  await old.step();
  assert.equal(old.els.dhl.hidden, true);
  assert.equal(old.timers.length, 1, '舊失敗：繼續等');
}));

test('pollPage：回應不是探測格式（路由變了）就重新整理；網路錯誤照退避；1 分鐘內最多重整 3 次；15 分鐘後停止', () => withNow({ v: T0 }, async () => {
  const w = fakeWin(page(), [{ probe: false }]);
  pollPage(w); await w.step();
  assert.equal(w.reloads, 1);
  const e = fakeWin(page(), [new TypeError('Failed to fetch')]);
  pollPage(e); await e.step();
  assert.equal(e.timers.length, 1);
  const store = { 'devhub.probeReloads': JSON.stringify([T0 - 1000, T0 - 2000, T0 - 3000]) };
  const loop = fakeWin(page(), [{ reachable: true }], { store });
  pollPage(loop); await loop.step();
  assert.equal(loop.reloads, 0, '後端接受連線卻一直出錯：不再自動重整');
  assert.equal(loop.els.dhs.textContent, '已停止自動偵測，重新整理本頁再試。');
  const now = { v: T0 };
  const real = Date.now; Date.now = () => now.v;
  try {
    const long = fakeWin(page(), Array.from({ length: 5 }, () => ({ reachable: false, state: 'stopped' })));
    pollPage(long);
    await long.step();
    now.v += 16 * 60000;
    await long.step();
    assert.equal(long.timers.length, 0);
    assert.equal(long.els.dhs.textContent, '已停止自動偵測，重新整理本頁再試。');
  } finally { Date.now = real; }
}));

test('代理探測：帶 X-Devhub-Probe 的 GET 由代理回 JSON、不轉給後端；失敗原因只給本機來源；沒有 CORS 標頭', async () => {
  let hits = 0;
  const backend = http.createServer((req, res) => { hits++; res.end('ok'); });
  await new Promise((r) => backend.listen(0, '127.0.0.1', r));
  const up = backend.address().port;
  const dead = await new Promise((r) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const table = buildTable({ proxy: { host: 'dev.example.com' }, services: { web: { path: '/web', port: up }, down: { path: '/down', port: dead } } });
  const p = createProxy({ getTable: () => table, describe: (k) => (k === 'down' ? 'starting' : null), failure: (k) => (k === 'down' ? { at: 123, error: '/Users/x/secret 不存在' } : null) });
  let remote = null;
  const server = http.createServer((req, res) => { if (remote) Object.defineProperty(req.socket, 'remoteAddress', { value: remote, configurable: true }); p.onRequest(req, res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    const rq = http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers: { Host: 'dev.example.com', ...headers } }, (res) => {
      let body = ''; res.on('data', (c) => (body += c)); res.on('end', () => resolve({ res, body }));
    });
    rq.on('error', reject); rq.end();
  });
  try {
    const a = await get('/web/x?y=1', { 'X-Devhub-Probe': '1' });
    assert.equal(a.res.headers['x-devhub-probe'], '1');
    assert.equal(a.res.headers['cache-control'], 'no-store');
    assert.deepEqual(JSON.parse(a.body), { reachable: true, state: null });
    assert.equal(hits, 0, '探測不轉給後端');
    for (const h of Object.keys(a.res.headers)) assert.ok(!h.startsWith('access-control-'), h);
    const b = await get('/down/', { 'X-Devhub-Probe': '1' });
    assert.deepEqual(JSON.parse(b.body), { reachable: false, state: 'starting', failed: { at: 123, error: '/Users/x/secret 不存在' } });
    remote = '10.0.0.5';
    const c = await get('/down/', { 'X-Devhub-Probe': '1' });
    assert.deepEqual(JSON.parse(c.body), { reachable: false, state: 'starting', failed: { at: 123 } }, '非本機來源不給原因');
    remote = null;
    // 非 GET 不攔截（照常轉送）；沒帶標頭照常轉送
    await get('/web/', { 'X-Devhub-Probe': '1' }, 'POST');
    await get('/web/');
    assert.equal(hits, 2);
    // 瀏覽器 GET 連不上：錯誤頁帶自動偵測；POST 不帶（重新整理會重送表單）
    const g = await get('/down/', { Accept: 'text/html' });
    assert.equal(g.res.statusCode, 502);
    assert.ok(g.body.includes('<script>'));
    assert.equal(g.res.headers['content-security-policy'], PAGE_HEADERS['Content-Security-Policy']);
    const post = await get('/down/', { Accept: 'text/html' }, 'POST');
    assert.ok(!post.body.includes('<script'));
  } finally { server.close(); backend.close(); p.close(); }
});

test('管理介面 hash：#launch／#log 解析；回程網址只接受 https 的代理網域、子網域與服務宣告的 host', () => {
  assert.deepEqual(parseLaunch('#launch=web&back=https%3A%2F%2Fdev.example.com%2Fweb%2F%3Fa%3D1'), { key: 'web', back: 'https://dev.example.com/web/?a=1' });
  assert.deepEqual(parseLaunch('#log=web'), { log: 'web' });
  assert.equal(parseLaunch('#other'), null);
  assert.equal(parseLaunch(''), null);
  const proxy = { host: 'dev.example.com' }, services = [{ conf: { host: 'api.other.test' } }, { conf: { host: 'short' } }];
  assert.equal(safeBack('https://dev.example.com:8443/web/a?b=1#c', proxy, services), 'https://dev.example.com:8443/web/a?b=1#c');
  assert.equal(safeBack('https://api.dev.example.com/', proxy, services), 'https://api.dev.example.com/');
  assert.equal(safeBack('https://api.other.test/x', proxy, services), 'https://api.other.test/x');
  for (const bad of ['http://dev.example.com/', 'https://evil.test/', 'https://dev.example.com.evil.test/', 'https://u:p@dev.example.com/', 'javascript:alert(1)', '//dev.example.com/', '', 'https://short/']) {
    assert.equal(safeBack(bad, proxy, services), null, bad);
  }
  assert.equal(safeBack('https://dev.example.com/', {}, []), null, '沒有代理網域就不轉址');
});
