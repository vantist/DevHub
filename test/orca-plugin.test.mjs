// Orca plugin：指令流程、狀態列、開啟介面的退路、側欄資料、填字給 agent、MCP 進入點；以假的 Orca API 與 CLI 測試。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPlugin, failReason, pickLang, parseEnv, externalOpener, writeMcpShim, mcpShimPath } from '../orca/worker.mjs';
import { overview, oneLine, auditView, systemView } from '../orca/model.mjs';
import { createAsker } from '../orca/agent.mjs';
import { createJobs, ACTIONS, KEEP, pollPlan, REFRESH_MS, JOB_MS } from '../orca/jobs.mjs';
import { STRINGS } from '../orca/i18n.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 假的 Orca 與外部相依；state.up 代表伺服器有沒有在執行。 */
function setup({ up = false, orcaOk = true, requireToken = false, ...deps } = {}) {
  const state = { up }, calls = [], host = [];
  const plugin = createPlugin(
    { host: { call: async (method, params) => { host.push([method, params]); } }, log: () => {} },
    {
      getEnv: async () => ({ DEVHUB_URL: 'http://127.0.0.1:4991', DEVHUB_CONFIG: '/nonexistent/services.json' }),
      find: () => '/usr/bin/node',
      orcaBin: () => '/usr/bin/orca',
      probeFn: async () => (state.up ? { kind: 'devhub', info: null } : { kind: 'none' }),
      cli: async (_node, _env, args) => {
        calls.push(args.join(' '));
        if (args[1] === 'start') state.up = true;
        if (args[1] === 'stop') state.up = false;
        return { ok: true, requireToken };
      },
      run: async ({ cmd, args }) => { calls.push([cmd, ...args].join(' ')); return { ok: cmd !== '/usr/bin/orca' || orcaOk }; },
      locale: 'zh-TW', platform: 'darwin', ...deps,
    },
  );
  const tones = () => host.filter(([m]) => m === 'statusBar.update').map(([, p]) => p.tone);
  return { plugin, calls, host, tones, state };
}

test('開啟：沒在執行先啟動，再用 orca tab create 開分頁', async () => {
  const s = setup();
  assert.equal(await s.plugin.commands['devhub.open'](), '已開啟 devhub');
  assert.deepEqual(s.calls, ['server start', 'server token', '/usr/bin/orca tab create --url http://127.0.0.1:4991/ --focus --json']);
  assert.deepEqual(s.tones(), ['accent', 'success']);
});

test('開啟：Orca 分頁開不起來就用外部瀏覽器；啟用 token 時網址不帶 token，只附說明', async () => {
  const s = setup({ up: true, orcaOk: false, requireToken: true });
  const msg = await s.plugin.commands['devhub.open']();
  assert.match(msg, /外部瀏覽器/);
  assert.match(msg, /devhub server token url/);
  assert.equal(s.calls.at(-1), 'open http://127.0.0.1:4991/');
  assert.ok(!s.calls.join(' ').includes('token='));
});

test('停止與狀態列', async () => {
  const s = setup({ up: true });
  await s.plugin.refresh();
  await s.plugin.commands['devhub.stop']();
  assert.deepEqual(s.tones(), ['success', 'accent', 'neutral']);
});

test('CLI 失敗或沒有 node：回傳原因，不丟例外', async () => {
  const fail = setup({ cli: async () => { throw new Error('port 被占用'); } });
  assert.equal(await fail.plugin.commands['devhub.start'](), 'devhub 失敗：port 被占用');
  const noNode = setup({ find: () => null });
  assert.match(await noNode.plugin.commands['devhub.start'](), /找不到 node/);
});

test('超過回覆時限先回應，完成後用通知；進行中不重複執行', async () => {
  let release;
  const s = setup({ replyMs: 5, cli: () => new Promise((r) => { release = r; }) });
  assert.match(await s.plugin.commands['devhub.start'](), /完成後會通知/);
  assert.match(await s.plugin.commands['devhub.stop'](), /還在進行/);
  release({ ok: true });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(s.host.find(([m]) => m === 'notifications.show')?.[1], { title: 'devhub', body: 'devhub 已啟動' });
});

test('autoStart 關閉（預設）時啟用 plugin 不啟動伺服器', async () => {
  const s = setup();
  await s.plugin.boot();
  s.plugin.dispose();
  assert.deepEqual(s.calls, []);
});

