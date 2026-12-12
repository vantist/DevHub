// CLI 測試：對真實的 devhub.mjs 跑（替代 port、暫存設定與狀態、假 orca、test/testdata/fakesvc.mjs），
// 不碰擁有者正在執行的 devhub（443/80/4999）或真實服務。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findWorktree, actorHeader, conflictLines, defaultSession, detectAgent, worktreeRoot, parseTtl, parseWaitClaim, resolveService, resolveExactKey } from '../src/cli/cli.mjs';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin, assertMode } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');

// ---------- 純函式 ----------
test('findWorktree：cwd 在 worktree 本身或子目錄都對得到；巢狀取最深；不屬於任何 worktree 回傳 null', () => {
  const real = (p) => p; // 不碰檔案系統
  const wts = { A: [{ path: '/w/a', branch: 'main' }, { path: '/w/a/nested', branch: 'feat' }], B: [{ path: '/w/b', branch: 'dev' }] };
  assert.deepEqual(findWorktree(wts, '/w/a', real), { repo: 'A', path: '/w/a', branch: 'main' });
  assert.equal(findWorktree(wts, '/w/a/src/deep', real).path, '/w/a');
  assert.equal(findWorktree(wts, '/w/a/nested/x', real).branch, 'feat');
  assert.equal(findWorktree(wts, '/w/b/', real).repo, 'B');
  assert.equal(findWorktree(wts, '/w/ab', real), null); // 前綴相同但不是子目錄
  assert.equal(findWorktree(wts, '/other', real), null);
});

test('findWorktree：symlink 與 realpath（macOS /var → /private/var）', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-wt-')));
  const wt = path.join(dir, 'wt'), link = path.join(dir, 'link');
  fs.mkdirSync(path.join(wt, 'sub'), { recursive: true });
  fs.symlinkSync(wt, link);
  assert.equal(findWorktree({ R: [{ path: wt, branch: 'b' }] }, path.join(link, 'sub'))?.repo, 'R');
  assert.equal(findWorktree({ R: [{ path: link, branch: 'b' }] }, path.join(wt, 'sub'))?.repo, 'R');
});

test('actorHeader：預設 agent；名稱只留安全字元；不重複 agent: 前綴', () => {
  assert.equal(actorHeader(undefined), 'agent');
  assert.equal(actorHeader('claude'), 'agent:claude');
  assert.equal(actorHeader('agent:codex'), 'agent:codex');
  assert.equal(actorHeader('a b/c'), 'agent:a-b-c');
  assert.equal(actorHeader('x'.repeat(100)).length, 'agent:'.length + 40);
});

test('conflictLines：列出服務、使用中的組合與兩個 worktree', () => {
  assert.deepEqual(conflictLines([{ key: 'api', usedBy: ['S', 'T'], current: '/a', wanted: '/b' }], (p) => p.slice(1)), ['api：組合 S、T 正在使用 a，要換成 b']);
});

// ---------- 真實 server ----------
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const listening = (port) => new Promise((resolve) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let tmp, devhub, port, ports, url, wt, env;

/** 執行 CLI（真實的 bin/devhub.mjs），回傳 {code, stdout, stderr}。 */
function cli(args, { cwd = tmp, input, extraEnv = {} } = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [BIN, ...args], { cwd, env: { ...env, ...extraEnv } });
    let stdout = '', stderr = '';
    c.stdout.on('data', (d) => { stdout += d; }); c.stderr.on('data', (d) => { stderr += d; });
    c.on('close', (code) => resolve({ code, stdout, stderr }));
    c.stdin.end(input ?? '');
  });
}
const cj = async (args, o) => { const r = await cli([...args, '--json'], o); return { ...r, json: JSON.parse(r.stdout) }; };

/** 不帶 X-Devhub-Actor 的原始請求（模擬網頁介面）。 */
const raw = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve(JSON.parse(b))); });
  req.on('error', reject); req.end(data);
});
/** 指定 actor／session 的原始請求（模擬直接打 API 的 agent）。 */
const rawAs = (actor, session, method, p, body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body || {});
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'X-Devhub-Actor': actor, 'X-Devhub-Session': session, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve(JSON.parse(b))); });
  req.on('error', reject); req.end(data);
});
const state = () => raw('GET', '/api/state?refresh=1');
const svc = async (k) => (await state()).services.find((s) => s.key === k);

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-cli-')));
  port = await freePort();
  ports = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
  wt = { main: path.join(tmp, 'repoA'), feat: path.join(tmp, 'repoA-feat'), other: path.join(tmp, 'repoB') };
  for (const d of Object.values(wt)) fs.mkdirSync(d);
  fs.mkdirSync(path.join(wt.feat, 'src/deep'), { recursive: true });
  const [p1, p2, p3, p4] = ports;
  const cmd = (p) => `node ${FAKE} slow ${p} 0`;
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({
    stackTimeoutSec: 20,
    proxy: { host: 'dev.localhost', domains: ['share.example.dev', 'content.example.dev'] },
    services: {
      api: { path: '/api', port: p1, role: '後端', repo: 'repoA', cwd: '.', cmd: cmd(p1) },
      web: { path: '/web', port: p2, role: '前端', repo: 'repoA', cwd: '.', cmd: cmd(p2) },
      other: { path: '/other', port: p3, role: '後端', repo: 'repoB', cwd: '.', cmd: cmd(p3) },
      bad: { path: '/bad', port: p4, role: '前端', repo: 'repoB', cwd: '.', cmd: 'echo boom; exit 1' },
    },
    stacks: { S: ['api', 'web'] },
  }));
  const data = {
    repos: [{ id: 'a', displayName: 'repoA' }, { id: 'b', displayName: 'repoB' }],
    worktrees: [
      { repoId: 'a', path: wt.main, branch: 'refs/heads/main', isMainWorktree: true },
      { repoId: 'a', path: wt.feat, branch: 'refs/heads/feat', isMainWorktree: false },
      { repoId: 'b', path: wt.other, branch: 'refs/heads/dev', isMainWorktree: true },
    ],
  };
  let orca = path.join(tmp, 'fake-orca');
  orca = writeFakeBin(orca, `#!/usr/bin/env node\nconst d = ${JSON.stringify(data)};\nconst a = process.argv.slice(2).join(' ');\nprocess.stdout.write(JSON.stringify({ result: a.startsWith('worktree') ? { worktrees: d.worktrees } : { repos: d.repos } }));\n`);
  url = `http://127.0.0.1:${port}`;
  env = { ...process.env, DEVHUB_URL: url, DEVHUB_ACTOR: 'tester', DEVHUB_SESSION: 'sess-main', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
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

test('用法錯誤 exit 2：沒有指令、未知旗標、未知指令、沒服務也沒 --here', async () => {
  assert.equal((await cli([])).code, 2);
  assert.equal((await cli(['status', '--bogus'])).code, 2);
  assert.equal((await cli(['nope'])).code, 2);
  const r = await cj(['restart']);
  assert.equal(r.code, 2);
  assert.equal(r.json.ok, false);
  assert.match(r.json.error, /--here/);
});

test('連不到 devhub exit 4，訊息含啟動方式；DEVHUB_URL 只接受本機', async () => {
  const r = await cli(['status'], { extraEnv: { DEVHUB_URL: `http://127.0.0.1:${await freePort()}` } });
  assert.equal(r.code, 4);
  assert.match(r.stderr, /無法連到 devhub/);
  assert.match(r.stderr, /node devhub\.mjs/);
  assert.equal((await cli(['status'], { extraEnv: { DEVHUB_URL: 'http://example.com:4999' } })).code, 2);
  assert.equal((await cli(['status'], { extraEnv: { DEVHUB_URL: 'https://127.0.0.1:4999' } })).code, 2);
});

test('status --json：格式與欄位；未知名稱 exit 1', async () => {
  const r = await cj(['status']);
  assert.equal(r.code, 0);
  assert.equal(r.json.ok, true);
  const api = r.json.services.find((s) => s.key === 'api');
  assert.equal(api.status, 'stopped');
  assert.equal(api.port, ports[0]);
  assert.equal(api.external, false);
  assert.equal(api.pid, null);
  assert.equal(api.url, `http://localhost:${ports[0]}/`, 'proxy 關閉時 url 是 localhost 網址');
  assert.deepEqual(Object.keys(api).sort(), ['busy', 'claim', 'external', 'key', 'kind', 'label', 'lastOp', 'path', 'pid', 'port', 'project', 'protectedBy', 'ready', 'repo', 'selectedWorktree', 'startedAt', 'status', 'uptimeSec', 'url', 'worktree', 'worktreeBranch'].sort());
  const stack = await cj(['status', 'S']);
  assert.deepEqual(stack.json.services.map((s) => s.key), ['api', 'web']);
  assert.equal(stack.json.stack.name, 'S');
  const bad = await cli(['status', 'zzz']);
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /找不到服務或組合：zzz/);
});

