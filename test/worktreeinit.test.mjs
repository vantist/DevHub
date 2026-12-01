// worktree 初始化引擎：樣式驗證、git 忽略比對、安全複製、自動推敲、相依性 symlink／安裝切換。對真實 git 與暫存目錄跑（不 mock 檔案系統）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeWorktreeInit, normalizeWorktreeInitMap, parseIncludeFile, toPattern, isConfigLike, matchIgnored, copyFiles, suggestService, suggestRepo, normalizeServiceWorktreeInit, nearestDepDir, mergeInits, servicePattern, detectDep, syncDeps, depDirs, initWorktree, effectivePatterns } from '../src/server/worktreeinit.mjs';

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const git = async (args, cwd) => sh(cwd, ...args);
const w = (root, rel, text = 'x') => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
// symlink 在 Windows 要權限；本引擎的目錄連結用 junction，測試也比照
const canLink = (() => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wti-can-')); try { fs.symlinkSync(d, path.join(d, 'l'), process.platform === 'win32' ? 'junction' : 'dir'); return true; } catch { return false; } finally { fs.rmSync(d, { recursive: true, force: true }); } })();

/** 建立主 checkout（含被忽略的設定檔與 node_modules）與一個 git worktree。 */
function makeRepo({ lock = 'lock-A' } = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wti-')));
  const main = path.join(tmp, 'main'), wt = path.join(tmp, 'wt');
  fs.mkdirSync(main);
  sh(main, 'init', '-q', '-b', 'main');
  sh(main, 'config', 'user.email', 't@example.com'); sh(main, 'config', 'user.name', 't');
  w(main, '.gitignore', '.env*\nnode_modules/\ndist/\n*.local.json\nappsettings.*.json\nsecrets/\nbin/\n');
  w(main, 'package.json', '{"name":"a"}'); w(main, 'package-lock.json', lock);
  w(main, 'web/package.json', '{"name":"web"}'); w(main, 'web/package-lock.json', lock);
  w(main, 'src/app.js', '1');
  sh(main, 'add', '-A'); sh(main, 'commit', '-q', '-m', 'init');
  w(main, '.env', 'SECRET=top'); w(main, '.env.local', 'L=1'); w(main, 'web/.env', 'W=1'); w(main, 'web/appsettings.Development.json', '{}');
  w(main, 'config/db.local.json', '{}'); w(main, 'secrets/a.txt', 'a'); w(main, 'dist/out.js', 'o'); w(main, 'bin/tool', 't');
  w(main, 'node_modules/pkg/.env', 'dep'); w(main, 'node_modules/pkg/index.js', 'i'); w(main, 'web/node_modules/p/index.js', 'i');
  w(main, 'notignored.txt', 'u'); // 未追蹤也未忽略
  sh(main, 'worktree', 'add', '-q', '-b', 'feat', wt);
  return { tmp, main, wt, done: () => { fs.rmSync(tmp, { recursive: true, force: true }); } };
}

test('normalizeWorktreeInit：全部選填；驗證樣式與 deps', () => {
  assert.equal(normalizeWorktreeInit(undefined), null);
  assert.deepEqual(normalizeWorktreeInit({}), {});
  assert.deepEqual(normalizeWorktreeInit({ copy: ['.env*', ' .env*', '/a/b.json'], deps: [{ path: './web/', mode: 'install' }, { path: '' }] }), { copy: ['.env*', '/a/b.json'], deps: [{ path: 'web', mode: 'install' }, { path: '', mode: 'auto' }] });
  for (const bad of [{ copy: ['../x'] }, { copy: ['a/../b'] }, { copy: [''] }, { copy: ['#c'] }, { copy: 'x' }, { copy: ['C:\\x'] }, { copy: ['a\nb'] }, { deps: [{ path: '../x' }] }, { deps: [{ path: 'a', mode: 'fast' }] }, { deps: [{ path: 'a' }, { path: 'a/' }] }, { x: 1 }, { deps: [{ path: 'a', foo: 1 }] }, []]) assert.throws(() => normalizeWorktreeInit(bad), Error, JSON.stringify(bad));
  assert.throws(() => normalizeWorktreeInitMap({ r: { copy: ['..'] } }), /worktreeInit\.r\.copy\[0\]/);
  assert.deepEqual(normalizeWorktreeInitMap({ r: {} }), { r: {} });
});

test('parseIncludeFile／toPattern／isConfigLike', () => {
  assert.deepEqual(parseIncludeFile('# c\r\n.env\n\n  config/*.local  \n'), ['.env', 'config/*.local']);
  assert.equal(toPattern('web/.env'), '/web/.env');
  assert.equal(toPattern('a[1].json'), '/a\\[1\\].json');
  for (const f of ['.env', 'web/.env.production', 'appsettings.Development.json', 'a/b.local.json', 'x.local', 'local.settings.json', '.npmrc']) assert.ok(isConfigLike(f), f);
  for (const f of ['app.js', 'readme.md', 'localization.json', 'out.log', 'package.json']) assert.ok(!isConfigLike(f), f);
});

test('matchIgnored：只取「符合樣式且被 git 忽略」的檔案，排除追蹤中、未忽略與建置輸出（node_modules、bin、dist）', async () => {
  const r = makeRepo();
  try {
    const m = await matchIgnored(git, r.main, ['.env*', '*.local.json', 'secrets/*', 'notignored.txt', 'package.json', 'index.js', 'tool']);
    assert.deepEqual(m.files.sort(), ['.env', '.env.local', 'config/db.local.json', 'secrets/a.txt', 'web/.env'].sort());
    assert.deepEqual((await matchIgnored(git, r.main, [])).files, []);
  } finally { r.done(); }
});

test('matchIgnored：筆數上限與 truncated', async () => {
  const r = makeRepo();
  try { const m = await matchIgnored(git, r.main, ['.env*', '*.local.json'], { cap: 2 }); assert.equal(m.files.length, 2); assert.equal(m.truncated, true); } finally { r.done(); }
});

test('copyFiles：複製並保留權限；目的地已存在不覆蓋；來源 symlink、含 .. 、絕對路徑略過', async (t) => {
  const r = makeRepo();
  try {
    if (process.platform !== 'win32') fs.chmodSync(path.join(r.main, '.env'), 0o600);
    w(r.wt, '.env.local', 'mine'); // 目的地已存在
    const linkSrc = path.join(r.main, 'link.local.json');
    let hasLink = true; try { fs.symlinkSync(path.join(r.main, '.env'), linkSrc); } catch { hasLink = false; }
    const res = copyFiles({ srcRoot: r.main, dstRoot: r.wt, files: ['.env', '.env.local', 'web/.env', '../evil', '/etc/passwd', 'nope.txt', ...(hasLink ? ['link.local.json'] : [])] });
    assert.deepEqual(res.copied.sort(), ['.env', 'web/.env']);
    assert.equal(fs.readFileSync(path.join(r.wt, '.env.local'), 'utf8'), 'mine');
    assert.equal(fs.readFileSync(path.join(r.wt, '.env'), 'utf8'), 'SECRET=top');
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(r.wt, '.env')).mode & 0o777, 0o600);
    const reason = (p) => res.skipped.find((s) => s.path === p)?.reason;
    assert.match(reason('.env.local'), /已存在/); assert.match(reason('../evil'), /不安全/); assert.match(reason('/etc/passwd'), /不安全/); assert.match(reason('nope.txt'), /不存在/);
    if (hasLink) assert.match(reason('link.local.json'), /symlink/);
    assert.ok(!fs.existsSync(path.join(r.tmp, 'evil')));
    t.diagnostic(`略過：${res.skipped.length}`);
  } finally { r.done(); }
});

