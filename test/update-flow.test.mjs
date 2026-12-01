// 更新免重啟的端到端驗證（真實 devhub.mjs，從模擬的 plugin 版本目錄啟動）：
// (a) 只改介面 → 不重啟，頁面偵測後重新整理即生效；(b) 核心有變 → 提示需重啟，重啟後受管程序 pid 不變、服務持續可連，並自動轉換舊格式；
// (c) 舊／新 CLI 與伺服器互相的行為；較新格式的設定檔拒絕啟動。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer, stopServer, serverPaths, inspect } from '../src/shared/serverctl.mjs';
import { createClient } from '../src/cli/cli.mjs';
import { waitFor } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tmp, cache, port, svcPort, env, paths, WT;
const get = (p, headers = {}) => new Promise((resolve, reject) => {
  const r = http.get({ hostname: '127.0.0.1', port, path: p, headers: { 'X-Devhub': '1', ...headers } }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* 頁面 */ } resolve({ status: res.statusCode, body: b, json }); }); });
  r.on('error', reject);
});
const post = (p, body = {}) => new Promise((resolve, reject) => {
  const d = JSON.stringify(body);
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method: 'POST', headers: { 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', 'X-Devhub-Session': 's', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: b ? JSON.parse(b) : {} })); });
  r.on('error', reject); r.end(d);
});
const canConnect = (p) => new Promise((resolve) => { const s = net.connect(p, '127.0.0.1'); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
const installStub = async (d) => { fs.mkdirSync(path.join(d, 'node_modules'), { recursive: true }); }; // 不跑 npm：測試用的假複本沒有相依也能啟動（憑證相關才用得到 acme-client）

/** 模擬 plugin 版本目錄（Claude Code 快取以版本號分資料夾）：複製執行需要的檔案，可指定版本、核心版本與介面標記。 */
function makePlugin(name, { version, core, ui }) {
  const d = path.join(cache, name);
  fs.mkdirSync(path.join(d, '.claude-plugin'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'devhub.mjs'), path.join(d, 'devhub.mjs'));
  fs.cpSync(path.join(ROOT, 'src'), path.join(d, 'src'), { recursive: true }); fs.cpSync(path.join(ROOT, 'config'), path.join(d, 'config'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package-lock.json'), path.join(d, 'package-lock.json'));
  fs.appendFileSync(path.join(d, 'src', 'ui', 'index.html'), `\n<!-- ${ui} -->\n`);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  pkg.version = version; pkg.devhub = { ...pkg.devhub, coreVersion: core };
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify(pkg));
  fs.writeFileSync(path.join(d, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'devhub', version, homepage: 'file:///nonexistent/devhub' }));
  fs.appendFileSync(path.join(d, 'src', 'server', 'migrate.mjs'), `\n// core ${core}\n`); // 核心檔案內容也要不同，雜湊才會不同
  return d;
}

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-flow-')));
  cache = path.join(tmp, 'plugin-cache'); fs.mkdirSync(cache);
  port = await freePort(); svcPort = await freePort();
  WT = path.join(tmp, 'repo'); fs.mkdirSync(WT);
  let orca = path.join(tmp, 'fake-orca');
  const data = { repos: [{ id: 'r', displayName: 'repo' }], worktrees: [{ repoId: 'r', path: WT, branch: 'refs/heads/main', isMainWorktree: true }] };
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`);
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONFIG: path.join(tmp, 'cfg', 'services.json'), DEVHUB_PROXY: 'off', ORCA_CLI_COMMAND: orca, DEVHUB_ACTOR: 'tester' };
  delete env.DEVHUB_STATE_DIR; delete env.DEVHUB_NO_UPDATE_CHECK;
  paths = serverPaths(env);
  fs.mkdirSync(paths.dir, { recursive: true });
  // 0.3.x 時代的設定：沒有 schemaVersion，用舊欄位 rewriteHeaders
  fs.writeFileSync(paths.config, JSON.stringify({ services: { svc: { path: '/svc', port: svcPort, repo: 'repo', cwd: '.', cmd: `node ${FAKE} slow ${svcPort} 0`, rewriteHeaders: { 'X-Frame-Options': [{ from: 'DENY', to: 'SAMEORIGIN' }] } } } }, null, 2));
});

after(async () => {
  try { await stopServer({ port, paths }); } catch { /* 已停止 */ }
  try { const s = (await get('/api/state')).json; void s; } catch { /* server 已停 */ }
  for (const pid of [pidOfSvc]) if (pid) try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* 已結束 */ } }
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); // Windows 上剛結束的程序可能還短暫占著 cwd
});

let pidOfSvc = null, pageHash = null, serverPid = null;
const svcState = async () => (await get('/api/state?refresh=1')).json?.services?.find((s) => s.key === 'svc');

test('舊格式設定：伺服器啟動時備份並自動轉換，服務可以啟動', async () => {
  const a = makePlugin('9.0.0', { version: '9.0.0', core: 5, ui: 'UI-A' });
  const r = await startServer({ port, paths, root: a, env, install: installStub });
  serverPid = r.pid;
  const cfg = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
  assert.equal(cfg.schemaVersion, 5);
  assert.ok(!('rewriteHeaders' in cfg.services.svc));
  assert.deepEqual(cfg.services.svc.responseHeaders, { 'X-Frame-Options': [{ from: 'DENY', to: 'SAMEORIGIN' }] });
  const baks = fs.readdirSync(paths.dir).filter((n) => n.startsWith('services.json.bak-'));
  assert.equal(baks.length, 1);
  assert.ok('rewriteHeaders' in JSON.parse(fs.readFileSync(path.join(paths.dir, baks[0]), 'utf8')).services.svc, '備份是轉換前的原樣');
  await waitFor(async () => (await get('/api/state')).json?.worktrees && Object.keys((await get('/api/state')).json.worktrees).length, { what: 'worktree 清單' });
  assert.equal((await post('/api/services/svc/start', { worktree: WT })).status, 200);
  const s = await waitFor(async () => { const x = await svcState(); return x?.pid && x.status === 'running' ? x : null; }, { what: 'svc 執行中' });
  pidOfSvc = s.pid;
  assert.equal(await canConnect(svcPort), true);
  const page = (await get('/')).body;
  assert.match(page, /UI-A/);
  pageHash = /name="devhub-assets" content="([0-9a-f]{8})"/.exec(page)?.[1];
  assert.ok(pageHash, '頁面帶有介面雜湊');
  assert.equal((await get('/api/state')).json.assets, pageHash);
  const info = (await get('/api/server')).json;
  assert.deepEqual([info.coreVersion, info.apiVersion, info.configSchema, info.stateSchema], [5, 1, 5, 2]);
});

test('(a) 只改介面：不重啟，頁面偵測到雜湊變化，重新整理後是新介面；不提示重啟', async () => {
  const before = (await get('/api/server')).json;
  makePlugin('9.0.1', { version: '9.0.1', core: 5, ui: 'UI-B' }); // 與 9.0.0 同核心（只有 index.html 不同；migrate.mjs 的核心附註也相同）
  fs.writeFileSync(path.join(cache, '9.0.1', 'src', 'server', 'migrate.mjs'), fs.readFileSync(path.join(cache, '9.0.0', 'src', 'server', 'migrate.mjs')));
  await waitFor(async () => /UI-B/.test((await get('/')).body), { timeout: 15_000, what: '新介面生效（資產來源每 3 秒重掃）' });
  const stateAssets = (await get('/api/state')).json.assets;
  assert.notEqual(stateAssets, pageHash, '舊頁面比對到不同雜湊 → 提示重新整理');
  assert.equal(/name="devhub-assets" content="([0-9a-f]{8})"/.exec((await get('/')).body)[1], stateAssets, '重新整理後的頁面帶新雜湊');
  const after = (await get('/api/server')).json;
  assert.deepEqual([after.pid, after.startedAt, after.version, after.assetVersion], [before.pid, before.startedAt, '9.0.0', '9.0.1'], '伺服器沒有重啟');
  const upd = (await get('/api/update')).json;
  assert.deepEqual([upd.restartNeeded, upd.updateAvailable, upd.ui], [false, false, '9.0.1']);
  assert.equal((await svcState()).pid, pidOfSvc);
});

test('(b) 核心有變：提示需重啟、介面不換；重啟後受管程序 pid 不變、服務持續可連', async () => {
  makePlugin('9.0.2', { version: '9.0.2', core: 6, ui: 'UI-C' });
  await waitFor(async () => (await get('/api/update')).json.restartNeeded, { timeout: 15_000, what: '偵測到核心不同的新版' });
  const upd = (await get('/api/update')).json;
  assert.deepEqual([upd.installed, upd.ui], ['9.0.2', '9.0.1']);
  assert.match((await get('/')).body, /UI-B/, '核心不同：介面維持舊版，不會新介面配舊 API');

  let failures = 0, probes = 0, run = true;
  const poll = (async () => { while (run) { probes++; if (!(await canConnect(svcPort))) failures++; await sleep(30); } })();
  const c = path.join(cache, '9.0.2');
  const stopped = await stopServer({ port, paths });
  assert.equal(stopped.stopped, true);
  const restarted = await startServer({ port, paths, root: c, env, install: installStub });
  run = false; await poll;
  assert.notEqual(restarted.pid, serverPid, '伺服器換了新程序');
  assert.equal(failures, 0, `重啟期間服務沒有中斷（探測 ${probes} 次）`);
  const s = await svcState();
  assert.deepEqual([s.pid, s.status], [pidOfSvc, 'running'], '受管程序 pid 不變，伺服器接管而不是重啟它');
  const info = (await get('/api/server')).json;
  assert.deepEqual([info.version, info.coreVersion], ['9.0.2', 6]);
  assert.match((await get('/')).body, /UI-C/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(paths.state, 'state.json'), 'utf8')).procs.svc.pid, pidOfSvc);
  assert.equal((await get('/api/update')).json.restartNeeded, false);
});

test('(c) 舊 CLI → 新伺服器：沒有協定標頭的請求照常運作；新 CLI → 舊伺服器：清楚說明要重啟', async () => {
  assert.equal((await get('/api/state', { 'X-Devhub-Actor': 'agent:old-cli' })).status, 200);
  assert.equal((await get('/api/state', { 'X-Devhub-Actor': 'agent:new-cli', 'X-Devhub-Api': '1' })).status, 200);
  // 舊伺服器：沒有新 API 的路由，回 404 找不到 API
  const old = http.createServer((req, res) => { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '找不到 API' })); });
  await new Promise((r) => old.listen(0, '127.0.0.1', r));
  const client = createClient({ url: `http://127.0.0.1:${old.address().port}`, actor: 'agent:x', env });
  await assert.rejects(client.request('GET', '/api/some-new-endpoint'), (e) => /版本較舊，不支援這個操作.*devhub server restart.*服務不受影響/.test(e.message));
  old.close();
  const st = await inspect({ port, file: paths.file, runtimeDir: paths.runtime, roots: [ROOT] });
  assert.deepEqual([st.coreVersion, st.apiVersion, st.configSchema, st.stateSchema], [6, 1, 5, 2], '新 CLI 讀得到伺服器的核心與協定版本');
});

test('比伺服器支援的更新的設定檔：拒絕啟動、說明原因、檔案原封不動', async () => {
  await stopServer({ port, paths });
  const text = JSON.stringify({ schemaVersion: 99, services: {} });
  fs.writeFileSync(paths.config, text);
  await assert.rejects(startServer({ port, paths, root: path.join(cache, '9.0.2'), env, install: installStub, timeoutMs: 8000 }), (e) => /schemaVersion 99 比這版 devhub 支援的 5 新/.test(e.message));
  assert.equal(fs.readFileSync(paths.config, 'utf8'), text);
  assert.equal(fs.readdirSync(paths.dir).filter((n) => n.startsWith('services.json.bak-')).length, 1, '沒有為較新格式多做備份');
});
