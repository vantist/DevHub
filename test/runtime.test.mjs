// 執行期複本（runtime.mjs）、server start 的複本流程、status 的來源提示，以及 Windows 脫離 Job Object 的啟動參數（mock）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { prodModuleDirs, prepareRuntime, cleanupRuntimes, runtimeEntries, hashSource, runtimeHashOf, RUNTIME_NAME } from '../src/shared/runtime.mjs';
import { startServer, updateHint, serverPaths, readServerInfo, winLaunchEnv } from '../src/shared/serverctl.mjs';
import { createPlatform, plat } from '../src/shared/platform.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-runtime-')));
let n = 0;
const dir = () => { const d = path.join(tmp, `t${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };
const write = (root, rel, text = rel) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const listAll = (root, rel = '') => fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listAll(root, path.posix.join(rel, e.name)) : [path.posix.join(rel, e.name)])).sort();

/** 模擬 plugin／clone 根目錄：執行需要的檔案加上不該進複本的東西。 */
function source({ node = true, version = '1.2.3' } = {}) {
  const root = path.join(dir(), 'src');
  write(root, 'devhub.mjs', '// devhub.mjs');
  for (const f of ['src/shared/lib.mjs', 'src/shared/serverctl.mjs', 'src/ui/logdock.mjs']) write(root, f, `// ${f}`);
  for (const f of ['src/ui/index.html', 'src/ui/assets/icon.svg', 'src/ui/assets/apple-touch-icon.png', 'config/services.example.json', 'package-lock.json']) write(root, f);
  write(root, 'package.json', JSON.stringify({ name: 'devhub', version }));
  write(root, 'src/ui/tokens.css'); write(root, 'src/ui/sub/more.css');
  for (const f of ['test/a.test.mjs', 'docs/x.md', 'site/index.html', 'design-system/devhub/MASTER.md', '.git/HEAD', 'skills/devhub/SKILL.md', 'hooks/hooks.json', 'bin/devhub.mjs', 'README.md', '.devhub/state.json']) write(root, f);
  if (node) { write(root, 'node_modules/acme-client/index.js'); write(root, 'node_modules/.bin/x'); }
  return root;
}
const fakeInstall = (calls = []) => async (d) => { calls.push(d); write(d, 'node_modules/installed/index.js'); };

// ---------- 複本內容與排除清單 ----------
test('複本內容：devhub.mjs、src/、config/、package.json、node_modules；排除 test、docs、site、design-system、.git 等', async () => {
  const root = source(), runtimeDir = path.join(dir(), 'runtime');
  const r = await prepareRuntime({ root, runtimeDir, p: plat });
  assert.equal(path.dirname(r.runtimeRoot), runtimeDir);
  assert.match(path.basename(r.runtimeRoot), RUNTIME_NAME);
  assert.equal(path.basename(r.runtimeRoot), `1.2.3-${r.hash}`);
  assert.deepEqual(listAll(r.runtimeRoot), [
    'config/services.example.json', 'devhub.mjs', 'node_modules/.bin/x', 'node_modules/acme-client/index.js', 'package-lock.json', 'package.json',
    'src/shared/lib.mjs', 'src/shared/serverctl.mjs', 'src/ui/assets/apple-touch-icon.png', 'src/ui/assets/icon.svg', 'src/ui/index.html', 'src/ui/logdock.mjs', 'src/ui/sub/more.css', 'src/ui/tokens.css',
  ]);
  for (const ex of ['test', 'docs', 'site', 'design-system', '.git', 'skills', 'hooks', 'bin', '.devhub', 'README.md']) assert.equal(fs.existsSync(path.join(r.runtimeRoot, ex)), false, ex);
  assert.deepEqual(runtimeEntries(root).filter((e) => e.startsWith('test') || e.startsWith('docs') || e.startsWith('.git') || e.startsWith('node_modules')), []);
  assert.deepEqual(fs.readdirSync(runtimeDir), [path.basename(r.runtimeRoot)]); // 沒有 .tmp- 殘留
});

test('node_modules：來源沒有就在複本內安裝（不動來源）；安裝失敗不留下任何複本或暫存', async () => {
  const root = source({ node: false }), runtimeDir = path.join(dir(), 'runtime'), calls = [];
  const r = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.equal(calls.length, 1);
  assert.equal(path.dirname(calls[0]), runtimeDir); // 在 .tmp- 暫存複本內執行
  assert.match(path.basename(calls[0]), /^\.tmp-/);
  assert.ok(fs.existsSync(path.join(r.runtimeRoot, 'node_modules/installed/index.js')));
  assert.equal(fs.existsSync(path.join(root, 'node_modules')), false);
  const root2 = source({ node: false }), dir2 = path.join(dir(), 'runtime');
  await assert.rejects(prepareRuntime({ root: root2, runtimeDir: dir2, p: plat, install: async () => { throw new Error('npm ERR!'); } }), /npm ERR!/);
  assert.deepEqual(fs.readdirSync(dir2), []);
});

test('node_modules：有 package-lock.json 時只複製非 dev 套件（含 scope 與巢狀），lock 以外的開發工具不進複本', async () => {
  const root = source(), runtimeDir = path.join(dir(), 'runtime');
  write(root, 'package-lock.json', JSON.stringify({ packages: { '': {}, 'node_modules/acme-client': {}, 'node_modules/@s/p': {}, 'node_modules/acme-client/node_modules/inner': {}, 'node_modules/esbuild': { dev: true } } }));
  for (const f of ['node_modules/@s/p/i.js', 'node_modules/acme-client/node_modules/inner/i.js', 'node_modules/esbuild/i.js', 'node_modules/puppeteer/i.js']) write(root, f);
  assert.deepEqual(prodModuleDirs(root), ['@s/p', 'acme-client']);
  const r = await prepareRuntime({ root, runtimeDir, p: plat });
  assert.deepEqual(listAll(path.join(r.runtimeRoot, 'node_modules')), ['@s/p/i.js', 'acme-client/index.js', 'acme-client/node_modules/inner/i.js']);
  write(root, 'package-lock.json', 'not json'); // 讀不到清單：退回複製整個 node_modules
  assert.equal(prodModuleDirs(root), null);
});

// ---------- 雜湊沿用 ----------
test('雜湊：相同內容沿用既有複本（不重複複製、不重裝）；內容、版本或相依鎖定檔變動就換新複本', async () => {
  const root = source({ node: false }), runtimeDir = path.join(dir(), 'runtime'), calls = [];
  const a = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.equal(a.reused, false);
  fs.writeFileSync(path.join(a.runtimeRoot, 'marker'), 'x'); // 沿用時不會被覆寫
  const b = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.deepEqual([b.reused, b.runtimeRoot, calls.length, fs.existsSync(path.join(b.runtimeRoot, 'marker'))], [true, a.runtimeRoot, 1, true]);
  assert.equal(runtimeHashOf(a.runtimeRoot), a.hash);
  assert.equal(hashSource(root), a.hash);
  write(root, 'src/ui/tokens.css', 'changed');
  const c = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.notEqual(c.runtimeRoot, a.runtimeRoot);
  write(root, 'package-lock.json', 'new lock');
  const d2 = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.notEqual(d2.hash, c.hash);
  write(root, 'package.json', JSON.stringify({ version: '1.3.0' }));
  const e = await prepareRuntime({ root, runtimeDir, p: plat, install: fakeInstall(calls) });
  assert.match(path.basename(e.runtimeRoot), /^1\.3\.0-[0-9a-f]{8}$/);
  write(root, 'test/new.test.mjs', 'ignored'); // 不在複本內的檔案不影響雜湊
  assert.equal(hashSource(root), e.hash);
});

// ---------- 原子改名 ----------
test('原子改名：複製途中正式名稱不存在（只有 .tmp-）；完成後才出現且沒有殘留；同時建立同一份時兩邊都得到完整複本', async () => {
  const root = source({ node: false }), runtimeDir = path.join(dir(), 'runtime');
  const seen = [];
  const slowInstall = async (d) => { seen.push(fs.readdirSync(runtimeDir)); await new Promise((r) => setTimeout(r, 30)); write(d, 'node_modules/i/x.js'); };
  const [a, b] = await Promise.all([prepareRuntime({ root, runtimeDir, p: plat, install: slowInstall }), prepareRuntime({ root, runtimeDir, p: plat, install: slowInstall })]);
  assert.ok(seen.every((names) => names.every((nm) => nm.startsWith('.tmp-'))), JSON.stringify(seen)); // 半成品只在 .tmp- 裡
  assert.equal(a.runtimeRoot, b.runtimeRoot);
  assert.deepEqual(fs.readdirSync(runtimeDir), [path.basename(a.runtimeRoot)]);
  assert.ok(fs.existsSync(path.join(a.runtimeRoot, 'node_modules/i/x.js')));
  // 複製中途失敗（來源檔案消失）不會產生正式名稱
  const root2 = source(), dir2 = path.join(dir(), 'runtime');
  const orig = fs.copyFileSync;
  fs.copyFileSync = (s, d, ...r) => { if (String(s).endsWith('lib.mjs')) throw new Error('磁碟已滿'); return orig(s, d, ...r); };
  try { await assert.rejects(prepareRuntime({ root: root2, runtimeDir: dir2, p: plat }), /磁碟已滿/); } finally { fs.copyFileSync = orig; }
  assert.deepEqual(fs.readdirSync(dir2), []);
});

// ---------- 清理 ----------
test('清理：保留使用中與前一版，刪除更舊的；使用中的目錄即使最舊也不刪；只動符合命名的目錄；過期 .tmp- 才刪', () => {
  const runtimeDir = dir();
  const mk = (name, ageMin) => { const d = path.join(runtimeDir, name); fs.mkdirSync(d); const t = new Date(Date.now() - ageMin * 60_000); fs.utimesSync(d, t, t); return d; };
  const v1 = mk('0.1.0-aaaaaaaa', 500), v2 = mk('0.2.0-bbbbbbbb', 400), v3 = mk('0.2.1-cccccccc', 300), v4 = mk('0.2.2-dddddddd', 10);
  mk('notes', 900); mk('0.3.0-nothex', 900);
  mk('.tmp-old', 120); mk('.tmp-fresh', 1);
  const r = cleanupRuntimes({ runtimeDir, keep: [v4], p: plat });
  assert.deepEqual(r.kept.sort(), ['0.2.1-cccccccc', '0.2.2-dddddddd']); // 目前＋前一版
  assert.deepEqual(r.removed.sort(), ['.tmp-old', '0.1.0-aaaaaaaa', '0.2.0-bbbbbbbb']);
  assert.deepEqual(fs.readdirSync(runtimeDir).sort(), ['.tmp-fresh', '0.2.1-cccccccc', '0.2.2-dddddddd', '0.3.0-nothex', 'notes']);
  // 使用中的（執行中伺服器）是最舊的那份：不可刪，另外仍保留目前與前一版
  const w = dir(), mk2 = (name, ageMin) => { const d = path.join(w, name); fs.mkdirSync(d); const t = new Date(Date.now() - ageMin * 60_000); fs.utimesSync(d, t, t); return d; };
  const old = mk2('0.1.0-11111111', 9000); mk2('0.2.0-22222222', 300); mk2('0.2.1-33333333', 200); const cur = mk2('0.2.2-44444444', 1);
  const r2 = cleanupRuntimes({ runtimeDir: w, keep: [cur, old, null, undefined], p: plat });
  assert.deepEqual(fs.readdirSync(w).sort(), ['0.1.0-11111111', '0.2.1-33333333', '0.2.2-44444444']);
  assert.deepEqual(r2.removed, ['0.2.0-22222222']);
  assert.deepEqual(cleanupRuntimes({ runtimeDir: path.join(w, '不存在'), keep: [] }), { removed: [], kept: [], skipped: [] }); // 目錄不存在不丟錯
});

test('清理：Windows 的路徑比對不分大小寫（使用中的目錄用不同大小寫寫法也不會被刪）', () => {
  const win = createPlatform({ platform: 'win32', env: {}, home: 'C:\\u', warn: () => {} });
  assert.equal(win.samePath('C:\\Cfg\\Runtime\\0.1.0-aaaaaaaa', 'c:\\cfg\\runtime\\0.1.0-AAAAAAAA'.replace('AAAAAAAA', 'aaaaaaaa')), true);
});

// ---------- startServer 的複本流程 ----------
const fakeChild = (pid) => Object.assign(new EventEmitter(), { pid, unref() {} });
const refused = () => Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
const fakePlat = (o = {}) => ({ listenerPids: async () => [], processName: async () => 'node', pidAlive: () => true, samePath: (a, b) => a === b, signalProcess: () => true, longPath: (x) => x, ...o });
const mkGet = (isUp, info) => async (port, p) => {
  if (p === '/api/server') { if (!isUp()) throw refused(); return { status: 200, json: { devhub: true, ...info() } }; }
  return { status: 200, json: { services: [], proxy: null } };
};

test('start：先建立複本再從複本啟動，傳 DEVHUB_SOURCE_ROOT 與狀態目錄，server.json 記錄 sourceRoot／runtimeRoot，並清理舊複本', async () => {
  const root = source(), d = dir(), paths = serverPaths({ DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json') });
  let up = false, spawned, runtimeRoot, cleaned;
  const spawnFn = (cmd, args, o) => { spawned = { cmd, args, o }; up = true; runtimeRoot = path.dirname(args[0]); return fakeChild(777); };
  const get = mkGet(() => up, () => ({ pid: 777, root: runtimeRoot, sourceRoot: root, runtimeRoot, version: '1.2.3', startedAt: Date.now() }));
  const r = await startServer({ port: 4888, paths, root, env: {}, p: fakePlat({ listenerPids: async () => (up ? [777] : []) }), get, spawnFn, pollMs: 5, cleanup: (o) => { cleaned = o; return {}; } });
  assert.equal(path.dirname(path.dirname(spawned.args[0])), paths.runtime);
  assert.equal(path.basename(spawned.args[0]), 'devhub.mjs');
  assert.equal(spawned.o.cwd, runtimeRoot);
  assert.deepEqual([spawned.o.env.DEVHUB_SOURCE_ROOT, spawned.o.env.DEVHUB_PORT], [root, '4888']);
  assert.equal(spawned.o.env.DEVHUB_STATE_DIR, path.join(root, '.devhub')); // 來源是 clone（有 .git）：狀態維持在 clone 內，不放進會被清理的複本
  assert.deepEqual([r.already, r.sourceRoot, r.runtimeRoot], [false, root, runtimeRoot]);
  assert.deepEqual(readServerInfo(paths.file), { pid: 777, root: runtimeRoot, sourceRoot: root, runtimeRoot, version: '1.2.3', startedAt: readServerInfo(paths.file).startedAt });
  assert.equal(cleaned.runtimeDir, paths.runtime);
  assert.ok(cleaned.keep.includes(runtimeRoot)); // 使用中的複本一定在保留清單
  assert.match(fs.readFileSync(paths.log, 'utf8'), /複本/);
  // 沒有 .git 的 plugin 目錄：狀態放設定目錄
  fs.rmSync(path.join(root, '.git'), { recursive: true });
  up = false; fs.rmSync(paths.file);
  await startServer({ port: 4888, paths, root, env: {}, p: fakePlat({ listenerPids: async () => (up ? [777] : []) }), get, spawnFn, pollMs: 5, cleanup: () => ({}) });
  assert.equal(spawned.o.env.DEVHUB_STATE_DIR, paths.state);
});

test('start：複本建立失敗（例如 npm ci 失敗）就中止、不啟動；--no-copy（copy:false）直接從來源目錄啟動、不建立複本', async () => {
  const root = source({ node: false }), d = dir(), paths = serverPaths({ DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json') });
  let spawned = 0;
  const get = mkGet(() => false, () => ({}));
  await assert.rejects(startServer({ port: 1, paths, root, env: {}, p: fakePlat(), get, spawnFn: () => { spawned++; }, install: async () => { throw new Error('npm ERR! network'); } }), /建立執行期複本失敗.*npm ERR! network/);
  assert.equal(spawned, 0);
  assert.equal(fs.existsSync(paths.runtime) ? fs.readdirSync(paths.runtime).length : 0, 0);
  const root2 = source(); let up = false, args;
  const get2 = mkGet(() => up, () => ({ pid: 5, root: root2, version: '1.2.3', startedAt: Date.now() }));
  await startServer({ port: 1, paths, root: root2, env: { DEVHUB_STATE_DIR: '/s' }, p: fakePlat({ listenerPids: async () => [5] }), get: get2, spawnFn: (c, a, o) => { args = { a, o }; up = true; return fakeChild(5); }, pollMs: 5, copy: false });
  assert.equal(args.a[0], path.join(root2, 'devhub.mjs'));
  assert.equal(fs.existsSync(paths.runtime) ? fs.readdirSync(paths.runtime).length : 0, 0);
});

// ---------- status 的 sourceRoot／runtimeRoot 提示 ----------
test('updateHint：以 sourceRoot 比對；來源版本比執行中新、來源內容變動、CLI 版本較新都提示 restart，並同時顯示來源與複本', () => {
  const src = source({ version: '1.2.3' }), rt = '/cfg/runtime/1.2.3-aaaaaaaa';
  const cli = { root: src, version: '1.2.3', hash: 'aaaaaaaa' };
  const run = { running: true, managed: true, root: rt, sourceRoot: src, runtimeRoot: rt, version: '1.2.3' };
  assert.equal(updateHint(run, cli, fakePlat()), null); // 複本路徑不同於 CLI 目錄不算差異
  const h1 = updateHint({ ...run, sourceRoot: '/plugin/1.2.0', version: '1.2.0' }, cli, fakePlat()); // CLI 換到新版目錄
  assert.match(h1, /來源 \/plugin\/1\.2\.0，執行複本 \/cfg\/runtime\/1\.2\.3-aaaaaaaa/); assert.match(h1, /devhub server restart/);
  assert.doesNotMatch(updateHint({ ...run, sourceRoot: '/plugin/1.2.3' }, cli, fakePlat()), /執行 devhub server restart/); // 同版本只換目錄：不建議重啟
  write(src, 'package.json', JSON.stringify({ version: '1.3.0' })); // 來源（clone／plugin 原地）已升版：舊 CLI 也看得到
  const h2 = updateHint(run, { root: src, version: '1.2.3' }, fakePlat());
  assert.match(h2, /來源已更新為 1\.3\.0/); assert.match(h2, /devhub server restart/);
  write(src, 'package.json', JSON.stringify({ version: '1.2.3' }));
  const h3 = updateHint(run, { ...cli, hash: 'bbbbbbbb' }, fakePlat()); // 同版本、內容變了
  assert.match(h3, /來源內容已變更/);
  assert.equal(updateHint({ ...run, runtimeRoot: src, root: src }, { ...cli, hash: 'bbbbbbbb' }, fakePlat()), null); // --no-copy／開發模式：沒有複本，不比雜湊
  assert.equal(updateHint({ running: true, managed: false, root: null, version: null }, cli, fakePlat()), null);
});

// ---------- Windows ----------
test('Windows 啟動：以 PowerShell 的 Invoke-CimMethod Win32_Process Create 建立程序（脫離 Job Object），命令列帶環境與 log 重導向', async () => {
  const calls = [];
  const win = createPlatform({
    platform: 'win32', env: { APPDATA: 'C:\\a' }, home: 'C:\\u', user: 'u', warn: () => {},
    execFile: (file, args, o, cb) => { calls.push({ file, args, o }); cb(null, '4321\r\n', ''); },
  });
  const r = await win.launchBreakaway({ node: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\cfg\\runtime\\0.2.1-abcd1234\\devhub.mjs'], cwd: 'C:\\cfg\\runtime\\0.2.1-abcd1234', env: { DEVHUB_PORT: '4999', PATH: 'C:\\Windows\\System32;C:\\Program Files (x86)\\x' }, logFile: 'C:\\cfg\\server.log' });
  assert.equal(r.pid, 4321);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'powershell');
  assert.deepEqual(calls[0].args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  const script = Buffer.from(calls[0].args[5], 'base64').toString('utf16le');
  assert.match(script, /Invoke-CimMethod -ClassName Win32_Process -MethodName Create/);
  assert.match(script, /CurrentDirectory = 'C:\\cfg\\runtime\\0\.2\.1-abcd1234'/);
  assert.match(script, /cmd\.exe \/d \/s \/c "set "DEVHUB_PORT=4999"&& set "PATH=C:\\Windows\\System32;C:\\Program Files \(x86\)\\x"&& "C:\\Program Files\\nodejs\\node\.exe" "C:\\cfg\\runtime\\0\.2\.1-abcd1234\\devhub\.mjs" >> "C:\\cfg\\server\.log" 2>&1"/);
  assert.doesNotMatch(script, /Start-Process|wmic/i);
  // cmd.exe 特殊字元（%、^ 等）不可能安全轉義：丟錯讓呼叫端退回 detached spawn；PowerShell 失敗也一樣丟錯
  await assert.rejects(win.launchBreakaway({ node: 'node.exe', args: ['a.mjs'], cwd: 'C:\\x', env: { DEVHUB_X: '50%' }, logFile: 'C:\\l' }), /不允許的字元/);
  const bad = createPlatform({ platform: 'win32', env: {}, home: 'C:\\u', warn: () => {}, execFile: (f, a, o, cb) => cb(Object.assign(new Error('x'), {}), '', 'Access denied') });
  await assert.rejects(bad.launchBreakaway({ node: 'node.exe', args: ['a.mjs'], cwd: 'C:\\x', env: {}, logFile: 'C:\\l' }), /Access denied/);
  const none = createPlatform({ platform: 'win32', env: {}, home: 'C:\\u', warn: () => {}, execFile: (f, a, o, cb) => cb(null, '', '') });
  await assert.rejects(none.launchBreakaway({ node: 'node.exe', args: ['a.mjs'], cwd: 'C:\\x', env: {}, logFile: 'C:\\l' }), /沒有回傳 pid/);
});

test('Windows 長路徑：超過 MAX_PATH 加 \\\\?\\ 前綴（UNC 為 \\\\?\\UNC\\），短路徑與 POSIX 原樣', () => {
  const win = createPlatform({ platform: 'win32', env: {}, home: 'C:\\u', warn: () => {} });
  assert.equal(win.longPath('C:\\a\\b'), 'C:\\a\\b');
  const long = `C:\\${'d'.repeat(250)}\\f`;
  assert.equal(win.longPath(long), `\\\\?\\${long}`);
  assert.equal(win.longPath(`\\\\srv\\share\\${'d'.repeat(250)}`), `\\\\?\\UNC\\srv\\share\\${'d'.repeat(250)}`);
  assert.equal(win.longPath(`\\\\?\\${long}`), `\\\\?\\${long}`);
  assert.equal(plat.isWin ? 1 : plat.longPath('/a/b'), plat.isWin ? 1 : '/a/b');
});

test('Windows start：用 WMI 啟動器時不呼叫 detached spawn，以啟動時間認定實例是自己的；啟動器失敗退回 detached spawn', async () => {
  const root = source(), d = dir(), paths = serverPaths({ DEVHUB_CONFIG: path.join(d, 'cfg', 'services.json') });
  let up = false, launched, spawned = 0, runtimeRoot;
  const launchBreakaway = async (o) => { launched = o; up = true; runtimeRoot = o.cwd; return { pid: 1 /* cmd.exe */ }; };
  const get = mkGet(() => up, () => ({ pid: 9001 /* node */, root: runtimeRoot, sourceRoot: root, runtimeRoot, version: '1.2.3', startedAt: Date.now() }));
  const p = fakePlat({ isWin: true, launchBreakaway, listenerPids: async () => [9001] });
  const r = await startServer({ port: 4888, paths, root, env: { PATH: 'C:\\bin', SECRET_TOKEN: 'x', DEVHUB_URL: 'http://127.0.0.1:4888' }, p, get, spawnFn: () => { spawned++; return fakeChild(2); }, pollMs: 5, cleanup: () => ({}) });
  assert.equal(spawned, 0);
  assert.deepEqual([launched.node, launched.args, launched.logFile], [process.execPath, [path.join(runtimeRoot, 'devhub.mjs')], paths.log]);
  assert.equal(launched.env.DEVHUB_PORT, '4888'); assert.equal(launched.env.PATH, 'C:\\bin');
  assert.equal(launched.env.SECRET_TOKEN, undefined); // 只帶白名單與 DEVHUB_* 變數
  assert.deepEqual([r.already, r.pid], [false, 9001]);
  assert.equal(readServerInfo(paths.file).pid, 9001); // 記錄的是 node 的 pid，不是 cmd.exe
  // 退回
  up = false; fs.rmSync(paths.file);
  let sp;
  const p2 = fakePlat({ isWin: true, launchBreakaway: async () => { throw new Error('WMI 不可用'); }, listenerPids: async () => [5] });
  const get2 = mkGet(() => up, () => ({ pid: 5, root: runtimeRoot, version: '1.2.3', startedAt: Date.now() }));
  const r2 = await startServer({ port: 4888, paths, root, env: {}, p: p2, get: get2, spawnFn: (c, a, o) => { sp = o; up = true; return fakeChild(5); }, pollMs: 5, cleanup: () => ({}) });
  assert.deepEqual([r2.already, r2.pid, sp.detached, sp.windowsHide], [false, 5, true, true]);
  assert.match(fs.readFileSync(paths.log, 'utf8'), /WMI 脫離啟動失敗.*WMI 不可用/);
  assert.deepEqual(winLaunchEnv({ Path: 'C:\\x', Foo: 'y', DEVHUB_PORT: '1', EMPTY: '' }), { Path: 'C:\\x', DEVHUB_PORT: '1' });
});
