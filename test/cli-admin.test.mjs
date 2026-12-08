// CLI 補齊的指令端到端：真實的 devhub.mjs＋bin/devhub.mjs，替代 port、暫存設定／狀態／HOME、假 orca、假 podman、假服務。
// 不碰擁有者正在執行的 devhub（443/80/4999）、設定與 token；tls 的 token 只寫到暫存 HOME。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applySets } from '../src/cli/cliutil.mjs';
import { redactConfig } from '../src/shared/config.mjs';
import { COMMAND_DOCS } from '../src/cli/clihelp.mjs';
import { waitFor, hasWorktrees } from './wait.mjs';
import { writeFakeBin, assertMode } from './platform-helpers.mjs';
// 這幾個測試需要 fake podman；它是 shebang 腳本，Windows 的 execFile 只認 .exe，沒有可替代的假 podman
const NO_PODMAN = { skip: process.platform === 'win32' && '需要可被 execFile 直接執行的 podman（Windows 為 .exe）' };

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin/devhub.mjs');
const FAKE = path.join(ROOT, 'test/testdata/fakesvc.mjs');
const SECRET = 'test-token-a';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const listening = (port) => new Promise((resolve) => { const s = net.connect({ port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); resolve(true); }); s.once('error', () => resolve(false)); });

// ---------- 純函式 ----------
test('applySets：JSON 值、巢狀欄位、env 一律文字、不改原物件、拒絕原型汙染與壞格式', () => {
  const base = { port: 1, env: { A: '1' } };
  const o = applySets(base, ['port=3000', 'stripPrefix=true', 'path=/x', 'env.PORT=3000', 'prestart=[{"cmd":"npm i"}]', 'label=hello world']);
  assert.deepEqual(o, { port: 3000, stripPrefix: true, path: '/x', env: { A: '1', PORT: '3000' }, prestart: [{ cmd: 'npm i' }], label: 'hello world' });
  assert.deepEqual(base, { port: 1, env: { A: '1' } });
  assert.equal(applySets({}, ['a.b.c=1']).a.b.c, 1);
  assert.throws(() => applySets({}, ['novalue']), /key=value/);
  assert.throws(() => applySets({}, ['__proto__.x=1']), /不合法/);
  assert.equal({}.x, undefined);
});

test('redactConfig：名稱像秘密的欄位（含 env 內）遮成 ***，其餘原樣，不改原物件', () => {
  const raw = { services: { a: { cmd: 'x', env: { API_TOKEN: 'abc', PORT: '1', DB_PASSWORD: 'p' } } }, tls: { duckdnsEnvFile: '~/d.env' }, list: [{ clientSecret: 's' }] };
  const r = redactConfig(raw);
  assert.deepEqual(r.services.a.env, { API_TOKEN: '***', PORT: '1', DB_PASSWORD: '***' });
  assert.equal(r.list[0].clientSecret, '***');
  assert.equal(r.tls.duckdnsEnvFile, '~/d.env');
  assert.equal(raw.services.a.env.API_TOKEN, 'abc');
});

// ---------- 真實 server ----------
let tmp, home, devhub, port, ports, env, wt, podState, extra;
const raw = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b ? JSON.parse(b) : {} })); });
  req.on('error', reject); req.end(data);
});
const state = async () => (await raw('GET', '/api/state?refresh=1')).body; // 測試會在 devhub 之外改變狀態，要求即時重算
const svc = async (k) => (await state()).services.find((s) => s.key === k);
const audit = async (q = '') => (await raw('GET', `/api/audit?limit=200${q}`)).body.entries;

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
const as = (name, session) => ({ extraEnv: { DEVHUB_ACTOR: name, DEVHUB_SESSION: session } });

