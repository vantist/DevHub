// 容器服務端到端：真實的 devhub.mjs＋bin/devhub.mjs，PATH 上放假 podman（test/testdata/fakepodman.mjs）。
// 不碰擁有者的 podman machine 與容器，也不需要安裝 podman。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';
// fake podman 是 shebang 腳本，Windows 的 execFile 只認 .exe，沒有可替代的假 podman；Windows 的 podman 指令組裝由 platform.test／container.test 涵蓋
const NO_PODMAN = { skip: process.platform === 'win32' && '需要可被 execFile 直接執行的 podman（Windows 為 .exe）' };

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

let tmp, devhub, port, env, stateFile, dbListener;
const fake = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
// 假 podman 在背景輪詢時會讀—改—寫這個檔（以目錄鎖序列化，見 test/testdata/fakepodman.mjs）；測試改狀態也要拿同一把鎖，
// 並先寫暫存檔再換名，否則會讀到寫到一半的內容，或被假 podman 用舊狀態蓋掉（高負載下偶發失敗）。
const setFake = (f) => {
  const lock = `${stateFile}.lock`;
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== 'EEXIST' || i > 2000) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
  }
  try { const s = fake(); f(s); fs.writeFileSync(`${stateFile}.t`, JSON.stringify(s)); fs.renameSync(`${stateFile}.t`, stateFile); } finally { fs.rmdirSync(lock); }
};

const raw = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(b || '{}') })); });
  req.on('error', reject); req.end(data);
});
const svc = async (k) => (await raw('GET', '/api/state?refresh=1')).body.services.find((s) => s.key === k);
function cli(args) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), ...args, '--json'], { cwd: tmp, env });
    let stdout = ''; c.stdout.on('data', (d) => { stdout += d; });
    c.on('close', (code) => resolve({ code, json: JSON.parse(stdout) }));
  });
}

before(async () => {
  if (NO_PODMAN.skip) return;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-podman-')));
  port = await freePort();
  stateFile = path.join(tmp, 'fake-podman.json');
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.symlinkSync(path.join(ROOT, 'test/testdata/fakepodman.mjs'), path.join(tmp, 'bin/podman'));
  fs.writeFileSync(stateFile, JSON.stringify({ machine: true, containers: { 'ext-db': { state: 'exited', startedAt: 0 } }, calls: [] }));
  const dbPort = await freePort(); // 假裝容器發布的 port；測試中才開始監聽，模擬「容器起來後 port 才通」
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({
    stackTimeoutSec: 20,
    services: {
      db: { kind: 'container', container: 'ext-db', port: dbPort, stopTimeoutSec: 3 },
      cache: { kind: 'container', container: 'ext-cache', image: 'redis:7', createArgs: ['-p', '6379:6379'] },
    },
    stacks: { Data: ['db', 'cache'] },
  }));
  env = { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, FAKE_PODMAN_STATE: stateFile, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: '/usr/bin/false' };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => raw('GET', '/api/state'), { what: 'devhub 啟動' });
});
after(() => { devhub?.kill('SIGKILL'); dbListener?.close(); });

test('狀態：已停止的既有容器顯示 stopped，不存在的也是 stopped；頁首帶 machine 資訊', NO_PODMAN, async () => {
  const s = (await raw('GET', '/api/state')).body;
  assert.deepEqual(s.services.map((x) => [x.key, x.kind, x.status]), [['cache', 'container', 'stopped'], ['db', 'container', 'stopped']]);
  assert.deepEqual([s.machine.managed, s.machine.running, s.machine.engine], [true, true, 'podman']);
});

test('啟動：既有容器用 start（port 沒通前是 starting）、不存在的用 image 建立（run -d）；重複啟動 409', NO_PODMAN, async () => {
  assert.equal((await raw('POST', '/api/services/cache/start', {})).status, 200);
  assert.deepEqual(fake().calls.filter((c) => c[0] === 'run'), [['run', '-d', '--name', 'ext-cache', '-p', '6379:6379', 'redis:7']]);
  assert.equal((await raw('POST', '/api/services/db/start', {})).status, 200);
  assert.ok(fake().calls.some((c) => c[0] === 'start' && c[1] === 'ext-db'));
  assert.equal((await svc('db')).status, 'starting'); // 設了 port 但還沒人監聽
  dbListener = net.createServer().listen((await svc('db')).port, '127.0.0.1');
  assert.equal((await svc('db')).status, 'running');
  assert.equal((await svc('cache')).status, 'running');
  assert.equal((await raw('POST', '/api/services/cache/start', {})).status, 409);
});

