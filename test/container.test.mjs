import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeName, isImageRef, resolveEngine, splitCommand, A, parseInspect, parsePs, composeMembers, containerStatus, composeStatus, parseMachines, evaluateReady, evaluateComposeReady, waitReady, stopContainers, createContainerManager, CONTAINER_WT } from '../src/server/container.mjs';
import { validateService } from '../src/server/svc.mjs';
import { stackStatus } from '../src/ui/stackstate.mjs';
import { expandStack, planStart, planRestart } from '../src/shared/lib.mjs';

const INSPECT_RUNNING = JSON.stringify([{ State: { Running: true, Paused: false, StartedAt: '2026-11-26T09:25:30.706285173+08:00', Health: { Status: 'healthy' } }, Config: { Healthcheck: { Test: ['CMD', 'true'] } } }]);
const INSPECT_STOPPED = JSON.stringify([{ State: { Running: false, StartedAt: '2026-11-26T09:25:30.706285173+08:00' }, Config: {} }]);

test('名稱驗證：只允許 [A-Za-z0-9_.-]，不可以 - 開頭或含空白、斜線、分號', () => {
  for (const ok of ['some-postgres', 'a', 'my_app.1', '0abc']) assert.equal(isSafeName(ok), true, ok);
  for (const bad of ['', '-rf', '--privileged', 'a b', 'a/b', 'a;rm', 'a$(x)', 'a\nb', '名稱', 'x'.repeat(129), null, 5]) assert.equal(isSafeName(bad), false, String(bad));
  assert.equal(isImageRef('docker.io/library/postgres:latest'), true);
  assert.equal(isImageRef('-v'), false);
  assert.equal(isImageRef('a b'), false);
});

test('引擎：預設 podman、可改 docker，其他值丟錯', () => {
  assert.equal(resolveEngine({}), 'podman');
  assert.equal(resolveEngine({ containerEngine: 'docker' }), 'docker');
  assert.throws(() => resolveEngine({ containerEngine: 'rm' }), /podman 或 docker/);
});

test('參數陣列：每個指令都是獨立參數，名稱不會被 shell 解讀', () => {
  assert.deepEqual(A.stop(['a', 'b'], 10), ['stop', '-t', '10', 'a', 'b']);
  assert.deepEqual(A.kill(['a']), ['kill', 'a']);
  assert.deepEqual(A.logs('db', 200), ['logs', '-f', '--tail', '200', 'db']);
  assert.deepEqual(A.run('db', 'img:1', ['-p', '5432:5432', '-e', 'A=b c']), ['run', '-d', '--name', 'db', '-p', '5432:5432', '-e', 'A=b c', 'img:1']);
  assert.deepEqual(A.composeUp('proj', '/w/c.yml'), ['compose', '-p', 'proj', '-f', '/w/c.yml', 'up', '-d']);
  assert.deepEqual(A.composeLogs('proj', '/w/c.yml', 50), ['compose', '-p', 'proj', '-f', '/w/c.yml', 'logs', '-f', '--tail', '50']);
  assert.deepEqual(A.exec('db', splitCommand('pg_isready -h 127.0.0.1 -p 5432')), ['exec', 'db', 'pg_isready', '-h', '127.0.0.1', '-p', '5432']);
  assert.deepEqual(splitCommand('  '), []);
  // 惡意字串只會成為單一參數，不會被拆開
  assert.deepEqual(A.start('a; rm -rf /'), ['start', 'a; rm -rf /']);
});

test('parseInspect：執行中（含健康檢查與 StartedAt）、已停止、不存在、壞輸入', () => {
  const r = parseInspect(INSPECT_RUNNING);
  assert.deepEqual({ ...r, startedAt: typeof r.startedAt }, { exists: true, state: 'running', health: 'healthy', hasHealthcheck: true, startedAt: 'number', labels: {} });
  assert.equal(new Date(r.startedAt).toISOString(), '2026-11-26T01:25:30.706Z');
  assert.deepEqual(parseInspect(INSPECT_STOPPED), { exists: true, state: 'stopped', health: null, hasHealthcheck: false, startedAt: null, labels: {} });
  assert.equal(parseInspect('[]').exists, false);
  assert.equal(parseInspect(JSON.stringify([{ State: { Running: true, Paused: true } }])).state, 'paused');
  assert.equal(parseInspect(JSON.stringify([{ State: { Running: true, Health: { Status: 'unhealthy' } } }])).health, 'unhealthy');
  assert.equal(parseInspect(JSON.stringify([{ State: { Running: true }, Config: { Healthcheck: { Test: ['NONE'] } } }])).hasHealthcheck, false);
  assert.throws(() => parseInspect('not json'), /不是 JSON/);
});

