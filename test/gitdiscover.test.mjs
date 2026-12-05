// worktree 以 git 為主、Orca 為輔：快取、合併去重（純函式），以及沒有 Orca 也沒有 repos 時的自動探索、登記與 repo 指令（真實 devhub.mjs 與真實 git，暫存設定／狀態）。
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
import { writeFakeBin } from './platform-helpers.mjs';
import { createGitCache, mergeWorktrees, uniqueRepoName, gitSignature, gitWorktrees } from '../src/server/worktrees.mjs';
import { main as cli } from '../src/cli/cli.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const samePath = (a, b) => a === b;

test('createGitCache：簽章沒變就沿用，變了、超過 TTL 或 force 才重跑', async () => {
  let t = 0, sig = 'a', loads = 0;
  const cache = createGitCache({ ttlMs: 100, now: () => t, sig: () => sig });
  const load = async () => { loads++; return { list: [{ path: '/r', isMain: true }] }; };
  await cache.get('/r', load); await cache.get('/r', load);
  assert.equal(loads, 1, '簽章相同沿用');
  sig = 'b'; await cache.get('/r', load);
  assert.equal(loads, 2, '簽章改變重跑');
  t = 150; await cache.get('/r', load);
  assert.equal(loads, 3, '超過 TTL 重跑');
  await cache.get('/r', load, true);
  assert.equal(loads, 4, 'force 重跑');
});

test('createGitCache：沒有簽章（.git 不是目錄）只沿用短 TTL', async () => {
  let t = 0, loads = 0;
  const cache = createGitCache({ ttlMs: 1000, shortTtlMs: 10, now: () => t, sig: () => null });
  const load = async () => { loads++; return { list: [{ path: '/r', isMain: true }] }; };
  await cache.get('/r', load); t = 5; await cache.get('/r', load);
  assert.equal(loads, 1);
  t = 20; await cache.get('/r', load);
  assert.equal(loads, 2);
});

test('mergeWorktrees：併入 Orca 的 repo 只補缺的路徑；自動探索的以路徑去重、同名略過；封存的不顯示', () => {
  const groups = { App: [{ path: '/app', branch: 'main', isMain: true }] };
  const added = mergeWorktrees(groups, [
    { name: 'App', into: 'App', list: [{ path: '/app', branch: 'main', isMain: true }, { path: '/app-cc', branch: 'cc', isMain: false }, { path: '/app-old', branch: 'old', isMain: false }] },
    { name: 'app', list: [{ path: '/app', branch: 'main', isMain: true }] }, // 同一個 repo 以資料夾名稱探索：已列出，略過
    { name: 'App', list: [{ path: '/other', branch: 'main', isMain: true }] }, // 名稱已被占用
    { name: 'lib', list: [{ path: '/lib', branch: 'main', isMain: true }] },
  ], { samePath, hidden: [{ path: '/app-old' }] });
  assert.equal(added, true);
  assert.deepEqual(groups.App.map((w) => w.path), ['/app', '/app-cc']);
  assert.equal(groups.app, undefined);
  assert.deepEqual(groups.lib.map((w) => w.path), ['/lib']);
  assert.equal(mergeWorktrees(groups, [{ name: 'App', into: 'App', list: [{ path: '/app' }] }], { samePath }), false, '沒有新路徑');
});

test('uniqueRepoName：資料夾名稱，被占用加 -2、-3', () => {
  const taken = new Set(['app', 'app-2']);
  assert.equal(uniqueRepoName('/x/app', (n) => taken.has(n)), 'app-3');
  assert.equal(uniqueRepoName('/x/lib', (n) => taken.has(n)), 'lib');
});

// ---------- 真實 git ----------
let tmp, port, devhub, mainDir, feat, other, otherFeat, svcRepo, svcWt, env;
const getJson = (p, headers = {}) => new Promise((resolve, reject) => http.get(`http://127.0.0.1:${port}${p}`, { headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, ...headers } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(JSON.parse(b))); }).on('error', reject));
const run = async (args, cwd) => {
  let out = '', err = '';
  const code = await cli([...args, '--json'], { env, cwd, stdout: { write: (s) => { out += s; } }, stderr: { write: (s) => { err += s; } } });
  return { code, json: out ? JSON.parse(out) : null, err };
};
const gitInit = (dir, wt) => {
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  fs.mkdirSync(dir, { recursive: true });
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init');
  if (wt) git('worktree', 'add', '-b', path.basename(wt), wt);
};
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

