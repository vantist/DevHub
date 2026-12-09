// 管理 API 的選用 token、server.adminViaProxy、state 的 env 遮蔽（reveal）：純邏輯與實際啟動 devhub 的整合測試。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenAuth, cookieValue, authCookie, generateToken, readToken, ensureToken, tokenFile, tokenHeader, requireTokenOf, adminViaProxyOf, stripTokenParam, withServerSetting } from '../src/shared/admintoken.mjs';
import { maskServiceConf, isMaskedValue } from '../src/server/repro.mjs';
import { validateService } from '../src/server/svc.mjs';
import { waitFor } from './wait.mjs';
import { assertMode } from './platform-helpers.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const tmpDir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-tok-')));

// ---------- 純邏輯 ----------
test('設定判斷：預設不啟用 token、代理入口預設開；withServerSetting 不動其他欄位', () => {
  assert.equal(requireTokenOf({}), false);
  assert.equal(requireTokenOf({ server: { requireToken: 'yes' } }), false); // 只認 true
  assert.equal(requireTokenOf({ server: { requireToken: true } }), true);
  assert.equal(adminViaProxyOf({}), true);
  assert.equal(adminViaProxyOf({ server: { adminViaProxy: false } }), false);
  assert.deepEqual(withServerSetting({ services: {}, server: { autoStart: true } }, 'requireToken', true), { services: {}, server: { autoStart: true, requireToken: true } });
});

test('token 檔：產生 64 字元、0600、再產生會換新；格式壞掉視為沒有；DEVHUB_TOKEN_FILE 覆寫路徑', { skip: process.platform === 'win32' }, () => {
  const d = tmpDir(), f = path.join(d, 'sub', 'admin.token');
  assert.equal(readToken(f), null);
  const t1 = ensureToken(f);
  assert.match(t1, /^[0-9a-f]{64}$/);
  assertMode(fs.statSync(f).mode & 0o777, 0o600);
  assert.equal(ensureToken(f), t1);
  const t2 = generateToken(f);
  assert.notEqual(t2, t1);
  fs.chmodSync(f, 0o644); generateToken(f);
  assertMode(fs.statSync(f).mode & 0o777, 0o600); // 檔案已存在也會修正權限
  fs.writeFileSync(f, 'garbage');
  assert.equal(readToken(f), null);
  assert.equal(tokenFile({ DEVHUB_TOKEN_FILE: f }), f);
  assert.deepEqual(tokenHeader({ DEVHUB_TOKEN_FILE: path.join(d, 'none') }), {});
  assert.deepEqual(tokenHeader({ DEVHUB_TOKEN_FILE: f }), {});
  const t3 = generateToken(f);
  assert.deepEqual(tokenHeader({ DEVHUB_TOKEN_FILE: f }), { 'X-Devhub-Token': t3 });
});

test('tokenAuth：標頭或 cookie 正確才通過，長度不同與空值都拒絕', () => {
  const t = 'a'.repeat(64);
  assert.equal(tokenAuth({ 'x-devhub-token': t }, t), 'header');
  assert.equal(tokenAuth({ cookie: `x=1; devhub_token=${t}; y=2` }, t), 'cookie');
  for (const h of [{}, { 'x-devhub-token': 'b'.repeat(64) }, { 'x-devhub-token': 'a' }, { 'x-devhub-token': '' }, { cookie: 'devhub_token=' }, { cookie: `other=${t}` }]) assert.equal(tokenAuth(h, t), null, JSON.stringify(h));
  assert.equal(cookieValue('a=1; b=2', 'b'), '2');
});

test('authCookie：HttpOnly＋SameSite=Strict；經代理加 Secure 並限 /devhub 路徑', () => {
  const t = 'c'.repeat(64);
  assert.match(authCookie(t, { viaProxy: false }), /; HttpOnly; SameSite=Strict; Path=\/; /);
  assert.ok(!authCookie(t, { viaProxy: false }).includes('Secure'));
  assert.match(authCookie(t, { viaProxy: true }), /Path=\/devhub; .*Secure$/);
  assert.equal(stripTokenParam('/devhub/?token=x&a=1'), '/devhub/?a=1');
  assert.equal(stripTokenParam('/?token=x'), '/');
});