test('agents-hint：唯讀；--here 列出該專案的服務 key，沒有 --here、不在專案內或 devhub 沒在執行時輸出通用版（都不寫檔案、exit 0）', async () => {
  const listing = () => fs.readdirSync(wt.feat).sort(), before = listing();
  const here = await cj(['agents-hint', '--here'], { cwd: path.join(wt.feat, 'src/deep') });
  assert.equal(here.code, 0);
  assert.deepEqual(here.json.services, ['api', 'web']);
  assert.match(here.json.text, /for this project \(`api`, `web`\) are managed by devhub/);
  assert.match(here.json.text, /devhub restart --here --reason/); assert.match(here.json.text, /do not start your own dev server or pick another port/);
  assert.match(here.json.text, /devhub status.*test URL/s); assert.match(here.json.text, /devhub logs <service>/);
  assert.doesNotMatch(here.json.text, /\d{4}/, '不寫 port：貼進共用檔案很快過期');
  const plain = await cli(['agents-hint']);
  assert.equal(plain.code, 0); assert.match(plain.stdout, /^## Local dev servers\n\nDev servers are managed by devhub\./); assert.doesNotMatch(plain.stdout, /`api`/);
  const elsewhere = await cj(['agents-hint', '--here'], { cwd: os.tmpdir() });
  assert.deepEqual(elsewhere.json.services, []);
  const down = await cj(['agents-hint', '--here'], { cwd: wt.feat, extraEnv: { DEVHUB_URL: `http://127.0.0.1:${await freePort()}` } });
  assert.equal(down.code, 0); assert.deepEqual(down.json.services, []);
  assert.deepEqual(listing(), before, '不寫任何檔案');
});

test('restart --here（cwd 在 worktree 子目錄）：重啟該 repo 全部服務、後端先、等到 port 監聽；記錄 actor', async () => {
  const r = await cj(['restart', '--here', '--no-claim'], { cwd: path.join(wt.feat, 'src/deep') });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.steps.map((s) => s.service), ['api', 'web']);
  assert.ok(r.json.steps.every((s) => s.status === 'up'));
  assert.ok(await listening(ports[0]) && await listening(ports[1]));
  const api = await svc('api');
  assert.equal(api.runningWorktree, wt.feat);
  assert.equal(api.lastOp.actor, 'agent:tester');
  assert.equal(api.lastOp.op, 'restart');
  assert.equal(api.lastOp.origin, fs.realpathSync(path.join(wt.feat, 'src/deep'))); // 介面據此顯示是哪個 worktree 的 agent（測試的 worktree 不是 git，退回 cwd）
  assert.ok(api.lastOp.session);
  assert.equal(await listening(ports[2]), false); // 其他 repo 不受影響
});

test('status：執行中顯示 pid、worktree 分支、執行時間', async () => {
  const api = (await cj(['status', 'api'])).json.services[0];
  assert.equal(api.status, 'running');
  assert.equal(typeof api.pid, 'number');
  assert.equal(api.worktreeBranch, 'feat');
  assert.ok(api.uptimeSec >= 0);
});

test('--actor 覆寫 DEVHUB_ACTOR；沒帶 header（介面）記為 ui', async () => {
  assert.equal((await cj(['stop', 'api', '--actor', 'claude'])).code, 0);
  assert.equal((await svc('api')).lastOp.actor, 'agent:claude');
  assert.equal(await listening(ports[0]), false);
  await raw('POST', '/api/services/web/stop', {});
  assert.equal((await svc('web')).lastOp.actor, 'ui');
});

test('沒指定 actor：自動辨識 agent（Claude Code），session 仍以未辨識的 actor 推導（升級前後不變）', async () => {
  assert.equal((await cj(['stop', 'api'], { cwd: wt.feat, extraEnv: { DEVHUB_ACTOR: '', DEVHUB_SESSION: '', CLAUDECODE: '1' } })).code, 0);
  const o = (await svc('api')).lastOp;
  assert.equal(o.actor, 'agent:claude-code');
  assert.equal(o.session, defaultSession('agent', wt.feat));
  assert.equal(o.origin, fs.realpathSync(wt.feat));
});

test('已在執行的 start 不重複啟動（skipped）；stop 後重新 start 帶指定 worktree', async () => {
  const s1 = await cj(['start', 'web', '--worktree', wt.main]);
  assert.equal(s1.code, 0);
  assert.equal(s1.json.results[0].action, 'started');
  const pid = (await svc('web')).pid;
  const s2 = await cj(['start', 'web', '--worktree', wt.main]);
  assert.equal(s2.json.results[0].action, 'skipped');
  assert.equal((await svc('web')).pid, pid);
  const s3 = await cj(['start', 'web', '--worktree', wt.feat]);
  assert.equal(s3.code, 1);
  assert.match(s3.json.results[0].error, /restart/);
  assert.equal((await cj(['stop', 'web'])).code, 0);
});

