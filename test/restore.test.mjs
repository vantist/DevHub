// 重開機後恢復上次執行中的服務，以及容器引擎沒開時的行為。重開機以 DEVHUB_BOOT_TIME 模擬（伺服器停掉、服務殺掉、開機時間往後）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';
import { bootTime, rebootedSince, fromBeforeBoot, restoreOnBootOf } from '../src/server/restore.mjs';
import { createContainerManager, isEngineDown } from '../src/server/container.mjs';
import { createPlatform } from '../src/shared/platform.mjs';
import { createQueue } from '../src/ui/toastq.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('開機判斷：開機時間往後超過誤差才算重開機；沒有紀錄不算；開機前的程序紀錄作廢', () => {
  assert.equal(bootTime({}, 1_000_000, 100), 900_000);
  assert.equal(bootTime({ DEVHUB_BOOT_TIME: '5' }, 1_000_000, 100), 5);
  assert.equal(rebootedSince(undefined, 1e12), false);
  assert.equal(rebootedSince(1e12, 1e12 + 2000), false, '推算誤差');
  assert.equal(rebootedSince(1e12, 1e12 + 3_600_000), true);
  assert.equal(fromBeforeBoot({ startedAt: 1e12 - 3_600_000 }, 1e12), true);
  assert.equal(fromBeforeBoot({ startedAt: 1e12 + 5000 }, 1e12), false);
  assert.equal(restoreOnBootOf({}), false, '預設關閉');
  assert.equal(restoreOnBootOf({ server: { restoreOnBoot: true } }), true);
});

// ---------- 容器引擎沒開 ----------
const DOWN = [
  'docker ps 失敗：Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?',
  'docker ps 失敗：failed to connect to the docker API at unix:///x.sock; check if the path is correct and if the daemon is running: dial unix /x.sock: connect: no such file or directory',
  'docker ps 失敗：error during connect: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.',
  'podman inspect db 失敗：Cannot connect to Podman. Please verify your connection\nError: unable to connect to Podman socket: dial unix /nonexistent/podman.sock: connect: no such file or directory',
];

test('引擎連不上的訊息認得出來；其他錯誤（找不到容器、拉映像被拒）不算', () => {
  for (const m of DOWN) assert.equal(isEngineDown(m), true, m);
  for (const m of ['Error: no such object: "db"', 'pull access denied', 'dial tcp 10.0.0.1:443: connect: connection refused']) assert.equal(isEngineDown(m), false, m);
});

test('引擎連不上時啟動容器：回報引擎問題，不誤判成「容器不存在」（訊息裡有 no such file）', async () => {
  const mgr = createContainerManager({ exec: async (_e, args) => { if (args[0] === 'machine') return { stdout: '[]' }; throw new Error(DOWN[3]); }, getConfig: () => ({}), isListening: async () => false });
  await assert.rejects(mgr.start({ kind: 'container', container: 'db' }), (e) => e.extra.code === 'engineDown' && /連不上容器引擎 podman/.test(e.message) && !/不存在/.test(e.message));
});

const dockerMgr = ({ upAfter, app = 'Docker Desktop', launched = [] }) => {
  let t = 0, pings = 0;
  const calls = [];
  const mgr = createContainerManager({
    exec: async (_e, args) => {
      calls.push(args[0]);
      if (args[0] === 'ps' && ++pings <= upAfter) throw new Error(DOWN[0]);
      if (args[0] === 'inspect') return { stdout: '[{"State":{"Running":false}}]' };
      return { stdout: '' };
    },
    getConfig: () => ({ containerEngine: 'docker' }), isListening: async () => false,
    startDocker: async () => { launched.push(app); return app; },
    sleep: async (ms) => { t += ms; }, now: () => t, machineTimeoutMs: 10_000,
  });
  return { mgr, calls, launched };
};

test('Docker 沒開：開啟應用程式、等就緒後啟動容器', async () => {
  const { mgr, calls, launched } = dockerMgr({ upAfter: 3 });
  await mgr.start({ kind: 'container', container: 'db' });
  assert.deepEqual(launched, ['Docker Desktop']);
  assert.equal(calls.at(-1), 'start');
});

test('Docker 本來就在執行：不開任何應用程式', async () => {
  const { mgr, launched } = dockerMgr({ upAfter: 0 });
  await mgr.start({ kind: 'container', container: 'db' });
  assert.deepEqual(launched, []);
});