test('遮蔽：maskServiceConf 遮 env／environment／build.args，不改原物件；isMaskedValue 認得 *** 與網址內的 :***@', () => {
  const c = { cmd: 'x', env: { API_TOKEN: 'abc', PORT: '1', DB: 'pg://u:pw@h/d' }, environment: { PASSWORD: 'p' }, build: { context: '.', args: { NPM_TOKEN: 't', A: 'b' } } };
  const m = maskServiceConf(c);
  assert.deepEqual(m.env, { API_TOKEN: '***', PORT: '1', DB: 'pg://u:***@h/d' });
  assert.deepEqual(m.environment, { PASSWORD: '***' });
  assert.deepEqual(m.build.args, { NPM_TOKEN: '***', A: 'b' });
  assert.equal(c.env.API_TOKEN, 'abc');
  assert.equal(maskServiceConf({ build: '.' }).build, '.');
  assert.equal(maskServiceConf(undefined), undefined);
  assert.deepEqual([isMaskedValue('***'), isMaskedValue('pg://u:***@h'), isMaskedValue('real'), isMaskedValue(5)], [true, true, false, false]);
});

test('validateService：拒絕值為 *** 的 env／environment／build.args，並說明用 reveal', () => {
  const base = { key: 'api', cmd: 'x', path: '/api', port: 3001, cwd: '' };
  assert.throws(() => validateService({}, { ...base, env: { TOKEN: '***' } }, { isNew: true }), /env\.TOKEN.*--reveal/);
  assert.throws(() => validateService({}, { ...base, env: { DB: 'pg://u:***@h' } }, { isNew: true }), /env\.DB/);
  assert.throws(() => validateService({}, { key: 'c', kind: 'container', container: 'c', image: 'i', environment: { P: '***' } }, { isNew: true }), /environment\.P/);
  assert.throws(() => validateService({}, { key: 'c', kind: 'container', container: 'c', build: { context: '/x', args: { A: '***' } } }, { isNew: true }), /build\.args\.A/);
  assert.equal(validateService({}, { ...base, env: { TOKEN: 'real' } }, { isNew: true }).env.TOKEN, 'real');
});

// ---------- 整合：token ----------
const raw = (port, method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? '' : JSON.stringify(body);
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, 'X-Devhub': '1', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }), ...headers } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b, json: (() => { try { return JSON.parse(b); } catch { return null; } })() })); });
  r.on('error', reject); r.end(data);
});

function start(dir, cfg, extraEnv = {}, stdio = 'ignore') {
  fs.writeFileSync(path.join(dir, 'services.json'), JSON.stringify(cfg));
  const env = { ...process.env, HOME: dir, DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(dir, 'services.json'), DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_TOKEN_FILE: path.join(dir, 'admin.token'), ORCA_CLI_COMMAND: 'false', ...extraEnv };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: ['ignore', stdio, 'ignore'] });
  return { child, env };
}
/**
 * 啟動 devhub 並等到「自己」開始監聽。freePort 放掉 port 到 devhub 真正 listen 之間（啟動要約 1 秒）可能被其他測試檔的程序占走：
 * 那時 devhub 會因 EADDRINUSE 結束，請求卻被占用者回應（例如 200），斷言就會誤判。這裡以 devhub 自己印出的監聽訊息為準，
 * 提早結束就換 port 重試。
 */
async function startUp(dir, cfg, extraEnv = {}) {
  for (let attempt = 1; ; attempt++) {
    const port = await freePort();
    const { child, env } = start(dir, cfg, { ...extraEnv, DEVHUB_PORT: String(port) }, 'pipe');
    let out = '', exited = false;
    child.stdout.on('data', (d) => { out += d; });
    child.once('exit', () => { exited = true; });
    const up = await waitFor(() => (out.includes(`http://127.0.0.1:${port}`) ? 'up' : exited ? 'exit' : undefined), { interval: 20, what: `devhub 監聽 port ${port}` });
    if (up === 'up') return { child, env, port };
    if (attempt >= 5) throw new Error(`devhub 連續 ${attempt} 次啟動後立刻結束（port 被占用？）：${out}`);
  }
}
const cli = (env, args) => new Promise((resolve) => { const c = spawn(process.execPath, [BIN, ...args], { env }); let out = '', err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => resolve({ code, out, err, json: (() => { try { return JSON.parse(out); } catch { return null; } })() })); });