before(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-admin-')));
  home = path.join(tmp, 'home'); fs.mkdirSync(home);
  port = await freePort();
  ports = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
  wt = { main: path.join(tmp, 'repoA'), feat: path.join(tmp, 'repoA-feat'), other: path.join(tmp, 'repoB') };
  for (const d of Object.values(wt)) fs.mkdirSync(d);
  const [p1, p2, p3, p4, pdb] = ports;
  const slow = (p) => `node ${FAKE} slow ${p} 0`;
  fs.writeFileSync(path.join(tmp, 'services.json'), JSON.stringify({
    stackTimeoutSec: 20,
    proxy: { host: 'dev.example.com' },
    services: {
      api: { path: '/api', port: p1, role: '後端', repo: 'repoA', cwd: '.', cmd: slow(p1), env: { API_TOKEN: 'supersecret', MODE: 'dev' } },
      web: { path: '/web', port: p2, role: '前端', repo: 'repoA', cwd: '.', cmd: slow(p2) },
      other: { path: '/other', port: p3, role: '後端', repo: 'repoB', cwd: '.', cmd: slow(p3) },
      stubborn: { path: '/stubborn', port: p4, repo: 'repoB', cwd: '.', cmd: `node ${FAKE} ignore ${p4}`, stopTimeoutSec: 30 },
      db: { kind: 'container', container: 'ext-db', port: pdb, stopTimeoutSec: 3 },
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
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.symlinkSync(path.join(ROOT, 'test/testdata/fakepodman.mjs'), path.join(tmp, 'bin/podman'));
  podState = path.join(tmp, 'fake-podman.json');
  fs.writeFileSync(podState, JSON.stringify({ machine: true, containers: { 'ext-db': { state: 'running', startedAt: Date.now(), image: 'postgres:16' }, 'ext-cache': { state: 'exited', startedAt: 0, image: 'redis:7' } }, calls: [] }));
  env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, '.config'), PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, FAKE_PODMAN_STATE: podState, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_ACTOR: 'tester', DEVHUB_SESSION: 'sess-main', DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: path.join(tmp, 'services.json'), DEVHUB_STATE_DIR: path.join(tmp, 'state'), ORCA_CLI_COMMAND: orca };
  devhub = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  await waitFor(async () => hasWorktrees(await state()), { what: 'devhub 啟動並取得 worktree 清單' });
});

after(async () => {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(tmp, 'state/state.json'), 'utf8'));
    for (const p of Object.values(st.procs || {})) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* 已結束 */ } }
  } catch { /* 沒有狀態檔 */ }
  extra?.kill('SIGKILL');
  devhub?.kill('SIGKILL');
});

test('說明：--help 依類別分組；每個指令都有子說明；未知指令 exit 2', async () => {
  const h = await cli(['--help']);
  assert.equal(h.code, 0);
  for (const g of ['服務操作', '專案與組合', '服務設定', '觀察', '保留（claim）', '代理與憑證', '容器引擎', 'devhub 本身']) assert.match(h.stdout, new RegExp(g.replace(/[（）]/g, '.')));
  for (const name of Object.keys(COMMAND_DOCS)) {
    assert.match(h.stdout, new RegExp(`^  ${name}\\s`, 'm'), `--help 沒列 ${name}`);
    const r = await cli([name, '--help']);
    assert.equal(r.code, 0, name);
    assert.match(r.stdout, new RegExp(`devhub ${name}`));
  }
  assert.equal((await cli(['help', 'zzz'])).code, 2);
});

test('需要 --yes 的操作：非互動沒有 --yes 一律 exit 8，說明原因，且什麼都不會發生', NO_PODMAN, async () => {
  for (const args of [['service', 'delete', 'other'], ['stack', 'delete', 'S'], ['proxy', 'renew'], ['machine', 'stop'], ['release', 'api', '--override'], ['tls', 'apply']]) {
    const r = await cj(args);
    assert.equal(r.code, 8, args.join(' '));
    assert.equal(r.json.ok, false);
    assert.match(r.json.error, /--yes/, args.join(' '));
  }
  assert.ok((await state()).services.some((s) => s.key === 'other'));
  assert.ok((await state()).stacks.S);
  assert.equal(JSON.parse(fs.readFileSync(podState, 'utf8')).machine, true);
});