const PS = JSON.stringify([
  { Names: ['some-postgres'], Image: 'postgres:latest', State: 'running', Status: 'Up 6 hours (healthy)', StartedAt: 1795656330, Labels: null, Ports: [{ host_port: 5432, container_port: 5432 }] },
  { Names: ['proj-api-1'], Image: 'api', State: 'running', Status: 'Up 2 minutes (health: starting)', StartedAt: 1795656400, Labels: { 'com.docker.compose.project': 'proj' }, Ports: [] },
  { Names: ['proj-db-1'], Image: 'db', State: 'exited', Status: 'Exited (0) 1 hour ago', StartedAt: 1795650000, Labels: { 'io.podman.compose.project': 'proj' }, Ports: null },
]);

test('parsePs：podman JSON 陣列；已停止的容器不帶 startedAt；健康標記與 compose 標籤', () => {
  const rows = parsePs(PS);
  assert.equal(rows.length, 3);
  assert.deepEqual([rows[0].health, rows[0].startedAt, rows[0].ports], ['healthy', 1795656330000, [5432]]);
  assert.equal(rows[1].health, 'starting');
  assert.equal(rows[2].startedAt, null);
  assert.deepEqual(composeMembers(rows, 'proj').map((r) => r.names[0]), ['proj-api-1', 'proj-db-1']);
  assert.deepEqual(parsePs(''), []);
  assert.throws(() => parsePs('oops'), /不是 JSON/);
});

test('parsePs：docker 逐行 JSON（Names 為字串、Labels 為 k=v 字串、Ports 為字串）', () => {
  const text = [{ Names: 'web', State: 'running', Status: 'Up 1 minute (unhealthy)', Labels: 'a=b,com.docker.compose.project=p', Ports: '0.0.0.0:8080->80/tcp' }].map((r) => JSON.stringify(r)).join('\n');
  const [r] = parsePs(text);
  assert.deepEqual([r.names, r.health, r.labels['com.docker.compose.project'], r.ports], [['web'], 'unhealthy', 'p', [8080]]);
});

test('containerStatus：不存在／已停止／執行中／port 或健康檢查未過 → starting', () => {
  const [pg, api] = parsePs(PS);
  assert.deepEqual(containerStatus(undefined), { status: 'stopped', health: null, startedAt: null, exists: false });
  assert.equal(containerStatus({ ...pg, state: 'exited' }).status, 'stopped');
  assert.equal(containerStatus(pg).status, 'running');
  assert.equal(containerStatus(pg, { portUp: false }).status, 'starting');
  assert.equal(containerStatus(api).status, 'starting');
  assert.equal(containerStatus(pg).startedAt, 1795656330000);
});

test('composeStatus：依成員彙總 n/m；執行時間取最早的 StartedAt', () => {
  const [, api, db] = parsePs(PS);
  assert.deepEqual(composeStatus([]).status, 'stopped');
  assert.deepEqual(composeStatus([db]), { status: 'stopped', health: null, startedAt: null, members: { running: 0, total: 1 } });
  const part = composeStatus([{ ...api, health: null }, db]);
  assert.deepEqual([part.status, part.members], ['partial', { running: 1, total: 2 }]);
  const all = composeStatus([{ ...api, health: null, startedAt: 5000 }, { ...db, state: 'running', startedAt: 3000 }]);
  assert.deepEqual([all.status, all.startedAt], ['running', 3000]);
  assert.equal(composeStatus([api]).status, 'starting');
});

test('parseMachines：取 Name／Running；壞輸入視為沒有 machine', () => {
  assert.deepEqual(parseMachines(JSON.stringify([{ Name: 'podman-machine-default*', Running: true, Starting: false }])), [{ name: 'podman-machine-default', running: true, starting: false }]);
  assert.deepEqual(parseMachines('boom'), []);
});

