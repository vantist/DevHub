// 安全審查的回歸測試：管理介面安全標頭、Sec-Fetch-Site、路徑驗證、原型鏈 key、狀態目錄權限。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkAdminRequest, ADMIN_SECURITY_HEADERS } from '../src/server/security.mjs';
import { isSafeRelPath, validateService } from '../src/server/svc.mjs';
import { waitFor } from './wait.mjs';
import { assertMode } from './platform-helpers.mjs';

const base = { method: 'POST', headers: { host: '127.0.0.1:4999', 'content-type': 'application/json', 'x-devhub': '1' }, remoteAddr: '127.0.0.1', viaProxy: false, port: 4999, httpsPort: 443, publicHost: 'devhub.example.com' };
const chk = (hdr = {}, over = {}) => checkAdminRequest({ ...base, ...over, headers: { ...base.headers, ...hdr } });

test('Sec-Fetch-Site：跨站／同站不同源的非導覽請求被拒絕；同源、使用者直接輸入、導覽放行', () => {
  for (const site of ['cross-site', 'same-site']) {
    assert.equal(chk({ 'sec-fetch-site': site, 'sec-fetch-mode': 'cors' }, { method: 'GET' })?.status, 403, site);
    assert.equal(chk({ 'sec-fetch-site': site, 'sec-fetch-mode': 'no-cors' })?.status, 403, `${site} POST`);
  }
  assert.equal(chk({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }), null);
  assert.equal(chk({ 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' }, { method: 'GET' }), null);
  assert.equal(chk({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }, { method: 'GET' }), null); // 從別處點連結過來：頁面本身不可被讀取，且受 frame-ancestors 保護
  assert.equal(chk({}, { method: 'GET' }), null); // 沒有標頭的用戶端（curl、CLI）不受影響
});

test('isSafeRelPath：拒絕絕對路徑、.. 與 Windows 磁碟機／UNC／NUL', () => {
  for (const ok of ['', '.', 'src/app', 'a\\b', './x', '..foo', 'a..b']) assert.equal(isSafeRelPath(ok), true, ok);
  for (const bad of ['/etc', '../x', 'a/../b', 'a\\..\\b', '\\\\server\\share', '\\x', 'C:\\x', 'c:/x', 'C:x', 'a\0b', 5, null]) assert.equal(isSafeRelPath(bad), false, String(bad));
});

test('validateService：key 取自原型鏈（constructor、toString）不算已存在的服務', () => {
  assert.throws(() => validateService({}, { key: 'constructor', cmd: 'x', path: '/c', port: 3001, cwd: '' }, { isNew: false }), /找不到服務/);
  assert.equal(validateService({}, { key: 'constructor', cmd: 'x', path: '/c', port: 3001, cwd: '' }, { isNew: true }).cmd, 'x');
});

test('ADMIN_SECURITY_HEADERS：不可被嵌入、同源資源與同源連線', () => {
  const csp = ADMIN_SECURITY_HEADERS['Content-Security-Policy'];
  for (const d of ["frame-ancestors 'none'", "default-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"]) assert.ok(csp.includes(d), d);
  assert.equal(ADMIN_SECURITY_HEADERS['X-Frame-Options'], 'DENY');
});

// ---------- 真實 server ----------
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
let tmp, devhub, port;
const req = (method, p, headers = {}) => new Promise((resolve, reject) => {
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); });
  r.on('error', reject); r.end();
});

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-sec-')));
  port = await freePort();
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: { api: { path: '/api', port: await freePort(), repo: 'repoA', cwd: '.', cmd: 'true' } } }));
  const env = { ...process.env, HOME: tmp, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: 'false' };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => req('GET', '/api/server'), { what: 'devhub 啟動' });
});
after(() => { devhub?.kill('SIGKILL'); });

test('管理介面回應（頁面、API、錯誤、被拒絕）都帶安全標頭', async () => {
  const cases = [req('GET', '/'), req('GET', '/api/server'), req('GET', '/nope'), req('GET', '/', { host: 'evil.com' })];
  for (const r of await Promise.all(cases)) {
    for (const [k, v] of Object.entries(ADMIN_SECURITY_HEADERS)) assert.equal(r.headers[k.toLowerCase()], v, `${r.status} 缺 ${k}`);
  }
});

test('跨站 fetch 被拒絕（含沒有 Origin 的跨站 GET）；rebinding 的 Host 被拒絕', async () => {
  assert.equal((await req('GET', '/api/config', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' })).status, 403);
  assert.equal((await req('GET', '/api/config', { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' })).status, 200);
  assert.equal((await req('GET', '/api/config', { host: `evil.com:${port}` })).status, 403);
});

test('API 路徑：壞的百分比編碼回 400；服務 key 取自原型鏈回 404', async () => {
  assert.equal((await req('GET', '/api/services/%E0%A4%A/env')).status, 400);
  for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal((await req('GET', `/api/services/${k}/env`)).status, 404, k);
});

test('狀態與 Log 目錄只有擁有者可存取（0700），state.json 為 0600', { skip: process.platform === 'win32' }, async () => {
  const mode = (p) => fs.statSync(p).mode & 0o777;
  assertMode(mode(path.join(tmp, 'state')), 0o700);
  assertMode(mode(path.join(tmp, 'state/logs')), 0o700);
  await waitFor(() => fs.existsSync(path.join(tmp, 'state/state.json')) || true);
  if (fs.existsSync(path.join(tmp, 'state/state.json'))) assertMode(mode(path.join(tmp, 'state/state.json')), 0o600);
});

test('maskEnv／redactConfig：名稱像秘密整個遮掉；其餘值只遮網址內的帳密', async () => {
  const { maskEnv } = await import('../src/server/repro.mjs');
  const { redactConfig, maskUrlCreds } = await import('../src/shared/config.mjs');
  assert.equal(maskUrlCreds('postgres://app:s3cr3t@db:5432/x'), 'postgres://app:***@db:5432/x');
  assert.equal(maskUrlCreds('https://tok@git.example.com/x.git'), 'https://tok@git.example.com/x.git'); // 沒有「:密碼」：只有使用者名稱，不動
  assert.equal(maskUrlCreds('redis://:pw@cache:6379'), 'redis://:***@cache:6379');
  assert.equal(maskUrlCreds('http://localhost:3000/a@b'), 'http://localhost:3000/a@b'); // 路徑裡的 @ 不是帳密
  assert.equal(maskUrlCreds(5), 5);
  assert.deepEqual(maskEnv({ DATABASE_URL: 'mysql://u:p@h/db', SENTRY_DSN: 'https://k@o.ingest.sentry.io/1', SESSION_COOKIE: 'c', JWT_X: 'j', PORT: '5000', EMPTY: '' }),
    { DATABASE_URL: 'mysql://u:***@h/db', SENTRY_DSN: '***', SESSION_COOKIE: '***', JWT_X: '***', PORT: '5000', EMPTY: '' });
  const r = redactConfig({ services: { a: { remote: 'https://u:tok@git.example.com/x.git', env: { CONN: 'amqp://g:pw@mq' } } } });
  assert.equal(r.services.a.remote, 'https://u:***@git.example.com/x.git');
  assert.equal(r.services.a.env.CONN, 'amqp://g:***@mq');
});
