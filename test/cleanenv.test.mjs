// 環境清理：函式本身、伺服器啟動／hook 的 spawn 環境（mock）、真實 devhub.mjs 的子程序環境與 orca 失敗時沿用快取。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sanitizeEnv, isStripped, envPassthroughOf, readEnvPassthrough } from '../src/shared/cleanenv.mjs';
import { startServer, serverPaths } from '../src/shared/serverctl.mjs';
import { sessionHint, formatHint } from '../scripts/session-hint.mjs';
import { waitFor } from './wait.mjs';
import { writeFakeBin, dumpEnvThen } from './platform-helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const POLLUTED = {
  ORCA_AGENT_SESSION_ID: 'a', ORCA_AGENT_SESSION_SPAWN_TOKEN: 'b', ORCA_BOT_TOOLS_TOKEN: 'c', ORCA_PAIRING_CODE: 'd', ORCA_ENVIRONMENT: 'e', ORCA_REMOTE_PAIRING: 'f',
  CLAUDE_CODE_SESSION_ID: 'g', CLAUDE_CODE_MESSAGING_TOKEN: 'h', CLAUDE_PID: '1', CLAUDE_PLUGIN_DATA: '/x', CLAUDECODE: '1',
  CODEX_THREAD_ID: 'i', ANTHROPIC_API_KEY: 'j', AGY_SESSION: 'k', ANTIGRAVITY_X: 'l', GITHUB_TOKEN: 'm', MY_SECRET: 'n', OPENAI_API_KEY: 'o',
};
const KEPT = { PATH: '/bin', HOME: '/h', USER: 'u', LANG: 'C', TMPDIR: '/t', SHELL: '/bin/sh', HTTPS_PROXY: 'http://p', NO_PROXY: 'x', NODE_OPTIONS: '--no-warnings', DEVHUB_PORT: '1', DEVHUB_CF_TOKEN: 'keep', FOO: 'bar' };

test('sanitizeEnv：移除 agent session 前綴與 *_TOKEN／*_SECRET／*_API_KEY，保留系統、代理、NODE_*、DEVHUB_* 與其他變數', () => {
  const out = sanitizeEnv({ ...POLLUTED, ...KEPT });
  assert.deepEqual(Object.keys(out).sort(), Object.keys(KEPT).sort());
  assert.deepEqual(out, KEPT);
  assert.equal(Object.keys(POLLUTED).some((k) => !isStripped(k)), false);
});

test('sanitizeEnv：不改原物件；不分大小寫；passthrough 放行指定名稱', () => {
  const src = { ...POLLUTED, path: '/bin' };
  const out = sanitizeEnv(src, { passthrough: ['github_token', 'ORCA_ENVIRONMENT'] });
  assert.equal(Object.keys(src).length, Object.keys(POLLUTED).length + 1);
  assert.deepEqual(Object.keys(out).sort(), ['GITHUB_TOKEN', 'ORCA_ENVIRONMENT', 'path']);
  assert.equal(isStripped('claude_code_x'), true);
});

test('envPassthroughOf／readEnvPassthrough：只取字串陣列；缺檔、壞 JSON、型別錯誤都回空', () => {
  assert.deepEqual(envPassthroughOf({ server: { envPassthrough: ['A', '', 3, 'B'] } }), ['A', 'B']);
  assert.deepEqual(envPassthroughOf({ server: { envPassthrough: 'A' } }), []);
  assert.deepEqual(envPassthroughOf(null), []);
  assert.deepEqual(readEnvPassthrough('x', () => '{壞'), []);
  assert.deepEqual(readEnvPassthrough('x', () => { throw new Error('ENOENT'); }), []);
  assert.deepEqual(readEnvPassthrough('x', () => '{"server":{"envPassthrough":["Z"]}}'), ['Z']);
});