test('evaluateReady：依序檢查存在、執行中、健康檢查、port、readyCmd（readyCmd 最後才跑）', async () => {
  const base = { exists: true, state: 'running', hasHealthcheck: false, health: null };
  assert.deepEqual(await evaluateReady({ info: { exists: false }, portUp: true }), { fatal: '容器不存在' });
  assert.match((await evaluateReady({ info: { ...base, state: 'stopped' } })).fatal, /啟動後結束/);
  assert.match((await evaluateReady({ info: { ...base, hasHealthcheck: true, health: 'starting' } })).why, /健康檢查 starting/);
  assert.match((await evaluateReady({ info: base, port: 5432, portUp: false })).why, /5432/);
  let ran = 0;
  const readyOk = async () => { ran++; return ran > 1; };
  assert.equal((await evaluateReady({ info: base, port: 5432, portUp: false, readyOk })).ok, false);
  assert.equal(ran, 0); // port 還沒通就不跑 readyCmd
  assert.equal((await evaluateReady({ info: base, port: 5432, portUp: true, readyOk })).why, 'readyCmd 尚未通過');
  assert.equal((await evaluateReady({ info: base, port: 5432, portUp: true, readyOk })).ok, true);
  assert.equal((await evaluateReady({ info: base })).ok, true);
});

test('evaluateComposeReady：成員全執行且健康、port 通才就緒', () => {
  const [, api, db] = parsePs(PS);
  assert.match(evaluateComposeReady({ members: [] }).fatal, /找不到/);
  assert.match(evaluateComposeReady({ members: [api, db] }).why, /1\/2/);
  assert.match(evaluateComposeReady({ members: [api] }).why, /健康檢查 starting/);
  assert.equal(evaluateComposeReady({ members: [{ ...api, health: 'healthy' }], port: 80, portUp: false }).ok, false);
  assert.equal(evaluateComposeReady({ members: [{ ...api, health: null }], port: 80, portUp: true }).ok, true);
});

test('waitReady：輪詢到就緒；fatal 立即丟錯；逾時帶最後原因', async () => {
  let t = 0; const now = () => t, sleep = async (ms) => { t += ms; };
  let n = 0;
  await waitReady({ check: async () => ({ ok: ++n >= 3 }), timeoutSec: 10, label: 'db', sleep, now });
  assert.equal(n, 3);
  await assert.rejects(waitReady({ check: async () => ({ fatal: '容器不存在' }), timeoutSec: 10, label: 'db', sleep, now }), /db：容器不存在/);
  await assert.rejects(waitReady({ check: async () => ({ ok: false, why: 'port 5432 尚未監聽' }), timeoutSec: 2, label: 'db', sleep, now }), /2 秒內未就緒（port 5432 尚未監聽）/);
});

test('stopContainers：stop -t N；強制時改送 kill，stop 因而返回也不算失敗', async () => {
  const calls = [];
  let release;
  const exec = (args) => { calls.push(args); return args[0] === 'stop' ? new Promise((r) => { release = r; }) : Promise.resolve({}); };
  const ctl = { force: false };
  const p = stopContainers({ exec, names: ['a'], timeoutSec: 10, ctl, pollMs: 5 });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(calls, [['stop', '-t', '10', 'a']]);
  ctl.force = true;
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls[1], ['kill', 'a']);
  release({});
  assert.deepEqual(await p, { forced: true });
  // 沒強制時 stop 失敗要丟出
  await assert.rejects(stopContainers({ exec: async () => { throw new Error('boom'); }, names: ['a'], timeoutSec: 1 }), /boom/);
});

// ---------- 管理器（mock exec；絕不碰真的 podman machine） ----------
function mockEngine({ machine = { running: true }, ps = '[]', failStart = false, infoFailures = 0 } = {}) {
  const calls = [];
  const m = machine ? { ...machine } : null;
  let info = infoFailures;
  const exec = async (engine, args) => {
    calls.push([engine, ...args]);
    const k = args.join(' ');
    if (k.startsWith('machine list')) return { stdout: m === null ? '[]' : JSON.stringify([{ Name: 'pm', Running: m.running, Starting: false }]) };
    if (k.startsWith('machine start')) { if (failStart) throw new Error('machine start 失敗：vm 起不來'); m.running = true; return { stdout: '' }; }
    if (k.startsWith('machine stop')) { m.running = false; return { stdout: '' }; }
    if (k.startsWith('info')) { if (info-- > 0) throw new Error('Cannot connect'); return { stdout: '{}' }; }
    if (k.startsWith('ps')) return { stdout: ps };
    if (k.startsWith('inspect')) throw new Error('inspect 失敗：no such object');
    return { stdout: '' };
  };
  return { exec, calls, m };
}
const mgr = (eng, cfg = {}, extra = {}) => createContainerManager({ exec: eng.exec, getConfig: () => cfg, isListening: async () => true, sleep: async () => {}, ttlMs: 0, ...extra });

