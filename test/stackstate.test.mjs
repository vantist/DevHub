import test from 'node:test';
import assert from 'node:assert/strict';
import { groupButtons, wtOptionList } from '../stackstate.mjs';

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

import { shouldToggleRow } from '../stackstate.mjs';
test('shouldToggleRow：空白處切換；互動元素與選取文字不切換', () => {
  const el = (hit) => ({ closest: (sel) => (hit && sel.includes(hit) ? {} : null) });
  assert.equal(shouldToggleRow(el(null)), true);
  for (const t of ['button', 'select', 'a', 'input', 'label', '[data-no-toggle]']) assert.equal(shouldToggleRow(el(t)), false, t);
  assert.equal(shouldToggleRow(el(null), '選到的文字'), false);
  assert.equal(shouldToggleRow(null), false);
});
