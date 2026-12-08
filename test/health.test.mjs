// 服務依賴與健康檢查：純函式單元測試＋對真實 devhub.mjs 的整合測試（替代 port、暫存設定、test/testdata/fakesvc.mjs）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDependsOn, dependsOnForStore, normalizeHealthcheck, orderByDeps, probeOnce, createHealthTracker, pollUntil, describeHc } from '../src/shared/health.mjs';
import { validateService } from '../src/server/svc.mjs';
import { runStart } from '../src/shared/lib.mjs';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

// ---------- parseDependsOn ----------
test('parseDependsOn：陣列＝service_started；物件支援字串與 { condition }；空值＝無依賴', () => {
  assert.deepEqual(parseDependsOn(['db', 'cache']), [{ service: 'db', condition: 'service_started' }, { service: 'cache', condition: 'service_started' }]);
  assert.deepEqual(parseDependsOn({ db: 'service_healthy', q: { condition: 'service_started' }, r: {} }), [{ service: 'db', condition: 'service_healthy' }, { service: 'q', condition: 'service_started' }, { service: 'r', condition: 'service_started' }]);
  assert.deepEqual(parseDependsOn(undefined), []);
  assert.deepEqual(parseDependsOn([]), []);
});

test('parseDependsOn：自己、重複、空白、未知與未支援的 condition、錯誤型別都明確報錯', () => {
  assert.throws(() => parseDependsOn(['a'], 'a'), /不可依賴自己/);
  assert.throws(() => parseDependsOn(['a', 'a']), /重複/);
  assert.throws(() => parseDependsOn(['  ']), /不可空白/);
  assert.throws(() => parseDependsOn({ a: { condition: 'service_completed_successfully' } }), /尚不支援 service_completed_successfully/);
  assert.throws(() => parseDependsOn({ a: { condition: 'nope' } }), /condition 只能是/);
  assert.throws(() => parseDependsOn('db'), /必須是服務 key 清單/);
});

test('dependsOnForStore：條件全預設存成陣列，否則存成物件', () => {
  assert.deepEqual(dependsOnForStore(parseDependsOn(['a', 'b'])), ['a', 'b']);
  assert.deepEqual(dependsOnForStore(parseDependsOn({ a: 'service_healthy', b: {} })), { a: { condition: 'service_healthy' }, b: { condition: 'service_started' } });
  assert.equal(dependsOnForStore([]), undefined);
});

// ---------- orderByDeps ----------
const S = (o) => Object.fromEntries(Object.entries(o).map(([k, d]) => [k, d ? { dependsOn: d } : {}]));
test('orderByDeps：依賴先、其餘保留原順序；沒有依賴時順序不變（相容舊設定）', () => {
  assert.deepEqual(orderByDeps(['web', 'api', 'db'], S({ web: ['api'], api: ['db'], db: null })), ['db', 'api', 'web']);
  assert.deepEqual(orderByDeps(['c', 'a', 'b'], S({ a: null, b: null, c: null })), ['c', 'a', 'b']);
});

test('orderByDeps：依賴不在清單內會自動帶入（排在前面）；共用依賴只出現一次', () => {
  assert.deepEqual(orderByDeps(['web', 'admin'], S({ web: ['db'], admin: ['db'], db: null })), ['db', 'web', 'admin']);
});

test('orderByDeps：循環與未知依賴報錯，訊息含路徑', () => {
  assert.throws(() => orderByDeps(['a'], S({ a: ['b'], b: ['c'], c: ['a'] })), /依賴循環：a → b → c → a/);
  assert.throws(() => orderByDeps(['a'], S({ a: ['ghost'] })), /未知的服務：ghost（a 依賴它）/);
  assert.throws(() => orderByDeps(['a'], { a: { dependsOn: { b: { condition: 'x' } } }, b: {} }), /服務 a：.*condition/); // 手寫設定錯誤指出是哪個服務
});