test('語系、login shell 環境解析、外部瀏覽器指令', () => {
  assert.deepEqual(['zh-CN', 'ja-JP', 'ko', 'fr-FR', undefined].map(pickLang), ['zh-TW', 'ja', 'ko', 'en', 'en']);
  assert.deepEqual(parseEnv('rc 雜訊\n__M__A=1\0B=x=y\0', '__M__'), { A: '1', B: 'x=y' });
  assert.equal(parseEnv('沒有 marker', '__M__'), null);
  assert.equal(externalOpener('u', 'linux').cmd, 'xdg-open');
  assert.equal(externalOpener('u', 'win32').cmd, 'rundll32');
});

test('側欄資料：失敗的服務與新版列進「要處理」，組合算出執行數', () => {
  const state = {
    services: [
      { key: 'api', kind: 'process', port: 5000, configured: true, status: 'running', health: 'unhealthy', healthError: 'HTTP 500', conf: { env: { API_TOKEN: '***' }, dependsOn: [{ service: 'db' }] }, runningWorktree: '/r' },
      { key: 'web', kind: 'process', port: 3000, configured: true, status: 'stopped', conf: {} },
      { key: 'ext', kind: 'route', port: 9, configured: true, status: 'running', conf: {} },
    ],
    stacks: { All: { members: ['api', 'web'] } },
    groups: [{ project: 'p', keys: ['api', 'web'], single: false }, { project: 'solo', keys: ['ext'], single: true }],
    worktrees: { r: [{ path: '/r', branch: 'feature/x' }] },
    proxy: { enabled: false },
    jobs: {},
  };
  const d = overview(state, { updateAvailable: true, remote: '9.0.0' });
  assert.deepEqual(d.attention, [{ type: 'service', key: 'api', state: 'unhealthy', error: 'HTTP 500' }, { type: 'update', version: '9.0.0' }]);
  assert.deepEqual(d.services.map((s) => [s.key, s.state, s.up]), [['api', 'unhealthy', true], ['web', 'stopped', false]]);
  assert.deepEqual([d.services[0].branch, d.services[0].deps, d.services[0].env], ['feature/x', ['db'], 'API_TOKEN=***']);
  assert.deepEqual(d.stacks.map((g) => [g.name, g.running, g.total]), [['All', 1, 2]]);
  assert.deepEqual(d.projects.map((g) => g.name), ['p']);
  assert.deepEqual(overview(state, { restartNeeded: true }).attention.at(-1), { type: 'restart' });
});

/** 假的 Orca host；agents、terminals 是目前 workspace 的內容。 */
function fakeHost({ agents = [], terminals = agents.map((a) => a.terminalId).filter(Boolean), ready = true } = {}) {
  const calls = [], open = [...terminals];
  const ask = createAsker({
    call: async (method, params) => {
      calls.push([method, params]);
      if (method === 'workspace.readContext') return { workspaceId: 'w', terminals: open.map((id) => ({ id })) };
      if (method === 'agents.list') return { agents };
      if (method === 'agent.launch') { open.push('new'); return { terminalId: 'new' }; }
      return { accepted: true };
    },
    waitReady: async () => ready,
  });
  return { ask, calls, sent: () => calls.filter(([m]) => m === 'terminal.sendText').map(([, p]) => p), launches: () => calls.filter(([m]) => m === 'agent.launch').length };
}
const agent = (terminalId, state, extra = {}) => ({ terminalId, state, agent: 'claude', title: terminalId, stateStartedAt: 1, ...extra });

test('填字：挑閒著的 agent，只打字不按 Enter，名稱裡的換行與控制字元去掉', async () => {
  const h = fakeHost({ agents: [agent('busy', 'working'), agent('idle', 'done')] });
  const r = await h.ask({ action: 'restart', name: 'api\r\nrm -rf /\u001b', locale: 'zh-TW' });
  assert.equal(r.ok, true);
  assert.deepEqual(h.sent(), [{ terminalId: 'idle', text: '用 devhub 重啟服務 api rm -rf /', enter: false }]);
  assert.equal(h.launches(), 0);
  await assert.rejects(h.ask({ action: 'toString' }), /unknown action/);
});

test('填字：agent 停在問題上就不打字', async () => {
  const h = fakeHost({ agents: [agent('a', 'blocked'), agent('b', 'waiting')] });
  assert.equal((await h.ask({ action: 'start', name: 'api', locale: 'en' })).ok, false);
  assert.deepEqual(h.sent(), []);
  assert.equal(h.launches(), 0);
});