test('copyFiles：目的地沿途有指向 worktree 外的 symlink 時不寫出去；過大的檔案略過', { skip: !canLink && '需要建立目錄連結的權限' }, () => {
  const r = makeRepo();
  try {
    const outside = path.join(r.tmp, 'outside'); fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(r.wt, 'config'), process.platform === 'win32' ? 'junction' : 'dir');
    const res = copyFiles({ srcRoot: r.main, dstRoot: r.wt, files: ['config/db.local.json'] });
    assert.deepEqual(res.copied, []);
    assert.match(res.skipped[0].reason, /逃出/);
    assert.deepEqual(fs.readdirSync(outside), [], '外部目錄不可被寫入');
    w(r.main, 'big.local.json', 'x'.repeat(2048));
    assert.match(copyFiles({ srcRoot: r.main, dstRoot: r.wt, files: ['big.local.json'], maxBytes: 1024 }).skipped[0].reason, /超過/);
  } finally { r.done(); }
});

test('suggestService：只看服務 cwd 這一層與 envFile 宣告的檔案，不掃整個 repo；相依性由 cwd 往上找最近的 lockfile；不含內容', async () => {
  const r = makeRepo();
  try {
    w(r.main, 'web/config/x.local.json', '{}'); // 在 cwd 的子目錄，不算 cwd 這一層
    const web = await suggestService({ git, root: r.main, svc: { cwd: 'web' } });
    assert.deepEqual(web.copy.map((c) => c.path), ['web/.env', 'web/appsettings.Development.json']);
    assert.equal(web.copy[0].pattern, '/web/.env');
    assert.deepEqual([web.dep.path, web.dep.manager, web.dep.mode, web.dep.hasModules], ['web', 'npm', 'auto', true]);
    assert.deepEqual(web.proposal, { copy: ['.env', 'appsettings.Development.json'], deps: 'auto' }, '服務層建議是相對 cwd 的樣式');
    assert.deepEqual(web.copy.map((c) => c.svcPattern), ['.env', 'appsettings.Development.json']);
    // 根目錄服務：只看根這一層（不含 web/、config/）
    const root = await suggestService({ git, root: r.main, svc: { cwd: '.' } });
    assert.deepEqual(root.copy.map((c) => c.path), ['.env', '.env.local']);
    assert.deepEqual(root.proposal.copy, ['/.env', '/.env.local'], 'cwd 是根目錄：用 / 錨定');
    // envFile 指向別處的檔案也納入（標示來源）；不存在或沒被忽略的略過
    const withEnv = await suggestService({ git, root: r.main, svc: { cwd: 'web', envFile: ['config/db.local.json', 'nope/.env', 'src/app.js'] } });
    assert.deepEqual(withEnv.copy.map((c) => [c.path, c.from]), [['config/db.local.json', 'envFile'], ['web/.env', 'cwd'], ['web/appsettings.Development.json', 'cwd']]);
    assert.deepEqual(withEnv.proposal.copy, ['/config/db.local.json', '.env', 'appsettings.Development.json'], 'cwd 以外的 envFile 檔案用 / 開頭的根目錄樣式');
    // 沒有 lockfile 的子目錄 → 往上找到根目錄的 lockfile（monorepo）
    w(r.main, 'svc/readme.txt', 'x');
    const sub = await suggestService({ git, root: r.main, svc: { cwd: 'svc' } });
    assert.equal(sub.dep.path, ''); assert.equal(nearestDepDir(r.main, 'svc'), '');
    assert.equal(nearestDepDir(r.main, './web/'), 'web');
    assert.equal(nearestDepDir('', 'web'), null, 'root 為空字串不可掃伺服器自己的 cwd（測試在有 package.json 的 repo 根目錄執行）');
    assert.equal(nearestDepDir('', ''), null);
    assert.deepEqual(sub.copy, []); assert.deepEqual(sub.proposal, { deps: 'auto' });
    assert.ok(!JSON.stringify([web, root]).includes('top'), '只有路徑，不含內容');
  } finally { r.done(); }
});