test('machine 未執行：啟動容器前自動 machine start 並等引擎就緒（mock）', async () => {
  const eng = mockEngine({ machine: { running: false }, infoFailures: 2 });
  await mgr(eng).start({ kind: 'container', container: 'db', image: 'img' });
  const seq = eng.calls.map((c) => c.slice(1, 3).join(' '));
  assert.ok(seq.indexOf('machine start') < seq.indexOf('run -d'), seq.join(' | '));
  assert.equal(eng.calls.filter((c) => c[1] === 'info').length, 3); // 前兩次失敗、第三次成功才往下
  assert.deepEqual(eng.calls.find((c) => c[1] === 'run'), ['podman', 'run', '-d', '--name', 'db', 'img']);
});

test('machine 已在執行：不會再呼叫 machine start', async () => {
  const eng = mockEngine();
  await mgr(eng).start({ kind: 'container', container: 'db', image: 'img' });
  assert.equal(eng.calls.some((c) => c[1] === 'machine' && c[2] === 'start'), false);
});

test('machine 啟動失敗：中止並帶原因，不會嘗試啟動容器', async () => {
  const eng = mockEngine({ machine: { running: false }, failStart: true });
  await assert.rejects(mgr(eng).start({ kind: 'container', container: 'db', image: 'img' }), /podman machine 啟動失敗：.*vm 起不來/);
  assert.equal(eng.calls.some((c) => c[1] === 'run' || c[1] === 'start'), false);
});

test('machine 啟動後引擎一直未就緒：逾時中止', async () => {
  const eng = mockEngine({ machine: { running: false }, infoFailures: 99 });
  let t = 0;
  await assert.rejects(mgr(eng, {}, { now: () => (t += 60_000), machineTimeoutMs: 120_000 }).start({ kind: 'container', container: 'db', image: 'img' }), /未就緒/);
});

test('machine 未執行時不呼叫 ps（容器視為停止）；沒有 machine 概念（Linux）直接查', async () => {
  const eng = mockEngine({ machine: { running: false } });
  const s = await mgr(eng).statusOf({ kind: 'container', container: 'db' });
  assert.equal(s.status, 'stopped');
  assert.equal(eng.calls.some((c) => c[1] === 'ps'), false);
  const linux = mockEngine({ machine: null, ps: PS });
  assert.equal((await mgr(linux).statusOf({ kind: 'container', container: 'some-postgres' })).status, 'running');
});

test('已存在的容器用 start、不存在且沒有 image 時拒絕建立', async () => {
  const eng = mockEngine();
  eng.exec = ((orig) => async (e, a) => (a[0] === 'inspect' ? { stdout: INSPECT_STOPPED } : orig(e, a)))(eng.exec);
  const m = mgr(eng);
  await m.start({ kind: 'container', container: 'db', image: 'img' });
  assert.deepEqual(eng.calls.filter((c) => c[1] === 'start' && c.length === 3), [['podman', 'start', 'db']]);
  const none = mockEngine();
  await assert.rejects(mgr(none).start({ kind: 'container', container: 'db' }), /沒有設定 image/);
});

test('docker 引擎：改用 docker 呼叫，且不管理 machine', async () => {
  const eng = mockEngine();
  await mgr(eng, { containerEngine: 'docker' }).start({ kind: 'container', container: 'db', image: 'img' });
  assert.ok(eng.calls.every((c) => c[0] === 'docker'));
  assert.equal(eng.calls.some((c) => c[1] === 'machine'), false);
});

// ---------- 設定驗證與組合 ----------
const EXIST = { a: { path: '/a', port: 5001, cmd: 'x' }, pg: { kind: 'container', container: 'some-postgres', port: 5432 } };
const val = (input, opt = {}) => validateService(EXIST, input, { isNew: true, orcaRepos: ['r1'], ...opt });