test('填字：沒有終端機裡的 agent 就開新的；還沒就緒不打字，下次沿用同一個', async () => {
  const h = fakeHost({ agents: [agent(null, 'done')], ready: false });
  assert.equal((await h.ask({ action: 'startServer', locale: 'en' })).ok, false);
  assert.equal((await h.ask({ action: 'startServer', locale: 'en' })).ok, false);
  assert.equal(h.launches(), 1);
  assert.deepEqual(h.sent(), []);
  const ok = fakeHost();
  assert.equal((await ok.ask({ action: 'startServer', locale: 'en' })).ok, true);
  assert.deepEqual(ok.sent().map((p) => [p.terminalId, p.enter]), [['new', false]]);
});

test('四種語言的鍵一致，指令都是單行', () => {
  const keys = (s) => [Object.keys(s).sort(), Object.keys(s.p).sort()];
  for (const [lang, s] of Object.entries(STRINGS)) {
    assert.deepEqual(keys(s), keys(STRINGS.en), lang);
    for (const p of Object.values(s.p)) assert.equal(oneLine(p), p.trim(), lang);
  }
});

test('panel 請求：devhub 沒在執行回報 running:false', async () => {
  assert.deepEqual(await setup().plugin.requests.overview(), { running: false });
});

test('MCP：照 manifest 的指令啟動，經寫出的進入點完成 initialize', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-orca-mcp-'));
  writeMcpShim(mcpShimPath({ env: { APPDATA: home }, home }));
  const [server] = JSON.parse(fs.readFileSync(path.join(ROOT, 'orca-plugin.json'), 'utf8')).contributes.mcpServers;
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } };
  const r = spawnSync(process.execPath, server.args, { input: `${JSON.stringify(init)}\n`, encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home } });
  fs.rmSync(home, { recursive: true, force: true });
  assert.match(r.stdout, /"serverInfo":\{"name":"devhub"/, r.stderr);
});

test('Proxy 分頁資料：憑證天數、監聽狀態、路由；啟用中的 Proxy 出錯列進「要處理」', () => {
  const state = {
    services: [{ key: 'api', path: '/api', port: 5000, status: 'running', configured: true, conf: {} }, { key: 'plain', status: 'stopped', configured: true, conf: {} }],
    proxy: {
      enabled: true, host: 'dev.example', certError: 'renew failed', certs: [{ host: 'dev.example', expiresAt: new Date(Date.now() + 10.5 * 86_400_000).toISOString() }],
      listeners: [{ port: 443, state: 'listening' }, { port: 80, state: 'in-use', error: 'EADDRINUSE' }],
    },
  };
  const d = overview(state, null);
  assert.deepEqual(d.attention, [{ type: 'proxy', error: 'renew failed' }]);
  assert.deepEqual(d.proxy.certs, [{ host: 'dev.example', daysLeft: 10, error: '' }]);
  assert.deepEqual(d.proxy.listeners.map((l) => [l.port, l.listening]), [['443', true], ['80', false]]);
  assert.deepEqual(d.proxy.routes.map((r) => [r.key, r.from, r.up]), [['api', '/api', true]]);
  assert.deepEqual(overview({ ...state, proxy: { enabled: false, certError: 'old' } }, null).attention, []);
});

test('活動與系統分頁資料：稽核只留顯示欄位；讀不到的項目不影響其他項', () => {
  assert.deepEqual(auditView([{ ts: '2026-01-01T00:00:00Z', action: 'stop', target: 'api', actor: 'ui', result: 'error', params: { x: 1 } }]), [{ at: Date.parse('2026-01-01T00:00:00Z'), action: 'stop', target: 'api', actor: 'ui', ok: false }]);
  const d = systemView({ server: { version: '1.0.0', autoStart: true }, update: null, machine: null, repos: { repos: [{ name: 'a', worktrees: 1 }, { name: 'b', worktrees: 2 }] }, worktreeInit: { repos: [{ repo: 'b', configured: true }] }, ai: null });
  assert.deepEqual([d.version, d.autoStart, d.restore, d.ai, d.machine], ['1.0.0', true, false, null, null]);
  assert.deepEqual(d.repos.map((r) => [r.name, r.init]), [['b', true], ['a', false]]);
});

