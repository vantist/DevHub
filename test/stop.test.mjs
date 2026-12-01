import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { terminate, groupAlive } from '../src/server/stop.mjs';
import { waitFor } from './wait.mjs';
import { fileURLToPath } from 'node:url';

// 程序群組（pgid、SIGTERM／SIGKILL 的優雅結束、lsof）是 POSIX 語意；Windows 的停止走 taskkill，由 platform.test 涵蓋
const POSIX_ONLY = { skip: process.platform === 'win32' && 'POSIX 程序群組語意（Windows 走 taskkill）' };
const FAKE = fileURLToPath(new URL('../testdata/fakesvc.mjs', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isListening = (port) => new Promise((res) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const listenerPids = (port) => promisify(execFile)('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN']).then((r) => r.stdout.split('\n').filter(Boolean).map(Number), () => []);

/** 以 sh 當程序群組 leader 啟動假服務，等到 port 開始監聽。 */
async function launch(cmd, port) {
  const child = spawn('/bin/sh', ['-c', cmd], { detached: true, stdio: 'ignore' });
  child.unref();
  await waitFor(() => isListening(port), { what: `假服務監聽 ${port}` });
  return child.pid;
}

/** 執行 terminate，回傳秒數與結果，並確認群組與 port 都已清乾淨。 */
async function stopAndMeasure(pgid, port, graceMs, ctl) {
  const t0 = Date.now();
  const r = await terminate({ pgid, port, graceMs, isListening, listenerPids: () => listenerPids(port), ctl });
  const ms = Date.now() - t0;
  assert.equal(groupAlive(pgid), false, '群組仍有存活程序');
  assert.equal(await isListening(port), false, 'port 仍被占用');
  return { ...r, ms };
}

// leader（sh）收到 SIGTERM 先結束，子程序 node 還在：舊流程只等 leader，會提早結束並拖到 5s+10s+3s
const leaderExitsEarly = (mode, port, delay) => `node ${FAKE} ${mode} ${port} ${delay} & wait`;

test('子程序忽略 SIGTERM、leader 先結束：總時間不超過期限 + 2 秒，並被 SIGKILL', POSIX_ONLY, async () => {
  const port = await freePort();
  const pgid = await launch(leaderExitsEarly('ignore', port, 0), port);
  const r = await stopAndMeasure(pgid, port, 2000);
  assert.equal(r.forced, true);
  assert.ok(r.ms >= 1900 && r.ms < 4000, `耗時 ${r.ms}ms`);
});

test('直接忽略 SIGTERM 的 leader：期限到即 SIGKILL', POSIX_ONLY, async () => {
  const port = await freePort();
  const pgid = await launch(`exec node ${FAKE} ignore ${port}`, port);
  const r = await stopAndMeasure(pgid, port, 1500);
  assert.equal(r.forced, true);
  assert.ok(r.ms < 3500, `耗時 ${r.ms}ms`);
});

test('leader 先結束、子程序延後 1 秒才優雅結束：不強殺，且等到子程序結束才回傳', POSIX_ONLY, async () => {
  const port = await freePort();
  const pgid = await launch(leaderExitsEarly('slow', port, 1), port);
  const r = await stopAndMeasure(pgid, port, 5000);
  assert.equal(r.forced, false);
  assert.ok(r.ms >= 900 && r.ms < 2500, `耗時 ${r.ms}ms`);
});

test('ctl.force：立即 SIGKILL，不等期限', POSIX_ONLY, async () => {
  const port = await freePort();
  const pgid = await launch(leaderExitsEarly('ignore', port, 0), port);
  const ctl = { force: false };
  setTimeout(() => { ctl.force = true; }, 500);
  const r = await stopAndMeasure(pgid, port, 30_000, ctl);
  assert.equal(r.forced, true);
  assert.ok(r.ms < 2500, `耗時 ${r.ms}ms`);
});

test('外部占用者（無 pgid）：套用同一個期限', POSIX_ONLY, async () => {
  const port = await freePort();
  const pgid = await launch(`exec node ${FAKE} ignore ${port}`, port);
  const t0 = Date.now();
  const r = await terminate({ pgid: null, port, graceMs: 1500, isListening, listenerPids: () => listenerPids(port) });
  assert.equal(r.forced, true);
  assert.ok(Date.now() - t0 < 3500);
  assert.equal(await isListening(port), false);
  assert.equal(groupAlive(pgid), false);
});
