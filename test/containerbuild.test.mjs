import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { normalizeBuild, createContainerManager, parseImage, parseInspect } from '../src/server/container.mjs';
import { validateService } from '../src/server/svc.mjs';
import { findContainerfile, ignoreMatcher, hashContext, autoImageTag, buildArgv, managedRun, spawnBuild, ensureImage, L_BUILD } from '../src/server/containerbuild.mjs';

const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-build-'));
const put = (root, rel, body = 'x') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const val = (input) => validateService({}, { key: 'api', kind: 'container', container: 'api-c', ...input }, { isNew: true, orcaRepos: ['app'] });

// ---------- 設定驗證 ----------
test('build：字串＝context；只有 context 存成字串，其餘存物件；舊設定（無 build）不受影響', () => {
  assert.equal(normalizeBuild('./api', true), './api');
  assert.deepEqual(normalizeBuild({ context: '.', file: 'Containerfile.dev', args: { NODE_ENV: 'dev', N: 3 }, target: 'dev' }, true), { context: '.', file: 'Containerfile.dev', args: { NODE_ENV: 'dev', N: '3' }, target: 'dev' });
  assert.equal(normalizeBuild({ file: '' }, true), '.');
  assert.deepEqual(val({ repo: 'app', build: './api', port: 8080 }), { kind: 'container', container: 'api-c', build: './api', port: 8080, repo: 'app' });
  assert.deepEqual(val({ container: 'old', image: 'redis:7' }).build, undefined);
});

test('build：錯誤情境（路徑逃出 worktree、沒有 repo 的相對路徑、未知欄位、壞 args／target）', () => {
  assert.throws(() => normalizeBuild('../x', true), /worktree 內的相對路徑/);
  assert.throws(() => normalizeBuild('/abs', true), /worktree 內的相對路徑/);
  assert.throws(() => normalizeBuild('./api', false), /絕對路徑/);
  assert.equal(normalizeBuild('/abs/api', false), '/abs/api');
  assert.throws(() => normalizeBuild({ context: '.', file: '../Dockerfile' }, true), /build file/);
  assert.throws(() => normalizeBuild({ context: '.', dockerfile: 'x' }, true), /不支援欄位：dockerfile/);
  assert.throws(() => normalizeBuild({ context: '.', args: ['a'] }, true), /args 必須是/);
  assert.throws(() => normalizeBuild({ context: '.', args: { 'a b': '1' } }, true), /arg 名稱無效/);
  assert.throws(() => normalizeBuild({ context: '.', args: { A: { x: 1 } } }, true), /值必須是/);
  assert.throws(() => normalizeBuild({ context: '.', target: 'a b' }, true), /target/);
  assert.throws(() => normalizeBuild(5, true), /build 必須是/);
  assert.throws(() => val({ build: './api' }), /絕對路徑/); // 沒選專案
});

test('ports／volumes／environment：驗證與標準化；相對 volume 只能搭配 build 與 repo', () => {
  const ok = val({ repo: 'app', build: '.', ports: ['8080:80', '127.0.0.1:9000:90/tcp', '53/udp'], volumes: ['data:/var/lib/x', '/srv/x:/x:ro', './seed:/seed'], environment: { A: '1', B_2: '' } });
  assert.deepEqual([ok.ports, ok.volumes, ok.environment], [['8080:80', '127.0.0.1:9000:90/tcp', '53/udp'], ['data:/var/lib/x', '/srv/x:/x:ro', './seed:/seed'], { A: '1', B_2: '' }]);
  assert.throws(() => val({ image: 'i', ports: ['80:'] }), /ports 格式無效/);
  assert.throws(() => val({ image: 'i', ports: ['--privileged'] }), /ports 格式無效/);
  assert.throws(() => val({ image: 'i', volumes: ['./x:/x'] }), /相對路徑只能搭配 build/);
  assert.throws(() => val({ repo: 'app', build: '.', volumes: ['../x:/x'] }), /不可含 \.\./);
  assert.throws(() => val({ image: 'i', volumes: ['nocolon'] }), /來源:\/容器路徑/);
  assert.throws(() => val({ image: 'i', volumes: ['bad name:/x'] }), /volume 名稱或絕對路徑/);
  assert.throws(() => val({ image: 'i', environment: { 'A B': '1' } }), /環境變數名稱無效/);
  assert.throws(() => val({ image: 'i', environment: { A: 1 } }), /必須是文字/);
  assert.throws(() => val({ ports: ['80:80'] }), /要有 image 或 build/);
  assert.equal(validateService({}, { key: 'c', kind: 'compose', project: 'p', composeFile: '/c.yml', build: '.' }, { isNew: true }).build, undefined);
});

