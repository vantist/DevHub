// 各 agent 的 devhub plugin 偵測與代為更新：偵測（假的 agent 目錄）、來源判斷、CLI 搜尋、更新工作（假的執行器）、
// 與真實 devhub.mjs 的整合（假的 claude CLI，不碰擁有者本機的 plugin）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shellLine, detectPlugins, installedPlugins, sourceAgent, findCli, stepsFor, createPluginService, runStep, cleanOutput, parseOrcaApproval, PluginError, REPO_URL, ORCA_BIN } from '../src/server/plugins.mjs';
import { waitFor } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-plg-')));
const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data)); };
const pkg = (dir, version) => put(path.join(dir, 'package.json'), { name: 'devhub', version });

/** 假的家目錄：Claude Code（登記 0.15.7，快取另有 0.15.8）、Codex 0.15.0、Antigravity 0.8.0。 */
function fakeHome() {
  const home = tmpDir();
  const c7 = path.join(home, '.claude/plugins/cache/devhub/devhub/0.15.7'), c8 = path.join(home, '.claude/plugins/cache/devhub/devhub/0.15.8');
  pkg(c7, '0.15.7'); pkg(c8, '0.15.8');
  put(path.join(home, '.claude/plugins/installed_plugins.json'), { version: 2, plugins: { 'devhub@devhub': [{ scope: 'user', installPath: c7, version: '0.15.7' }] }, other: 1 });
  pkg(path.join(home, '.codex/plugins/cache/devhub/devhub/0.15.0'), '0.15.0');
  pkg(path.join(home, '.gemini/config/plugins/devhub'), '0.8.0');
  return { home, c7, c8 };
}

test('detectPlugins：列出 Claude Code、Codex、Antigravity 的版本，伺服器來源與落後標記', () => {
  const { home, c7 } = fakeHome();
  const r = detectPlugins({ sourceRoot: c7, running: '0.15.7', remote: '0.15.9', env: { PATH: '' }, system: false, home });
  assert.deepEqual(r.agents.map((a) => [a.id, a.version, a.current, a.behind]), [['claude', '0.15.7', true, true], ['codex', '0.15.0', false, true], ['antigravity', '0.8.0', false, true]]);
  assert.equal(r.source, 'claude');
  assert.equal(r.latest, '0.15.9');
  assert.deepEqual(r.agents[0].cmds, ['claude plugin marketplace update devhub', 'claude plugin update devhub@devhub']);
  assert.deepEqual(r.agents[2].cmds, [`agy plugin install ${REPO_URL}`]);
});

test('detectPlugins：沒有遠端版本時以執行中版本為準；沒裝的 agent 不列；已是最新不標落後', () => {
  const home = tmpDir();
  pkg(path.join(home, '.gemini/config/plugins/devhub'), '0.15.7');
  const r = detectPlugins({ sourceRoot: path.join(home, '.gemini/config/plugins/devhub'), running: '0.15.7', remote: null, env: { PATH: '' }, system: false, home });
  assert.deepEqual(r.agents.map((a) => [a.id, a.behind, a.current]), [['antigravity', false, true]]);
  assert.deepEqual(detectPlugins({ running: '1.0.0', env: { PATH: '' }, system: false, home: tmpDir() }).agents, []);
});

test('installedPlugins：Claude Code 以安裝目錄內的版本為準，登記缺漏時掃快取目錄；CLAUDE_CONFIG_DIR 與 CODEX_HOME 優先', () => {
  const { home, c7 } = fakeHome();
  assert.equal(installedPlugins({ env: {}, home }).claude.version, '0.15.7');
  fs.rmSync(path.join(home, '.claude/plugins/installed_plugins.json'));
  assert.equal(installedPlugins({ env: {}, home }).claude.version, '0.15.8', '沒有登記檔：取快取目錄最高版本');
  const alt = tmpDir(), codex = tmpDir();
  pkg(path.join(alt, 'plugins/cache/devhub/devhub/1.2.3'), '1.2.3'); pkg(path.join(codex, 'plugins/cache/devhub/devhub/2.0.0'), '2.0.0');
  const r = installedPlugins({ env: { CLAUDE_CONFIG_DIR: alt, CODEX_HOME: codex }, home });
  assert.equal(r.claude.version, '1.2.3'); assert.equal(r.codex.version, '2.0.0');
  assert.ok(c7);
});

test('installedPlugins：壞掉的登記檔與沒有版本的目錄都略過，不丟例外', () => {
  const home = tmpDir();
  put(path.join(home, '.claude/plugins/installed_plugins.json'), '{壞掉');
  fs.mkdirSync(path.join(home, '.codex/plugins/cache/devhub/devhub/x'), { recursive: true });
  assert.deepEqual(installedPlugins({ env: {}, home }), { claude: null, codex: null, antigravity: null, orca: null });
});

test('Orca：偵測 current 指到的版本、來源判斷與更新指令', () => {
  const userData = tmpDir(), dir = path.join(userData, 'plugins', 'vantist.devhub'), env = { ORCA_USER_DATA_PATH: userData, PATH: '' };
  pkg(path.join(dir, 'aaa111'), '0.37.0'); pkg(path.join(dir, 'bbb222'), '0.38.0');
  put(path.join(dir, 'current'), 'aaa111\n');
  assert.deepEqual(installedPlugins({ env, home: tmpDir() }).orca, { root: path.join(dir, 'aaa111'), version: '0.37.0' });
  fs.rmSync(path.join(dir, 'current'));
  assert.equal(installedPlugins({ env, home: tmpDir() }).orca.version, '0.38.0', '沒有 current：取版本最高的');
  assert.equal(sourceAgent(path.join(dir, 'aaa111'), { env, home: tmpDir() }), 'orca');
  assert.deepEqual(stepsFor('orca').map((s) => s.label), [`${ORCA_BIN} plugin update vantist.devhub`]);
});