test('組合在跑時：worktree 不同的切換不靜默進行（exit 3 回傳衝突），--force-switch 才切；同 worktree 重啟自動放行', async () => {
  const start = await cj(['stack', 'start', 'S', '--worktree', wt.main]);
  assert.equal(start.code, 0, start.stdout);
  assert.equal((await svc('api')).runningWorktree, wt.main);

  // 單一服務：在 feat 目錄要把 api 切過去
  const c1 = await cj(['restart', 'api', '--here', '--no-claim'], { cwd: wt.feat });
  assert.equal(c1.code, 3);
  assert.equal(c1.json.ok, false);
  assert.equal(c1.json.conflicts[0].key, 'api');
  assert.deepEqual(c1.json.conflicts[0].usedBy, ['S']);
  assert.equal(c1.json.conflicts[0].current, wt.main);
  assert.equal(c1.json.conflicts[0].wanted, wt.feat);
  assert.match(c1.json.error, /--force-switch/);
  assert.equal((await svc('api')).runningWorktree, wt.main); // 沒被切換

  const f1 = await cj(['restart', 'api', '--here', '--force-switch', '--no-claim'], { cwd: wt.feat });
  assert.equal(f1.code, 0, f1.stdout);
  assert.equal((await svc('api')).runningWorktree, wt.feat);

  // 專案層級：在 main 目錄 restart --here，api 目前在 feat → 衝突，web 不可被動到
  const webPid = (await svc('web')).pid;
  const c2 = await cj(['restart', '--here', '--no-claim'], { cwd: wt.main });
  assert.equal(c2.code, 3);
  assert.equal(c2.json.conflicts.length, 1);
  assert.equal((await svc('web')).pid, webPid);
  assert.equal((await svc('api')).runningWorktree, wt.feat);

  const f2 = await cj(['restart', '--here', '--force-switch', '--no-claim'], { cwd: wt.main });
  assert.equal(f2.code, 0, f2.stdout);
  assert.equal((await svc('api')).runningWorktree, wt.main);
  assert.notEqual((await svc('web')).pid, webPid);

  // 同 worktree（只是重啟自己）：即使組合在跑也不需要 --force-switch
  const apiPid = (await svc('api')).pid;
  const same = await cj(['restart', '--here', '--no-claim'], { cwd: wt.main });
  assert.equal(same.code, 0, same.stdout);
  assert.notEqual((await svc('api')).pid, apiPid);

  const stop = await cj(['stack', 'stop', 'S']);
  assert.equal(stop.code, 0);
  assert.deepEqual(stop.json.stopped.sort(), ['api', 'web']);
});

test('服務啟動後立刻結束：exit 1，JSON 含錯誤與 Log 尾端', async () => {
  const r = await cj(['start', 'bad', '--worktree', wt.other, '--timeout', '10']);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.json.results[0].error, /啟動後結束/);
  assert.ok(r.json.results[0].logTail.some((l) => l.includes('boom')));
  const h = await cli(['start', 'bad', '--worktree', wt.other, '--timeout', '10']);
  assert.match(h.stderr, /Log 最後/);
  assert.match(h.stderr, /boom/);
});

test('--here 的服務必須屬於 cwd 所在 repo；不在任何 worktree 內 exit 1', async () => {
  const a = await cj(['start', '--reason', 'r', 'other', '--here'], { cwd: wt.main });
  assert.equal(a.code, 1);
  assert.match(a.json.error, /屬於 repo repoB/);
  const b = await cj(['restart', '--here', '--no-claim'], { cwd: os.tmpdir() });
  assert.equal(b.code, 1);
  assert.match(b.json.error, /不屬於任何已知的 worktree/);
});

test('logs：--tail、--since；未知服務 exit 1', async () => {
  const r = await cj(['logs', 'bad', '--tail', '1']);
  assert.equal(r.code, 0);
  assert.equal(r.json.lines.length, 1);
  assert.ok((await cj(['logs', 'bad', '--tail', '0'])).json.lines.some((l) => l.includes('boom')));
  assert.deepEqual((await cj(['logs', 'bad', '--since', '2999-01-01T00:00:00Z'])).json.lines, []);
  assert.equal((await cli(['logs', 'nope'])).code, 1);
  assert.equal((await cli(['logs', 'bad', '--since', 'garbage'])).code, 1);
});

test('worktrees／proxy status／service list／stack list', async () => {
  const w = await cj(['worktrees', '--repo', 'repoA']);
  assert.deepEqual(w.json.worktrees.repoA.map((x) => x.branch), ['main', 'feat']);
  assert.equal((await cli(['worktrees', '--repo', 'zzz'])).code, 1);
  assert.equal((await cj(['proxy', 'status'])).json.proxy.enabled, false);
  assert.equal((await cli(['proxy', 'renew'])).code, 8); // 續期要 --yes（非互動不詢問）
  assert.deepEqual((await cj(['service', 'list'])).json.services.map((s) => s.key).sort(), ['api', 'bad', 'other', 'web']);
  assert.deepEqual((await cj(['stack', 'list'])).json.stacks[0].expanded, ['api', 'web']);
});

test('service add／update／delete：以 stdin／--file 輸入 JSON，驗證與 API 相同；stack create／update／delete', async () => {
  const body = { key: 'extra', path: '/extra', port: ports[4], role: '後端', repo: 'repoB', cwd: '.', cmd: 'echo hi', env: { SECRET: 's3cr3t-value' } };
  const add = await cj(['service', 'add'], { input: JSON.stringify(body) });
  assert.equal(add.code, 0, add.stdout);
  const shown = await cj(['service', 'show', 'extra']);
  assert.equal(shown.json.conf.cmd, 'echo hi');
  const bad = await cj(['service', 'add'], { input: JSON.stringify({ ...body, key: 'extra2', path: '/extra2', port: ports[4] + 1, cmd: '' }) });
  assert.equal(bad.code, 1);
  assert.match(bad.json.error, /cmd 不可空白/);
  assert.equal((await cj(['service', 'add'], { input: 'not json' })).code, 2);
  const file = path.join(tmp, 'upd.json');
  fs.writeFileSync(file, JSON.stringify({ ...body, cmd: 'echo changed' }));
  assert.equal((await cj(['service', 'update', 'extra', '--file', file])).code, 0);
  assert.equal((await cj(['service', 'show', 'extra'])).json.conf.cmd, 'echo changed');

  assert.equal((await cj(['stack', 'create'], { input: JSON.stringify({ name: 'T', members: ['extra'] }) })).code, 0);
  assert.equal((await cj(['stack', 'update', 'T'], { input: JSON.stringify({ members: ['extra', 'other'] }) })).json.members.length, 2);
  assert.equal((await cj(['service', 'delete', 'extra', '--yes'])).code, 1); // 被組合引用
  assert.equal((await cj(['stack', 'delete', 'T'])).code, 8); // 沒有 --yes
  assert.equal((await cj(['stack', 'delete', 'T', '--yes'])).code, 0);
  assert.equal((await cj(['service', 'delete', 'extra'])).code, 8);
  assert.equal((await cj(['service', 'delete', 'extra', '--yes'])).code, 0);
});


