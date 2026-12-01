import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRestartAt, nextRestartAt, dueRestarts, editRestartAt, createScheduler, hhmmOf, RESTART_GRACE_MS } from '../src/server/schedule.mjs';
import { validateService } from '../src/server/svc.mjs';

const at = (h, m = 0, s = 0, d = 15) => new Date(2026, 5, d, h, m, s).getTime(); // 本機時間 2026-06-15

test('normalizeRestartAt：補零、去重、排序；未設與空清單＝undefined', () => {
  assert.deepEqual(normalizeRestartAt(['13:30', '4:00', '04:00', ' 23:59 ']), ['04:00', '13:30', '23:59']);
  assert.equal(normalizeRestartAt(undefined), undefined);
  assert.equal(normalizeRestartAt([]), undefined);
  assert.equal(normalizeRestartAt(''), undefined);
});

test('normalizeRestartAt：格式錯誤、超出範圍、非陣列、過多都丟清楚的錯', () => {
  for (const bad of [['24:00'], ['12:60'], ['1230'], ['12:5'], [1230], [null], ['a'], ['04:00:00']]) assert.throws(() => normalizeRestartAt(bad), /HH:MM/, JSON.stringify(bad));
  assert.throws(() => normalizeRestartAt('04:00'), /清單/);
  assert.throws(() => normalizeRestartAt(Array.from({ length: 25 }, (_, i) => `${String(i % 24).padStart(2, '0')}:${i < 24 ? '00' : '30'}`)), /最多 24/);
});

test('nextRestartAt：今天尚未到的下一個；都過了就是明天第一個；剛好等於現在算過了；沒設回傳 null', () => {
  const t = ['04:00', '13:30'];
  assert.equal(nextRestartAt(t, at(3)), at(4));
  assert.equal(nextRestartAt(t, at(4)), at(13, 30), '嚴格晚於現在');
  assert.equal(nextRestartAt(t, at(14)), at(4, 0, 0, 16));
  assert.equal(nextRestartAt(['00:00'], at(23, 59)), at(0, 0, 0, 16));
  assert.equal(nextRestartAt(undefined, at(1)), null);
  assert.equal(nextRestartAt([], at(1)), null);
});

test('dueRestarts：(from, to] 內的時間點，含跨日；from 本身不算、to 本身算', () => {
  const t = ['04:00', '13:30'];
  assert.deepEqual(dueRestarts(t, at(3, 59, 30), at(4, 0, 30)), [at(4)]);
  assert.deepEqual(dueRestarts(t, at(4), at(4, 1)), [], 'from 本身已處理過');
  assert.deepEqual(dueRestarts(t, at(3, 59), at(4)), [at(4)]);
  assert.deepEqual(dueRestarts(['23:59', '00:00'], at(23, 58), at(0, 1, 0, 16)), [at(23, 59), at(0, 0, 0, 16)], '跨午夜');
  assert.deepEqual(dueRestarts(t, at(5), at(6)), []);
  assert.deepEqual(dueRestarts(undefined, at(1), at(9)), []);
  assert.deepEqual(dueRestarts(t, at(9), at(1)), [], 'to 早於 from');
});

test('editRestartAt：set／add／remove／clear；add 與 remove 冪等並回報被忽略的項目', () => {
  assert.deepEqual(editRestartAt(['04:00'], 'add', ['13:30', '4:00']), { restartAt: ['04:00', '13:30'], added: ['13:30'], removed: [], ignored: ['04:00'] });
  assert.deepEqual(editRestartAt(undefined, 'add', ['13:30']).restartAt, ['13:30']);
  assert.deepEqual(editRestartAt(['04:00', '13:30'], 'remove', ['13:30', '09:00']), { restartAt: ['04:00'], added: [], removed: ['13:30'], ignored: ['09:00'] });
  assert.equal(editRestartAt(['04:00'], 'remove', ['04:00']).restartAt, undefined, '移除最後一個＝清空（不留空陣列）');
  assert.deepEqual(editRestartAt(['04:00', '05:00'], 'set', ['05:00', '06:00']), { restartAt: ['05:00', '06:00'], added: ['06:00'], removed: ['04:00'], ignored: [] });
  assert.deepEqual(editRestartAt(['04:00'], 'clear'), { restartAt: undefined, added: [], removed: ['04:00'], ignored: [] });
  assert.throws(() => editRestartAt(['04:00'], 'add', []), /至少一個/);
  assert.throws(() => editRestartAt(['04:00'], 'add', ['25:00']), /HH:MM/);
  assert.throws(() => editRestartAt(['04:00'], 'zap', ['05:00']), /mode/);
});

test('validateService：restartAt 標準化後存入；程序與容器都可設；未設不寫入；格式錯誤擋下', () => {
  const base = { key: 'api', path: '/api', port: 5001, cwd: '.', cmd: 'x', repo: '' };
  assert.deepEqual(validateService({}, { ...base, restartAt: ['13:30', '4:00'] }, { isNew: true }).restartAt, ['04:00', '13:30']);
  assert.ok(!('restartAt' in validateService({}, { ...base, restartAt: [] }, { isNew: true })));
  assert.ok(!('restartAt' in validateService({}, base, { isNew: true })));
  assert.deepEqual(validateService({}, { key: 'db', kind: 'container', container: 'pg', image: 'postgres', port: 5432, restartAt: ['03:00'] }, { isNew: true }).restartAt, ['03:00']);
  assert.throws(() => validateService({}, { ...base, restartAt: ['7pm'] }, { isNew: true }), /restartAt.*HH:MM/);
});

