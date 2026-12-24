// devhub server 指令：server.json、單一實例、root／version 不一致提示、autoStart、SessionStart hook、停止行為，以及真實起停一次的整合測試。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import {
  readServerInfo, writeServerInfo, clearServerInfo, autoStartOf, withAutoStart, readAutoStart, setAutoStart, probe, inspect, updateHint, updateInfo, compareSemver, proxyNotes,
  startServer, stopServer, launchRestart, withNodeOnPath, bundledNpmCli, restartFailureReason, serverPaths, managementPort, ServerError,
} from '../src/shared/serverctl.mjs';
import { createPlatform } from '../src/shared/platform.mjs';
import { sessionHint, cliForm } from '../scripts/session-hint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-serverctl-')));
let n = 0;
const dir = () => { const d = path.join(tmp, `t${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INFO = { pid: 4242, root: '/plugin/0.2.0', sourceRoot: '/plugin/0.2.0', runtimeRoot: '/plugin/0.2.0', version: '0.2.0', startedAt: 1_700_000_000_000 };
const PROBED = { ...INFO, coreVersion: null, coreHash: null, apiVersion: null, configSchema: null, stateSchema: null }; // probe 回傳的 info 另含核心版本（舊版伺服器沒有＝null）

/** 依序回應的 GET mock：routes 的值可為函式（每次呼叫重新計算）。 */
const getMock = (routes) => async (port, p) => {
  const r = routes[p];
  if (r === undefined) return { status: 404, json: { error: '找不到 API' } };
  const v = typeof r === 'function' ? r() : r;
  if (v instanceof Error) throw v;
  return v;
};
const refused = () => Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
const devhubApi = (info = INFO) => ({ '/api/server': { status: 200, json: { devhub: true, ...info } }, '/api/state': { status: 200, json: { services: [], proxy: null } } });
const fakePlat = (o = {}) => ({ listenerPids: async () => [], processName: async () => 'node', pidAlive: () => true, samePath: (a, b) => a === b, signalProcess: () => true, ...o });

// ---------- server.json ----------
test('server.json：寫入後讀回一致，檔案 600；缺欄位、壞 JSON、不存在都視為沒有記錄；clear 可重複呼叫', () => {
  const file = path.join(dir(), 'server.json');
  assert.equal(readServerInfo(file), null);
  writeServerInfo(file, INFO);
  assert.deepEqual(readServerInfo(file), INFO);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, JSON.stringify({ pid: 'x', root: '/r', version: '1', startedAt: 1 }));
  assert.equal(readServerInfo(file), null);
  fs.writeFileSync(file, '{壞');
  assert.equal(readServerInfo(file), null);
  clearServerInfo(file); clearServerInfo(file);
  assert.equal(fs.existsSync(file), false);
});

test('serverPaths 跟著 DEVHUB_CONFIG 的目錄；managementPort 取自 DEVHUB_URL 且只接受本機', () => {
  const p = serverPaths({ DEVHUB_CONFIG: '/x/cfg/services.json' });
  assert.deepEqual([p.file, p.log], [path.join(path.resolve('/x/cfg'), 'server.json'), path.join(path.resolve('/x/cfg'), 'server.log')]);
  assert.equal(managementPort({}), 4999);
  assert.equal(managementPort({ DEVHUB_URL: 'http://localhost:5100' }), 5100);
  assert.throws(() => managementPort({ DEVHUB_URL: 'http://example.com:4999' }), ServerError);
});

// ---------- autoStart ----------
test('autoStart：預設關閉；withAutoStart 只改 server.autoStart、其餘欄位不動', () => {
  assert.equal(autoStartOf({}), false);
  assert.equal(autoStartOf({ server: { autoStart: 'yes' } }), false);
  assert.equal(autoStartOf({ server: { autoStart: true } }), true);
  const raw = { services: { a: { port: 1 } }, server: { other: 1 } };
  assert.deepEqual(withAutoStart(raw, true), { services: { a: { port: 1 } }, server: { other: 1, autoStart: true } });
  assert.deepEqual(withAutoStart({ server: 5 }, false), { server: { autoStart: false } });
  assert.deepEqual(raw.server, { other: 1 }); // 不改原物件
});

test('setAutoStart／readAutoStart：寫回設定檔、保留其他內容、權限 600；沒有設定檔時從範例建立；壞 JSON 不覆蓋', () => {
  const d = dir(), cfg = path.join(d, 'services.json');
  assert.equal(readAutoStart(cfg), false); // 檔案不存在：關閉，不丟例外
  setAutoStart(cfg, true, ROOT);
  assert.equal(readAutoStart(cfg), true);
  const example = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'services.example.json'), 'utf8'));
  assert.deepEqual(JSON.parse(fs.readFileSync(cfg, 'utf8')).services, example.services);
  if (process.platform !== 'win32') assert.equal(fs.statSync(cfg).mode & 0o777, 0o600);
  setAutoStart(cfg, false, ROOT);
  assert.equal(readAutoStart(cfg), false);
  assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).server.autoStart, false);
  fs.writeFileSync(cfg, '{壞');
  assert.throws(() => setAutoStart(cfg, true, ROOT), /不是有效的 JSON/);
  assert.equal(fs.readFileSync(cfg, 'utf8'), '{壞');
  assert.equal(readAutoStart(cfg), false);
});

// ---------- 偵測與單一實例 ----------
test('probe：沒人監聽、非 devhub、devhub、舊版 devhub（沒有 /api/server）', async () => {
  assert.deepEqual(await probe(1, getMock({ '/api/server': refused })), { kind: 'none' });
  assert.deepEqual(await probe(1, getMock({ '/api/server': { status: 200, json: { hello: 1 } }, '/api/state': { status: 200, json: { other: 1 } } })), { kind: 'other' });
  assert.deepEqual(await probe(1, getMock(devhubApi())), { kind: 'devhub', info: PROBED });
  assert.deepEqual(await probe(1, getMock({ '/api/state': { status: 200, json: { services: [] } } })), { kind: 'devhub', info: null });
});

const timedOut = () => Object.assign(new Error('逾時'), { code: 'ETIMEDOUT' });
const fast = { budgetMs: 60, retryMs: 5 };

test('probe：逾時或連線重設會重試，之後成功就是 devhub；一直失敗是 unknown（不是 other）', async () => {
  let n = 0;
  const flaky = getMock({ ...devhubApi(), '/api/server': () => (++n < 3 ? (n === 1 ? timedOut() : Object.assign(new Error('reset'), { code: 'ECONNRESET' })) : { status: 200, json: { devhub: true, ...INFO } }) });
  // 這裡要驗「重試後成功」：Windows 的 sleep(5) 實際約 15ms 以上，預算不能緊到重試次數看運氣
  assert.deepEqual(await probe(1, flaky, { budgetMs: 5000, retryMs: 5 }), { kind: 'devhub', info: PROBED });
  assert.equal(n, 3);
  assert.deepEqual(await probe(1, getMock({ '/api/server': timedOut }), fast), { kind: 'unknown' });
  assert.deepEqual(await probe(1, getMock({ '/api/server': { status: 404, json: {} }, '/api/state': timedOut }), fast), { kind: 'unknown' });
  // 明確回應不是 devhub：立即 other，不重試
  let calls = 0;
  const other = async () => { calls++; return { status: 200, json: { hello: 1 } }; };
  assert.deepEqual(await probe(1, other, { budgetMs: 3000, retryMs: 5 }), { kind: 'other' });
  assert.equal(calls, 2); // /api/server 與 /api/state 各一次
});

test('probe：總重試時間受 budgetMs 限制，且每次請求的逾時不超過剩餘時間', async () => {
  const seen = [];
  const t0 = Date.now();
  const r = await probe(1, async (port, p, to) => { seen.push(to); throw timedOut(); }, { budgetMs: 80, retryMs: 10 });
  assert.equal(r.kind, 'unknown');
  assert.ok(Date.now() - t0 < 1000);
  assert.ok(seen.length >= 2 && seen.every((t) => t <= 1000));
});

test('inspect：無法判定時，pid 與 server.json 相符 → 視為 devhub；不相符且命令列也不是 devhub → unknown，不是 occupied', async () => {
  const file = path.join(dir(), 'server.json');
  const get = getMock({ '/api/server': timedOut });
  const base = { port: 1, file, get, probeOpts: fast };
  writeServerInfo(file, INFO);
  let st = await inspect({ ...base, p: fakePlat({ listenerPids: async () => [INFO.pid] }) });
  assert.deepEqual([st.running, st.managed, st.unknown, st.pid, st.version], [true, true, undefined, INFO.pid, INFO.version]);
  st = await inspect({ ...base, p: fakePlat({ listenerPids: async () => [9], processName: async () => 'node', processCommand: async () => 'node /x/other.mjs' }) });
  assert.deepEqual([st.running, st.occupied, st.unknown, st.pid], [false, false, true, 9]);
  fs.rmSync(file);
  st = await inspect({ ...base, p: fakePlat({ listenerPids: async () => [] }) }); // 連 pid 都查不到
  assert.deepEqual([st.running, st.occupied, st.unknown], [false, false, true]);
});

test('inspect：無法判定時，命令列執行 runtime 或來源目錄下的 devhub.mjs → 視為 devhub；與 cwd 無關，路徑經 realpath 正規化也能比對', async () => {
  const file = path.join(dir(), 'server.json'); // 沒有 server.json
  const real = dir(), link = path.join(dir(), 'link');
  fs.symlinkSync(real, link);
  const get = getMock({ '/api/server': timedOut });
  const cwd = process.cwd();
  try {
    for (const where of [os.tmpdir(), '/']) {
      process.chdir(where);
      const mk = (cmd) => fakePlat({ listenerPids: async () => [5], processCommand: async () => cmd });
      // runtime 目錄（以 symlink 傳入，命令列是 realpath）
      let st = await inspect({ port: 1, file, get, probeOpts: fast, runtimeDir: link, p: mk(`node ${path.join(real, 'devhub.mjs')}`) });
      assert.deepEqual([st.running, st.managed, st.pid], [true, false, 5]);
      // 來源目錄（roots）
      st = await inspect({ port: 1, file, get, probeOpts: fast, roots: [link], p: mk(`node ${path.join(real, 'devhub.mjs')}`) });
      assert.equal(st.running, true);
      // 不是任何已知目錄下的 devhub.mjs
      st = await inspect({ port: 1, file, get, probeOpts: fast, runtimeDir: real, p: mk('node /elsewhere/devhub.mjs') });
      assert.deepEqual([st.running, st.unknown], [false, true]);
    }
  } finally { process.chdir(cwd); }
});

test('inspect：明確回應不是 devhub 才是 occupied；ECONNREFUSED 才是沒人監聽', async () => {
  const file = path.join(dir(), 'server.json');
  const p = fakePlat({ listenerPids: async () => [77], processName: async () => 'nginx' });
  let st = await inspect({ port: 1, file, p, get: getMock({ '/api/server': { status: 200, json: {} }, '/api/state': { status: 404, json: {} } }), probeOpts: fast });
  assert.deepEqual([st.occupied, st.unknown], [true, undefined]);
  st = await inspect({ port: 1, file, p, get: getMock({ '/api/server': refused }), probeOpts: fast });
  assert.deepEqual([st.running, st.occupied, st.unknown], [false, false, undefined]);
});

test('start／stop 遇到無法判定：丟 unknown（不是 busy），不啟動、不停止任何程序', async () => {
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  const p = fakePlat({ listenerPids: async () => [88], processName: async () => 'node', processCommand: async () => 'node /x.mjs', signalProcess: () => { throw new Error('不可送訊號'); } });
  const get = getMock({ '/api/server': timedOut });
  let spawned = 0;
  const isUnknown = (e) => e instanceof ServerError && e.kind === 'unknown' && /無法確認/.test(e.message) && !/被非 devhub/.test(e.message);
  await assert.rejects(startServer({ port: 1, paths, root: ROOT, p, get: (...a) => get(...a), spawnFn: () => { spawned++; } }), isUnknown);
  await assert.rejects(stopServer({ port: 1, paths, p, get }), isUnknown);
  assert.equal(spawned, 0);
});

test('inspect：由 server.json 的 pid 判斷是否為 server 指令啟動；舊版實例以 port 監聽者取得 pid、root／version 未知', async () => {
  const file = path.join(dir(), 'server.json');
  const p = fakePlat({ listenerPids: async () => [INFO.pid] });
  let st = await inspect({ port: 1, file, p, get: getMock(devhubApi()) });
  assert.deepEqual([st.running, st.managed, st.pid, st.root, st.version], [true, false, INFO.pid, INFO.root, INFO.version]); // 沒有記錄：非 server 指令啟動
  writeServerInfo(file, INFO);
  st = await inspect({ port: 1, file, p, get: getMock(devhubApi()) });
  assert.equal(st.managed, true);
  writeServerInfo(file, { ...INFO, pid: 1 }); // 記錄的 pid 與實際不同：不當成自己啟動的
  assert.equal((await inspect({ port: 1, file, p, get: getMock(devhubApi()) })).managed, false);
  fs.rmSync(file);
  st = await inspect({ port: 1, file, p, get: getMock({ '/api/state': { status: 200, json: { services: [] } } }) });
  assert.deepEqual([st.running, st.managed, st.pid, st.root, st.version], [true, false, INFO.pid, null, null]);
  st = await inspect({ port: 1, file, p: fakePlat({ listenerPids: async () => [77], processName: async () => 'python' }), get: getMock({ '/api/server': { status: 200, json: {} }, '/api/state': { status: 200, json: {} } }) });
  assert.deepEqual([st.running, st.occupied, st.pid, st.holder], [false, true, 77, 'python']);
});

test('單一實例：已在執行時 start 不再啟動程序，回報 already 與它的 root、version', async () => {
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  let spawned = 0;
  const r = await startServer({ port: 1, paths, root: ROOT, p: fakePlat({ listenerPids: async () => [INFO.pid] }), get: getMock(devhubApi()), spawnFn: () => { spawned++; } });
  assert.deepEqual([r.already, r.pid, r.root, r.version, spawned], [true, INFO.pid, INFO.root, INFO.version, 0]);
});

test('單一實例：port 被非 devhub 程序占用時明確報錯（busy），不啟動、不寫記錄', async () => {
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  let spawned = 0;
  const get = getMock({ '/api/server': { status: 200, json: {} }, '/api/state': { status: 404, json: {} } });
  await assert.rejects(startServer({ port: 4999, paths, root: ROOT, p: fakePlat({ listenerPids: async () => [88], processName: async () => 'nginx' }), get, spawnFn: () => { spawned++; } }), (e) => e instanceof ServerError && e.kind === 'busy' && /4999/.test(e.message) && /nginx/.test(e.message));
  assert.equal(spawned, 0);
  assert.equal(fs.existsSync(paths.file), false);
  await assert.rejects(stopServer({ port: 4999, paths, p: fakePlat({ listenerPids: async () => [88] }), get }), (e) => e.kind === 'busy'); // stop 也不碰非 devhub 的程序
});

// ---------- root／version 不一致提示 ----------
test('compareSemver：數字逐段比較、pre-release 小於正式版、忽略 build、非 semver 回傳 null', () => {
  const sign = (a, b) => Math.sign(compareSemver(a, b));
  assert.equal(sign('0.2.2', '0.2.1'), 1);
  assert.equal(sign('0.2.1', '0.2.1'), 0);
  assert.equal(sign('0.2.1', '0.10.0'), -1); // 不是字串比較
  assert.equal(sign('1.0.0', '0.99.99'), 1);
  assert.equal(sign('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(sign('1.0.0-beta.2', '1.0.0-beta.10'), -1);
  assert.equal(sign('1.0.0-alpha', '1.0.0-beta'), -1);
  assert.equal(sign('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(sign('1.0.0+230901', '1.0.0+999'), 0);
  assert.equal(compareSemver('unknown', '1.0.0'), null);
  assert.equal(compareSemver(undefined, '1.0.0'), null);
});

test('updateInfo：版本新／同／舊 × root 相同／不同 的 relation 與是否建議重啟', () => {
  const mk = (cliVer, runVer, cliRoot, runRoot, extra = {}) => updateInfo({ running: true, managed: true, root: runRoot, version: runVer, ...extra }, { root: cliRoot, version: cliVer }, fakePlat());
  assert.equal(mk('0.2.1', '0.2.1', '/a', '/a'), null); // 全同：沒有話說
  // CLI 較新：建議 restart（不論 root）
  for (const r of ['/a', '/b']) { const i = mk('0.2.2', '0.2.1', '/a', r); assert.equal(i.relation, 'newer'); assert.equal(i.restart, true); assert.match(i.message, /devhub server restart/); }
  // 版本相同、root 不同：只有資訊，不建議重啟（clone 與 plugin 並存）
  const same = mk('0.2.1', '0.2.1', '/clone', '/plugin');
  assert.equal(same.relation, 'same'); assert.equal(same.restart, false);
  assert.match(same.message, /\/plugin.*\/clone/); assert.doesNotMatch(same.message, /執行 devhub server restart/);
  // CLI 較舊：警告，不建議重啟（不論 root）
  for (const r of ['/a', '/b']) { const i = mk('0.2.0', '0.2.1', '/a', r); assert.equal(i.relation, 'older'); assert.equal(i.restart, false); assert.match(i.message, /比執行中的舊，不要用它重啟/); }
  // 非 server 指令啟動的實例：較新時改提示先自行停止
  const un = mk('0.2.2', '0.2.1', '/a', '/b', { managed: false });
  assert.equal(un.restart, true); assert.match(un.message, /不是 devhub server 指令啟動/); assert.doesNotMatch(un.message, /執行 devhub server restart/);
  // 版本未知：unknown，root 不同只給資訊
  const unk = mk('0.2.1', undefined, '/a', '/b'); assert.equal(unk.relation, 'unknown'); assert.equal(unk.restart, false);
  assert.equal(updateInfo({ running: false }, { root: '/a', version: '1' }, fakePlat()), null);
  assert.equal(updateInfo({ running: true, managed: false, root: null, version: null }, { root: '/a', version: '1' }, fakePlat()), null); // 舊版實例：未知，不亂提示
});

test('updateHint：回傳 updateInfo 的訊息或 null', () => {
  const cli = { root: '/plugin/0.2.0', version: '0.2.0' };
  const run = { running: true, managed: true, root: '/plugin/0.2.0', version: '0.2.0' };
  assert.equal(updateHint(run, cli, fakePlat()), null);
  assert.equal(updateHint({ running: false }, cli, fakePlat()), null);
  assert.match(updateHint({ ...run, root: '/plugin/0.1.0', version: '0.1.0' }, cli, fakePlat()), /0\.1\.0.*\/plugin\/0\.1\.0.*0\.2\.0.*devhub server restart/);
  assert.match(updateHint({ ...run, version: '0.3.0' }, cli, fakePlat()), /比執行中的舊/);
});

test('proxyNotes：443／80 綁定失敗列出原因；代理停用或正常為空', () => {
  assert.deepEqual(proxyNotes(null), []);
  assert.deepEqual(proxyNotes({ enabled: false }), []);
  assert.deepEqual(proxyNotes({ enabled: true, httpsPort: 443, httpPort: 80, https: { listening: true }, http: { listening: false, error: '80 已被占用' } }), ['代理 http 80：80 已被占用']);
});

// ---------- start（mock spawn） ----------
const fakeChild = (pid) => Object.assign(new EventEmitter(), { pid, unref() {} });
const startEnv = () => { const d = dir(); const root = path.join(d, 'root'); fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true }); fs.writeFileSync(path.join(root, 'devhub.mjs'), ''); fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '9.9.9' })); return { root, paths: serverPaths({ DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json') }) }; };

test('start：detached 背景啟動、輸出進 server.log、傳 DEVHUB_PORT，就緒後寫 server.json；plugin 目錄（無 .git）的狀態目錄放設定目錄', async () => {
  const { root, paths } = startEnv();
  let up = false, args;
  const spawnFn = (cmd, a, o) => { args = { cmd, a, o }; up = true; return fakeChild(555); };
  const get = getMock({ '/api/server': () => (up ? { status: 200, json: { devhub: true, pid: 555, root, version: '9.9.9', startedAt: 123 } } : refused()), '/api/state': { status: 200, json: { proxy: { enabled: true, httpsPort: 443, httpPort: 80, https: { listening: false, error: '443 已被占用' }, http: { listening: true } } } } });
  const r = await startServer({ copy: false, port: 4888, paths, root, env: {}, p: fakePlat({ listenerPids: async () => (up ? [555] : []) }), get, spawnFn, pollMs: 5 });
  assert.deepEqual([args.cmd, args.a, args.o.detached, args.o.windowsHide, args.o.cwd], [process.execPath, [path.join(root, 'devhub.mjs')], true, true, root]);
  assert.equal(args.o.env.DEVHUB_PORT, '4888');
  assert.equal(args.o.env.DEVHUB_STATE_DIR, paths.state);
  assert.equal(typeof args.o.stdio[1], 'number'); // 輸出直接寫檔
  assert.deepEqual([r.already, r.pid, r.version, r.notes], [false, 555, '9.9.9', ['代理 https 443：443 已被占用']]); // 代理失敗只提示，仍算啟動成功
  assert.deepEqual(readServerInfo(paths.file), { pid: 555, root, sourceRoot: root, runtimeRoot: root, version: '9.9.9', startedAt: 123 });
  assert.match(fs.readFileSync(paths.log, 'utf8'), /devhub server start/);
  fs.mkdirSync(path.join(root, '.git')); // clone：維持預設狀態目錄
  up = false; fs.rmSync(paths.file);
  await startServer({ copy: false, port: 4888, paths, root, env: {}, p: fakePlat({ listenerPids: async () => (up ? [555] : []) }), get, spawnFn, pollMs: 5 });
  assert.equal(args.o.env.DEVHUB_STATE_DIR, undefined);
});

test('start：沒有 node_modules 先 npm ci --omit=dev；失敗就中止並說明原因，不啟動', async () => {
  const { root, paths } = startEnv();
  fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
  let spawned = 0, installed = null;
  const get = getMock({ '/api/server': refused });
  await assert.rejects(startServer({ copy: false, port: 1, paths, root, p: fakePlat(), get, spawnFn: () => { spawned++; }, install: async (r) => { installed = r; throw new Error('npm ERR! network'); } }), /npm ci --omit=dev 失敗.*npm ERR! network/);
  assert.deepEqual([installed, spawned], [root, 0]);
  // 預設安裝流程呼叫的指令
  const calls = [];
  const p = fakePlat({ run: async (c, a, o) => { calls.push([c, a, o.cwd]); fs.mkdirSync(path.join(root, 'node_modules')); } });
  let up = false;
  await startServer({ copy: false, port: 1, paths, root, p, get: getMock({ '/api/server': () => (up ? { status: 200, json: { devhub: true, ...INFO, pid: 9 } } : refused()), '/api/state': { status: 200, json: {} } }), spawnFn: () => { up = true; return fakeChild(9); }, pollMs: 5 });
  assert.deepEqual(calls, [['npm', ['ci', '--omit=dev'], root]]);
});

test('start：兩個同時啟動時輸的一方（pid 不是自己）回報 already，且不覆寫 server.json', async () => {
  const { root, paths } = startEnv();
  writeServerInfo(paths.file, { ...INFO, pid: 111 });
  let up = false;
  const get = getMock({ '/api/server': () => (up ? { status: 200, json: { devhub: true, ...INFO, pid: 111 } } : refused()), '/api/state': { status: 200, json: {} } });
  // 開頭看不到實例（模擬競態），spawn 之後贏家出現
  const r = await startServer({ copy: false, port: 1, paths, root, p: fakePlat(), get, spawnFn: () => { up = true; return fakeChild(222); }, pollMs: 5 });
  assert.deepEqual([r.already, r.pid], [true, 111]);
  assert.equal(readServerInfo(paths.file).pid, 111);
});

test('start：程序立刻結束或逾時時丟錯並附 log 尾端', async () => {
  const { root, paths } = startEnv();
  const get = getMock({ '/api/server': refused });
  fs.mkdirSync(paths.dir, { recursive: true });
  const dying = () => { const c = fakeChild(3); setTimeout(() => { fs.appendFileSync(paths.log, 'Error: listen EADDRINUSE\n'); c.emit('exit', 1, null); }, 10); return c; };
  await assert.rejects(startServer({ copy: false, port: 1, paths, root, p: fakePlat(), get, spawnFn: dying, pollMs: 5 }), /啟動後立即結束.*EADDRINUSE/s);
  await assert.rejects(startServer({ copy: false, port: 1, paths, root, p: fakePlat(), get, spawnFn: () => fakeChild(4), timeoutMs: 50, pollMs: 5 }), /秒內管理 API/);
  assert.equal(readServerInfo(paths.file), null);
});

// ---------- stop ----------
test('stop：只停 server.json 記錄且確認是 devhub 的程序；只送訊號給該 pid（不含程序樹）；沒有記錄的實例拒絕', async () => {
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  let alive = true; const sigs = [];
  const p = fakePlat({ listenerPids: async () => [INFO.pid], pidAlive: () => alive, signalProcess: (pid, sig) => { sigs.push([pid, sig]); alive = false; return true; }, signalGroup: () => { throw new Error('不可停止程序群組／樹'); } });
  const get = getMock({ '/api/server': () => (alive ? { status: 200, json: { devhub: true, ...INFO } } : refused()) });
  await assert.rejects(stopServer({ port: 1, paths, p, get, pollMs: 5 }), /不是由 devhub server 指令啟動/); // 沒有 server.json
  assert.deepEqual(sigs, []);
  writeServerInfo(paths.file, INFO);
  const r = await stopServer({ port: 1, paths, p, get, pollMs: 5 });
  assert.deepEqual([r.stopped, r.forced, sigs], [true, false, [[INFO.pid, 'TERM']]]);
  assert.equal(fs.existsSync(paths.file), false);
});

test('stop：優雅逾時後強制結束；沒有在執行時清掉過期記錄並回報 stopped:false', async () => {
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  writeServerInfo(paths.file, INFO);
  let alive = true; const sigs = [];
  const p = fakePlat({ listenerPids: async () => [INFO.pid], pidAlive: () => alive, signalProcess: (pid, sig) => { sigs.push(sig); if (sig === 'KILL') alive = false; return true; } });
  const get = getMock({ '/api/server': () => (alive ? { status: 200, json: { devhub: true, ...INFO } } : refused()) });
  const r = await stopServer({ port: 1, paths, p, get, graceMs: 30, pollMs: 5 });
  assert.deepEqual([r.forced, sigs], [true, ['TERM', 'KILL']]);
  writeServerInfo(paths.file, INFO);
  assert.deepEqual(await stopServer({ port: 1, paths, p: fakePlat(), get: getMock({ '/api/server': refused }) }), { stopped: false });
  assert.equal(fs.existsSync(paths.file), false);
});

test('平台層 signalProcess：POSIX 直接 kill 該 pid；Windows 的 taskkill 不加 /T（不連帶結束 devhub 啟動的服務）', () => {
  const kills = [], tk = [];
  const posix = createPlatform({ platform: 'darwin', kill: (t, s) => kills.push([t, s]) });
  posix.signalProcess(42, 'TERM'); posix.signalProcess(42, 'KILL');
  assert.deepEqual(kills, [[42, 'SIGTERM'], [42, 'SIGKILL']]);
  const win = createPlatform({ platform: 'win32', env: { APPDATA: 'C:\\a' }, home: 'C:\\u', user: 'u', warn: () => {}, execFileSync: (f, a) => { tk.push([f, a]); } });
  win.signalProcess(42, 'TERM'); win.signalProcess(42, 'KILL');
  assert.deepEqual(tk, [['taskkill', ['/PID', '42']], ['taskkill', ['/PID', '42', '/F']]]);
});

// ---------- SessionStart hook ----------
const hookDeps = ({ st, auto = false, up = false, throwAt } = {}) => ({
  managementPort: () => 4999, serverPaths: () => ({ file: 'f', config: 'c', log: '/cfg/server.log' }),
  inspect: async () => { if (throwAt === 'inspect') throw new Error('壞了'); return st; },
  updateHint: (s, cli) => (s.root !== cli.root ? '請 restart' : null), readVersion: () => '0.2.0',
  readAutoStart: () => { if (throwAt === 'auto') throw new Error('壞了'); return auto; },
  probe: async () => ({ kind: up() ? 'devhub' : 'none' }),
});
const spawnSpy = () => { const calls = []; return { calls, fn: (cmd, args, o) => { calls.push({ cmd, args, o }); return { unref() {}, on() {} }; } }; };

test('hook：devhub 執行中只提示；root 不同時附 restart 提示', async () => {
  const spy = spawnSpy();
  const out = await sessionHint({ root: '/plugin', load: async () => hookDeps({ st: { running: true, root: '/plugin' } }), spawnFn: spy.fn });
  assert.match(out, /devhub is running.*devhub skill/); assert.doesNotMatch(out, /restart/);
  assert.match(await sessionHint({ root: '/plugin', load: async () => hookDeps({ st: { running: true, root: '/old' } }), spawnFn: spy.fn }), /請 restart/);
  assert.equal(spy.calls.length, 0);
});

test('hook：autoStart 關閉時只提示（說明 /devhub:start、devhub server start 與如何開自動啟動），不啟動', async () => {
  const spy = spawnSpy();
  const out = await sessionHint({ load: async () => hookDeps({ st: { running: false, occupied: false }, auto: false }), spawnFn: spy.fn });
  for (const k of ['installed but not running', 'manages this machine', 'ask the user whether to start devhub', '/devhub:start', 'devhub server start', 'devhub server autostart on', 'Do not start devhub or your own dev server', 'do not pick another port']) assert.ok(out.includes(k), k);
  assert.equal(spy.calls.length, 0);
});

test('hook：autoStart 開啟且未執行時在背景啟動 server start（detached、不等待結束），就緒後提示已啟動；逾時則說明啟動中', async () => {
  const spy = spawnSpy();
  let ready = false;
  const load = async () => hookDeps({ st: { running: false, occupied: false }, auto: true, up: () => ready });
  setTimeout(() => { ready = true; }, 30);
  const out = await sessionHint({ root: '/plugin', load, spawnFn: spy.fn, waitMs: 2000, pollMs: 5 });
  assert.match(out, /started it per the autoStart setting/);
  assert.equal(spy.calls.length, 1);
  assert.deepEqual(spy.calls[0].args, [path.join('/plugin', 'bin', 'devhub.mjs'), 'server', 'start', '--json']);
  assert.deepEqual([spy.calls[0].o.detached, spy.calls[0].o.stdio], [true, 'ignore']);
  const slow = await sessionHint({ root: '/plugin', load: async () => hookDeps({ st: { running: false }, auto: true, up: () => false }), spawnFn: spawnSpy().fn, waitMs: 30, pollMs: 5 });
  assert.match(slow, /in the background.*server\.log/);
});

test('hook：任何失敗都只回傳提示、不丟例外（載入、偵測、讀設定、spawn 失敗）；port 被占用時回報', async () => {
  const bad = [
    sessionHint({ load: async () => { throw new Error('找不到模組'); } }),
    sessionHint({ load: async () => hookDeps({ throwAt: 'inspect' }) }),
    sessionHint({ load: async () => hookDeps({ st: { running: false }, throwAt: 'auto' }) }),
    sessionHint({ load: async () => hookDeps({ st: { running: false }, auto: true, up: () => false }), spawnFn: () => { throw new Error('spawn ENOENT'); }, waitMs: 10 }),
  ];
  for (const out of await Promise.all(bad)) { assert.equal(typeof out, 'string'); assert.match(out, /devhub status unknown/); }
  assert.match(await sessionHint({ load: async () => hookDeps({ st: { running: false, occupied: true } }) }), /non-devhub process/);
});

test('hook：以真實 node 執行，devhub 未執行且 autoStart 關閉時輸出提示、結束碼 0', async () => {
  const d = dir();
  const r = await new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'scripts/session-hint.mjs')], { env: { ...process.env, DEVHUB_URL: 'http://127.0.0.1:1', DEVHUB_CONFIG: path.join(d, 'services.json') } });
    let out = ''; c.stdout.on('data', (b) => { out += b; }); c.on('close', (code) => resolve({ code, out }));
  });
  assert.equal(r.code, 0);
  assert.match(r.out, /devhub is installed but not running.*\/devhub:start/s);
});

// ---------- 真實起停（暫存設定與替代 port） ----------
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const cli = (args, env) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(ROOT, 'bin/devhub.mjs'), ...args], { env: { ...process.env, ...env, DEVHUB_PROXY: 'off' } });
  let out = '', err = ''; c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { err += b; }); c.on('close', (code) => resolve({ code, out, err }));
});

test('整合：server start／status／restart／stop 與單一實例（暫存 DEVHUB_CONFIG、替代 port）', { timeout: 180_000 }, async (t) => {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) return t.skip('需要 npm ci');
  const d = dir(), port = await freePort();
  const env = { DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json'), DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_STATE_DIR: path.join(d, 'state') };
  const paths = serverPaths(env);
  t.after(async () => { const i = readServerInfo(paths.file); if (i) { try { process.kill(i.pid, 'SIGKILL'); } catch { /* 已結束 */ } } });
  // 啟動逾時：CI 的 Windows runner 在多個測試檔平行執行（CPU、Defender 掃描新複製的執行期複本）時，一次啟動正常約 10 秒、偶爾逾 30 秒，
  // 所以起停都放寬到 120 秒；失敗時把輸出與 server.log 尾端帶進訊息，才看得到伺服器卡在哪
  const T = ['--timeout', '120'];
  const why = (x) => `exit ${x.code}\nstdout: ${x.out}\nstderr: ${x.err}\nserver.log:\n${(() => { try { return fs.readFileSync(paths.log, 'utf8').slice(-2000); } catch { return '（無）'; } })()}`;
  let r = await cli(['server', 'status', '--json'], env);
  assert.equal(r.code, 4); assert.equal(JSON.parse(r.out).running, false);
  r = await cli(['server', 'start', '--json', ...T], env);
  assert.equal(r.code, 0, why(r)); const first = JSON.parse(r.out);
  assert.equal(first.already, false);
  assert.equal(readServerInfo(paths.file).pid, first.pid);
  r = await cli(['server', 'start', '--json', ...T], env); // 單一實例
  assert.equal(JSON.parse(r.out).already, true); assert.equal(JSON.parse(r.out).pid, first.pid);
  r = await cli(['server', 'status', '--json'], env);
  const st = JSON.parse(r.out);
  assert.deepEqual([r.code, st.running, st.managed, st.pid, st.sourceRoot, st.updateAvailable], [0, true, true, first.pid, ROOT, false]);
  assert.equal(path.dirname(st.runtimeRoot), paths.runtime); // 從設定目錄的複本執行，不綁來源目錄
  assert.equal(st.root, st.runtimeRoot);
  assert.equal((await cli(['server', 'autostart', 'on', '--json'], env)).code, 0);
  assert.equal(JSON.parse((await cli(['server', 'status', '--json'], env)).out).autoStart, true); // 伺服器與 CLI 讀到同一個設定
  r = await cli(['server', 'restart', '--json', ...T], env);
  assert.equal(r.code, 0, why(r)); const second = JSON.parse(r.out);
  assert.notEqual(second.pid, first.pid);
  assert.equal(JSON.parse((await cli(['server', 'status', '--json'], env)).out).pid, second.pid);
  r = await cli(['server', 'stop', '--json'], env);
  assert.deepEqual([r.code, JSON.parse(r.out).stopped], [0, true]);
  assert.equal((await cli(['server', 'status', '--json'], env)).code, 4);
  assert.equal(fs.existsSync(paths.file), false);
  // 非 devhub 程序占用管理 API port：start 報錯 exit 6
  const blocker = net.createServer((s) => s.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi')).listen(port, '127.0.0.1');
  await new Promise((res) => blocker.once('listening', res));
  try {
    r = await cli(['server', 'start'], env);
    assert.equal(r.code, 6); assert.match(r.err, new RegExp(`port ${port}`));
    assert.equal((await cli(['server', 'status'], env)).code, 6);
  } finally { blocker.close(); }
  await sleep(50);
});

// ---------- launchRestart（管理介面的立即重啟） ----------
test('launchRestart：POSIX 以 detached spawn 執行 <root>/bin/devhub.mjs server restart，環境帶 DEVHUB_URL，輸出附加到 server.log', async () => {
  const root = dir(); fs.mkdirSync(path.join(root, 'bin')); fs.writeFileSync(path.join(root, 'bin', 'devhub.mjs'), '');
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  let call;
  const r = await launchRestart({ root, paths, port: 4777, env: { A: '1' }, p: fakePlat({ isWin: false }), spawnFn: (cmd, a, o) => { call = { cmd, a, o }; return fakeChild(321); } });
  assert.deepEqual(r, { pid: 321, root, logOffset: 0 });
  assert.equal(call.cmd, process.execPath, '用絕對路徑的 node，不靠 PATH');
  assert.deepEqual(call.a, [path.join(root, 'bin', 'devhub.mjs'), 'server', 'restart']);
  assert.equal(call.o.detached, true);
  assert.equal(call.o.cwd, root);
  assert.deepEqual([call.o.env.A, call.o.env.DEVHUB_URL], ['1', 'http://127.0.0.1:4777']);
  assert.match(fs.readFileSync(paths.log, 'utf8'), /管理介面要求重啟/);
});

test('launchRestart：Windows 走 WMI 脫離啟動；WMI 失敗退回 detached spawn；找不到 bin/devhub.mjs 丟 ServerError', async () => {
  const root = dir(); fs.mkdirSync(path.join(root, 'bin')); fs.writeFileSync(path.join(root, 'bin', 'devhub.mjs'), '');
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  let wmi;
  const ok = await launchRestart({ root, paths, port: 1, env: { DEVHUB_X: 'y', SECRET_NOT_KEPT: 'z' }, p: fakePlat({ isWin: true, launchBreakaway: async (o) => { wmi = o; return { pid: 77 }; } }), spawnFn: () => { throw new Error('不該 spawn'); } });
  assert.equal(ok.pid, 77);
  assert.deepEqual(wmi.args.slice(1), ['server', 'restart']);
  assert.equal(wmi.env.DEVHUB_X, 'y');
  assert.equal(wmi.env.SECRET_NOT_KEPT, undefined);
  const fb = await launchRestart({ root, paths, port: 1, p: fakePlat({ isWin: true, launchBreakaway: async () => { throw new Error('WMI 壞了'); } }), spawnFn: () => fakeChild(88) });
  assert.equal(fb.pid, 88);
  assert.match(fs.readFileSync(paths.log, 'utf8'), /WMI 脫離啟動失敗.*WMI 壞了/);
  await assert.rejects(launchRestart({ root: dir(), paths, port: 1, p: fakePlat(), spawnFn: () => fakeChild(1) }), (e) => e instanceof ServerError && /找不到 CLI/.test(e.message));
});

test('launchRestart：Windows WMI 環境帶 server.envPassthrough；server.log 超過 1 MiB 先輪替', async () => {
  const root = dir(); fs.mkdirSync(path.join(root, 'bin')); fs.writeFileSync(path.join(root, 'bin', 'devhub.mjs'), '');
  const config = path.join(dir(), 'services.json');
  fs.writeFileSync(config, JSON.stringify({ server: { envPassthrough: ['MY_TOKEN'] }, services: {} }));
  const paths = serverPaths({ DEVHUB_CONFIG: config });
  fs.writeFileSync(paths.log, 'x'.repeat(1024 * 1024 + 1));
  let wmi;
  await launchRestart({ root, paths, port: 1, env: { MY_TOKEN: 'abc', OTHER: 'no' }, p: fakePlat({ isWin: true, launchBreakaway: async (o) => { wmi = o; return { pid: 5 }; } }) });
  assert.equal(wmi.env.MY_TOKEN, 'abc');
  assert.equal(wmi.env.OTHER, undefined);
  assert.ok(fs.existsSync(`${paths.log}.1`), '舊 log 已輪替');
  assert.ok(fs.statSync(paths.log).size < 1024, '新 log 只有重啟標記');
});

// ---------- 只裝 Claude App：PATH 上沒有 node／npm／devhub ----------
test('launchRestart：PATH 沒有 node 時，用 process.execPath 與 bin/devhub.mjs 絕對路徑，並把 node 目錄補進 PATH（WMI 與 spawn 皆同）', async () => {
  const root = dir(); fs.mkdirSync(path.join(root, 'bin')); fs.writeFileSync(path.join(root, 'bin', 'devhub.mjs'), '');
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  const nodeDir = path.dirname(process.execPath);
  let wmi;
  await launchRestart({ root, paths, port: 1, env: { Path: 'C:\\Windows\\System32' }, p: fakePlat({ isWin: true, launchBreakaway: async (o) => { wmi = o; return { pid: 9 }; } }) });
  assert.equal(wmi.node, process.execPath);
  assert.equal(wmi.args[0], path.join(root, 'bin', 'devhub.mjs'));
  assert.ok(path.isAbsolute(wmi.node) && path.isAbsolute(wmi.args[0]));
  assert.ok(wmi.env.Path.split(path.delimiter).includes(nodeDir), 'node 目錄在 PATH 內');
  assert.equal(Object.keys(wmi.env).filter((k) => k.toLowerCase() === 'path').length, 1, 'PATH 鍵不分大小寫、不重複');
  let call;
  await launchRestart({ root, paths, port: 1, env: { PATH: '/nonexistent' }, p: fakePlat({ isWin: false }), spawnFn: (c, a, o) => { call = { c, o }; return fakeChild(1); } });
  assert.ok(call.o.env.PATH.startsWith(nodeDir + path.delimiter), 'PATH 鍵在 POSIX 區分大小寫，沿用傳入的 PATH');
});

test('withNodeOnPath：已在 PATH 內不重複加；沒有 PATH 時建立', () => {
  const d = path.dirname(process.execPath);
  assert.equal(withNodeOnPath({ PATH: `${d}${path.delimiter}x` }).PATH, `${d}${path.delimiter}x`);
  assert.equal(withNodeOnPath({}).PATH, d);
});

test('bundledNpmCli：找 node 旁的 npm-cli.js，沒有回傳 null', () => {
  const base = dir(), exe = path.join(base, 'node.exe');
  assert.equal(bundledNpmCli(exe), null);
  const cli = path.join(base, 'node_modules', 'npm', 'bin', 'npm-cli.js');
  fs.mkdirSync(path.dirname(cli), { recursive: true }); fs.writeFileSync(cli, '');
  assert.equal(bundledNpmCli(exe), cli);
});

test('startServer：沒有 node_modules 且 PATH 找不到 npm 時，npm 以補了 node 目錄的 PATH 執行；失敗以 ServerError 說明原因', async () => {
  const root = dir(); fs.writeFileSync(path.join(root, 'devhub.mjs'), '');
  const paths = serverPaths({ DEVHUB_CONFIG: path.join(dir(), 'services.json') });
  const get = async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); };
  const notFound = Object.assign(new Error('找不到 npm 指令'), { notFound: true });
  const calls = [];
  await assert.rejects(startServer({ port: 4999, paths, root, copy: false, get, p: fakePlat({ run: async (cmd, args, o) => { calls.push({ cmd, args, o }); throw notFound; } }) }), (e) => e instanceof ServerError && /npm/.test(e.message));
  assert.equal(calls[0].cmd, 'npm');
  const pk = Object.keys(calls[0].o.env).find((k) => k.toLowerCase() === 'path');
  assert.ok(calls[0].o.env[pk].split(path.delimiter).includes(path.dirname(process.execPath)));
});

test('restartFailureReason：取 offset 之後 log 的最後幾行，不含標記行；沒有輸出給通用訊息', () => {
  const f = path.join(dir(), 'server.log');
  fs.writeFileSync(f, '舊的內容\n');
  const off = fs.statSync(f).size;
  fs.appendFileSync(f, '--- 標記 ---\n找不到 npm\n建立執行期複本失敗，未啟動：x\n');
  assert.equal(restartFailureReason(f, off), '找不到 npm\n建立執行期複本失敗，未啟動：x');
  assert.match(restartFailureReason(path.join(dir(), 'none.log'), 0), /仍在執行/);
});

test('session hint：附上不依賴 PATH 的絕對路徑 CLI 寫法（node 絕對路徑＋root/bin/devhub.mjs）與 MCP 替代', async () => {
  const spy = spawnSpy();
  const cli = cliForm('/plugin', '/app/node');
  assert.equal(cli, `"/app/node" "${path.join('/plugin', 'bin', 'devhub.mjs')}"`);
  const run = await sessionHint({ root: '/plugin', load: async () => hookDeps({ st: { running: true, root: '/plugin' } }), spawnFn: spy.fn });
  assert.ok(run.includes(cliForm('/plugin')) && /PATH/.test(run) && /MCP/.test(run));
  const off = await sessionHint({ root: '/plugin', load: async () => hookDeps({ st: { running: false, occupied: false }, auto: false }), spawnFn: spy.fn });
  assert.ok(off.includes(cliForm('/plugin')) && /devhub_server start/.test(off));
});
