// 沒有重開機時的恢復：devhub 與服務一起被系統結束（OOM）、只有服務被結束、同一次開機內 pid 被別的程式重用、恢復途中被使用者停止，
// 以及容器引擎沒開。開機時間固定在兩天前，「被殺」＝連同程序樹一起結束，DEVHUB_BOOT_TIME 不變＝沒有重開機。Windows 以 taskkill 結束程序樹。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync, execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';
import { writeFakeBin, freePorts } from './platform-helpers.mjs';
import { pidReused, START_TOLERANCE_MS } from '../src/server/restore.mjs';
import { plat, createPlatform, parseLinuxStat, parsePsIdentity } from '../src/shared/platform.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKESVC = path.join(ROOT, 'test/testdata/fakesvc.mjs');

test('pid 重用判斷：有 identity 就比對原值（同一秒內重用也分得出來）；舊狀態檔退回啟動時間加容差；查不到不下結論', () => {
  const now = (raw, ms) => ({ raw, ms });
  const withId = { startedAt: 1_000_000, identity: 'Sat Dec 12 23:40:22 2026' };
  assert.equal(pidReused(withId, now('Sat Dec 12 23:40:22 2026', 1_000_000)), false, '同一個程序');
  assert.equal(pidReused(withId, now('Sat Dec 12 23:40:23 2026', 1_000_000 + 1000)), true, '只差 1 秒也算重用，不靠容差');
  const legacy = { startedAt: 1_000_000 };
  assert.equal(pidReused(legacy, now('x', 1_000_000 - 5000)), false, '舊狀態檔：服務自己');
  assert.equal(pidReused(legacy, now('x', 1_000_000 + START_TOLERANCE_MS)), false, '舊狀態檔：誤差內');
  assert.equal(pidReused(legacy, now('x', 1_000_000 + START_TOLERANCE_MS + 1)), true);
  assert.equal(pidReused({}, now('x', 1_000_000)), false, '舊狀態檔沒有 startedAt：維持原判斷');
  assert.equal(pidReused(withId, null), false);
  assert.equal(pidReused(legacy, now('x', NaN)), false);
});

test('同一秒內重用 pid：Linux 看 starttime 與 boot id，macOS 看 uid 與完整指令列；sh -c 包裝被 exec 取代不誤判', () => {
  const lin = (start, boot = 'b1') => parseLinuxStat(`123 (my (app) x) S 1 123 123 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 ${start} 1000 100`, boot, 'cpu 1\nbtime 1700000000\n');
  assert.equal(lin(5000).raw, 'linux:b1:5000');
  assert.equal(lin(5000).ms, 1_700_000_000_000 + 50_000);
  assert.equal(pidReused({ identity: lin(5000).raw }, lin(5001)), true, 'starttime 差 1 tick 就是不同程序');
  assert.equal(pidReused({ identity: lin(5000).raw }, lin(5000, 'b2')), true, '跨開機一定不同');
  assert.equal(pidReused({ identity: lin(5000).raw }, lin(5000)), false);
  assert.equal(parseLinuxStat('garbage', 'b1'), null);

  const ps = (cmd, uid = 501) => parsePsIdentity(`Sat Dec 12 23:40:22 2026   ${uid} ${cmd}`);
  assert.equal(ps('node server.js').raw, 'Sat Dec 12 23:40:22 2026|501|node server.js');
  assert.equal(parsePsIdentity('not a ps line'), null);
  for (const comm of ['(bash)', '(sh)']) {
    const stale = { identity: `Sat Dec 12 23:40:22 2026|501|${comm}`, startedAt: Date.parse('Sat Dec 12 23:40:22 2026') };
    assert.equal(pidReused(stale, ps('node a.js')), false, '舊狀態檔記到括號名稱：退回啟動時間比對');
    assert.equal(pidReused({ ...stale, startedAt: stale.startedAt - 3_600_000 }, ps('node a.js')), true, '退回後仍分得出重用');
  }
  assert.equal(ps('(bash)'), null, 'exec 途中讀不到指令列：不當成身分');
  const rec = { identity: ps('node a.js').raw };
  assert.equal(pidReused(rec, ps('node a.js')), false);
  assert.equal(pidReused(rec, ps('node other.js')), true, '同一秒、同 uid，指令列不同＝不同程序');
  assert.equal(pidReused(rec, ps('node a.js', 0)), true, 'uid 不同');
  const sh = { identity: ps('/bin/sh -c node a.js').raw };
  assert.equal(pidReused(sh, ps('node a.js')), false, 'sh 被 exec 成 node：同一個程序');
  assert.equal(pidReused(sh, parsePsIdentity('Sat Dec 12 23:40:23 2026   501 node a.js')), true, 'exec 例外仍要求開始時間一致');
});

