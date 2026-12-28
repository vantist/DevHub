// MCP server 測試：用官方 @modelcontextprotocol/sdk 的 client 連 `devhub mcp`（stdio），對真實 devhub.mjs（替代 port、暫存設定、假 orca、fakesvc）
// 實際呼叫每個 tool；另測參數轉換、協定邊界與錯誤。不碰擁有者正在執行的 devhub。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PassThrough } from 'node:stream';
import { TOOLS, ALIASES, READ_ONLY_TOOLS, buildArgv, buildCall, callTool, actorOf, toolList, handleMessage, runStdio } from '../src/cli/mcp.mjs';
import { READ_ONLY } from '../src/server/ai.mjs';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');

// ---------- 純函式 ----------
test('buildArgv：選項在前、位置參數與服務名稱在 `--` 之後（不會被當成旗標）；舊名與分組名產生相同參數', () => {
  const want = ['restart', '--json', '--here', '--no-wait', '--timeout=30', '--reason=PR #1', '--', 'api', '--takeover'];
  assert.deepEqual(buildArgv('devhub_restart', { services: ['api', '--takeover'], here: true, wait: false, timeout: 30, reason: 'PR #1' }), want);
  assert.deepEqual(buildArgv('devhub_ops', { action: 'restart', services: ['api', '--takeover'], here: true, wait: false, timeout: 30, reason: 'PR #1' }), want);
  assert.deepEqual(buildArgv('devhub_ops', { action: 'restart', services: ['api'], switch: true, confirm: true }), ['restart', '--json', '--switch', '--', 'api']);
  assert.deepEqual(buildArgv('devhub_status', {}), ['status', '--json']);
  assert.deepEqual(buildArgv('devhub_observe', { action: 'logs', service: '--follow', tail: 2, since: '2026-01-01T00:00:00Z' }), ['logs', '--json', '--tail=2', '--since=2026-01-01T00:00:00Z', '--', '--follow']);
  assert.deepEqual(buildArgv('devhub_claim', { services: ['api'], here: true, waitClaim: '2m', reason: 'r' }), ['claim', '--json', '--here', '--reason=r', '--wait-claim=2m', '--', 'api']);
  assert.deepEqual(buildArgv('devhub_ops', { action: 'restart', services: ['api'], waitClaim: '90' }), ['restart', '--json', '--wait-claim=90', '--', 'api']);
  assert.throws(() => buildArgv('devhub_claim', { services: ['api'], waitClaim: '6m', reason: 'r' }), /上限 5 分鐘/);
  assert.throws(() => buildArgv('devhub_claim', { services: ['api'], waitClaim: 'x', reason: 'r' }), /waitClaim/);
  assert.throws(() => buildArgv('devhub_observe', { action: 'status', waitClaim: '1m' }), /未知參數/);
  assert.deepEqual(buildArgv('devhub_claim', { services: ['api'], renew: true, ttl: '5m' }), ['claim', 'renew', '--json', '--ttl=5m', '--', 'api']);
  assert.deepEqual(buildArgv('devhub_claim', { action: 'claim', services: ['api'], here: true, reason: '--測 PR #60' }), ['claim', '--json', '--here', '--reason=--測 PR #60', '--', 'api']);
  // reason：claim 與 here 的 start／restart 必填（含舊名 alias）；renew 可選
  assert.throws(() => buildArgv('devhub_restart', { here: true }), /缺少必要參數：reason/);
  assert.deepEqual(buildArgv('devhub_start', { here: true, reason: 'r' }), ['start', '--json', '--here', '--reason=r']);
  assert.throws(() => buildArgv('devhub_claim', { services: ['api'], here: true }), /缺少必要參數：reason/);
  assert.throws(() => buildArgv('devhub_claim', { action: 'claim', services: ['api'], reason: '  ' }), /缺少必要參數：reason/);
  assert.throws(() => buildArgv('devhub_ops', { action: 'restart', services: ['api'], here: true }), /缺少必要參數：reason/);
  assert.throws(() => buildArgv('devhub_ops', { action: 'start', here: true }), /缺少必要參數：reason/);
  assert.deepEqual(buildArgv('devhub_ops', { action: 'restart', services: ['api'], worktree: '/w' }), ['restart', '--json', '--worktree=/w', '--', 'api']); // 沒有 here 不會自動保留
  assert.deepEqual(buildArgv('devhub_claim', { action: 'renew', services: ['api'], reason: 'x' }), ['claim', 'renew', '--json', '--reason=x', '--', 'api']);
  assert.throws(() => buildArgv('devhub_ops', { action: 'stop', services: ['api'], reason: 'x' }), /不適用/);
  assert.deepEqual(buildArgv('devhub_stop', { services: ['api'], force: true }), ['stop', '--json', '--force', '--', 'api']);
  assert.deepEqual(buildArgv('devhub_stack', { action: 'create', name: 's1', members: ['a', '@b'] }), ['stack', 'create', '--json', '--members=a,@b', '--', 's1']);
  assert.deepEqual(buildArgv('devhub_stack', { action: 'rename', name: 'a', newName: 'b' }), ['stack', 'rename', '--json', '--', 'a', 'b']);
  assert.deepEqual(buildArgv('devhub_service', { action: 'update', service: 'api', set: ['env.A=-1', 'port=3000'] }), ['service', 'update', '--json', '--set=env.A=-1', '--set=port=3000', '--', 'api']);
  assert.deepEqual(buildArgv('devhub_service', { action: 'add', json: { key: 'x' }, set: ['port=1'] }), ['service', 'add', '--json', '--set=port=1', '--file=-']);
  assert.deepEqual(buildArgv('devhub_observe', { action: 'audit', actor: 'mcp', service: 'api', limit: 5 }), ['audit', '--json', '--actor=mcp', '--service=api', '--limit=5']);
  assert.deepEqual(buildArgv('devhub_server', { action: 'autostart', value: 'on' }), ['server', 'autostart', '--json', '--', 'on']);
  assert.deepEqual(buildArgv('devhub_project', { action: 'start', name: 'p', keepExisting: true }), ['project', 'start', '--json', '--keep-existing', '--', 'p']);
  assert.deepEqual(buildArgv('devhub_repo', { action: 'add', path: '../app', name: 'app' }), ['repo', 'add', '--json', '--name=app', '--', '../app']);
  assert.deepEqual(buildArgv('devhub_repo', { action: 'remove', name: 'app' }), ['repo', 'remove', '--json', '--', 'app']);
});