test('requireToken：沒帶 token 一律 401 並說明怎麼取得；標頭、?token= 換 cookie 都能通過；regenerate 讓舊的失效；off 恢復開放', async (t) => {
  const dir = tmpDir();
  const { child, env, port } = await startUp(dir, { server: { requireToken: true }, services: {} });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // 剛 kill 的程序可能還在寫 state
  const cenv = { ...env, DEVHUB_URL: `http://127.0.0.1:${port}` };
  await raw(port, 'GET', '/api/server'); // token 檔在第一個請求時才產生
  const token = readToken(path.join(dir, 'admin.token'));
  assert.match(token, /^[0-9a-f]{64}$/, '啟用時自動產生 token 檔');

  const no = await raw(port, 'GET', '/api/state');
  assert.equal(no.status, 401);
  assert.equal(no.json.tokenRequired, true);
  assert.match(no.json.error, /X-Devhub-Token/);
  assert.match(no.json.error, /devhub server token url/);
  assert.ok(!no.body.includes(token));
  assert.equal((await raw(port, 'POST', '/api/server/autostart', { body: { enabled: true } })).status, 401);
  assert.equal((await raw(port, 'POST', '/api/server/restart', { body: {} })).status, 401, '重啟 API 與其他管理 API 一樣受 token 保護');
  assert.equal((await raw(port, 'GET', '/api/state', { headers: { 'x-devhub-token': 'f'.repeat(64) } })).status, 401);
  // 沒帶 token 的 /api/server 只回最小資訊，讓 devhub server status／start 辨認得出這是 devhub
  const srv = await raw(port, 'GET', '/api/server');
  assert.deepEqual([srv.status, srv.json.devhub, srv.json.tokenRequired, srv.json.pid, srv.json.root], [200, true, true, undefined, undefined]);
  // 瀏覽器開頁面：說明頁
  const page = await raw(port, 'GET', '/', { headers: { accept: 'text/html' } });
  assert.equal(page.status, 401);
  assert.match(page.body, /server token url/);

  assert.equal((await raw(port, 'GET', '/api/state', { headers: { 'x-devhub-token': token } })).status, 200);
  assert.equal((await raw(port, 'POST', '/api/server/autostart', { headers: { 'x-devhub-token': token }, body: { enabled: false } })).status, 200);
  // 不是由 devhub server 指令啟動的實例（沒有對應的 server.json）：拒絕，不會起任何重啟程序
  const rs = await raw(port, 'POST', '/api/server/restart', { headers: { 'x-devhub-token': token }, body: {} });
  assert.deepEqual([rs.status, /不是由 devhub server 指令啟動/.test(rs.json.error)], [409, true]);

  // ?token= 換 cookie：錯的 401；對的 302、HttpOnly、SameSite=Strict、網址不留 token
  assert.equal((await raw(port, 'GET', `/?token=${'0'.repeat(64)}`)).status, 401);
  const login = await raw(port, 'GET', `/?token=${token}&x=1`);
  assert.equal(login.status, 302);
  assert.equal(login.headers.location, '/?x=1');
  const cookie = login.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\//);
  const cv = cookie.split(';')[0];
  assert.equal((await raw(port, 'GET', '/', { headers: { cookie: cv, accept: 'text/html' } })).status, 200);
  assert.equal((await raw(port, 'GET', '/api/state', { headers: { cookie: cv } })).status, 200);
  assert.equal((await raw(port, 'POST', '/api/server/autostart', { headers: { cookie: cv }, body: { enabled: false } })).status, 200);
  // ?token= 只對 GET 有效（POST 不能用網址帶 token）
  assert.equal((await raw(port, 'POST', `/api/server/autostart?token=${token}`, { body: { enabled: false } })).status, 401);

  // CLI 自動讀 token 檔；沒有檔案（也沒有 DEVHUB_TOKEN_FILE 指到的檔）時錯誤訊息說明怎麼取得
  assert.equal((await cli(cenv, ['status', '--json'])).code, 0);
  const miss = await cli({ ...cenv, DEVHUB_TOKEN_FILE: path.join(dir, 'nope') }, ['status', '--json']);
  assert.notEqual(miss.code, 0);
  assert.match(miss.json.error, /server token url/);
  assert.equal((await cli(cenv, ['server', 'status', '--json'])).json.running, true);

  // regenerate：舊 token 與 cookie 立即失效，CLI 讀新檔
  const re = await cli(cenv, ['server', 'token', 'regenerate', '--json']);
  assert.equal(re.json.regenerated, true);
  assert.ok(!re.out.includes(readToken(path.join(dir, 'admin.token'))), '輸出不印 token 值');
  assert.equal((await raw(port, 'GET', '/api/state', { headers: { 'x-devhub-token': token } })).status, 401);
  assert.equal((await raw(port, 'GET', '/api/state', { headers: { cookie: cv } })).status, 401);
  assert.equal((await cli(cenv, ['status', '--json'])).code, 0);
  const url = (await cli(cenv, ['server', 'token', 'url', '--json'])).json.url;
  assert.equal(url, `http://127.0.0.1:${port}/?token=${readToken(path.join(dir, 'admin.token'))}`);

  // off：設定與 token 檔都清掉，立即開放
  assert.equal((await cli(cenv, ['server', 'token', 'off', '--json'])).json.requireToken, false);
  assert.equal(fs.existsSync(path.join(dir, 'admin.token')), false);
  assert.equal((await raw(port, 'GET', '/api/state')).status, 200);
  // on：再啟用
  assert.equal((await cli(cenv, ['server', 'token', 'on', '--json'])).json.requireToken, true);
  assert.equal((await raw(port, 'GET', '/api/state')).status, 401);
  assert.equal((await cli(cenv, ['server', 'token', '--json'])).json.requireToken, true);
});