// ---------- normalizeHealthcheck ----------
test('normalizeHealthcheck：http 字串簡寫、物件、tcp、exec 與時間欄位；未設定回傳 undefined', () => {
  assert.equal(normalizeHealthcheck(undefined), undefined);
  assert.equal(normalizeHealthcheck({}), undefined);
  assert.deepEqual(normalizeHealthcheck({ http: '/health' }), { http: { path: '/health' } });
  assert.deepEqual(normalizeHealthcheck({ http: { path: '/h', status: [200, 204] }, intervalSec: '2', retries: 5, startPeriodSec: 10, timeoutSec: 1 }), { http: { path: '/h', status: [200, 204] }, intervalSec: 2, retries: 5, startPeriodSec: 10, timeoutSec: 1 });
  assert.deepEqual(normalizeHealthcheck({ tcp: true }), { tcp: true });
  assert.deepEqual(normalizeHealthcheck({ tcp: 5432 }), { tcp: 5432 });
  assert.deepEqual(normalizeHealthcheck({ exec: ' pg_isready ' }), { exec: 'pg_isready' });
});

test('normalizeHealthcheck：三擇一、path、status、port、時間範圍的錯誤', () => {
  assert.throws(() => normalizeHealthcheck({ intervalSec: 5 }), /http、tcp、exec 其中一種/);
  assert.throws(() => normalizeHealthcheck({ http: '/a', tcp: true }), /其中一種/);
  assert.throws(() => normalizeHealthcheck({ http: 'health' }), /必須以 \//);
  assert.throws(() => normalizeHealthcheck({ http: { path: '/a b' } }), /不可含空白/);
  assert.throws(() => normalizeHealthcheck({ http: { path: '/a', status: 99 } }), /100–599/);
  assert.throws(() => normalizeHealthcheck({ tcp: 70000 }), /1–65535/);
  assert.throws(() => normalizeHealthcheck({ exec: '   ' }), /其中一種|非空白/);
  assert.throws(() => normalizeHealthcheck({ tcp: true, retries: 0 }), /retries 必須是 1 到 20/);
  assert.throws(() => normalizeHealthcheck({ tcp: true, timeoutSec: 61 }), /timeoutSec/);
  assert.throws(() => normalizeHealthcheck('x'), /必須是物件/);
});

// ---------- validateService ----------
test('validateService：dependsOn／healthcheck 寫入標準形；舊設定（沒有這兩欄）輸出不變', () => {
  const base = { api: { path: '/api', port: 1, cwd: '.', cmd: 'x' } };
  const plain = validateService(base, { key: 'web', path: '/web', port: 2, cwd: '.', cmd: 'y' }, { isNew: true });
  assert.ok(!('dependsOn' in plain) && !('healthcheck' in plain));
  const v = validateService(base, { key: 'web', path: '/web', port: 2, cwd: '.', cmd: 'y', dependsOn: { api: 'service_healthy' }, healthcheck: { http: '/ok', retries: 2 } }, { isNew: true });
  assert.deepEqual(v.dependsOn, { api: { condition: 'service_healthy' } });
  assert.deepEqual(v.healthcheck, { http: { path: '/ok' }, retries: 2 });
});

test('validateService：依賴未知服務、形成循環、容器設 healthcheck 都被擋下', () => {
  const base = { api: { path: '/api', port: 1, cwd: '.', cmd: 'x', dependsOn: ['web'] } };
  assert.throws(() => validateService(base, { key: 'web', path: '/web', port: 2, cwd: '.', cmd: 'y', dependsOn: ['ghost'] }, { isNew: true }), /未知的服務：ghost/);
  assert.throws(() => validateService(base, { key: 'web', path: '/web', port: 2, cwd: '.', cmd: 'y', dependsOn: ['api'] }, { isNew: true }), /依賴循環：web → api → web/);
  assert.throws(() => validateService({}, { key: 'pg', kind: 'container', container: 'pg', image: 'postgres', healthcheck: { tcp: true } }, { isNew: true }), /請設定 port/);
  assert.throws(() => validateService({}, { key: 'dc', kind: 'compose', project: 'dc', composeFile: '/c.yml', healthcheck: { exec: 'x' } }, { isNew: true }), /寫在 compose 檔/);
});

// ---------- probeOnce ----------
const listen = (handler) => new Promise((resolve) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s)); });