test('sourceAgent：由 sourceRoot 判斷伺服器來自哪個 agent，clone 看 .git，其他回傳 null', () => {
  const { home, c7 } = fakeHome();
  const env = {};
  assert.equal(sourceAgent(c7, { env, home }), 'claude');
  assert.equal(sourceAgent(path.join(home, '.codex/plugins/cache/devhub/devhub/0.15.0'), { env, home }), 'codex');
  assert.equal(sourceAgent(path.join(home, '.gemini/config/plugins/devhub'), { env, home }), 'antigravity');
  const clone = tmpDir(); fs.mkdirSync(path.join(clone, '.git'));
  assert.equal(sourceAgent(clone, { env, home }), 'clone');
  assert.equal(sourceAgent(tmpDir(), { env, home }), null);
  assert.equal(sourceAgent(null, { env, home }), null);
  assert.equal(sourceAgent(`${c7}-evil`, { env, home }), 'claude', '同在 plugins 目錄底下仍算 Claude Code（只比目錄邊界，不比前綴字串）');
  assert.equal(sourceAgent(path.join(home, '.claudeX/plugins'), { env, home }), null);
});

test('detectPlugins：伺服器從 git clone 執行時列出 clone，版本取自該目錄', () => {
  const clone = tmpDir(); fs.mkdirSync(path.join(clone, '.git')); pkg(clone, '0.16.0');
  const r = detectPlugins({ sourceRoot: clone, running: '0.16.0', remote: '0.16.1', env: { PATH: '' }, system: false, home: tmpDir() });
  assert.deepEqual(r.agents.map((a) => [a.id, a.version, a.current, a.behind]), [['clone', '0.16.0', true, true]]);
  assert.deepEqual(r.agents[0].cmds, [`git -C ${clone.includes(' ') ? `"${clone}"` : clone} pull --ff-only`]);
});

test('findCli：PATH 與家目錄的常見位置；找不到回傳 null；沒有 claude 指令時提示改用 Claude App', () => {
  const bin = tmpDir(), home = tmpDir();
  const exe = writeFakeBin(path.join(bin, 'claude'), '#!/usr/bin/env node\n');
  assert.equal(findCli('claude', { env: { PATH: bin }, home }), exe);
  const localBin = path.join(home, '.local', 'bin'); fs.mkdirSync(localBin, { recursive: true });
  const exe2 = writeFakeBin(path.join(localBin, 'zz-devhub-fake-cli'), '#!/usr/bin/env node\n');
  assert.equal(findCli('zz-devhub-fake-cli', { env: { PATH: '' }, system: false, home }), exe2, 'PATH 精簡時仍找得到 ~/.local/bin');
  assert.equal(findCli('zz-devhub-not-installed', { env: { PATH: bin }, home }), null);
  const { home: h2, c7 } = fakeHome();
  const noCli = detectPlugins({ sourceRoot: c7, running: '0.15.8', env: { PATH: '' }, system: false, home: h2 }).agents.find((a) => a.id === 'claude');
  assert.equal(noCli.canUpdate, false);
  assert.equal(noCli.hint, 'app');
});

test('stepsFor：各 agent 的官方更新指令', () => {
  const l = (id, o) => stepsFor(id, o).map((s) => s.label);
  assert.deepEqual(l('claude'), ['claude plugin marketplace update devhub', 'claude plugin update devhub@devhub']);
  assert.deepEqual(l('codex'), ['codex plugin marketplace upgrade devhub', 'codex plugin add devhub@devhub']);
  assert.deepEqual(l('antigravity'), [`agy plugin install ${REPO_URL}`]);
  assert.deepEqual(l('clone', { root: '/a b' }), ['git -C "/a b" pull --ff-only']);
  assert.deepEqual(l('nope'), []);
  assert.equal(stepsFor('claude', { cli: '/x/claude' })[0].cmd, '/x/claude', '實際執行用絕對路徑，label 維持指令名稱');
});

test('cleanOutput：去 ANSI 色碼、遮蔽網址內的帳密', () => {
  assert.equal(cleanOutput('\u001b[32mok\u001b[0m clone https://user:pw@github.com/x\r\n'), 'ok clone https://github.com/x');
});

/** 假的執行器：依指令回傳預先排好的結果，並記錄呼叫。 */
const fakeRun = (results = []) => { const calls = []; const run = async (o) => { calls.push(o); return results.shift() ?? { ok: true, code: 0, output: 'ok' }; }; return Object.assign(run, { calls }); };
const waitDone = (svc) => waitFor(() => { const j = svc.status().job; return j?.state === 'done' ? j : null; }, { what: '更新工作完成' });

function service({ run, remote = '0.15.9' }) {
  const { home, c7 } = fakeHome();
  const bin = tmpDir(); writeFakeBin(path.join(bin, 'claude'), '#!/usr/bin/env node\n'); writeFakeBin(path.join(bin, 'codex'), '#!/usr/bin/env node\n');
  const env = { PATH: bin };
  const svc = createPluginService({ env, home, system: false, run, snapshot: () => ({ sourceRoot: c7, running: '0.15.7', remote }) });
  return { svc, home, c7 };
}

