import test from 'node:test';
import assert from 'node:assert/strict';
import { validateService, serviceReferrers, normalizePrestart, shouldRunPrestart, newestMtime, runPrestart, isSafeRelPath } from '../src/server/svc.mjs';
import { checkAdminRequest } from '../src/server/security.mjs';

const EXIST = { a: { path: '/a', port: 5001, cmd: 'x', repo: 'r1' }, b: { path: '/B', port: 5002, cmd: 'y' } };
const good = { key: 'c', repo: 'r1', role: '後端', cwd: 'src/api', cmd: 'dotnet10 run', path: '/c', port: 5003, stripPrefix: true, env: { PORT: '5003' } };
const v = (over = {}, opt = {}) => validateService(EXIST, { ...good, ...over }, { isNew: true, orcaRepos: ['r1'], ...opt });

test('validateService：正常輸入標準化後可寫入', () => {
  const s = v({ prestart: [{ cmd: ' npm run build ', cwd: 'web', when: 'changed', watch: ['web/src', ' '] }] });
  assert.deepEqual(s, { path: '/c', port: 5003, stripPrefix: true, role: '後端', repo: 'r1', cwd: 'src/api', cmd: 'dotnet10 run', env: { PORT: '5003' }, prestart: [{ cmd: 'npm run build', when: 'changed', cwd: 'web', watch: ['web/src'] }] });
});