test('service show（狀態＋完整設定，可用 port／路徑指定）、select（只改選擇不啟動）', async () => {
  const s = await cj(['service', 'show', `:${ports[0]}`]);
  assert.equal(s.code, 0);
  assert.equal(s.json.key, 'api');
  assert.equal(s.json.runtime.status, 'stopped');
  assert.equal(s.json.conf.cmd, `node ${FAKE} slow ${ports[0]} 0`);
  assert.equal((await cj(['service', 'show', '/web'])).json.key, 'web');
  const sel = await cj(['service', 'select', 'api', '--worktree', wt.feat]);
  assert.equal(sel.code, 0, sel.stdout);
  const api = await svc('api');
  assert.equal(api.selected, wt.feat);
  assert.equal(api.status, 'stopped'); // 沒有啟動
  assert.equal((await cj(['service', 'select', 'api'])).code, 2);
  assert.equal((await cj(['service', 'select', 'api', '--worktree', path.join(tmp, 'nowhere')])).code, 1);
  assert.ok((await audit()).every((e) => e.action !== 'select'));
});

test('service add／update --set：新增、以目前設定為底合併（不丟其他欄位）、env 為文字；JSON 輸入仍是整份取代；驗證同 API', async () => {
  const add = await cj(['service', 'add', '--set', 'key=extra', '--set', 'path=/extra', '--set', `port=${ports[5]}`, '--set', 'cwd=.', '--set', 'cmd=echo hi', '--set', 'env.MODE=x', '--set', 'repo=repoA']);
  assert.equal(add.code, 0, add.stdout);
  assert.deepEqual((await cj(['service', 'show', 'extra'])).json.conf, { path: '/extra', port: ports[5], stripPrefix: false, repo: 'repoA', cwd: '.', cmd: 'echo hi', env: { MODE: 'x' } });
  const upd = await cj(['service', 'update', 'extra', '--set', 'cmd=echo changed', '--set', 'env.PORT=3000', '--set', 'label=Extra']);
  assert.equal(upd.code, 0, upd.stdout);
  const conf = (await cj(['service', 'show', 'extra'])).json.conf;
  assert.equal(conf.cmd, 'echo changed');
  assert.deepEqual(conf.env, { MODE: 'x', PORT: '3000' });
  assert.equal(conf.path, '/extra'); // 沒被丟掉
  assert.equal(conf.label, 'Extra');
  const bad = await cj(['service', 'update', 'extra', '--set', 'cmd=']);
  assert.equal(bad.code, 1);
  assert.match(bad.json.error, /cmd 不可空白/);
  const rep = await cj(['service', 'update', 'extra'], { input: JSON.stringify({ path: '/extra', port: ports[5], cwd: '.', cmd: 'echo replaced' }) });
  assert.equal(rep.code, 0, rep.stdout);
  assert.equal((await cj(['service', 'show', 'extra'])).json.conf.env, undefined);
  assert.equal((await cj(['service', 'delete', 'extra', '--yes'])).code, 0);
  assert.equal((await cli(['service', 'show', 'extra'])).code, 1);
  assert.ok((await audit()).some((e) => e.action === 'service.update' && e.target === 'extra'));
});

test('service containers／import-container：列出引擎上的容器、匯入為服務；找不到 exit 1', NO_PODMAN, async () => {
  const list = await cj(['service', 'containers']);
  assert.deepEqual(list.json.containers.map((c) => c.name).sort(), ['ext-cache', 'ext-db']);
  const imp = await cj(['service', 'import-container', 'ext-cache', '--key', 'cache', '--set', 'port=6380']);
  assert.equal(imp.code, 0, imp.stdout);
  const conf = (await cj(['service', 'show', 'cache'])).json.conf;
  assert.equal(conf.kind, 'container');
  assert.equal(conf.container, 'ext-cache');
  assert.equal(conf.image, 'redis:7');
  assert.equal((await cli(['service', 'import-container', 'nope'])).code, 1);
  assert.equal((await cj(['service', 'delete', 'cache', '--yes'])).code, 0);
});