test('更新工作：依序執行勾選 agent 的每個步驟，完成後回報新版本與逐步輸出', async () => {
  const run = fakeRun();
  const { svc, home } = service({ run });
  let done;
  const job = svc.start(['claude'], { onDone: (j) => { done = j; } });
  assert.equal(job.state, 'running');
  // 模擬官方指令的效果：claude 更新後新版本目錄登記進 installed_plugins.json
  const c8 = path.join(home, '.claude/plugins/cache/devhub/devhub/0.15.8');
  put(path.join(home, '.claude/plugins/installed_plugins.json'), { plugins: { 'devhub@devhub': [{ installPath: c8, version: '0.15.8' }] } });
  const j = await waitDone(svc);
  assert.equal(j.ok, true);
  assert.deepEqual(run.calls.map((c) => c.args.join(' ')), ['plugin marketplace update devhub', 'plugin update devhub@devhub']);
  assert.equal(j.agents[0].state, 'ok');
  assert.deepEqual([j.agents[0].from, j.agents[0].to], ['0.15.7', '0.15.8']);
  assert.deepEqual(j.agents[0].steps.map((s) => [s.state, s.output]), [['ok', 'ok'], ['ok', 'ok']]);
  assert.equal(done.ok, true, '完成時呼叫 onDone（稽核用）');
});

test('更新工作：失敗的 agent 標示原因並停止該 agent 的後續步驟，其餘 agent 照常；不留鎖', async () => {
  const run = fakeRun([{ ok: false, code: 1, output: 'boom', error: '結束碼 1' }]);
  const { svc } = service({ run });
  svc.start(['claude', 'codex']);
  const j = await waitDone(svc);
  assert.equal(j.ok, false);
  const [c, x] = j.agents;
  assert.deepEqual([c.state, c.error, c.steps.length, c.steps[0].output], ['fail', '結束碼 1', 1, 'boom'], 'claude 第一步失敗就不再跑第二步');
  assert.equal(x.state, 'ok', 'codex 不受 claude 失敗影響');
  assert.equal(run.calls.length, 3);
  assert.doesNotThrow(() => svc.start(['claude']), '工作結束後可以再開新工作');
  await waitDone(svc);
});

test('更新工作：指令成功但版本沒變（來源還沒有新版）會標示 unchanged', async () => {
  const { svc } = service({ run: fakeRun() });
  svc.start(['codex']);
  const j = await waitDone(svc);
  assert.equal(j.ok, true);
  assert.equal(j.agents[0].unchanged, true);
});

test('更新工作：進行中再啟動得到 409；參數錯誤、未偵測到、沒有 CLI 都是明確的錯誤', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { svc } = service({ run: async () => { await gate; return { ok: true, code: 0, output: '' }; } });
  svc.start(['claude']);
  assert.throws(() => svc.start(['codex']), (e) => e instanceof PluginError && e.status === 409 && e.code === 'pluginBusy');
  release(); await waitDone(svc);
  for (const [ids, status, code] of [[[], 400, 'pluginBadAgents'], [undefined, 400, 'pluginBadAgents'], [[1], 400, 'pluginBadAgents'], [['nope'], 400, 'pluginUnknownAgent'], [['clone'], 404, 'pluginNotInstalled']]) {
    assert.throws(() => svc.start(ids), (e) => e instanceof PluginError && e.status === status && e.code === code, `${JSON.stringify(ids)}`);
  }
  // antigravity 已安裝但 PATH 上沒有 agy（測試的 PATH 只有假的 claude、codex，且不掃系統位置）
  assert.throws(() => svc.start(['antigravity']), (e) => e.status === 409 && e.code === 'pluginNoCli' && /agy plugin install/.test(e.message));
});

test('runStep：成功、非 0 結束碼、找不到指令、逾時都回傳結果而不丟例外，輸出只留尾端並遮蔽帳密', async () => {
  const node = process.execPath;
  const ok = await runStep({ cmd: node, args: ['-e', "console.log('https://u:p@h/x'); console.error('warn')"], env: process.env });
  assert.deepEqual([ok.ok, ok.code, ok.output], [true, 0, 'https://h/x\nwarn']);
  const bad = await runStep({ cmd: node, args: ['-e', "console.error('nope'); process.exit(3)"], env: process.env });
  assert.deepEqual([bad.ok, bad.code, bad.error, bad.output], [false, 3, '結束碼 3', 'nope']);
  const missing = await runStep({ cmd: path.join(tmpDir(), 'no-such-cli'), args: [], env: process.env });
  assert.equal(missing.ok, false); assert.match(missing.error, /找不到指令/);
  const slow = await runStep({ cmd: node, args: ['-e', 'setTimeout(() => {}, 30000)'], env: process.env, timeoutMs: 300 });
  assert.equal(slow.ok, false); assert.match(slow.error, /逾時/);
  const big = await runStep({ cmd: node, args: ['-e', "process.stdout.write('x'.repeat(50000) + 'END')"], env: process.env });
  assert.ok(big.output.length <= 2001 && big.output.endsWith('END'));
});

// ---------- 整合：真實 devhub.mjs ----------
/** 只送指定的標頭（raw 會固定帶 agent 的 actor）。 */
const fetchRaw = (port, p, headers, body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b) })); });
  r.on('error', reject); r.end(data);
});
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const raw = (port, method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const data = body === undefined ? '' : JSON.stringify(body);
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }), ...headers } }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* 非 JSON */ } resolve({ status: res.statusCode, json, body: b }); }); });
  r.on('error', reject); r.end(data);
});