// ---------- Containerfile 偵測 ----------
test('findContainerfile：Containerfile 優先於 Dockerfile；file 明確指定；找不到有明確訊息', () => {
  const d = tmpdir();
  assert.throws(() => findContainerfile(d), /沒有 Containerfile 或 Dockerfile/);
  put(d, 'Dockerfile'); assert.equal(findContainerfile(d), 'Dockerfile');
  put(d, 'Containerfile'); assert.equal(findContainerfile(d), 'Containerfile');
  put(d, 'sub/Dockerfile.dev'); assert.equal(findContainerfile(d, 'sub/Dockerfile.dev'), 'sub/Dockerfile.dev');
  assert.throws(() => findContainerfile(d, 'nope'), /找不到建置檔/);
});

// ---------- ignore 與雜湊 ----------
test('ignoreMatcher：萬用字元、** 、! 取消、上層資料夾、註解與空行', () => {
  const m = ignoreMatcher('# c\n\nnode_modules\n*.log\n**/tmp\ndist/\n!dist/keep.txt\n/root-only');
  for (const p of ['node_modules', 'node_modules/a/b.js', 'x.log', 'a/b/tmp', 'a/b/tmp/f', 'dist/a.js', 'root-only']) assert.equal(m(p), true, p);
  for (const p of ['src/a.js', 'a/node_modules', 'sub/x.log', 'dist/keep.txt', 'README.md']) assert.equal(m(p), false, p);
});

test('hashContext：內容、檔名、args、target 改變都會變；被 ignore 的檔案與 .git 不影響；建置檔即使被 ignore 也納入', () => {
  const d = tmpdir();
  put(d, 'Containerfile', 'FROM busybox\n'); put(d, 'app.txt', 'v1'); put(d, 'node_modules/x.js', 'a'); put(d, '.dockerignore', 'node_modules\n*.md\n');
  const h = (o = {}) => hashContext({ contextDir: d, file: 'Containerfile', ...o });
  const base = h();
  assert.equal(h(), base, '相同內容雜湊穩定');
  put(d, 'node_modules/x.js', 'changed'); put(d, 'NOTES.md', 'n'); put(d, '.git/HEAD', 'ref');
  assert.equal(h(), base, 'ignore 的檔案與 .git 不影響');
  put(d, 'app.txt', 'v2'); const v2 = h();
  assert.notEqual(v2, base);
  put(d, 'app.txt', 'v1'); assert.equal(h(), base, '改回去雜湊相同（以內容為準，不看 mtime）');
  assert.notEqual(h({ args: { A: '1' } }), base);
  assert.notEqual(h({ args: { A: '1' } }), h({ args: { A: '2' } }));
  assert.equal(h({ args: { B: '2', A: '1' } }), h({ args: { A: '1', B: '2' } }), 'args 順序不影響');
  assert.notEqual(h({ target: 'dev' }), base);
  put(d, 'new.txt', 'n'); assert.notEqual(h(), base, '新增檔案');
  fs.rmSync(path.join(d, 'new.txt')); assert.equal(h(), base);
  put(d, '.dockerignore', 'node_modules\n*.md\nContainerfile\n');
  put(d, 'Containerfile', 'FROM alpine\n'); assert.notEqual(h(), base, '建置檔被 ignore 仍納入');
});

