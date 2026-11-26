import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCaddyfile, dedupeRoutes, expandStack, planStart, runStart, planStop, runStop, protectedHolder, projectNameFromRemote, serviceLabel, parseRemote, parseGitlabName, fetchGitlabName, resolveProjectName, compareServices, groupServices, applyStackEdit, deleteStack, writeJsonAtomic } from '../lib.mjs';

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

test('runStart：依序啟動，前一個 UP 才起下一個', async () => {
  const d = fakeDeps();
  const plan = planStart({ keys: ['a', 'b'], want: { a: '/w', b: '/w' }, running: {} });
  assert.equal((await runStart(plan, d)).ok, true);
  assert.deepEqual(d.calls, ['start:a', 'up:a', 'start:b', 'up:b']);
});

test('runStart：restart 先停再起；失敗即停止後續', async () => {
  const d = fakeDeps({ failOn: 'b' });
  const plan = planStart({ keys: ['a', 'b', 'c'], want: { a: '/n', b: '/n', c: '/n' }, running: { a: '/o' } });
  const r = await runStart(plan, d);
  assert.deepEqual(d.calls, ['stop:a', 'start:a', 'up:a', 'start:b', 'up:b']);
  assert.equal(r.ok, false);
  assert.equal(r.failed, 'b');
  assert.equal(r.results.length, 2);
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