test('validateService：key、path、port、cmd 驗證', () => {
  assert.throws(() => v({ key: 'a' }), /key 重複/);
  assert.throws(() => v({ key: '1bad' }), /key 只能用/);
  assert.throws(() => v({ key: 'has space' }), /key 只能用/);
  assert.throws(() => v({ path: 'c' }), /path 必須以 \//);
  assert.throws(() => v({ path: '/c/' }), /path/);
  assert.throws(() => v({ path: '/c d' }), /path/);
  assert.throws(() => v({ path: '/devhub' }), /保留給 devhub/);
  assert.throws(() => v({ path: '/DevHub/x' }), /保留給 devhub/);
  assert.doesNotThrow(() => v({ path: '/devhubx' }));
  assert.throws(() => v({ port: 0 }), /port 必須是 1 到 65535/);
  assert.throws(() => v({ port: 65536 }), /port 必須是 1 到 65535/);
  assert.throws(() => v({ port: 'abc' }), /port 必須是/);
  assert.throws(() => v({ port: 80.5 }), /port 必須是/);
  assert.throws(() => v({ cmd: '   ' }), /cmd 不可空白/);
  assert.throws(() => v({ cwd: '../x' }), /cwd/);
  assert.throws(() => v({ cwd: '/etc' }), /cwd/);
  assert.throws(() => v({ env: { 'bad key': '1' } }), /環境變數名稱無效/);
  assert.throws(() => v({ env: { A: 1 } }), /必須是文字/);
  assert.throws(() => v({ repo: 'nope' }), /找不到這個專案/);
  assert.throws(() => v({ rewriteHeaders: { H: [{ from: '', to: 'x' }] } }), /responseHeaders\.H/);
  assert.throws(() => v({ responseHeaders: { H: [{ from: '', to: 'x' }] } }), /responseHeaders\.H/);
  assert.throws(() => v({ requestHeaders: { H: [{ from: 'a', to: 'x' }] } }), /requestHeaders\.H/);
});

test('validateService：path（不分大小寫）與 port 不可和其他服務衝突；編輯自己不算衝突', () => {
  assert.throws(() => v({ path: '/b' }), /path 與服務 b 衝突/);
  assert.throws(() => v({ port: 5001 }), /port 與服務 a 衝突/);
  assert.doesNotThrow(() => validateService(EXIST, { ...good, key: 'a', path: '/a', port: 5001 }, { isNew: false, orcaRepos: ['r1'] }));
  assert.throws(() => validateService(EXIST, { ...good, key: 'zzz' }, { isNew: false }), /找不到服務/);
});

test('normalizePrestart：必填欄位與路徑安全', () => {
  assert.deepEqual(normalizePrestart(undefined), []);
  assert.throws(() => normalizePrestart([{ cmd: '', when: 'always' }]), /第 1 步：cmd 不可空白/);
  assert.throws(() => normalizePrestart([{ cmd: 'x', when: 'sometimes' }]), /when 必須是/);
  assert.throws(() => normalizePrestart([{ cmd: 'x', when: 'changed', watch: [] }]), /至少一個 watch/);
  assert.throws(() => normalizePrestart([{ cmd: 'x', when: 'changed', watch: ['../up'] }]), /watch 必須是/);
  assert.throws(() => normalizePrestart([{ cmd: 'x', when: 'always', cwd: '/abs' }]), /cwd/);
  assert.equal(isSafeRelPath('a/b'), true); assert.equal(isSafeRelPath('a/../b'), false);
});

test('serviceReferrers：列出引用該服務的組合', () => {
  const stacks = { S1: ['a', 'b'], S2: ['b'], S3: ['@S1'] };
  assert.deepEqual(serviceReferrers(stacks, 'b'), ['S1', 'S2']);
  assert.deepEqual(serviceReferrers(stacks, 'zz'), []);
});

test('shouldRunPrestart：always 一律跑；changed 依紀錄、HEAD、mtime 判斷；force 強制', () => {
  const always = { when: 'always' }, changed = { when: 'changed' };
  assert.equal(shouldRunPrestart(always, { at: 1, head: 'h' }, { head: 'h', newest: 0 }), true);
  assert.equal(shouldRunPrestart(changed, undefined, { head: 'h', newest: 0 }), true); // 沒紀錄（含換 worktree）
  assert.equal(shouldRunPrestart(changed, { at: 100, head: 'h' }, { head: 'h', newest: 100 }), false); // 沒有更新的檔案
  assert.equal(shouldRunPrestart(changed, { at: 100, head: 'h' }, { head: 'h', newest: 101 }), true); // 有檔案較新
  assert.equal(shouldRunPrestart(changed, { at: 100, head: 'h' }, { head: 'h2', newest: 0 }), true); // HEAD 不同
  assert.equal(shouldRunPrestart(changed, { at: 100, head: 'h' }, { head: 'h', newest: 0 }, true), true); // 重新建置
});

// 假檔案系統：{ 路徑: mtime }，目錄由路徑前綴推得
function fakeFs(files) {
  const dirs = new Set(['/w']);
  for (const f of Object.keys(files)) { let d = f; while ((d = d.slice(0, d.lastIndexOf('/'))) && d.length > 1) dirs.add(d); }
  return {
    mtime: (p) => { if (p in files) return files[p]; if (dirs.has(p)) return 0; throw new Error('ENOENT'); },
    list: (d) => {
      if (!dirs.has(d)) throw new Error('ENOTDIR');
      const seen = new Map();
      for (const f of Object.keys(files)) if (f.startsWith(d + '/')) { const rest = f.slice(d.length + 1), name = rest.split('/')[0]; seen.set(name, rest.includes('/')); }
      return [...seen].map(([name, isDir]) => ({ name, isDir }));
    },
  };
}

test('newestMtime：資料夾遞迴、檔案、glob；略過 node_modules；不存在回傳 0', () => {
  const fsx = fakeFs({ '/w/src/a.ts': 10, '/w/src/deep/b.ts': 50, '/w/src/node_modules/x.js': 999, '/w/package.json': 30, '/w/docs/readme.md': 70 });
  assert.equal(newestMtime('/w', ['src'], fsx), 50);
  assert.equal(newestMtime('/w', ['package.json'], fsx), 30);
  assert.equal(newestMtime('/w', ['src', 'package.json'], fsx), 50);
  assert.equal(newestMtime('/w', ['src/**/*.ts'], fsx), 50);
  assert.equal(newestMtime('/w', ['docs/*.md'], fsx), 70);
  assert.equal(newestMtime('/w', ['nope'], fsx), 0);
});

function harness(steps, { code = {}, files = {}, head = 'h1', start = 1000 } = {}) {
  const records = {}; const calls = []; let t = start;
  const fsx = fakeFs(files);
  const base = { steps, keyPrefix: '/w::svc', records, getHead: async () => head, newest: (p) => newestMtime('/w', p, fsx), now: () => t, exec: async (s, i) => { calls.push(i); return code[i] ?? 0; } };
  return { records, calls, run: (o = {}) => runPrestart({ ...base, ...o }), tick: (n) => { t += n; } };
}

test('runPrestart：第一次全跑；沒變動第二次跳過 changed、仍跑 always', async () => {
  const steps = [{ cmd: 'build', when: 'changed', watch: ['src'] }, { cmd: 'gen', when: 'always' }];
  const h = harness(steps, { files: { '/w/src/a.ts': 500 } });
  assert.deepEqual(await h.run(), { ran: [0, 1], skipped: [] });
  h.tick(10);
  assert.deepEqual(await h.run(), { ran: [1], skipped: [0] });
});

test('runPrestart：watch 內有檔案比上次成功新、或 HEAD 改變才重跑；換 worktree 視為沒紀錄', async () => {
  const steps = [{ cmd: 'build', when: 'changed', watch: ['src'] }];
  const files = { '/w/src/a.ts': 500 };
  const h = harness(steps, { files });
  await h.run(); h.tick(100);
  assert.deepEqual((await h.run()).ran, []);
  files['/w/src/a.ts'] = 2000; // 比上次成功時間（1000）新
  assert.deepEqual((await h.run()).ran, [0]);
  assert.deepEqual((await h.run({ getHead: async () => 'h2' })).ran, [0]); // HEAD 不同
  assert.deepEqual((await h.run({ keyPrefix: '/other::svc' })).ran, [0]); // 另一個 worktree
  assert.deepEqual((await h.run({ force: true })).ran, [0]); // 重新建置
});

test('runPrestart：任一步失敗就中止後續步驟、不記錄失敗步驟，錯誤指出是哪一步', async () => {
  const steps = [{ cmd: 'a', when: 'always' }, { cmd: 'b', when: 'always' }, { cmd: 'c', when: 'always' }];
  const h = harness(steps, { code: { 1: 2 } });
  await assert.rejects(h.run(), (e) => e.step === 1 && e.code === 2 && /第 2\/3 步失敗（exit 2）：b/.test(e.message));
  assert.deepEqual(h.calls, [0, 1]); // c 沒有執行
  assert.deepEqual(Object.keys(h.records), ['/w::svc#0:a']); // 只記錄成功的步驟
});

test('runPrestart：指令改了視為新步驟；建置期間才修改的檔案下次仍會被視為較新', async () => {
  const files = { '/w/src/a.ts': 500 };
  const h = harness([{ cmd: 'build', when: 'changed', watch: ['src'] }], { files });
  await h.run();
  assert.deepEqual((await h.run({ steps: [{ cmd: 'build2', when: 'changed', watch: ['src'] }] })).ran, [0]);
  assert.equal(h.records['/w::svc#0:build'].at, 1000); // 以開始時間記錄
});

// ---------- 管理 API 防跨站 ----------
const base = { method: 'POST', headers: { host: '127.0.0.1:4999', 'content-type': 'application/json', 'x-devhub': '1' }, remoteAddr: '127.0.0.1', viaProxy: false, port: 4999, httpsPort: 443, publicHost: 'devhub.example.com' };
const chk = (over = {}, hdr = {}) => checkAdminRequest({ ...base, ...over, headers: { ...base.headers, ...hdr } });

test('checkAdminRequest：正常的本機請求通過（含同源 Origin）', () => {
  assert.equal(chk(), null);
  assert.equal(chk({}, { origin: 'http://127.0.0.1:4999' }), null);
  assert.equal(chk({}, { host: 'localhost:4999' }), null);
  assert.equal(checkAdminRequest({ ...base, method: 'GET', headers: { host: '127.0.0.1:4999' } }), null); // GET 不需自訂標頭
});

test('checkAdminRequest：錯誤的 Host（DNS rebinding）一律拒絕', () => {
  for (const host of ['evil.com', 'evil.com:4999', '127.0.0.1', '127.0.0.1:1234', 'localhost', 'devhub.example.com', '127.0.0.1.evil.com:4999', '']) {
    assert.equal(chk({}, { host })?.status, 403, `host=${host}`);
  }
  assert.equal(checkAdminRequest({ ...base, method: 'GET', headers: { host: 'evil.com' } })?.status, 403);
});

test('checkAdminRequest：跨站 Origin（含 null）被拒絕', () => {
  for (const origin of ['http://evil.com', 'https://evil.com:4999', 'null', 'http://127.0.0.1:4000', 'http://localhost:4999', 'garbage']) {
    assert.equal(chk({}, { origin })?.status, 403, `origin=${origin}`);
  }
});

test('checkAdminRequest：缺少 X-Devhub 或 Content-Type 非 JSON 被拒絕（簡單跨站請求）', () => {
  assert.equal(chk({}, { 'x-devhub': undefined })?.message, '缺少 X-Devhub 標頭');
  assert.equal(chk({}, { 'x-devhub': '0' })?.status, 403);
  assert.equal(chk({}, { 'content-type': 'text/plain' })?.status, 415);
  assert.equal(chk({}, { 'content-type': 'application/x-www-form-urlencoded' })?.status, 415);
  assert.equal(chk({}, { 'content-type': undefined })?.status, 415);
  assert.equal(chk({}, { 'content-type': 'application/json; charset=utf-8' }), null);
  for (const method of ['PUT', 'DELETE', 'POST']) assert.equal(chk({ method }, { 'x-devhub': undefined })?.status, 403, method);
});

test('checkAdminRequest：經代理（/devhub）只認 devhub.example.com 與 127.0.0.1 來源', () => {
  const viaProxy = { viaProxy: true };
  const hdr = { host: 'devhub.example.com', origin: 'https://devhub.example.com' };
  assert.equal(chk(viaProxy, hdr), null);
  assert.equal(chk({ viaProxy: true, remoteAddr: '::ffff:127.0.0.1' }, hdr), null);
  assert.equal(chk({ viaProxy: true, remoteAddr: '192.168.1.9' }, hdr)?.status, 403);
  assert.equal(chk(viaProxy, { ...hdr, host: '127.0.0.1:4999' })?.status, 403);
  assert.equal(chk(viaProxy, { ...hdr, origin: 'https://evil.com' })?.status, 403);
  assert.equal(chk({ viaProxy: true, httpsPort: 8443 }, { host: 'devhub.example.com:8443', origin: 'https://devhub.example.com:8443' }), null);
});

test('icon：favicon.svg 與 180px 的 apple-touch-icon.png 存在且格式正確', async () => {
  const fs = await import('node:fs');
  const svg = fs.readFileSync(new URL('../src/ui/assets/icon.svg', import.meta.url), 'utf8');
  assert.match(svg, /<svg[^>]+viewBox="0 0 32 32"/);
  assert.match(svg, /prefers-color-scheme:dark/); // 深色主題變色
  const png = fs.readFileSync(new URL('../src/ui/assets/apple-touch-icon.png', import.meta.url));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [180, 180]); // IHDR 寬高
});