test('detectAgent：Claude Code／Codex／Antigravity，AI_AGENT 取第一段，認不出來為空', () => {
  assert.equal(detectAgent({ CLAUDECODE: '1' }), 'claude-code');
  assert.equal(detectAgent({ CODEX_THREAD_ID: 't' }), 'codex');
  assert.equal(detectAgent({ CODEX_SANDBOX: 'seatbelt' }), 'codex');
  assert.equal(detectAgent({ ANTIGRAVITY_CONVERSATION_ID: 'c' }), 'antigravity');
  assert.equal(detectAgent({ AI_AGENT: 'gemini-cli_1-0_agent' }), 'gemini-cli');
  assert.equal(detectAgent({}), '');
  assert.equal(actorHeader(detectAgent({})), 'agent');
});

test('worktreeRoot：git 根目錄，不在 git 內退回 cwd', () => {
  const root = path.join(tmp, 'worktree');
  const cwd = path.join(root, 'sub');
  assert.equal(worktreeRoot(cwd, () => { throw new Error('not git'); }), cwd);
  assert.equal(worktreeRoot(cwd, () => root), root);
});

test('defaultSession／parseTtl', () => {
  const git = (d) => (d.startsWith('/a') ? '/a' : (() => { throw new Error('not git'); })());
  assert.equal(defaultSession('agent:x', '/a/sub', git), defaultSession('agent:x', '/a', git));
  assert.notEqual(defaultSession('agent:x', '/a', git), defaultSession('agent:y', '/a', git));
  assert.notEqual(defaultSession('agent:x', '/a', git), defaultSession('agent:x', '/zzz', git));
  assert.equal(parseTtl('90'), 90);
  assert.equal(parseTtl('30m'), 1800);
  assert.equal(parseTtl('2h'), 7200);
  assert.throws(() => parseTtl('abc'), /--ttl/);
});

const A = { extraEnv: { DEVHUB_SESSION: 'sess-A', DEVHUB_ACTOR: 'alice' } }, B = { extraEnv: { DEVHUB_SESSION: 'sess-B', DEVHUB_ACTOR: 'bob' } };

test('claim：持有者之外的 session 不能停止／重啟／切換 worktree（exit 5），同 worktree 的 start 與持有者本人不受影響', async () => {
  const c = await cj(['claim', '--reason', 'r', 'api', 'web', '--worktree', wt.feat, '--ttl', '5m'], A);
  assert.equal(c.code, 0, c.stdout);
  assert.equal(c.json.claims.length, 2);
  assert.equal(c.json.session, 'sess-A');
  const list = await cj(['claims'], B);
  assert.deepEqual(list.json.claims.map((x) => [x.service, x.actor, x.mine, x.branch]), [['api', 'agent:alice', false, 'feat'], ['web', 'agent:alice', false, 'feat']]);
  assert.equal((await cj(['claims'], A)).json.claims[0].mine, true);

  const sw = await cj(['start', 'api', '--worktree', wt.main], B);
  assert.equal(sw.code, 5);
  assert.equal(sw.json.ok, false);
  assert.equal(sw.json.claims[0].service, 'api');
  assert.match(sw.json.error, /agent:alice/);
  assert.match(sw.json.error, /不要搶/);
  assert.equal(await listening(ports[0]), false);

  assert.equal((await cj(['start', 'api', '--worktree', wt.feat], B)).code, 0); // 同 worktree 的 start 放行
  const pid = (await svc('api')).pid;
  assert.equal((await cj(['restart', 'api'], B)).code, 5);
  assert.equal((await cj(['stop', 'api'], B)).code, 5);
  const grp = await cj(['restart', '--here', '--no-claim'], { ...B, cwd: wt.main });
  assert.equal(grp.code, 5);
  assert.equal((await cj(['restart', '--reason', 'r', '--here'], { ...B, cwd: wt.feat })).code, 5); // 自動 claim 也被擋，且不會搶走
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.feat], B)).code, 5);
  assert.equal((await cj(['stack', 'stop', 'S'], B)).code, 5);
  assert.equal((await svc('api')).pid, pid);

  const own = await cj(['restart', '--reason', 'r', 'api', '--here'], { ...A, cwd: wt.feat });
  assert.equal(own.code, 0, own.stdout);
  assert.notEqual((await svc('api')).pid, pid);
  assert.equal(own.json.claim.services[0], 'api');

  assert.equal((await cj(['release', 'api'], B)).code, 5); // 不能 release 別人的
  assert.equal((await cj(['claim', 'renew', 'api', '--ttl', '10m'], B)).code, 5);
  assert.equal((await cj(['claim', 'renew', 'api', '--ttl', '10m'], A)).code, 0);
  assert.deepEqual((await cj(['release', 'api', 'web'], A)).json.released.sort(), ['api', 'web']);
  assert.equal((await cj(['stop', 'api'], B)).code, 0); // 已 release → 其他人可操作
  assert.equal((await cj(['claims'], A)).json.claims.length, 0);
});

test('claim 到期自動失效；ttl 上限 4 小時', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--ttl', '1s'], A)).code, 0);
  assert.equal((await cj(['stop', 'api'], B)).code === 5 || (await svc('api')).status === 'stopped', true); // 1 秒內可能已過期，兩種結果都合理，重點是下面
  await waitFor(async () => (await cj(['claims'], A)).json.claims.length === 0, { what: '1 秒保留到期' }); // 以條件等待取代固定 sleep：高負載下不會太早檢查
  assert.equal((await cj(['start', 'api', '--worktree', wt.main], B)).code, 0);
  assert.equal((await cj(['stop', 'api'], B)).code, 0);
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--ttl', '5h'], A)).code, 1);
});