test('hashContext：優先讀 <file>.dockerignore；檔案過多時要求加 .dockerignore', () => {
  const d = tmpdir();
  put(d, 'Containerfile'); put(d, 'a.txt', '1'); put(d, 'Containerfile.dockerignore', 'a.txt'); put(d, '.dockerignore', 'b.txt'); put(d, 'b.txt', '1');
  const before = hashContext({ contextDir: d, file: 'Containerfile' });
  put(d, 'a.txt', '2'); assert.equal(hashContext({ contextDir: d, file: 'Containerfile' }), before);
  put(d, 'b.txt', '2'); assert.notEqual(hashContext({ contextDir: d, file: 'Containerfile' }), before);
  const big = tmpdir();
  put(big, 'Dockerfile');
  fs.mkdirSync(path.join(big, 'm'));
  for (let i = 0; i < 51; i++) fs.writeFileSync(path.join(big, 'm', `f${i}`), '');
  assert.throws(() => hashContext({ contextDir: big, file: 'Dockerfile', maxFiles: 50 }), /\.dockerignore/);
  put(big, '.dockerignore', 'm');
  assert.equal(typeof hashContext({ contextDir: big, file: 'Dockerfile', maxFiles: 50 }), 'string');
});

// ---------- 名稱與參數 ----------
test('autoImageTag：devhub/<repo>-<key>:<worktree 資料夾>，一律小寫並過濾非法字元', () => {
  assert.equal(autoImageTag({ repo: 'My App', key: 'api', worktreePath: '/w/feature_X-1' }), 'devhub/my-app-api:feature_x-1');
  assert.equal(autoImageTag({ key: 'Api' }), 'devhub/api:latest');
  assert.match(autoImageTag({ repo: '名稱', key: 'a', worktreePath: '/w/分支' }), /^devhub\/a:latest$/);
});

test('buildArgv：參數陣列、context 與建置檔為絕對路徑、標籤帶雜湊', () => {
  assert.deepEqual(buildArgv({ tag: 't:1', hash: 'H', contextDir: '/w/api', file: 'Containerfile', args: { A: '1 2' }, target: 'dev' }),
    ['build', '-t', 't:1', '-f', path.join('/w/api', 'Containerfile'), '--label', `${L_BUILD}=H`, '--build-arg', 'A=1 2', '--target', 'dev', '/w/api']);
  assert.deepEqual(buildArgv({ tag: 't', hash: 'H', contextDir: '/c', file: 'F' }).slice(-1), ['/c']);
});

test('managedRun：標籤、預設 ports、相對 volume 解析到 worktree；映像 id 或任一參數改變雜湊就變', () => {
  const svc = { port: 8080, environment: { A: '1' }, volumes: ['./seed:/seed', './cfg:/cfg:ro', 'data:/d'], createArgs: ['--memory', '64m'] };
  const r = managedRun({ key: 'api', svc, root: '/w/wt', imageId: 'img1' });
  assert.deepEqual(r.runArgs, ['--label', 'devhub.managed=1', '--label', 'devhub.service=api', '--label', `devhub.hash=${r.hash}`, '-p', '8080:8080', '-e', 'A=1', '-v', `${path.join('/w/wt', 'seed')}:/seed`, '-v', `${path.join('/w/wt', 'cfg')}:/cfg:ro`, '-v', 'data:/d', '--memory', '64m']);
  assert.equal(managedRun({ key: 'api', svc, root: '/w/wt', imageId: 'img1' }).hash, r.hash);
  assert.notEqual(managedRun({ key: 'api', svc, root: '/w/wt', imageId: 'img2' }).hash, r.hash);
  assert.notEqual(managedRun({ key: 'api', svc: { ...svc, ports: ['9:9'] }, root: '/w/wt', imageId: 'img1' }).hash, r.hash);
  assert.notEqual(managedRun({ key: 'api', svc, root: '/w/other', imageId: 'img1' }).hash, r.hash, '不同 worktree 的相對 volume 路徑不同');
  assert.deepEqual(managedRun({ key: 'a', svc: { ports: ['1:2'] }, root: '/r', imageId: 'i' }).runArgs.slice(6, 8), ['-p', '1:2']);
  assert.equal(managedRun({ key: 'a', svc: {}, root: null, imageId: 'i' }).runArgs.includes('-p'), false);
});