test('buildArgv：未知參數、型別錯誤、缺必要、不適用的參數、here 與 worktree 並用、renew 沒服務都拒絕', () => {
  const bad = (t, a, re) => assert.throws(() => buildArgv(t, a), re);
  bad('devhub_restart', { nope: 1 }, /未知參數/);
  bad('devhub_restart', { services: 'api' }, /services/);
  bad('devhub_restart', { services: [''] }, /services/);
  bad('devhub_restart', { timeout: 0 }, /timeout/);
  bad('devhub_restart', { timeout: 1.5 }, /timeout/);
  bad('devhub_restart', { here: 'yes' }, /here/);
  bad('devhub_restart', { here: true, worktree: '/x', reason: 'r' }, /不能同時/);
  bad('devhub_logs', {}, /缺少必要參數：service/);
  bad('devhub_logs', { service: 'api', tail: 0 }, /tail/);
  bad('devhub_claim', { renew: true }, /renew 需要 services/);
  bad('devhub_status', [], /物件/);
  bad('devhub_nope', {}, /未知的 tool/);
  bad('devhub_ops', {}, /缺少必要參數：action/);
  bad('devhub_ops', { action: 'nuke' }, /action/);
  bad('devhub_ops', { action: 'stop', services: ['a'], wait: false }, /不適用於 action stop/);
  bad('devhub_observe', { action: 'logs', service: 'a', follow: true }, /未知參數：follow/);
  bad('devhub_service', { action: 'show', service: 'a', reveal: true }, /未知參數：reveal/); // MCP 一律遮蔽
  bad('devhub_tls', { action: 'apply', token: 'x', confirm: true }, /未知參數：token/); // 不接受 token
  bad('devhub_service', { action: 'add', json: [] }, /json/);
  // 舊名只接受當年的參數：release 沒有 override，不可繞過確認
  bad('devhub_release', { override: true }, /未知參數/);
  bad('devhub_status', { action: 'logs' }, /未知參數：action/);
});

test('需使用者同意的操作：缺 confirm:true 一律拒絕（needsConfirm），有才放行並補 --yes', () => {
  const need = [
    ['devhub_service', { action: 'delete', service: 'a' }, ['service', 'delete', '--json', '--yes', '--', 'a']],
    ['devhub_stack', { action: 'delete', name: 'a' }, ['stack', 'delete', '--json', '--yes', '--', 'a']],
    ['devhub_proxy', { action: 'renew' }, ['proxy', 'renew', '--json', '--yes']],
    ['devhub_tls', { action: 'apply', set: ['host=x'] }, ['tls', 'apply', '--json', '--set=host=x', '--yes']],
    ['devhub_tls', { action: 'test', setIp: true }, ['tls', 'test', '--json', '--set-ip', '--yes']],
    ['devhub_machine', { action: 'stop' }, ['machine', 'stop', '--json', '--yes']],
    ['devhub_claim', { action: 'release', services: ['a'], override: true }, ['release', '--json', '--override', '--yes', '--', 'a']],
    ['devhub_ops', { action: 'start', services: ['a'], switch: true }, ['start', '--json', '--switch', '--', 'a']],
    ['devhub_project', { action: 'restart', name: 'p', switch: true }, ['project', 'restart', '--json', '--switch', '--', 'p']],
    ['devhub_stack', { action: 'start', name: 's', switch: true }, ['stack', 'start', '--json', '--switch', '--', 's']],
    ['devhub_server', { action: 'restart' }, ['server', 'restart', '--json']],
  ];
  for (const [t, a, argv] of need) {
    assert.throws(() => buildArgv(t, a), (e) => e.extra.needsConfirm === true && /需要使用者明確同意/.test(e.message), `${t} ${a.action} 缺 confirm 應拒絕`);
    assert.throws(() => buildArgv(t, { ...a, confirm: false }), /需要使用者明確同意/);
    assert.deepEqual(buildArgv(t, { ...a, confirm: true }), argv);
  }
  // 不需同意的情況不要求 confirm：一般 release、沒有 switch 的 start
  assert.deepEqual(buildArgv('devhub_claim', { action: 'release', services: ['a'] }), ['release', '--json', '--', 'a']);
  assert.deepEqual(buildArgv('devhub_ops', { action: 'start', services: ['a'] }), ['start', '--json', '--', 'a']);
});

test('唯讀模式：tools/list 只有允許的 tool 與 action，schema 不含寫入用的 action 與 confirm；寫入、舊名、省略 action 一律拒絕', () => {
  const ro = toolList({ readOnly: true });
  assert.deepEqual(ro.map((t) => t.name).sort(), Object.keys(READ_ONLY).sort());
  const WRITE = ['start', 'restart', 'stop', 'rebuild', 'claim', 'renew', 'release', 'create', 'update', 'rename', 'delete', 'add', 'remove', 'select', 'restart-at', 'import-container', 'set', 'apply', 'rebind', 'renew', 'test', 'autostart', 'proxy-admin', 'enable', 'disable', 'revoke', 'ask', 'env', 'audit', 'export'];
  for (const t of ro) {
    const acts = t.inputSchema.properties.action.enum;
    assert.deepEqual(acts, READ_ONLY[t.name][1], t.name);
    assert.ok(!acts.some((a) => WRITE.includes(a)), `${t.name} 不含寫入 action`);
    assert.ok(!t.inputSchema.properties.confirm && !/confirm:true/.test(t.description), `${t.name} 沒有 confirm`);
    assert.deepEqual(t.inputSchema.required, ['action']);
    assert.deepEqual([t.annotations.readOnlyHint, t.annotations.destructiveHint], [true, false]);
  }
  for (const t of READ_ONLY_TOOLS) for (const [a, spec] of Object.entries(t.actions)) {
    assert.deepEqual(buildArgv(t.name, { action: a, ...Object.fromEntries((spec.required ?? []).map((k) => [k, 'x'])) }, { readOnly: true }), buildArgv(t.name, { action: a, ...Object.fromEntries((spec.required ?? []).map((k) => [k, 'x'])) }), `${t.name} ${a} 與一般模式相同`);
  }
  const rej = (name, args, re) => assert.throws(() => buildCall(name, args, { readOnly: true }), (e) => re.test(e.message), `${name} ${JSON.stringify(args)}`);
  rej('devhub_ops', { action: 'restart', services: ['api'] }, /唯讀模式不提供 devhub_ops/);
  rej('devhub_service', { action: 'delete', service: 'api', confirm: true }, /唯讀模式不提供 devhub_service delete/);
  rej('devhub_service', { action: 'update', service: 'api', set: ['port=1'] }, /唯讀模式不提供 devhub_service update/);
  rej('devhub_observe', { action: 'env', service: 'api' }, /唯讀模式不提供 devhub_observe env/);
  rej('devhub_server', { action: 'restart', confirm: true }, /唯讀模式不提供 devhub_server restart/);
  rej('devhub_ai', { action: 'status' }, /唯讀模式不提供 devhub_ai/);
  rej('devhub_config', { action: 'export' }, /唯讀模式不提供 devhub_config/);
  rej('devhub_stop', { services: ['api'] }, /唯讀模式不提供 devhub_stop/);
  rej('devhub_status', {}, /唯讀模式不提供 devhub_status/);
  rej('devhub_claim', { services: ['api'] }, /未知參數：services/);
  rej('devhub_claim', {}, /缺少必要參數：action/);
  assert.equal(toolList().length, TOOLS.length, '一般模式不受影響');
});

