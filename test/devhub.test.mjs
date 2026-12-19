import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN_ASSETS, staticResponse, parseCaddyfile, dedupeRoutes, expandStack, planStart, runStart, planStop, runStop, protectedHolder, projectNameFromRemote, serviceLabel, parseRemote, parseGitlabName, fetchGitlabName, resolveProjectName, compareServices, decideRebuildRestart, groupServices, applyStackEdit, deleteStack, writeJsonAtomic } from '../src/shared/lib.mjs';
import { fileURLToPath } from 'node:url';

const CADDY = `
devhub.example.com {
	@a path /a /a/*
	@b path /b /b/*
	@c path /c
	@d path /d /d/*
	@e path /e /e/*
	handle @a {
		uri strip_prefix /a
		reverse_proxy 127.0.0.1:1001
	}
	handle @b {
		reverse_proxy 127.0.0.1:1002 {
			header_down X y
		}
	}
	handle @c {
		respond "no proxy" 200
	}
	handle @d {
		reverse_proxy 127.0.0.1:1003
	}
	handle @e {
		reverse_proxy 127.0.0.1:1003 # 與 d 同位址
	}
	handle {
		respond "no route" 404
	}
}`;

test('parseCaddyfile：路徑、port、略過無 reverse_proxy、支援 { 結尾', () => {
  const r = parseCaddyfile(CADDY);
  assert.deepEqual(r.map((x) => [x.key, x.path, x.port]), [['a', '/a', 1001], ['b', '/b', 1002], ['d', '/d', 1003], ['e', '/e', 1003]]);
});

test('parseCaddyfile：fixture Caddyfile 含 web 路由，且略過只有 respond 的 handle', () => {
  const text = readFileSync(new URL('./fixtures/Caddyfile', import.meta.url), 'utf8');
  const r = parseCaddyfile(text);
  assert.equal(r.find((x) => x.key === 'web')?.path, '/web');
  assert.ok(!r.some((x) => x.key === 'webEnv'));
});

test('dedupeRoutes：同位址優先留已設定者', () => {
  const r = dedupeRoutes(parseCaddyfile(CADDY), { e: {} });
  assert.deepEqual(r.map((x) => x.key), ['a', 'b', 'e']);
  assert.deepEqual(dedupeRoutes(parseCaddyfile(CADDY), {}).map((x) => x.key), ['a', 'b', 'd']);
});

const STACKS = {
  BB: ['iam', 'gw', 'api', 'ui'],
  GA: ['iam', 'gq', 'gaapi', 'gaui'],
  ALL: ['@BB', '@GA'],
};

test('expandStack：展開、共用成員去重、保留順序', () => {
  assert.deepEqual(expandStack(STACKS, 'ALL'), ['iam', 'gw', 'api', 'ui', 'gq', 'gaapi', 'gaui']);
});

test('expandStack：循環引用與不存在的組合會丟錯', () => {
  assert.throws(() => expandStack({ A: ['@B'], B: ['@A'] }, 'A'), /循環引用：A → B → A/);
  assert.throws(() => expandStack({ A: ['@X'] }, 'A'), /找不到組合：X/);
});

test('planStart：未跑→start、同 worktree→skip、佔用→skip', () => {
  const p = planStart({ keys: ['iam', 'gw', 'api'], want: { iam: '/w1', gw: '/w1', api: '/w1' }, running: { iam: '/w1' }, occupied: ['gw'] });
  assert.deepEqual(p.steps.map((s) => s.action), ['skip', 'skip', 'start']);
  assert.equal(p.steps[1].reason, 'occupied');
});

test('planStart：worktree 不同且無其他組合使用→restart', () => {
  const p = planStart({ keys: ['iam'], want: { iam: '/w2' }, running: { iam: '/w1' } });
  assert.equal(p.steps[0].action, 'restart');
});