test('suggestRepo：跨多個服務共用的放專案層，只屬於單一服務的放服務層（相對 cwd）；沒有服務就是空的', async () => {
  const r = makeRepo();
  try {
    const s = await suggestRepo({ git, root: r.main, services: [{ key: 'api', cwd: '.' }, { key: 'web', cwd: 'web' }, { key: 'web2', cwd: 'web' }] });
    assert.deepEqual(s.copy.map((c) => [c.path, c.services]), [['web/.env', ['web', 'web2']], ['web/appsettings.Development.json', ['web', 'web2']]]);
    assert.deepEqual(s.deps.map((d) => [d.path, d.services]), [['web', ['web', 'web2']]]);
    assert.deepEqual(s.proposal, { copy: ['/web/.env', '/web/appsettings.Development.json'], deps: [{ path: 'web', mode: 'auto' }] });
    assert.deepEqual(s.serviceProposals, { api: { copy: ['/.env', '/.env.local'], deps: 'auto' } }, '根目錄服務：cwd 就是根，用 / 錨定');
    assert.equal(s.services.length, 3); assert.equal(s.total, 4);
    const none = await suggestRepo({ git, root: r.main, services: [] });
    assert.deepEqual([none.copy, none.deps, none.total, none.proposal, none.serviceProposals], [[], [], 0, {}, {}]);
  } finally { r.done(); }
});

