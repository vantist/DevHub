// worktree 初始化整合測試：對真實 devhub.mjs 跑（替代 port、暫存設定、假 orca、真的 git repo 與 worktree）。
// 啟動接線（第一次在 worktree 啟動才做、主 checkout 不做、prestart 之前）、API／CLI／MCP 的 show／suggest／set／apply。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';
import { buildCall } from '../src/cli/mcp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
const w = (root, rel, text = 'x') => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const canLink = (() => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wti-can-')); try { fs.symlinkSync(d, path.join(d, 'l'), process.platform === 'win32' ? 'junction' : 'dir'); return true; } catch { return false; } finally { fs.rmSync(d, { recursive: true, force: true }); } })();

let tmp, devhub, port, MAIN, WT, env, cfgFile, svcPort;
const req = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', 'X-Devhub-Session': 's1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: b ? JSON.parse(b) : null })); });
  r.on('error', reject); r.end(data);
});
const state = async () => (await req('GET', '/api/state?refresh=1')).json;
const cli = (args, input) => new Promise((resolve) => { const c = spawn(process.execPath, [BIN, ...args], { env, cwd: tmp }); let o = '', e = ''; c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { e += d; }); c.on('close', (code) => resolve({ code, out: o, err: e })); if (input !== undefined) c.stdin.end(input); else c.stdin.end(); });
const logOf = async (k) => (await req('GET', `/api/logs/${k}/text?tail=200`)).json.lines.join('\n');
const setCfg = (mut) => { const j = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); mut(j); fs.writeFileSync(cfgFile, JSON.stringify(j)); };
const startApp = (wt) => req('POST', '/api/services/app/start', { worktree: wt });
const stopApp = async () => { await req('POST', '/api/services/app/stop', {}); await waitFor(async () => !(await state()).services.find((s) => s.key === 'app').pid, { what: 'app 停止' }); };

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-wti-int-')));
  port = await freePort(); svcPort = await freePort();
  MAIN = path.join(tmp, 'repo'); WT = path.join(tmp, 'repo-feat');
  fs.mkdirSync(MAIN); sh(MAIN, 'init', '-q', '-b', 'main'); sh(MAIN, 'config', 'user.email', 't@example.com'); sh(MAIN, 'config', 'user.name', 't');
  w(MAIN, '.gitignore', '.env*\nnode_modules/\n'); w(MAIN, 'package.json', '{"name":"a"}'); w(MAIN, 'package-lock.json', 'lock-A');
  sh(MAIN, 'add', '-A'); sh(MAIN, 'commit', '-q', '-m', 'init');
  w(MAIN, '.env', 'SECRET=hunter2'); w(MAIN, '.env.local', 'L=1'); w(MAIN, 'node_modules/pkg/index.js', 'i');
  sh(MAIN, 'worktree', 'add', '-q', '-b', 'feat', WT);
  w(tmp, 'fakeinstall.mjs', "import fs from 'node:fs'; if (process.env.FAKE_FAIL) process.exit(3); fs.mkdirSync('node_modules/installed', { recursive: true });\n");
  cfgFile = path.join(tmp, 'services.json');
  fs.writeFileSync(cfgFile, JSON.stringify({
    services: { app: { path: '/app', port: svcPort, repo: 'repo', cwd: '.', cmd: `node ${FAKE} slow ${svcPort} 0` } },
    worktreeInit: { repo: { copy: ['.env*'], deps: [{ path: '', mode: 'auto', cmd: `node "${path.join(tmp, 'fakeinstall.mjs')}"` }] } },
  }));
  const data = { repos: [{ id: 'r', displayName: 'repo' }], worktrees: [{ repoId: 'r', path: MAIN, branch: 'refs/heads/main', isMainWorktree: true }, { repoId: 'r', path: WT, branch: 'refs/heads/feat', isMainWorktree: false }] };
  const orca = writeFakeBin(path.join(tmp, 'fake-orca'), `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`);
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_SESSION: 's1', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: cfgFile, DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(async () => hasWorktrees(await state()), { what: 'devhub 啟動並取得 worktree 清單' });
});