test('新 CLI 讀舊伺服器的恢復報告（沒有 trigger）：沿用重開機語意，保留「原本就在執行」', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-restore-cli-'));
  fs.writeFileSync(path.join(dir, 'services.json'), JSON.stringify({ services: {} }));
  const old = { at: 1, state: 'done', keys: ['a', 'b'], results: [{ key: 'a', ok: true, skipped: true }, { key: 'b', ok: true }] };
  const fake = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(req.url.startsWith('/api/state') ? { restore: old } : {})); });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const out = await new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), 'server', 'restore'], { env: { ...process.env, DEVHUB_URL: `http://127.0.0.1:${fake.address().port}`, DEVHUB_CONFIG: path.join(dir, 'services.json') } }, (_e, stdout) => resolve(stdout)));
    assert.match(out, /（重開機）/);
    assert.doesNotMatch(out, /程序已不在/);
    assert.match(out, /✔ a（原本就在執行）/);
    assert.match(out, /✔ b$/m);
  } finally { fake.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('macOS 在 exec 途中 ps 只回 (bash)：重查到完整指令列；一直讀不到就回 null', async () => {
  const outputs = ['(bash)', '(sh)', 'node a.js'];
  const of = (next) => createPlatform({ platform: 'darwin', execFile: (_c, _a, _o, cb) => cb(null, `Sat Dec 12 23:40:22 2026   501 ${next()}\n`, '') });
  assert.match((await of(() => outputs.shift()).processStart(1)).raw, /\|501\|node a\.js$/);
  assert.equal(await of(() => '(bash)').processStart(1), null);
});

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
let tmp, port, devhub, main, feat, gateFile;
let svcPorts = [];
const BOOT = Date.now() - 48 * 3_600_000;
const pids = new Set(); // 測試自己開的外部程序
const killTree = (pid) => {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try { process.kill(-pid, 'SIGKILL'); }
    // Linux 的 /bin/sh（dash）不 exec：依 port 找到的是子程序，不是群組 leader
    catch { try { process.kill(pid, 'SIGKILL'); } catch { /* 已結束 */ } }
  }
};
const call = (method, p, body) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'X-Devhub': '1', 'X-Devhub-Actor': 'ui', ...(data ? { 'Content-Type': 'application/json' } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b || '{}') })); });
  req.on('error', reject); req.end(data);
});
const state = async () => (await call('GET', '/api/state?refresh=1')).json;
const svc = async (key) => (await state()).services.find((s) => s.key === key);
const running = (key) => waitFor(async () => { const s = await svc(key); if (s.status !== 'running') return false; return s; }, { what: `${key} 執行中` });
const stateFile = () => path.join(tmp, 'state', 'state.json');
const readState = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
const writeState = (fn) => { const s = readState(); fn(s); fs.writeFileSync(stateFile(), JSON.stringify(s)); };
/** 上一個伺服器記下的開機時間：用同一個值再啟動＝沒有重開機。 */
const sameBoot = () => readState().bootAt;
/** 本次執行的標記：假服務繼承它，被連線時連同自己的 pid 回覆。 */
const OWNER = `restore-kill-${process.pid}-${Date.now()}`;
/** port 上的程序若回覆本次標記就回傳它的 pid，否則 null（沒人監聽、別人的程序、不回話的程序）。 */
const ownedPid = (p) => new Promise((resolve) => {
  let data = '';
  const s = net.connect(p, '127.0.0.1');
  const done = () => { s.destroy(); const [owner, pid] = data.split(' '); resolve(owner === OWNER ? Number(pid) : null); };
  s.setTimeout(1000, done);
  s.on('data', (d) => { data += d; });
  s.on('end', done);
  s.on('error', done);
});
/** 終止這些 port 上屬於本測試的服務。port 只用來找候選：它放掉後可能被別的程序接手，不能只憑 port 或記下的舊 pid 就終止。 */
const killOwned = async (ports) => {
  const found = (await Promise.all(ports.map(ownedPid))).filter(Boolean);
  found.forEach(killTree);
  return found;
};
/** devhub 記的服務 pid（含包在外層的 shell），只用來等它們結束、不用來終止；要在結束 devhub 之前取。 */
const managedPids = async () => { try { return (await state()).services.map((s) => s.pid).filter(Boolean); } catch { return []; /* devhub 沒在跑 */ } };
const killAllOwned = (managed) => waitFor(async () => { await killOwned(svcPorts); return !managed.some((pid) => plat.pidAlive(pid)); }, { what: '服務結束' });
const restored = () => waitFor(async () => { const x = (await state()).restore; return x?.state === 'done' && x; }, { what: '恢復完成' });
const keysOf = (r) => r.results.map((x) => x.key).sort();

