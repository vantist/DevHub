// 容器服務「由 Containerfile 建置」端到端：真實 devhub.mjs＋bin/devhub.mjs，PATH 上放假 podman（test/testdata/fakepodman.mjs）。
// 假 podman 不拉映像、不碰擁有者的 machine；真引擎的實測見 docs/containers.md 與回報。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';
// fake podman 是 shebang 腳本，Windows 的 execFile 只認 .exe，沒有可替代的假 podman；Windows 的 podman 指令組裝由 platform.test／container.test 涵蓋
const NO_PODMAN = { skip: process.platform === 'win32' && '需要可被 execFile 直接執行的 podman（Windows 為 .exe）' };

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

let tmp, repo, devhub, port, env, stateFile, listener;
const fake = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const setFake = (f) => { const s = fake(); f(s); fs.writeFileSync(stateFile, JSON.stringify(s)); };
const calls = (name) => fake().calls.filter((c) => c[0] === name);
const raw = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(b || '{}') })); });
  req.on('error', reject); req.end(data);
});
const svc = async (k = 'api') => (await raw('GET', '/api/state?refresh=1')).body.services.find((s) => s.key === k);
const logText = async () => (await raw('GET', '/api/logs/api/text?tail=200')).body.lines.join('\n');
const buildLog = () => fs.readFileSync(path.join(tmp, 'state/logs/api.log'), 'utf8'); // 建置輸出的 Log 檔（成功後 Log 面板改顯示容器自己的 Log）
function cli(args) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), ...args, '--json'], { cwd: tmp, env });
    let stdout = ''; c.stdout.on('data', (d) => { stdout += d; });
    c.on('close', (code) => resolve({ code, json: JSON.parse(stdout) }));
  });
}
const writeConfig = (services) => fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ stackTimeoutSec: 20, repos: { app: repo }, services }));