test('停止與重啟：stop -t <stopTimeoutSec>；強制停止走 kill；重啟＝停＋起', NO_PODMAN, async () => {
  assert.equal((await raw('POST', '/api/services/db/stop', {})).status, 200);
  assert.deepEqual(fake().calls.filter((c) => c[0] === 'stop').at(-1), ['stop', '-t', '3', 'ext-db']);
  assert.equal((await svc('db')).status, 'stopped');
  const before = fake().calls.length;
  assert.equal((await raw('POST', '/api/services/cache/restart', {})).status, 200);
  const seq = fake().calls.slice(before).map((c) => c[0]).filter((c) => ['stop', 'start', 'run'].includes(c));
  assert.deepEqual(seq, ['stop', 'start']);
  assert.equal((await raw('POST', '/api/services/cache/takeover', {})).status, 400);
  assert.equal((await raw('POST', '/api/services/cache/forcestop', {})).status, 409); // 不在停止中
});

test('組合含容器：依序啟動，全部重啟與停止（反序）', NO_PODMAN, async () => {
  await raw('POST', '/api/services/cache/stop', {});
  const r = await raw('POST', '/api/stacks/Data/start', {});
  assert.equal(r.status, 202);
  await waitFor(async () => (await raw('GET', '/api/state')).body.jobs.Data?.state === 'done', { what: '組合 Data 啟動完成' });
  const job = (await raw('GET', '/api/state')).body.jobs.Data;
  assert.deepEqual(job.steps.map((s) => [s.key, s.status]), [['db', 'up'], ['cache', 'up']]);
  const stop = await raw('POST', '/api/stacks/Data/stop', {});
  assert.deepEqual(stop.body.stopped, ['cache', 'db']);
});

test('CLI：status 含 kind、不顯示 worktree／pid；start／stop／logs；稽核記錄容器操作', NO_PODMAN, async () => {
  const st = await cli(['status', 'cache']);
  assert.equal(st.json.services[0].kind, 'container');
  assert.equal(st.json.services[0].worktree, null);
  const start = await cli(['start', 'cache']);
  assert.equal(start.code, 0, JSON.stringify(start.json));
  assert.equal(start.json.results[0].status, 'running');
  const logs = await cli(['logs', 'cache', '--tail', '2']);
  assert.deepEqual(logs.json.lines, ['line two', 'line three']);
  assert.equal((await cli(['stop', 'cache'])).code, 0);
  const audit = (await raw('GET', '/api/audit?target=cache')).body.entries;
  assert.ok(audit.some((e) => e.action === 'start' && e.actor === 'agent:tester' && e.result === 'ok'));
  assert.ok(audit.some((e) => e.action === 'stop'));
});

test('machine 未執行：啟動容器前自動 machine start；停止 machine 需要 confirm 並記稽核', NO_PODMAN, async () => {
  setFake((s) => { s.machine = false; });
  assert.equal((await svc('cache')).status, 'stopped'); // machine 沒開時不呼叫引擎，容器視為停止
  assert.equal((await raw('POST', '/api/services/cache/start', {})).status, 200);
  assert.equal(fake().machine, true);
  assert.ok(fake().calls.some((c) => c[0] === 'machine' && c[1] === 'start'));
  assert.equal((await raw('POST', '/api/machine/stop', {})).status, 400);
  assert.equal(fake().machine, true);
  assert.equal((await raw('POST', '/api/machine/stop', { confirm: true })).status, 200);
  assert.equal(fake().machine, false);
  const audit = (await raw('GET', '/api/audit?limit=50')).body.entries;
  assert.ok(audit.some((e) => e.action === 'machine.stop' && e.result === 'ok'));
  assert.ok(audit.some((e) => e.action === 'machine.stop' && e.result === 'fail'));
});

test('machine 啟動失敗：回報原因、容器不會被啟動', NO_PODMAN, async () => {
  setFake((s) => { s.machine = false; s.failMachineStart = true; s.containers['ext-cache'].state = 'exited'; });
  await waitFor(async () => (await svc('cache')).status === 'stopped', { what: '容器快照反映 machine 已停（避免吃到前一個測試的快取）' });
  const startsBefore = fake().calls.filter((c) => c[0] === 'start' && c[1] === 'ext-cache').length;
  const r = await raw('POST', '/api/services/cache/start', {});
  assert.notEqual(r.status, 200);
  assert.match(r.body.error, /podman machine 啟動失敗：.*vm 起不來/);
  assert.equal(fake().calls.filter((c) => c[0] === 'start' && c[1] === 'ext-cache').length, startsBefore); // 沒有新的 start
});