test('Docker 等超過上限：清楚的逾時錯誤；開不了應用程式：直接回報連不上', async () => {
  await assert.rejects(dockerMgr({ upAfter: Infinity }).mgr.start({ kind: 'container', container: 'db' }), (e) => e.extra.code === 'engineTimeout' && /已開啟 Docker Desktop.*10 秒內未就緒/.test(e.message));
  await assert.rejects(dockerMgr({ upAfter: Infinity, app: null }).mgr.start({ kind: 'container', container: 'db' }), (e) => e.extra.code === 'engineDown');
});

test('開啟 Docker：macOS 依 context 挑 app、裝哪個開哪個；DOCKER_HOST 是遠端時不動作', async () => {
  const make = (context, installed) => {
    const opened = [];
    const execFile = (cmd, args, _o, cb) => {
      if (cmd === 'docker') return cb(null, context, '');
      opened.push(args.at(-1));
      return installed.includes(args.at(-1)) ? cb(null, '', '') : cb(new Error('Unable to find application'), '', '');
    };
    return { plat: createPlatform({ platform: 'darwin', env: {}, execFile }), opened };
  };
  assert.equal(await make('orbstack\n', ['OrbStack', 'Docker']).plat.startDocker({}), 'OrbStack');
  assert.equal(await make('desktop-linux\n', ['OrbStack', 'Docker']).plat.startDocker({}), 'Docker Desktop');
  assert.equal(await make('default\n', ['Docker']).plat.startDocker({}), 'Docker Desktop');
  assert.equal(await make('default\n', []).plat.startDocker({}), null);
  const remote = make('default\n', ['Docker']);
  assert.equal(await remote.plat.startDocker({ DOCKER_HOST: 'tcp://build-box:2375' }), null);
  assert.deepEqual(remote.opened, []);
});

// ---------- 整合：真實 devhub ----------
const skipWin = process.platform === 'win32' ? '以 POSIX 的程序群組模擬重開機' : false;
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
let tmp, port, devhub;
const pids = new Set();
const call = (method, p, body) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'X-Devhub': '1', 'X-Devhub-Actor': 'ui', ...(data ? { 'Content-Type': 'application/json' } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b || '{}') })); });
  req.on('error', reject); req.end(data);
});
const state = async () => (await call('GET', '/api/state?refresh=1')).json;
const svc = async (key) => (await state()).services.find((s) => s.key === key);
const running = (key) => waitFor(async () => { const s = await svc(key); if (s.status !== 'running') return false; pids.add(s.pid); return s; }, { what: `${key} 執行中` });

async function boot(bootAt, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), DEVHUB_BOOT_TIME: String(bootAt), DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: path.join(tmp, 'no-such-orca') };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => call('GET', '/api/state'), { what: 'devhub 啟動' });
}
async function shutdown({ killServices = false } = {}) {
  const exited = new Promise((r) => devhub.once('exit', r));
  devhub.kill('SIGKILL'); await exited;
  if (killServices) for (const pid of pids) { try { process.kill(-pid, 'SIGKILL'); } catch { /* 已結束 */ } }
}
after(() => { devhub?.kill('SIGKILL'); for (const pid of pids) { try { process.kill(-pid, 'SIGKILL'); } catch { /* 已結束 */ } } });

