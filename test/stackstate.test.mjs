import test from 'node:test';
import assert from 'node:assert/strict';
import { groupButtons, wtOptionList, conflictOptions, claimLines, confirmTwice } from '../src/ui/stackstate.mjs';

const m = (key, status, configured = true) => ({ key, status, configured });

test('groupButtons：全部執行（含佔用）→ 停用的「已全部執行」＋全部重啟', () => {
  const r = groupButtons([m('a', 'running'), m('b', 'occupied')]);
  assert.deepEqual([r.label, r.startDisabled, r.restart], ['已全部執行', true, true]);
});

test('groupButtons：部分執行 → 「啟動其餘（n）」，無重啟', () => {
  const r = groupButtons([m('a', 'running'), m('b', 'stopped'), m('c', 'stopped')]);
  assert.deepEqual([r.label, r.startDisabled, r.restart], ['啟動其餘（2）', false, false]);
});

test('groupButtons：全部停止 → 「全部啟動」；未設定啟動方式者不計；作業中停用', () => {
  const r = groupButtons([m('a', 'stopped'), m('b', 'stopped'), m('x', 'stopped', false)]);
  assert.deepEqual([r.label, r.startDisabled, r.restart], ['全部啟動', false, false]);
  assert.equal(groupButtons([m('a', 'stopped')], { locked: true }).startDisabled, true);
  assert.equal(groupButtons([m('x', 'stopped', false)]).startDisabled, true);
  assert.equal(groupButtons([m('a', 'running'), m('x', 'stopped', false)]).label, '已全部執行');
});

test('wtOptionList：選定的 worktree 已刪除 → 補「已不存在」選項，不改選別的', () => {
  const list = [{ path: '/r', branch: 'main', isMain: true }, { path: '/r-wt', branch: 'feat' }];
  assert.deepEqual(wtOptionList(list, '/r-wt').map((o) => o.missing), [false, false]);
  const o = wtOptionList(list, '/gone/old-wt');
  assert.equal(o.length, 3);
  assert.deepEqual(o[2], { path: '/gone/old-wt', label: 'old-wt（已不存在）', missing: true });
  assert.equal(wtOptionList(list, '').length, 2);
});

import { shouldToggleRow } from '../src/ui/stackstate.mjs';
test('shouldToggleRow：空白處切換；互動元素與選取文字不切換', () => {
  const el = (hit) => ({ closest: (sel) => (hit && sel.includes(hit) ? {} : null) });
  assert.equal(shouldToggleRow(el(null)), true);
  for (const t of ['button', 'select', 'a', 'input', 'label', '[data-no-toggle]']) assert.equal(shouldToggleRow(el(t)), false, t);
  assert.equal(shouldToggleRow(el(null), '選到的文字'), false);
  assert.equal(shouldToggleRow(null), false);
});

test('conflictOptions：worktree 不同 → 預設「切換並重啟」，保留現有為次要選項且文字寫明差異', () => {
  const o = conflictOptions({ current: '/a', wanted: '/b', usedBy: ['s1', 's2'] }, (p) => `wt${p}`);
  assert.deepEqual(o.map((x) => [x.value, x.checked]), [['switch', true], ['keep', false]]);
  assert.match(o[0].label, /切換到 wt\/b 並重啟（影響 s1、s2）/);
  assert.match(o[1].label, /保留 wt\/a/);
});

test('conflictOptions：worktree 相同 → 預設重啟，次要為不重啟', () => {
  const o = conflictOptions({ current: '/a', wanted: '/a', usedBy: ['s1'] });
  assert.deepEqual(o.map((x) => [x.value, x.checked]), [['switch', true], ['keep', false]]);
  assert.match(o[0].label, /^重啟（影響 s1）/);
});