test('claim --reason：claims、status、被擋下的訊息（文字與 JSON）都帶原因；沒帶原因一律拒絕', async () => {
  const c = await cj(['claim', 'api', '--worktree', wt.feat, '--reason', '測 PR #60 的登入流程'], A);
  assert.equal(c.code, 0, c.stdout);
  assert.equal(c.json.claims[0].reason, '測 PR #60 的登入流程');
  assert.equal((await cj(['claims'], B)).json.claims[0].reason, '測 PR #60 的登入流程');
  assert.match((await cli(['claims'], B)).stdout, /測 PR #60 的登入流程/);
  const st = await cj(['status', 'api'], B);
  assert.equal(st.json.services[0].claim.reason, '測 PR #60 的登入流程');
  assert.equal(st.json.services[0].claim.actor, 'agent:alice');
  assert.match((await cli(['status'], B)).stdout, /保留中：\n {2}api 被 agent:alice 保留至 \d\d:\d\d（原因：測 PR #60 的登入流程）/);
  const blocked = await cj(['restart', 'api', '--worktree', wt.main], B);
  assert.equal(blocked.code, 5);
  assert.match(blocked.json.error, /原因：測 PR #60 的登入流程/);
  assert.equal(blocked.json.claims[0].reason, '測 PR #60 的登入流程');
  const txt = await cli(['claim', 'api', '--worktree', wt.main, '--reason', 'x'], B);
  assert.equal(txt.code, 5);
  assert.match(txt.stderr, /原因：測 PR #60 的登入流程/);
  assert.equal((await cj(['claim', 'renew', 'api', '--reason', '改測登出'], A)).json.claims[0].reason, '改測登出');
  await cj(['release', 'api'], A);
  // 沒帶或空白原因：CLI exit 2、API 400，什麼都不保留、不重啟
  for (const extra of [[], ['--reason', '  ']]) {
    const none = await cj(['claim', 'api', '--worktree', wt.main, ...extra], A);
    assert.equal(none.code, 2);
    assert.match(none.json.error, /--reason/);
  }
  const here = await cj(['restart', 'api', '--here'], { ...A, cwd: wt.main });
  assert.equal(here.code, 2);
  assert.match(here.json.error, /--no-claim/);
  for (const reason of [undefined, '', ' \u001b ']) assert.match((await rawAs('agent:x', 'sess-X', 'POST', '/api/claims', { services: ['api'], worktree: wt.main, reason })).error, /保留需要 reason/);
  assert.equal((await svc('api')).claim, null);
});

test('restart --here --reason：自動保留帶原因；API 拒絕非文字的 reason、清理控制字元並截斷', async () => {
  const r = await cj(['restart', 'api', '--here', '--no-wait', '--reason', 'feature/login 驗證'], { ...A, cwd: wt.feat });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.claim.reason, 'feature/login 驗證');
  assert.equal((await svc('api')).claim.reason, 'feature/login 驗證');
  await cj(['release', 'api'], A);
  assert.match((await rawAs('agent:x', 'sess-X', 'POST', '/api/claims', { services: ['api'], worktree: wt.main, reason: 42 })).error, /reason 必須是文字/);
  assert.equal((await cj(['claims'], A)).json.claims.length, 0); // 格式錯誤不會留下保留
  const ok = await rawAs('agent:x', 'sess-X', 'POST', '/api/claims', { services: ['api'], worktree: wt.main, reason: `<script>alert(1)</script>\u001b[2J${'x'.repeat(400)}` });
  const why = ok.claims[0].reason;
  assert.ok(why.startsWith('<script>alert(1)</script> [2J'));
  assert.equal([...why].length, 200);
  assert.equal(why.includes('\u001b'), false);
  await rawAs('agent:x', 'sess-X', 'POST', '/api/claims/api/release', {});
  await cj(['stop', 'api'], A);
});

const C = { extraEnv: { DEVHUB_SESSION: 'sess-C', DEVHUB_ACTOR: 'carol', DEVHUB_CLAIM_POLL_MS: '100' } };
const Bw = { extraEnv: { ...B.extraEnv, DEVHUB_CLAIM_POLL_MS: '100' } };
const holder = async (k) => (await cj(['claims'], A)).json.claims.find((c) => c.service === k)?.actor;

test('--wait-claim：參數格式與上限', async () => {
  assert.equal(parseWaitClaim('90'), 90_000);
  assert.equal(parseWaitClaim('30m'), 1_800_000);
  assert.throws(() => parseWaitClaim('31m'), /上限/);
  assert.throws(() => parseWaitClaim('abc'), /--wait-claim/);
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--wait-claim', '2h'], A)).code, 2);
});

test('--wait-claim：持有者 release 後被喚醒並取得（含 waitedMs）；逾時仍 exit 5 並說明等了多久與持有者', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], A)).code, 0);
  const waiter = cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--wait-claim', '20s'], Bw);
  await sleep(400);
  assert.equal(await holder('api'), 'agent:alice'); // 等待期間沒有搶走
  await cj(['release', 'api'], A);
  const r = await waiter;
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.claims[0].session, 'sess-B');
  assert.ok(r.json.waitedMs >= 300, `waitedMs=${r.json.waitedMs}`);
  assert.equal(r.stderr, ''); // --json 不輸出等待訊息
  const t = await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--wait-claim', '1s'], { extraEnv: { ...A.extraEnv, DEVHUB_CLAIM_POLL_MS: '100' } });
  assert.equal(t.code, 5);
  assert.match(t.json.error, /等了 1 秒仍被保留.*agent:bob/);
  assert.equal(t.json.claims[0].actor, 'agent:bob');
  assert.ok(t.json.waitedMs >= 900);
  await cj(['release', 'api'], B);
});

test('--wait-claim：非 JSON 模式在 stderr 顯示持有者與等待訊息；不加時立即 exit 5', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], A)).code, 0);
  const t = await cli(['claim', '--reason', 'r', 'api', '--worktree', wt.main, '--wait-claim', '1s'], Bw);
  assert.equal(t.code, 5);
  assert.match(t.stderr, /api 被 agent:alice 保留至 \d\d:\d\d（原因：r）；等待中/);
  const t0 = Date.now();
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], B)).code, 5);
  assert.ok(Date.now() - t0 < 900);
  await cj(['release', 'api'], A);
});

test('--wait-claim：保留到期時取得；restart --here 的自動保留也會等', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.feat, '--ttl', '2s'], A)).code, 0);
  const r = await cj(['restart', '--reason', 'r', 'api', '--here', '--wait-claim', '20s'], { ...Bw, cwd: wt.feat });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.claim.services[0], 'api');
  assert.ok(r.json.waitedMs >= 500);
  assert.equal((await svc('api')).status, 'running');
  assert.deepEqual((await cj(['release', 'api'], B)).json.released, ['api']);
  assert.equal((await cj(['stop', 'api'], B)).code, 0);
});

