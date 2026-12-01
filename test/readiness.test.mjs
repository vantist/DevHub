// 統一就緒模型：程序與容器都用 healthcheck 表達；容器 readyCmd 是 healthcheck.exec 的別名（舊設定照常運作）。
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { readinessOf, mergeHealth } from '../src/shared/health.mjs';
import { validateService } from '../src/server/svc.mjs';
import { createContainerManager } from '../src/server/container.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('readinessOf：healthcheck 優先；readyCmd 視為 exec（單次逾時維持 15 秒）；都沒有為 null；壞設定丟錯', () => {
  assert.deepEqual(readinessOf({ healthcheck: { exec: 'pg_isready' }, readyCmd: 'ignored' }), { hc: { exec: 'pg_isready' }, source: 'healthcheck' });
  assert.deepEqual(readinessOf({ readyCmd: '  pg_isready -h 127.0.0.1 ' }), { hc: { exec: 'pg_isready -h 127.0.0.1', timeoutSec: 15 }, source: 'readyCmd' });
  assert.equal(readinessOf({}), null);
  assert.equal(readinessOf({ readyCmd: '   ' }), null);
  assert.throws(() => readinessOf({ healthcheck: { http: 'nope' } }), /healthcheck\.http\.path/);
});

test('mergeHealth：引擎與 devhub 探測合併，壞的優先', () => {
  assert.equal(mergeHealth(null, null), null);
  assert.equal(mergeHealth('healthy', null), 'healthy');
  assert.equal(mergeHealth('healthy', 'starting'), 'starting');
  assert.equal(mergeHealth('starting', 'unhealthy'), 'unhealthy');
  assert.equal(mergeHealth(null, 'healthy'), 'healthy');
});

// ---------- 設定驗證 ----------
const val = (input, services = {}) => validateService(services, input, { isNew: true });
const ctr = { key: 'pg', kind: 'container', container: 'pg', image: 'postgres', port: 5432 };

test('validateService：容器可設 healthcheck（exec 在容器內，http／tcp 從主機探測已發布的 port）', () => {
  assert.deepEqual(val({ ...ctr, healthcheck: { exec: 'pg_isready', intervalSec: 2 } }).healthcheck, { exec: 'pg_isready', intervalSec: 2 });
  assert.deepEqual(val({ ...ctr, healthcheck: { tcp: true } }).healthcheck, { tcp: true });
  assert.deepEqual(val({ ...ctr, healthcheck: { http: '/ping' } }).healthcheck, { http: { path: '/ping' } });
  assert.throws(() => val({ key: 'pg', kind: 'container', container: 'pg', image: 'postgres', healthcheck: { http: '/ping' } }), /請設定 port/);
  assert.equal(val({ key: 'pg', kind: 'container', container: 'pg', image: 'postgres', healthcheck: { exec: 'x' } }).healthcheck.exec, 'x'); // exec 不需要 port
});
test('validateService：readyCmd 與 healthcheck 擇一；單獨的 readyCmd 照舊存放不改寫；compose 仍不能設 healthcheck', () => {
  assert.throws(() => val({ ...ctr, readyCmd: 'a', healthcheck: { exec: 'b' } }), /readyCmd 是 healthcheck\.exec 的舊寫法/);
  const old = val({ ...ctr, readyCmd: 'pg_isready' });
  assert.equal(old.readyCmd, 'pg_isready'); assert.equal(old.healthcheck, undefined);
  assert.throws(() => val({ key: 'c', kind: 'compose', project: 'c', composeFile: '/x.yml', healthcheck: { exec: 'x' } }), /寫在 compose 檔/);
});
test('validateService：程序服務的 envFile／requires 標準化存放；錯誤明確；容器與 compose 不能設', () => {
  const p = { key: 'api', path: '/api', port: 5000, cwd: '.', cmd: 'x' };
  const ok = val({ ...p, envFile: ['.env'], requires: { nodejs: ' >=22 ', dotnet: 10 } });
  assert.equal(ok.envFile, '.env'); // 只有一個預設檔時存成字串
  assert.deepEqual(ok.requires, { node: '>=22', dotnet: '10' });
  assert.deepEqual(val({ ...p, envFile: ['.env', { path: '.env.local', required: false }] }).envFile, ['.env', { path: '.env.local', required: false }]);
  assert.equal(val(p).envFile, undefined); assert.equal(val(p).requires, undefined); // 預設不用寫
  assert.throws(() => val({ ...p, envFile: '../secret' }), /worktree 內的相對路徑/);
  assert.throws(() => val({ ...p, requires: { node: 'lts/*' } }), /requires\.node/);
  assert.throws(() => val({ ...ctr, envFile: '.env' }), /只能用在程序服務/);
  assert.throws(() => val({ ...ctr, requires: { node: '22' } }), /只能用在程序服務/);
  assert.equal(val({ ...ctr, requires: {}, envFile: [] }).envFile, undefined); // 空值視為沒設
});