test('wtPickItems：只列該 repo、標出使用中、補已刪除的選定項；保留與補充欄位對到路徑；搜尋分支或路徑', async () => {
  const { wtPickItems } = await import('../src/ui/stackstate.mjs');
  const list = [{ path: '/r', branch: 'main', isMain: true }, { path: '/w/feat-a', branch: 'feature/a' }, { path: '/w/fix', branch: 'fix/b' }];
  const claims = [{ worktree: '/w/fix', label: 'API', actor: 'agent:x', reason: 'PR 1' }];
  const details = { '/w/feat-a': { dirty: true, lastCommitAt: 1000 } };
  const all = wtPickItems(list, '/w/feat-a', { claims, details });
  assert.deepEqual(all.map((x) => [x.branch, x.current, x.isMain, x.dirty, x.lastCommitAt, x.claims.length]),
    [['main', false, true, null, null, 0], ['feature/a', true, false, true, 1000, 0], ['fix/b', false, false, null, null, 1]]);
  assert.deepEqual(wtPickItems(list, '/r', { query: 'FEAT' }).map((x) => x.path), ['/w/feat-a']);
  assert.deepEqual(wtPickItems(list, '/r', { query: '/w/f' }).map((x) => x.path), ['/w/feat-a', '/w/fix']);
  const gone = wtPickItems(list, '/old/wt').at(-1);
  assert.deepEqual([gone.missing, gone.current, gone.branch], [true, true, 'wt（已不存在）']);
});

test('stackSections：依 repo 分段（第一次出現的順序），不需 worktree 的放最後', async () => {
  const { stackSections } = await import('../src/ui/stackstate.mjs');
  const s = stackSections([{ key: 'pg' }, { key: 'b1', repo: 'B', project: 'Bee' }, { key: 'a', repo: 'A', project: 'Ay' }, { key: 'b2', repo: 'B', project: 'Bee' }]);
  assert.deepEqual(s.map((x) => [x.repo, x.project, x.members.map((m) => m.key)]), [['B', 'Bee', ['b1', 'b2']], ['A', 'Ay', ['a']], [null, '', ['pg']]]);
  assert.deepEqual(stackSections([{ key: 'a', repo: 'A' }]).map((x) => x.project), ['A']);
});

test('claimLines：持有者、session、原因、保留與到期時刻、分支、解除方式；舊資料沒有原因顯示未提供', () => {
  const time = (ms) => `T${ms}`;
  const c = { actor: 'agent', session: 's-1', reason: 'PR 1', createdAt: 1, expiresAt: 2 };
  assert.deepEqual(claimLines(c, { actor: 'agent', worktree: 'feat (/w/feat)', time }), [
    'agent', 'Session：s-1', '保留的分支：feat (/w/feat)', '原因：PR 1', '保留於 T1', '到期 T2（到時自動解除）', '解除：服務列或組合卡片的書籤圖示點兩次，或持有者執行 devhub release',
  ]);
  const old = claimLines({ actor: 'agent', createdAt: 1, expiresAt: 2 }, { actor: 'agent', worktree: 'main', time });
  assert.ok(old.includes('未提供原因') && old.includes('到期 T2（到時自動解除）'));
});

test('confirmTwice：第一次只標記、第二次放行並清除；以服務 key 區分、服務列與組合 chip 共用同一份狀態', () => {
  const pending = {};
  assert.equal(confirmTwice(pending, 'api'), false);
  assert.deepEqual(pending, { api: true });
  assert.equal(confirmTwice(pending, 'web'), false, '另一個服務不受影響');
  assert.equal(confirmTwice(pending, 'api'), true);
  assert.deepEqual(pending, { web: true }, '放行後清掉標記，下一次又要重新確認');
  assert.equal(confirmTwice(pending, 'api'), false);
});

test('介面：服務列與組合 chip 的解除保留都走同一個 unclaim()（兩段式確認＋release API）', async () => {
  const html = (await import('node:fs')).readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  assert.equal(html.match(/\/api\/claims\/\$\{encodeURIComponent\(key\)\}\/release/g).length, 1, 'release API 只在一處呼叫');
  assert.match(html, /if \(a === 'unclaim'\) return unclaim\(key\);/);
  assert.match(html, /button\[data-unclaim\]'\); if \(u\) return unclaim\(u\.dataset\.unclaim\)/);
});

import { branchSlots } from '../src/ui/stackstate.mjs';

test('branchSlots：同名同色、結果與順序無關、不超過色票數時不撞色', () => {
  const names = ['main', 'develop', 'feature/a', 'feature/b', 'feature/c', 'fix/x'];
  const a = branchSlots(names), b = branchSlots([...names].reverse().concat('main'));
  assert.deepEqual([...a].sort(), [...b].sort());
  assert.equal(new Set(a.values()).size, 6);
  for (const v of a.values()) assert.ok(v >= 0 && v < 6);
  const many = branchSlots(Array.from({ length: 9 }, (_, i) => `b${i}`));
  assert.equal(many.size, 9);
  assert.equal(new Set([...many.values()].slice(0, 6)).size, 6);
});