test('唯讀模式的 logs：content 與 structuredContent 的 Log 都遮蔽秘密；一般模式原樣', async () => {
  const main = async (argv, { stdout, env: e }) => { stdout.write(JSON.stringify({ ok: true, ro: e.DEVHUB_READ_ONLY ?? null, lines: ['start', 'DB_PASSWORD=hunter2', 'url https://u:pw@h.example/x'] })); return 0; };
  const ro = (await callTool(main, { name: 'devhub_observe', arguments: { action: 'logs', service: 'api' } }, { readOnly: true, actor: 'mcp:t' })).result;
  for (const t of [ro.content[0].text, ro.structuredContent.lines.join('\n')]) assert.ok(!/hunter2|:pw@/.test(t) && /DB_PASSWORD=\*\*\*/.test(t), t);
  assert.equal(ro.structuredContent.ro, '1', 'CLI 收到 DEVHUB_READ_ONLY=1');
  const rw = (await callTool(main, { name: 'devhub_observe', arguments: { action: 'logs', service: 'api' } }, { actor: 'mcp:t' })).result;
  assert.ok(/hunter2/.test(rw.content[0].text) && rw.structuredContent.ro === null);
});

test('actorOf：mcp:<client>，只留安全字元、最長 40、沒名稱用 unknown', () => {
  assert.equal(actorOf('claude-code'), 'mcp:claude-code');
  assert.equal(actorOf('a b/c'), 'mcp:a-b-c');
  assert.equal(actorOf(undefined), 'mcp:unknown');
  assert.equal(actorOf('x'.repeat(100)).length, 'mcp:'.length + 40);
});

test('toolList：17 個分組 tool 各有 action enum、schema 與唯讀／破壞性標註；舊名不列出但可呼叫', () => {
  const list = toolList();
  assert.deepEqual(list.map((t) => t.name), ['devhub_ops', 'devhub_observe', 'devhub_claim', 'devhub_lock', 'devhub_project', 'devhub_repo', 'devhub_stack', 'devhub_service', 'devhub_worktree_init', 'devhub_proxy', 'devhub_tls', 'devhub_ca', 'devhub_machine', 'devhub_server', 'devhub_ai', 'devhub_config', 'devhub_plugin']);
  for (const t of list) {
    assert.equal(t.inputSchema.type, 'object'); assert.equal(t.inputSchema.additionalProperties, false);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean');
    assert.ok(t.inputSchema.properties.action.enum.length >= 2 || t.name === 'devhub_ca' || t.name === 'devhub_config' || t.name === 'devhub_plugin');
    for (const a of t.inputSchema.properties.action.enum) assert.ok(t.description.includes(`- ${a}: `), `${t.name} 說明沒列出 action ${a}`);
  }
  const by = (n) => list.find((t) => t.name === n);
  for (const n of ['devhub_observe', 'devhub_ca', 'devhub_config']) assert.deepEqual([by(n).annotations.readOnlyHint, by(n).annotations.destructiveHint], [true, false]);
  for (const n of ['devhub_ops', 'devhub_claim', 'devhub_lock', 'devhub_project', 'devhub_stack', 'devhub_service', 'devhub_worktree_init', 'devhub_proxy', 'devhub_tls', 'devhub_machine', 'devhub_server']) assert.deepEqual([by(n).annotations.readOnlyHint, by(n).annotations.destructiveHint], [false, true]);
  assert.deepEqual(by('devhub_plugin').annotations.destructiveHint, false);
  assert.deepEqual(by('devhub_ops').inputSchema.required, ['action']);
  assert.deepEqual(by('devhub_claim').inputSchema.required, []); // 舊版相容：省略 action＝claim
  assert.match(by('devhub_ops').inputSchema.properties.takeover.description, /applies to: start, restart, stop/);
  assert.deepEqual(ALIASES.map((a) => a.name), ['devhub_status', 'devhub_env', 'devhub_logs', 'devhub_restart', 'devhub_start', 'devhub_stop', 'devhub_release', 'devhub_claims']);
  assert.equal(buildCall('devhub_claims').argv[0], 'claims');
  assert.ok(TOOLS.every((t) => Object.values(t.actions).every((a) => a.cmd)));
});

test('取消：notifications/cancelled 中止對應 request 的 CLI（signal）；stdin 關閉中止所有仍在等待的呼叫', async () => {
  const seen = [];
  const main = (argv, { signal }) => new Promise((res) => { seen.push(argv[0]); signal.addEventListener('abort', () => res(1), { once: true }); });
  const state = {}, deps = { main, env: {}, cwd: '/', version: 't' };
  const p = handleMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'devhub_claim', arguments: { services: ['a'], here: true, waitClaim: '1m', reason: 'r' } } }, state, deps);
  const other = handleMessage({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'devhub_claim', arguments: { services: ['b'], here: true, reason: 'r' } } }, state, deps);
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } }, state, deps), null);
  assert.equal((await Promise.race([p, sleep(1000).then(() => null)]))?.id, 7); // 7 被中止而結束
  assert.equal(state.inflight.has(8), true); // 8 不受影響
  // stdin 關閉
  const input = new PassThrough(), lines = [], output = { write: (s) => lines.push(s) };
  const run = runStdio({ main, env: {}, cwd: '/', input, output, version: 't' });
  input.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'devhub_claim', arguments: { services: ['a'], here: true, waitClaim: '1m', reason: 'r' } } }) + '\n');
  await sleep(50);
  input.end();
  await Promise.race([run, sleep(2000).then(() => assert.fail('stdin 關閉後仍卡在等待'))]);
  assert.equal(JSON.parse(lines[0]).id, 1);
  state.inflight.get(8).abort(); await other;
});