test('planStart：被其他執行中組合使用且 worktree 不同→衝突，不靜默切換', () => {
  const args = { keys: ['iam', 'gq'], want: { iam: '/w2', gq: '/w2' }, running: { iam: '/w1' }, otherStacks: { BB: ['iam', 'gw'] } };
  const p = planStart(args);
  assert.deepEqual(p.conflicts, [{ key: 'iam', action: 'conflict', usedBy: ['BB'], current: '/w1', wanted: '/w2' }]);
  assert.equal(planStart({ ...args, resolutions: { iam: 'keep' } }).steps[0].action, 'skip');
  assert.equal(planStart({ ...args, resolutions: { iam: 'switch' } }).steps[0].action, 'restart');
  assert.equal(planStart({ ...args, resolutions: { iam: 'keep' } }).conflicts.length, 0);
});

function fakeDeps({ failOn, slowOn } = {}) {
  const calls = [];
  return {
    calls,
    start: async (k) => { calls.push(`start:${k}`); },
    stop: async (k) => { calls.push(`stop:${k}`); },
    waitUp: async (k) => { calls.push(`up:${k}`); if (k === failOn) throw new Error(`${k} 逾時`); },
  };
}

test('runStart：b 依賴 a 時，a UP 才起 b', async () => {
  const d = { ...fakeDeps(), dependsOn: (k) => (k === 'b' ? ['a'] : []) };
  const plan = planStart({ keys: ['a', 'b'], want: { a: '/w', b: '/w' }, running: {} });
  assert.equal((await runStart(plan, d)).ok, true);
  assert.deepEqual(d.calls, ['start:a', 'up:a', 'start:b', 'up:b']);
});

test('runStart：restart 先停再起；失敗只擋下游（c 標為 blocked）', async () => {
  const d = { ...fakeDeps({ failOn: 'b' }), dependsOn: (k) => ({ b: ['a'], c: ['b'] }[k] || []) };
  const plan = planStart({ keys: ['a', 'b', 'c'], want: { a: '/n', b: '/n', c: '/n' }, running: { a: '/o' } });
  const r = await runStart(plan, d);
  assert.deepEqual(d.calls, ['stop:a', 'start:a', 'up:a', 'start:b', 'up:b']);
  assert.equal(r.ok, false);
  assert.equal(r.failed, 'b');
  assert.deepEqual(r.results.map((x) => [x.key, x.ok, !!x.blocked]), [['a', true, false], ['b', false, false], ['c', false, true]]);
  assert.deepEqual([r.failedKeys, r.blocked], [['b'], ['c']]);
});

test('planStop／runStop：反序，且保留屬於其他執行中組合的成員', async () => {
  const keys = expandStack(STACKS, 'BB');
  const plan = planStop(keys, 'BB', { GA: expandStack(STACKS, 'GA') });
  assert.deepEqual(plan.stop, ['ui', 'api', 'gw']);
  assert.deepEqual(plan.keep, [{ key: 'iam', by: ['GA'] }]);
  const d = fakeDeps();
  assert.equal((await runStop(plan, d)).ok, true);
  assert.deepEqual(d.calls, ['stop:ui', 'stop:api', 'stop:gw']);
});

test('protectedHolder：ControlCenter 受保護，一般程序不是', () => {
  assert.equal(protectedHolder(['/System/Library/CoreServices/ControlCenter.app/Contents/MacOS/ControlCenter']), 'ControlCenter');
  assert.equal(protectedHolder(['/usr/local/share/dotnet/dotnet', 'node']), null);
  assert.equal(protectedHolder([]), null);
});

test('projectNameFromRemote：取 origin 專案名，無 remote 回傳 null', () => {
  assert.equal(projectNameFromRemote('git.example.com/group/sub/my-app'), 'my-app');
  assert.equal(projectNameFromRemote('https://host/group/sub/AuthService.git'), 'AuthService');
  assert.equal(projectNameFromRemote('repo:cfae7832-44c1'), null);
  assert.equal(projectNameFromRemote(undefined), null);
});

