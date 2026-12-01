import test from 'node:test';
import assert from 'node:assert/strict';
import { groupButtons, wtOptionList, conflictOptions } from '../src/ui/stackstate.mjs';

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