test('parseImage／parseInspect labels：podman 與 docker 兩種輸出形狀', () => {
  assert.deepEqual(parseImage(JSON.stringify([{ Id: 'abc', Labels: { a: '1' }, Config: { Labels: { a: '1' } } }])), { id: 'abc', labels: { a: '1' } });
  assert.deepEqual(parseImage(JSON.stringify([{ Id: 'd', Config: { Labels: { b: '2' } } }])), { id: 'd', labels: { b: '2' } });
  assert.equal(parseImage('[]'), null);
  assert.throws(() => parseImage('x'), /不是 JSON/);
  assert.deepEqual(parseInspect(JSON.stringify([{ State: { Running: false }, Config: { Labels: { devhub: '1' } } }])).labels, { devhub: '1' });
});

// ---------- 建置程序（真的 spawn node 當假引擎） ----------
const nodeSpawn = (script) => (cmd, args, o) => spawn(process.execPath, ['-e', script], o);
const fdOf = () => { const f = path.join(tmpdir(), 'log'); return { fd: fs.openSync(f, 'w'), read: () => fs.readFileSync(f, 'utf8') }; };

test('spawnBuild：輸出寫進 fd、回傳 exit code', async () => {
  const l = fdOf();
  assert.equal(await spawnBuild({ spawn: nodeSpawn('console.log("hello build"); process.exit(3)'), cmd: 'x', args: [], cwd: '/', env: process.env, fd: l.fd }), 3);
  assert.match(l.read(), /hello build/);
});

test('spawnBuild：逾時終止程序並說明；signal 取消同樣終止', async () => {
  const hang = 'setInterval(()=>{},1000)';
  const t0 = Date.now();
  await assert.rejects(spawnBuild({ spawn: nodeSpawn(hang), cmd: 'x', args: [], cwd: '/', env: process.env, fd: fdOf().fd, timeoutMs: 150, killGraceMs: 100 }), /建置逾時/);
  assert.ok(Date.now() - t0 < 5000);
  const ac = new AbortController();
  const p = spawnBuild({ spawn: nodeSpawn(hang), cmd: 'x', args: [], cwd: '/', env: process.env, fd: fdOf().fd, signal: ac.signal, killGraceMs: 100 });
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(p, /建置已取消/);
  const pre = new AbortController(); pre.abort();
  await assert.rejects(spawnBuild({ spawn: nodeSpawn(hang), cmd: 'x', args: [], cwd: '/', env: process.env, fd: fdOf().fd, signal: pre.signal, killGraceMs: 100 }), /建置已取消/);
  await assert.rejects(spawnBuild({ spawn: () => { const c = spawn('/nonexistent-engine'); return c; }, cmd: 'nonexistent-engine', args: [], cwd: '/', env: process.env, fd: fdOf().fd }), /無法執行 nonexistent-engine/);
});

// ---------- ensureImage ----------
test('ensureImage：首次建置、雜湊相同略過、雜湊不同或 force 重建、建置失敗丟錯且不再查映像', async () => {
  let img = null, builds = 0, logs = [];
  const base = { hash: 'H1', tag: 't', argvOf: (h) => ['build', h], imageInfo: async () => img, log: (s) => logs.push(s), build: async () => { builds++; img = { id: `id${builds}`, labels: { [L_BUILD]: 'H1' } }; return 0; } };
  assert.deepEqual(await ensureImage(base), { built: true, imageId: 'id1' });
  assert.deepEqual(await ensureImage(base), { built: false, imageId: 'id1' });
  assert.equal(builds, 1);
  assert.deepEqual(await ensureImage({ ...base, hash: 'H2', build: async () => { builds++; img = { id: 'id2', labels: { [L_BUILD]: 'H2' } }; return 0; } }), { built: true, imageId: 'id2' });
  assert.deepEqual(await ensureImage({ ...base, force: true, hash: 'H2', build: async () => { builds++; img = { id: 'id3', labels: { [L_BUILD]: 'H2' } }; return 0; } }), { built: true, imageId: 'id3' });
  assert.match(logs.join(''), /首次建置[\s\S]*已變更，重新建置[\s\S]*強制建置/);
  await assert.rejects(ensureImage({ ...base, force: true, build: async () => 2 }), (e) => e.buildFailed && /建置失敗（exit 2）/.test(e.message));
  await assert.rejects(ensureImage({ ...base, hash: 'H9', imageInfo: async () => null, build: async () => 0 }), /找不到映像/);
});