test('serviceLabel：label 覆寫 > 專案名 · role > repo 名 > key', () => {
  assert.equal(serviceLabel('k', { repo: 'r', role: '後端' }, 'my-app'), 'my-app · 後端');
  assert.equal(serviceLabel('k', { repo: 'r' }, 'AuthService'), 'AuthService');
  assert.equal(serviceLabel('k', { repo: 'r', role: '前端' }, null), 'r · 前端');
  assert.equal(serviceLabel('k', {}, null), 'k');
  assert.equal(serviceLabel('gateway', { label: 'Gateway X', role: 'x' }, 'p'), 'Gateway X');
});

test('parseRemote：canonicalKey／URL（含帳密、.git）拆成主機與路徑，無主機回傳 null', () => {
  assert.deepEqual(parseRemote('git.example.com/group/sub/my-app'), { host: 'git.example.com', path: 'group/sub/my-app' });
  assert.deepEqual(parseRemote('https://user:tok@git.example.com/group/sub/AuthService.git'), { host: 'git.example.com', path: 'group/sub/AuthService' });
  assert.equal(parseRemote('repo:abc'), null);
  assert.equal(parseRemote('github:someone/some-repo'), null);
  assert.equal(parseRemote(''), null);
});

test('parseGitlabName：穩健解析，壞輸入回傳 null', () => {
  assert.equal(parseGitlabName('{"id":1,"name":"Agent App","description":"含 \\"引號\\" 與換行\\n"}'), 'Agent App');
  assert.equal(parseGitlabName('{"name":""}'), null);
  assert.equal(parseGitlabName('{"id":1}'), null);
  assert.equal(parseGitlabName('Invalid numeric literal'), null);
  assert.equal(parseGitlabName(''), null);
});

test('fetchGitlabName：以 URL 編碼路徑呼叫；glab 失敗不丟錯而回傳 null', async () => {
  const calls = [];
  const ok = async (h, p) => { calls.push([h, p]); return '{"name":"Alpha Gateway"}'; };
  assert.equal(await fetchGitlabName('git.example.com/group/sub/api-gateway', ok), 'Alpha Gateway');
  assert.deepEqual(calls, [['git.example.com', 'group%2Fsub%2Fapi-gateway']]);
  assert.equal(await fetchGitlabName('git.example.com/a/b', async () => { throw new Error('ENOENT'); }), null);
  assert.equal(await fetchGitlabName('git.example.com/a/b', async () => 'garbage'), null);
  assert.equal(await fetchGitlabName('repo:x', ok), null);
});

test('resolveProjectName：快取優先，否則退回路徑名', () => {
  const key = 'git.example.com/group/sub/my-app';
  assert.equal(resolveProjectName(key, { [key]: 'Agent App' }), 'Agent App');
  assert.equal(resolveProjectName(key, {}), 'my-app');
});

test('compareServices：專案名不分大小寫＋數字自然排序，同專案後端→前端→其他依字母', () => {
  const rows = [
    { project: 'my-app', role: '前端' }, { project: 'Embed App' },
    { project: 'Alpha Gateway', role: 'Runtime' }, { project: 'Alpha Gateway', role: 'Control' },
    { project: 'my-app', role: '後端' }, { project: 'svc10' }, { project: 'svc2' }, { project: 'Auth Service' },
  ];
  const out = rows.sort(compareServices).map((r) => `${r.project}${r.role ? '/' + r.role : ''}`);
  assert.deepEqual(out, ['Alpha Gateway/Control', 'Alpha Gateway/Runtime', 'Auth Service', 'Embed App', 'my-app/後端', 'my-app/前端', 'svc2', 'svc10']);
});