test('project list／start／restart／stop：以專案或 repo 指定；--worktree 指定要跑的 worktree', async () => {
  const list = await cj(['project', 'list']);
  assert.ok(list.json.projects.some((p) => p.repo === 'repoA' && p.services.includes('api') && p.services.includes('web')));
  const st = await cj(['project', 'start', 'repoA', '--worktree', wt.main]);
  assert.equal(st.code, 0, st.stdout);
  assert.ok(await listening(ports[0]) && await listening(ports[1]));
  assert.equal((await svc('api')).runningWorktree, wt.main);
  const pid = (await svc('web')).pid;
  const rs = await cj(['project', 'restart', 'repoA', '--worktree', wt.main]);
  assert.equal(rs.code, 0, rs.stdout);
  assert.notEqual((await svc('web')).pid, pid);
  const sp = await cj(['project', 'stop', 'repoA']);
  assert.equal(sp.code, 0, sp.stdout);
  assert.equal(await listening(ports[0]), false);
  assert.equal((await cli(['project', 'start', 'nope'])).code, 1);
  assert.equal((await cli(['project', 'start'])).code, 2);
  const a = await audit();
  assert.ok(a.some((e) => e.action === 'group.start') && a.some((e) => e.action === 'group.restart') && a.some((e) => e.action === 'group.stop'));
});

test('組合衝突的選擇：預設 exit 3；--keep-existing 沿用現有；--switch 切換（含單一服務）', async () => {
  assert.equal((await cj(['stack', 'start', 'S', '--worktree', wt.main])).code, 0);
  const c = await cj(['project', 'start', 'repoA', '--worktree', wt.feat]);
  assert.equal(c.code, 3);
  assert.match(c.json.error, /--switch/);
  assert.match(c.json.error, /--keep-existing/);
  const k = await cj(['project', 'restart', 'repoA', '--worktree', wt.feat, '--keep-existing']);
  assert.equal(k.code, 0, k.stdout);
  assert.equal((await svc('api')).runningWorktree, wt.main); // 沒被切
  const one = await cj(['restart', 'api', '--worktree', wt.feat, '--keep-existing', '--no-claim']);
  assert.equal(one.code, 0, one.stdout);
  assert.equal(one.json.results[0].action, 'skipped');
  assert.equal((await svc('api')).runningWorktree, wt.main);
  assert.equal((await cli(['project', 'restart', 'repoA', '--worktree', wt.feat, '--keep-existing', '--switch'])).code, 2);
  const sw = await cj(['project', 'restart', 'repoA', '--worktree', wt.feat, '--switch']);
  assert.equal(sw.code, 0, sw.stdout);
  assert.equal((await svc('api')).runningWorktree, wt.feat);
});

test('stack create --members／--from-running、rename、update --members、delete --yes', async () => {
  const run = await cj(['stack', 'create', 'Live', '--from-running']);
  assert.equal(run.code, 0, run.stdout);
  assert.deepEqual(run.json.members.sort(), ['api', 'web']);
  assert.equal((await cj(['stack', 'create', 'M', '--members', 'api, other'])).json.members.length, 2);
  assert.equal((await cj(['stack', 'update', 'M', '--members', 'other'])).json.members.join(), 'other');
  const rn = await cj(['stack', 'rename', 'M', 'M2']);
  assert.equal(rn.code, 0, rn.stdout);
  const s = await state();
  assert.ok(s.stacks.M2 && !s.stacks.M);
  assert.equal((await cli(['stack', 'create', 'x', '--from-running', '--members', 'api'])).code, 2);
  for (const n of ['M2', 'Live']) assert.equal((await cj(['stack', 'delete', n, '--yes'])).code, 0);
  assert.equal((await cj(['stack', 'stop', 'S'])).code, 0);
  assert.equal((await cj(['project', 'stop', 'repoA'])).code, 0);
});