test('--wait-claim：兩個等待者只有一個取得', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'web', '--worktree', wt.main], A)).code, 0);
  const wb = cj(['claim', '--reason', 'r', 'web', '--worktree', wt.main, '--wait-claim', '4s'], Bw);
  const wc = cj(['claim', '--reason', 'r', 'web', '--worktree', wt.main, '--wait-claim', '4s'], C);
  await sleep(300);
  await cj(['release', 'web'], A);
  const rs = await Promise.all([wb, wc]);
  assert.deepEqual(rs.map((r) => r.code).sort(), [0, 5]);
  const win = rs.find((r) => r.code === 0);
  assert.equal(win.json.claims[0].session, rs[0] === win ? 'sess-B' : 'sess-C');
  assert.equal((await cj(['claims'], A)).json.claims.filter((c) => c.service === 'web').length, 1);
  await cj(['release', 'web', '--override', '--yes'], A);
});

test('--wait-claim：等待中被 SIGINT 中斷，不留下保留、也不動到持有者的', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], A)).code, 0);
  const c = spawn(process.execPath, [BIN, 'claim', '--reason', 'r', 'api', '--worktree', wt.main, '--wait-claim', '20s'], { cwd: tmp, env: { ...env, ...Bw.extraEnv } });
  const closed = new Promise((r) => c.on('close', (code, sig) => r({ code, sig })));
  await sleep(500);
  c.kill('SIGINT');
  const { code, sig } = await closed;
  assert.ok(code !== 0 || sig === 'SIGINT');
  const claims = (await cj(['claims'], A)).json.claims;
  assert.deepEqual(claims.map((x) => [x.service, x.actor]), [['api', 'agent:alice']]);
  await cj(['release', 'api'], A);
});

test('人工（介面）操作：被保留時先 409，帶 overrideClaim 才執行，該保留失效並寫稽核；agent 不能用 overrideClaim', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], A)).code, 0);
  const blocked = await raw('POST', '/api/services/api/restart', { worktree: wt.main });
  assert.equal(blocked.claimBlocked, true);
  assert.equal(blocked.claims[0].actor, 'agent:alice');
  assert.equal((await svc('api')).status, 'stopped');
  assert.equal((await svc('api')).claim.actor, 'agent:alice'); // 介面用這個顯示 🔒
  // agent 帶 overrideClaim 沒用（直接打 API 並標示為 agent）
  const agentTry = await rawAs('agent:bob', 'sess-B', 'POST', '/api/services/api/restart', { worktree: wt.feat, overrideClaim: true });
  assert.equal(agentTry.claimBlocked, true);
  const ok = await raw('POST', '/api/services/api/restart', { worktree: wt.main, overrideClaim: true });
  assert.equal(ok.ok, true);
  assert.equal((await svc('api')).claim, null);
  await raw('POST', '/api/services/api/stop', {});
  // 人工解除他人的保留
  assert.equal((await cj(['claim', '--reason', 'r', 'web', '--worktree', wt.main], A)).code, 0);
  assert.equal((await raw('POST', '/api/claims/web/release', {})).released, true);
  assert.equal((await cj(['claims'], A)).json.claims.length, 0);
});

test('restart --here 預設自動 claim（結果附 claim 資訊，操作後仍保留）；--no-claim 不保留；claims.json 為 600', async () => {
  const r = await cj(['restart', '--reason', 'r', '--here'], { ...A, cwd: wt.main });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json.claim.services.sort(), ['api', 'web']);
  assert.ok(r.json.claim.expiresAt > Date.now() + 25 * 60_000); // 預設 30 分鐘
  assert.equal((await cj(['claims'], A)).json.claims.length, 2);
  assertMode(fs.statSync(path.join(tmp, 'claims.json')).mode & 0o777, 0o600);
  await cj(['release', '--here'], { ...A, cwd: wt.main });
  const n = await cj(['restart', '--here', '--no-claim'], { ...B, cwd: wt.main });
  assert.equal(n.code, 0, n.stdout);
  assert.equal(n.json.claim, undefined);
  assert.equal((await cj(['claims'], A)).json.claims.length, 0);
  await cj(['stop', '--here'], { ...B, cwd: wt.main });
});

test('稽核：寫入 actor／來源／動作／對象／worktree／結果／耗時；失敗有原因；秘密不入紀錄；可依 actor 與服務篩選', async () => {
  const all = (await cj(['audit', '--limit', '1000'])).json.entries;
  const restart = all.find((e) => e.action === 'group.restart' && e.actor === 'agent:tester' && e.worktree === wt.feat);
  assert.ok(restart);
  assert.equal(restart.source, 'cli');
  assert.equal(restart.target, 'repoA');
  assert.equal(restart.result, 'ok');
  assert.ok(restart.ms >= 0 && restart.services.includes('api'));
  assert.equal(restart.worktree, wt.feat);
  assert.ok(all.some((e) => e.action === 'stop' && e.actor === 'agent:claude' && e.target === 'api'));
  assert.ok(all.some((e) => e.action === 'stop' && e.actor === 'ui' && e.source === 'ui' && e.target === 'web'));
  const conflict = all.find((e) => e.action === 'restart' && e.target === 'api' && e.result === 'fail' && /worktree 不同/.test(e.error));
  assert.ok(conflict, '伺服器端失敗要記錄原因');
  assert.ok(all.some((e) => e.action === 'claim' && e.actor === 'agent:alice'));
  assert.ok(all.some((e) => e.action === 'claim.expire' && e.actor === 'system'));
  const override = all.find((e) => e.action === 'claim.override');
  assert.equal(override.actor, 'ui');
  assert.equal(override.params.heldBy, 'agent:alice');
  assert.ok(all.some((e) => e.action === 'claim.release' && e.actor === 'ui'));
  // 唯讀與下拉選擇不記
  assert.ok(!all.some((e) => ['state', 'select', 'logs'].includes(e.action)));

  assert.ok((await cj(['audit', '--actor', 'agent'])).json.entries.every((e) => e.actor.startsWith('agent')));
  assert.ok((await cj(['audit', '--actor', 'ui'])).json.entries.every((e) => e.actor === 'ui'));
  assert.ok((await cj(['audit', '--service', 'api', '--limit', '1000'])).json.entries.every((e) => e.target === 'api' || e.services?.includes('api')));
  assert.equal((await cj(['audit', '--since', '2999-01-01T00:00:00Z'])).json.entries.length, 0);
  assert.equal((await cj(['audit', '--limit', '2'])).json.entries.length, 2);

  const fileText = fs.readFileSync(path.join(tmp, 'audit.jsonl'), 'utf8');
  assert.ok(!fileText.includes('s3cr3t-value'));
  const added = all.find((e) => e.action === 'service.add');
  assert.deepEqual(added.params.fields, ['cmd', 'cwd', 'env', 'key', 'path', 'port', 'repo', 'role']);
  assertMode(fs.statSync(path.join(tmp, 'audit.jsonl')).mode & 0o777, 0o600);
});

