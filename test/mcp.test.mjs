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
import { TOOLS, buildArgv, actorOf, toolList } from '../mcp.mjs';
import { waitFor, hasWorktrees } from './wait.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const FAKE = path.join(ROOT, 'testdata/fakesvc.mjs');
const tool = (n) => TOOLS.find((t) => t.name === n);

// ---------- 純函式 ----------
test('buildArgv：選項在前、服務名稱在 `--` 之後（名稱不會被當成旗標）', () => {
  assert.deepEqual(buildArgv(tool('devhub_restart'), { services: ['api', '--takeover'], here: true, wait: false, timeout: 30, switch: true }),
    ['restart', '--json', '--here', '--no-wait', '--timeout', '30', '--switch', '--', 'api', '--takeover']);
  assert.deepEqual(buildArgv(tool('devhub_status'), {}), ['status', '--json']);
  assert.deepEqual(buildArgv(tool('devhub_logs'), { service: 'api', tail: 2, since: '2026-01-01T00:00:00Z' }), ['logs', 'api', '--json', '--tail', '2', '--since', '2026-01-01T00:00:00Z']);
  assert.deepEqual(buildArgv(tool('devhub_claim'), { services: ['api'], renew: true, ttl: '5m' }), ['claim', 'renew', '--json', '--ttl', '5m', '--', 'api']);
  assert.deepEqual(buildArgv(tool('devhub_stop'), { services: ['api'], force: true }), ['stop', '--json', '--force', '--', 'api']);
});

test('buildArgv：未知參數、型別錯誤、缺必要、here 與 worktree 並用、renew 沒服務都拒絕', () => {
  const bad = (t, a, re) => assert.throws(() => buildArgv(tool(t), a), re);
  bad('devhub_restart', { nope: 1 }, /未知參數/);
  bad('devhub_restart', { services: 'api' }, /services/);
  bad('devhub_restart', { services: [''] }, /services/);
  bad('devhub_restart', { timeout: 0 }, /timeout/);
  bad('devhub_restart', { timeout: 1.5 }, /timeout/);
  bad('devhub_restart', { here: 'yes' }, /here/);
  bad('devhub_restart', { here: true, worktree: '/x' }, /不能同時/);
  bad('devhub_logs', {}, /缺少必要參數：service/);
  bad('devhub_logs', { service: 'api', tail: 0 }, /tail/);
  bad('devhub_claim', { renew: true }, /renew 需要 services/);
  bad('devhub_status', [], /物件/);
  // release 沒有 override：不可繞過 CLI 的確認
  bad('devhub_release', { override: true }, /未知參數/);
});

test('actorOf：mcp:<client>，只留安全字元、最長 40、沒名稱用 unknown', () => {
  assert.equal(actorOf('claude-code'), 'mcp:claude-code');
  assert.equal(actorOf('a b/c'), 'mcp:a-b-c');
  assert.equal(actorOf(undefined), 'mcp:unknown');
  assert.equal(actorOf('x'.repeat(100)).length, 'mcp:'.length + 40);
});

test('toolList：每個 tool 有 schema 與唯讀／破壞性標註', () => {
  const list = toolList();
  assert.deepEqual(list.map((t) => t.name), ['devhub_status', 'devhub_env', 'devhub_restart', 'devhub_start', 'devhub_stop', 'devhub_logs', 'devhub_claim', 'devhub_release', 'devhub_claims']);
  for (const t of list) { assert.equal(t.inputSchema.type, 'object'); assert.equal(t.inputSchema.additionalProperties, false); assert.equal(typeof t.annotations.readOnlyHint, 'boolean'); }
  assert.equal(list.find((t) => t.name === 'devhub_status').annotations.readOnlyHint, true);
  assert.equal(list.find((t) => t.name === 'devhub_stop').annotations.destructiveHint, true);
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
  const orca = path.join(tmp, 'fake-orca');
  fs.writeFileSync(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`, { mode: 0o755 });
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'cli-tester', DEVHUB_SESSION: 'sess-cli', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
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

test('initialize／tools/list：server 資訊與 9 個 tool', async () => {
  assert.equal(client.getServerVersion().name, 'devhub');
  const { tools } = await client.listTools();
  assert.equal(tools.length, 9);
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
  const r = await call('devhub_restart', { here: true, services: ['api'] });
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

test('devhub_claim／claims／release：保留、列表、續期、解除；他人 session 被擋 exit 5（不搶）', async () => {
  const c = await call('devhub_claim', { services: ['web'], worktree: wt.main, ttl: '10m' });
  assert.equal(c.isError, false, JSON.stringify(c.structuredContent));
  assert.equal(c.structuredContent.claims[0].service, 'web');
  assert.equal(c.structuredContent.claims[0].actor, 'mcp:mcp-tester');
  const list = await call('devhub_claims', {});
  assert.deepEqual(list.structuredContent.claims.filter((x) => x.mine).map((x) => x.service).sort(), ['api', 'web']);
  const renewed = await call('devhub_claim', { services: ['web'], renew: true, ttl: '20m' });
  assert.equal(renewed.isError, false);
  assert.ok(renewed.structuredContent.claims[0].expiresAt > c.structuredContent.claims[0].expiresAt);
  // 另一個 session（CLI，sess-cli）不能停止被 MCP session 保留的服務
  const blocked = await cliJson(['stop', 'web']);
  assert.equal(blocked.code, 5);
  const rel = await call('devhub_release', { services: ['web', 'api'] });
  assert.deepEqual(rel.structuredContent.released.sort(), ['api', 'web']);
  assert.deepEqual((await call('devhub_claims', {})).structuredContent.claims, []);
  // 反向：CLI session 持有時，MCP 的 restart／claim 被擋
  assert.equal((await cliJson(['claim', 'web', '--worktree', wt.main])).code, 0);
  const r = await call('devhub_restart', { services: ['web'], worktree: wt.main });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.exitCode, 5);
  assert.ok(r.structuredContent.claims?.length);
  assert.equal((await call('devhub_claim', { services: ['web'], worktree: wt.main })).structuredContent.exitCode, 5);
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
