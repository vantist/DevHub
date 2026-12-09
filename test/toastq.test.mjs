import test from 'node:test';
import assert from 'node:assert/strict';
import { createQueue, parseHistory, readStored, writeStored, dayGroups, sourceOfActor, MAX_VISIBLE, MAX_HISTORY, DURATION } from '../src/ui/toastq.mjs';

const clock = (t0 = 1_000_000) => { const c = { t: t0, now: () => c.t, adv: (ms) => (c.t += ms) }; return c; };
const mk = (o = {}) => { const c = clock(); return { c, q: createQueue({ now: c.now, ...o }) }; };
const msgs = (q) => q.visible().map((v) => v.item.msg);

test('堆疊：新提示不蓋掉舊的，最新在最上面', () => {
  const { q } = mk();
  q.push({ msg: 'a' }); q.push({ msg: 'b' });
  assert.deepEqual(msgs(q), ['b', 'a']);
  assert.equal(q.overflow(), 0);
});

test('上限：只顯示 MAX_VISIBLE 則，其餘收成「還有 N 則」且都在歷史裡', () => {
  const { q } = mk();
  for (let i = 1; i <= 5; i++) q.push({ msg: `m${i}` });
  assert.equal(q.visible().length, MAX_VISIBLE);
  assert.deepEqual(msgs(q), ['m5', 'm4', 'm3']);
  assert.equal(q.overflow(), 2);
  assert.equal(q.history().length, 5);
  q.dismiss(q.visible()[0].item.id); // 關掉一則，被擠出去的遞補
  assert.deepEqual(msgs(q), ['m4', 'm3', 'm2']);
  assert.equal(q.overflow(), 1);
});

test('各自倒數：先到期的先消失，其他不受影響', () => {
  const { c, q } = mk();
  q.push({ msg: 'a', ms: 1000 }); c.adv(600); q.push({ msg: 'b', ms: 1000 });
  c.adv(400); assert.deepEqual(q.expire().length, 1); assert.deepEqual(msgs(q), ['b']);
  c.adv(599); assert.equal(q.expire().length, 0);
  c.adv(1); assert.equal(q.expire().length, 1); assert.deepEqual(msgs(q), []);
  assert.equal(q.nextDeadline(), null);
});

test('錯誤沒有期限，要手動關閉；成功提示照常到期', () => {
  const { c, q } = mk();
  const e = q.push({ msg: 'boom', level: 'error' }); q.push({ msg: 'ok' });
  c.adv(DURATION.detail * 10); q.expire();
  assert.deepEqual(msgs(q), ['boom']);
  q.dismiss(e.id); assert.deepEqual(msgs(q), []);
  assert.equal(q.history().length, 2); // 關掉提示不影響歷史
});

test('暫停：滑鼠移入／焦點時停住倒數，離開後從剩餘時間繼續', () => {
  const { c, q } = mk();
  const a = q.push({ msg: 'a', ms: 1000 });
  c.adv(400); q.pause(a.id);
  c.adv(5000); assert.equal(q.expire().length, 0); assert.equal(q.nextDeadline(), null);
  q.resume(a.id); assert.equal(q.nextDeadline(), c.t + 600);
  c.adv(600); assert.equal(q.expire().length, 1);
});

test('被擠到「還有 N 則」的提示不倒數，輪到顯示才開始', () => {
  const { c, q } = mk();
  q.push({ msg: 'old', ms: 1000 });
  for (let i = 0; i < 3; i++) q.push({ msg: `n${i}`, ms: 60_000 }); // old 被擠出可見範圍
  c.adv(5000); q.expire();
  assert.equal(q.overflow(), 1); // old 沒有因為時間過了而消失
  q.dismiss(q.visible()[0].item.id); // 空出位置，old 遞補並重新開始倒數
  assert.ok(msgs(q).includes('old'));
  assert.equal(q.expire().length, 0);
  c.adv(1000); assert.equal(q.expire().length, 1);
});

test('歷史上限：超過 MAX_HISTORY 丟掉最舊的', () => {
  const { q } = mk({ maxHistory: 5 });
  for (let i = 1; i <= 8; i++) q.push({ msg: `m${i}` });
  assert.deepEqual(q.history().map((i) => i.msg), ['m8', 'm7', 'm6', 'm5', 'm4']);
  assert.equal(MAX_HISTORY, 100);
});