// ---------- 管理器 startManaged（mock 引擎） ----------
function engine(containers = {}) {
  const calls = [];
  const exec = async (e, args) => {
    calls.push(args);
    const k = args[0];
    if (k === 'machine') return { stdout: '[]' };
    if (k === 'inspect') { const c = containers[args[1]]; if (!c) throw new Error('no such object'); return { stdout: JSON.stringify([{ State: { Running: c.running }, Config: { Labels: c.labels } }]) }; }
    if (k === 'rm') { delete containers[args[1]]; return { stdout: '' }; }
    return { stdout: '' };
  };
  return { calls, exec, containers };
}
const mgr = (e) => createContainerManager({ exec: e.exec, getConfig: () => ({}), isListening: async () => true, sleep: async () => {}, ttlMs: 0 });
const M = { key: 'api', image: 'devhub/api:latest', hash: 'H', runArgs: ['--label', 'devhub.hash=H', '-p', '1:1'] };
const SVC = { kind: 'container', container: 'api-c' };
const mine = (hash, running = false) => ({ running, labels: { 'devhub.managed': '1', 'devhub.service': 'api', 'devhub.hash': hash } });

test('startManaged：不存在→run；雜湊相同→start；雜湊不同→rm（不加 -f／-v）再 run；執行中不動', async () => {
  let e = engine();
  await mgr(e).start(SVC, { managed: M });
  assert.deepEqual(e.calls.filter((c) => c[0] === 'run'), [['run', '-d', '--name', 'api-c', '--label', 'devhub.hash=H', '-p', '1:1', 'devhub/api:latest']]);
  e = engine({ 'api-c': mine('H') });
  await mgr(e).start(SVC, { managed: M });
  assert.deepEqual(e.calls.filter((c) => ['start', 'rm', 'run'].includes(c[0])), [['start', 'api-c']]);
  e = engine({ 'api-c': mine('OLD') });
  await mgr(e).start(SVC, { managed: M });
  assert.deepEqual(e.calls.filter((c) => ['start', 'rm', 'run'].includes(c[0])).map((c) => c[0]), ['rm', 'run']);
  assert.deepEqual(e.calls.find((c) => c[0] === 'rm'), ['rm', 'api-c']);
  e = engine({ 'api-c': mine('OLD', true) });
  await mgr(e).start(SVC, { managed: M });
  assert.deepEqual(e.calls.filter((c) => ['start', 'rm', 'run'].includes(c[0])), []);
});

test('startManaged：同名但不是 devhub 建立的容器（無標籤、或屬於別的服務）絕不刪除', async () => {
  for (const labels of [{}, { 'devhub.managed': '1', 'devhub.service': 'other', 'devhub.hash': 'OLD' }, { 'devhub.service': 'api' }]) {
    const e = engine({ 'api-c': { running: false, labels } });
    await assert.rejects(mgr(e).start(SVC, { managed: M }), /不是 devhub 為 api 建立的/);
    assert.equal(e.calls.some((c) => c[0] === 'rm' || c[0] === 'run' || c[0] === 'start'), false);
    assert.ok('api-c' in e.containers);
  }
});

test('未使用 build 的容器：ports／environment／volumes 與 createArgs 一起用於建立；既有容器不被 rm', async () => {
  let e = engine();
  await mgr(e).start({ kind: 'container', container: 'c', image: 'redis:7', ports: ['6379:6379'], environment: { A: 'b' }, volumes: ['d:/data'], createArgs: ['--memory', '1g'] });
  assert.deepEqual(e.calls.find((c) => c[0] === 'run'), ['run', '-d', '--name', 'c', '-p', '6379:6379', '-e', 'A=b', '-v', 'd:/data', '--memory', '1g', 'redis:7']);
  e = engine({ c: { running: false, labels: {} } });
  await mgr(e).start({ kind: 'container', container: 'c', image: 'redis:7' });
  assert.deepEqual(e.calls.filter((c) => ['start', 'rm', 'run'].includes(c[0])), [['start', 'c']]);
});