// ---------- startServer／hook 的 spawn 環境 ----------
test('startServer：spawn 帶入清理後的環境（保留 DEVHUB_*、設定的 passthrough；移除 session 變數），server 自己要讀的 CLOUDFLARE_API_TOKEN 保留', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-cleanenv-'));
  const root = path.join(d, 'root'); fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(root, 'devhub.mjs'), ''); fs.writeFileSync(path.join(root, 'package.json'), '{"version":"9.9.9"}');
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json') });
  fs.mkdirSync(path.dirname(paths.config), { recursive: true });
  fs.writeFileSync(paths.config, JSON.stringify({ server: { envPassthrough: ['GITHUB_TOKEN'] } }));
  let up = false, spawnEnv;
  const get = async (port, p) => (p === '/api/server' ? (up ? { status: 200, json: { devhub: true, pid: 5, root, version: '9.9.9', startedAt: 1 } } : Promise.reject(Object.assign(new Error('r'), { code: 'ECONNREFUSED' }))) : { status: 200, json: {} });
  const spawnFn = (cmd, a, o) => { spawnEnv = o.env; up = true; return Object.assign(new EventEmitter(), { pid: 5, unref() {} }); };
  const p = { listenerPids: async () => (up ? [5] : []), processName: async () => 'node', pidAlive: () => true, samePath: (a, b) => a === b, signalProcess: () => true };
  await startServer({ copy: false, port: 4777, paths, root, env: { ...POLLUTED, ...KEPT, CLOUDFLARE_API_TOKEN: 'cf' }, p, get, spawnFn, pollMs: 5 });
  const expected = { ...KEPT, GITHUB_TOKEN: 'm', CLOUDFLARE_API_TOKEN: 'cf', DEVHUB_PORT: '4777', DEVHUB_SOURCE_ROOT: root, DEVHUB_STATE_DIR: paths.state };
  assert.deepEqual(Object.keys(spawnEnv).sort(), Object.keys(expected).sort());
  for (const k of Object.keys(POLLUTED).filter((k) => k !== 'GITHUB_TOKEN')) assert.equal(k in spawnEnv, false, k);
});

test('SessionStart hook：背景啟動 server 的 spawn 環境已清理', async () => {
  let spawnEnv;
  const deps = { managementPort: () => 4999, serverPaths: () => ({ config: 'c' }), inspect: async () => ({ running: false }), readAutoStart: () => true, probe: async () => ({ kind: 'devhub' }) };
  await sessionHint({ env: { ...POLLUTED, ...KEPT }, root: '/plugin', load: async () => deps, spawnFn: (c, a, o) => { spawnEnv = o.env; return { on() {}, unref() {} }; }, pollMs: 1 });
  assert.deepEqual(spawnEnv, KEPT);
});

