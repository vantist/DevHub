// 沒有 Orca 時以設定的 repos 經 git 取得 worktree（對真實 devhub.mjs 與真實 git，暫存設定／狀態）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './wait.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
let tmp, port, devhub, main, feat;
const getState = () => new Promise((resolve, reject) => http.get(`http://127.0.0.1:${port}/api/state`, { headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(JSON.parse(b))); }).on('error', reject));

before(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-git-')));
  main = path.join(tmp, 'app'); feat = path.join(tmp, 'app-feat');
  const git = (...a) => execFileSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  fs.mkdirSync(main);
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init'); git('worktree', 'add', '-b', 'feat', feat);
  port = await freePort();
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ repos: { app: main, broken: path.join(tmp, 'nope') }, services: { api: { path: '/api', port: await freePort(), repo: 'app', cwd: '.', cmd: 'echo hi' } }, stacks: {} }));
  const env = { ...process.env, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: path.join(tmp, 'no-such-orca') };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => getState(), { what: 'devhub 啟動' });
});
after(() => devhub?.kill('SIGKILL'));

test('Orca 不可用時改用設定的 repos 與 git：worktree 清單、來源標示、壞掉的 repo 只回報不影響其他', async () => {
  const st = await getState();
  assert.equal(st.worktreeSource, 'git');
  assert.ok(st.orcaError, '仍回報 Orca 無法使用的原因');
  assert.deepEqual(st.worktrees.app.map((w) => [w.path, w.branch, w.isMain]), [[main, 'main', true], [feat, 'feat', false]]);
  assert.equal(st.worktrees.broken, undefined);
  assert.equal(st.repoErrors.length, 1); assert.match(st.repoErrors[0], /repos\.broken/);
  assert.ok(st.repos.includes('app'));
});