test('suggestRepo 回歸：單一服務在深層 cwd（.NET 專案）：設定檔寫進服務層（相對 cwd），專案層為空；相依性只有 cwd 本身，不含上層的 src', async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wti-deep-')));
  try {
    sh(tmp, 'init', '-q', '-b', 'main'); sh(tmp, 'config', 'user.email', 't@example.com'); sh(tmp, 'config', 'user.name', 't');
    w(tmp, '.gitignore', 'appsettings.*.json\n*.local.json\nbin/\nobj/\n.env*\n');
    w(tmp, 'src/backend/Demo.Api/Demo.Api.csproj'); w(tmp, 'src/backend/Demo.sln'); w(tmp, 'src/Directory.Build.props'); w(tmp, 'src/frontend/package.json', '{}'); w(tmp, 'src/frontend/package-lock.json');
    sh(tmp, 'add', '-A'); sh(tmp, 'commit', '-q', '-m', 'init');
    w(tmp, 'src/backend/Demo.Api/appsettings.Development.json', '{}'); w(tmp, 'src/backend/Demo.Api/bin/x.json', '{}');
    const s = await suggestRepo({ git, root: tmp, services: [{ key: 'demoApi', cwd: 'src/backend/Demo.Api' }] });
    assert.deepEqual(s.proposal, {}, '只屬於單一服務：專案層不放');
    assert.deepEqual(s.serviceProposals, { demoApi: { copy: ['appsettings.Development.json'], deps: 'auto' } });
    assert.deepEqual(s.deps, []); assert.deepEqual(s.services[0].dep.path, 'src/backend/Demo.Api');
    // cwd 之外的 envFile 檔案：不屬於任何單一服務的目錄，放專案層
    w(tmp, 'src/shared.local.json', '{}');
    const o = await suggestRepo({ git, root: tmp, services: [{ key: 'demoApi', cwd: 'src/backend/Demo.Api', envFile: ['src/shared.local.json'] }] });
    assert.deepEqual(o.proposal, { copy: ['/src/shared.local.json'] });
    assert.deepEqual(o.serviceProposals, { demoApi: { copy: ['appsettings.Development.json'], deps: 'auto' } });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('normalizeServiceWorktreeInit：copy 與 deps（none＝off）；全空回傳 null；驗證錯誤', () => {
  assert.equal(normalizeServiceWorktreeInit(undefined), null);
  assert.equal(normalizeServiceWorktreeInit({}), null);
  assert.equal(normalizeServiceWorktreeInit({ copy: [], deps: '' }), null);
  assert.deepEqual(normalizeServiceWorktreeInit({ copy: ['/web/.env', '/web/.env'], deps: 'none' }), { copy: ['/web/.env'], deps: 'off' });
  assert.deepEqual(normalizeServiceWorktreeInit({ deps: 'install' }), { deps: 'install' });
  for (const bad of [{ deps: 'fast' }, { deps: [] }, { copy: ['../x'] }, { copy: 'x' }, { x: 1 }, []]) assert.throws(() => normalizeServiceWorktreeInit(bad), Error, JSON.stringify(bad));
  assert.throws(() => normalizeServiceWorktreeInit({ copy: ['#c'] }, 'services.api.worktreeInit'), /services\.api\.worktreeInit\.copy\[0\]/);
});

test('mergeInits：沒有任何設定＝null；copy 聯集；服務的 deps 覆蓋它 cwd 所屬目錄那一列；只有服務層也啟用', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wti-m-'));
  try {
    w(tmp, 'package.json', '{}'); w(tmp, 'package-lock.json', 'a'); w(tmp, 'web/package.json', '{}'); w(tmp, 'web/package-lock.json', 'a');
    const opt = { root: tmp, serviceCwds: ['web', 'api'] };
    assert.equal(mergeInits(null, [], opt), null);
    assert.equal(mergeInits(null, [{ cwd: 'web', init: null }], opt), null);
    // 只有服務層：預設相依性目錄（根與各服務 cwd）為底，web 服務的策略覆蓋 web 那一列
    const only = mergeInits(null, [{ cwd: 'web', init: { copy: ['/web/.env'], deps: 'install' } }], opt);
    assert.deepEqual(only.copy, ['/web/.env']);
    assert.deepEqual(only.deps, [{ path: '', mode: 'auto' }, { path: 'web', mode: 'install' }, { path: 'api', mode: 'auto' }]);
    // 專案層有 deps：覆蓋同目錄、其餘保留（含 cmd）；沒有自己 lockfile 的服務（api）覆蓋到往上最近的目錄（根）
    const repoCfg = { copy: ['.env*'], deps: [{ path: '', mode: 'auto', cmd: 'x' }, { path: 'web', mode: 'auto' }] };
    const m = mergeInits(repoCfg, [{ cwd: 'web', init: { copy: ['.env*', '/web/a'], deps: 'off' } }, { cwd: 'api', init: { deps: 'install' } }], opt);
    assert.deepEqual(m.copy, ['.env*', '/web/**/.env*', '/web/a']);
    assert.deepEqual(m.deps, [{ path: '', mode: 'install', cmd: 'x' }, { path: 'web', mode: 'off' }]);
    assert.deepEqual(repoCfg.deps[1], { path: 'web', mode: 'auto' }, '不改傳入物件');
    // 服務層沒設 deps：專案層的 deps 原樣（沒設就維持 undefined＝自動偵測）
    assert.equal(mergeInits({ copy: ['a'] }, [{ cwd: 'web', init: { copy: ['b'] } }], opt).deps, undefined);
    assert.deepEqual(mergeInits({}, [], opt), {}, '專案層空設定＝啟用預設處理');
    assert.deepEqual(mergeInits({ deps: [{ path: '', mode: 'auto' }] }, [{ cwd: 'web', init: { deps: 'off' } }], { root: '', serviceCwds: ['web'] }).deps, [{ path: '', mode: 'auto' }, { path: 'web', mode: 'off' }], 'root 為空字串：不掃檔案系統，退回 cwd 本身');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('servicePattern：服務層樣式相對 cwd（gitignore 語意）；/ 開頭＝worktree 根目錄；! 保留；cwd 為根目錄不轉換', () => {
  const cases = [
    ['.env', 'src/api', '/src/api/**/.env'], ['appsettings.*.json', 'src/api', '/src/api/**/appsettings.*.json'], ['secrets/', 'web', '/web/**/secrets/'],
    ['config/*.local', 'web', '/web/config/*.local'], ['**/x.json', 'web', '/web/**/x.json'], ['/.env', 'web', '/.env'], ['/web/.env', 'web', '/web/.env'],
    ['!keep.local', 'web', '!/web/**/keep.local'], ['!config/a', 'web', '!/web/config/a'], ['.env', '', '.env'], ['.env', '.', '.env'], ['.env', './web/', '/web/**/.env'], ['a[1].json', 'w[x]', '/w\\[x\\]/**/a[1].json'],
  ];
  for (const [p, cwd, want] of cases) assert.equal(servicePattern(p, cwd), want, `${p} @ ${cwd}`);
});

test('initWorktree：服務層 copy 以服務 cwd 為基準，只複製該服務目錄底下的檔案；/ 開頭仍是 worktree 根目錄；不會逃出 worktree', async () => {
  const r = makeRepo();
  try {
    w(r.main, 'web/sub/.env.deep', 'd'); // cwd 底下更深一層
    const run = (init, cwd = 'web') => initWorktree({ cfg: null, wt: { path: r.wt }, main: r.main, store: {}, git, install: fakeInstall([]), serviceCwds: [cwd], fsx: fs, serviceInits: [{ cwd, init }] });
    assert.deepEqual((await run({ copy: ['.env', 'appsettings.*.json'], deps: 'off' })).copy.copied.sort(), ['web/.env', 'web/appsettings.Development.json']);
    assert.ok(!fs.existsSync(path.join(r.wt, '.env')), '沒有斜線的樣式只比對 cwd 底下，不含根目錄的 .env');
    fs.rmSync(path.join(r.wt, 'web'), { recursive: true, force: true });
    assert.deepEqual((await run({ copy: ['/.env'], deps: 'off' })).copy.copied, ['.env'], '/ 開頭＝worktree 根目錄');
    fs.rmSync(path.join(r.wt, '.env'));
    assert.deepEqual((await run({ copy: ['.env*'], deps: 'off' })).copy.copied.sort(), ['web/.env', 'web/sub/.env.deep']);
    fs.rmSync(path.join(r.wt, 'web'), { recursive: true, force: true });
    assert.deepEqual((await run({ copy: ['*.local.json'], deps: 'off' }, 'config')).copy.copied, ['config/db.local.json'], 'cwd 是 config：只複製它底下的檔案');
  } finally { r.done(); }
});

test('initWorktree：只有服務層設定也會初始化（複製服務的 copy、套用服務的 deps 策略）', async () => {
  const r = makeRepo();
  try {
    const calls = [], store = {};
    const out = await initWorktree({ cfg: null, wt: { path: r.wt }, main: r.main, store, git, install: fakeInstall(calls), serviceCwds: ['web'], fsx: fs,
      serviceInits: [{ cwd: 'web', init: { copy: ['/web/.env'], deps: 'off' } }] });
    assert.deepEqual(out.copy.copied, ['web/.env']);
    assert.ok(!fs.existsSync(path.join(r.wt, '.env')), '服務層沒列的檔案不複製');
    assert.deepEqual(out.deps.map((d) => [d.path, d.action]).sort(), [['', 'linked'], ['web', 'skipped']].sort());
  } finally { r.done(); }
});

test('detectDep：npm／pnpm／yarn 依 lockfile；沒有 package.json 的 lockfile 不算 node；dotnet、uv、go', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wti-d-'));
  try {
    assert.equal(detectDep(tmp, ''), null);
    w(tmp, 'package-lock.json', '{}'); assert.equal(detectDep(tmp, ''), null, '沒有 package.json');
    w(tmp, 'package.json', '{}'); assert.deepEqual([detectDep(tmp, '').manager, detectDep(tmp, '').install], ['npm', 'npm ci --prefer-offline']);
    fs.rmSync(path.join(tmp, 'package-lock.json')); w(tmp, 'pnpm-lock.yaml', ''); assert.equal(detectDep(tmp, '').install, 'pnpm install --frozen-lockfile');
    fs.rmSync(path.join(tmp, 'pnpm-lock.yaml')); w(tmp, 'yarn.lock', '# yarn lockfile v1'); assert.equal(detectDep(tmp, '').install, 'yarn install --frozen-lockfile');
    w(tmp, 'd/a.sln', ''); assert.equal(detectDep(tmp, 'd').manager, 'dotnet');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('depDirs：有設定用設定；沒設定時是根目錄加各服務 cwd（去重、略過不安全）', () => {
  assert.deepEqual(depDirs([{ path: 'a', mode: 'off' }], ['x']), [{ path: 'a', mode: 'off' }]);
  assert.deepEqual(depDirs(undefined, ['.', 'web/', 'web', '../x', undefined]), [{ path: '', mode: 'auto' }, { path: 'web', mode: 'auto' }]);
});

/** 假的安裝：把 node_modules 實際建在 cwd 下，並記錄當下 node_modules 是不是連結（必須不是）與主 checkout 的 node_modules 有沒有被動到。 */
function fakeInstall(calls, { fail = false, mainMod } = {}) {
  return async (cmd, cwd) => {
    const mod = path.join(cwd, 'node_modules');
    let isLink = false; try { isLink = fs.lstatSync(mod).isSymbolicLink(); } catch { /* 不存在 */ }
    calls.push({ cmd, cwd, isLink, mainBefore: mainMod ? fs.readdirSync(mainMod).sort().join() : null });
    if (fail) return 1;
    fs.mkdirSync(path.join(mod, 'installed'), { recursive: true });
    return 0;
  };
}

test('syncDeps（npm）：lockfile 相同 → symlink 到主 checkout，不安裝；不同 → 移除連結後實際安裝，主 checkout 的 node_modules 不被動到；切回相同 → 再改成連結', { skip: !canLink && '需要建立目錄連結的權限' }, async () => {
  const r = makeRepo();
  try {
    const mainMod = path.join(r.main, 'node_modules'), mod = path.join(r.wt, 'node_modules'), calls = [], records = {}, logs = [];
    const run = (dirs = [{ path: '', mode: 'auto' }], o = {}) => syncDeps({ main: r.main, wt: r.wt, dirs, records, install: fakeInstall(calls, { mainMod, ...o }), log: (l) => logs.push(l) });
    // 1. 相同 lockfile → 連結
    assert.deepEqual((await run()).map((x) => [x.action, x.manager]), [['linked', 'npm']]);
    assert.ok(fs.lstatSync(mod).isSymbolicLink()); assert.equal(fs.realpathSync(mod), fs.realpathSync(mainMod)); assert.equal(calls.length, 0);
    assert.equal((await run())[0].action, 'up-to-date', '再跑一次不重做');
    const mainFiles = fs.readdirSync(mainMod).sort().join();
    // 2. 切換分支：worktree 的 lockfile 變了
    w(r.wt, 'package-lock.json', 'lock-B');
    const r2 = await run();
    assert.equal(r2[0].action, 'installed');
    assert.equal(calls.length, 1); assert.equal(calls[0].cmd, 'npm ci --prefer-offline'); assert.equal(calls[0].isLink, false, '安裝時 node_modules 不能是連結');
    assert.equal(fs.lstatSync(mod).isSymbolicLink(), false);
    assert.equal(fs.readdirSync(mainMod).sort().join(), mainFiles, '主 checkout 的 node_modules 不可被改動');
    assert.ok(fs.existsSync(path.join(mod, 'installed')) && !fs.existsSync(path.join(mainMod, 'installed')));
    assert.equal((await run())[0].action, 'up-to-date', 'lockfile 沒變不重複安裝'); assert.equal(calls.length, 1);
    // 3. 切回相同 lockfile：本工具安裝的目錄改回連結
    w(r.wt, 'package-lock.json', 'lock-A');
    assert.equal((await run())[0].action, 'linked');
    assert.ok(fs.lstatSync(mod).isSymbolicLink()); assert.equal(calls.length, 1);
    assert.ok(logs.some((l) => l.includes('不同，移除 node_modules 連結後安裝')));
  } finally { r.done(); }
});

test('syncDeps：mode=install 一律實際安裝（不連結）；off 與沒有 lockfile 略過；使用者自己的 node_modules 不動；失敗回報 failed', async () => {
  const r = makeRepo();
  try {
    const calls = [], records = {};
    const run = (dirs, o) => syncDeps({ main: r.main, wt: r.wt, dirs, records, install: fakeInstall(calls, o) });
    assert.deepEqual((await run([{ path: '', mode: 'install' }, { path: 'web', mode: 'off' }, { path: 'nope', mode: 'auto' }])).map((x) => x.action), ['installed', 'skipped', 'skipped']);
    assert.equal(fs.lstatSync(path.join(r.wt, 'node_modules')).isSymbolicLink(), false);
    // 使用者自己裝的 node_modules（沒有本工具的紀錄）：lockfile 相同也不換成連結
    fs.mkdirSync(path.join(r.wt, 'web/node_modules/mine'), { recursive: true });
    const k = await run([{ path: 'web', mode: 'auto' }]);
    assert.equal(k[0].action, 'kept'); assert.ok(fs.existsSync(path.join(r.wt, 'web/node_modules/mine')));
    // 失敗
    fs.rmSync(path.join(r.wt, 'node_modules'), { recursive: true }); delete records['.'];
    const f = await run([{ path: '', mode: 'install' }], { fail: true });
    assert.equal(f[0].action, 'failed'); assert.match(f[0].detail, /exit 1/);
    assert.equal(records['.'], undefined, '失敗不記錄');
    // 自訂指令
    delete records['.']; calls.length = 0;
    await run([{ path: '', mode: 'install', cmd: 'echo custom' }]);
    assert.equal(calls[0].cmd, 'echo custom');
  } finally { r.done(); }
});

test('syncDeps：主 checkout 沒有 node_modules 或 lockfile 不同時不連結，直接安裝；其他生態系預設只提示，mode=install 才執行', async () => {
  const r = makeRepo();
  try {
    fs.rmSync(path.join(r.main, 'node_modules'), { recursive: true });
    const calls = [], logs = [], records = {};
    const dirs = [{ path: '', mode: 'auto' }];
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs, records, install: fakeInstall(calls), log: (l) => logs.push(l) }))[0].action, 'installed');
    w(r.wt, 'go/go.sum', 'x');
    const h = await syncDeps({ main: r.main, wt: r.wt, dirs: [{ path: 'go', mode: 'auto' }], records, install: fakeInstall(calls), log: (l) => logs.push(l) });
    assert.deepEqual([h[0].action, h[0].detail], ['hint', 'go mod download']); assert.equal(calls.length, 1);
    assert.ok(logs.some((l) => l.includes('建議在 go 執行 `go mod download`')));
    const n = logs.length;
    await syncDeps({ main: r.main, wt: r.wt, dirs: [{ path: 'go', mode: 'auto' }], records, install: fakeInstall(calls), log: (l) => logs.push(l) });
    assert.equal(logs.length, n, '同一份 lockfile 的提示只出現一次');
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs: [{ path: 'go', mode: 'install' }], records, install: fakeInstall(calls) }))[0].action, 'installed');
    assert.equal(calls.at(-1).cmd, 'go mod download');
  } finally { r.done(); }
});