before(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-disc-')));
  mainDir = path.join(tmp, 'app'); feat = path.join(tmp, 'app-feat');
  other = path.join(tmp, 'tool'); otherFeat = path.join(tmp, 'tool-cc');
  svcRepo = path.join(tmp, 'svc-main'); svcWt = path.join(tmp, 'svc-wt');
  gitInit(mainDir, feat); gitInit(other, otherFeat); gitInit(svcRepo, svcWt);
  port = await freePort();
  fs.mkdirSync(path.join(tmp, 'state'));
  // 服務 legacy 的 repo 在 Orca 時代叫 legacy，現在沒有任何來源；state 記著它選過的 worktree
  fs.writeFileSync(path.join(tmp, 'state', 'state.json'), JSON.stringify({ schemaVersion: 2, procs: {}, selected: { legacy: svcWt } }));
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({ services: { legacy: { path: '/legacy', port: await freePort(), repo: 'legacy', cwd: '.', cmd: 'echo hi' } }, stacks: {} }));
  env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: path.join(tmp, 'no-such-orca') };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(() => getJson('/api/state'), { what: 'devhub 啟動' });
});
after(() => { devhub?.kill('SIGKILL'); });

test('沒有 Orca、沒有 repos：服務選過的 worktree 以服務的 repo 名稱自動探索', async () => {
  await waitFor(async () => (await getJson('/api/state')).worktrees.legacy, { what: 'legacy 被探索' });
  const st = await getJson('/api/state');
  assert.equal(st.worktreeSource, 'git');
  assert.deepEqual(st.worktrees.legacy.map((w) => w.path).sort(), [svcRepo, svcWt].sort());
});

test('agent 呼叫時登記所在的 repo：--here 直接可用，repo list 標出目前 repo 尚未存進清單', async () => {
  const r = await run(['repo', 'list'], path.join(feat));
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.current?.name, 'app');
  assert.equal(r.json.current.source, 'discovered');
  assert.equal(r.json.current.saved, false);
  assert.equal(r.json.current.path, mainDir);
  const st = await getJson('/api/state');
  assert.deepEqual(st.worktrees.app.map((w) => w.path), [mainDir, feat]);
  assert.ok(JSON.parse(fs.readFileSync(path.join(tmp, 'state', 'discovered-repos.json'), 'utf8')).app, '記在狀態目錄');
});

test('repo add 存進設定檔 repos（存主 checkout）、重複加入回報已存在；remove 移除', async () => {
  const add = await run(['repo', 'add', '--name', 'tooling'], otherFeat);
  assert.equal(add.code, 0, JSON.stringify(add.json));
  assert.deepEqual([add.json.name, add.json.path, add.json.existed], ['tooling', other, false]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8')).repos.tooling, other);
  const again = await run(['repo', 'add', other], tmp);
  assert.equal(again.json.existed, true);
  const list = await run(['repo', 'list'], other);
  assert.equal(list.json.current.name, 'tooling');
  assert.equal(list.json.current.saved, true);
  assert.equal(list.json.repos.filter((x) => x.path === other).length, 1, '以路徑去重：自動探索的同一個 repo 不重複列出');
  const notGit = await run(['repo', 'add', tmp], tmp);
  assert.equal(notGit.code, 1); assert.match(notGit.json.error, /不是 git repo/);
  const rm = await run(['repo', 'remove', 'tooling'], tmp);
  assert.equal(rm.code, 0, JSON.stringify(rm.json));
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8')).repos, undefined);
  const missing = await run(['repo', 'remove', 'nope'], tmp);
  assert.equal(missing.code, 1);
});

test('巢狀 repo（外層 repo 之下的獨立 git repo）：登記為自己的 repo，current 取最深的那個', async () => {
  const inner = path.join(mainDir, 'vendor', 'inner');
  gitInit(inner);
  const r = await run(['repo', 'list'], inner);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.current?.name, 'inner');
  assert.equal(r.json.current.path, inner);
  assert.equal((await run(['repo', 'list'], mainDir)).json.current.name, 'app', '外層 repo 照舊');
});

test('DELETE /api/repos/<名稱>/<多餘路徑> 不會誤刪', async () => {
  const res = await fetch(`http://127.0.0.1:${port}/api/repos/app/extra`, { method: 'DELETE', headers: { 'X-Devhub': '1', 'Content-Type': 'application/json' } });
  assert.equal(res.status, 404);
  assert.ok(JSON.parse(fs.readFileSync(path.join(tmp, 'state', 'discovered-repos.json'), 'utf8')).app);
});

test('新的 git worktree 在重新整理時出現（略過快取）', async () => {
  const extra = path.join(tmp, 'app-new');
  execFileSync('git', ['-C', mainDir, 'worktree', 'add', '-b', 'new', extra], { stdio: 'ignore' });
  const r = await run(['worktrees', '--repo', 'app', '--refresh'], tmp);
  assert.ok(r.json.worktrees.app.some((w) => w.path === extra), JSON.stringify(r.json));
});