before(async () => {
  if (NO_PODMAN.skip) return;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-pbuild-')));
  repo = path.join(tmp, 'app');
  fs.mkdirSync(path.join(repo, 'api'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'api/Containerfile'), 'FROM busybox\nCOPY server.sh /server.sh\nCMD ["sh", "/server.sh"]\n');
  fs.writeFileSync(path.join(repo, 'api/server.sh'), 'echo v1\n');
  fs.writeFileSync(path.join(repo, 'api/.dockerignore'), '*.md\n');
  for (const a of [['init', '-q', '-b', 'main'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init']]) execFileSync('git', a, { cwd: repo });
  port = await freePort();
  stateFile = path.join(tmp, 'fake-podman.json');
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.symlinkSync(path.join(ROOT, 'test/testdata/fakepodman.mjs'), path.join(tmp, 'bin/podman'));
  fs.writeFileSync(stateFile, JSON.stringify({ machine: true, containers: {}, calls: [] }));
  const apiPort = await freePort();
  writeConfig({ api: { kind: 'container', container: 'app-api', repo: 'app', build: './api', port: apiPort, stopTimeoutSec: 3 } });
  env = { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, FAKE_PODMAN_STATE: stateFile, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: '/usr/bin/false' };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => raw('GET', '/api/state'), { what: 'devhub 啟動' });
  listener = net.createServer().listen(apiPort, '127.0.0.1'); // 模擬容器發布 port 後可連線
});
after(() => { devhub?.kill('SIGKILL'); listener?.close(); });

test('首次啟動：自動找 Containerfile 建置（映像名稱自動產生、標籤帶雜湊），再以 devhub 標籤建立容器；建置輸出在 Log', NO_PODMAN, async () => {
  const r = await raw('POST', '/api/services/api/start', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(calls('build').length, 1);
  const b = calls('build')[0];
  assert.equal(b[b.indexOf('-t') + 1], 'devhub/app-api:app');
  assert.equal(b[b.indexOf('-f') + 1], path.join(repo, 'api/Containerfile'));
  assert.equal(b.at(-1), path.join(repo, 'api'));
  assert.ok(b.some((x) => /^devhub\.build-hash=[0-9a-f]{64}$/.test(x)));
  const run = calls('run')[0];
  assert.ok(run.includes('-p') && run[run.indexOf('-p') + 1] === `${(await svc()).port}:${(await svc()).port}`, '有 port 沒寫 ports：預設 port:port');
  assert.equal(run.at(-1), 'devhub/app-api:app');
  const c = fake().containers['app-api'];
  assert.deepEqual([c.labels['devhub.managed'], c.labels['devhub.service']], ['1', 'api']);
  assert.match(buildLog(), /首次建置映像 devhub\/app-api:app[\s\S]*STEP 2: building/);
  assert.equal((await svc()).status, 'running');
});

test('無變更：停止後再啟動不重建映像、沿用同一個容器（只 start）', NO_PODMAN, async () => {
  assert.equal((await raw('POST', '/api/services/api/stop', {})).status, 200);
  const builds = calls('build').length, runs = calls('run').length;
  assert.equal((await raw('POST', '/api/services/api/start', {})).status, 200);
  assert.equal(calls('build').length, builds);
  assert.equal(calls('run').length, runs);
  assert.ok(calls('start').some((c) => c[1] === 'app-api'));
  assert.equal(calls('rm').length, 0);
});

test('context 變更（被 .dockerignore 排除的檔案除外）：下次啟動重建映像，並移除舊容器以新映像重建', NO_PODMAN, async () => {
  await raw('POST', '/api/services/api/stop', {});
  fs.writeFileSync(path.join(repo, 'api/README.md'), 'ignored'); // 被 .dockerignore 排除
  await raw('POST', '/api/services/api/start', {});
  assert.equal(calls('build').length, 1, '被忽略的檔案不觸發重建');
  await raw('POST', '/api/services/api/stop', {});
  fs.writeFileSync(path.join(repo, 'api/server.sh'), 'echo v2\n');
  assert.equal((await raw('POST', '/api/services/api/start', {})).status, 200);
  assert.equal(calls('build').length, 2);
  assert.deepEqual(calls('rm'), [['rm', 'app-api']], '只 rm 容器、不加 -f／-v');
  assert.equal(calls('run').length, 2);
  assert.match(buildLog(), /context 已變更，重新建置/);
});

test('介面／CLI 的「重新建置」：強制重建；執行中且不重啟時只建置，下次啟動才換容器；--restart 才停止重建', NO_PODMAN, async () => {
  const st = await svc();
  assert.equal(st.prestart, true); // 讓介面與 CLI 的 --rebuild 出現「重新建置」
  const builds = calls('build').length;
  const r = await raw('POST', '/api/services/api/rebuild', { restart: false });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.outcome.action, 'build-only');
  assert.equal(calls('build').length, builds + 1, '雜湊相同也強制建置');
  assert.equal((await svc()).status, 'running', '舊容器照常執行');
  const runs = calls('run').length;
  const c = await cli(['rebuild', 'api', '--restart']);
  assert.equal(c.code, 0, JSON.stringify(c.json));
  assert.equal(c.json.outcome.action, 'restart');
  assert.equal(calls('build').length, builds + 2);
  assert.equal(calls('run').length, runs + 1, '新映像 id → 舊容器移除重建');
  assert.equal(calls('rm').length, 2);
  assert.equal((await svc()).status, 'running');
});

test('建置失敗：服務不啟動、舊容器不動、錯誤帶 prestartFailed 讓介面開 Log；Log 顯示建置輸出與原因', NO_PODMAN, async () => {
  await raw('POST', '/api/services/api/stop', {});
  fs.writeFileSync(path.join(repo, 'api/server.sh'), 'echo broken\n');
  setFake((s) => { s.buildFail = true; });
  const runs = calls('run').length, starts = calls('start').length;
  const r = await raw('POST', '/api/services/api/start', {});
  assert.equal(r.status, 500);
  assert.match(r.body.error, /映像建置失敗（exit 1）/);
  assert.deepEqual([r.body.data?.prestartFailed ?? r.body.prestartFailed, r.body.data?.key ?? r.body.key], [true, 'api']);
  assert.equal(calls('run').length, runs);
  assert.equal(calls('start').length, starts);
  assert.equal((await svc()).status, 'stopped');
  const log = await logText();
  assert.match(log, /RUN false/);
  assert.match(log, /映像建置失敗/);
  const cl = await cli(['start', 'api']);
  assert.notEqual(cl.code, 0);
  setFake((s) => { s.buildFail = false; });
  assert.equal((await raw('POST', '/api/services/api/start', {})).status, 200); // 修好後恢復
});

test('執行中重啟遇到建置失敗：舊容器維持執行（先建置、後停止）', NO_PODMAN, async () => {
  assert.equal((await svc()).status, 'running');
  fs.writeFileSync(path.join(repo, 'api/server.sh'), 'echo broken2\n');
  setFake((s) => { s.buildFail = true; });
  const stops = calls('stop').length;
  const r = await raw('POST', '/api/services/api/restart', {});
  assert.equal(r.status, 500);
  assert.equal(calls('stop').length, stops, '沒有停止舊容器');
  assert.equal((await svc()).status, 'running');
  setFake((s) => { s.buildFail = false; });
  assert.equal((await raw('POST', '/api/services/api/restart', {})).status, 200); // 修好後重啟成功：重建並換新容器
  assert.equal(calls('build').length >= 1, true);
});

test('取消建置：建置中按停止會終止建置程序，啟動失敗且不建立容器', NO_PODMAN, async () => {
  await raw('POST', '/api/services/api/stop', {});
  fs.writeFileSync(path.join(repo, 'api/server.sh'), 'echo slow\n');
  setFake((s) => { s.buildHang = true; });
  const runs = calls('run').length;
  const start = raw('POST', '/api/services/api/start', {});
  const st = await waitFor(async () => { const s = await svc(); return s.status === 'building' && s; }, { what: '進入 building' });
  assert.equal(st.status, 'building');
  assert.deepEqual(st.building, { i: 0, n: 1 });
  assert.equal((await raw('POST', '/api/services/api/stop', {})).body.cancelledBuild, true);
  const r = await start;
  assert.equal(r.status, 500);
  assert.match(r.body.error, /建置已取消/);
  assert.equal(calls('run').length, runs);
  assert.equal((await svc()).status, 'stopped');
  setFake((s) => { s.buildHang = false; });
});

test('同名的使用者容器（沒有 devhub 標籤）：拒絕並說明，絕不 rm', NO_PODMAN, async () => {
  setFake((s) => { s.containers['user-owned'] = { state: 'exited', startedAt: 0, labels: {}, image: 'mine' }; });
  writeConfig({ api: { kind: 'container', container: 'user-owned', repo: 'app', build: './api', port: 0 + (await svc()).port } });
  const rm = calls('rm').length;
  const r = await raw('POST', '/api/services/api/start', {});
  assert.equal(r.status, 500);
  assert.match(r.body.error, /不是 devhub 為 api 建立的/);
  assert.equal(calls('rm').length, rm);
  assert.ok('user-owned' in fake().containers);
});

test('設定檔寫到一半（不完整的 JSON）時 devhub 不會結束：背景的 repo 探索只記錄錯誤', NO_PODMAN, async () => {
  const cfg = fs.readFileSync(path.join(tmp, 'services.json'), 'utf8');
  const until = Date.now() + 1500;
  const hammer = setInterval(() => { for (let i = 0; i < 20; i++) { fs.writeFileSync(path.join(tmp, 'services.json'), ''); fs.writeFileSync(path.join(tmp, 'services.json'), cfg); } }, 1);
  try {
    while (Date.now() < until) await raw('GET', '/api/state?refresh=1'); // 讀到空檔可以回錯誤，但連線不能被重置（devhub 當掉）
  } finally { clearInterval(hammer); fs.writeFileSync(path.join(tmp, 'services.json'), cfg); }
  await waitFor(async () => (await raw('GET', '/api/state?refresh=1')).status === 200, { what: '設定檔寫完後 devhub 恢復正常回應' });
});