test('initWorktree：主 checkout 與未設定的 repo 不處理；複製一次（樣式變了才重做，冪等）；.worktreeinclude 合併；列舉失敗只警告', async () => {
  const r = makeRepo();
  try {
    const store = {}, logs = [], calls = [];
    const base = { wt: { path: r.wt }, main: r.main, store, git, install: fakeInstall(calls), log: (l) => logs.push(l), fsx: fs };
    assert.equal((await initWorktree({ ...base, cfg: null })).skipped, '未設定 worktreeInit');
    assert.match((await initWorktree({ ...base, cfg: {}, wt: { path: r.main, isMain: true } })).skipped, /主 checkout/);
    const first = await initWorktree({ ...base, cfg: { copy: ['.env*'], deps: [{ path: '', mode: 'off' }] } });
    assert.deepEqual(first.copy.copied.sort(), ['.env', '.env.local', 'web/.env']);
    assert.ok(logs.every((l) => !l.includes('top')), 'Log 不含內容');
    assert.ok(logs.includes('[devhub] worktree 初始化：複製 .env'));
    logs.length = 0; fs.writeFileSync(path.join(r.wt, '.env'), 'edited');
    const second = await initWorktree({ ...base, cfg: { copy: ['.env*'], deps: [{ path: '', mode: 'off' }] } });
    assert.equal(second.copy, undefined, '樣式沒變不再複製'); assert.equal(fs.readFileSync(path.join(r.wt, '.env'), 'utf8'), 'edited');
    // 樣式變了（含 .worktreeinclude）才補複製，且仍不覆蓋
    w(r.main, '.worktreeinclude', '# 註解\n*.local.json\n');
    assert.deepEqual(effectivePatterns({ copy: ['.env*'] }, r.main), ['.env*', '*.local.json']);
    const third = await initWorktree({ ...base, cfg: { copy: ['.env*'], deps: [{ path: '', mode: 'off' }] } });
    assert.deepEqual(third.copy.copied, ['config/db.local.json']);
    assert.equal(fs.readFileSync(path.join(r.wt, '.env'), 'utf8'), 'edited');
    // force 重做複製，仍不覆蓋
    assert.deepEqual((await initWorktree({ ...base, force: true, cfg: { copy: ['.env*'], deps: [{ path: '', mode: 'off' }] } })).copy.copied, []);
    // 列舉失敗：警告、不丟錯、不留紀錄
    const bad = await initWorktree({ ...base, store: {}, git: async () => { throw new Error('not a git repo'); }, cfg: { copy: ['.env'], deps: [{ path: '', mode: 'off' }] } });
    assert.equal(bad.copy.error, 'not a git repo'); assert.ok(logs.some((l) => l.includes('警告') && l.includes('not a git repo')));
  } finally { r.done(); }
});