test('stop --force：沒有停止中的程序時失敗', async () => {
  const none = await cj(['stop', 'api', '--force']);
  assert.equal(none.code, 1);
  assert.match(none.json.error, /不在停止中|forcestop|停止中/);
});

// Windows 的 taskkill（不加 /F）無法優雅結束沒有視窗的主控台程式，stop 會略過等待期限直接強制結束，「停止中」只存在一瞬間，無從在中途按 --force
test('stop --force：強制結束「停止中」的服務', { skip: process.platform === 'win32' && 'Windows 沒有可忽略的優雅停止，停止當下就強制結束' }, async () => {
  assert.equal((await cj(['start', 'stubborn', '--worktree', wt.other])).code, 0);
  const slow = cli(['stop', 'stubborn']); // 忽略 SIGTERM，要等 30 秒期限
  await waitFor(async () => (await svc('stubborn')).status === 'stopping', { what: 'stubborn 進入停止中' });
  const t0 = Date.now();
  const f = await cj(['stop', 'stubborn', '--force']);
  assert.equal(f.code, 0, f.stdout);
  assert.equal((await slow).code, 0);
  assert.ok(Date.now() - t0 < 10_000);
  assert.equal(await listening(ports[3]), false);
  assert.ok((await audit()).some((e) => e.action === 'forcestop' && e.target === 'stubborn'));
  assert.equal((await cli(['start', 'api', '--force'])).code, 2);
});

test('start --takeover：port 被外部程序占用時接管（走 takeover API）；沒加 --takeover 拒絕', async () => {
  extra = spawn(process.execPath, ['-e', `require('net').createServer().listen(${ports[0]}, '127.0.0.1'); setInterval(()=>{},1000)`], { stdio: 'ignore' });
  await waitFor(() => listening(ports[0]), { what: `port ${ports[0]} 開始監聽` });
  const occ = await svc('api');
  assert.equal(occ.status, 'occupied');
  assert.equal(occ.occupant.pid, extra.pid); // 介面顯示是誰佔用：pid、程序名稱、工作目錄
  assert.match(occ.occupant.name, /node/i);
  if (process.platform !== 'win32') assert.equal(occ.occupant.cwd, fs.realpathSync(process.cwd()));
  const no = await cj(['start', 'api', '--worktree', wt.main]);
  assert.equal(no.code, 1);
  assert.match(no.json.results[0].error, /--takeover/);
  const ok = await cj(['start', 'api', '--worktree', wt.main, '--takeover']);
  assert.equal(ok.code, 0, ok.stdout);
  assert.equal((await svc('api')).status, 'running');
  assert.ok((await audit()).some((e) => e.action === 'takeover' && e.target === 'api'));
  assert.equal((await cj(['stop', 'api'])).code, 0);
});

test('worktrees --refresh：略過快取重新取得', async () => {
  const r = await cj(['worktrees', '--refresh']);
  assert.equal(r.code, 0);
  assert.deepEqual(r.json.worktrees.repoA.map((w) => w.branch), ['main', 'feat']);
});

test('claim --override：不加 override 不能解除他人的；加了需要 --yes，解除後寫稽核（含被解除的持有者）', async () => {
  assert.equal((await cj(['claim', '--reason', 'r', 'api', '--worktree', wt.main], as('alice', 'sess-A'))).code, 0);
  const plain = await cj(['release', 'api'], as('bob', 'sess-B'));
  assert.notEqual(plain.code, 0);
  assert.equal((await cj(['claims'])).json.claims.length, 1);
  assert.equal((await cj(['release', 'api', '--override'], as('bob', 'sess-B'))).code, 8);
  assert.equal((await cj(['claims'])).json.claims.length, 1);
  const ov = await cj(['release', 'api', '--override', '--yes'], as('bob', 'sess-B'));
  assert.equal(ov.code, 0, ov.stdout);
  assert.deepEqual(ov.json.released, ['api']);
  assert.equal((await cj(['claims'])).json.claims.length, 0);
  const e = (await audit()).find((x) => x.action === 'claim.release' && x.params?.override);
  assert.equal(e.actor, 'agent:bob');
  assert.equal(e.target, 'api');
  assert.equal(e.params.heldBy, 'agent:alice');
  // 沒有 override 旗標的 API 呼叫（agent）不能解除他人的
  assert.equal((await cj(['claim', '--reason', 'r', 'web', '--worktree', wt.main], as('alice', 'sess-A'))).code, 0);
  const direct = await raw('POST', '/api/claims/web/release', {}, { 'X-Devhub-Actor': 'agent:bob', 'X-Devhub-Session': 'sess-B' });
  assert.notEqual(direct.status, 200);
  assert.equal((await cj(['release', 'web'], as('alice', 'sess-A'))).code, 0);
});

