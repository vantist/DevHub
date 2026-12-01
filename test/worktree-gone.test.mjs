// 服務所在的 worktree 被刪除：偵測規則（純函式）、頁首彙總、SessionStart hook，以及對真實 devhub 的整合（git 來源）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';
import { worktreeGone } from '../src/server/worktrees.mjs';
import { gonePill, goneServices } from '../src/ui/headerstate.mjs';
import { goneHint, sessionHint } from '../scripts/session-hint.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const same = (a, b) => a === b;

test('worktreeGone：目錄不存在一律算；清單沒有它只在清單可信時才算；暫時讀不到來源不亂報', () => {
  const list = [{ path: '/w/main' }];
  assert.equal(worktreeGone({ wt: '/w/x', list, trusted: true, dirExists: false, samePath: same }), 'dir');
  assert.equal(worktreeGone({ wt: '/w/x', list: undefined, trusted: false, dirExists: false, samePath: same }), 'dir', '來源讀不到，目錄不存在仍是確定的');
  assert.equal(worktreeGone({ wt: '/w/x', list, trusted: true, dirExists: true, samePath: same }), 'source');
  assert.equal(worktreeGone({ wt: '/w/x', list, trusted: false, dirExists: true, samePath: same }), null, '清單過期或不是新的：不報');
  assert.equal(worktreeGone({ wt: '/w/x', list: [], trusted: true, dirExists: true, samePath: same }), null, '該 repo 清單為空：不報');
  assert.equal(worktreeGone({ wt: '/w/x', list: undefined, trusted: true, dirExists: true, samePath: same }), null);
  assert.equal(worktreeGone({ wt: '/w/main', list, trusted: true, dirExists: true, samePath: same }), null);
  assert.equal(worktreeGone({ wt: '', list, trusted: true, dirExists: false, samePath: same }), null);
});

test('頁首彙總：有服務在已刪除的 worktree 才顯示橘色膠囊', () => {
  assert.equal(gonePill({ services: [{ key: 'a' }] }), null);
  assert.equal(gonePill({}), null);
  const s = { services: [{ key: 'a', worktreeMissing: 'dir' }, { key: 'b' }, { key: 'c', worktreeMissing: 'source' }] };
  assert.deepEqual(goneServices(s).map((x) => x.key), ['a', 'c']);
  assert.equal(gonePill(s).level, 'warn');
  assert.match(gonePill(s).text, /2/);
});

test('SessionStart hook：有服務在已刪除的 worktree 時點出並建議先問使用者；沒有時不加', async () => {
  assert.equal(goneHint([]), '');
  assert.match(goneHint(['api']), /api is running from a worktree that was deleted.*ask before switching.*devhub restart.*--worktree.*devhub stop/s);
  const deps = { managementPort: () => 4999, serverPaths: () => ({}), inspect: async () => ({ running: true, root: '/p' }), updateHint: () => null, readVersion: () => '1' };
  const withGone = await sessionHint({ root: '/p', load: async () => deps, goneServices: async () => ['api', 'web'] });
  assert.match(withGone, /devhub is running/); assert.match(withGone, /api, web are running from a worktree that was deleted/);
  assert.doesNotMatch(await sessionHint({ root: '/p', load: async () => deps, goneServices: async () => [] }), /deleted/);
});

// ---------- 整合：真實 devhub＋git 來源（Windows 無法刪除仍是程序工作目錄的資料夾，略過） ----------
const skipWin = process.platform === 'win32' ? '服務執行中的 worktree 在 Windows 無法刪除' : false;
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
let tmp, port, svcPort, devhub, main, feat, lastPid = 0;
const call = (method, p, body) => new Promise((resolve, reject) => {
  const data = body === undefined ? null : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'X-Devhub': '1', 'X-Devhub-Actor': 'ui', ...(data ? { 'Content-Type': 'application/json' } : {}) } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b || '{}') })); });
  req.on('error', reject); req.end(data);
});
const svcState = async () => (await call('GET', '/api/state?refresh=1')).json.services.find((s) => s.key === 'api');