test('groupServices：依專案分組、保留排序；單一服務 single=true', () => {
  const sorted = [
    { key: 'apigc', project: 'Alpha Gateway' }, { key: 'apig', project: 'Alpha Gateway' },
    { key: 'auth', project: 'Auth Service' },
    { key: 'agentApi', project: 'Agent App' }, { key: 'agent', project: 'Agent App' },
  ];
  assert.deepEqual(groupServices(sorted), [
    { project: 'Alpha Gateway', keys: ['apigc', 'apig'], single: false },
    { project: 'Auth Service', keys: ['auth'], single: true },
    { project: 'Agent App', keys: ['agentApi', 'agent'], single: false },
  ]);
  assert.deepEqual(groupServices([]), []);
});

// ---------- 組合管理 ----------
const KNOWN = ['iam', 'gw', 'api', 'ui', 'gq'];
const base = () => ({ BB: ['iam', 'gw', 'api', 'ui'], GA: ['iam', 'gq'], ALL: ['@BB', '@GA'] });

test('applyStackEdit：新增並驗證名稱與成員', () => {
  const r = applyStackEdit(base(), { name: ' NEW ', members: ['iam', '@GA'] }, KNOWN);
  assert.deepEqual(Object.keys(r), ['BB', 'GA', 'ALL', 'NEW']);
  assert.deepEqual(r.NEW, ['iam', '@GA']);
  assert.throws(() => applyStackEdit(base(), { name: '  ', members: ['iam'] }, KNOWN), /不可空白/);
  assert.throws(() => applyStackEdit(base(), { name: '@x', members: ['iam'] }, KNOWN), /@ 開頭/);
  assert.throws(() => applyStackEdit(base(), { name: 'BB', members: ['iam'] }, KNOWN), /名稱重複/);
  assert.throws(() => applyStackEdit(base(), { name: 'N', members: [] }, KNOWN), /至少要有一個/);
  assert.throws(() => applyStackEdit(base(), { name: 'N', members: ['iam', 'iam'] }, KNOWN), /不可重複/);
  assert.throws(() => applyStackEdit(base(), { name: 'N', members: ['nope'] }, KNOWN), /未知服務：nope/);
  assert.throws(() => applyStackEdit(base(), { name: 'N', members: ['@ZZ'] }, KNOWN), /找不到被引用的組合：ZZ/);
});

test('applyStackEdit：循環引用（含自我引用與改名後）被擋下', () => {
  assert.throws(() => applyStackEdit(base(), { oldName: 'BB', name: 'BB', members: ['@ALL'] }, KNOWN), /循環引用/);
  assert.throws(() => applyStackEdit(base(), { oldName: 'BB', name: 'BB2', members: ['@BB'] }, KNOWN), /找不到被引用的組合：BB|循環引用/);
});

test('applyStackEdit：改名同步更新其他組合的 @引用、保留位置與輸入不被改動', () => {
  const src = base();
  const r = applyStackEdit(src, { oldName: 'BB', name: 'Builder', members: ['iam', 'ui'] }, KNOWN);
  assert.deepEqual(Object.keys(r), ['Builder', 'GA', 'ALL']);
  assert.deepEqual(r.ALL, ['@Builder', '@GA']);
  assert.deepEqual(r.Builder, ['iam', 'ui']);
  assert.deepEqual(src.ALL, ['@BB', '@GA']); // 不改動輸入
  // 只改成員、不改名
  assert.deepEqual(applyStackEdit(src, { oldName: 'GA', name: 'GA', members: ['gq', 'iam'] }, KNOWN).GA, ['gq', 'iam']);
});

test('deleteStack：被引用時阻擋並列出引用者；未被引用可刪', () => {
  assert.throws(() => deleteStack(base(), 'BB'), (e) => /被其他組合引用：ALL/.test(e.message) && e.referrers.join() === 'ALL');
  assert.deepEqual(Object.keys(deleteStack(base(), 'ALL')), ['BB', 'GA']);
  assert.throws(() => deleteStack(base(), 'X'), /找不到組合/);
});