test('probeOnce http：預設 200–399 通過、500 失敗、指定 status 只認指定值、逾時有明確原因', async () => {
  let code = 200, delay = 0;
  const srv = await listen((req, res) => setTimeout(() => { res.statusCode = req.url === '/h' ? code : 404; res.end(); }, delay));
  const port = srv.address().port, ctx = { port, timeoutMs: 300 };
  try {
    assert.deepEqual(await probeOnce({ http: { path: '/h' } }, ctx), { ok: true });
    code = 302; assert.equal((await probeOnce({ http: { path: '/h' } }, ctx)).ok, true);
    code = 503; assert.deepEqual(await probeOnce({ http: { path: '/h' } }, ctx), { ok: false, error: 'HTTP 503' });
    assert.equal((await probeOnce({ http: { path: '/h', status: [503] } }, ctx)).ok, true);
    code = 200; assert.deepEqual(await probeOnce({ http: { path: '/h', status: 204 } }, ctx), { ok: false, error: 'HTTP 200' });
    assert.deepEqual(await probeOnce({ http: { path: '/nope' } }, ctx), { ok: false, error: 'HTTP 404' });
    delay = 1000; assert.match((await probeOnce({ http: { path: '/h' } }, ctx)).error, /逾時/);
  } finally { srv.closeAllConnections(); srv.close(); }
});

test('probeOnce tcp／exec：連不上、exit code、runExec 丟錯、沒提供 runExec 都回失敗而不丟例外', async () => {
  const srv = await listen((q, r) => r.end());
  const port = srv.address().port;
  try {
    assert.equal((await probeOnce({ tcp: true }, { port, timeoutMs: 300 })).ok, true);
    assert.equal((await probeOnce({ tcp: port }, { port: 1, timeoutMs: 300 })).ok, true); // tcp 可指定別的 port
  } finally { srv.close(); }
  const dead = await freePort();
  assert.match((await probeOnce({ tcp: true }, { port: dead, timeoutMs: 300 })).error, /ECONNREFUSED/);
  assert.deepEqual(await probeOnce({ exec: 'x' }, { port: 1, timeoutMs: 100, runExec: async () => ({ code: 0 }) }), { ok: true });
  assert.deepEqual(await probeOnce({ exec: 'x' }, { port: 1, timeoutMs: 100, runExec: async () => ({ code: 2, out: ' nope\n' }) }), { ok: false, error: 'exit 2：nope' });
  assert.deepEqual(await probeOnce({ exec: 'x' }, { port: 1, timeoutMs: 100, runExec: async () => { throw new Error('boom'); } }), { ok: false, error: 'boom' });
  assert.match((await probeOnce({ exec: 'x' }, { port: 1, timeoutMs: 100 })).error, /無法執行/);
  assert.equal(describeHc({ http: { path: '/h' } }), 'http /h');
  assert.equal(describeHc({ tcp: true }, 80), 'tcp 80');
});

// ---------- createHealthTracker ----------
function mkTracker(results) {
  let t = 0;
  const calls = [];
  const probe = async () => { calls.push(t); return results.shift() ?? { ok: false, error: 'out' }; };
  const tr = createHealthTracker({ probe, now: () => t });
  const step = async (ms, key = 'a', hc = { tcp: true, intervalSec: 1, retries: 2, startPeriodSec: 3 }, run = 'r1') => { t += ms; const v = tr.observe(key, hc, run, {}, 0); await sleep(5); return v; };
  return { tr, step, calls, at: () => t };
}

test('tracker：首次通過前 starting；start_period 內失敗不計次；通過後 healthy；連續失敗達 retries 才 unhealthy；恢復後回 healthy', async () => {
  const { step } = mkTracker([{ ok: false, error: 'e1' }, { ok: false, error: 'e2' }, { ok: true }, { ok: false, error: 'f1' }, { ok: false, error: 'f2' }, { ok: true }]);
  assert.equal((await step(0)).status, 'starting');          // t=0 發出第一次探測（失敗，寬限期內）
  assert.deepEqual((await step(1000)).failures, 0);          // 結果回來：不計次，仍 starting；同時發出第二次
  assert.equal((await step(1000)).status, 'starting');
  assert.equal((await step(1000)).status, 'healthy');        // 第三次通過
  assert.equal((await step(1000)).status, 'healthy');        // 一次失敗（f1）尚未達 retries
  const v = await step(1000);
  assert.equal(v.status, 'unhealthy'); assert.equal(v.lastError, 'f2'); assert.equal(v.failures, 2);
  assert.equal((await step(1000)).status, 'healthy');        // 恢復
});