/** 假時鐘與假副作用的排程器。 */
function harness({ clock, svcs = { api: { restartAt: ['04:00'] } }, runningMap = { api: { worktree: '/w' } }, claims = {}, failOn } = {}) {
  const calls = [], recs = [], ctl = { now: clock };
  const s = createScheduler({
    now: () => ctl.now, services: () => svcs,
    running: async (k) => runningMap[k] ?? null, claimOf: (k) => claims[k] ?? null,
    restart: async (k, _svc, t) => { calls.push([k, t.worktree]); if (failOn === k) throw new Error('boom'); },
    record: (r) => recs.push(r),
  });
  return { s, calls, recs, ctl };
}

test('排程器：到點時重啟執行中的服務並記錄；同一個時間點只執行一次', async () => {
  const h = harness({ clock: at(3, 59, 40) });
  await h.s.tick(); assert.equal(h.calls.length, 0);
  h.ctl.now = at(4, 0, 10); await h.s.tick();
  h.ctl.now = at(4, 0, 40); await h.s.tick();
  h.ctl.now = at(4, 5); await h.s.tick();
  assert.deepEqual(h.calls, [['api', '/w']]);
  assert.equal(h.recs.length, 1);
  assert.deepEqual([h.recs[0].action, h.recs[0].ok, hhmmOf(h.recs[0].at), h.recs[0].worktree], ['restart', true, '04:00', '/w']);
});

test('排程器：停止中的服務不啟動、也不記錄', async () => {
  const h = harness({ clock: at(3, 59, 50), runningMap: {} });
  h.ctl.now = at(4, 0, 10); await h.s.tick();
  assert.deepEqual([h.calls, h.recs], [[], []]);
});

test('排程器：被保留的服務略過並記錄保留者（不重啟）', async () => {
  const h = harness({ clock: at(3, 59, 50), claims: { api: { actor: 'agent:x', service: 'api', expiresAt: at(5) } } });
  h.ctl.now = at(4, 0, 10); await h.s.tick();
  assert.equal(h.calls.length, 0);
  assert.deepEqual([h.recs[0].action, h.recs[0].ok, h.recs[0].claim.actor], ['skip', true, 'agent:x']);
});

test('排程器：重啟失敗記錄原因，不影響同一輪其他服務', async () => {
  const h = harness({ clock: at(3, 59, 50), svcs: { a: { restartAt: ['04:00'] }, b: { restartAt: ['04:00'] } }, runningMap: { a: { worktree: '/a' }, b: { worktree: '/b' } }, failOn: 'a' });
  h.ctl.now = at(4, 0, 10); await h.s.tick();
  assert.deepEqual(h.calls.map((c) => c[0]).sort(), ['a', 'b']);
  const by = Object.fromEntries(h.recs.map((r) => [r.key, r]));
  assert.deepEqual([by.a.ok, by.a.error, by.b.ok], [false, 'boom', true]);
});

test('排程器：錯過的時間不補跑（睡眠、devhub 沒在跑）——超過寬限的排程點直接略過', async () => {
  const h = harness({ clock: at(3, 59, 50) });
  await h.s.tick();
  h.ctl.now = at(9, 0); await h.s.tick(); // 睡到 09:00 才醒來
  assert.equal(h.calls.length, 0, '04:00 已錯過超過寬限，不補跑');
  h.ctl.now = at(9, 0, 30); await h.s.tick();
  const late = harness({ clock: at(3, 0) });
  late.ctl.now = at(4, 0, 0) + RESTART_GRACE_MS - 1000; await late.s.tick();
  assert.equal(late.calls.length, 1, '寬限內才醒來仍執行');
  const miss = harness({ clock: at(3, 0) });
  miss.ctl.now = at(4, 0, 0) + RESTART_GRACE_MS + 1000; await miss.s.tick();
  assert.equal(miss.calls.length, 0, '超過寬限不補跑');
});

test('排程器：啟動時以當下為起點（devhub 沒在跑期間的時間點不補跑）；一天多個時間各自執行', async () => {
  const h = harness({ clock: at(4, 0, 30), svcs: { api: { restartAt: ['04:00', '13:30'] } } });
  await h.s.tick(); assert.equal(h.calls.length, 0, '04:00 在 devhub 啟動前，不補跑');
  h.ctl.now = at(13, 30, 5); await h.s.tick();
  assert.equal(h.calls.length, 1);
  assert.equal(hhmmOf(h.recs[0].at), '13:30');
});

test('排程器：重啟進行中的下一輪不會重複執行同一個時間點；讀不到設定那輪略過、之後恢復', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const calls = [], ctl = { now: at(3, 59, 50), bad: false };
  const s = createScheduler({ now: () => ctl.now, services: () => { if (ctl.bad) throw new Error('設定壞掉'); return { api: { restartAt: ['04:00'] } }; }, running: async () => ({ worktree: '/w' }), claimOf: () => null, restart: async () => { calls.push(1); await gate; }, record: () => {} });
  ctl.now = at(4, 0, 5); const first = s.tick();
  ctl.now = at(4, 0, 35); await s.tick();
  assert.equal(calls.length, 1);
  release(); await first;
  ctl.bad = true; ctl.now = at(4, 1); await s.tick();
  ctl.bad = false; ctl.now = at(4, 1, 30); await s.tick();
  assert.equal(calls.length, 1);
});