// ---------- 真實 devhub.mjs：外部指令與服務子程序、orca 失敗沿用快取 ----------
test('devhub.mjs：orca 與服務子程序看不到 session 變數；orca 失敗時沿用上次清單、標示過期（退避中不再呼叫）；從未成功才報錯', async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-cleanenv-int-')));
  const wt = path.join(tmp, 'wt'); fs.mkdirSync(wt);
  const calls = path.join(tmp, 'calls.log'), seen = path.join(tmp, 'orca-env.txt'), fail = path.join(tmp, 'FAIL'), svcEnvFile = path.join(tmp, 'svc-env.txt');
  const data = { repos: [{ id: 'a', displayName: 'repoA' }], worktrees: [{ repoId: 'a', path: wt, branch: 'refs/heads/main', isMainWorktree: true }] };
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node
const fs = require('fs'); const d = ${JSON.stringify(data)};
fs.appendFileSync(${JSON.stringify(calls)}, 'x\\n');
fs.writeFileSync(${JSON.stringify(seen)}, Object.keys(process.env).join('\\n'));
if (fs.existsSync(${JSON.stringify(fail)})) { process.stderr.write('session expired'); process.exit(1); }
const a = process.argv.slice(2).join(' ');
process.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));
`);
  const port = await freePort(), svcPort = await freePort();
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: { api: { path: '/api', port: svcPort, repo: 'repoA', cwd: '.', cmd: dumpEnvThen(svcEnvFile, `node ${path.join(ROOT, 'test/testdata/fakesvc.mjs')} ignore ${svcPort}`), env: { MY_OWN: 'yes' } } }, stacks: {} }));
  const env = { ...process.env, ...POLLUTED, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
  const devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  const req = (method, p, body) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body ?? {});
    const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', ...(method === 'GET' ? {} : { 'Content-Length': Buffer.byteLength(data) }) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { reject(new Error(`${method} ${p} → ${res.statusCode} ${b.slice(0, 200)}`)); } }); });
    r.on('error', reject); r.end(method === 'GET' ? undefined : data);
  });
  try {
    let st;
    st = await waitFor(async () => { const s = await req('GET', '/api/state'); return s.worktreeSource === 'orca' && s; }, { what: 'devhub 啟動並取得 orca 清單（首次請求可能在背景抓取完成前回來）' });
    assert.equal(st.worktreeSource, 'orca');
    assert.deepEqual(st.worktrees.repoA.map((w) => w.path), [wt]);
    const orcaNames = fs.readFileSync(seen, 'utf8').split('\n');
    for (const k of Object.keys(POLLUTED)) assert.equal(orcaNames.includes(k), false, `orca 看到 ${k}`);
    assert.ok(orcaNames.some((n) => n.toUpperCase() === 'PATH')); // Windows 的變數名是 Path
    // 服務子程序：沒有 session 變數，服務自己設定的 env 照常注入
    const r = await req('POST', '/api/services/api/start', { worktree: wt });
    assert.ok(!r.error, r.error);
    await waitFor(() => fs.existsSync(svcEnvFile) && /^PATH=/mi.test(fs.readFileSync(svcEnvFile, 'utf8')), { what: '服務寫完環境檔（env > 檔案會先建立空檔）' });
    const svcNames = fs.readFileSync(svcEnvFile, 'utf8').split('\n').map((l) => l.split('=')[0]);
    for (const k of Object.keys(POLLUTED)) assert.equal(svcNames.includes(k), false, `服務看到 ${k}`);
    assert.ok(svcNames.includes('MY_OWN'));
    // orca 失敗：沿用快取、標示過期，來源仍是 orca
    fs.writeFileSync(fail, '');
    const before = fs.readFileSync(calls, 'utf8').split('\n').length;
    st = await req('GET', '/api/state?refresh=1');
    assert.equal(st.worktreeSource, 'orca');
    assert.match(st.orcaStale, /session expired/);
    assert.equal(st.orcaError, null);
    assert.deepEqual(st.worktrees.repoA.map((w) => w.path), [wt]);
    const failedCalls = fs.readFileSync(calls, 'utf8').split('\n').length - before;
    assert.ok(failedCalls >= 1, '失敗那次有呼叫 orca');
    // 退避中（30s 起跳）：再怎麼重新整理都不再呼叫 orca，仍沿用快取並維持過期標示；恢復由退避到期後的下一次背景重抓處理（見 throttle.test.mjs）
    for (let i = 0; i < 5; i++) st = await req('GET', '/api/state?refresh=1');
    assert.equal(fs.readFileSync(calls, 'utf8').split('\n').length - before, failedCalls, '退避中不可再呼叫 orca');
    assert.match(st.orcaStale, /session expired/);
  } finally {
    try { const s = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8')); for (const p of Object.values(s.procs || {})) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ } } } catch { /* 無狀態檔 */ }
    devhub.kill('SIGKILL');
  }
});

test('formatHint：Claude Code 純文字；Antigravity（--agy）輸出 injectSteps JSON', () => {
  assert.equal(formatHint('提示', false), '提示');
  assert.deepEqual(JSON.parse(formatHint('提示 "引號"', true)), { injectSteps: [{ userMessage: '提示 "引號"' }] });
});