test('預設（沒設 requireToken）：不要求 token，行為與過去相同；即使帶了錯的 token 標頭也不影響', async (t) => {
  const dir = tmpDir();
  const { child, port } = await startUp(dir, { services: {} });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // 剛 kill 的程序可能還在寫 state
  assert.equal((await raw(port, 'GET', '/api/state')).status, 200);
  assert.equal((await raw(port, 'GET', '/api/state', { headers: { 'x-devhub-token': 'bad' } })).status, 200);
  assert.equal(fs.existsSync(path.join(dir, 'admin.token')), false, '沒啟用就不產生 token 檔');
  assert.equal((await raw(port, 'GET', '/api/server')).json.requireToken, false);
});

test('設定檔壞掉但 token 檔還在：仍要求 token（不因為設定壞掉而放行）', async (t) => {
  const dir = tmpDir();
  const { child, port } = await startUp(dir, { server: { requireToken: true }, services: {} });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // 剛 kill 的程序可能還在寫 state
  assert.equal((await raw(port, 'GET', '/api/server')).status, 200, '自己的伺服器（沒有 token 也回最小資訊）');
  fs.writeFileSync(path.join(dir, 'services.json'), '{ broken');
  assert.equal((await raw(port, 'GET', '/api/state')).status, 401);
});

// ---------- 整合：state 的 env 遮蔽 ----------
test('state 預設遮蔽 env／environment／build.args；reveal=1 與 service show --reveal 才有原值；存回 *** 被拒；--set 更新不會洗掉原值', async (t) => {
  const dir = tmpDir();
  const cfg = { services: {
    api: { path: '/api', port: await freePort(), cwd: '.', cmd: 'true', env: { API_TOKEN: 'sekret', DB: 'postgres://app:pw@h/d', PORT: '3000' } },
    db: { kind: 'container', container: 'db1', image: 'pg', environment: { POSTGRES_PASSWORD: 'dbpw', MODE: 'dev' } },
  } };
  const { child, env, port } = await startUp(dir, cfg);
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // 剛 kill 的程序可能還在寫 state
  const cenv = { ...env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONTAINER_ENGINE: 'docker' };
  await waitFor(() => raw(port, 'GET', '/api/state'), { what: 'devhub 啟動' });
  const conf = (j, k) => j.services.find((s) => s.key === k).conf;
  const masked = (await raw(port, 'GET', '/api/state')).json;
  assert.deepEqual(conf(masked, 'api').env, { API_TOKEN: '***', DB: 'postgres://app:***@h/d', PORT: '3000' });
  assert.deepEqual(conf(masked, 'db').environment, { POSTGRES_PASSWORD: '***', MODE: 'dev' });
  assert.ok(!JSON.stringify(masked).includes('sekret') && !JSON.stringify(masked).includes('dbpw'));
  const revealed = (await raw(port, 'GET', '/api/state?reveal=1')).json;
  assert.equal(conf(revealed, 'api').env.API_TOKEN, 'sekret');
  assert.equal(conf(revealed, 'db').environment.POSTGRES_PASSWORD, 'dbpw');
  assert.equal((await raw(port, 'GET', '/api/state')).json.services.find((s) => s.key === 'api').conf.env.API_TOKEN, '***', 'reveal 不會污染快取');

  const show = await cli(cenv, ['service', 'show', 'api', '--json']);
  assert.equal(show.json.conf.env.API_TOKEN, '***');
  assert.equal(show.json.revealed, false);
  assert.ok(!show.out.includes('sekret'));
  const shown = await cli(cenv, ['service', 'show', 'api', '--reveal', '--json']);
  assert.equal(shown.json.conf.env.API_TOKEN, 'sekret');
  assert.equal(shown.json.revealed, true);

  // 把遮蔽值存回：拒絕並說明
  const put = await raw(port, 'PUT', '/api/services/api', { body: { ...conf(masked, 'api'), key: 'api' } });
  assert.equal(put.status, 400);
  assert.match(put.json.error, /env\.API_TOKEN.*--reveal/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'services.json'), 'utf8')).services.api.env.API_TOKEN, 'sekret');
  // CLI：--file 存遮蔽版同樣被拒；只用 --set 則以原值為底，秘密不變
  const f = path.join(dir, 'masked.json'); fs.writeFileSync(f, JSON.stringify({ ...conf(masked, 'api'), key: 'api' }));
  const bad = await cli(cenv, ['service', 'update', 'api', '--file', f, '--json']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.json.error, /--reveal/);
  const ok = await cli(cenv, ['service', 'update', 'api', '--set', 'label=Api', '--json']);
  assert.equal(ok.code, 0, ok.out);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'services.json'), 'utf8')).services.api;
  assert.deepEqual([saved.label, saved.env.API_TOKEN, saved.env.DB], ['Api', 'sekret', 'postgres://app:pw@h/d']);
});