test('真的 npm（離線的 file: 相依）：lockfile 相同 → 連結；切換成不同 lockfile → 移除連結後 `npm ci --prefer-offline`，主 checkout 的 node_modules 原封不動', { skip: !canLink && '需要建立目錄連結的權限', timeout: 120_000 }, async () => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wti-npm-')));
  const main = path.join(tmp, 'main'), wt = path.join(tmp, 'wt');
  const npm = (cwd, args) => execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--no-audit', '--no-fund', '--loglevel=error', ...args], { cwd, encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    fs.mkdirSync(main);
    sh(main, 'init', '-q', '-b', 'main'); sh(main, 'config', 'user.email', 't@example.com'); sh(main, 'config', 'user.name', 't');
    w(main, '.gitignore', 'node_modules/\n');
    w(main, 'vendor/dep-a/package.json', '{"name":"dep-a","version":"1.0.0"}'); w(main, 'vendor/dep-b/package.json', '{"name":"dep-b","version":"1.0.0"}');
    w(main, 'package.json', JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { 'dep-a': 'file:./vendor/dep-a' } }));
    npm(main, ['install']);
    sh(main, 'add', '-A'); sh(main, 'commit', '-q', '-m', 'init');
    sh(main, 'worktree', 'add', '-q', '-b', 'feat', wt);
    const mainMod = path.join(main, 'node_modules'), mainBefore = fs.readdirSync(mainMod).sort().join();
    assert.ok(mainBefore.includes('dep-a'));
    const hiddenBefore = fs.readFileSync(path.join(mainMod, '.package-lock.json'), 'utf8');
    const logs = [], records = {};
    const install = (cmd, cwd) => new Promise((resolve) => { import('node:child_process').then(({ exec }) => exec(cmd, { cwd }, (e) => resolve(e ? (e.code ?? 1) : 0))); });
    const run = () => syncDeps({ main, wt, dirs: [{ path: '', mode: 'auto' }], records, install, log: (l) => logs.push(l) });
    assert.equal((await run())[0].action, 'linked');
    assert.equal(fs.realpathSync(path.join(wt, 'node_modules')), fs.realpathSync(mainMod));
    // 這個 worktree（分支）多了一個相依：lockfile 與主 checkout 不同
    const pkg = JSON.parse(fs.readFileSync(path.join(wt, 'package.json'), 'utf8')); pkg.dependencies['dep-b'] = 'file:./vendor/dep-b';
    fs.writeFileSync(path.join(wt, 'package.json'), JSON.stringify(pkg));
    fs.rmSync(path.join(wt, 'node_modules')); // 產生 lockfile 時不要經由連結碰到主 checkout
    npm(wt, ['install', '--package-lock-only']);
    fs.symlinkSync(mainMod, path.join(wt, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir'); // 模擬先前已連結的狀態
    const r = await run();
    assert.equal(r[0].action, 'installed', JSON.stringify(r) + logs.join('\n'));
    assert.equal(fs.lstatSync(path.join(wt, 'node_modules')).isSymbolicLink(), false);
    assert.deepEqual(fs.readdirSync(path.join(wt, 'node_modules')).filter((n) => n.startsWith('dep-')).sort(), ['dep-a', 'dep-b']);
    assert.equal(fs.readdirSync(mainMod).sort().join(), mainBefore, '主 checkout 的 node_modules 不被動到');
    assert.equal(fs.readFileSync(path.join(mainMod, '.package-lock.json'), 'utf8'), hiddenBefore);
    assert.equal((await run())[0].action, 'up-to-date');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('syncDeps：lockfile 只差換行（CRLF，例如 Windows autocrlf）視為相同', { skip: !canLink && '需要建立目錄連結的權限' }, async () => {
  const r = makeRepo();
  try {
fs.writeFileSync(path.join(r.main, 'package-lock.json'), 'a\nb\n'); fs.writeFileSync(path.join(r.wt, 'package-lock.json'), 'a\r\nb\r\n');
    const res = await syncDeps({ main: r.main, wt: r.wt, dirs: [{ path: '', mode: 'auto' }], records: {}, install: async () => { throw new Error('不該安裝'); } });
    assert.equal(res[0].action, 'linked');
  } finally { r.done(); }
});

test('syncDeps：安裝失敗時，目錄還在就讓紀錄失效（切回舊 lockfile 不會誤判 up-to-date）；目錄不在就刪紀錄', async () => {
  const r = makeRepo();
  try {
    const records = {}, dirs = [{ path: '', mode: 'install' }];
    const ok = (cmd, cwd) => fakeInstall([])(cmd, cwd);
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs, records, install: ok }))[0].action, 'installed');
    w(r.wt, 'package-lock.json', 'lock-B');
    const partial = async (cmd, cwd) => { fs.mkdirSync(path.join(cwd, 'node_modules/half'), { recursive: true }); return 1; };
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs, records, install: partial }))[0].action, 'failed');
    assert.equal(records['.'].lockHash, null);
    w(r.wt, 'package-lock.json', 'lock-A'); // 切回原本裝成功的 lockfile
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs, records, install: ok }))[0].action, 'installed', '要重新安裝，不是 up-to-date');
    fs.rmSync(path.join(r.wt, 'node_modules'), { recursive: true });
    w(r.wt, 'package-lock.json', 'lock-C');
    assert.equal((await syncDeps({ main: r.main, wt: r.wt, dirs, records, install: async () => 1 }))[0].action, 'failed');
    assert.equal(records['.'], undefined);
  } finally { r.done(); }
});