after(async () => {
  try { const st = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8')); for (const p of Object.values(st.procs || {})) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ } } } catch { /* 沒有狀態檔 */ }
  devhub?.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

test('在主 checkout 啟動：不做任何初始化（沒有紀錄、不連結）', async () => {
  assert.equal((await startApp(MAIN)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.ok(!(await logOf('app')).includes('worktree 初始化'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8')).worktreeInit?.[MAIN], undefined);
  await stopApp();
});

test('第一次在 worktree 啟動：複製被忽略的設定檔、node_modules 連結到主 checkout；Log 只記路徑；之後再啟動冪等', { skip: !canLink && '需要建立目錄連結的權限' }, async () => {
  assert.equal((await startApp(WT)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.equal(fs.readFileSync(path.join(WT, '.env'), 'utf8'), 'SECRET=hunter2');
  assert.equal(fs.readFileSync(path.join(WT, '.env.local'), 'utf8'), 'L=1');
  assert.ok(fs.lstatSync(path.join(WT, 'node_modules')).isSymbolicLink());
  assert.equal(fs.realpathSync(path.join(WT, 'node_modules')), fs.realpathSync(path.join(MAIN, 'node_modules')));
  const log = await logOf('app');
  assert.match(log, /worktree 初始化：複製 \.env\n/); assert.match(log, /node_modules → 主 checkout（lockfile 相同）/);
  assert.ok(!log.includes('hunter2'), 'Log 不含檔案內容');
  assert.ok(log.indexOf('worktree 初始化') < (log.indexOf('prestart') < 0 ? Infinity : log.indexOf('prestart')));
  const rec = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8')).worktreeInit[WT];
  assert.equal(rec.copy.copied, 2); assert.equal(rec.deps['.'].kind, 'linked');
  await stopApp();
  fs.writeFileSync(path.join(WT, '.env'), 'edited');
  assert.equal((await startApp(WT)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 再次執行' });
  assert.equal(fs.readFileSync(path.join(WT, '.env'), 'utf8'), 'edited', '不覆蓋');
  assert.ok(!(await logOf('app')).includes('複製'), '第二次不再複製');
  await stopApp();
});

test('切換分支（lockfile 與主 checkout 不同）：先移除連結再安裝，主 checkout 的 node_modules 不被動到；改回相同又轉回連結', { skip: !canLink && '需要建立目錄連結的權限' }, async () => {
  w(WT, 'package-lock.json', 'lock-B');
  assert.equal((await startApp(WT)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.equal(fs.lstatSync(path.join(WT, 'node_modules')).isSymbolicLink(), false);
  assert.ok(fs.existsSync(path.join(WT, 'node_modules/installed')));
  assert.deepEqual(fs.readdirSync(path.join(MAIN, 'node_modules')), ['pkg'], '主 checkout 不被動到');
  assert.match(await logOf('app'), /lockfile 與主 checkout 不同，移除 node_modules 連結後安裝/);
  await stopApp();
  w(WT, 'package-lock.json', 'lock-A');
  assert.equal((await startApp(WT)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.ok(fs.lstatSync(path.join(WT, 'node_modules')).isSymbolicLink());
  await stopApp();
});

test('安裝失敗：服務不啟動（500、prestartFailed），Log 說明；修好後再啟動即重試', async () => {
  fs.rmSync(path.join(WT, 'node_modules'), { recursive: true, force: true }); // 連結或目錄都清掉
  w(WT, 'package-lock.json', 'lock-C');
  // 不同 lockfile → 需要安裝；FAKE_FAIL 讓假安裝 exit 3（以環境變數傳給服務的子程序：寫進服務 env）
  setCfg((j) => { j.services.app.env = { FAKE_FAIL: '1' }; });
  const r = await startApp(WT);
  assert.equal(r.status, 500, JSON.stringify(r.json));
  assert.equal(r.json.prestartFailed, true);
  assert.match(r.json.error, /app 未啟動：worktree 初始化失敗：.*exit 3/);
  assert.equal((await state()).services.find((s) => s.key === 'app').status, 'stopped');
  assert.match(await logOf('app'), /worktree 初始化失敗/);
  setCfg((j) => { delete j.services.app.env; });
  assert.equal((await startApp(WT)).status, 200);
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.ok(fs.existsSync(path.join(WT, 'node_modules/installed')));
  await stopApp();
});

test('API：show（設定、主 checkout、各 worktree 紀錄）、suggest（只列路徑）；驗證錯誤與未知專案', async () => {
  const s = (await req('GET', '/api/worktree-init')).json.repos[0];
  assert.equal(s.repo, 'repo'); assert.equal(s.main, MAIN); assert.equal(s.configured, true);
  assert.deepEqual(s.config.copy, ['.env*']);
  const wt = s.worktrees.find((x) => x.path === WT);
  assert.ok(wt.init && wt.init.copied === 2, JSON.stringify(wt));
  assert.equal(s.worktrees.find((x) => x.isMain).init, null);
  const g = (await req('GET', '/api/worktree-init?suggest=1&repo=repo')).json.repos[0];
  assert.deepEqual(g.suggest.services[0].copy.map((c) => c.path), ['.env', '.env.local']);
  assert.deepEqual(g.suggest.proposal, {}, '只有一個服務：專案層沒有建議');
  assert.deepEqual(g.suggest.serviceProposals, { app: { copy: ['/.env', '/.env.local'], deps: 'auto' } }, '建議寫進服務層');
  assert.ok(!JSON.stringify(g).includes('hunter2'));
  assert.equal((await req('GET', '/api/worktree-init?repo=ghost')).status, 404);
  // 管理介面「帶入建議」：服務層設定與專案層一起寫入；專案層可省略；未知服務、非法設定 400；null 移除
  const sv = async () => (await req('GET', '/api/worktree-init')).json.repos[0].services[0].config;
  assert.equal((await req('PUT', '/api/worktree-init', { services: { app: { copy: ['/.env'], deps: 'auto' } } })).status, 200);
  assert.deepEqual(await sv(), { copy: ['/.env'], deps: 'auto' });
  assert.deepEqual((await req('GET', '/api/worktree-init')).json.repos[0].config.copy, ['.env*'], '專案層沒被動到');
  for (const bad of [{ services: { ghost: {} } }, { services: { app: { copy: ['../x'] } } }, { services: { app: { deps: 'fast' } } }, { services: [] }]) assert.equal((await req('PUT', '/api/worktree-init', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await req('PUT', '/api/worktree-init', { services: { app: null } })).status, 200);
  assert.equal(await sv(), null);
  for (const bad of [{}, { repos: {} }, { repos: { ghost: {} } }, { repos: { repo: { copy: ['../x'] } } }, { repos: { repo: { deps: [{ path: 'a', mode: 'x' }] } } }]) assert.equal((await req('PUT', '/api/worktree-init', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await req('POST', '/api/worktree-init/repo/apply', { worktree: MAIN })).status, 400, '主 checkout 不能 apply');
  assert.equal((await req('POST', '/api/worktree-init/repo/apply', { worktree: path.join(tmp, 'nope') })).status, 400);
  assert.equal((await req('POST', '/api/worktree-init/nope/apply', { worktree: WT })).status, 404);
});

test('CLI：suggest --all（標示已設定）、set --all 預設略過已設定的專案、--overwrite 覆蓋、set／--remove、show、apply --force', async () => {
  const sg = await cli(['worktree-init', 'suggest', '--all', '--json']);
  assert.equal(sg.code, 0, sg.err);
  const j = JSON.parse(sg.out);
  assert.deepEqual(j.repos.map((r) => [r.repo, r.configured]), [['repo', true]]);
  assert.ok(j.repos[0].suggest.serviceProposals.app.copy.length === 2);
  const text = await cli(['worktree-init', 'suggest', '--all']);
  assert.match(text.out, /repo（已設定）/); assert.match(text.out, /\.env\.local/); assert.match(text.out, /已有設定：不會自動覆蓋/);
  assert.ok(!text.out.includes('hunter2'));
  // 直接把 suggest 的輸出餵給 set --all：已設定的專案略過
  assert.match(text.out, /服務層 app.*service update app --set 'worktreeInit=/);
  assert.deepEqual(JSON.parse((await cli(['worktree-init', 'set', '--all', '--json'], sg.out)).out), { ok: true, repos: {}, skipped: [] }, '只有服務層建議：沒有專案層可寫');
  const proj = JSON.stringify({ repos: [{ repo: 'repo', suggest: { proposal: { copy: ['/.env', '/.env.local'], deps: [{ path: '', mode: 'auto' }] } } }] }); // 專案層有建議時的輸出形狀
  const skip = await cli(['worktree-init', 'set', '--all', '--json'], proj);
  assert.equal(skip.code, 0, skip.err);
  assert.deepEqual(JSON.parse(skip.out), { ok: true, repos: {}, skipped: ['repo'] });
  assert.deepEqual((await req('GET', '/api/worktree-init')).json.repos[0].config.copy, ['.env*'], '沒有被覆蓋');
  const ow = await cli(['worktree-init', 'set', '--all', '--overwrite', '--json'], proj);
  assert.equal(ow.code, 0, ow.err);
  assert.deepEqual((await req('GET', '/api/worktree-init')).json.repos[0].config, { copy: ['/.env', '/.env.local'], deps: [{ path: '', mode: 'auto' }] });
  // 單一專案：--set 以目前設定為底合併（只改 copy，deps 保留）
  const one = await cli(['worktree-init', 'set', 'repo', '--set', 'copy=[".env*"]']);
  assert.equal(one.code, 0, one.err); assert.match(one.out, /✔ repo/);
  assert.deepEqual((await req('GET', '/api/worktree-init')).json.repos[0].config, { copy: ['.env*'], deps: [{ path: '', mode: 'auto' }] });
  // 設定錯誤：伺服器驗證，CLI 以 exit 1 回報
  const bad = await cli(['worktree-init', 'set', 'repo', '--set', 'copy=["../x"]']);
  assert.equal(bad.code, 1); assert.match(bad.err, /worktreeInit\.repo\.copy\[0\]/);
  // show
  const sh2 = await cli(['worktree-init', 'show']);
  assert.match(sh2.out, /repo（已設定）/); assert.match(sh2.out, /feat\s+已初始化（複製 2 個/);
  // apply --force：對現有 worktree 重做（不覆蓋已存在的檔案）；deps 設 off，避免測試裡真的跑 npm ci
  assert.equal((await cli(['worktree-init', 'set', 'repo', '--set', 'deps=[{"path":"","mode":"off"}]'])).code, 0);
  fs.writeFileSync(path.join(WT, '.env'), 'mine');
  const ap = await cli(['worktree-init', 'apply', 'repo', '--worktree', WT, '--force', '--json']);
  assert.equal(ap.code, 0, ap.err + ap.out);
  const aj = JSON.parse(ap.out);
  assert.equal(aj.ok, true); assert.deepEqual(aj.result.copy.copied, []);
  assert.equal(fs.readFileSync(path.join(WT, '.env'), 'utf8'), 'mine');
  assert.ok(fs.existsSync(aj.log));
  // 移除
  const rm = await cli(['worktree-init', 'set', 'repo', '--remove']);
  assert.match(rm.out, /已移除/);
  assert.equal((await req('GET', '/api/worktree-init')).json.repos[0].configured, false);
  assert.equal(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).worktreeInit, undefined);
  assert.equal((await cli(['worktree-init', 'apply', 'repo', '--worktree', WT])).code, 1, '沒設定不能 apply');
  // 一次寫入多個（用 { repos } 包裝）
  const many = await cli(['worktree-init', 'set', '--all', '--json'], JSON.stringify({ repos: { repo: { copy: ['.env'] } } }));
  assert.equal(many.code, 0, many.err); assert.deepEqual(JSON.parse(many.out).repos, { repo: { copy: ['.env'] } });
  // 稽核
  const audit = (await req('GET', '/api/audit?limit=20')).json.entries.map((e) => e.action);
  assert.ok(audit.includes('worktreeinit.set') && audit.includes('worktreeinit.apply'), audit.join());
});

test('MCP：devhub_worktree_init 組出對應的 CLI 參數；apply 不需要 confirm，json 經 stdin', () => {
  assert.deepEqual(buildCall('devhub_worktree_init', { action: 'suggest', all: true }).argv, ['worktree-init', 'suggest', '--json', '--all']);
  assert.deepEqual(buildCall('devhub_worktree_init', { action: 'show', repo: 'repo' }).argv, ['worktree-init', 'show', '--json', '--', 'repo']);
  const set = buildCall('devhub_worktree_init', { action: 'set', all: true, overwrite: true, json: { repo: { copy: ['.env'] } } });
  assert.deepEqual(set.argv, ['worktree-init', 'set', '--json', '--all', '--file=-', '--overwrite']);
  assert.equal(set.stdin, JSON.stringify({ repo: { copy: ['.env'] } }));
  assert.deepEqual(buildCall('devhub_worktree_init', { action: 'apply', repo: 'r', worktree: '/w', initForce: true }).argv, ['worktree-init', 'apply', '--json', '--worktree=/w', '--force', '--', 'r']);
  assert.throws(() => buildCall('devhub_worktree_init', { action: 'show', all: true }), /不適用/);
});

test('必填的 envFile 靠複製補上：新 worktree 第一次啟動不會在複製前就 400', async () => {
  fs.rmSync(path.join(WT, '.env'), { force: true });
  setCfg((j) => { j.services.app.envFile = ['.env']; j.worktreeInit.repo.copy = ['.env*', '/.env']; j.worktreeInit.repo.deps = [{ path: '', mode: 'off' }]; }); // 樣式變了 → 會重新複製
  const r = await startApp(WT);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
  assert.equal(fs.readFileSync(path.join(WT, '.env'), 'utf8'), 'SECRET=hunter2');
  await stopApp();
});

test('apply 缺少或不是字串的 worktree：400（不是 500）', async () => {
  for (const body of [{}, { worktree: '' }, { worktree: 5 }]) assert.equal((await req('POST', '/api/worktree-init/repo/apply', body)).status, 400, JSON.stringify(body));
});

test('服務層：總覽列出服務覆蓋與合併後生效的設定；單一服務推敲（已儲存／未儲存的值）；沒有服務的專案不推敲', async () => {
  const orig = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  try {
    const put = await req('PUT', '/api/services/app', { ...orig.services.app, key: 'app', envFile: ['.env'], worktreeInit: { copy: ['/.env.local'], deps: 'none' } });
    assert.equal(put.status, 200, JSON.stringify(put.json));
    assert.deepEqual(JSON.parse(fs.readFileSync(cfgFile, 'utf8')).services.app.worktreeInit, { copy: ['/.env.local'], deps: 'off' }, 'none 存成 off');
    const o = (await req('GET', '/api/worktree-init?repo=repo')).json.repos[0];
    assert.deepEqual(o.services, [{ key: 'app', cwd: '.', envFile: ['.env'], config: { copy: ['/.env.local'], deps: 'off' }, depDir: '' }]);
    assert.deepEqual(o.effective.copy, ['.env*', '/.env', '/.env.local']);
    assert.deepEqual(o.effective.deps.map((d) => [d.path, d.mode]), [['', 'off']], '服務的策略覆蓋專案層同目錄');
    // 單一服務推敲：已儲存（envFile 一併納入）與未儲存的值
    const a = (await req('GET', '/api/worktree-init/suggest?service=app')).json;
    assert.deepEqual([a.repo, a.service, a.main, a.current], ['repo', 'app', MAIN, { copy: ['/.env.local'], deps: 'off' }]);
    assert.deepEqual(a.suggest.copy.map((c) => [c.path, c.from]), [['.env', 'envFile'], ['.env.local', 'cwd']]);
    assert.deepEqual(a.suggest.proposal, { copy: ['/.env', '/.env.local'], deps: 'auto' });
    assert.ok(!JSON.stringify(a).includes('hunter2'));
    const u = (await req('GET', '/api/worktree-init/suggest?repo=repo&cwd=.&envFile=.env.local%3F')).json;
    assert.deepEqual(u.suggest.copy.map((c) => c.path), ['.env', '.env.local']);
    assert.equal((await req('GET', '/api/worktree-init/suggest?service=ghost')).status, 404);
    assert.equal((await req('GET', '/api/worktree-init/suggest')).status, 400);
    assert.equal((await req('GET', '/api/worktree-init/suggest?repo=repo&cwd=..%2Fx')).status, 400);
    // 驗證：錯誤的服務層設定、容器不能設
    for (const bad of [{ deps: 'fast' }, { copy: ['../x'] }, { x: 1 }]) assert.equal((await req('PUT', '/api/services/app', { ...orig.services.app, key: 'app', worktreeInit: bad })).status, 400, JSON.stringify(bad));
    const ctr = await req('POST', '/api/services', { key: 'db', kind: 'container', container: 'x', image: 'img', worktreeInit: { deps: 'auto' } });
    assert.equal(ctr.status, 400); assert.match(ctr.json.error, /worktreeInit/);
    // CLI／MCP
    const cl = await cli(['worktree-init', 'suggest', '--service', 'app', '--json']);
    assert.equal(cl.code, 0, cl.err + cl.out); assert.deepEqual(JSON.parse(cl.out).suggest.proposal, a.suggest.proposal);
    assert.match((await cli(['worktree-init', 'suggest', '--service', 'app'])).out, /service update app --set 'worktreeInit=/);
    assert.deepEqual(buildCall('devhub_worktree_init', { action: 'suggest', service: 'app' }).argv, ['worktree-init', 'suggest', '--json', '--service=app']);
    // 沒有服務的專案：suggest 不推敲（沒有 suggest 欄位）
    setCfg((j) => { j.services = {}; });
    const none = (await req('GET', '/api/worktree-init?suggest=1&repo=repo')).json.repos[0];
    assert.deepEqual([none.services, none.suggest], [[], undefined]);
    assert.match((await cli(['worktree-init', 'suggest', 'repo'])).out, /沒有設定服務的專案/);
  } finally { fs.writeFileSync(cfgFile, JSON.stringify(orig)); }
});

test('只有服務層設定（專案層沒設）：第一次在 worktree 啟動也會複製服務列的檔案；服務層的 deps=off 不安裝', async () => {
  const orig = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  try {
    fs.rmSync(path.join(WT, '.env'), { force: true }); fs.rmSync(path.join(WT, '.env.local'), { force: true });
    setCfg((j) => { delete j.worktreeInit; j.services.app.worktreeInit = { copy: ['/.env.local'], deps: 'off' }; delete j.services.app.envFile; });
    const r = await startApp(WT);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
    assert.equal(fs.readFileSync(path.join(WT, '.env.local'), 'utf8'), 'L=1');
    assert.ok(!fs.existsSync(path.join(WT, '.env')), '服務層沒列的檔案不複製');
    await stopApp();
  } finally { fs.writeFileSync(cfgFile, JSON.stringify(orig)); }
});

test('同一相依性目錄有多個服務設定：依 key 排序以最後一個為準（不依設定檔書寫順序）；CLI suggest --service 可用路徑指定並拒絕與其他目標並用', async () => {
  const orig = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  try {
    const p1 = await freePort(), p2 = await freePort();
    // 先寫 z 再寫 a：key 排序後 z 在最後，結果以 z 為準
    setCfg((j) => {
      j.services = {
        z: { path: '/z', port: p1, repo: 'repo', cwd: '.', cmd: 'node -e 0', worktreeInit: { deps: 'off' } },
        a: { path: '/a', port: p2, repo: 'repo', cwd: '.', cmd: 'node -e 0', worktreeInit: { deps: 'install' } },
        app: orig.services.app,
      };
    });
    const o = (await req('GET', '/api/worktree-init?repo=repo')).json.repos[0];
    assert.deepEqual(o.services.map((s) => s.key), ['a', 'app', 'z']);
    assert.deepEqual(o.effective.deps.map((d) => [d.path, d.mode]), [['', 'off']]);
    await state(); // 讓 /api/state 重新讀設定
    // --service 可用路徑（resolveService）；與 <專案>、--all、--here 並用是用法錯誤（exit 2）
    const byPath = await cli(['worktree-init', 'suggest', '--service', '/z', '--json']);
    assert.equal(byPath.code, 0, byPath.err + byPath.out); assert.equal(JSON.parse(byPath.out).service, 'z');
    for (const extra of [['repo'], ['--all'], ['--here'], ['--repo', 'repo'], ['--worktree', WT]]) assert.equal((await cli(['worktree-init', 'suggest', '--service', 'z', ...extra])).code, 2, extra.join(' '));
    assert.notEqual((await cli(['worktree-init', 'suggest', '--service', 'ghost'])).code, 0);
  } finally { fs.writeFileSync(cfgFile, JSON.stringify(orig)); }
});

test('run：第一次啟動執行（skip-worktree 的追蹤檔從主 checkout 補上），啟動失敗時服務不啟動、Log 有錯誤、下次重試；成功後不再跑、apply --force 才重跑', async () => {
  const orig = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  try {
    // 主 checkout：追蹤中的檔案有本機修改，並以 skip-worktree 隱藏
    w(MAIN, 'local.cfg', 'git-version'); sh(MAIN, 'add', 'local.cfg'); sh(MAIN, 'commit', '-q', '-m', 'cfg');
    sh(WT, 'merge', '-q', 'main'); // 新 worktree 拿到的是 git 版本
    w(MAIN, 'local.cfg', 'local-version'); sh(MAIN, 'update-index', '--skip-worktree', 'local.cfg');
    // 以 node 腳本做跨平台的 cp + skip-worktree + 計數；FAKE_RUN_FAIL 讓它 exit 4
    w(tmp, 'fakerun.mjs', `import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { DEVHUB_MAIN_CHECKOUT: m, DEVHUB_WORKTREE: wt, DEVHUB_REPO: repo } = process.env;
if (process.env.FAKE_RUN_FAIL) { console.error('run 失敗了'); process.exit(4); }
fs.copyFileSync(m + '/local.cfg', 'local.cfg'); execFileSync('git', ['update-index', '--skip-worktree', 'local.cfg']);
fs.appendFileSync(wt + '/run-count.txt', repo + ';' + process.cwd() + '\\n');\n`);
    setCfg((j) => { j.worktreeInit = { repo: { copy: ['.env*'], deps: [{ path: '', mode: 'off' }], run: [`node "${path.join(tmp, 'fakerun.mjs')}"`] } }; j.services.app.env = { FAKE_RUN_FAIL: '1' }; });
    const bad = await startApp(WT);
    assert.equal(bad.status, 500, JSON.stringify(bad.json));
    assert.match(bad.json.error, /app 未啟動：worktree 初始化失敗：run 第 1\/1 個指令失敗（exit 4）/);
    const log = await logOf('app');
    if (process.platform !== 'win32') assert.match(log, /run 失敗了/); // Windows 上子程序寫進共用 Log fd 的輸出不穩定（與 devhub 自己的寫入位置互相覆蓋），只驗 devhub 寫的訊息
    assert.match(log, /run 第 1\/1 個指令失敗（exit 4）/); assert.match(log, /worktree 初始化失敗/);
    assert.equal(fs.readFileSync(path.join(WT, 'local.cfg'), 'utf8'), 'git-version', '失敗時沒有補上');
    setCfg((j) => { delete j.services.app.env; });
    { const rr = await startApp(WT); assert.equal(rr.status, 200, JSON.stringify(rr.json)); } // 下次啟動重試
    await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
    assert.equal(fs.readFileSync(path.join(WT, 'local.cfg'), 'utf8'), 'local-version');
    assert.match(sh(WT, 'ls-files', '-v', 'local.cfg').toString(), /^S /, 'worktree 內也被 skip-worktree 隱藏');
    assert.equal(fs.readFileSync(path.join(WT, 'run-count.txt'), 'utf8'), `repo;${WT}\n`, '專案層在 worktree 根目錄執行，且只跑一次');
    await stopApp();
    assert.equal((await startApp(WT)).status, 200); // 再啟動不重跑
    await waitFor(async () => (await state()).services.find((s) => s.key === 'app').status === 'running', { what: 'app 執行中' });
    assert.equal(fs.readFileSync(path.join(WT, 'run-count.txt'), 'utf8').trim().split('\n').length, 1);
    await stopApp();
    const ap = await req('POST', '/api/worktree-init/repo/apply', { worktree: WT, force: true });
    assert.equal(ap.status, 200, JSON.stringify(ap.json)); assert.deepEqual(ap.json.result.run, { ran: 1, total: 1 });
    assert.equal(fs.readFileSync(path.join(WT, 'run-count.txt'), 'utf8').trim().split('\n').length, 2, 'force 重跑');
    const shown = (await req('GET', '/api/worktree-init?repo=repo')).json.repos[0];
    assert.equal(shown.config.run.length, 1); assert.equal(shown.effective.runs[0].cwd, '');
    assert.ok(shown.worktrees.find((x) => x.path === WT).init.runAt);
    const cl = await cli(['worktree-init', 'show', 'repo']);
    assert.match(cl.out ?? cl.stdout ?? '', /run：node /);
  } finally { fs.writeFileSync(cfgFile, JSON.stringify(orig)); }
});
