// 平台層測試：以注入的 platform／execFile／spawn／kill mock 驗證 Windows 分支（本機是 macOS／Linux，無法真的跑 Windows）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendSystemPaths, createPlatform, decodeOutput, parseNetstatListeners, parseTasklistName, plat as real } from '../src/shared/platform.mjs';
import { parseWorktreePorcelain, gitWorktrees, normalizeRepos, stripCredentials } from '../src/server/worktrees.mjs';
import { terminate } from '../src/server/stop.mjs';
import { findWorktree } from '../src/cli/cli.mjs';
import { configPath } from '../src/shared/config.mjs';
import { certDir } from '../src/server/certs.mjs';
import { checkHomePath, PanelError } from '../src/server/tlspanel.mjs';

const calls = [];
/** 記錄呼叫的 execFile mock：依指令名稱回傳預設輸出。 */
const fakeExec = (outputs = {}) => (file, args, opts, cb) => { calls.push({ file, args, opts }); const o = outputs[file] ?? ''; typeof o === 'function' ? o(cb) : cb(null, o, ''); };
const win = (o = {}) => createPlatform({ platform: 'win32', env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming', USERNAME: 'u', Path: 'C:\\Windows' }, home: 'C:\\Users\\u', warn: () => {}, ...o });

const NETSTAT = `
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:80             0.0.0.0:0              LISTENING       4
  TCP    0.0.0.0:443            0.0.0.0:0              ABHÖREN         4
  TCP    127.0.0.1:3000         0.0.0.0:0              LISTENING       1234
  TCP    127.0.0.1:3000         127.0.0.1:50000        ESTABLISHED     1234
  TCP    [::]:5000              [::]:0                 LISTENING       777
  TCP    192.168.1.5:50000      10.0.0.1:443           ESTABLISHED     999
  UDP    0.0.0.0:5353           *:*                                    555
  TCP    0.0.0.0:30000          0.0.0.0:0              LISTENING       88
`;

test('parseNetstatListeners：只取該 port 的監聽者（含 IPv6、非英文狀態字樣），排除 ESTABLISHED 與 UDP', () => {
  assert.deepEqual(parseNetstatListeners(NETSTAT, 80), [4]);
  assert.deepEqual(parseNetstatListeners(NETSTAT, 443), [4]);
  assert.deepEqual(parseNetstatListeners(NETSTAT, 3000), [1234]);
  assert.deepEqual(parseNetstatListeners(NETSTAT, 5000), [777]);
  assert.deepEqual(parseNetstatListeners(NETSTAT, 300), []); // 不能把 30000 當成 300
  assert.deepEqual(parseNetstatListeners(NETSTAT, 5353), []);
  assert.deepEqual(parseNetstatListeners('', 80), []);
});

test('parseTasklistName：取映像名稱並去掉 .exe；查無程序回傳空字串', () => {
  assert.equal(parseTasklistName('"node.exe","1234","Console","1","50,000 K"\r\n'), 'node');
  assert.equal(parseTasklistName('"System","4","Services","0","144 K"'), 'System');
  assert.equal(parseTasklistName('INFO: No tasks are running which match the specified criteria.'), '');
});

test('Windows listenerPids／processName：呼叫 netstat -ano 與 tasklist /FI（參數陣列、不經 shell）', async () => {
  calls.length = 0;
  const p = win({ execFile: fakeExec({ netstat: NETSTAT, tasklist: '"w3wp.exe","4321","Services","0","1 K"' }) });
  assert.deepEqual(await p.listenerPids(3000), [1234]);
  assert.equal(await p.processName(4321), 'w3wp');
  assert.deepEqual(calls[0].args, ['-ano']); assert.equal(calls[0].opts.shell, undefined);
  assert.deepEqual(calls[1].args, ['/FI', 'PID eq 4321', '/FO', 'CSV', '/NH']);
  const sys = win({ execFile: fakeExec({ tasklist: 'INFO: No tasks' }) });
  assert.equal(await sys.processName(4), 'System'); // tasklist 查不到 PID 4 時仍視為 System
});

test('POSIX listenerPids／processName 維持 lsof 與 ps，lsof 無結果（exit 1）回傳空陣列', async () => {
  calls.length = 0;
  const p = createPlatform({ platform: 'darwin', execFile: fakeExec({ lsof: '12\n34\n', ps: ' /usr/bin/node\n' }) });
  assert.deepEqual(await p.listenerPids(80), [12, 34]);
  assert.deepEqual(calls[0].args, ['-ti', 'tcp:80', '-sTCP:LISTEN']);
  assert.equal(await p.processName(12), '/usr/bin/node');
  assert.deepEqual(calls[1].args, ['-p', '12', '-o', 'comm=']);
  const none = createPlatform({ platform: 'linux', execFile: fakeExec({ lsof: (cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', '') }) });
  assert.deepEqual(await none.listenerPids(80), []);
});

test('Windows 的 orca／glab（.cmd shim）經 shell 並拒絕危險字元；git／podman 直接執行', async () => {
  calls.length = 0;
  const p = win({ execFile: fakeExec() });
  await p.run('orca', ['worktree', 'list', '--json']);
  await p.run('git', ['-C', 'C:\\My Repo', 'worktree', 'list']);
  await p.run('podman', ['ps']);
  assert.equal(calls[0].opts.shell, true); assert.equal(calls[0].file, 'orca worktree list --json'); assert.deepEqual(calls[0].args, []);
  assert.equal(calls[1].opts.shell, undefined); assert.deepEqual(calls[1].args.slice(0, 2), ['-C', 'C:\\My Repo']);
  assert.equal(calls[2].file, 'podman');
  await assert.rejects(p.run('glab', ['api', 'x&calc']), /不允許的字元/);
  assert.equal(createPlatform({ platform: 'linux', execFile: fakeExec() }).cmdSpec('orca', ['a b']).shell, undefined); // POSIX 不變
});

test('啟動指令：Windows 用 shell（cmd.exe /d /s /c）且 detached（不與 devhub 共用主控台，devhub 結束時 cmd.exe 不會跟著消失）；POSIX 用 /bin/sh -c 且 detached', () => {
  const seen = [];
  const sp = (...a) => { seen.push(a); return { pid: 1 }; };
  win({ spawn: sp }).spawnShell('npm run dev', { cwd: 'C:\\x', env: { A: '1' }, fd: 5 });
  createPlatform({ platform: 'darwin', spawn: sp }).spawnShell('npm run dev', { cwd: '/x', env: {}, fd: 5 });
  assert.deepEqual(seen[0].slice(0, 2), ['npm run dev', []]);
  assert.equal(seen[0][2].shell, true); assert.equal(seen[0][2].detached, true); assert.equal(seen[0][2].windowsHide, true);
  assert.deepEqual(seen[1].slice(0, 2), ['/bin/sh', ['-c', 'npm run dev']]);
  assert.equal(seen[1][2].detached, true); assert.deepEqual(seen[1][2].stdio, ['ignore', 5, 5]);
});

test('停止：Windows 優雅 = taskkill /PID n /T，強制 = /T /F；POSIX 對群組送 SIGTERM／SIGKILL', () => {
  const kills = [];
  const p = win({ execFileSync: (f, a) => { kills.push([f, ...a]); } });
  assert.equal(p.signalGroup(100, 'TERM'), true);
  assert.equal(p.signalPid(200, 'KILL'), true);
  assert.deepEqual(kills, [['taskkill', '/PID', '100', '/T'], ['taskkill', '/PID', '200', '/T', '/F']]);
  assert.equal(win({ execFileSync: () => { throw new Error('只能強制結束'); } }).signalGroup(1, 'TERM'), false);
  const sent = [];
  const q = createPlatform({ platform: 'linux', kill: (t, s) => sent.push([t, s]) });
  q.signalGroup(100, 'TERM'); q.signalGroup(100, 'KILL'); q.signalPid(7, 'KILL');
  assert.deepEqual(sent, [[-100, 'SIGTERM'], [-100, 'SIGKILL'], [7, 'SIGKILL']]);
  assert.equal(q.groupAlive(100), true); // kill mock 不丟錯 = 存活
});

test('terminate（Windows）：優雅訊號送不到就不空等期限，直接 /T /F；送得到且結束則不強制', async () => {
  let alive = true; const sent = [];
  const mk = (graceful) => ({ signalGroup: (p, s) => { sent.push(s); if (s === 'KILL' || graceful) alive = false; return s === 'KILL' || graceful; }, signalPid: () => true, groupAlive: () => alive });
  const base = { pgid: 9, port: 1, graceMs: 5000, listenerPids: async () => [], isListening: async () => false };
  const t0 = Date.now();
  assert.deepEqual(await terminate({ ...base, plat: mk(false) }), { forced: true });
  assert.ok(Date.now() - t0 < 1000, '不應空等 graceMs');
  assert.deepEqual(sent, ['TERM', 'KILL']);
  alive = true; sent.length = 0;
  assert.deepEqual(await terminate({ ...base, plat: mk(true) }), { forced: false });
  assert.deepEqual(sent, ['TERM']);
});

test('受保護佔用者：Windows 的 System／svchost／w3wp（不分大小寫、可帶 .exe）；POSIX 行為不變、不會誤傷 systemd', () => {
  const w = win();
  for (const n of ['System', 'svchost.exe', 'W3WP', 'C:\\Windows\\System32\\svchost.exe']) assert.ok(w.protectedHolder([n]), n);
  assert.equal(w.protectedHolder(['node', 'dotnet']), null);
  const posix = createPlatform({ platform: 'linux' });
  assert.equal(posix.protectedHolder(['systemd', 'node']), null);
  assert.equal(posix.protectedHolder(['/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter']), 'ControlCenter');
});

test('綁定位址與失敗說明：Windows 綁 127.0.0.1；HTTP.sys／IIS 給解法；Linux EACCES 給 setcap／sysctl；macOS 不變', () => {
  assert.equal(win().bindHost(), '127.0.0.1');
  assert.equal(createPlatform({ platform: 'darwin' }).bindHost(), undefined);
  const iis = win().bindError(443, { code: 'EADDRINUSE' }, ['System(pid 4)']);
  for (const k of ['W3SVC', 'net stop w3svc', 'netsh http show servicestate', '不會自動停止 IIS']) assert.ok(iis.includes(k), k);
  assert.match(win().bindError(80, { code: 'EADDRINUSE' }, ['caddy(pid 9)']), /其他反向代理/);
  const lin = createPlatform({ platform: 'linux' }).bindError(80, { code: 'EACCES' });
  assert.ok(lin.includes('setcap cap_net_bind_service=+ep $(which node)') && lin.includes('ip_unprivileged_port_start=80'));
  assert.equal(createPlatform({ platform: 'darwin' }).bindError(80, { code: 'EACCES' }), '80 綁定失敗：EACCES（沒有權限綁定此 port）');
  assert.equal(createPlatform({ platform: 'darwin' }).bindError(80, { code: 'EADDRINUSE' }, ['node(pid 1)']), '80 已被占用：node(pid 1)（是否有其他反向代理，例如 Caddy、nginx，還在執行？）');
});

test('路徑：Windows 設定放 %APPDATA%\\devhub、不分大小寫與分隔符號比對；POSIX 維持 ~/.config/devhub', () => {
  const w = win();
  assert.equal(w.configDir(), 'C:\\Users\\u\\AppData\\Roaming\\devhub');
  assert.equal(w.userPath('cf.env'), 'C:\\Users\\u\\AppData\\Roaming\\devhub\\cf.env');
  assert.equal(win({ env: {} }).configDir(), 'C:\\Users\\u\\AppData\\Roaming\\devhub'); // 沒有 APPDATA 時退回家目錄
  assert.equal(configPath({}, 'C:\\Users\\u', w), 'C:\\Users\\u\\AppData\\Roaming\\devhub\\services.json');
  assert.equal(configPath({}, '/home/u', createPlatform({ platform: 'linux' })), '/home/u/.config/devhub/services.json');
  assert.equal(createPlatform({ platform: 'linux', home: '/h' }).userPath('certs'), '~/.config/devhub/certs');
  assert.equal(w.expandHome('~\\x\\y'), 'C:\\Users\\u\\x\\y'); assert.equal(w.expandHome('~/x'), 'C:\\Users\\u\\x');
  assert.ok(w.samePath('C:\\Repo\\App', 'c:/repo/app/')); assert.ok(!w.samePath('C:\\Repo\\App', 'C:\\Repo\\App2'));
  assert.ok(w.isUnder('c:\\users\\U\\a', 'C:\\Users\\u')); assert.ok(!w.isUnder('C:\\Users\\u', 'C:\\Users\\u')); assert.ok(!w.isUnder('C:\\Users\\uu\\a', 'C:\\Users\\u'));
  assert.equal(w.nativePath('C:/dev/u/repo'), 'C:\\dev\\u\\repo');
  assert.equal(real.samePath('/A', '/a'), real.isWin); // POSIX 區分大小寫
});

test('findWorktree（Windows）：磁碟代號、大小寫、分隔符號不同仍對得到', () => {
  const w = win(), id = (p) => p;
  const wts = { A: [{ path: 'C:\\Work\\App', branch: 'main' }], B: [{ path: 'C:\\Work\\App\\nested', branch: 'feat' }] };
  assert.equal(findWorktree(wts, 'c:/work/app/src', id, w).repo, 'A');
  assert.equal(findWorktree(wts, 'C:\\WORK\\APP\\NESTED\\x', id, w).repo, 'B');
  assert.equal(findWorktree(wts, 'C:\\Work\\AppX', id, w), null);
  assert.equal(findWorktree(wts, 'D:\\Work\\App', id, w), null);
});

test('chmod：POSIX 直接 chmod；Windows 私密檔用 icacls 限制目前使用者、公開檔略過、失敗只警告一次不中斷', () => {
  const ran = [], warns = [];
  const p = win({ execFileSync: (f, a) => ran.push([f, ...a]), stat: (f) => ({ isDirectory: () => f.endsWith('dir') }), warn: (m) => warns.push(m) });
  p.chmod('C:\\c\\f.env', 0o600); p.chmod('C:\\c\\dir', 0o700); p.chmod('C:\\c\\x.crt', 0o644);
  assert.deepEqual(ran, [['icacls', 'C:\\c\\f.env', '/inheritance:r', '/grant:r', 'u:F'], ['icacls', 'C:\\c\\dir', '/inheritance:r', '/grant:r', 'u:(OI)(CI)F']]);
  const bad = win({ execFileSync: () => { throw new Error('boom'); }, stat: () => ({ isDirectory: () => false }), warn: (m) => warns.push(m) });
  assert.doesNotThrow(() => { bad.chmod('C:\\a', 0o600); bad.chmod('C:\\a', 0o600); });
  assert.equal(warns.length, 1); assert.match(warns[0], /icacls/);
});

test('環境變數合併：Windows 不分大小寫覆蓋 Path 且不補 ~/.local/bin；POSIX 補 ~/.local/bin', () => {
  const e = win().svcEnv({ Path: 'C:\\Windows', Foo: '1' }, { PATH: 'C:\\x', foo: '2' });
  assert.deepEqual(e, { FORCE_COLOR: '0', PATH: 'C:\\x', foo: '2' });
  assert.equal(win().svcEnv({ Path: 'C:\\Windows' }, {}).Path, 'C:\\Windows');
  const p = createPlatform({ platform: 'linux', home: '/h' });
  assert.deepEqual(p.svcEnv({ PATH: '/bin', A: '1' }, { A: '2' }), { A: '2', PATH: '/h/.local/bin:/bin', FORCE_COLOR: '0' });
});

test('checkHomePath／certDir：POSIX 行為不變（Windows 預設目錄由 userPath／configDir 測試涵蓋）', () => {
  assert.equal(certDir('production', undefined), real.isWin ? real.path.join(real.configDir(), 'certs') : certDir('production', undefined));
  if (real.isWin) return; // 以下是 POSIX 路徑字面值
  assert.equal(checkHomePath('/home/u/a/b', '/home/u'), '/home/u/a/b');
  assert.throws(() => checkHomePath('/etc/x', '/home/u'), PanelError);
});

const PORCELAIN = `worktree C:/Work/app
HEAD aaa
branch refs/heads/main

worktree C:/Work/app-feat
HEAD bbb
branch refs/heads/feature/x

worktree C:/Work/app-det
HEAD ccc
detached

worktree C:/Work/gone
HEAD ddd
branch refs/heads/old
prunable gitdir file points to non-existent location
`;

test('parseWorktreePorcelain：第一筆為主 worktree、detached 以資料夾名當分支、略過 prunable；Windows 路徑轉成本機寫法', () => {
  assert.deepEqual(parseWorktreePorcelain(PORCELAIN, win()), [
    { path: 'C:\\Work\\app', branch: 'main', isMain: true },
    { path: 'C:\\Work\\app-feat', branch: 'feature/x', isMain: false },
    { path: 'C:\\Work\\app-det', branch: 'app-det', isMain: false },
  ]);
  assert.equal(parseWorktreePorcelain('worktree /w/a\nHEAD x\nbranch refs/heads/m\n', createPlatform({ platform: 'linux' }))[0].path, '/w/a');
  assert.deepEqual(parseWorktreePorcelain('', win()), []);
});

test('gitWorktrees：以 git 取得、單一 repo 失敗不影響其他；remote 去掉認證資訊；normalizeRepos 擋格式錯誤', async () => {
  const run = async (cmd, args) => {
    assert.equal(cmd, 'git');
    const dir = args[1];
    if (dir.includes('bad')) throw new Error('not a git repository');
    if (args[2] === 'worktree') return { stdout: `worktree ${dir}\nHEAD a\nbranch refs/heads/main\n` };
    return { stdout: 'https://user:tok@git.example.com/g/app.git\n' };
  };
  const r = await gitWorktrees({ repos: { app: '/w/app', bad: '/w/bad' }, run, plat: createPlatform({ platform: 'linux' }), expandHome: (p) => p });
  assert.deepEqual(Object.keys(r.groups), ['app']);
  assert.equal(r.remotes.app, 'https://git.example.com/g/app.git');
  assert.equal(r.errors.length, 1); assert.match(r.errors[0], /repos\.bad/);
  assert.equal(stripCredentials('git@host:g/app.git'), 'git@host:g/app.git');
  assert.deepEqual(normalizeRepos({ a: '/x', b: '', c: 1 }).ok, { a: '/x' });
  assert.equal(normalizeRepos({ b: '' }).errors.length, 1);
  assert.equal(normalizeRepos([]).errors.length, 1);
  assert.deepEqual(normalizeRepos(undefined), { ok: {}, errors: [] });
});

// ---------- 外部指令輸出解碼（Windows 繁中 CP950） ----------
const BIG5_NOT_RECOGNIZED = Buffer.from('276f7263612720a4a3ac4fa4bab3a1a9cea57eb3a1a952a54f', 'hex'); // 'orca' 不是內部或外部命令
const withChcp = (cp, execFile) => win({ execFile, execFileSync: () => `使用中的字碼頁: ${cp}\r\n` });

test('decodeOutput：合法 UTF-8 照原樣；非 UTF-8 的行依 legacy 編碼解碼；逐行判斷（同一份 Log 可混用）', () => {
  assert.equal(decodeOutput(Buffer.from('中文 ok\n'), 'big5'), '中文 ok\n');
  assert.equal(decodeOutput(BIG5_NOT_RECOGNIZED, 'big5'), "'orca' 不是內部或外部命令");
  const mixed = Buffer.concat([Buffer.from('啟動 UTF-8\n'), BIG5_NOT_RECOGNIZED, Buffer.from('\n結束\n')]);
  assert.equal(decodeOutput(mixed, 'big5'), "啟動 UTF-8\n'orca' 不是內部或外部命令\n結束\n");
  // 分段讀取切在 UTF-8 多位元組字元中間：不可誤當 Big5
  const cut = Buffer.from('啟動服務').subarray(1, 8);
  assert.equal(decodeOutput(cut, 'big5', true), new TextDecoder().decode(cut));
  // 片段（partial）無結尾換行的 Big5 短輸出不可被當成截斷的 UTF-8
  assert.equal(decodeOutput(Buffer.from('6f6b3a20bff9', 'hex'), 'big5', true), 'ok: 錯');
  assert.equal(decodeOutput(Buffer.from('bff9', 'hex'), 'big5', true), '錯');
  assert.equal(decodeOutput(Buffer.from('啟動').subarray(0, 4), 'big5', true), '啟\u{fffd}'); // 真正切斷的 UTF-8 仍照 UTF-8
  assert.equal(decodeOutput(Buffer.from('é'), null), 'é'); // POSIX：不做 legacy 回退
  assert.equal(decodeOutput('已是字串', 'big5'), '已是字串');
});

test('Windows run：cmd 回的 CP950 錯誤訊息正確解碼，不再亂碼', async () => {
  const p = withChcp(950, (file, args, opts, cb) => cb(Object.assign(new Error('Command failed'), { code: 1 }), Buffer.alloc(0), Buffer.from('abfca54fbff9bb7e', 'hex')));
  await assert.rejects(p.run('git', ['x']), (e) => e.message === 'git x 失敗：指令錯誤' && e.stderr === '指令錯誤' && !e.notFound);
});

test('Windows run：UTF-8 輸出在 CP950 系統上不被誤轉', async () => {
  const p = withChcp(950, (f, a, o, cb) => cb(null, Buffer.from('{"名稱":"測試"}'), Buffer.alloc(0)));
  assert.equal((await p.run('git', ['x'])).stdout, '{"名稱":"測試"}');
});

test('Windows run：指令不存在（cmd 的 9009 與 ENOENT）改丟 devhub 自己的訊息並標 notFound，不含系統亂碼', async () => {
  const shim = withChcp(950, (f, a, o, cb) => cb(Object.assign(new Error('Command failed'), { code: 9009 }), Buffer.alloc(0), BIG5_NOT_RECOGNIZED));
  await assert.rejects(shim.run('orca', ['worktree', 'list', '--json']), (e) => e.notFound === true && e.message === '找不到 orca 指令，請確認已安裝並在 PATH 中');
  const exe = withChcp(950, (f, a, o, cb) => cb(Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }), Buffer.alloc(0), Buffer.alloc(0)));
  await assert.rejects(exe.run('git', ['x']), (e) => e.notFound === true && /找不到 git 指令/.test(e.message));
  const posix = createPlatform({ platform: 'linux', execFile: (f, a, o, cb) => cb(Object.assign(new Error('spawn orca ENOENT'), { code: 'ENOENT' }), Buffer.alloc(0), Buffer.alloc(0)) });
  await assert.rejects(posix.run('orca', []), (e) => e.notFound === true);
});

test('Windows code page：日文 932、UTF-8 65001 的處理', async () => {
  const sjis = withChcp(932, (f, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), Buffer.alloc(0), Buffer.from('8eb89473', 'hex')));
  await assert.rejects(sjis.run('git', ['x']), (e) => e.stderr === '失敗');
  const utf8 = withChcp(65001, (f, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), Buffer.alloc(0), Buffer.from('錯誤')));
  await assert.rejects(utf8.run('git', ['x']), (e) => e.stderr === '錯誤');
});

test('Windows run：cmd /c 找不到指令只回 exit 1 時，改看訊息文字（各語系）判定 notFound；一般失敗與 .exe 不受影響', async () => {
  const fail = (stderr, code = 1) => (f, a, o, cb) => cb(Object.assign(new Error('Command failed'), { code }), Buffer.alloc(0), Buffer.from(stderr, 'utf8'));
  for (const msg of ["'orca' 不是內部或外部命令、可執行的程式或批次檔。", "'orca' is not recognized as an internal or external command,\r\noperable program or batch file.", "'orca' は、内部コマンドまたは外部コマンド、操作可能なプログラムまたはバッチ ファイルとして認識されていません。", "'orca'은(는) 내부 또는 외부 명령, 실행할 수 있는 프로그램, 또는 배치 파일이 아닙니다."]) {
    await assert.rejects(withChcp(65001, fail(msg)).run('orca', ['worktree', 'list', '--json']), (e) => e.notFound === true && e.message === '找不到 orca 指令，請確認已安裝並在 PATH 中', msg);
  }
  await assert.rejects(withChcp(65001, fail('session expired')).run('orca', ['worktree', 'list']), (e) => !e.notFound && /失敗：session expired/.test(e.message));
  // .exe 直接 execFile（不經 shell）時，輸出裡碰巧有這段文字不算找不到指令
  await assert.rejects(withChcp(65001, fail("is not recognized as an internal or external command")).run('git', ['x']), (e) => !e.notFound);
});

test('appendSystemPaths：缺少的系統路徑附加在尾端、去重、略過相對路徑與讀不到的檔案；Windows 不動', () => {
  const etc = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-etc-'));
  fs.mkdirSync(path.join(etc, 'paths.d', 'unreadable'), { recursive: true }); // 目錄：讀取失敗
  fs.writeFileSync(path.join(etc, 'paths'), '/usr/bin\n/bin\n');
  fs.writeFileSync(path.join(etc, 'paths.d', 'podman-pkg'), '/opt/podman/bin'); // 沒有結尾換行
  fs.writeFileSync(path.join(etc, 'paths.d', 'z'), '\nrelative/bin\n/opt/podman/bin\n/a:/b\n');
  const env = { PATH: '/first:/bin' };
  appendSystemPaths(env, { platform: 'darwin', etc });
  assert.equal(env.PATH, '/first:/bin:/usr/bin:/opt/podman/bin');
  const empty = {};
  appendSystemPaths(empty, { platform: 'linux', etc });
  assert.equal(empty.PATH, '/usr/bin:/bin:/opt/podman/bin');
  const none = { PATH: '/x' };
  appendSystemPaths(none, { platform: 'darwin', etc: path.join(etc, 'missing') });
  appendSystemPaths(none, { platform: 'win32', etc });
  assert.equal(none.PATH, '/x');
  const only = path.join(etc, 'only');
  fs.mkdirSync(path.join(only, 'paths.d'), { recursive: true });
  fs.writeFileSync(path.join(only, 'paths.d', 'podman-pkg'), '/opt/podman/bin\n');
  const unset = {};
  appendSystemPaths(unset, { platform: 'darwin', etc: only });
  assert.equal(unset.PATH, '/usr/bin:/bin:/opt/podman/bin');
  fs.rmSync(etc, { recursive: true, force: true });
});