// ---------- 整合：adminViaProxy ----------
const httpsGet = (url, opts) => new Promise((resolve, reject) => https.get(url, { timeout: 5000, ...opts }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }).on('error', reject));

test('adminViaProxy：預設可由代理網域開管理介面；設 false 回 404（127.0.0.1 不受影響）；經代理的 token cookie 為 Secure 且限 /devhub', async (t) => {
  const dir = tmpDir(), [api, hs, hp] = [await freePort(), await freePort(), await freePort()];
  const { child } = start(dir, { proxy: { host: 'dev.localhost', certDir: path.join(dir, 'certs') }, tls: { mode: 'local-ca' }, services: {} }, { DEVHUB_PROXY: 'on', DEVHUB_PORT: String(api), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); // 剛 kill 的程序可能還在寫 state
  const ca = await waitFor(async () => { const r = (await raw(api, 'GET', '/api/ca')).json; return r?.exists && r; }, { what: '本機 CA' });
  const rootPem = fs.readFileSync(ca.file, 'utf8');
  const viaProxy = (p, headers = {}) => httpsGet(`https://127.0.0.1:${hs}${p}`, { ca: rootPem, servername: 'dev.localhost', headers: { host: 'dev.localhost', 'X-Devhub': '1', ...headers } });
  assert.equal((await waitFor(() => viaProxy('/devhub/api/server'), { what: 'HTTPS 可用' })).status, 200);

  const cfgFile = path.join(dir, 'services.json');
  const set = (patch) => fs.writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')), ...patch }));
  set({ server: { adminViaProxy: false } });
  for (const p of ['/devhub/', '/devhub', '/devhub/api/state']) assert.equal((await viaProxy(p)).status, 404, p);
  assert.equal((await raw(api, 'GET', '/api/state')).status, 200, '127.0.0.1 照常');
  assert.equal((await raw(api, 'GET', '/api/tls')).json.adminViaProxy, false);

  // 介面開關（API）：寫入設定、立即生效
  assert.equal((await raw(api, 'POST', '/api/server/settings', { body: { adminViaProxy: 'no' } })).status, 400);
  assert.equal((await raw(api, 'POST', '/api/server/settings', { body: { adminViaProxy: true } })).status, 200);
  assert.equal((await viaProxy('/devhub/api/server')).status, 200);

  // 啟用 token 後經代理登入：Secure、Path=/devhub、轉址留在 /devhub/
  set({ server: { requireToken: true } });
  const token = ensureToken(path.join(dir, 'admin.token'));
  assert.equal((await viaProxy('/devhub/api/state')).status, 401);
  const login = await viaProxy(`/devhub/?token=${token}`);
  assert.equal(login.status, 302);
  assert.equal(login.headers.location, '/devhub/');
  assert.match(login.headers['set-cookie'][0], /HttpOnly; SameSite=Strict; Path=\/devhub; .*Secure/);
  assert.equal((await viaProxy('/devhub/api/state', { cookie: login.headers['set-cookie'][0].split(';')[0] })).status, 200);
});
