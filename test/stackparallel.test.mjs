// 組合／專案啟停的依賴圖平行排程（lib.mjs 層，假 deps）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { runStart, runRestart, runStop, runGraph, stackConcurrency, planStart, planRestart } from '../src/shared/lib.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const graph = (g) => (k) => g[k] || [];

/** 假 deps：每步耗時 ms，記錄事件與目前／最大同時進行數。 */
function fake({ ms = 20, fail = [], dependsOn, limit } = {}) {
  const ev = [], t = { cur: 0, max: 0 };
  const track = async (name, k, fn) => { ev.push(`${name}:${k}`); t.cur++; t.max = Math.max(t.max, t.cur); await sleep(ms); t.cur--; if (fn) fn(); };
  return {
    ev, t, dependsOn, limit,
    start: (k) => track('start', k),
    stop: (k) => track('stop', k).then(() => { if (fail.includes(`stop:${k}`)) throw new Error(`${k} 停不掉`); }),
    waitUp: async (k) => { ev.push(`up:${k}`); if (fail.includes(k)) throw new Error(`${k} 逾時`); },
  };
}
const startPlan = (...keys) => planStart({ keys, want: {}, running: {} });
const idx = (ev, e) => ev.indexOf(e);

test('無依賴：全部同時開始（同時進行數＝成員數）', async () => {
  const d = fake({ limit: 10 });
  const t0 = Date.now();
  const r = await runStart(startPlan('a', 'b', 'c'), d);
  assert.equal(r.ok, true);
  assert.equal(d.t.max, 3);
  assert.deepEqual(d.ev.slice(0, 3), ['start:a', 'start:b', 'start:c']); // 三個都在任何一個 UP 前開始
  assert.ok(Date.now() - t0 < 55, '總時間接近單一成員，而非三者相加');
});

test('鏈狀依賴：a→b→c 依序，前一個 UP 才起下一個', async () => {
  const d = fake({ dependsOn: graph({ b: ['a'], c: ['b'] }) });
  assert.equal((await runStart(startPlan('a', 'b', 'c'), d)).ok, true);
  assert.deepEqual(d.ev, ['start:a', 'up:a', 'start:b', 'up:b', 'start:c', 'up:c']);
  assert.equal(d.t.max, 1);
});

test('菱形依賴：d 依賴 b、c，b、c 依賴 a；b 與 c 同時、d 最後', async () => {
  const d = fake({ dependsOn: graph({ b: ['a'], c: ['a'], d: ['b', 'c'] }) });
  const r = await runStart(startPlan('a', 'b', 'c', 'd'), d);
  assert.equal(r.ok, true);
  assert.equal(d.t.max, 2);
  assert.ok(idx(d.ev, 'start:b') < idx(d.ev, 'up:b') && idx(d.ev, 'start:c') < idx(d.ev, 'up:b'), 'b、c 同時進行');
  assert.ok(idx(d.ev, 'up:a') < idx(d.ev, 'start:b'));
  assert.ok(idx(d.ev, 'up:b') < idx(d.ev, 'start:d') && idx(d.ev, 'up:c') < idx(d.ev, 'start:d'));
});

test('「依賴達成即可開始」：慢的 x 不拖住只依賴 a 的 b', async () => {
  const slow = { start: async (k) => { d.ev.push(`start:${k}`); await sleep(k === 'x' ? 80 : 5); }, stop: async () => {}, waitUp: async (k) => { d.ev.push(`up:${k}`); }, ev: [], dependsOn: graph({ b: ['a'] }) };
  const d = slow;
  await runStart(startPlan('x', 'a', 'b'), d);
  assert.ok(idx(d.ev, 'up:b') < idx(d.ev, 'up:x'), 'b 在慢的 x 就緒前已完成（不是分層等待）');
});

test('失敗只擋下游（直接與間接），不相關的照常完成', async () => {
  const d = fake({ fail: ['b'], dependsOn: graph({ b: ['a'], c: ['b'], d: ['c'], e: ['a'] }) });
  const r = await runStart(startPlan('a', 'b', 'c', 'd', 'e'), d);
  assert.equal(r.ok, false);
  assert.deepEqual([r.failed, r.failedKeys, r.blocked], ['b', ['b'], ['c', 'd']]);
  assert.match(r.error, /b 逾時/);
  assert.deepEqual(r.results.map((x) => [x.key, x.ok, !!x.blocked]), [['a', true, false], ['b', false, false], ['c', false, true], ['d', false, true], ['e', true, false]]);
  assert.match(r.results[2].error, /依賴 b/);
  assert.ok(!d.ev.includes('start:c') && !d.ev.includes('start:d'));
  assert.ok(d.ev.includes('up:e'));
});