test('重啟伺服器服務不受影響；重開機後只恢復沒被主動停止的服務，沿用原 worktree，失敗的不影響其他', { skip: skipWin }, async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-restore-')));
  const main = path.join(tmp, 'app'), feat = path.join(tmp, 'app-feat'), doomed = path.join(tmp, 'app-doomed');
  const git = (...a) => execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  fs.mkdirSync(main);
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init');
  git('worktree', 'add', '-b', 'feat', feat); git('worktree', 'add', '-b', 'doomed', doomed);
  port = await freePort();
  const services = {};
  for (const key of ['web', 'stopped', 'gone']) {
    const p = await freePort();
    services[key] = { port: p, repo: 'app', cwd: '.', cmd: `node ${path.join(ROOT, 'test/testdata/fakesvc.mjs')} slow ${p} 0` };
  }
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ repos: { app: main }, services, stacks: {} }));

  const t0 = Date.now() - 3_600_000;
  await boot(t0);
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: true })).status, 200);
  for (const [key, wt] of [['web', feat], ['stopped', main], ['gone', doomed]]) assert.equal((await call('POST', `/api/services/${key}/start`, { worktree: wt })).status, 200);
  const before = await running('web'); await running('stopped'); await running('gone');
  assert.equal((await call('POST', '/api/services/stopped/stop', {})).status, 200);

  // 只重啟 devhub：服務照跑、被接管，不做恢復
  await shutdown(); await boot(t0);
  assert.equal((await running('web')).pid, before.pid);
  assert.equal((await state()).restore, null);

  // 重開機
  await shutdown({ killServices: true });
  execFileSync('git', ['-C', main, 'worktree', 'remove', '--force', doomed], { stdio: 'ignore' });
  await boot(Date.now() + 120_000);
  const r = await waitFor(async () => { const x = (await state()).restore; return x?.state === 'done' && x; }, { what: '恢復完成' });
  const by = Object.fromEntries(r.results.map((x) => [x.key, x]));
  assert.deepEqual(Object.keys(by).sort(), ['gone', 'web'], '主動停止的不恢復');
  assert.equal(by.web.ok, true);
  assert.equal(by.gone.ok, false);
  assert.match(by.gone.error, /目錄已不存在/);
  assert.equal(by.gone.code, 'dirMissing'); // 介面據此顯示自己語言的原因
  const web = await running('web');
  assert.equal(web.runningWorktree, feat, '沿用原本的 worktree');
  assert.notEqual(web.pid, before.pid);
  assert.equal((await svc('stopped')).status, 'stopped');

  const cli = await new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), 'server', 'restore', '--json'], { env: { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONFIG: path.join(tmp, 'services.json') } }, (_e, stdout) => resolve(JSON.parse(stdout))));
  assert.equal(cli.restoreOnBoot, true);
  assert.equal(cli.lastRestore.results.length, 2);
});

test('設定關閉（預設）時重開機不啟動任何服務', { skip: skipWin }, async () => {
  await call('POST', '/api/server/settings', { restoreOnBoot: false });
  const pid = (await svc('web')).pid; pids.add(pid);
  await shutdown({ killServices: true });
  await boot(Date.now() + 3_600_000);
  await waitFor(async () => JSON.parse(fs.readFileSync(path.join(tmp, 'state', 'state.json'), 'utf8')).procs.web === undefined, { what: '開機前的程序紀錄清掉' });
  assert.equal((await state()).restore, null);
  assert.equal((await svc('web')).status, 'stopped');
});

test('重開機前 60 秒內啟動的服務：舊 pid 一律不沿用（可能已被別的程式重用），照常恢復', { skip: skipWin }, async () => {
  const file = path.join(tmp, 'state', 'state.json');
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: true })).status, 200);
  assert.equal((await call('POST', '/api/services/web/start', { worktree: path.join(tmp, 'app-feat') })).status, 200);
  await running('web');
  await shutdown({ killServices: true });
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); // 重用了舊 pid 的無關程式
  pids.add(other.pid);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.bootAt -= 24 * 3_600_000; // 上次伺服器是前一次開機跑的
  saved.procs.web.pid = other.pid;
  fs.writeFileSync(file, JSON.stringify(saved));
  await boot(saved.procs.web.startedAt + 5000);
  const r = await waitFor(async () => { const x = (await state()).restore; return x?.state === 'done' && x; }, { what: '恢復完成' });
  assert.deepEqual(r.results, [{ key: 'web', ok: true }], '不能因為舊 pid 還活著就略過');
  assert.notEqual((await running('web')).pid, other.pid);
});

// ---------- 沒有重開機：程式被 OOM 殺掉、devhub 被殺後重啟 ----------
const stateFile = () => path.join(tmp, 'state', 'state.json');
const readState = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
/** 上一個伺服器記下的開機時間：用同一個值再啟動＝沒有重開機。 */
const sameBoot = () => readState().bootAt;
const restored = () => waitFor(async () => { const x = (await state()).restore; return x?.state === 'done' && x; }, { what: '恢復完成' });