async function boot(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), DEVHUB_BOOT_TIME: String(fs.existsSync(stateFile()) ? sameBoot() : BOOT), DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: path.join(tmp, 'no-such-orca'), FAKESVC_OWNER: OWNER };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => call('GET', '/api/state'), { what: 'devhub 啟動' });
}
async function shutdown({ killServices = false } = {}) {
  const managed = killServices ? await managedPids() : null;
  const exited = new Promise((r) => devhub.once('exit', r));
  devhub.kill('SIGKILL'); await exited;
  if (managed) await killAllOwned(managed);
}
after(async () => {
  const managed = await managedPids();
  devhub?.kill('SIGKILL');
  for (const pid of pids) killTree(pid);
  // 中途失敗時可能還有 late 模式的服務在等這個檔案、還沒監聽，先放行才找得到
  if (gateFile) { fs.writeFileSync(gateFile, ''); await new Promise((r) => setTimeout(r, 500)); }
  await killAllOwned(managed);
});

test('清理服務：port 被別的程序接手時不終止它，只終止帶本次標記的假服務', async () => {
  const [mine, silent, other] = await freePorts(3);
  const spawnNode = (args, env = {}) => spawn(process.execPath, args, { env: { ...process.env, ...env }, detached: true, stdio: 'ignore' });
  const listen = (p, onConn) => spawnNode(['-e', `require('net').createServer(${onConn}).listen(${p}, '127.0.0.1')`]);
  const svcProc = spawnNode([FAKESVC, 'slow', String(mine), '0'], { FAKESVC_OWNER: OWNER });
  // 兩種接手者：完全不回話，以及另一次執行的假服務（標記不同）
  const strangers = [listen(silent, '() => {}'), spawnNode([FAKESVC, 'slow', String(other), '0'], { FAKESVC_OWNER: `${OWNER}-other` })];
  try {
    for (const p of [mine, silent, other]) await waitFor(() => new Promise((r) => { const c = net.connect(p, '127.0.0.1'); c.once('connect', () => { c.destroy(); r(true); }); c.once('error', () => r(false)); }), { what: `port ${p} 監聽` });
    const exited = new Promise((r) => svcProc.once('exit', r));
    assert.deepEqual(await killOwned([mine, silent, other]), [svcProc.pid]);
    await exited;
    for (const s of strangers) assert.equal(s.exitCode ?? s.signalCode, null);
    for (const s of strangers) assert.doesNotThrow(() => process.kill(s.pid, 0), '接手 port 的程序沒被終止');
  } finally { for (const c of [svcProc, ...strangers]) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL'); }
});

test('準備：四個服務（web、stopped、gate、b 依賴 gate），開啟恢復，全部啟動', async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-restore-kill-')));
  main = path.join(tmp, 'app'); feat = path.join(tmp, 'app-feat'); gateFile = path.join(tmp, 'gate-open');
  const git = (...a) => execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  fs.mkdirSync(main);
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init'); git('worktree', 'add', '-b', 'feat', feat);
  port = await freePort();
  svcPorts = await freePorts(4); // 不用 listen(0)：結束服務時依 port 找程序，port 不能與並行測試相撞
  const free = [...svcPorts];
  const mk = async (mode, arg = '0', extra = {}) => { const p = free.pop(); return { port: p, repo: 'app', cwd: '.', cmd: `node "${FAKESVC}" ${mode} ${p} "${arg}"`, ...extra }; };
  const services = { web: await mk('slow'), stopped: await mk('slow'), gate: await mk('late', gateFile) };
  services.b = await mk('slow', '0', { dependsOn: ['gate'] });
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ repos: { app: main }, services, stacks: {} }));
  fs.writeFileSync(gateFile, '');
  await boot();
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: true })).status, 200);
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  for (const k of ['stopped', 'gate']) assert.equal((await call('POST', `/api/services/${k}/start`, { worktree: main })).status, 200);
  await running('gate');
  assert.equal((await call('POST', '/api/services/b/start', { worktree: main })).status, 200);
  for (const k of ['web', 'stopped', 'b']) await running(k);
  assert.equal((await call('POST', '/api/services/stopped/stop', {})).status, 200);
});