test('並行上限：同時進行數不超過 limit；limit=1 即舊的逐一行為', async () => {
  for (const limit of [1, 2, 3]) {
    const d = fake({ limit });
    const r = await runStart(startPlan('a', 'b', 'c', 'd', 'e', 'f'), d);
    assert.equal(r.ok, true);
    assert.equal(d.t.max, limit);
  }
  const d1 = fake({ limit: 1 });
  await runStart(startPlan('a', 'b'), d1);
  assert.deepEqual(d1.ev, ['start:a', 'up:a', 'start:b', 'up:b']);
});

test('stackConcurrency：未設、0、非法值＝預設 4；正整數照用', () => {
  assert.equal(stackConcurrency({}), 4);
  assert.equal(stackConcurrency({ stackConcurrency: 0 }), 4);
  assert.equal(stackConcurrency({ stackConcurrency: -2 }), 4);
  assert.equal(stackConcurrency({ stackConcurrency: 'x' }), 4);
  assert.equal(stackConcurrency({ stackConcurrency: 1.5 }), 4);
  assert.equal(stackConcurrency({ stackConcurrency: 1 }), 1);
  assert.equal(stackConcurrency({ stackConcurrency: 8 }), 8);
});

test('停止：下游先停、同層平行；單一失敗不中斷其餘', async () => {
  const d = fake({ dependsOn: graph({ b: ['a'], c: ['a'], d: ['b'] }) });
  const r = await runStop({ stop: ['d', 'c', 'b', 'a'] }, d);
  assert.equal(r.ok, true);
  assert.ok(idx(d.ev, 'stop:d') < idx(d.ev, 'stop:b') && idx(d.ev, 'stop:b') < idx(d.ev, 'stop:a') && idx(d.ev, 'stop:c') < idx(d.ev, 'stop:a'));
  assert.ok(idx(d.ev, 'stop:c') < idx(d.ev, 'stop:b') + 1 && d.t.max === 2, 'd 與 c 同時停');
  const bad = fake({ fail: ['stop:b'], dependsOn: graph({ b: ['a'] }) });
  const r2 = await runStop({ stop: ['b', 'a', 'z'] }, bad);
  assert.deepEqual([r2.ok, r2.failed], [false, [{ key: 'b', error: 'b 停不掉' }]]);
  assert.deepEqual(bad.ev.filter((e) => e.startsWith('stop:')).sort(), ['stop:a', 'stop:b', 'stop:z']);
});

test('重啟：下游先停、上游後啟動；停止失敗只擋相關成員', async () => {
  const dependsOn = graph({ web: ['api'], api: ['db'] });
  const plan = planRestart({ keys: ['db', 'api', 'web', 'cache'], want: {}, running: { db: '/w', api: '/w', web: '/w', cache: '/w' } });
  const d = fake({ dependsOn });
  const r = await runRestart(plan, d);
  assert.equal(r.ok, true);
  const o = (e) => idx(d.ev, e);
  assert.ok(o('stop:web') < o('stop:api') && o('stop:api') < o('stop:db'));
  assert.ok(o('up:db') < o('start:api') && o('up:api') < o('start:web'));
  assert.ok(Math.max(...['web', 'api', 'db', 'cache'].map((k) => o(`stop:${k}`))) < Math.min(...['db', 'cache'].map((k) => o(`start:${k}`))), '停止階段全部結束才開始啟動');

  const bad = fake({ dependsOn, fail: ['stop:api'] });
  const r2 = await runRestart(plan, bad);
  assert.equal(r2.ok, false);
  assert.deepEqual([r2.failedKeys, r2.blocked], [['api'], ['db', 'web']]);
  assert.ok(bad.ev.includes('start:cache'), '不相關的 cache 照常重啟');
  assert.ok(!bad.ev.some((e) => ['start:api', 'start:db', 'start:web'].includes(e)));
});

test('重啟：停止全部成功後啟動失敗，只擋下游', async () => {
  const dependsOn = graph({ web: ['api'], api: ['db'] });
  const plan = planRestart({ keys: ['db', 'api', 'web', 'cache'], want: {}, running: { db: '/w', api: '/w', web: '/w', cache: '/w' } });
  const d = fake({ dependsOn, fail: ['api'] });
  const r = await runRestart(plan, d);
  assert.equal(r.ok, false);
  assert.deepEqual([r.failedKeys, r.blocked], [['api'], ['web']]);
  assert.ok(d.ev.includes('up:db') && d.ev.includes('start:cache'), '上游與不相關成員照常重啟');
  assert.ok(!d.ev.includes('start:web'));
});

test('runGraph：循環不會卡住，標為 blocked', async () => {
  const out = await runGraph(['a', 'b'], { dependsOn: graph({ a: ['b'], b: ['a'] }), run: async () => {} });
  assert.deepEqual([...out.values()].map((v) => v.blocked), [true, true]);
});