test('run：驗證（清單、非空、無換行、上限）；兩層都接受；空清單視為未設定；服務層只有 run 也算有設定', () => {
  assert.deepEqual(normalizeWorktreeInit({ run: [' echo a ', 'echo b'] }), { run: ['echo a', 'echo b'] });
  assert.deepEqual(normalizeWorktreeInit({ run: [] }), {});
  assert.deepEqual(normalizeServiceWorktreeInit({ run: ['echo a'] }), { run: ['echo a'] });
  assert.equal(normalizeServiceWorktreeInit({ run: [] }), null);
  for (const bad of ['echo a', [1], [''], ['  '], ['a\nb'], ['a\0b'], Array(21).fill('x'), ['x'.repeat(2001)]]) {
    assert.throws(() => normalizeWorktreeInit({ run: bad }), /worktreeInit\.run|必須是指令清單/, JSON.stringify(bad).slice(0, 30));
    assert.throws(() => normalizeServiceWorktreeInit({ run: bad }, 'services.a.worktreeInit'), /services\.a\.worktreeInit\.run|必須是指令清單/);
  }
});

test('mergeInits：run 專案層先（worktree 根目錄）、服務層後（服務 cwd，依傳入順序）；只有 run 也啟用', () => {
  const m = mergeInits({ run: ['p1', 'p2'] }, [{ key: 'api', cwd: 'src/api', init: { run: ['a1'] } }, { key: 'web', cwd: './web/', init: { run: ['w1'] } }, { key: 'x', cwd: 'x', init: null }], { root: '/nowhere' });
  assert.deepEqual(m.runs, [{ cmd: 'p1', cwd: '' }, { cmd: 'p2', cwd: '' }, { cmd: 'a1', cwd: 'src/api', service: 'api' }, { cmd: 'w1', cwd: 'web', service: 'web' }]);
  assert.equal(m.run, undefined);
  assert.equal(mergeInits({}, [], {}).runs, undefined);
  assert.equal(mergeInits(null, [{ key: 'a', cwd: '', init: { run: ['x'] } }], { root: '/nowhere' }).runs.length, 1);
});

