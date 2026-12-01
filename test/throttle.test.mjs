// 外部指令節流：orca 持續失敗時，輪詢與 resolveWorktree 的強制重抓不可形成呼叫風暴。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createBackoff } from '../src/shared/lib.mjs';
import { createContainerManager } from '../src/server/container.mjs';
import { waitFor } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

test('退避：失敗後 30s→60s→…上限 5 分鐘，期間 blocked；成功即重置', () => {
  let t = 0;
  const b = createBackoff({ now: () => t });
  assert.equal(b.blocked(), false);
  b.fail(); t = 29_999; assert.equal(b.blocked(), true);
  t = 30_000; assert.equal(b.blocked(), false);
  b.fail(); t = 30_000 + 59_999; assert.equal(b.blocked(), true);
  t = 90_000; assert.equal(b.blocked(), false);
  for (let i = 0; i < 10; i++) b.fail();
  t += 299_999; assert.equal(b.blocked(), true);
  t += 1; assert.equal(b.blocked(), false); // 上限 300 秒
  b.fail(); b.ok(); assert.equal(b.blocked(), false); assert.equal(b.fails(), 0);
});

test('模擬 60 秒內輪詢 100 次：orca 失敗時實際呼叫不超過 3 次', () => {
  let t = 0, calls = 0;
  const b = createBackoff({ now: () => t });
  for (let i = 0; i < 100; i++) { t = i * 600; if (!b.blocked()) { calls++; b.fail(); } }
  assert.ok(calls <= 3, `呼叫 ${calls} 次`);
});

test('容器引擎出錯：machine list／ps 的失敗結果快取較久，輪詢不會反覆呼叫引擎', async () => {
  let t = 0; const calls = [];
  const m = createContainerManager({ exec: async (e, args) => { calls.push(args[0]); throw new Error('podman 不存在'); }, getConfig: () => ({ services: {} }), isListening: async () => false, now: () => t, ttlMs: 2000, errorTtlMs: 15_000 });
  for (let i = 0; i < 20; i++) { t = i * 500; await m.snapshot(); }
  assert.ok(calls.length <= 4, `引擎被呼叫 ${calls.length} 次`); // 10 秒內：machine list 與 ps -a 各一次（外加一次內部重試空間）
  t = 20_000; await m.snapshot(); assert.ok(calls.length > 2);
});

// ---------- 真實 server：orca 持續失敗 ----------
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
let tmp, devhub, port, countFile;
const get = (p) => new Promise((resolve, reject) => http.get({ hostname: '127.0.0.1', port, path: p, headers: { 'X-Devhub': '1' } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b ? JSON.parse(b) : {} })); }).on('error', reject));
const post = (p, body) => new Promise((resolve, reject) => { const d = JSON.stringify(body); const r = http.request({ hostname: '127.0.0.1', port, path: p, method: 'POST', headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode })); }); r.on('error', reject); r.end(d); });
const orcaCalls = () => { try { return fs.readFileSync(countFile, 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-throttle-')));
  port = await freePort(); countFile = path.join(tmp, 'orca-calls.log');
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: { api: { path: '/api', port: await freePort(), repo: 'repoA', cwd: '.', cmd: 'true' } } }));
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nrequire('fs').appendFileSync(${JSON.stringify(countFile)}, process.argv.slice(2).join(' ') + '\\n');\nprocess.stderr.write('session 已過期');\nprocess.exit(1);\n`);
  const env = { ...process.env, HOME: tmp, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => get('/api/server'), { what: 'devhub 啟動' });
});
after(() => { devhub?.kill('SIGKILL'); });

test('orca 持續失敗：/api/state 打 100 次（含 refresh=1）與 resolveWorktree 重抓，orca 呼叫不超過 3 次，且狀態回報原因', async () => {
  let last;
  for (let i = 0; i < 100; i++) last = await get(i % 5 === 0 ? '/api/state?refresh=1' : '/api/state');
  for (let i = 0; i < 5; i++) await post('/api/services/api/start', { worktree: '/不存在' }); // resolveWorktree 找不到會強制重抓
  assert.equal(last.status, 200);
  assert.match(last.body.orcaError, /session 已過期|worktree list/);
  assert.ok(orcaCalls() <= 3, `orca 被呼叫 ${orcaCalls()} 次`);
});