test('devhub 與服務一起被系統結束（沒有重開機）：重啟後恢復沒被主動停止的服務，沿用 worktree；主動停止的不恢復', async () => {
  const before = await running('web');
  await shutdown({ killServices: true });
  assert.deepEqual(Object.keys(readState().desired).sort(), ['b', 'gate', 'web'], '被殺不會清掉 desired，只有主動停止才會');
  await boot();
  const r = await restored();
  assert.equal(r.trigger, 'start');
  assert.deepEqual(r.results.map((x) => [x.key, x.ok]).sort(), [['b', true], ['gate', true], ['web', true]]);
  const web = await running('web');
  assert.equal(web.runningWorktree, feat);
  assert.notEqual(web.pid, before.pid);
  assert.equal((await svc('stopped')).status, 'stopped');
  for (const k of ['gate', 'b']) await running(k);
});

test('只有一個服務被結束、devhub 重啟：只恢復那一個，沒掛的不動也不列入通知', async () => {
  const gate = await running('gate'), web = await running('web');
  killTree(web.pid);
  await waitFor(async () => (await svc('web')).status !== 'running', { what: 'web 結束' });
  await shutdown(); await boot();
  const r = await restored();
  assert.deepEqual(r.results, [{ key: 'web', ok: true }]);
  assert.equal((await running('gate')).pid, gate.pid, '沒掛的服務不重啟');
});

test('devhub 只是重啟、服務都還在：不產生恢復報告', async () => {
  const web = await running('web');
  await shutdown(); await boot();
  assert.equal((await running('web')).pid, web.pid);
  await new Promise((r) => setTimeout(r, 800));
  assert.equal((await state()).restore, null);
});