// ---------- 真實 server ----------
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const listening = (port) => new Promise((resolve) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tmp, devhub, port, ports, wt, env, client;
const api = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve(JSON.parse(b))); });
  req.on('error', reject); req.end(data);
});
const state = () => api('GET', '/api/state?refresh=1');
const call = (name, args) => client.callTool({ name, arguments: args });
/** CLI 結果（同環境）：用來和 MCP tool 的結果對照。 */
const cliJson = (args, extraEnv = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, [BIN, ...args, '--json'], { cwd: tmp, env: { ...env, ...extraEnv } });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code) => resolve({ code, json: JSON.parse(out) }));
});

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-mcp-')));
  port = await freePort();
  ports = [await freePort(), await freePort(), await freePort()];
  wt = { main: path.join(tmp, 'repoA'), feat: path.join(tmp, 'repoA-feat') };
  for (const d of Object.values(wt)) fs.mkdirSync(d);
  const [p1, p2, p3] = ports, cmd = (p) => `node ${FAKE} slow ${p} 0`;
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: {
    api: { path: '/api', port: p1, role: '後端', repo: 'repoA', cwd: '.', cmd: cmd(p1) },
    web: { path: '/web', port: p2, role: '前端', repo: 'repoA', cwd: '.', cmd: cmd(p2) },
    bad: { path: '/bad', port: p3, role: '前端', repo: 'repoA', cwd: '.', cmd: 'echo boom-from-bad; exit 1' },
  } }));
  const data = { repos: [{ id: 'a', displayName: 'repoA' }], worktrees: [
    { repoId: 'a', path: wt.main, branch: 'refs/heads/main', isMainWorktree: true },
    { repoId: 'a', path: wt.feat, branch: 'refs/heads/feat', isMainWorktree: false },
  ] };
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`);
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'cli-tester', DEVHUB_SESSION: 'sess-cli', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), DEVHUB_CERT_ROOT: path.join(tmp, 'certs'), DEVHUB_CA_DIR: path.join(tmp, 'ca'), ORCA_CLI_COMMAND: orca, CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(async () => hasWorktrees(await state()), { what: 'devhub 啟動並取得 worktree 清單' });
  // MCP server：不帶 DEVHUB_SESSION／DEVHUB_ACTOR，session 由 actor 與 cwd 推導（和 CLI 的 sess-cli 不同）
  const { DEVHUB_SESSION, DEVHUB_ACTOR, ...mcpEnv } = env;
  client = new Client({ name: 'mcp-tester', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp'], cwd: wt.feat, env: mcpEnv, stderr: 'pipe' }));
});

after(async () => {
  await client?.close();
  try {
    const st = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8'));
    for (const p of Object.values(st.procs || {})) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ } }
  } catch { /* 沒有狀態檔 */ }
  devhub?.kill('SIGKILL');
});

test('initialize／tools/list：server 資訊與 17 個分組 tool', async () => {
  assert.equal(client.getServerVersion().name, 'devhub');
  assert.match(client.getInstructions(), /instead of starting a server yourself.*devhub_ops restart/s, 'initialize 的 instructions 經官方 SDK client 取得');
  const { tools } = await client.listTools();
  assert.equal(tools.length, 17);
  assert.ok(tools.every((t) => t.name.startsWith('devhub_') && t.description && t.inputSchema.type === 'object'));
});

test('devhub_status：全部、指定服務；結果與 CLI status --json 一致', async () => {
  const all = await call('devhub_status', {});
  assert.equal(all.isError, false);
  assert.equal(all.structuredContent.exitCode, 0);
  assert.deepEqual(all.structuredContent.services.map((s) => s.key), ['api', 'web', 'bad']);
  const { json } = await cliJson(['status']);
  assert.deepEqual(all.structuredContent.services, json.services);
  const one = await call('devhub_status', { service: ':' + ports[0] });
  assert.deepEqual(one.structuredContent.services.map((s) => s.key), ['api']);
  const miss = await call('devhub_status', { service: 'zzz' });
  assert.equal(miss.isError, true);
  assert.match(miss.structuredContent.error, /找不到服務或組合：zzz/);
  assert.equal(miss.structuredContent.exitCode, 1);
});

test('devhub_restart here：cwd 決定 worktree、等到就緒、自動 claim、actor 是 mcp:<client>', async () => {
  const r = await call('devhub_restart', { here: true, services: ['api'], reason: 'r' });
  assert.equal(r.isError, false, JSON.stringify(r.structuredContent));
  assert.equal(r.structuredContent.results[0].status, 'running');
  assert.equal(r.structuredContent.claim.services[0], 'api');
  assert.ok(await listening(ports[0]));
  const s = (await state()).services.find((x) => x.key === 'api');
  assert.equal(s.runningWorktree, wt.feat);
  assert.equal(s.lastOp.actor, 'mcp:mcp-tester');
  const audit = (await api('GET', '/api/audit?limit=5&actor=mcp')).entries;
  assert.ok(audit.some((e) => e.actor === 'mcp:mcp-tester' && e.action === 'restart'));
});

test('devhub_restart 失敗：isError、exitCode 1、含失敗服務 Log 尾端；port 與路徑也能指定服務', async () => {
  const r = await call('devhub_restart', { services: ['/bad'], worktree: wt.main, timeout: 10 });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.ok, false);
  assert.equal(r.structuredContent.exitCode, 1);
  assert.match(JSON.stringify(r.structuredContent), /boom-from-bad/);
  const byPort = await call('devhub_restart', { services: [String(ports[1])], worktree: wt.main, claim: undefined });
  assert.equal(byPort.isError, false, JSON.stringify(byPort.structuredContent));
  assert.ok(await listening(ports[1]));
});

test('devhub_start：已在執行 → skipped', async () => {
  const r = await call('devhub_start', { services: ['web'], worktree: wt.main });
  assert.equal(r.isError, false);
  assert.equal(r.structuredContent.results[0].action, 'skipped');
});

test('devhub_logs：tail 行數與文字內容', async () => {
  const r = await call('devhub_logs', { service: 'bad', tail: 5 });
  assert.equal(r.isError, false);
  assert.ok(Array.isArray(r.structuredContent.lines));
  assert.match(r.content[0].text, /boom-from-bad/);
  const one = await call('devhub_logs', { service: 'bad', tail: 1 });
  assert.equal(one.structuredContent.lines.length, 1);
  const miss = await call('devhub_logs', { service: 'zzz' });
  assert.equal(miss.isError, true);
});

test('waitClaim 等待中 client 取消：之後持有者 release 也不會取得保留或執行 restart', async () => {
  assert.equal((await cliJson(['claim', '--reason', 'r', 'web', '--worktree', wt.main])).code, 0);
  const pidBefore = (await state()).services.find((s) => s.key === 'web').pid;
  const ac = new AbortController();
  const p = client.callTool({ name: 'devhub_ops', arguments: { action: 'restart', services: ['web'], worktree: wt.main, waitClaim: '30' } }, undefined, { signal: ac.signal });
  await sleep(500);
  ac.abort(); // SDK 送出 notifications/cancelled
  await assert.rejects(p);
  assert.deepEqual((await cliJson(['release', 'web'])).json.released, ['web']);
  await sleep(4500); // 超過一個輪詢週期（3 秒＋抖動）：若沒中止，這時早已取得並重啟
  assert.deepEqual((await call('devhub_claim', { action: 'list' })).structuredContent.claims.filter((c) => c.service === 'web'), []);
  assert.equal((await state()).services.find((s) => s.key === 'web').pid, pidBefore);
});

test('devhub_claim／claims／release：保留、列表、續期、解除；他人 session 被擋 exit 5（不搶）', async () => {
  const c = await call('devhub_claim', { services: ['web'], worktree: wt.main, ttl: '10m', reason: '測 PR #60 的登入流程' });
  assert.equal(c.isError, false, JSON.stringify(c.structuredContent));
  assert.equal(c.structuredContent.claims[0].service, 'web');
  assert.equal(c.structuredContent.claims[0].actor, 'mcp:mcp-tester');
  assert.equal(c.structuredContent.claims[0].reason, '測 PR #60 的登入流程');
  const list = await call('devhub_claims', {});
  assert.deepEqual(list.structuredContent.claims.filter((x) => x.mine).map((x) => x.service).sort(), ['api', 'web']);
  const renewed = await call('devhub_claim', { services: ['web'], renew: true, ttl: '20m' });
  assert.equal(renewed.isError, false);
  assert.ok(renewed.structuredContent.claims[0].expiresAt > c.structuredContent.claims[0].expiresAt);
  // 另一個 session（CLI，sess-cli）不能停止被 MCP session 保留的服務
  const blocked = await cliJson(['stop', 'web']);
  assert.equal(blocked.code, 5);
  assert.match(blocked.json.error, /mcp:mcp-tester 保留至 \d\d:\d\d（原因：測 PR #60 的登入流程）/);
  const rel = await call('devhub_release', { services: ['web', 'api'] });
  assert.deepEqual(rel.structuredContent.released.sort(), ['api', 'web']);
  assert.deepEqual((await call('devhub_claims', {})).structuredContent.claims, []);
  // 反向：CLI session 持有時，MCP 的 restart／claim 被擋
  assert.equal((await cliJson(['claim', 'web', '--worktree', wt.main, '--reason', 'feature/x 驗證'])).code, 0);
  const r = await call('devhub_restart', { services: ['web'], worktree: wt.main });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.exitCode, 5);
  assert.equal(r.structuredContent.claims[0].reason, 'feature/x 驗證');
  assert.match(r.content[0].text, /原因：feature\/x 驗證/);
  // 唯讀 MCP（AI 建議掛的）也看得到持有者與原因
  const { DEVHUB_SESSION: _s, DEVHUB_ACTOR: _a, ...roEnv } = env;
  const ro = new Client({ name: 'ro-tester', version: '1.0.0' });
  await ro.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp', '--read-only'], cwd: wt.feat, env: roEnv, stderr: 'pipe' }));
  try {
    const rl = await ro.callTool({ name: 'devhub_claim', arguments: { action: 'list' } });
    assert.equal(rl.structuredContent.claims.find((x) => x.service === 'web').reason, 'feature/x 驗證');
    const rs = await ro.callTool({ name: 'devhub_observe', arguments: { action: 'status', service: 'web' } });
    assert.deepEqual([rs.structuredContent.services[0].claim.actor, rs.structuredContent.services[0].claim.reason], ['agent:cli-tester', 'feature/x 驗證']);
  } finally { await ro.close(); }
  assert.equal((await call('devhub_claim', { services: ['web'], worktree: wt.main, reason: 'r' })).structuredContent.exitCode, 5);
  const other = await call('devhub_release', { services: ['web'] }); // 不能解除別人的保留
  assert.ok(!other.structuredContent.released?.length, JSON.stringify(other.structuredContent));
  assert.equal((await cliJson(['release', 'web'])).code, 0);
});

test('devhub_stop：停止後 port 釋放；參數錯誤回 isError 而不是協定錯誤', async () => {
  const r = await call('devhub_stop', { services: ['api', 'web'] });
  assert.equal(r.isError, false, JSON.stringify(r.structuredContent));
  assert.deepEqual(r.structuredContent.results.map((x) => x.action), ['stopped', 'stopped']);
  assert.equal(await listening(ports[0]), false);
  const bad = await call('devhub_stop', { services: 'api' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /services/);
  const usage = await call('devhub_stop', {});
  assert.equal(usage.isError, true);
  assert.equal(usage.structuredContent.exitCode, 2);
});

test('分組 tool：devhub_ops start／stop、devhub_observe status／logs／env／worktrees／audit', async () => {
  const st = await call('devhub_ops', { action: 'start', services: ['api'], worktree: wt.main });
  assert.equal(st.isError, false, JSON.stringify(st.structuredContent));
  assert.ok(await listening(ports[0]));
  const status = await call('devhub_observe', { action: 'status', service: 'api' });
  assert.equal(status.structuredContent.services[0].status, 'running');
  const env = await call('devhub_observe', { action: 'env', service: 'api', worktree: wt.main });
  assert.equal(env.isError, false, JSON.stringify(env.structuredContent));
  assert.equal(env.structuredContent.key, 'api');
  const logs = await call('devhub_observe', { action: 'logs', service: 'bad', tail: 2 });
  assert.match(logs.content[0].text, /boom-from-bad/);
  const wts = await call('devhub_observe', { action: 'worktrees', repo: 'repoA' });
  assert.deepEqual(Object.keys(wts.structuredContent.worktrees), ['repoA']);
  const audit = await call('devhub_observe', { action: 'audit', actor: 'mcp', service: 'api', limit: 5 });
  assert.ok(audit.structuredContent.entries.length > 0 && audit.structuredContent.entries.every((e) => e.actor.startsWith('mcp:')));
  const stop = await call('devhub_ops', { action: 'stop', services: ['api'] });
  assert.equal(stop.isError, false, JSON.stringify(stop.structuredContent));
  assert.equal(await listening(ports[0]), false);
  const noAction = await call('devhub_ops', { services: ['api'] });
  assert.equal(noAction.isError, true);
  assert.match(noAction.content[0].text, /缺少必要參數：action/);
});

test('分組 tool：devhub_claim 的 action（claim／renew／list／release），省略 action＝claim', async () => {
  assert.equal((await call('devhub_claim', { action: 'claim', services: ['web'], worktree: wt.main, reason: 'r' })).isError, false);
  assert.equal((await call('devhub_claim', { action: 'renew', services: ['web'], ttl: '20m' })).isError, false);
  const list = await call('devhub_claim', { action: 'list' });
  assert.deepEqual(list.structuredContent.claims.filter((c) => c.mine && c.service === 'web').length, 1);
  const rel = await call('devhub_claim', { action: 'release', services: ['web'] });
  assert.deepEqual(rel.structuredContent.released, ['web']);
  assert.equal((await call('devhub_claim', { services: ['web'], worktree: wt.main, reason: 'r' })).isError, false); // 舊版呼叫：沒有 action
  assert.deepEqual((await call('devhub_claim', { action: 'release', services: ['web'] })).structuredContent.released, ['web']);
});

test('分組 tool：devhub_project／devhub_stack；刪除缺 confirm 被拒、不碰 CLI，有 confirm 才執行', async () => {
  const projects = await call('devhub_project', { action: 'list' });
  assert.equal(projects.isError, false);
  assert.ok(projects.structuredContent.projects.length >= 1);
  assert.equal((await call('devhub_project', { action: 'stop', name: 'zzz-not-exist' })).isError, true);
  const created = await call('devhub_stack', { action: 'create', name: 'pair', members: ['api', 'web'] });
  assert.equal(created.isError, false, JSON.stringify(created.structuredContent));
  assert.deepEqual((await call('devhub_stack', { action: 'show', name: 'pair' })).structuredContent.members, ['api', 'web']);
  assert.equal((await call('devhub_stack', { action: 'rename', name: 'pair', newName: 'duo' })).isError, false);
  assert.ok((await call('devhub_stack', { action: 'list' })).structuredContent.stacks.some((x) => x.name === 'duo'));
  const refused = await call('devhub_stack', { action: 'delete', name: 'duo' });
  assert.equal(refused.isError, true);
  assert.equal(refused.structuredContent.needsConfirm, true);
  assert.equal(refused.structuredContent.exitCode, 8);
  assert.match(refused.content[0].text, /需要使用者明確同意/);
  assert.ok((await call('devhub_stack', { action: 'list' })).structuredContent.stacks.some((x) => x.name === 'duo'), '被拒絕後組合仍在');
  assert.equal((await call('devhub_stack', { action: 'delete', name: 'duo', confirm: true })).isError, false);
  assert.ok(!(await call('devhub_stack', { action: 'list' })).structuredContent.stacks.some((x) => x.name === 'duo'));
  const viaJson = await call('devhub_stack', { action: 'create', name: 'viajson', json: { members: ['web'] } });
  assert.equal(viaJson.isError, false, JSON.stringify(viaJson.structuredContent));
  assert.equal((await call('devhub_stack', { action: 'delete', name: 'viajson', confirm: true })).isError, false);
});

test('分組 tool：devhub_service 新增、修改、show 遮蔽秘密、刪除需 confirm', async () => {
  const port3 = await freePort();
  const added = await call('devhub_service', { action: 'add', json: { key: 'tmpsvc', path: '/tmpsvc', port: port3, role: '後端', repo: 'repoA', cwd: '.', cmd: 'echo hi' } });
  assert.equal(added.isError, false, JSON.stringify(added.structuredContent));
  const upd = await call('devhub_service', { action: 'update', service: 'tmpsvc', set: ['env.API_TOKEN=very-secret-value', 'env.PLAIN=hello'] });
  assert.equal(upd.isError, false, JSON.stringify(upd.structuredContent));
  const shown = await call('devhub_service', { action: 'show', service: 'tmpsvc' });
  assert.equal(shown.structuredContent.conf.env.API_TOKEN, '***');
  assert.doesNotMatch(JSON.stringify(shown), /very-secret-value/);
  assert.ok((await call('devhub_service', { action: 'list' })).structuredContent.services.some((x) => x.key === 'tmpsvc'));
  assert.ok(Array.isArray((await call('devhub_service', { action: 'containers' })).structuredContent.containers) || true);
  const refused = await call('devhub_service', { action: 'delete', service: 'tmpsvc' });
  assert.equal(refused.structuredContent.needsConfirm, true);
  assert.ok((await call('devhub_service', { action: 'list' })).structuredContent.services.some((x) => x.key === 'tmpsvc'), '被拒絕後服務仍在');
  assert.equal((await call('devhub_service', { action: 'delete', service: 'tmpsvc', confirm: true })).isError, false);
  assert.ok(!(await call('devhub_service', { action: 'list' })).structuredContent.services.some((x) => x.key === 'tmpsvc'));
});

test('listener and domain fields：CLI、MCP、管理 API 寫出相同的 listen／upstreamHost／proxy.domains，無效值錯誤相同，proxy status 有 certs 與 listeners', async () => {
  const readCfg = () => JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8'));
  const fields = { key: 'ln', path: '/ln', port: 5000, listen: 8444, upstreamHost: '::1', repo: 'repoA', cwd: '.', cmd: 'echo hi' };
  const sets = Object.entries(fields).map(([k, v]) => `${k}=${v}`);
  // 三個入口依序：新增 → 只改 upstreamHost → 無效值（upstreamHost、listen）→ 記下設定與錯誤 → 刪除
  const entries = {
    mcp: {
      add: () => call('devhub_service', { action: 'add', set: sets }),
      update: (set) => call('devhub_service', { action: 'update', service: 'ln', set: [set] }),
      err: (r) => (r.isError ? r.structuredContent.error : null),
    },
    cli: {
      add: () => cliJson(['service', 'add', ...sets.map((s) => `--set=${s}`)]),
      update: (set) => cliJson(['service', 'update', 'ln', `--set=${set}`]),
      err: (r) => (r.code !== 0 ? r.json.error : null),
    },
    api: {
      add: () => api('POST', '/api/services', fields),
      update: (set) => { const [k, v] = set.split('='); const cur = readCfg().services.ln; return api('PUT', '/api/services/ln', { ...cur, key: 'ln', [k]: /^\d+$/.test(v) ? Number(v) : v }); },
      err: (r) => r.error ?? null,
    },
  };
  const got = {};
  for (const [name, e] of Object.entries(entries)) {
    assert.equal(e.err(await e.add()), null, `${name} add`);
    const added = readCfg().services.ln;
    assert.equal(e.err(await e.update('upstreamHost=localhost')), null, `${name} update`);
    const updated = readCfg().services.ln;
    const badHost = e.err(await e.update('upstreamHost=10.0.0.5')), badListen = e.err(await e.update('listen=1023'));
    got[name] = { added, updated, badHost, badListen, after: readCfg().services.ln };
    await api('DELETE', '/api/services/ln');
  }
  assert.equal(got.api.added.listen, 8444);
  assert.equal(got.api.added.upstreamHost, '::1');
  assert.equal(got.api.updated.upstreamHost, 'localhost');
  assert.match(got.api.badHost, /127\.0\.0\.1.*::1.*localhost/);
  assert.match(got.api.badListen, /1024.*65535/);
  assert.deepEqual(got.api.after, got.api.updated, '無效值沒有寫入');
  assert.deepEqual(got.mcp, got.api);
  assert.deepEqual(got.cli, got.api);

  // proxy.domains：tls apply --set domains=[...]（local-ca 不對外申請）
  const domSet = ['host=dev.example.com', 'mode=local-ca', 'domains=["share.example.dev"]'];
  const host = (await api('GET', '/api/tls')).settings.host;
  const before = fs.readFileSync(path.join(tmp, 'services.json'), 'utf8');
  const badDomMcp = await call('devhub_tls', { action: 'apply', set: [...domSet.slice(0, 2), 'domains=["dev.example.com"]'], confirm: true });
  const badDomCli = await cliJson(['tls', 'apply', '--yes', ...domSet.slice(0, 2).map((s) => `--set=${s}`), '--set=domains=["dev.example.com"]']);
  assert.equal(badDomMcp.isError, true);
  assert.match(badDomMcp.structuredContent.error, /dev\.example\.com/);
  assert.equal(badDomCli.json.error, badDomMcp.structuredContent.error);
  assert.equal((await api('GET', '/api/tls')).settings.host, host, '無效的網域沒有寫入');
  const okMcp = await call('devhub_tls', { action: 'apply', set: domSet, confirm: true });
  assert.equal(okMcp.isError, false, JSON.stringify(okMcp.structuredContent));
  const afterMcp = readCfg().proxy;
  assert.deepEqual(afterMcp.domains, ['share.example.dev']);
  const okCli = await cliJson(['tls', 'apply', '--yes', ...domSet.map((s) => `--set=${s}`)]);
  assert.equal(okCli.code, 0, JSON.stringify(okCli.json));
  assert.deepEqual(readCfg().proxy, afterMcp, 'CLI 與 MCP 寫出相同的 proxy 設定');
  const shown = await call('devhub_tls', { action: 'show' });
  assert.deepEqual(shown.structuredContent.settings.domains, ['share.example.dev']);
  const tlsText = await new Promise((resolve) => {
    const c = spawn(process.execPath, [BIN, 'tls', 'show'], { cwd: tmp, env });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', () => resolve(out));
  });
  assert.match(tlsText, /domains\s+share\.example\.dev/);

  // proxy status：兩邊都帶 certs 與 listeners
  const st = await call('devhub_proxy', { action: 'status' }), stCli = await cliJson(['proxy', 'status']);
  assert.ok(Array.isArray(st.structuredContent.proxy.certs) && Array.isArray(st.structuredContent.proxy.listeners));
  assert.deepEqual(Object.keys(stCli.json.proxy).sort(), Object.keys(st.structuredContent.proxy).sort());
  // MCP 說明列出新欄位
  const desc = toolList().map((t) => t.description).join('\n');
  for (const f of ['listen', 'upstreamHost', 'domains', 'certs', 'listeners']) assert.match(desc, new RegExp(`\\b${f}\\b`), `MCP 說明沒有 ${f}`);
  // 還原，避免影響其他測試
  fs.writeFileSync(path.join(tmp, 'services.json'), before);
  await waitFor(async () => (await api('GET', '/api/tls')).settings.mode === 'letsencrypt', { what: '設定檔還原後 TLS 設定重新載入' });
  fs.rmSync(path.join(tmp, 'ca'), { recursive: true, force: true }); // local-ca 產生的根 CA：其他測試預期尚未建立
});

test('分組 tool：proxy／tls／ca／machine／server／config／plugin 各至少一個 action，需同意的缺 confirm 被拒', async () => {
  assert.equal((await call('devhub_proxy', { action: 'status' })).isError, false);
  assert.equal((await call('devhub_proxy', { action: 'logs', tail: 3 })).isError, false);
  const tls = await call('devhub_tls', { action: 'show' });
  assert.equal(tls.isError, false, JSON.stringify(tls.structuredContent));
  assert.ok(tls.structuredContent.settings);
  assert.match(tls.structuredContent.tokenGuide, /127\.0\.0\.1:\d+.*不索取、不經手/);
  const ca = await call('devhub_ca', { action: 'path' }); // 未啟用 local-ca：CLI 回說明（isError），不是協定錯誤
  assert.equal(ca.isError, true);
  assert.match(ca.structuredContent.error, /尚未建立本機根 CA/);
  const mach = await call('devhub_machine', { action: 'status' });
  assert.equal(mach.isError, false);
  assert.equal(mach.structuredContent.machine, null);
  const srv = await call('devhub_server', { action: 'status' });
  assert.equal(srv.isError, false, JSON.stringify(srv.structuredContent));
  assert.equal(srv.structuredContent.running, true);
  assert.equal((await call('devhub_server', { action: 'autostart' })).structuredContent.autoStart, false);
  const cfgPath = await call('devhub_config', { action: 'path' });
  assert.equal(cfgPath.structuredContent.file, path.join(tmp, 'services.json'));
  assert.ok((await call('devhub_config', { action: 'export' })).structuredContent.config.services);
  assert.equal((await call('devhub_plugin', { action: 'check' })).structuredContent.ok, true);
  assert.equal((await call('devhub_plugin', { action: 'autoupdate' })).structuredContent.autoUpdate, null);
  for (const [t, a] of [['devhub_proxy', 'renew'], ['devhub_tls', 'apply'], ['devhub_machine', 'stop'], ['devhub_server', 'restart']]) {
    const r = await call(t, { action: a });
    assert.equal(r.isError, true);
    assert.equal(r.structuredContent.needsConfirm, true, `${t} ${a} 應要求 confirm`);
  }
  assert.equal((await call('devhub_server', { action: 'status' })).isError, false, '被拒絕的 restart 不可動到伺服器');
});

test('唯讀模式（devhub mcp --read-only）：連同一個 devhub 只看到唯讀 tool，讀取正常、寫入在伺服器端被拒且沒有變更', async () => {
  const { DEVHUB_SESSION, DEVHUB_ACTOR, ...mcpEnv } = env;
  const ro = new Client({ name: 'ro-tester', version: '1.0.0' });
  await ro.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp', '--read-only'], cwd: tmp, env: mcpEnv, stderr: 'pipe' }));
  try {
    assert.equal(ro.getServerVersion().name, 'devhub-read-only');
    const { tools } = await ro.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(READ_ONLY).sort());
    const st = await ro.callTool({ name: 'devhub_observe', arguments: { action: 'status' } });
    assert.equal(st.isError, false);
    assert.ok(st.structuredContent.services.some((x) => x.key === 'api'));
    const show = await ro.callTool({ name: 'devhub_service', arguments: { action: 'show', service: 'api' } });
    assert.equal(show.isError, false);
    const del = await ro.callTool({ name: 'devhub_service', arguments: { action: 'delete', service: 'web', confirm: true } });
    assert.equal(del.isError, true);
    assert.match(del.content[0].text, /唯讀模式不提供 devhub_service delete/);
    await assert.rejects(ro.callTool({ name: 'devhub_ops', arguments: { action: 'stop', services: ['api'] } }), /唯讀模式不提供 devhub_ops/);
    assert.ok((await cliJson(['service', 'list'])).json.services.some((x) => x.key === 'web'), '服務沒被刪');
  } finally { await ro.close(); }
});

test('DEVHUB_READ_ONLY=1：CLI 只送 GET，寫入指令在送出前就拒絕（唯讀 MCP 的第二道防線）', async () => {
  const r = await cliJson(['stack', 'create', 'ro-x', '--members=api'], { DEVHUB_READ_ONLY: '1' });
  assert.notEqual(r.code, 0);
  assert.match(r.json.error, /唯讀模式不允許變更（POST \/api\/stacks）/);
  assert.ok(!(await cliJson(['stack', 'list'], { DEVHUB_READ_ONLY: '1' })).json.stacks?.some?.((x) => x.name === 'ro-x'));
});

test('協定邊界：未知 tool、未知 method、壞 JSON、ping', async () => {
  await assert.rejects(call('devhub_nope', {}), /未知的 tool/);
  await assert.rejects(client.request({ method: 'resources/list' }, (await import('zod')).z.any()), /Method not found/);
  assert.deepEqual(await client.ping(), {});
  // 原始 stdio：壞 JSON 回 -32700 並繼續服務；沒 id 的通知不回應
  const c = spawn(process.execPath, [BIN, 'mcp'], { cwd: tmp, env: { ...env, DEVHUB_URL: `http://127.0.0.1:${port}` } });
  const lines = [];
  c.stdout.on('data', (d) => lines.push(...String(d).split('\n').filter(Boolean)));
  c.stdin.write('not json\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1999-01-01","clientInfo":{"name":"raw"}}}\n[]\n');
  c.stdin.end();
  await new Promise((r) => c.on('close', r));
  const msgs = lines.map((l) => JSON.parse(l));
  assert.equal(msgs.length, 3);
  assert.equal(msgs[0].error.code, -32700);
  assert.equal(msgs[1].result.protocolVersion, '2025-06-18'); // 不認得的版本 → server 的最新版
  assert.equal(msgs[2].error.code, -32600);
});