test('writeJsonAtomic：寫入完整內容、不留暫存檔；失敗時保留原檔', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-w-'));
  const file = path.join(dir, 'services.json');
  writeJsonAtomic(file, { a: 1, stacks: { X: ['k'] } });
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "a": 1,\n  "stacks": {\n    "X": [\n      "k"\n    ]\n  }\n}\n');
  assert.deepEqual(fs.readdirSync(dir), ['services.json']);
  const cyc = {}; cyc.self = cyc; // JSON.stringify 會丟錯 → 原檔不得被破壞
  assert.throws(() => writeJsonAtomic(file, cyc));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).a, 1);
  assert.deepEqual(fs.readdirSync(dir), ['services.json']);
  fs.rmSync(dir, { recursive: true });
});

// ---------- 啟動結果／按鈕狀態／全部重啟 ----------
import { stackStatus, startButton, stepOutcome, jobSummary } from '../src/ui/stackstate.mjs';
import { planRestart, runRestart } from '../src/shared/lib.mjs';

test('planStart：受保護占用者 reason=protected；keep-existing 帶目前 worktree', () => {
  const p = planStart({ keys: ['a', 'b'], want: { a: '/w' }, running: {}, occupied: ['a', 'b'], protectedKeys: ['b'] });
  assert.deepEqual(p.steps.map((s) => s.reason), ['occupied', 'protected']);
  const k = planStart({ keys: ['i'], want: { i: '/n' }, running: { i: '/o' }, otherStacks: { X: ['i'] }, resolutions: { i: 'keep' } });
  assert.equal(k.steps[0].current, '/o');
});

test('stepOutcome：每種結果都有原因文字', () => {
  const wt = (p) => p.slice(1);
  const o = (step, jobState) => stepOutcome({ status: 'up', ...step }, { jobState, wtLabel: wt });
  assert.equal(o({ action: 'skip', reason: 'same-worktree' }).text, '已在執行（同 worktree），略過');
  assert.equal(o({ action: 'skip', reason: 'occupied' }).text, '已在執行（外部啟動），略過');
  assert.match(o({ action: 'skip', reason: 'protected' }).text, /系統程序占用/);
  assert.equal(o({ action: 'skip', reason: 'keep-existing', current: '/main' }).text, '沿用現有（使用中的 worktree 為 main）');
  assert.equal(o({ action: 'start' }).text, '已啟動');
  assert.equal(o({ action: 'restart' }).text, '已重啟');
  assert.match(o({ action: 'restart', takeover: true }).text, /已接管/);
  assert.equal(o({ action: 'start', status: 'failed', error: 'port 逾時' }).text, '失敗：port 逾時');
  assert.equal(o({ action: 'start', status: 'pending' }, 'failed').kind, 'notrun');
  assert.equal(o({ action: 'start', status: 'waiting' }, 'running').kind, 'pending');
});

test('jobSummary：摘要計數與顯示名稱', () => {
  const steps = [
    { key: 'a', action: 'start', status: 'up' }, { key: 'b', action: 'skip', reason: 'same-worktree', status: 'skipped' },
    { key: 'c', action: 'skip', reason: 'occupied', status: 'up' }, { key: 'd', action: 'start', status: 'failed', error: 'x' },
    { key: 'e', action: 'start', status: 'pending' },
  ];
  const r = jobSummary('Demo 全套', steps, { jobState: 'failed', labelOf: (k) => k.toUpperCase() });
  assert.equal(r.text, 'Demo 全套：啟動 1、略過 2、失敗 1、未執行 1');
  assert.equal(r.ok, false);
  assert.equal(r.lines[0].label, 'A');
  const ok = jobSummary('X', steps.slice(0, 3), { jobState: 'done' });
  assert.equal(ok.text, 'X：啟動 1、略過 2、失敗 0');
  assert.equal(ok.ok, true);
});