test('/api/audit：沿用 X-Devhub 之外的檢查（Host），參數不合法回 400', async () => {
  assert.equal((await cli(['audit', '--limit', '0'])).code, 2);
  const bad = await new Promise((resolve) => { http.get({ hostname: '127.0.0.1', port, path: '/api/audit?limit=abc' }, (res) => { res.resume(); resolve(res.statusCode); }); });
  assert.equal(bad, 400);
  const evil = await new Promise((resolve) => { http.get({ hostname: '127.0.0.1', port, path: '/api/audit', headers: { Host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); }); });
  assert.equal(evil, 403);
});

// ---------- 服務參數解析：key／port／:port／路徑／名稱 ----------
const SVCS = [
  { key: 'demoapi', label: 'Demo API', path: '/demoapi', port: 5411 },
  { key: 'bbApi', label: 'Web · 後端', path: '/webApi', port: 6422 },
  { key: 'ctr', label: 'Postgres', port: 5432 }, // 容器：沒有路徑
  { key: 'dupA', label: 'Same', path: '/a', port: 7001 },
  { key: 'dupB', label: 'same', path: '/b', port: 7001 },
];

test('resolveService：key、port、:port、路徑、名稱（不分大小寫）', () => {
  assert.equal(resolveService(SVCS, 'demoapi'), 'demoapi');
  assert.equal(resolveService(SVCS, '5411'), 'demoapi');
  assert.equal(resolveService(SVCS, ':5411'), 'demoapi');
  assert.equal(resolveService(SVCS, '/DemoApi'), 'demoapi');
  assert.equal(resolveService(SVCS, '/webapi/'), 'bbApi');
  assert.equal(resolveService(SVCS, 'demo api'), 'demoapi');
  assert.equal(resolveService(SVCS, 'web · 後端'), 'bbApi');
  assert.equal(resolveService(SVCS, '5432'), 'ctr'); // 容器服務只有 port
});

test('resolveExactKey：只認精確 key，不去除空白、不當 port／路徑／名稱，不存在就丟錯', () => {
  const svcs = [{ key: 'api ', port: 7001 }, { key: 'api', port: 7002 }, { key: '5411', port: 6000 }, { key: 'other', port: 5411 }];
  assert.equal(resolveExactKey(svcs, 'api '), 'api ');
  assert.equal(resolveService(svcs, 'api '), 'api'); // 一般寫法會先去除空白而落到另一個服務
  assert.equal(resolveExactKey(svcs, '5411'), '5411');
  assert.equal(resolveService(svcs, '5411'), 'other'); // 一般寫法的純數字是 port
  // 驗證之後 port 被改配給別的服務、或 key 已被刪除：精確 key 不會落到別的服務
  const moved = [{ key: '5411', port: 6001 }, { key: 'other', port: 5411 }];
  assert.equal(resolveExactKey(moved, '5411'), '5411');
  for (const bad of [' api', 'API', ':5411', '/x', 'gone']) assert.throws(() => resolveExactKey(svcs, bad), (e) => e.code === 1 && /精確 key/.test(e.message), bad);
});

test('--exact-key：真實 CLI 對不存在或寫法相近的 key 失敗，不動任何服務', async () => {
  for (const bad of ['nope', 'API', ' api', String(ports[0])]) {
    const r = await cj(['stop', bad, '--exact-key']);
    assert.equal(r.code, 1, bad);
    assert.match(r.stderr + JSON.stringify(r.json), /精確 key/, bad);
  }
});

test('resolveService：模稜兩可與找不到都丟錯並列出候選（exit 1）', () => {
  for (const bad of ['7001', 'same']) assert.throws(() => resolveService(SVCS, bad), (e) => e.code === 1 && /多個服務/.test(e.message) && /dupA/.test(e.message) && /dupB/.test(e.message));
  assert.throws(() => resolveService(SVCS, '9999'), (e) => e.code === 1 && /port 9999 不屬於任何已設定服務/.test(e.message) && /demoapi/.test(e.message));
  assert.throws(() => resolveService(SVCS, '/nope'), (e) => e.code === 1 && /找不到服務/.test(e.message) && /bbApi/.test(e.message));
  assert.throws(() => resolveService(SVCS, 'nope'), (e) => e.code === 1 && /找不到服務/.test(e.message));
});

test('CLI：以 port、:port、路徑指定服務；與 --here 合併；找不到 exit 1', async () => {
  const s = await cj(['status', String(ports[0])]);
  assert.equal(s.code, 0);
  assert.deepEqual(s.json.services.map((x) => x.key), ['api']);
  assert.deepEqual((await cj(['status', `:${ports[1]}`])).json.services.map((x) => x.key), ['web']);
  assert.deepEqual((await cj(['status', '/WEB'])).json.services.map((x) => x.key), ['web']);

  const r = await cj(['restart', String(ports[0]), '--here', '--reason', 'r'], { cwd: wt.feat });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.results[0].service, 'api');
  assert.equal((await svc('api')).runningWorktree, wt.feat);
  assert.equal((await cj(['stop', '/api'])).code, 0);

  const miss = await cj(['status', '9']);
  assert.equal(miss.code, 1);
  assert.match(miss.json.error, /port 9 不屬於任何已設定服務/);
  assert.equal((await cj(['logs', '/nope'])).code, 1);
});