test('tracker：寬限期過後失敗開始計次；interval 內不重複探測；runId 改變或沒在執行就重置', async () => {
  const { tr, step, calls } = mkTracker([{ ok: false, error: 'x' }, { ok: false, error: 'x' }, { ok: false, error: 'x' }, { ok: false, error: 'x' }]);
  const hc = { tcp: true, intervalSec: 10, retries: 1, startPeriodSec: 5 };
  await step(0, 'a', hc);
  await step(2000, 'a', hc); await step(2000, 'a', hc);       // 間隔 10 秒內不再探測
  assert.equal(calls.length, 1);
  assert.equal((await step(6000, 'a', hc)).status, 'starting'); // t=10000 探測，但結果下次才讀到
  assert.equal((await step(100, 'a', hc)).status, 'unhealthy'); // 失敗發生在寬限期（5 秒）之後 → 計次，retries=1
  assert.equal((await step(0, 'a', hc, 'r2')).status, 'starting'); // 重啟（新 runId）重置
  assert.equal(tr.observe('a', hc, null, {}), null);           // 沒在執行
  assert.equal(tr.observe('a', undefined, 'r2', {}), null);    // 沒設 healthcheck
});

test('tracker：probe 丟例外視為失敗，不會變成未處理的 rejection', async () => {
  const tr = createHealthTracker({ probe: async () => { throw new Error('kaboom'); }, now: () => 0 });
  tr.observe('a', { tcp: true, retries: 1 }, 'r', {}, 0);
  await sleep(10);
  assert.deepEqual([tr.observe('a', { tcp: true, retries: 1 }, 'r', {}, 0).status, tr.observe('a', { tcp: true, retries: 1 }, 'r', {}, 0).lastError], ['unhealthy', 'kaboom']);
});

// ---------- pollUntil / runStart gate ----------
test('pollUntil：通過、逾時帶最後原因、alive 變假立即結束', async () => {
  let n = 0, t = 0;
  const base = { sleep: async (ms) => { t += ms; }, now: () => t };
  assert.deepEqual(await pollUntil(async () => ({ ok: ++n >= 3 }), { ...base, timeoutSec: 10 }), { ok: true });
  const r = await pollUntil(async () => ({ ok: false, why: 'HTTP 503' }), { ...base, timeoutSec: 2 });
  assert.deepEqual(r, { ok: false, why: '2 秒內未通過（HTTP 503）' });
  const d = await pollUntil(async () => ({ ok: false, why: 'x' }), { ...base, timeoutSec: 99, alive: () => false });
  assert.equal(d.died, true);
});

test('runStart：gate 在 start 之前執行；gate 失敗則該服務不啟動且下游被擋下', async () => {
  const log = [];
  const deps = { dependsOn: (k) => ({ web: ['db'], x: ['web'] }[k] || []), start: async (k) => log.push(`start:${k}`), stop: async () => {}, waitUp: async (k) => log.push(`up:${k}`), gate: async (k) => { log.push(`gate:${k}`); if (k === 'web') throw new Error('依賴 db 未達 service_healthy'); } };
  const r = await runStart({ steps: [{ key: 'db', action: 'start' }, { key: 'web', action: 'start' }, { key: 'x', action: 'start' }] }, deps);
  assert.deepEqual(log, ['gate:db', 'start:db', 'up:db', 'gate:web']);
  assert.deepEqual([r.ok, r.failed, r.error], [false, 'web', '依賴 db 未達 service_healthy']);
});