// ---------- 組合狀態推導 ----------
import { stackStatus } from '../src/ui/stackstate.mjs';
const mem = (key, status, runningWorktree) => ({ key, status, runningWorktree });

test('stackStatus：全部執行中（含外部占用、不是由組合啟動）→ all；部分 → partial 並帶 n/m；全停 → none', () => {
  assert.deepEqual(stackStatus([mem('a', 'running', '/w'), mem('b', 'occupied')]).state, 'all'); // 佔用也算執行中
  const part = stackStatus([mem('a', 'running', '/w'), mem('b', 'stopped'), mem('c', 'starting')]);
  assert.deepEqual([part.state, part.running, part.total], ['partial', 1, 3]);
  assert.equal(stackStatus([mem('a', 'stopped'), mem('b', 'building')]).state, 'none');
  assert.equal(stackStatus([]).state, 'none');
});

test('stackStatus：worktree 與卡片選擇不同仍算執行中，但列入 mismatched；佔用者（未知 worktree）不比對', () => {
  const r = stackStatus([mem('a', 'running', '/old'), mem('b', 'running', '/new'), mem('c', 'occupied')], { a: '/new', b: '/new', c: '/new' });
  assert.equal(r.state, 'all');
  assert.deepEqual(r.mismatched, [{ key: 'a', current: '/old' }]);
  assert.deepEqual(stackStatus([mem('a', 'stopped', '/old')], { a: '/new' }).mismatched, []); // 沒在跑就不提示
});