const reuseScenario = async (mutate, { listen } = {}) => {
  const web = await running('web');
  assert.equal(typeof readState().procs.web.identity, 'string', '啟動服務時記下作業系統回報的程序啟動時間');
  await shutdown();
  killTree(web.pid); // 服務被結束
  await new Promise((r) => setTimeout(r, 1200)); // ps 的啟動時間以秒計：無關程式要晚一秒以上出現，不然連同一個秒都會相同
  const other = spawn(process.execPath, ['-e', listen ? `require('net').createServer().listen(${listen}, '127.0.0.1')` : 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' }); // 重用了舊 pid 的無關程式（listen：同時占著服務的 port）
  pids.add(other.pid);
  writeState((s) => { s.procs.web.pid = other.pid; mutate(s.procs.web); });
  return other;
};
const reuseOutcome = async (other) => {
  const r = await restored();
  assert.deepEqual(r.results, [{ key: 'web', ok: true }], '不能因為舊 pid 還活著就略過');
  assert.notEqual((await running('web')).pid, other.pid);
  assert.doesNotThrow(() => process.kill(other.pid, 0), '無關的程式沒被動到');
  killTree(other.pid); pids.delete(other.pid);
};

test('同一次開機內短時間就重用 pid（紀錄的啟動時間在容差內）：比對作業系統回報的原值，仍分得出來', async () => {
  const other = await reuseScenario(() => {}); // 不動 startedAt：舊的「啟動時間加容差」在這裡會判成同一個程序
  assert.ok(Date.now() - readState().procs.web.startedAt < 60_000);
  await boot();
  await reuseOutcome(other);
});

test('舊狀態檔（沒有 identity）：退回啟動時間比對，紀錄比無關程式早一小時啟動就判成被重用', async () => {
  const other = await reuseScenario((p) => { delete p.identity; p.startedAt -= 3_600_000; });
  await boot();
  await reuseOutcome(other);
});

test('驗證 pid 還沒完成時收到停止請求：等驗證完成，不會對被重用 pid 的無關程式送訊號', async () => {
  const other = await reuseScenario(() => {});
  await boot({ DEVHUB_VERIFY_DELAY_MS: '2500' }); // 驗證拉長到 2.5 秒；伺服器此時已在接請求
  const t0 = Date.now();
  const res = await call('POST', '/api/services/web/stop', {});
  assert.equal(res.status, 200);
  assert.ok(Date.now() - t0 >= 1500, '請求等到驗證完成才處理');
  assert.doesNotThrow(() => process.kill(other.pid, 0), '舊 pid 已被驗證為重用，stop 沒有動到無關程式');
  assert.equal(readState().procs.web, undefined);
  killTree(other.pid); pids.delete(other.pid);
  // 停止請求把 web 的 desired 清了：補回，後面的測試才有東西可恢復
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  await running('web');
});

test('同一秒內重用 pid（開始時間與 uid 都相同，只有指令列不同）：仍判成被重用', async () => {
  const other = await reuseScenario(() => {});
  const now = await plat.processStart(other.pid);
  assert.ok(now, '查得到無關程式的身分');
  // 把紀錄改成「同一秒、同 uid、不同指令列」：模擬 pid 在同一秒內被重用
  const parts = now.raw.split('|');
  if (parts.length >= 3) writeState((st) => { st.procs.web.identity = `${parts[0]}|${parts[1]}|node some-other-service.js`; });
  else writeState((st) => { st.procs.web.identity = `${now.raw.slice(0, -1)}${(Number(now.raw.slice(-1)) + 1) % 10}`; }); // Windows／Linux：原值只差一個單位
  await boot();
  await reuseOutcome(other);
});

test('驗證逾時（查不到身分）：停止請求放行後也不對該 pid 送訊號，紀錄移除', async () => {
  const other = await reuseScenario(() => {});
  writeState((st) => { delete st.procs.web.identity; st.procs.web.startedAt = Date.now(); }); // 舊紀錄：若被當成同一個程序，stop 會對 other 送訊號
  await boot({ DEVHUB_VERIFY_DELAY_MS: '6000', DEVHUB_VERIFY_TIMEOUT_MS: '1000' });
  const t0 = Date.now();
  const res = await call('POST', '/api/services/web/stop', {});
  assert.equal(res.status, 200);
  const waited = Date.now() - t0;
  assert.ok(waited >= 500 && waited < 4500, `等到驗證逾時（約 1 秒）就放行，實際 ${waited}ms`);
  assert.doesNotThrow(() => process.kill(other.pid, 0), '逾時未驗證的 pid 不會被送訊號');
  assert.equal(readState().procs.web, undefined, '逾時未確認身分的紀錄移除');
  killTree(other.pid); pids.delete(other.pid);
  await new Promise((r) => setTimeout(r, 6000)); // 等背景查詢跑完：遲到的結果不可再動紀錄
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  await running('web');
});

test('驗證逾時且程序正監聽服務 port：普通停止拒絕依 port 送訊號；明確接管（takeover）才停止，之後可正常啟動', async () => {
  const portOf = (await svc('web')).port;
  const other = await reuseScenario(() => {}, { listen: portOf });
  writeState((st) => { delete st.procs.web.identity; st.procs.web.startedAt = Date.now(); });
  const keep = { desired: readState().desired.web, selected: readState().selected.web };
  assert.equal(keep.desired.worktree, feat, '初始就有 desired（含 worktree）');
  await boot({ DEVHUB_VERIFY_DELAY_MS: '6000', DEVHUB_VERIFY_TIMEOUT_MS: '1000' });
  await waitFor(async () => { const s = await svc('web'); return s.status === 'occupied' && s; }, { what: 'web 顯示被占用' });
  assert.equal((await svc('web')).unverified, true, '標成身分未確認');
  const refused = await call('POST', '/api/services/web/stop', {});
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'unverified');
  assert.match(refused.json.error, /takeover/);
  assert.doesNotThrow(() => process.kill(other.pid, 0), '沒有對監聽 port 的程序送訊號');
  assert.deepEqual(readState().desired.web, keep.desired, '被拒絕的停止不清掉 desired，worktree 原樣保留');
  assert.equal(readState().selected.web, keep.selected, 'worktree 選擇不變');
  assert.equal((await call('POST', '/api/services/web/restart', { worktree: feat })).status, 409, '重啟同樣不能依 port 停止');
  assert.doesNotThrow(() => process.kill(other.pid, 0));
  assert.ok(readState().unverified.web, '標記寫進狀態檔');
  await shutdown(); await boot(); // 再啟動一次 devhub：沒有舊程序紀錄可驗證，標記要還在
  assert.equal(readState().procs.web, undefined);
  assert.equal((await svc('web')).unverified, true);
  assert.equal((await call('POST', '/api/services/web/stop', {})).status, 409, '重啟 devhub 後仍拒絕依 port 停止');
  assert.doesNotThrow(() => process.kill(other.pid, 0));
  assert.equal((await call('POST', '/api/services/web/stop', { takeover: true })).status, 200, '明確接管才停止');
  await waitFor(() => { try { process.kill(other.pid, 0); return false; } catch { return true; } }, { what: '占 port 的程序被停止' });
  pids.delete(other.pid);
  assert.equal((await svc('web')).unverified, undefined, '接管後標記清除');
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  await running('web');
});

test('帶未驗證標記、port 空閒：停止直接返回且標記保留；之後有程序開始監聽（含兩次探測之間）不會被送訊號，只有明確接管才停止', async () => {
  const portOf = (await svc('web')).port;
  const other = await reuseScenario(() => {});
  writeState((st) => { delete st.procs.web.identity; st.procs.web.startedAt = Date.now(); });
  await boot({ DEVHUB_VERIFY_DELAY_MS: '6000', DEVHUB_VERIFY_TIMEOUT_MS: '1000' });
  const listener = { pid: 0 };
  const stopping = call('POST', '/api/services/web/stop', {}); // 驗證逾時後只檢查一次 port（空閒）就返回
  await waitFor(() => readState().unverified?.web, { what: '驗證逾時，標記寫入' });
  await new Promise((r) => setTimeout(r, 300)); // 讓檢查先探測完（此時 port 空閒）
  const l = spawn(process.execPath, ['-e', `require('net').createServer().listen(${portOf}, '127.0.0.1')`], { detached: true, stdio: 'ignore' });
  listener.pid = l.pid; pids.add(l.pid);
  await waitFor(() => new Promise((r) => { const c = net.connect(portOf, '127.0.0.1'); c.once('connect', () => { c.destroy(); r(true); }); c.once('error', () => r(false)); }), { what: '新的監聽者出現' });
  const res = await stopping;
  assert.equal(res.status, 200, '檢查時 port 空閒：直接返回');
  assert.doesNotThrow(() => process.kill(listener.pid, 0), '檢查之後才出現的監聽者沒被送訊號');
  assert.ok(readState().unverified.web, '標記保留到明確接管或正常啟動');
  await shutdown(); await boot(); // 標記也要撐過 devhub 重啟
  const refused = await call('POST', '/api/services/web/stop', {});
  assert.equal(refused.status, 409, 'port 被占用：拒絕');
  assert.equal(refused.json.code, 'unverified');
  assert.equal((await call('POST', '/api/services/web/restart', { worktree: feat })).status, 409);
  assert.doesNotThrow(() => process.kill(listener.pid, 0));
  assert.equal((await call('POST', '/api/services/web/stop', { takeover: true })).status, 200, '明確接管才停止');
  await waitFor(() => { try { process.kill(listener.pid, 0); return false; } catch { return true; } }, { what: '占 port 的程序被停止' });
  pids.delete(listener.pid);
  assert.equal(readState().unverified?.web, undefined, '接管後標記清除');
  killTree(other.pid); pids.delete(other.pid);
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  await running('web');
});

test('驗證確定 pid 被重用（身分不符）且該程序占著服務 port：同樣受 unverified 保護；舊狀態檔沒有 unverified 欄位照常', async () => {
  const portOf = (await svc('web')).port;
  const other = await reuseScenario(() => {}, { listen: portOf }); // identity 是原服務的，與占用者不符
  writeState((st) => { delete st.unverified; }); // 舊狀態檔
  await boot();
  await waitFor(async () => { const s = await svc('web'); return s.status === 'occupied' && s; }, { what: 'web 顯示被占用' });
  assert.equal((await svc('web')).unverified, true);
  const refused = await call('POST', '/api/services/web/stop', {});
  assert.equal(refused.status, 409);
  assert.equal(refused.json.code, 'unverified');
  assert.doesNotThrow(() => process.kill(other.pid, 0), '身分不符的占用者沒被依 port 送訊號');
  assert.equal((await call('POST', '/api/services/web/stop', { takeover: true })).status, 200);
  await waitFor(() => { try { process.kill(other.pid, 0); return false; } catch { return true; } }, { what: '占 port 的程序被停止' });
  pids.delete(other.pid);
  assert.equal((await call('POST', '/api/services/web/start', { worktree: feat })).status, 200);
  await running('web');
});

test('服務正忙（重啟中）時普通停止回「正在處理中」409：desired 與 worktree 紀錄仍在', async () => {
  const cfgFile = path.join(tmp, 'services.json');
  const p2 = await freePort();
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.services.busy = { port: p2, repo: 'app', cwd: '.', cmd: `node "${FAKESVC}" slow ${p2} "3"` }; // 收到 SIGTERM 後 3 秒才退出：重啟的停止階段會占著服務鎖
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  assert.equal((await call('POST', '/api/services/busy/start', { worktree: feat })).status, 200);
  await running('busy');
  const before = readState().desired.busy;
  assert.equal(before.worktree, feat, '啟動後就有 desired');
  const restarting = call('POST', '/api/services/busy/restart', { worktree: feat });
  await waitFor(async () => (await svc('busy')).busy, { what: 'busy 服務被鎖住' });
  const refused = await call('POST', '/api/services/busy/stop', {});
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /正在處理中/);
  assert.deepEqual(readState().desired.busy, before, '忙碌的 409 不清掉 desired');
  assert.equal((await restarting).status, 200);
  await running('busy');
  assert.equal((await call('POST', '/api/services/busy/stop', {})).status, 200);
  assert.equal(readState().desired.busy, undefined, '正常停止才清 desired');
});