test('沒有重開機：devhub 與服務一起被殺（OOM）後重啟，恢復沒被主動停止的服務，沿用 worktree；主動停止的不恢復', { skip: skipWin }, async () => {
  const main = path.join(tmp, 'app'), feat = path.join(tmp, 'app-feat');
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: true })).status, 200);
  assert.equal((await call('POST', '/api/services/stopped/start', { worktree: main })).status, 200);
  const before = await running('web'); await running('stopped'); // web 是上一個測試恢復起來、仍在執行的
  assert.equal(before.runningWorktree, feat);
  assert.equal((await call('POST', '/api/services/stopped/stop', {})).status, 200);

  await shutdown({ killServices: true }); // 全部被殺，但開機時間沒變
  assert.deepEqual(Object.keys(readState().desired), ['web'], '被殺不會清掉 desired，只有使用者主動停止才會');
  await boot(sameBoot());
  const r = await restored();
  assert.equal(r.trigger, 'start');
  assert.deepEqual(r.results, [{ key: 'web', ok: true }]);
  const web = await running('web');
  assert.equal(web.runningWorktree, feat);
  assert.notEqual(web.pid, before.pid);
  assert.equal((await svc('stopped')).status, 'stopped');
});

test('沒有重開機：只有服務被殺、devhub 還活著再重啟，恢復被殺的，沒掛的不動也不通知', { skip: skipWin }, async () => {
  const alive = await running('web');
  await call('POST', '/api/services/gone/start', { worktree: path.join(tmp, 'app') });
  const gone = await running('gone');
  process.kill(-gone.pid, 'SIGKILL'); // 只殺 gone
  await shutdown();
  await boot(sameBoot());
  const r = await restored();
  assert.deepEqual(r.results, [{ key: 'gone', ok: true }], '沒掛的 web 不列入結果');
  assert.equal((await running('web')).pid, alive.pid, '沒掛的服務不重啟');
  assert.notEqual((await running('gone')).pid, gone.pid);
});

test('沒有重開機：devhub 只是重啟、服務都還在，不產生恢復報告', { skip: skipWin }, async () => {
  const web = await running('web');
  await shutdown(); await boot(sameBoot());
  assert.equal((await running('web')).pid, web.pid);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal((await state()).restore, null);
});

test('設定關閉：被殺的服務不恢復，但 desired 保留，之後開啟再重啟 devhub 才恢復', { skip: skipWin }, async () => {
  await call('POST', '/api/server/settings', { restoreOnBoot: false });
  await shutdown({ killServices: true });
  await boot(sameBoot());
  await new Promise((r) => setTimeout(r, 800));
  assert.equal((await state()).restore, null);
  assert.equal((await svc('web')).status, 'stopped');
  assert.ok(readState().desired.web, '關閉時不清 desired（只有重開機會清）');
  await call('POST', '/api/server/settings', { restoreOnBoot: true });
  await shutdown(); await boot(sameBoot());
  assert.deepEqual((await restored()).results.map((x) => x.key).sort(), ['gone', 'web']);
});

test('容器引擎沒開：恢復報告留下失敗原因（介面用代碼翻譯），CLI 也看得到；其他服務照常恢復', { skip: skipWin }, async () => {
  const bin = path.join(tmp, 'fakebin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\necho "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2\nexit 1\n', { mode: 0o755 });
  await running('web');
  await shutdown({ killServices: true });
  const conf = JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8'));
  conf.containerEngine = 'docker';
  conf.services.db = { kind: 'container', container: 'db', image: 'postgres:16' };
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify(conf));
  const saved = readState(); saved.desired.db = {}; fs.writeFileSync(stateFile(), JSON.stringify(saved));
  // DOCKER_HOST 指向遠端：devhub 不會去開本機的 Docker app，測試不影響這台電腦
  await boot(sameBoot(), { PATH: `${bin}${path.delimiter}${process.env.PATH}`, DOCKER_HOST: 'tcp://127.0.0.1:1' });
  const r = await restored();
  const by = Object.fromEntries(r.results.map((x) => [x.key, x]));
  assert.equal(by.db.ok, false);
  assert.equal(by.db.code, 'engineDown');
  assert.match(by.db.error, /連不上容器引擎 docker/);
  assert.equal(by.web.ok, true, '程序服務不受容器失敗影響');
  const cli = await new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), 'server', 'restore'], { env: { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONFIG: path.join(tmp, 'services.json') } }, (_e, stdout) => resolve(stdout)));
  assert.match(cli, /✖ db：.*連不上容器引擎 docker/);
  assert.ok(readState().desired.db, '失敗的留在 desired，下次啟動再試');
});

test('通知中心保留 system 來源，不會被改標成介面', () => {
  const q = createQueue({ history: [] });
  q.push({ msg: 'x', src: 'system' });
  assert.equal(q.history()[0].src, 'system');
});