test('通知時間軸：輪詢比對出服務意外停止；第一次輪詢不產生通知', async () => {
  let status = 'running';
  const body = { '/api/state': () => ({ services: [{ key: 'api', status }], stacks: {} }), '/api/update': () => ({}), '/api/audit?limit=30': () => ({ entries: [] }) };
  const s = setup({ up: true, get: async (_port, url) => ({ status: 200, json: body[url]() }) });
  await s.plugin.poll();
  assert.deepEqual((await s.plugin.requests.activity({ locale: 'en' })).notices, []);
  status = 'stopped';
  await s.plugin.poll();
  await s.plugin.poll();
  const { notices } = await s.plugin.requests.activity({ locale: 'en' });
  assert.deepEqual(notices.map((n) => n.key), ['api']);
});

/** 直接執行的動作：等背景工作結束。 */
const settle = () => new Promise((r) => setTimeout(r, 10));

test('直接執行：只有白名單動作與現有服務 key；指令列由 worker 組出，帶操作者', async () => {
  assert.deepEqual(Object.keys(ACTIONS), ['start', 'stop', 'restart', 'checkUpdate']);
  const s = setup({ up: true, get: async () => ({ status: 200, json: { services: [{ key: 'acme-api' }, { key: '-x' }] } }) });
  const ex = (input) => s.plugin.requests.exec(input);
  for (const bad of [{ action: 'rm' }, { action: 'delete', name: 'acme-api' }, { action: 'restart' }, { action: 'restart', name: 'nope' }, { action: 'restart', name: '-x' }, { action: 'restart', name: ['acme-api'] }, { action: '__proto__', name: 'acme-api' }, null, undefined]) {
    assert.deepEqual(await ex(bad), { ok: false, reason: 'unknown' }, JSON.stringify(bad));
  }
  assert.deepEqual(s.calls, []);
  assert.equal((await ex({ action: 'restart', name: 'acme-api', cmd: 'rm -rf /' })).ok, true);
  await settle();
  assert.deepEqual(s.calls, ['restart acme-api --actor orca-panel']);
});

test('直接執行：進行中不重複、成功短暫保留、失敗留到關閉並帶原因', async () => {
  let release, fail = false;
  const s = setup({ up: true, get: async () => ({ status: 200, json: { services: [{ key: 'api' }] } }), cli: (_n, _e, args) => (fail ? Promise.reject(new Error('api：port 5411 被占用')) : new Promise((r) => { release = () => r({ ok: true }); })) });
  const a = await s.plugin.requests.exec({ action: 'start', name: 'api' });
  assert.deepEqual((await s.plugin.requests.exec({ action: 'start', name: 'api' })).id, a.id); // 同一目標不重複
  assert.deepEqual((await s.plugin.requests.jobs()).jobs.map((j) => [j.action, j.name, j.state]), [['start', 'api', 'running']]);
  release();
  await settle();
  assert.deepEqual((await s.plugin.requests.jobs()).jobs.map((j) => j.state), ['ok']);
  fail = true;
  await s.plugin.requests.exec({ action: 'stop', name: 'api' });
  await settle();
  const [failed] = (await s.plugin.requests.jobs()).jobs;
  assert.deepEqual([failed.state, failed.output], ['failed', 'api：port 5411 被占用']);
  assert.deepEqual(await s.plugin.requests.dismiss({ id: failed.id }), { ok: true });
  assert.deepEqual((await s.plugin.requests.jobs()).jobs.map((j) => j.state), ['ok']);
});

test('直接執行：成功的結果過一陣子消失；同時進行有上限；檢查更新帶回版本資訊', async () => {
  let t = 0;
  const pending = [];
  const jobs = createJobs({ run: (argv) => (argv[0] === 'plugin' ? Promise.resolve({ ok: true, local: '1.0.0', remote: '1.1.0', updateAvailable: true }) : new Promise((r) => pending.push(r))), services: async () => ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key })), now: () => t });
  for (const k of ['a', 'b', 'c', 'd']) assert.equal((await jobs.start({ action: 'start', name: k })).ok, true);
  assert.deepEqual(await jobs.start({ action: 'start', name: 'e' }), { ok: false, reason: 'busy' });
  pending.forEach((r) => r({ ok: true }));
  await settle();
  assert.equal((await jobs.start({ action: 'checkUpdate', name: 'ignored' })).job.name, '');
  await settle();
  assert.deepEqual(jobs.list().find((j) => j.action === 'checkUpdate').result, { ok: true, local: '1.0.0', remote: '1.1.0', updateAvailable: true });
  t = 60_000;
  assert.deepEqual(jobs.list(), []);
});