test('validateService：container 的路由選填，只要 port 也可以；名稱與 image 驗證', () => {
  assert.deepEqual(val({ key: 'db2', kind: 'container', container: 'my-db', port: 5433, image: 'postgres:16', createArgs: ['-p', '5433:5432'], readyCmd: 'pg_isready' }),
    { kind: 'container', container: 'my-db', image: 'postgres:16', createArgs: ['-p', '5433:5432'], readyCmd: 'pg_isready', port: 5433 });
  assert.deepEqual(val({ key: 'bare', kind: 'container', container: 'x' }), { kind: 'container', container: 'x' });
  assert.deepEqual(val({ key: 'web', kind: 'container', container: 'w', path: '/w', port: 8080 }), { kind: 'container', container: 'w', path: '/w', stripPrefix: false, port: 8080 });
  assert.throws(() => val({ key: 'x', kind: 'container', container: '-rm' }), /容器名稱/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'a b' }), /容器名稱/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'some-postgres' }), /與服務 pg 重複/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'c', port: 5432 }), /port 與服務 pg 衝突/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'c', path: '/c' }), /path 就必須有 port/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'c', image: '--privileged' }), /image/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'c', createArgs: ['-p'] }), /就要有 image 或 build/);
  assert.throws(() => val({ key: 'x', kind: 'container', container: 'c', image: 'i', createArgs: 'not-array' }), /文字陣列/);
  assert.throws(() => val({ key: 'x', kind: 'weird' }), /kind 只能是/);
});

test('validateService：compose 需專案名稱與 compose 檔；有 repo 用 worktree 內相對路徑、沒有則絕對路徑', () => {
  assert.deepEqual(val({ key: 'c1', kind: 'compose', project: 'proj', composeFile: 'deploy/compose.yml', repo: 'r1' }), { kind: 'compose', project: 'proj', composeFile: 'deploy/compose.yml', repo: 'r1' });
  assert.deepEqual(val({ key: 'c2', kind: 'compose', project: 'proj', composeFile: '/abs/compose.yml' }), { kind: 'compose', project: 'proj', composeFile: '/abs/compose.yml' });
  assert.throws(() => val({ key: 'c', kind: 'compose', project: 'p;x', composeFile: '/a' }), /專案名稱/);
  assert.throws(() => val({ key: 'c', kind: 'compose', project: 'p', composeFile: '../x.yml', repo: 'r1' }), /相對路徑/);
  assert.throws(() => val({ key: 'c', kind: 'compose', project: 'p', composeFile: 'rel.yml' }), /絕對路徑/);
  assert.throws(() => val({ key: 'c', kind: 'compose', project: 'p', composeFile: '' }), /composeFile/);
});

test('組合含容器：展開順序保留（postgres 排在服務前）；容器沒有 worktree 之分', () => {
  const stacks = { 'Demo API': ['postgres', 'demoapi'] };
  assert.deepEqual(expandStack(stacks, 'Demo API'), ['postgres', 'demoapi']);
  // 規劃：容器以 CONTAINER_WT 當 worktree，已在執行 → 同 worktree 略過；沒跑 → 依序 start（postgres 在前）
  const want = { postgres: CONTAINER_WT, demoapi: '/wt/iam' };
  assert.deepEqual(planStart({ keys: ['postgres', 'demoapi'], want, running: { postgres: CONTAINER_WT } }).steps.map((s) => [s.key, s.action, s.reason]), [['postgres', 'skip', 'same-worktree'], ['demoapi', 'start', undefined]]);
  assert.deepEqual(planStart({ keys: ['postgres', 'demoapi'], want, running: {} }).steps.map((s) => s.action), ['start', 'start']);
  // 全部重啟：容器也重啟；被其他執行中組合使用時沿用衝突保護
  assert.deepEqual(planRestart({ keys: ['postgres'], want, running: { postgres: CONTAINER_WT } }).steps.map((s) => s.action), ['restart']);
  const other = planRestart({ keys: ['postgres'], want, running: { postgres: CONTAINER_WT }, otherStacks: { Other: ['postgres'] } });
  assert.equal(other.conflicts.length, 1);
  assert.equal(planRestart({ keys: ['postgres'], want, running: { postgres: CONTAINER_WT }, otherStacks: { Other: ['postgres'] }, resolutions: { postgres: 'keep' } }).steps[0].action, 'skip');
});

test('stackStatus：容器執行中算一個執行中成員，且不做 worktree 不一致比對；compose 部分執行不算 up', () => {
  const members = [
    { key: 'postgres', kind: 'container', status: 'running', runningWorktree: CONTAINER_WT },
    { key: 'demoapi', kind: 'process', status: 'running', runningWorktree: '/wt/old' },
    { key: 'stack', kind: 'compose', status: 'partial', runningWorktree: CONTAINER_WT },
  ];
  const ss = stackStatus(members, { postgres: '/wt/x', demoapi: '/wt/new', stack: '/wt/x' });
  assert.deepEqual([ss.state, ss.running, ss.total, ss.missing], ['partial', 2, 3, 1]);
  assert.deepEqual(ss.mismatched, [{ key: 'demoapi', current: '/wt/old' }]);
});