before(async () => {
  if (skipWin) return;
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-gone-')));
  main = path.join(tmp, 'app'); feat = path.join(tmp, 'app-feat');
  const git = (...a) => execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  fs.mkdirSync(main);
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init'); git('worktree', 'add', '-b', 'feat', feat);
  port = await freePort(); svcPort = await freePort();
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ repos: { app: main }, services: { api: { path: '/api', port: svcPort, repo: 'app', cwd: '.', cmd: `node ${path.join(ROOT, 'test/testdata/fakesvc.mjs')} slow ${svcPort} 0` } }, stacks: {} }));
  const env = { ...process.env, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: path.join(tmp, 'no-such-orca') };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => call('GET', '/api/state'), { what: 'devhub 啟動' });
});
after(() => { devhub?.kill('SIGKILL'); if (lastPid) try { process.kill(lastPid, 'SIGKILL'); } catch { /* 已結束 */ } });

test('worktree 被刪除：服務標 worktreeMissing，切到主 checkout 重啟後清除，稽核記下原路徑', { skip: skipWin }, async () => {
  assert.equal((await call('POST', '/api/services/api/start', { worktree: feat })).status, 200);
  await waitFor(async () => (await svcState()).status === 'running', { what: '服務執行中' });
  const first = await svcState(); lastPid = first.pid;
  assert.equal(first.worktreeMissing, undefined, 'worktree 還在：不報');

  execFileSync('git', ['-C', main, 'worktree', 'remove', '--force', feat], { stdio: 'ignore' });
  await waitFor(async () => (await svcState()).worktreeMissing === 'dir', { what: '偵測到 worktree 已刪除' });
  assert.equal((await svcState()).status, 'running', '服務仍在執行');

  const cli = (...a) => new Promise((resolve) => execFile(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), ...a], { env: { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_CONFIG: path.join(tmp, 'services.json') } }, (err, stdout, stderr) => resolve({ stdout, stderr })));
  const js = JSON.parse((await cli('status', '--json')).stdout).services.find((x) => x.key === 'api');
  assert.equal(js.worktreeMissing, true); assert.equal(js.worktreeMissingReason, 'dir');
  const text = (await cli('status')).stdout;
  assert.match(text, /api.*所在的 worktree 已被刪除.*先問使用者.*devhub restart.*devhub stop/s);

  const r = await call('POST', '/api/services/api/restart', { worktree: main });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  await waitFor(async () => { const s = await svcState(); lastPid = s.pid ?? lastPid; return s.status === 'running' && s.runningWorktree === main; }, { what: '切到主 checkout 重啟' });
  assert.equal((await svcState()).worktreeMissing, undefined);

  const { json } = await call('GET', '/api/audit?limit=20');
  const e = json.entries.find((x) => x.action === 'restart' && x.params?.reason === 'worktreeMissing');
  assert.ok(e, '稽核有一筆帶 reason 的重啟');
  assert.equal(e.params.from, feat);
  assert.equal(e.worktree, main);
});

test('來源清單不再列出（目錄還在）標為 source；停止也寫稽核並註明原 worktree 已刪除', { skip: skipWin }, async () => {
  const feat2 = path.join(tmp, 'app-feat2');
  execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', 'worktree', 'add', '-b', 'feat2', feat2], { stdio: 'ignore' });
  assert.equal((await call('POST', '/api/services/api/stop', {})).status, 200); // 先停掉上一個測試留下的服務
  assert.equal((await call('POST', '/api/services/api/start', { worktree: feat2 })).status, 200);
  await waitFor(async () => (await svcState()).status === 'running', { what: '服務執行中' });
  lastPid = (await svcState()).pid;
  assert.equal((await svcState()).worktreeMissing, undefined);

  fs.rmSync(path.join(main, '.git', 'worktrees', 'app-feat2'), { recursive: true, force: true }); // git 不再列出它，目錄仍在
  await waitFor(async () => (await svcState()).worktreeMissing === 'source', { what: '偵測到來源清單已不含此 worktree' });

  assert.equal((await call('POST', '/api/services/api/stop', {})).status, 200);
  const { json } = await call('GET', '/api/audit?limit=20');
  const e = json.entries.find((x) => x.action === 'stop' && x.params?.reason === 'worktreeMissing');
  assert.ok(e, '稽核有一筆帶 reason 的停止');
  assert.equal(e.params.from, feat2);
});