test('恢復途中被使用者停止：排隊中的服務不啟動，也不列入結果（不誤報成已恢復）', async () => {
  await shutdown({ killServices: true });
  fs.rmSync(gateFile); // gate 要等檔案出現才 listen，b 依賴它，所以 b 在排隊
  await boot();
  await waitFor(async () => { const x = (await state()).restore; return x?.state === 'running' && x.keys.includes('b'); }, { what: '恢復進行中' });
  assert.equal((await call('POST', '/api/services/b/stop', {})).status, 200);
  fs.writeFileSync(gateFile, '');
  const r = await restored();
  assert.deepEqual(keysOf(r), ['gate', 'web']);
  assert.ok(r.results.every((x) => x.ok));
  assert.equal((await svc('b')).status, 'stopped');
  assert.equal(readState().desired.b, undefined);
  await running('web'); await running('gate');
});

test('設定關閉：被結束的服務不恢復，但 desired 保留，之後開啟再重啟 devhub 才恢復', async () => {
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: false })).status, 200);
  await shutdown({ killServices: true });
  await boot();
  await new Promise((r) => setTimeout(r, 800));
  assert.equal((await state()).restore, null);
  assert.equal((await svc('web')).status, 'stopped');
  assert.ok(readState().desired.web, '關閉時不清 desired（只有重開機會清）');
  assert.equal((await call('POST', '/api/server/settings', { restoreOnBoot: true })).status, 200);
  await shutdown(); await boot();
  assert.deepEqual(keysOf(await restored()), ['gate', 'web']);
  await running('web'); await running('gate');
});