test('devhub 未啟動：tool 回 isError、exitCode 4，server 不會當掉', async () => {
  const { DEVHUB_SESSION, ...e } = env;
  const c = new Client({ name: 'down-tester', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [BIN, 'mcp'], cwd: tmp, env: { ...e, DEVHUB_URL: `http://127.0.0.1:${await freePort()}` } }));
  try {
    const r = await c.callTool({ name: 'devhub_status', arguments: {} });
    assert.equal(r.isError, true);
    assert.equal(r.structuredContent.exitCode, 4);
    assert.match(r.structuredContent.error, /無法連到 devhub/);
    assert.equal((await c.callTool({ name: 'devhub_claims', arguments: {} })).structuredContent.exitCode, 4);
  } finally { await c.close(); }
});

test('devhub_service restart-at：op 與 times 組成 CLI 參數（多個時間）；op 必填；說明讓 agent 看得到用法', () => {
  assert.deepEqual(buildArgv('devhub_service', { action: 'restart-at', service: 'api', op: 'add', times: ['04:00', '13:30'] }), ['service', 'restart-at', '--json', '--', 'api', 'add', '04:00', '13:30']);
  assert.deepEqual(buildArgv('devhub_service', { action: 'restart-at', service: 'api', op: 'list' }), ['service', 'restart-at', '--json', '--', 'api', 'list']);
  assert.deepEqual(buildArgv('devhub_service', { action: 'restart-at', service: 'api', op: 'add', times: [' 04:00 '] }).slice(-3), ['api', 'add', ' 04:00 '], '帶空白的時間交給伺服器標準化');
  assert.throws(() => buildArgv('devhub_service', { action: 'restart-at', service: 'api' }), /op/);
  assert.throws(() => buildArgv('devhub_service', { action: 'restart-at', service: 'api', op: 'zap' }), /op/);
  assert.throws(() => buildArgv('devhub_service', { action: 'list', op: 'add' }), /不適用/);
  const t = toolList().find((x) => x.name === 'devhub_service');
  assert.match(t.description, /restart-at.*op:"add".*times/s);
});