test('startButton：全部執行中／部分／全部停止', () => {
  const m = (...st) => st.map((status, i) => ({ key: `k${i}`, status, configured: true }));
  assert.deepEqual(startButton(stackStatus(m('running', 'occupied'))), { label: '已全部執行', disabled: true, restart: true });
  assert.deepEqual(startButton(stackStatus(m('running', 'stopped', 'stopped'))), { label: '啟動其餘（2）', disabled: false, restart: false });
  assert.deepEqual(startButton(stackStatus(m('stopped', 'stopped'))), { label: '啟動', disabled: false, restart: false });
  // 沒設定啟動方式的停止成員不算「其餘」
  const ss = stackStatus([{ key: 'a', status: 'running' }, { key: 'b', status: 'stopped', configured: false }]);
  assert.equal(startButton(ss).disabled, true);
});

test('planRestart：外部占用接管、受保護略過、被其他組合使用需決議', () => {
  const base = { keys: ['a', 'b', 'c', 'd'], want: { a: '/w', b: '/w', c: '/w', d: '/w' }, running: { a: '/w' }, occupied: ['b', 'c'], protectedKeys: ['c'] };
  const p = planRestart(base);
  assert.deepEqual(p.steps.map((s) => s.action), ['restart', 'restart', 'skip', 'start']);
  assert.equal(p.steps[1].takeover, true);
  assert.equal(p.steps[2].reason, 'protected');
  const others = { ...base, otherStacks: { X: ['a'] } };
  assert.equal(planRestart(others).conflicts[0].key, 'a');
  assert.equal(planRestart({ ...others, resolutions: { a: 'keep' } }).steps[0].reason, 'keep-existing');
  assert.equal(planRestart({ ...others, resolutions: { a: 'switch' } }).steps[0].action, 'restart');
});

test('runRestart：先反序停止，再依組合順序啟動；停止失敗不啟動任何成員', async () => {
  const plan = planRestart({ keys: ['a', 'b', 'c'], want: {}, running: { a: '/w', c: '/w' }, occupied: [] });
  const dependsOn = (k) => ({ b: ['a'], c: ['b'] }[k] || []); // c→b→a：b 不重啟，c 與 a 的停止順序仍要依鏈
  const d = { ...fakeDeps(), dependsOn };
  const r = await runRestart(plan, d);
  assert.equal(r.ok, true);
  assert.deepEqual(d.calls, ['stop:c', 'stop:a', 'start:a', 'up:a', 'start:b', 'up:b', 'start:c', 'up:c']);
  const bad = { dependsOn, calls: [], stop: async (k) => { bad.calls.push(`stop:${k}`); if (k === 'a') throw new Error('停不掉'); }, start: async (k) => bad.calls.push(`start:${k}`), waitUp: async () => {} };
  const r2 = await runRestart(plan, bad);
  assert.equal(r2.ok, false);
  assert.deepEqual(bad.calls, ['stop:c', 'stop:a']);
});

test('decideRebuildRestart：不重啟／devhub 啟動者停啟／外部佔用者接管／受保護與已停止不碰', () => {
  const d = (o) => decideRebuildRestart({ restart: true, hasProc: false, listening: true, protectedBy: null, ...o });
  assert.deepEqual(d({ restart: false }), { action: 'build-only' });
  assert.deepEqual(d({ hasProc: true }), { action: 'restart' });
  assert.deepEqual(d({}), { action: 'takeover' });
  assert.deepEqual(d({ protectedBy: 'launchd' }), { action: 'skip', reason: 'port 被系統程序占用（launchd），不可接管' });
  assert.deepEqual(d({ listening: false }), { action: 'skip', reason: '服務已不在執行' });
});