test('已讀：未讀數、開啟中的新通知直接已讀、全部已讀、清除', () => {
  const { q } = mk();
  q.push({ msg: 'a' }); q.push({ msg: 'b' });
  assert.equal(q.unread(), 2);
  q.setOpen(true); assert.equal(q.unread(), 0);
  q.push({ msg: 'c' }); assert.equal(q.unread(), 0);
  q.setOpen(false); q.push({ msg: 'd' }); assert.equal(q.unread(), 1);
  q.markAllRead(); assert.equal(q.unread(), 0);
  q.clear(); assert.deepEqual(q.history(), []); assert.equal(q.visible().length, 0);
});

test('來源、操作者、明細隨歷史保留；不合法的來源退回 ui', () => {
  const { q } = mk();
  const it = q.push({ msg: 'x', src: 'mcp', by: 'Claude Code', lines: [{ kind: 'ok', label: 'a', text: 'b' }] });
  assert.equal(it.src, 'mcp'); assert.equal(it.by, 'Claude Code'); assert.equal(it.lines[0].text, 'b');
  assert.equal(q.push({ msg: 'y', src: 'weird' }).src, 'ui');
  assert.equal(sourceOfActor('mcp:claude'), 'mcp'); assert.equal(sourceOfActor('agent:x'), 'cli'); assert.equal(sourceOfActor('ui'), 'ui');
});

test('onSave 只在歷史改變時呼叫，暫停／關閉提示不寫入', () => {
  let saves = 0; const { q } = mk({ onSave: () => saves++ });
  const a = q.push({ msg: 'a' }); assert.equal(saves, 1);
  q.pause(a.id); q.resume(a.id); q.dismiss(a.id); assert.equal(saves, 1);
  q.markAllRead(); assert.equal(saves, 2);
});

test('parseHistory：壞資料不丟例外，去重、排序、截斷、欄位整理', () => {
  assert.deepEqual(parseHistory('not json'), []); assert.deepEqual(parseHistory('{"a":1}'), []); assert.deepEqual(parseHistory(null), []);
  const raw = JSON.stringify([{ id: 'a', at: 1, msg: 'old' }, { id: 'b', at: 3, msg: 'new', src: 'x', level: 'error' }, { id: 'b', at: 9, msg: 'dup' }, { id: 'c', at: 2 }, null, { id: 'd', at: 2, msg: 'mid', read: true }]);
  const h = parseHistory(raw);
  assert.deepEqual(h.map((i) => i.id), ['b', 'd', 'a']);
  assert.equal(h[0].src, 'ui'); assert.equal(h[0].level, 'error'); assert.equal(h[1].read, true);
  assert.equal(parseHistory(JSON.stringify(Array.from({ length: 150 }, (_, i) => ({ id: `i${i}`, at: i, msg: 'm' })))).length, MAX_HISTORY);
});

test('localStorage 壞掉（讀取或寫入丟例外）不影響使用', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
    assert.deepEqual(readStored(bad), []); assert.equal(writeStored(bad, []), false);
    assert.deepEqual(readStored(undefined), []);
  } finally { console.warn = warn; }
  const mem = new Map(); const ok = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const { q } = mk({ onSave: (items) => writeStored(ok, items) });
  q.push({ msg: 'saved', src: 'cli' });
  assert.deepEqual(readStored(ok).map((i) => [i.msg, i.src]), [['saved', 'cli']]);
});

test('adopt：另一個分頁的歷史取代本頁，仍在顯示的提示只保留歷史裡有的', () => {
  const { q } = mk(); const a = q.push({ msg: 'a' }); q.push({ msg: 'b' });
  q.adopt(q.history().filter((i) => i.id !== a.id));
  assert.deepEqual(msgs(q), ['b']);
});

test('dayGroups：依本地日期分今天／昨天／其他', () => {
  const now = new Date(2026, 11, 9, 12).getTime(), at = (d, h) => new Date(2026, 11, d, h).getTime();
  const items = [{ id: '1', at: at(9, 11) }, { id: '2', at: at(9, 1) }, { id: '3', at: at(8, 23) }, { id: '4', at: at(1, 5) }];
  assert.deepEqual(dayGroups(items, now).map((g) => [g.key, g.items.length]), [['today', 2], ['yesterday', 1], ['2026-12-01', 1]]);
});