test('失敗紀錄超過上限也不會被丟掉，成功的才會；關閉後才移除', async () => {
  const jobs = createJobs({ run: (argv) => (argv[1] === 'ok' ? Promise.resolve({ ok: true }) : Promise.reject(new Error(`boom ${argv[1]}`))), services: async () => [{ key: 'ok' }, { key: 'bad' }] });
  await jobs.start({ action: 'stop', name: 'bad' });
  await settle();
  const first = jobs.list()[0];
  for (let i = 0; i < KEEP + 2; i++) { await jobs.start({ action: 'start', name: 'bad' }); await settle(); }
  for (let i = 0; i < 5; i++) { await jobs.start({ action: 'start', name: 'ok' }); await settle(); }
  const all = jobs.list();
  assert.equal(all.filter((j) => j.state === 'failed').length, KEEP + 3);
  assert.equal(all.some((j) => j.id === first.id && j.output.includes('boom bad')), true);
  // 已有 10 筆以上未關閉的失敗時，新的成功結果照樣顯示（失敗不佔成功的名額）
  assert.equal(all.filter((j) => j.state === 'ok').length, 5);
  assert.equal(all[0].state, 'ok');
  assert.equal(jobs.dismiss(first.id), true);
  assert.equal(jobs.list().some((j) => j.id === first.id), false);
});

test('成功結果最多留 KEEP 筆，只丟最舊的成功', async () => {
  const jobs = createJobs({ run: () => Promise.resolve({ ok: true }), services: async () => [{ key: 'a' }] });
  const ids = [];
  for (let i = 0; i < KEEP + 3; i++) { ids.push((await jobs.start({ action: 'start', name: 'a' })).job.id); await settle(); }
  assert.deepEqual(jobs.list().map((j) => j.id), ids.slice(3).reverse());
});

test('直接執行：純數字或斜線開頭的 key 不會被 CLI 當成 port／路徑而停到別的服務', async () => {
  const services = [{ key: '5411', port: 6000 }, { key: 'other', port: 5411 }, { key: '/x', port: 7000 }, { key: '9', port: 7100 }, { key: 'dup', port: 7100 }, { key: '8' }, { key: 'plain', port: 7200 }];
  const s = setup({ up: true, get: async () => ({ status: 200, json: { services } }) });
  const ex = (name) => s.plugin.requests.exec({ action: 'stop', name });
  assert.equal((await ex('5411')).ok, true); // 傳它自己的 :6000，不是 5411（那是 other 的 port）
  assert.equal((await ex('/x')).ok, true);
  assert.equal((await ex('plain')).ok, true);
  for (const name of ['9', '8']) assert.deepEqual(await ex(name), { ok: false, reason: 'unknown' }, name); // port 與別的服務共用、或沒有 port：無法精確指定，不執行
  await settle();
  assert.deepEqual(s.calls.sort(), ['stop :6000 --actor orca-panel', 'stop :7000 --actor orca-panel', 'stop plain --actor orca-panel']);
});

test('輪詢：進度一律讀；服務狀態定時重讀，兩項工作並行時其中一項結束也馬上重讀', () => {
  const base = { hasData: true, running: true, done: 0, lastDone: 0, sinceLoad: 0 };
  assert.deepEqual(pollPlan(base), { loadServices: false, delay: JOB_MS });
  // 停止服務與檢查更新並行：檢查更新還在跑，但停止已結束 → 不等 REFRESH_MS 就重讀
  assert.deepEqual(pollPlan({ ...base, done: 1 }), { loadServices: true, delay: JOB_MS });
  // 檢查更新跑很久：仍每 REFRESH_MS 重讀服務，不會一直停在舊狀態
  assert.equal(pollPlan({ ...base, done: 1, lastDone: 1, sinceLoad: REFRESH_MS }).loadServices, true);
  assert.equal(pollPlan({ ...base, done: 1, lastDone: 1, sinceLoad: REFRESH_MS - 1 }).loadServices, false);
  assert.deepEqual(pollPlan({ ...base, running: false, hasData: false }), { loadServices: true, delay: REFRESH_MS });
});

test('CLI 失敗的原因：error，或服務操作裡第一個失敗的服務與 Log 尾端', () => {
  assert.equal(failReason({ ok: false, error: '無法連到 devhub' }), '無法連到 devhub');
  assert.equal(failReason({ ok: false, results: [{ service: 'a', ok: true }, { service: 'b', ok: false, error: '逾時', logTail: ['boom'] }] }), 'b：逾時\nboom');
  assert.equal(failReason(null), '');
});