import { clampLogHeight, defaultLogHeight, dockScrollDelta } from '../src/ui/logdock.mjs';
test('Log 高度：預設 45vh、限制 [120, 80vh]', () => {
  assert.equal(defaultLogHeight(1000), 450);
  assert.equal(clampLogHeight(50, 1000), 120);
  assert.equal(clampLogHeight(900, 1000), 800);
  assert.equal(defaultLogHeight(200), 120); // 小視窗仍守下限
});
test('Log 停靠捲動量：原位可見不捲，會被蓋到則捲到上方可見區底部', () => {
  assert.equal(dockScrollDelta(100, 40, 1000, 450), 0);
  assert.equal(dockScrollDelta(700, 40, 1000, 450), 700 + 40 - (1000 - 450 - 16)); // 206
  assert.equal(dockScrollDelta(300, 400, 600, 400), 300); // 列比可見區高：最多捲到列頂貼齊視窗頂
});

test('專案列與組合同時計入執行中與佔用的程序，略過只轉送的路由', () => {
  const members = [
    { key: 'a', status: 'running' },
    { key: 'b', status: 'occupied' },
    { key: 'c', status: 'stopped', kind: 'route' },
    { key: 'd', status: 'running', kind: 'route' },
  ];
  const { running, total, state } = stackStatus(members);
  assert.deepEqual({ running, total, state }, { running: 2, total: 2, state: 'all' });
  assert.match(readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8'), /const \{ running, total, state \} = stackStatus\(members\)/);
});
test('分支色條：專用 class 不與 Log 停靠列的 .bar 衝突；色票隨狀態載入重算，選單與表格共用同一份', () => {
  const h = readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.match(h, /\n\.wbar\{[^}]*width:4px/);
  assert.doesNotMatch(h, /\n\.bar\{/); // 全域 .bar 會擠壓 Log／活動紀錄工具列（class="bar"）
  assert.match(h, /S = await call\('GET', '\/api\/state'[^;]*\); slots = branchSlots\(/); // 重繪暫停（搜尋框有焦點）時選單也拿得到新分支的顏色
  assert.doesNotMatch(h.slice(h.indexOf('function render()'), h.indexOf('// ---------- 瀏覽器通知')), /branchSlots/);
  assert.match(h, /slots = branchSlots\([^;]*\); repaintBars\(\);/); // 重繪暫停時表格的色條也就地更新，與選單同一份色票
  assert.match(h, /function repaintBars\(\) \{[^}]*querySelectorAll\('\.wbar\[data-b\]'\)/);
  assert.match(h, /\.pp\{[^}]*white-space:nowrap/); // 路徑與 port 不拆行
});
test('Log 把手防止文字選取', () => {
  const h = readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.match(h, /#grip\{user-select:none/);
  assert.match(h, /\$\('#grip'\)\.addEventListener\('mousedown', \(e\) => e\.preventDefault\(\)\)/);
  assert.match(h, /document\.body\.style\.userSelect = 'none'/);
});

test('staticResponse：程式碼類 no-cache + ETag，圖片長快取，If-None-Match 命中回 304', () => {
  const body = Buffer.from('x');
  for (const t of ['text/html; charset=utf-8', 'text/javascript; charset=utf-8', 'text/css']) {
    const r = staticResponse(t, body);
    assert.equal(r.status, 200);
    assert.equal(r.headers['Cache-Control'], 'no-cache');
    assert.ok(r.headers.ETag);
  }
  for (const t of ['image/png', 'image/svg+xml']) assert.match(staticResponse(t, body).headers['Cache-Control'], /max-age=\d+/);
  const etag = staticResponse('text/css', body).headers.ETag;
  assert.equal(staticResponse('text/css', body, etag).status, 304);
  assert.equal(staticResponse('text/css', body, `W/${etag}`).status, 304);
  assert.equal(staticResponse('text/css', Buffer.from('y'), etag).status, 200);
});

test('createSwr：TTL 內不重抓；過期立即回舊值並背景重抓，同時只有一個重抓', async () => {
  const { createSwr } = await import('../src/shared/lib.mjs');
  let t = 0, calls = 0, release;
  const swr = createSwr({ ttlMs: 30000, now: () => t, fetch: () => { calls++; return new Promise((r) => { release = () => r(`v${calls}`); }); } });
  const first = swr.get(); release(); assert.equal(await first, 'v1');
  t = 29999; assert.equal(await swr.get(), 'v1'); assert.equal(calls, 1);
  t = 30000;
  assert.equal(await swr.get(), 'v1'); // 立即回舊值，不等重抓
  assert.equal(await swr.get(), 'v1'); assert.equal(calls, 2); // 重抓進行中，不再開第二個
  assert.ok(swr.inflight());
  release(); await swr.refresh();
  assert.equal(swr.peek(), 'v2'); assert.equal(calls, 2);
  t = 60000; assert.equal(await swr.get(), 'v2'); assert.equal(calls, 3); // 新一輪過期才再抓
  release(); await swr.refresh();
});

test('createSwr：重抓失敗沿用舊值，之後可再重抓', async () => {
  const { createSwr } = await import('../src/shared/lib.mjs');
  let t = 0, fail = false;
  const swr = createSwr({ ttlMs: 10, now: () => t, fetch: async () => { if (fail) throw new Error('orca down'); return 'ok'; } });
  assert.equal(await swr.get(), 'ok');
  fail = true; t = 20;
  assert.equal(await swr.get(), 'ok');
  await assert.rejects(swr.refresh(), /orca down/);
  assert.equal(swr.peek(), 'ok'); assert.ok(!swr.inflight());
});

test('ADMIN_ASSETS：每個對應檔案都存在，tokens.css 以 text/css 提供且走 no-cache + ETag（兩個入口共用同一張表）', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
  for (const [url, [file]] of Object.entries(ADMIN_ASSETS)) assert.ok(fs.existsSync(path.join(root, file)), `${url} → ${file}`);
  const [file, type] = ADMIN_ASSETS['/ui/tokens.css'];
  const body = fs.readFileSync(path.join(root, file));
  const r = staticResponse(type, body);
  assert.match(r.headers['Content-Type'], /^text\/css/);
  assert.equal(r.headers['Cache-Control'], 'no-cache');
  assert.equal(staticResponse(type, body, r.headers.ETag).status, 304);
  assert.equal(ADMIN_ASSETS['/ui/../devhub.mjs'], undefined);
});

test('ADMIN_ASSETS：index.html 與前端模組 import 的每個模組都有提供（漏登記會 404，整頁空白）', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
  const missing = [];
  const pages = [['/', 'src/ui/index.html'], ...Object.entries(ADMIN_ASSETS).filter(([u]) => u.endsWith('.mjs')).map(([u, [f]]) => [u, f])];
  for (const [url, file] of pages) {
    for (const m of fs.readFileSync(path.join(root, file), 'utf8').matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const dep = path.posix.join(path.posix.dirname(url.endsWith('/') ? `${url}x` : url), m[1]);
      if (!ADMIN_ASSETS[dep]) missing.push(`${file} → ${dep}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('服務編輯器：儲存錯誤自動展開收合區塊並聚焦，區塊數量隨輸入更新（headless Chrome 實測見 commit 說明）', () => {
  const h = readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.match(h, /sv\.error = err\.message; sv\.errRaw = err\.raw; sv\.reveal = true/);
  assert.match(h, /function revealError\(\)[\s\S]*d\.open = true[\s\S]*el\.focus\(\)/);
  assert.match(h, /\$\('#sedit'\)\.addEventListener\('input', \(\) => \{ if \(sv\) updateCounts\(\); \}\)/);
});

test('stepOutcome：blocked 步驟視為未執行並顯示原因', () => {
  const o = stepOutcome({ action: 'start', status: 'blocked', error: 'web 未啟動：依賴 db 未就緒' }, { jobState: 'failed' });
  assert.deepEqual([o.kind, o.text], ['notrun', '未執行：web 未啟動：依賴 db 未就緒']);
});