test('stackStatus：只要有成員由本工具啟動就能停止；全是外部占用則不能', () => {
  assert.equal(stackStatus([mem('a', 'running', '/w'), mem('b', 'occupied')]).canStop, true);
  assert.equal(stackStatus([mem('a', 'occupied'), mem('b', 'occupied')]).canStop, false);
  assert.equal(stackStatus([mem('a', 'stopped')]).canStop, false);
});

test('validateService：stopTimeoutSec 可省略，範圍 1–300 整數', () => {
  assert.equal(v().stopTimeoutSec, undefined);
  assert.equal(v({ stopTimeoutSec: '' }).stopTimeoutSec, undefined);
  assert.equal(v({ stopTimeoutSec: 30 }).stopTimeoutSec, 30);
  for (const bad of [0, 301, 1.5, 'abc']) assert.throws(() => v({ stopTimeoutSec: bad }), /stopTimeoutSec/);
});

test('validateService：舊 rewriteHeaders 存檔時併入 responseHeaders，不再寫回舊欄位', () => {
  const subs = [{ from: 'a', to: 'b' }];
  const out = v({ rewriteHeaders: { CSP: subs }, responseHeaders: { Server: null } });
  assert.equal(out.rewriteHeaders, undefined);
  assert.deepEqual(out.responseHeaders, { Server: null, CSP: subs });
  assert.equal(v({}).responseHeaders, undefined);
});