test('proxy status／rebind／logs；renew 沒有 --yes 拒絕（不會碰 Let\'s Encrypt）', async () => {
  const st = await cj(['proxy', 'status']);
  assert.equal(st.code, 0);
  assert.equal(st.json.proxy.enabled, false);
  const lg = await cj(['proxy', 'logs', '--tail', '5']);
  assert.equal(lg.code, 0);
  assert.ok(Array.isArray(lg.json.lines));
  const rb = await cj(['proxy', 'rebind']);
  assert.equal(rb.code, 0, rb.stdout);
  assert.equal((await cj(['proxy', 'renew'])).code, 8);
  assert.equal((await cli(['proxy', 'logs', '--tail', 'x'])).code, 2);
});

test('tls：show 只顯示已設定／未設定；token 只能經 stdin／檔案寫入，絕不出現在輸出、稽核或命令列；清除；換主機要 --reissue', async () => {
  const show = await cj(['tls', 'show']);
  assert.equal(show.code, 0);
  assert.equal(show.json.settings.host, 'dev.example.com');
  assert.equal(show.json.tokens.cloudflare.set, false);
  assert.match((await cli(['tls', 'show'])).stdout, /token cloudflare：未設定/);
  assert.match(show.json.tokenGuide, /Cloudflare token 欄位/);
  assert.match(show.json.tokenGuide, /https:\/\/dev\.example\.com\/devhub\/ 或 http:\/\/127\.0\.0\.1:\d+/);
  assert.match((await cli(['tls', 'show'])).stdout, /→ token 只能由使用者本人在管理介面輸入.*不索取、不經手/);
  // 命令列參數一律拒絕，且不回顯值
  for (const a of [['--token', SECRET], [`--token=${SECRET}`]]) {
    const r = await cli(['tls', 'apply', '--yes', ...a]);
    assert.equal(r.code, 2);
    assert.ok(!(r.stdout + r.stderr).includes(SECRET));
  }
  assert.equal((await cli(['tls', 'apply', '--yes', '--token-stdin', '--token-file', 'x'])).code, 2);
  assert.equal((await cli(['tls', 'apply', '--yes', '--clear-token', '--token-stdin'], { input: SECRET })).code, 2);
  // stdin 寫入（主機與供應商不變 → 不重新申請憑證）
  const w = await cli(['tls', 'apply', '--yes', '--token-stdin'], { input: `${SECRET}\n` });
  assert.equal(w.code, 0, w.stderr);
  assert.ok(!(w.stdout + w.stderr).includes(SECRET));
  const envFile = path.join(home, '.config/devhub/cf.env');
  assert.match(fs.readFileSync(envFile, 'utf8'), new RegExp(`CLOUDFLARE_API_TOKEN=${SECRET}`));
  assertMode(fs.statSync(envFile).mode & 0o777, 0o600);
  const after = await cli(['tls', 'show', '--json']);
  assert.equal(JSON.parse(after.stdout).tokens.cloudflare.set, true);
  assert.ok(!after.stdout.includes(SECRET));
  assert.match((await cli(['tls', 'show'])).stdout, /token cloudflare：已設定/);
  const entry = (await audit()).find((e) => e.action === 'tls.apply');
  assert.equal(entry.params.tokenProvided, true);
  assert.ok(!JSON.stringify(await audit()).includes(SECRET));
  // 檔案寫入
  const tf = path.join(tmp, 'tok.txt'); fs.writeFileSync(tf, 'file_token_123\n', { mode: 0o600 });
  assert.equal((await cli(['tls', 'apply', '--yes', '--token-file', tf])).code, 0);
  assert.match(fs.readFileSync(envFile, 'utf8'), /CLOUDFLARE_API_TOKEN=file_token_123/);
  assert.equal((await cli(['tls', 'apply', '--yes', '--token-file', path.join(tmp, 'missing')])).code, 2);
  // 清除
  assert.equal((await cli(['tls', 'apply', '--yes', '--clear-token'])).code, 0);
  assert.equal((await cj(['tls', 'show'])).json.tokens.cloudflare.set, false);
  // 非秘密欄位；換主機名稱會重新申請憑證，沒有 --reissue 拒絕（exit 8，不碰網路）
  const re = await cj(['tls', 'apply', '--yes', '--set', 'host=other.example.com']);
  assert.equal(re.code, 8);
  assert.match(re.json.error, /--reissue/);
  assert.equal((await cj(['tls', 'show'])).json.settings.host, 'dev.example.com');
  const bad = await cj(['tls', 'apply', '--yes', '--set', 'certDir=/etc']);
  assert.equal(bad.code, 1);
  assert.equal((await cli(['tls', 'test', '--clear-token'])).code, 2);
  assert.equal((await cli(['tls', 'test', '--set-ip'])).code, 8); // 會改對外 DNS，沒有 --yes 不執行
  assert.equal((await cli(['tls', 'apply', '--yes', '--set-ip'])).code, 2);
});