// ---------- 整合：真實 devhub ----------
let tmp, devhub, port, P, flag, release, env, WT;
const req = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', 'X-Devhub-Session': 's1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: b ? JSON.parse(b) : null })); });
  r.on('error', reject); r.end(data);
});
const state = async () => (await req('GET', '/api/state?refresh=1')).json;
const svc = async (k) => (await state()).services.find((s) => s.key === k);
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('等待逾時'); await sleep(200); } };
const jobOf = async (name) => (await until(async () => { const j = (await state()).jobs[name]; return j && j.state !== 'running' ? j : null; }));

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-health-')));
  port = await freePort();
  P = { db: await freePort(), web: await freePort(), api: await freePort(), cyc: await freePort(), p1: await freePort(), p2: await freePort(), down: await freePort() };
  flag = path.join(tmp, 'db-status');
  release = path.join(tmp, 'release');
  const wt = (WT = path.join(tmp, 'repo')); fs.mkdirSync(wt);
  const mk = (p, extra = {}) => ({ path: `/${extra.key || 's'}${p}`, port: p, repo: 'repo', cwd: '.', ...extra });
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({
    services: {
      db: { ...mk(P.db, { key: 'db' }), cmd: `node ${FAKE} http ${P.db} ${flag}`, healthcheck: { http: '/health', intervalSec: 1, retries: 1, startPeriodSec: 3 } },
      web: { ...mk(P.web, { key: 'web' }), cmd: `node ${FAKE} slow ${P.web} 0`, dependsOn: { db: { condition: 'service_healthy' } } },
      api: { ...mk(P.api, { key: 'api' }), cmd: `node ${FAKE} slow ${P.api} 0`, dependsOn: ['db'] },
      p1: { ...mk(P.p1, { key: 'p1' }), cmd: `node ${FAKE} late ${P.p1} ${release}` },
      p2: { ...mk(P.p2, { key: 'p2' }), cmd: `node ${FAKE} late ${P.p2} ${release}` },
      down: { ...mk(P.down, { key: 'down' }), cmd: `node ${FAKE} slow ${P.down} 0`, dependsOn: ['web'] },
      a: { ...mk(P.cyc, { key: 'a' }), cmd: 'true', dependsOn: ['b'] },
      b: { path: '/b', port: P.cyc + 1, repo: 'repo', cwd: '.', cmd: 'true', dependsOn: ['a'] },
    },
    stacks: { Web: ['web'], Both: ['web', 'api'], Par: ['p1', 'p2'], Chain: ['down'], Loop: ['a'] },
  }));
  const data = { repos: [{ id: 'r', displayName: 'repo' }], worktrees: [{ repoId: 'r', path: wt, branch: 'refs/heads/main', isMainWorktree: true }] };
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`);
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_SESSION: 's1', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(async () => hasWorktrees(await state()), { what: 'devhub 啟動並取得 worktree 清單' });
});

after(async () => {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8'));
    for (const p of Object.values(st.procs || {})) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ } }
  } catch { /* 沒有狀態檔 */ }
  devhub?.kill('SIGKILL');
});

// 組合的等待期限只給「要驗證逾時」的測試縮短。其他測試用預設值：否則測試本身的步驟（高負載下 /api/state 很慢）
// 會和 gate 的期限賽跑，依賴還沒被改成健康組合就先逾時失敗。
const shortStackTimeout = (t) => {
  const file = path.join(tmp, 'services.json');
  const set = (stackTimeoutSec) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), stackTimeoutSec }));
  set(6);
  t.after(() => set(undefined));
};

const stopAll = async () => { for (const k of ['down', 'web', 'api', 'db', 'p1', 'p2']) await req('POST', `/api/services/${k}/stop`, {}); };

test('整合：單一服務啟動時依賴沒起來 → 409 並指出依賴與條件；依賴起來但 unhealthy 同樣擋下', async () => {
  fs.writeFileSync(flag, '503');
  let r = await req('POST', '/api/services/web/start', { worktree: WT });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /web 的依賴 db 尚未就緒（service_healthy：port \d+ 未監聽）/);
  assert.equal(r.json.dependencyBlocked, true);
  assert.equal((await req('POST', '/api/services/db/start', { worktree: WT })).status, 200);
  await until(async () => (await svc('db')).status === 'running');
  r = await req('POST', '/api/services/web/start', { worktree: WT });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /service_healthy：http \/health HTTP 503/);
  r = await req('POST', '/api/services/api/start', { worktree: WT }); // api 只要求 service_started：port 起來就可以
  assert.equal(r.status, 200);
  await stopAll();
});

test('整合：持續健康狀態 starting → healthy → unhealthy → healthy，並出現在 /api/state 與 CLI status --json', async () => {
  fs.writeFileSync(flag, '503');
  await req('POST', '/api/services/db/start', { worktree: WT });
  assert.equal((await svc('db')).health, 'starting');
  fs.writeFileSync(flag, '200');
  const ok = await until(async () => { const s = await svc('db'); return s.health === 'healthy' ? s : null; });
  assert.equal(ok.healthError, undefined);
  fs.writeFileSync(flag, '500');
  const bad = await until(async () => { const s = await svc('db'); return s.health === 'unhealthy' ? s : null; });
  assert.equal(bad.healthError, 'HTTP 500');
  const cli = await new Promise((resolve) => { const c = spawn(process.execPath, [BIN, 'status', 'db', '--json'], { env }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', () => resolve(JSON.parse(o))); });
  assert.deepEqual([cli.services[0].health, cli.services[0].healthError], ['unhealthy', 'HTTP 500']);
  fs.writeFileSync(flag, '200');
  await until(async () => (await svc('db')).health === 'healthy');
  assert.equal((await svc('web')).health, undefined); // 沒設 healthcheck：沿用舊行為，不輸出 health
  await stopAll();
});

test('整合：組合啟動依依賴排序並自動帶入依賴；依賴 healthy 前下游不啟動，轉為 healthy 後才啟動', async () => {
  fs.writeFileSync(flag, '503');
  assert.equal((await req('POST', '/api/stacks/Web/start', { worktree: WT })).status, 202);
  await until(async () => (await svc('db')).status === 'running'); // db 沒在組合成員內，仍被帶入
  const webStep = async () => (await state()).jobs.Web.steps.find((s) => s.key === 'web').status;
  await until(async () => (await webStep()) === 'waiting'); // web 的 gate 開始等 db
  await sleep(1500); // 讓 gate 多輪詢幾次
  assert.equal((await svc('web')).status, 'stopped'); // db 還不健康
  assert.equal(await webStep(), 'waiting');
  fs.writeFileSync(flag, '200');
  const job = await jobOf('Web');
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(job.steps.map((s) => s.key), ['db', 'web']);
  assert.equal((await svc('web')).status, 'running');
  await stopAll();
});

test('整合：依賴始終不健康 → 逾時後組合失敗，錯誤指名依賴與原因，下游沒有啟動', async (t) => {
  shortStackTimeout(t);
  fs.writeFileSync(flag, '503');
  await req('POST', '/api/stacks/Both/start', { worktree: WT });
  const job = await jobOf('Both');
  assert.equal(job.state, 'failed');
  assert.match(job.error, /web 未啟動：依賴 db 未達 service_healthy，6 秒內未通過（http \/health HTTP 503）/);
  assert.equal((await svc('web')).status, 'stopped');
  assert.equal((await svc('api')).status, 'running'); // 只依賴 db 的 api 不受 web 失敗影響，照常完成
  await stopAll();
});

test('整合：無依賴的成員平行啟動（前一個還沒就緒，下一個就已啟動）', async () => {
  assert.equal((await req('POST', '/api/stacks/Par/start', { worktree: WT })).status, 202);
  // 放行前兩者都無法就緒，所以同時 waiting 只可能是平行啟動（逐一啟動時第二個會停在 pending）
  await until(async () => (await state()).jobs.Par?.steps.every((s) => s.status === 'waiting'));
  fs.writeFileSync(release, '');
  const job = await jobOf('Par');
  assert.equal(job.state, 'done', job.error);
  await stopAll();
});

test('整合：失敗只擋下游 → 下游 step 為 blocked 並附原因，job.error 列出失敗與被擋下的服務', async (t) => {
  shortStackTimeout(t);
  fs.writeFileSync(flag, '503');
  await req('POST', '/api/stacks/Chain/start', { worktree: WT });
  const job = await jobOf('Chain');
  assert.equal(job.state, 'failed');
  assert.deepEqual(job.steps.map((s) => [s.key, s.status]), [['db', 'up'], ['web', 'failed'], ['down', 'blocked']]);
  assert.match(job.steps[2].error, /依賴 web/);
  assert.match(job.error, /web 未啟動.*因依賴的服務失敗而未執行：down/);
  assert.equal((await svc('down')).status, 'stopped');
  await stopAll();
});

test('整合：手寫設定有循環依賴 → 啟動回 400 並顯示循環路徑；刪除被依賴的服務回 409', async () => {
  const r = await req('POST', '/api/stacks/Loop/start', { worktree: WT });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /依賴循環：a → b → a/);
  const d = await req('DELETE', '/api/services/db');
  assert.equal(d.status, 409);
  assert.match(d.json.error, /被 dependsOn 引用：web、api/);
});
