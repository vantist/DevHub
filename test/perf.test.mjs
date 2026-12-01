// 效能相關：一次查完全部監聽者（lsof／netstat 解析）、狀態快照不重疊與操作後立即更新、監聽者快取。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlatform, parseLsofListeners, parseNetstatAll } from '../src/shared/platform.mjs';
import { createSnapshotter, createListenerCache } from '../src/shared/lib.mjs';

const LSOF = 'p100\nn*:3000\nn*:3000\np200\nn127.0.0.1:5411\nn[::1]:5411\np300\nn*:80\n';
const NETSTAT = `  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:80             0.0.0.0:0              LISTENING       4
  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       1234
  TCP    [::]:3000              [::]:0                 LISTENING       1234
  TCP    127.0.0.1:50000        127.0.0.1:3000         ESTABLISHED     999
  UDP    0.0.0.0:5353           *:*                                    77
`;

test('parseLsofListeners：一次輸出對應多個 port，同 pid 去重，支援 IPv6 位址', () => {
  const m = parseLsofListeners(LSOF);
  assert.deepEqual([...m.entries()], [[3000, [100]], [5411, [200]], [80, [300]]]);
});

test('parseNetstatAll：只取遠端 :0 的 TCP 監聽，跳過連線中與 UDP，同 pid 去重', () => {
  assert.deepEqual([...parseNetstatAll(NETSTAT).entries()], [[80, [4]], [3000, [1234]]]);
});

const fakeExec = (out, calls) => (file, args, opts, cb) => { calls.push({ file, args }); cb(null, out, ''); };

test('POSIX listenerMap 只跑一次 lsof（-iTCP -sTCP:LISTEN）；Windows 只跑一次 netstat -ano', async () => {
  const calls = [];
  const p = createPlatform({ platform: 'darwin', execFile: fakeExec(LSOF, calls) });
  assert.equal((await p.listenerMap()).get(5411)[0], 200);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pn']);
  const wcalls = [];
  const w = createPlatform({ platform: 'win32', execFile: fakeExec(NETSTAT, wcalls) });
  assert.deepEqual((await w.listenerMap()).get(3000), [1234]);
  assert.equal(wcalls.length, 1); assert.equal(wcalls[0].file, 'netstat'); assert.deepEqual(wcalls[0].args, ['-ano']);
});

test('POSIX listenerMap：lsof 無結果（exit 1）回傳空 Map，其他錯誤往上拋', async () => {
  const none = createPlatform({ platform: 'linux', execFile: (f, a, o, cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', '') });
  assert.equal((await none.listenerMap()).size, 0);
  const bad = createPlatform({ platform: 'linux', execFile: (f, a, o, cb) => cb(Object.assign(new Error('boom'), { code: 'EACCES' }), '', '') });
  await assert.rejects(bad.listenerMap(), /boom/);
});

const deferred = () => { let resolve; const p = new Promise((r) => { resolve = r; }); return { p, resolve }; };

test('快照：同一時間只有一個 compute；執行中被要求更新只排一次接續更新', async () => {
  let active = 0, maxActive = 0, n = 0;
  const gates = [];
  const snap = createSnapshotter({ compute: async () => { const id = ++n; active++; maxActive = Math.max(maxActive, active); const d = deferred(); gates.push(d); await d.p; active--; return id; } });
  const first = snap.get(); // 首次讀取觸發第 1 次計算
  const a = snap.refresh(), b = snap.refresh(), c = snap.refresh(); // 全部合併成同一個「接續」更新
  gates[0].resolve(); await first;
  await new Promise((r) => setImmediate(r));
  assert.equal(n, 2); gates[1].resolve(); await Promise.all([a, b, c]);
  assert.equal(maxActive, 1);
  assert.equal(await snap.get(), 2);
});

test('快照：get 直接回傳現有值、不觸發計算；tick 在計算中不重疊', async () => {
  let n = 0; const d = deferred();
  const snap = createSnapshotter({ compute: async () => { n++; await d.p; return n; } });
  const p = snap.get(); snap.tick(); snap.tick();
  assert.equal(n, 1);
  d.resolve(); assert.equal(await p, 1);
  assert.equal(await snap.get(), 1); assert.equal(n, 1);
});

test('快照：操作後 invalidate，之後的 get 拿到「操作之後才開始」的計算結果', async () => {
  let world = 'before'; let n = 0;
  const snap = createSnapshotter({ compute: async () => { const seen = world; await new Promise((r) => setImmediate(r)); return `${seen}#${++n}`; } });
  assert.equal(await snap.get(), 'before#1');
  world = 'after'; // 操作改變了世界
  snap.invalidate();
  assert.equal(await snap.get(), 'after#2');
  assert.equal(await snap.get(), 'after#2'); // 不必再算
});

test('快照：invalidate 發生在計算進行中，仍會再算一次；compute 失敗時 get 丟錯、下次成功恢復', async () => {
  let n = 0, fail = false; const gate = deferred();
  const snap = createSnapshotter({ compute: async () => { const id = ++n; if (id === 1) await gate.p; if (fail) throw new Error('設定檔壞了'); return id; } });
  const first = snap.get();
  snap.invalidate(); gate.resolve();
  await first; assert.equal(await snap.get(), 2);
  fail = true; await snap.invalidate(); await assert.rejects(snap.get(), /設定檔壞了/);
  fail = false; await snap.invalidate(); assert.equal(await snap.get(), 4);
});

test('快照：無人讀取超過 idleMs，tick 不再計算', async () => {
  let t = 0, n = 0;
  const snap = createSnapshotter({ compute: async () => ++n, idleMs: 1000, now: () => t });
  await snap.get(); await snap.tick(); await new Promise((r) => setImmediate(r)); assert.equal(n, 2);
  t = 5000; snap.tick(); await new Promise((r) => setImmediate(r)); assert.equal(n, 2);
});

test('監聽者快取：TTL 內共用、同時間只查一次、invalidate 後重查', async () => {
  let t = 0, n = 0;
  const c = createListenerCache({ load: async () => { n++; await new Promise((r) => setImmediate(r)); return new Map([[n, [n]]]); }, ttlMs: 3000, now: () => t });
  await Promise.all([c.get(), c.get(), c.get()]); assert.equal(n, 1);
  t = 2000; await c.get(); assert.equal(n, 1);
  t = 3500; await c.get(); assert.equal(n, 2);
  c.invalidate(); await c.get(); assert.equal(n, 3);
});