test('machine status／start／stop：stop 先列出受影響的容器、要 --yes', NO_PODMAN, async () => {
  const st = await cj(['machine', 'status']);
  assert.equal(st.code, 0);
  assert.equal(st.json.machine.running, true);
  assert.deepEqual(st.json.machine.containers, ['ext-db']);
  const no = await cj(['machine', 'stop']);
  assert.equal(no.code, 8);
  assert.match(no.json.error, /ext-db/);
  const stop = await cj(['machine', 'stop', '--yes']);
  assert.equal(stop.code, 0, stop.stdout);
  assert.deepEqual(stop.json.stoppedContainers, ['ext-db']);
  assert.equal(JSON.parse(fs.readFileSync(podState, 'utf8')).machine, false);
  assert.equal((await cj(['machine', 'start'])).code, 0);
  assert.equal(JSON.parse(fs.readFileSync(podState, 'utf8')).machine, true);
  const a = await audit();
  assert.ok(a.some((e) => e.action === 'machine.stop') && a.some((e) => e.action === 'machine.start'));
});

test('config path／export：路徑是設定檔；匯出遮掉秘密（含 env）且與設定檔其餘內容一致', async () => {
  const p = await cj(['config', 'path']);
  assert.equal(p.json.file, path.join(tmp, 'services.json'));
  const ex = await cj(['config', 'export']);
  assert.equal(ex.code, 0);
  assert.equal(ex.json.config.services.api.env.API_TOKEN, '***');
  assert.equal(ex.json.config.services.api.env.MODE, 'dev');
  assert.ok(!ex.stdout.includes('supersecret'));
  assert.ok(!(await cli(['config', 'export'])).stdout.includes('supersecret'));
  assert.equal(ex.json.config.proxy.host, 'dev.example.com');
  assert.equal((await cli(['config'])).code, 2);
});

test('logs：服務 Log 可取尾端；沒有 CLI「清除」（介面的清除只清畫面）', async () => {
  assert.equal((await cj(['start', 'web', '--worktree', wt.main])).code, 0);
  const r = await cj(['logs', 'web', '--tail', '5']);
  assert.equal(r.code, 0);
  assert.ok(Array.isArray(r.json.lines));
  assert.equal((await cli(['logs', 'web', '--clear'])).code, 2);
  assert.equal((await cj(['stop', 'web'])).code, 0);
});