test('容器引擎沒開：恢復報告留下失敗原因（介面用代碼翻譯），CLI 也看得到；其他服務照常恢復', async () => {
  const bin = path.join(tmp, 'fakebin');
  fs.mkdirSync(bin);
  writeFakeBin(path.join(bin, 'docker'), '#!/usr/bin/env node\nconsole.error("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?");\nprocess.exit(1);\n');
  await shutdown({ killServices: true });
  const conf = JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8'));
  conf.containerEngine = 'docker';
  conf.services.db = { kind: 'container', container: 'db', image: 'postgres:16' };
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify(conf));
  writeState((s) => { s.desired.db = {}; });
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  // DOCKER_HOST 指向遠端：devhub 不會去開本機的 Docker app，測試不影響這台電腦
  await boot({ [pathKey]: `${bin}${path.delimiter}${process.env[pathKey]}`, DOCKER_HOST: 'tcp://127.0.0.1:1' });
  const r = await restored();
  const by = Object.fromEntries(r.results.map((x) => [x.key, x]));
  assert.equal(by.db.ok, false);
  assert.equal(by.db.code, 'engineDown');
  assert.match(by.db.error, /連不上容器引擎 docker/);
  assert.equal(by.web.ok, true, '程序服務不受容器失敗影響');
  const cli = await new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), 'server', 'restore'], { env: { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONFIG: path.join(tmp, 'services.json') } }, (_e, stdout) => resolve(stdout)));
  assert.match(cli, /✖ db：.*連不上容器引擎 docker/);
  assert.ok(readState().desired.db, '失敗的留在 desired，下次啟動再試');
  await running('web'); await running('gate'); // 記下 pid，結束時一併清掉
});