test('整合：GET /api/plugins 偵測、POST /api/plugins/update 代為執行（假的 claude），結果與稽核都記錄，失敗不卡鎖，跨站請求被擋', async (t) => {
  const { home, c7 } = fakeHome();
  const bin = path.join(home, 'bin'), log = path.join(home, 'calls.log'), failFlag = path.join(home, 'fail');
  fs.mkdirSync(bin);
  // 假的 claude：記錄參數；marketplace update 之後 plugin update 把 0.15.8 登記成已安裝；有 fail 檔時 plugin update 失敗
  const script = `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(log)}, a + '\\n');
if (a === 'plugin update devhub@devhub') {
  if (fs.existsSync(${JSON.stringify(failFlag)})) { console.error('network down https://user:secret@github.com/x'); process.exit(1); }
  const dir = ${JSON.stringify(path.join(home, '.claude/plugins/cache/devhub/devhub/99.0.0'))};
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/package.json', JSON.stringify({ name: 'devhub', version: '99.0.0' }));
  fs.writeFileSync(${JSON.stringify(path.join(home, '.claude/plugins/installed_plugins.json'))}, JSON.stringify({ plugins: { 'devhub@devhub': [{ installPath: dir, version: '99.0.0' }] } }));
}
console.log('done ' + a);
`;
  writeFakeBin(path.join(bin, 'claude'), script);
  const port = await freePort();
  const cfg = path.join(home, 'services.json'); fs.writeFileSync(cfg, JSON.stringify({ services: {} }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(home, 'state'), DEVHUB_SOURCE_ROOT: c7, DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: 'false', ORCA_USER_DATA_PATH: path.join(home, 'no-orca') }; // 不讀這台機器上 Orca 已安裝的 plugin
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  const pk = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'; // Windows 的鍵是 Path
  env[pk] = `${bin}${path.delimiter}${env[pk] ?? ''}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
  await waitFor(() => raw(port, 'GET', '/api/server'), { what: 'devhub 啟動' });

  const list = (await raw(port, 'GET', '/api/plugins')).json;
  assert.equal(list.source, 'claude');
  assert.deepEqual(list.agents.map((a) => [a.id, a.version, a.current]), [['claude', '0.15.7', true], ['codex', '0.15.0', false], ['antigravity', '0.8.0', false]]);
  assert.equal(list.job, null);

  // 參數錯誤與跨站請求：不啟動工作
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { agents: [] } })).status, 400);
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['nope'] } })).json.code, 'pluginUnknownAgent');
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['claude'] }, headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['claude'] }, headers: { 'X-Devhub': '' } })).status, 403);
  assert.equal((await raw(port, 'GET', '/api/plugins')).json.job, null);
  assert.ok(!fs.existsSync(log), '被擋的請求沒有執行任何指令');

  // 成功
  const started = await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['claude'] } });
  assert.equal(started.status, 202);
  const job = await waitFor(async () => { const j = (await raw(port, 'GET', '/api/plugins')).json.job; return j?.state === 'done' ? j : null; }, { what: '更新完成' });
  assert.equal(job.ok, true);
  assert.deepEqual([job.agents[0].from, job.agents[0].to], ['0.15.7', '99.0.0']);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['plugin marketplace update devhub', 'plugin update devhub@devhub']);
  const after = (await raw(port, 'GET', '/api/plugins')).json;
  assert.equal(after.agents[0].version, '99.0.0');
  const audit1 = await waitFor(async () => (await raw(port, 'GET', '/api/audit')).json.entries.find((e) => e.action === 'plugin.update'), { what: '稽核紀錄' });
  assert.deepEqual([audit1.actor, audit1.result, audit1.params.agents, audit1.params.results], ['agent:test', 'ok', ['claude'], { claude: 'ok' }]);

  // 失敗：原因與（遮蔽後的）輸出進結果與稽核，鎖已釋放可再試
  fs.writeFileSync(failFlag, '1');
  fs.rmSync(path.join(home, '.codex'), { recursive: true }); fs.rmSync(path.join(home, '.gemini'), { recursive: true }); // 只剩 claude：--all 不會碰到本機真實存在的 codex／agy
  put(path.join(home, '.claude/plugins/installed_plugins.json'), { plugins: { 'devhub@devhub': [{ installPath: c7, version: '0.15.7' }] } });
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { all: true } })).status, 202);
  const failed = await waitFor(async () => { const j = (await raw(port, 'GET', '/api/plugins')).json.job; return j?.state === 'done' && j.id !== job.id ? j : null; }, { what: '失敗的更新完成' });
  assert.equal(failed.ok, false);
  const step = failed.agents[0].steps.at(-1);
  assert.deepEqual([step.state, step.code], ['fail', 1]);
  assert.match(step.output, /network down https:\/\/github\.com\/x/);
  assert.ok(!JSON.stringify(failed).includes('secret'), '輸出內的帳密已遮蔽');
  const entries = (await raw(port, 'GET', '/api/audit')).json.entries.filter((e) => e.action === 'plugin.update');
  assert.deepEqual([entries[0].result, entries[0].params.all, entries[0].params.results], ['fail', true, { claude: 'fail' }]);
  assert.match(entries[0].error, /claude：結束碼 1/);
  fs.rmSync(failFlag);
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['claude'] } })).status, 202, '失敗後沒有留下鎖');
  await waitFor(async () => (await raw(port, 'GET', '/api/plugins')).json.job?.state === 'done', { what: '最後一次更新完成' });
  // 都已是最新：--all 回明確的 400
  assert.equal((await raw(port, 'POST', '/api/plugins/update', { body: { all: true } })).json.code, 'pluginNothing');
});

test('shellLine：Windows .cmd 拼成單一命令字串，空白加引號，cmd.exe 特殊字元拒絕', () => {
  assert.equal(shellLine('C:\\a b\\claude.cmd', ['plugin', 'update', 'devhub@devhub']), '"C:\\a b\\claude.cmd" plugin update devhub@devhub');
  for (const bad of ['a&b', 'a|b', '%PATH%', 'a"b', 'a^b']) assert.throws(() => shellLine('x.cmd', [bad]), /不允許的字元/);
});

test('runStep：輸出以 UTF-8 解碼，多位元組字元被切在兩個 chunk 也不亂碼', async () => {
  const r = await runStep({ cmd: process.execPath, args: ['-e', "const b = Buffer.from('更新完成'); process.stdout.write(b.subarray(0, 4)); setTimeout(() => process.stdout.write(b.subarray(4)), 100)"], env: process.env });
  assert.equal(r.output, '更新完成');
});

// ---------- 安裝 ----------
test('detectPlugins：有環境但沒裝的列在 missing；沒有該環境的不列', () => {
  const bin = tmpDir(), home = tmpDir();
  writeFakeBin(path.join(bin, 'claude'), '#!/usr/bin/env node\n'); writeFakeBin(path.join(bin, 'codex'), '#!/usr/bin/env node\n');
  const detect = (env, h) => detectPlugins({ env, home: h, system: false });
  const env = { PATH: bin, ORCA_USER_DATA_PATH: path.join(home, 'no-orca') };
  assert.deepEqual(detect(env, home).missing.map((a) => [a.id, a.canInstall]), [['claude', true], ['codex', true]]);
  assert.deepEqual(detect(env, home).missing[0].cmds, ['claude plugin marketplace add vantist/DevHub', 'claude plugin install devhub@devhub']);
  pkg(path.join(home, '.codex/plugins/cache/devhub/devhub/1.0.0'), '1.0.0');
  const after = detect(env, home);
  assert.deepEqual([after.agents.map((a) => a.id), after.missing.map((a) => a.id)], [['codex'], ['claude']]);
  // 只裝 App、沒有指令：列出但不能代為安裝
  const appOnly = tmpDir(); fs.mkdirSync(path.join(appOnly, '.claude')); fs.mkdirSync(path.join(appOnly, 'orca-data'));
  assert.deepEqual(detect({ PATH: '', ORCA_USER_DATA_PATH: path.join(appOnly, 'orca-data') }, appOnly).missing.map((a) => [a.id, a.canInstall, a.hint]), [['claude', false, 'app'], ['orca', false, 'noCli']]);
  const bare = tmpDir();
  assert.deepEqual(detect({ PATH: '', ORCA_USER_DATA_PATH: path.join(bare, 'no-orca') }, bare).missing, []);
});

test('安裝工作：執行官方安裝指令；Orca 要核准時標示 needsApproval 且不自動核准；已安裝、沒有環境是明確的錯誤', async () => {
  const bin = tmpDir(), home = tmpDir();
  writeFakeBin(path.join(bin, 'claude'), '#!/usr/bin/env node\n'); writeFakeBin(path.join(bin, ORCA_BIN), '#!/usr/bin/env node\n');
  pkg(path.join(home, '.gemini/config/plugins/devhub'), '1.0.0');
  const ok = { ok: true, code: 0, output: 'ok' };
  const run = fakeRun([ok, ok, { ok: false, code: 3, output: 'run again with --approve ap1-abc', error: '結束碼 3' }]);
  const svc = createPluginService({ env: { PATH: bin, ORCA_USER_DATA_PATH: path.join(home, 'no-orca') }, home, system: false, run, snapshot: () => ({ sourceRoot: null, running: '1.0.0', remote: null }) });
  for (const [id, status, code] of [['antigravity', 409, 'pluginInstalled'], ['codex', 404, 'pluginNoEnv'], ['clone', 400, 'pluginUnknownAgent']]) {
    assert.throws(() => svc.start([id], { action: 'install' }), (e) => e.status === status && e.code === code, id);
  }
  svc.start(['claude', 'orca'], { action: 'install' });
  const j = await waitDone(svc);
  assert.deepEqual(run.calls.map((c) => c.args.join(' ')), ['plugin marketplace add vantist/DevHub', 'plugin install devhub@devhub', 'plugin install vantist/DevHub --json']);
  assert.equal(j.agents[1].approval, null, '讀不懂的輸出不提供核准');
  assert.throws(() => svc.approve(j.id), (e) => e.status === 409 && e.code === 'pluginNoApproval');
  assert.deepEqual([j.action, j.ok], ['install', false]);
  assert.deepEqual(j.agents.map((a) => [a.id, a.state, a.needsApproval, a.from, a.unchanged]), [['claude', 'ok', false, null, false], ['orca', 'fail', true, null, false]]);
  assert.match(j.agents[1].steps[0].output, /--approve ap1-abc/);
});

test('整合：CLI devhub plugin install 經伺服器執行假的 claude；沒有 --yes 不執行；跨站請求被擋', async (t) => {
  const home = tmpDir(), bin = path.join(home, 'bin'), log = path.join(home, 'calls.log');
  fs.mkdirSync(bin);
  writeFakeBin(path.join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(log)}, a + '\\n');
if (a === 'plugin install devhub@devhub') {
  const dir = ${JSON.stringify(path.join(home, '.claude/plugins/cache/devhub/devhub/9.0.0'))};
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/package.json', JSON.stringify({ name: 'devhub', version: '9.0.0' }));
}
`);
  const port = await freePort();
  const cfg = path.join(home, 'services.json'); fs.writeFileSync(cfg, JSON.stringify({ services: {} }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, DEVHUB_PORT: String(port), DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_PROXY: 'off', DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(home, 'state'), DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: 'false', ORCA_USER_DATA_PATH: path.join(home, 'no-orca') };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  const pk = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  env[pk] = `${bin}${path.delimiter}${env[pk] ?? ''}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
  await waitFor(() => raw(port, 'GET', '/api/server'), { what: 'devhub 啟動' });
  const cli = (...args) => new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'bin', 'devhub.mjs'), 'plugin', ...args, '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });

  assert.equal((await raw(port, 'POST', '/api/plugins/install', { body: { agents: ['claude'] }, headers: { origin: 'https://evil.example' } })).status, 403);
  const listed = await cli('list');
  assert.ok(JSON.parse(listed.out).missing.some((a) => a.id === 'claude' && a.canInstall), listed.out);
  const dry = await cli('install', 'claude', '--dry-run');
  assert.equal(dry.code, 0, dry.out);
  assert.notEqual((await cli('install', 'claude')).code, 0, '非互動終端機沒有 --yes 要拒絕');
  assert.ok(!fs.existsSync(log), '到這裡沒有執行任何指令');

  // 只指定 claude：不用 --all，才不會碰到本機真實存在的其他 agent
  const done = await cli('install', 'claude', '--yes');
  assert.equal(done.code, 0, done.out);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['plugin marketplace add vantist/DevHub', 'plugin install devhub@devhub']);
  const after = (await raw(port, 'GET', '/api/plugins')).json;
  assert.equal(after.agents.find((a) => a.id === 'claude').version, '9.0.0');
  assert.ok(!after.missing.some((a) => a.id === 'claude'));
  const audit = await waitFor(async () => (await raw(port, 'GET', '/api/audit')).json.entries.find((e) => e.action === 'plugin.install'), { what: '稽核紀錄' });
  assert.deepEqual([audit.result, audit.params.agents], ['ok', ['claude']]);
});

// ---------- Orca 權限核准 ----------
/** Orca 1.4.304 的 `plugin install --json` 回應（用它打包的程式產生）；可換 fingerprint 與錯誤代碼。 */
const APPROVAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/orca-approval.json'), 'utf8'));
const FP = APPROVAL.error.data.approvalFingerprint;
const approvalReply = (change = () => {}) => { const j = structuredClone(APPROVAL); change(j.error); return JSON.stringify(j); };

test('parseOrcaApproval：取出權限、來源與 fingerprint；任何一部分讀不懂就回傳 null', () => {
  const a = parseOrcaApproval(approvalReply());
  assert.deepEqual([a.fingerprint, a.stale, a.version, a.source.repository, a.source.official, a.update], [FP, false, '0.40.0', 'github.com/vantist/devhub', false, null]);
  assert.deepEqual(a.capabilities.map((c) => c.kind), ['notifications:show', 'workspace:read', 'agent:read', 'agent:launch', 'terminal:send']);
  assert.equal(a.contributions.length, 7);
  const u = parseOrcaApproval(approvalReply((e) => { e.code = 'approval_stale'; e.data.update = { fromVersion: '0.38.0', growth: { capabilities: ['terminal:send'], execution: null, contributions: ['panels'] } }; }));
  assert.deepEqual([u.stale, u.update], [true, { from: '0.38.0', added: ['terminal:send', 'panels'], movedTo: null }]);
  for (const [why, change] of [
    ['沒有權限清單', (e) => { delete e.data.grants; }],
    ['有一筆權限沒有說明', (e) => { delete e.data.grants.capabilities[2].description; }],
    ['貢獻項目格式不明', (e) => { e.data.grants.contributions.push('x'); }],
    ['別的 plugin', (e) => { e.data.pluginKey = 'evil.plugin'; }],
    ['fingerprint 像旗標', (e) => { e.data.approvalFingerprint = '--all'; }],
    ['fingerprint 帶 shell 字元', (e) => { e.data.approvalFingerprint = 'ap1-a&calc'; }],
    ['別的錯誤', (e) => { e.code = 'plugin_invalid'; }],
  ]) assert.equal(parseOrcaApproval(approvalReply(change)), null, why);
  assert.equal(parseOrcaApproval('needs approval; run with --approve ap1-abc'), null, '不是 JSON');
});

test('parseOrcaApproval：沒有來源、或有欄位無法完整呈現時回傳 null，不截短權限說明', () => {
  const long = 'x'.repeat(1999) + '！';
  const full = parseOrcaApproval(approvalReply((e) => { e.data.grants.capabilities[0].description = long; e.data.grants.executionDescription = long; }));
  assert.deepEqual([full.capabilities[0].description, full.access], [long, long]);
  const over = `${long}x`;
  for (const [why, change] of [
    ['沒有 source', (e) => { delete e.data.source; }],
    ['source 沒有 repository／url／path', (e) => { e.data.source = { kind: 'git', official: false, repository: null, url: null, path: null }; }],
    ['source.commit 不是字串', (e) => { e.data.source.commit = {}; }],
    ['沒有版本', (e) => { delete e.data.version; }],
    ['權限說明過長', (e) => { e.data.grants.capabilities[0].description = over; }],
    ['執行層級說明過長', (e) => { e.data.grants.executionDescription = over; }],
    ['貢獻項目的 detail 過長', (e) => { e.data.grants.contributions[0].detail = over; }],
    ['來源網址過長', (e) => { e.data.source.repository = over; }],
  ]) assert.equal(parseOrcaApproval(approvalReply(change)), null, why);
});

test('Orca 回應的欄位型別不對或訊息很長：不丟例外、步驟收尾、保留可讀輸出與手動指令', async () => {
  const bad = [
    (e) => { e.data.update = { growth: { capabilities: { 'terminal:send': true } } }; },
    (e) => { e.data.update = { growth: { contributions: {} } }; },
    (e) => { e.data.update = { growth: 'more' }; },
    (e) => { e.data.update = 'yes'; },
    (e) => { e.data.update = { repositoryMoved: {} }; },
    (e) => { delete e.data.source; e.data.nextSteps = { a: 1 }; },
  ];
  for (const change of bad) assert.equal(parseOrcaApproval(approvalReply(change)), null, String(change));

  const bin = tmpDir(), home = tmpDir();
  writeFakeBin(path.join(bin, ORCA_BIN), '#!/usr/bin/env node\n');
  const need = (stdout) => ({ ok: false, code: 3, stdout, output: 'tail only', error: '結束碼 3' });
  const long = `HEAD ${'p'.repeat(50_000)}`;
  const run = fakeRun([
    ...bad.map((change) => need(approvalReply(change))),
    need(approvalReply((e) => { e.message = long; delete e.data.source; })),
    need(approvalReply((e) => { e.message = long; })),
    need('plain text from a newer Orca'),
  ]);
  const svc = createPluginService({ env: { PATH: bin, ORCA_USER_DATA_PATH: path.join(home, 'no-orca') }, home, system: false, run, snapshot: () => ({ sourceRoot: null, running: '1.0.0', remote: null }) });
  const once = async () => { svc.start(['orca'], { action: 'install' }); const a = (await waitDone(svc)).agents[0]; return { ...a, step: a.steps[0] }; };
  const review = `To review the permissions and approve, run in a terminal: ${ORCA_BIN} plugin install vantist/DevHub`;
  for (const change of bad) {
    const a = await once();
    assert.deepEqual([a.step.state, a.needsApproval, a.approval], ['fail', true, null], String(change));
    assert.ok(a.step.output.includes('needs approval before it can run') && a.step.output.endsWith(review), a.step.output.slice(-200));
  }
  const unread = await once();
  assert.ok(unread.step.output.startsWith('HEAD ') && unread.step.output.endsWith(review), '截斷不影響手動指令');
  assert.ok(unread.step.output.length < 21_000);
  const read = await once();
  assert.ok(read.step.output.includes(long) && read.step.output.endsWith(`--approve ${FP}`), '讀得懂時完整保留');
  assert.equal((await once()).step.output, `plain text from a newer Orca\n\n${review}`);
});

test('介面的輪詢只跟自己開的工作：被另一個工作取代就停下提示，不顯示別人的結果與核准鈕', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/index.html'), 'utf8');
  const start = html.indexOf('async function runPluginJob(');
  const src = html.slice(start, html.indexOf('\n}\n', start) + 2);
  const play = async (polls) => {
    const els = {}, shown = [];
    const $ = (s) => (els[s] ??= { innerHTML: '', classList: { add() {}, remove() {} }, focus() {} });
    const call = async (method) => (method === 'POST' ? { job: { id: 'mine', state: 'running', agents: [] } } : { job: polls.shift() });
    const run = new Function('$', 'call', 't', 'esc', 'sleep', 'plgProgress', 'loadUpdate', 'canRestartServer', `let plgBusy = false, PL = null, U = null; ${src}; return runPluginJob;`)(
      $, call, (k) => k, String, async () => {}, (j) => shown.push(`${j.id}:${j.state}`), async () => {}, () => false);
    await run({ action: 'install', ids: ['orca'] });
    return { shown, body: els['#ppBody'].innerHTML };
  };
  const other = await play([{ id: 'mine', state: 'running', agents: [] }, { id: 'other', state: 'done', agents: [] }]);
  assert.deepEqual(other.shown, ['mine:running', 'mine:running']);
  assert.match(other.body, /plg\.superseded/);
  assert.match((await play([null])).body, /plg\.superseded/, '伺服器重啟後沒有工作');
  const same = await play([{ id: 'mine', state: 'done', ok: true, agents: [] }]);
  assert.deepEqual(same.shown, ['mine:running', 'mine:done', 'mine:done']);
  assert.doesNotMatch(same.body, /superseded/);
});

test('核准：只用上一個工作讀到的 fingerprint；Orca 回新的 fingerprint 要重新核准；舊的 jobId 失效', async () => {
  const bin = tmpDir(), home = tmpDir();
  writeFakeBin(path.join(bin, ORCA_BIN), '#!/usr/bin/env node\n');
  const need = (stdout) => ({ ok: false, code: 3, stdout, output: '', error: '結束碼 3' });
  const run = fakeRun([
    need(approvalReply()),
    need(approvalReply((e) => { e.code = 'approval_stale'; e.data.approvalFingerprint = 'ap1-new0000'; })),
    { ok: true, code: 0, stdout: JSON.stringify({ ok: true, result: { pluginKey: 'vantist.devhub', version: '0.40.0' } }), output: '' },
  ]);
  const svc = createPluginService({ env: { PATH: bin, ORCA_USER_DATA_PATH: path.join(home, 'no-orca') }, home, system: false, run, snapshot: () => ({ sourceRoot: null, running: '1.0.0', remote: null }) });
  svc.start(['orca'], { action: 'install' });
  const first = await waitDone(svc);
  assert.equal(first.agents[0].approval.fingerprint, FP);
  assert.match(first.agents[0].steps[0].output, new RegExp(`Start and resume agents[\\s\\S]*To approve, run: ${ORCA_BIN} plugin install vantist/DevHub --approve ${FP}`), '舊版介面與 CLI 看得到完整權限與指令');
  assert.throws(() => svc.approve('nope'), (e) => e.code === 'pluginNoApproval');
  svc.approve(first.id);
  const second = await waitDone(svc);
  assert.deepEqual([second.action, second.agents[0].needsApproval, second.agents[0].approval.stale, second.agents[0].approval.fingerprint], ['install', true, true, 'ap1-new0000']);
  assert.throws(() => svc.approve(first.id), (e) => e.code === 'pluginNoApproval', '舊結果不能再核准');
  svc.approve(second.id);
  const third = await waitDone(svc);
  assert.equal(third.ok, true);
  assert.equal(third.agents[0].steps[0].output, 'vantist.devhub 0.40.0 installed');
  assert.deepEqual(run.calls.map((c) => c.args.join(' ')), ['plugin install vantist/DevHub --json', `plugin install vantist/DevHub --approve ${FP} --json`, 'plugin install vantist/DevHub --approve ap1-new0000 --json']);
  assert.throws(() => svc.approve(third.id), (e) => e.code === 'pluginNoApproval');
});

test('整合：POST /api/plugins/approve 只收瀏覽器介面的請求；CLI 安裝不會核准', async (t) => {
  const home = tmpDir(), bin = path.join(home, 'bin'), log = path.join(home, 'calls.log');
  fs.mkdirSync(bin);
  // 假的 orca：沒帶正確的 --approve 就回核准要求
  writeFakeBin(path.join(bin, ORCA_BIN), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(log)}, a + '\\n');
if (a.includes('--approve ${FP}')) console.log(JSON.stringify({ ok: true, result: { pluginKey: 'vantist.devhub', version: '0.40.0' } }));
else { process.stdout.write(${JSON.stringify(approvalReply())}); process.exitCode = 3; }
`);
  const port = await freePort();
  const cfg = path.join(home, 'services.json'); fs.writeFileSync(cfg, JSON.stringify({ services: {} }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, DEVHUB_PORT: String(port), DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_PROXY: 'off', DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(home, 'state'), DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: 'false', ORCA_USER_DATA_PATH: path.join(home, 'no-orca') };
  const pk = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  env[pk] = `${bin}${path.delimiter}${env[pk] ?? ''}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
  await waitFor(() => raw(port, 'GET', '/api/server'), { what: 'devhub 啟動' });
  const done = (not) => waitFor(async () => { const j = (await raw(port, 'GET', '/api/plugins')).json.job; return j?.state === 'done' && j.id !== not ? j : null; }, { what: '工作完成' });

  const cli = await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'bin', 'devhub.mjs'), 'plugin', 'install', 'orca', '--yes'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
  assert.equal(cli.code, 1, cli.out);
  assert.match(cli.out, new RegExp(`--approve ${FP}`));
  const job = (await raw(port, 'GET', '/api/plugins')).json.job;
  assert.equal(job.agents[0].approval.fingerprint, FP);

  const browser = { 'X-Devhub-Actor': undefined, 'sec-fetch-site': 'same-origin', origin: `http://127.0.0.1:${port}` };
  const approve = (headers, body = { jobId: job.id }) => {
    const h = Object.fromEntries(Object.entries({ host: `127.0.0.1:${port}`, 'X-Devhub': '1', 'Content-Type': 'application/json', ...headers }).filter(([, v]) => v !== undefined));
    return fetchRaw(port, '/api/plugins/approve', h, body);
  };
  for (const [why, headers] of [['agent（帶 actor）', { ...browser, 'X-Devhub-Actor': 'agent:test' }], ['MCP', { ...browser, 'X-Devhub-Actor': 'mcp:x' }], ['自稱 ui', { ...browser, 'X-Devhub-Actor': 'ui' }], ['空的 actor', { ...browser, 'X-Devhub-Actor': '' }], ['不是瀏覽器', {}]]) {
    const r = await approve(headers);
    assert.deepEqual([r.status, r.json.code], [403, 'pluginApproveUiOnly'], why);
  }
  assert.equal((await approve({ ...browser, origin: 'https://evil.example' })).status, 403);
  // 呼叫端自帶的 fingerprint、指令一律忽略；沒有對應的結果就拒絕
  assert.equal((await approve(browser, { jobId: 'nope', fingerprint: FP })).json.code, 'pluginNoApproval');
  assert.equal(fs.readFileSync(log, 'utf8').includes('--approve'), false, '到這裡沒有核准過');

  assert.equal((await approve(browser, { jobId: job.id, fingerprint: 'ap1-attacker' })).status, 202);
  assert.equal((await done(job.id)).ok, true);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['plugin install vantist/DevHub --json', `plugin install vantist/DevHub --approve ${FP} --json`]);
  const audit = await waitFor(async () => (await raw(port, 'GET', '/api/audit')).json.entries.find((e) => e.action === 'plugin.approve' && e.result === 'ok'), { what: '稽核紀錄' });
  assert.equal(audit.actor, 'ui');

  // 更新要求新權限：同一條路，指令是 update
  const dir = path.join(home, 'no-orca', 'plugins', 'vantist.devhub');
  pkg(path.join(dir, 'abc123'), '0.38.0'); put(path.join(dir, 'current'), 'abc123');
  fs.rmSync(log);
  const finished = (id) => waitFor(async () => { const j = (await raw(port, 'GET', '/api/plugins')).json.job; return j?.id === id && j.state === 'done' ? j : null; }, { what: '工作完成' });
  const started = await raw(port, 'POST', '/api/plugins/update', { body: { agents: ['orca'] } });
  assert.equal(started.status, 202);
  const pending = await finished(started.json.job.id);
  assert.deepEqual([pending.action, pending.agents[0].needsApproval, pending.agents[0].approval.fingerprint], ['update', true, FP]);
  const approved = await approve(browser, { jobId: pending.id });
  assert.equal(approved.status, 202);
  const updated = await finished(approved.json.job.id);
  assert.deepEqual([updated.action, updated.ok], ['update', true]);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['plugin update vantist.devhub --json', `plugin update vantist.devhub --approve ${FP} --json`]);
});