test('initWorktree run：複製與相依性之後依序執行（專案層根目錄、服務層服務 cwd）；環境變數；成功後只跑一次，force 才重跑；Log 不含環境變數值', async () => {
  const r = makeRepo();
  try {
    const calls = [], store = {}, logs = [], order = [];
    const exec = async (cmd, cwd, env) => { calls.push({ cmd, cwd, env }); order.push(`run:${cmd}`); return 0; };
    const base = { cfg: { copy: ['.env'], deps: [{ path: '', mode: 'off' }], run: ['p1'] }, wt: { path: r.wt }, main: r.main, store, git, install: async () => 0, exec, repo: 'my-app', log: (l) => logs.push(l), fsx: fs,
      serviceCwds: ['web'], serviceInits: [{ key: 'web', cwd: 'web', init: { run: ['s1'] } }] };
    const first = await initWorktree(base);
    assert.deepEqual(first.run, { ran: 2, total: 2 });
    assert.deepEqual(calls.map((c) => [c.cmd, c.cwd]), [['p1', r.wt], ['s1', path.join(r.wt, 'web')]]);
    assert.ok(fs.existsSync(path.join(r.wt, '.env')), '複製在 run 之前完成');
    assert.deepEqual(calls[0].env, { DEVHUB_MAIN_CHECKOUT: r.main, DEVHUB_WORKTREE: r.wt, DEVHUB_REPO: 'my-app' });
    assert.deepEqual(calls[1].env, { DEVHUB_MAIN_CHECKOUT: r.main, DEVHUB_WORKTREE: r.wt, DEVHUB_REPO: 'my-app', DEVHUB_SERVICE: 'web', DEVHUB_SERVICE_CWD: path.join(r.wt, 'web') });
    assert.ok(logs.some((l) => l.includes('執行 run 1/2') && l.includes('p1')));
    assert.ok(logs.every((l) => !l.includes(r.main) || l.startsWith('[devhub] 目錄')), 'Log 不印環境變數的值（主 checkout 路徑）');
    assert.ok(store[r.wt].run.at);
    calls.length = 0;
    assert.equal((await initWorktree(base)).run, undefined, '已成功過就不再執行'); assert.equal(calls.length, 0);
    assert.equal((await initWorktree({ ...base, force: true })).run.ran, 2); assert.equal(calls.length, 2);
    // 主 checkout 不執行
    calls.length = 0;
    assert.match((await initWorktree({ ...base, wt: { path: r.main, isMain: true } })).skipped, /主 checkout/); assert.equal(calls.length, 0);
  } finally { r.done(); }
});

test('initWorktree run：非 0 結束即中止、回報第幾個與 exit code、不留紀錄（下次重試）；服務 cwd 不存在也失敗；相依性失敗時不執行', async () => {
  const r = makeRepo();
  try {
    const calls = [], store = {};
    let failOn = 'bad';
    const exec = async (cmd) => { calls.push(cmd); return cmd === failOn ? 7 : 0; };
    const base = { cfg: { deps: [{ path: '', mode: 'off' }], run: ['ok', 'bad', 'never'] }, wt: { path: r.wt }, main: r.main, store, git, install: async () => 0, exec, fsx: fs };
    const bad = await initWorktree(base);
    assert.deepEqual(bad.run, { ran: 1, total: 3, failed: { index: 1, cmd: 'bad', cwd: '', code: 7 } });
    assert.deepEqual(calls, ['ok', 'bad']); assert.equal(store[r.wt].run, undefined);
    failOn = null; calls.length = 0;
    assert.equal((await initWorktree(base)).run.ran, 3, '修好後重試，從頭執行'); assert.deepEqual(calls, ['ok', 'bad', 'never']);
    // 服務 cwd 不存在
    const r2 = await initWorktree({ ...base, store: {}, cfg: { deps: [{ path: '', mode: 'off' }] }, serviceInits: [{ key: 'ghost', cwd: 'no/such', init: { run: ['x'] } }] });
    assert.equal(r2.run.failed.code, 127); assert.equal(r2.run.failed.service, 'ghost');
    // 相依性失敗：不執行
    calls.length = 0;
    const r3 = await initWorktree({ ...base, store: {}, cfg: { deps: [{ path: '', mode: 'install' }], run: ['after'] }, install: async () => 1 });
    assert.ok(r3.deps.some((d) => d.action === 'failed')); assert.equal(r3.run, undefined); assert.deepEqual(calls, []);
  } finally { r.done(); }
});