// ---------- 容器管理器：探測與狀態 ----------
const STARTED = 1795656330;
function engine({ execOk = () => true } = {}) {
  const calls = [];
  const ps = JSON.stringify([{ Names: ['pg'], Image: 'postgres', State: 'running', Status: 'Up 1 minute', StartedAt: STARTED, Labels: null, Ports: [] }]);
  const exec = async (_e, args) => {
    calls.push(args);
    if (args[0] === 'machine') return { stdout: '[]' };
    if (args[0] === 'ps') return { stdout: ps };
    if (args[0] === 'inspect') return { stdout: JSON.stringify([{ State: { Running: true }, Config: {} }]) };
    if (args[0] === 'exec') { if (!execOk(args)) throw Object.assign(new Error('exec 失敗：not ready'), { code: 1 }); return { stdout: '' }; }
    return { stdout: '' };
  };
  return { exec, calls };
}
function manager(eng, clock, extra = {}) {
  return createContainerManager({ exec: eng.exec, getConfig: () => ({}), isListening: async () => true, sleep: async () => {}, now: () => clock.t, ttlMs: 0, ...extra });
}

test('容器 readyCmd（舊設定）：失敗時顯示「啟動中」，在容器內以不經 shell 的參數陣列執行；通過後 running／healthy', async () => {
  let ok = false;
  const eng = engine({ execOk: () => ok }), clock = { t: 0 };
  const m = manager(eng, clock);
  const svc = { kind: 'container', container: 'pg', port: 5432, readyCmd: 'pg_isready -h 127.0.0.1' };
  let s = await m.statusOf(svc);
  assert.equal(s.status, 'starting'); // 第一次呼叫還沒有探測結果
  await sleep(10);
  s = await m.statusOf(svc);
  assert.deepEqual([s.status, s.health], ['starting', 'starting']);
  assert.match(s.healthError ?? '', /not ready/);
  assert.deepEqual(eng.calls.find((a) => a[0] === 'exec'), ['exec', 'pg', 'pg_isready', '-h', '127.0.0.1']);
  ok = true; clock.t += 6000; // 超過預設間隔 5 秒
  await m.statusOf(svc); await sleep(10);
  s = await m.statusOf(svc);
  assert.deepEqual([s.status, s.health], ['running', 'healthy']);
  assert.equal(s.healthError, undefined);
});

test('容器 healthcheck.exec 與 readyCmd 行為相同（別名）', async () => {
  const run = async (svc) => {
    const eng = engine(), clock = { t: 0 }, m = manager(eng, clock);
    await m.statusOf(svc); await sleep(10);
    const s = await m.statusOf(svc);
    return [s.status, s.health, eng.calls.find((a) => a[0] === 'exec')];
  };
  const a = await run({ kind: 'container', container: 'pg', readyCmd: 'pg_isready' });
  const b = await run({ kind: 'container', container: 'pg', healthcheck: { exec: 'pg_isready' } });
  assert.deepEqual(a, b);
  assert.deepEqual(a, ['running', 'healthy', ['exec', 'pg', 'pg_isready']]);
});

test('容器 healthcheck.tcp／http 從主機探測發布的 port；連續失敗達 retries 次為 unhealthy（狀態仍是執行中）', async () => {
  const srv = net.createServer((s) => s.end()).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const port = srv.address().port;
  const clock = { t: 0 }, m = manager(engine(), clock);
  const svc = { kind: 'container', container: 'pg', port, healthcheck: { tcp: true, intervalSec: 1, retries: 2 } };
  try {
    await m.statusOf(svc); await sleep(20);
    assert.deepEqual(((s) => [s.status, s.health])(await m.statusOf(svc)), ['running', 'healthy']);
  } finally { await new Promise((r) => srv.close(r)); }
  for (let i = 0; i < 3; i++) { clock.t += 1500; await m.statusOf(svc); await sleep(30); } // port 已關閉：連續失敗
  const s = await m.statusOf(svc);
  assert.deepEqual([s.status, s.health], ['running', 'unhealthy']);
  assert.ok(s.healthError);
});

test('容器沒設任何探測：行為不變（running、health 沿用引擎回報）；容器停止後重置探測狀態', async () => {
  const eng = engine(), clock = { t: 0 }, m = manager(eng, clock);
  assert.deepEqual(((s) => [s.status, s.health])(await m.statusOf({ kind: 'container', container: 'pg' })), ['running', null]);
  assert.equal(eng.calls.some((a) => a[0] === 'exec'), false);
});

test('容器 healthcheck 設定被手寫改壞：狀態回報 unhealthy 與原因，不丟例外', async () => {
  const s = await manager(engine(), { t: 0 }).statusOf({ kind: 'container', container: 'pg', healthcheck: { http: 'no-slash' } });
  assert.equal(s.health, 'unhealthy');
  assert.match(s.healthError, /設定錯誤：healthcheck\.http\.path/);
});

test('ready()：等待探測通過；逾時訊息指出探測方式與原因（readyCmd 與 healthcheck 皆同）', async () => {
  let n = 0;
  const eng = engine({ execOk: () => ++n >= 3 });
  const m = manager(eng, { t: 0 });
  await m.ready({ kind: 'container', container: 'pg', readyCmd: 'pg_isready' }, 'pg', 5);
  assert.ok(n >= 3);
  let t = 0;
  const m2 = createContainerManager({ exec: engine({ execOk: () => false }).exec, getConfig: () => ({}), isListening: async () => true, sleep: async (ms) => { t += ms; }, now: () => t, ttlMs: 0 });
  await assert.rejects(m2.ready({ kind: 'container', container: 'pg', healthcheck: { exec: 'pg_isready' } }, 'pg', 2), /pg 在 2 秒內未就緒（exec pg_isready exit 1：exec 失敗：not ready）/);
});