test('worktrees --details：各 worktree 的未提交變更與最後 commit 時間；未知 repo 回 404', async () => {
  fs.writeFileSync(path.join(mainDir, 'dirty.txt'), 'x');
  try {
    const r = await run(['worktrees', '--repo', 'app', '--details'], tmp);
    assert.equal(r.code, 0, r.err);
    const main = r.json.worktrees.app.find((w) => w.path === mainDir);
    assert.equal(main.dirty, true);
    assert.ok(main.lastCommitAt > 0 && main.lastCommitAt <= Date.now(), JSON.stringify(main));
    assert.ok(r.json.worktrees.app.some((w) => w.path !== mainDir && w.dirty === false), JSON.stringify(r.json));
  } finally { fs.rmSync(path.join(mainDir, 'dirty.txt')); }
  assert.notEqual((await run(['worktrees', '--details'], tmp)).code, 0, '--details 沒給 --repo 是用法錯誤');
  const res = await fetch(`http://127.0.0.1:${port}/api/worktree-details?repo=nope`, { headers: { 'X-Devhub': '1' } });
  assert.equal(res.status, 404);
});

test('gitSignature：新增 worktree 或刪掉 worktree 目錄都會改變簽章', async () => {
  const list = (await gitWorktrees({ repos: { x: other }, run: (f, a) => new Promise((res, rej) => { try { res({ stdout: execFileSync(f, a, { encoding: 'utf8' }) }); } catch (e) { rej(e); } }) })).groups.x;
  const s1 = gitSignature(other, list);
  assert.ok(s1);
  fs.rmSync(otherFeat, { recursive: true, force: true });
  assert.notEqual(gitSignature(other, list), s1);
  assert.equal(gitSignature(path.join(tmp, 'nope'), []), null);
});

test('有 Orca 時：Orca 的名稱與清單不變，只多出 git 才看得到的 worktree（例如 Claude Code 以 git 開的）', async () => {
  const fake = writeFakeBin(path.join(tmp, 'orca'), `#!/usr/bin/env node
const a = process.argv.slice(2).join(' ');
const out = a.startsWith('worktree list')
  ? { result: { worktrees: [{ repoId: 'r1', path: ${JSON.stringify(mainDir)}, branch: 'refs/heads/main', isMainWorktree: true }, { repoId: 'r1', path: ${JSON.stringify(feat)}, branch: 'feat', isArchived: true }] } }
  : { result: { repos: [{ id: 'r1', displayName: 'MyApp' }] } };
process.stdout.write(JSON.stringify(out));
`);
  const p2 = await freePort();
  const st2 = path.join(tmp, 'state2');
  fs.mkdirSync(st2);
  fs.writeFileSync(path.join(tmp, 'services2.json'), JSON.stringify({ services: {}, stacks: {} }));
  const env2 = { ...env, DEVHUB_PORT: String(p2), DEVHUB_URL: `http://127.0.0.1:${p2}`, DEVHUB_CONFIG: path.join(tmp, 'services2.json'), DEVHUB_STATE_DIR: st2, ORCA_CLI_COMMAND: fake };
  const d2 = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env: env2, stdio: 'ignore' });
  try {
    const get2 = () => new Promise((resolve, reject) => http.get(`http://127.0.0.1:${p2}/api/state`, { headers: { Host: `127.0.0.1:${p2}`, Origin: `http://127.0.0.1:${p2}` } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(JSON.parse(b))); }).on('error', reject));
    await waitFor(async () => (await get2()).worktrees.MyApp?.length >= 2, { what: 'Orca＋git 合併' });
    const st = await get2();
    assert.deepEqual(Object.keys(st.worktrees), ['MyApp'], '同一個 repo 不因 git 來源而重複出現');
    const paths = st.worktrees.MyApp.map((w) => w.path);
    assert.ok(paths.includes(mainDir) && paths.includes(path.join(tmp, 'app-new')), paths.join());
    assert.ok(!paths.includes(feat), 'Orca 封存的 worktree 不顯示');
    assert.equal(st.worktreeSource, 'orca+git');
    // agent 從 Orca 已知的 worktree 呼叫：不另外登記
    let out = '';
    await cli(['repo', 'list', '--json'], { env: env2, cwd: mainDir, stdout: { write: (s) => { out += s; } }, stderr: { write: () => {} } });
    const j = JSON.parse(out);
    assert.equal(j.current.name, 'MyApp'); assert.equal(j.current.source, 'orca'); assert.equal(j.current.saved, true);
    assert.ok(!fs.existsSync(path.join(st2, 'discovered-repos.json')));
  } finally { d2.kill('SIGKILL'); }
});