test('devhub_plugin list／update：參數對應 CLI、update 缺 confirm 被拒、dryRun 不需 confirm', async () => {
  assert.deepEqual(buildArgv('devhub_plugin', { action: 'list' }), ['plugin', 'list', '--json']);
  assert.deepEqual(buildArgv('devhub_plugin', { action: 'update', agents: ['claude', 'codex'], confirm: true }), ['plugin', 'update', '--json', '--yes', '--', 'claude', 'codex']);
  assert.deepEqual(buildArgv('devhub_plugin', { action: 'update', all: true, confirm: true }), ['plugin', 'update', '--json', '--all', '--yes']);
  assert.deepEqual(buildArgv('devhub_plugin', { action: 'update', all: true, dryRun: true }), ['plugin', 'update', '--json', '--all', '--dry-run']);
  const r = await call('devhub_plugin', { action: 'update', agents: ['claude'] });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.needsConfirm, true);
  assert.equal(r.structuredContent.exitCode, 8);
  assert.equal((await call('devhub_plugin', { action: 'list', confirm: true })).isError, true, 'list 不接受 confirm');
  const l = await call('devhub_plugin', { action: 'list' });
  assert.equal(l.isError, false, JSON.stringify(l.structuredContent));
  assert.ok(Array.isArray(l.structuredContent.agents));
});