test('service restart-at：add／remove／set／clear／list，一次多個；非法時間 exit 1；冪等；不碰 env 秘密；稽核有紀錄；執行中才有下一次時間', async () => {
  const body = { key: 'sched', path: '/sched', port: ports[4], role: '後端', repo: 'repoB', cwd: '.', cmd: `node ${FAKE} slow ${ports[4]} 0`, env: { SECRET: 's3cr3t-value' } };
  assert.equal((await cj(['service', 'add'], { input: JSON.stringify(body) })).code, 0);
  const list = async () => (await cj(['service', 'restart-at', 'sched'])).json;

  assert.deepEqual((await list()).restartAt, [], '預設 list；沒設＝空');
  const add = await cj(['service', 'restart-at', 'sched', 'add', '13:30', '4:00']);
  assert.equal(add.code, 0, add.stdout);
  assert.deepEqual([add.json.restartAt, add.json.added], [['04:00', '13:30'], ['04:00', '13:30']]);
  assert.deepEqual((await list()).restartAt, ['04:00', '13:30']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'services.json'), 'utf8')).services.sched.env.SECRET, 's3cr3t-value', '只改 restartAt，env 秘密原樣');

  const again = await cj(['service', 'restart-at', 'sched', 'add', '04:00', '22:00']);
  assert.deepEqual([again.json.restartAt, again.json.added, again.json.ignored], [['04:00', '13:30', '22:00'], ['22:00'], ['04:00']]);
  const rm = await cj(['service', 'restart-at', 'sched', 'remove', '13:30', '09:00']);
  assert.deepEqual([rm.json.restartAt, rm.json.removed, rm.json.ignored], [['04:00', '22:00'], ['13:30'], ['09:00']]);
  assert.deepEqual((await cj(['service', 'restart-at', 'sched', 'set', '05:00'])).json.restartAt, ['05:00']);

  for (const bad of [['add', '25:00'], ['add'], ['set', 'noon'], ['remove']]) {
    const r = await cj(['service', 'restart-at', 'sched', ...bad]);
    assert.equal(r.code, 1, bad.join(' '));
    assert.equal(r.json.ok, false);
  }
  assert.equal((await cj(['service', 'restart-at', 'sched', 'zap', '05:00'])).code, 2);
  assert.equal((await cj(['service', 'restart-at', 'sched', 'clear', '05:00'])).code, 2);
  assert.equal((await cj(['service', 'restart-at', 'nope', 'add', '05:00'])).code, 1);
  assert.deepEqual((await list()).restartAt, ['05:00'], '失敗的操作不改動設定');
  assert.equal((await cj(['service', 'restart-at', 'sched', 'add', '06:00'])).json.nextRestartAt, null, '服務沒在執行：add 回傳的下一次也是 null');
  assert.equal((await cj(['service', 'restart-at', 'sched', 'set', '05:00'])).json.nextRestartAt, null, 'set 同樣');

  assert.equal((await list()).nextRestartAt, null, '服務沒在執行：沒有下一次');
  assert.equal((await cj(['start', 'sched', '--worktree', wt.other])).code, 0);
  const up = await list();
  assert.ok(up.nextRestartAt > Date.now() && up.nextRestartAt - Date.now() <= 24 * 3600_000 + 3600_000, '執行中：下一次在 24 小時內');
  assert.equal((await svc('sched')).nextRestartAt, up.nextRestartAt, '介面讀的 /api/state 也有');
  assert.equal((await cj(['service', 'restart-at', 'sched', 'add', '06:00'])).json.nextRestartAt > Date.now(), true, '執行中：add 回傳下一次');
  assert.equal((await cj(['service', 'restart-at', 'sched', 'remove', '06:00'])).code, 0);
  assert.equal((await cj(['status', 'sched'])).json.services[0].nextRestartAt, up.nextRestartAt);

  assert.deepEqual((await cj(['service', 'restart-at', 'sched', 'clear'])).json.restartAt, []);
  assert.ok(!('restartAt' in (await cj(['service', 'show', 'sched'])).json.conf), '清空＝欄位不留在設定檔');
  const audit = (await cj(['audit', '--service', 'sched'])).json.entries.filter((e) => e.action === 'service.restart-at');
  assert.ok(audit.length >= 6);
  assert.deepEqual(audit.map((e) => e.params.mode).reverse().slice(0, 3), ['add', 'add', 'remove'], '稽核記下操作與時間（新到舊 reverse 後依序）');
  assert.equal((await cj(['stop', 'sched'])).code, 0);
  assert.equal((await cj(['service', 'delete', 'sched', '--yes'])).code, 0);
});

test('service add via stdin, env reference validation and service update with optional path', async () => {
  const port = await freePort();
  const route = { key: 'shareRoute', kind: 'route', host: 'share.example.dev', path: '/', port, upstreamHost: '::1' };
  const routeResult = await cj(['service', 'add'], { input: JSON.stringify(route) });
  assert.equal(routeResult.code, 0, routeResult.stdout);
  const script = path.join(tmp, 'print-env.mjs');
  fs.writeFileSync(script, `import http from 'node:http';
    http.createServer((req, res) => res.end(JSON.stringify({ BASE: process.env.BASE, LITERAL: process.env.LITERAL }))).listen(${port}, '127.0.0.1');`);
  const worker = { cmd: `node "${script}"`, repo: 'repoA', port, env: { BASE: '${service:shareRoute.origin}/Aico', API_TOKEN: '${service:shareRoute.url}', LITERAL: '$HOME' } };
  const added = await cj(['service', 'add'], { input: JSON.stringify({ key: 'worker', ...worker, path: '/worker' }) });
  assert.equal(added.code, 0, added.stdout);
  const updateFile = path.join(tmp, 'worker.json');
  fs.writeFileSync(updateFile, JSON.stringify(worker));
  assert.equal((await cj(['service', 'update', 'worker', '--file', updateFile])).code, 0);
  const shown = await cj(['service', 'show', 'worker', '--reveal']);
  assert.equal(shown.json.conf.path, undefined);
  assert.equal(shown.json.conf.env.LITERAL, '$HOME');
  assert.equal(shown.json.expandedEnv.BASE, 'https://share.example.dev/Aico');
  const masked = (await cj(['service', 'show', 'worker'])).json;
  assert.equal(masked.conf.env.API_TOKEN, '***');
  assert.equal(masked.expandedEnv.API_TOKEN, '***');
  const worktree = { cwd: wt.main };
  const readWorker = async () => (await fetch(`http://127.0.0.1:${port}`)).json();
  assert.equal((await cj(['start', '--reason', 'r', 'worker', '--here'], worktree)).code, 0);
  assert.deepEqual(await readWorker(), { BASE: 'https://share.example.dev/Aico', LITERAL: '$HOME' });
  assert.equal((await cj(['service', 'update', 'shareRoute', '--set', 'host=content.example.dev'])).code, 0);
  assert.equal((await cj(['restart', '--reason', 'r', 'worker', '--here'], worktree)).code, 0);
  assert.equal((await readWorker()).BASE, 'https://content.example.dev/Aico');
  assert.equal((await cj(['stop', 'worker'], worktree)).code, 0);
  assert.ok((await svc('worker')).key);
  assert.equal((await cj(['service', 'update', 'worker', '--unset', 'env.BASE', '--unset', 'env.API_TOKEN'])).code, 0);
  assert.deepEqual((await cj(['service', 'show', 'worker'])).json.conf.env, { LITERAL: '$HOME' });
  for (const key of ['missing', 'worker']) {
    const bad = await cj(['service', 'update', 'worker', '--set', `env.BASE=\${service:${key}.origin}`]);
    assert.equal(bad.code, 1, bad.stdout);
    assert.match(bad.json.error, /不存在|沒有代理路由/);
  }
  assert.equal((await cj(['service', 'update', 'worker', '--set', 'path=/worker'])).code, 0);
  assert.equal((await cj(['service', 'update', 'worker', '--unset', 'path'])).code, 0);
  assert.equal((await cj(['service', 'show', 'worker'])).json.conf.path, undefined);
});
