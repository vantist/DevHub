// 可重現環境整合測試：envFile 合併、requires 擋下啟動、版本檔偵測警告、環境快照（API 與 CLI）。
// 對真實 devhub.mjs 跑（替代 port、暫存設定、假 orca、testdata/fakesvc.mjs）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin, dumpEnvThen } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE = path.join(ROOT, 'testdata/fakesvc.mjs');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });

let tmp, devhub, port, WT, env, OUT;
const req = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', 'X-Devhub-Session': 's1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: b ? JSON.parse(b) : null })); });
  r.on('error', reject); r.end(data);
});
const state = async () => (await req('GET', '/api/state?refresh=1')).json;
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('等待逾時'); await sleep(200); } };
const cli = (args) => new Promise((resolve) => { const c = spawn(process.execPath, [BIN, ...args], { env }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', (code) => resolve({ code, out: o })); });
const stop = async (k) => { await req('POST', `/api/services/${k}/stop`, {}); await until(async () => !(await state()).services.find((s) => s.key === k).pid); };

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-repro-')));
  port = await freePort();
  WT = path.join(tmp, 'repo'); fs.mkdirSync(WT);
  OUT = path.join(tmp, 'env-out.txt');
  fs.writeFileSync(path.join(WT, '.env'), 'A=from-env\nB=from-env\nDB_PASSWORD=hunter2\n');
  fs.writeFileSync(path.join(WT, '.env.local'), 'B=from-local\nC=local-only\n');
  const p = { api: await freePort(), need: await freePort(), miss: await freePort(), legacy: await freePort(), bad: await freePort() };
  const slow = (pt) => `node ${FAKE} slow ${pt} 0`;
  const mk = (pt, extra) => ({ path: `/s${pt}`, port: pt, repo: 'repo', cwd: '.', ...extra });
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({
    services: {
      api: mk(p.api, { cmd: dumpEnvThen(OUT, slow(p.api)), envFile: ['.env', '.env.local', { path: '.env.none', required: false }], env: { B: 'from-config', API_TOKEN: 'tok-123' }, requires: { node: '>=1' } }),
      need: mk(p.need, { cmd: slow(p.need), requires: { node: '>=999', dotnet: '10' } }),
      miss: mk(p.miss, { cmd: slow(p.miss), envFile: '.env.prod' }),
      legacy: mk(p.legacy, { cmd: slow(p.legacy) }), // 舊設定：沒有 envFile／requires
      bad: mk(p.bad, { cmd: slow(p.bad), envFile: '.env.broken' }),
    },
  }));
  fs.writeFileSync(path.join(WT, '.env.broken'), 'this is not valid\n');
  const data = { repos: [{ id: 'r', displayName: 'repo' }], worktrees: [{ repoId: 'r', path: WT, branch: 'refs/heads/main', isMainWorktree: true }] };
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`, { mode: 0o755 });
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

test('整合：envFile 依序合併，設定檔 env 優先；子程序拿到最終值，requires 符合時正常啟動', async () => {
  const r = await req('POST', '/api/services/api/start', { worktree: WT });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  await until(() => fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8').includes('API_TOKEN'));
  const seen = Object.fromEntries(fs.readFileSync(OUT, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  assert.deepEqual([seen.A, seen.B, seen.C, seen.DB_PASSWORD, seen.API_TOKEN], ['from-env', 'from-config', 'local-only', 'hunter2', 'tok-123']);
});

test('整合：環境快照（API 與 CLI）顯示最終值與來源，敏感值遮蔽，並含工具版本檢查', async () => {
  const r = await req('GET', '/api/services/api/env');
  assert.equal(r.status, 200);
  const j = r.json;
  assert.equal(j.worktree, WT); assert.equal(j.cwd, WT); assert.equal(j.cwdExists, true);
  assert.deepEqual(j.env, { A: 'from-env', B: 'from-config', DB_PASSWORD: '***', C: 'local-only', API_TOKEN: '***' });
  assert.deepEqual(j.envSources, { A: '.env', B: 'env', DB_PASSWORD: '.env', C: '.env.local', API_TOKEN: 'env' });
  assert.deepEqual(j.envFiles, [{ path: '.env', required: true, exists: true }, { path: '.env.local', required: true, exists: true }, { path: '.env.none', required: false, exists: false }]);
  assert.deepEqual([j.requires[0].tool, j.requires[0].ok, j.errors], ['node', true, []]);
  assert.ok(!JSON.stringify(j).includes('hunter2') && !JSON.stringify(j).includes('tok-123'), '快照不可含敏感值');
  const c = await cli(['env', 'api', '--json']);
  assert.equal(c.code, 0);
  assert.deepEqual(JSON.parse(c.out).env, j.env);
  const t = await cli(['env', 'api']);
  assert.match(t.out, /B=from-config {2}← env/);
  assert.match(t.out, /DB_PASSWORD=\*\*\* {2}← \.env/);
  assert.match(t.out, /\.env\.none（不存在，略過）/);
  assert.ok(!t.out.includes('hunter2'));
  await stop('api');
});

test('整合：status 輸出統一的 ready 欄位', async () => {
  await req('POST', '/api/services/legacy/start', { worktree: WT });
  const row = await until(async () => { const s = await cli(['status', 'legacy', '--json']); const r = JSON.parse(s.out).services[0]; return r.status === 'running' ? r : null; });
  assert.equal(row.ready, true);
  await stop('legacy');
  assert.equal(JSON.parse((await cli(['status', 'legacy', '--json'])).out).services[0].ready, false);
});

test('整合：requires 不符 → 400 並指出工具、需求、目前版本與建議，服務沒有啟動', async () => {
  const r = await req('POST', '/api/services/need/start', { worktree: WT });
  assert.equal(r.status, 400);
  assert.equal(r.json.requiresFailed, true);
  assert.match(r.json.error, /need 未啟動：需要 node >=999（來源 requires）：目前是 \d+\.\d+\.\d+；可用：.*mise use node@999.*不會自動安裝/);
  assert.equal((await state()).services.find((s) => s.key === 'need').status, 'stopped');
  const snap = (await req('GET', `/api/services/need/env?worktree=${encodeURIComponent(WT)}`)).json; // 快照不丟錯，把問題列在 errors
  assert.ok(snap.errors.length >= 1 && snap.requires.some((x) => x.tool === 'node' && x.ok === false));
});

test('整合：envFile 找不到或格式錯誤 → 400 說明哪個檔；快照把錯誤列出來而不是失敗', async () => {
  let r = await req('POST', '/api/services/miss/start', { worktree: WT });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /miss 未啟動：envFile 找不到：\.env\.prod/);
  r = await req('POST', '/api/services/bad/start', { worktree: WT });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /envFile \.env\.broken：第 1 行/);
  assert.ok(!r.json.error.includes('this is not valid'));
  const snap = (await req('GET', `/api/services/bad/env?worktree=${encodeURIComponent(WT)}`)).json;
  assert.match(snap.errors[0], /\.env\.broken/);
  assert.deepEqual(snap.env, {});
});

test('整合：舊設定（沒有 envFile／requires）照常啟動；版本檔（.nvmrc）與目前 node 不符只在 Log 與快照出現警告、不擋啟動', async () => {
  fs.writeFileSync(path.join(WT, '.nvmrc'), '1\n');
  try {
    const r = await req('POST', '/api/services/legacy/start', { worktree: WT });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const log = (await req('GET', '/api/logs/legacy/text?tail=20')).json.lines.join('\n');
    assert.match(log, /警告：需要 node 1（來源 \.nvmrc）/);
    const snap = (await req('GET', '/api/services/legacy/env')).json;
    assert.match(snap.warnings[0], /node 1（來源 \.nvmrc）/);
    assert.deepEqual(snap.errors, []);
    await stop('legacy');
  } finally { fs.rmSync(path.join(WT, '.nvmrc'), { force: true }); }
});

test('整合：沒選 worktree 也沒指定時，環境快照回 400 並說明；未知服務 404', async () => {
  const r = await req('GET', '/api/services/need/env'); // need 從未成功啟動或選擇過 worktree
  assert.equal(r.status, 400);
  assert.match(r.json.error, /need 尚未選擇 worktree/);
  assert.equal((await req('GET', '/api/services/ghost/env')).status, 404);
});
