import test from 'node:test';
import assert from 'node:assert/strict';
import { diffState, createNotifier, parsePrefs, notifySupport, notifyTestMessage, DEFAULT_PREFS, KINDS, DEBOUNCE_MS } from '../src/ui/notify.mjs';

const svc = (key, o = {}) => ({ key, label: key, status: 'running', ...o });
const snap = (services, extra = {}) => ({ services, stacks: {}, jobs: {}, ...extra });
const kinds = (evs) => evs.map((e) => e.kind);

test('diffState：第一次（prev 為 null）與狀態未變都不產生事件', () => {
  assert.deepEqual(diffState(null, snap([svc('a')])), []);
  assert.deepEqual(diffState(snap([svc('a')]), snap([svc('a')])), []);
});

test('diffState：執行中 → 停止且沒人操作＝意外停止；有人停止（lastOp 變了）或停止中不算', () => {
  const p = snap([svc('a', { lastOp: { actor: 'ui', op: 'start', at: 1 } })]);
  assert.deepEqual(kinds(diffState(p, snap([svc('a', { status: 'stopped', lastOp: { actor: 'ui', op: 'start', at: 1 } })]))), ['crash']);
  assert.deepEqual(diffState(p, snap([svc('a', { status: 'stopped', lastOp: { actor: 'agent:x', op: 'stop', at: 2 } })])), []);
  assert.deepEqual(diffState(p, snap([svc('a', { status: 'stopping' })])), []);
  assert.deepEqual(diffState(snap([svc('a', { status: 'stopped' })]), snap([svc('a', { status: 'stopped' })])), []);
});

test('diffState：healthy ↔ unhealthy 通知；starting 不算；自己剛操作（ui、30 秒內）不通知', () => {
  const at = (h, op) => snap([svc('a', { health: h, ...(op ? { lastOp: op } : {}) })]);
  const e = diffState(at('healthy'), at('unhealthy'), 1000);
  assert.equal(e[0].kind, 'health'); assert.match(e[0].title, /不健康/);
  assert.match(diffState(at('unhealthy'), at('healthy'), 1000)[0].title, /恢復/);
  assert.deepEqual(diffState(at('starting'), at('healthy'), 1000), []);
  assert.deepEqual(diffState(at('healthy'), at('starting'), 1000), []);
  const own = { actor: 'ui', op: 'restart', at: 900 };
  assert.deepEqual(diffState(at('healthy'), at('unhealthy', own), 1000), []); // 自己剛重啟
  assert.equal(diffState(at('healthy'), at('unhealthy', { ...own, at: 1000 - 31_000 }), 1000).length, 1); // 已超過 30 秒
  assert.equal(diffState(at('healthy'), at('unhealthy', { actor: 'agent:x', op: 'restart', at: 900 }), 1000).length, 1); // agent 操作仍通知
});

test('diffState：建置結束、組合全部就緒、新版', () => {
  assert.deepEqual(kinds(diffState(snap([svc('a', { building: { i: 0, n: 1 } })]), snap([svc('a')]))), ['build']);
  const st = { s1: { members: ['a', 'b'] } };
  const p = { ...snap([svc('a'), svc('b', { status: 'stopped' })]), stacks: st };
  const n = { ...snap([svc('a'), svc('b')]), stacks: st };
  const e = diffState(p, n); assert.deepEqual(kinds(e), ['stackReady']); assert.equal(e[0].key, 'stack:s1');
  assert.deepEqual(diffState(n, n), []); // 已經全部就緒不重複
  const u = (o) => snap([], { update: { enabled: true, ...o } });
  assert.deepEqual(kinds(diffState(u({ updateAvailable: false }), u({ updateAvailable: true, remote: '1.0.0' }))), ['update']);
  assert.deepEqual(diffState(u({ updateAvailable: true, remote: '1.0.0' }), u({ updateAvailable: true, remote: '1.0.0' })), []);
  assert.equal(diffState(u({ updateAvailable: true, remote: '1.0.0' }), u({ updateAvailable: true, remote: '1.1.0' })).length, 1);
  assert.deepEqual(diffState(snap([]), u({ updateAvailable: true, remote: '1.0.0' })), []); // 頁面剛載入、尚未取得版本資訊
});

test('diffState：job 失敗只報一次（含啟動失敗、依賴未就緒、requires 不符的錯誤文字）', () => {
  const j = (o) => snap([], { jobs: { '專案：x': { id: 1, ...o } } });
  const e = diffState(j({ state: 'running' }), j({ state: 'failed', error: 'db 未就緒' }));
  assert.deepEqual(kinds(e), ['startFail']); assert.match(e[0].body, /db 未就緒/);
  assert.deepEqual(diffState(j({ state: 'failed' }), j({ state: 'failed' })), []);
  assert.deepEqual(diffState(j({ state: 'running' }), j({ state: 'done' })), []);
});

const on = { ...DEFAULT_PREFS, enabled: true };
const evt = (kind, key = 'a') => ({ kind, key, title: 't', body: '' });

test('createNotifier：前景不通知、偏好關閉不通知、種類被取消不通知', () => {
  const n = createNotifier();
  assert.deepEqual(n.handle([evt('crash')], { prefs: on, hidden: false, now: 0 }), []);
  assert.deepEqual(n.handle([evt('crash')], { prefs: DEFAULT_PREFS, hidden: true, now: 0 }), []);
  assert.deepEqual(n.handle([evt('health')], { prefs: { ...on, kinds: { ...on.kinds, health: false } }, hidden: true, now: 0 }), []);
  assert.equal(n.handle([evt('crash')], { prefs: on, hidden: true, now: 0 }).length, 1);
});

test('createNotifier：同一服務去抖動，合併成最後一則並在到期後 flush；tag 依服務固定', () => {
  const n = createNotifier(); const c = (now) => ({ prefs: on, hidden: true, now });
  const [first] = n.handle([evt('health', 'a')], c(0));
  assert.equal(first.tag, 'devhub:a');
  assert.deepEqual(n.handle([{ ...evt('health', 'a'), title: '中間' }], c(1000)), []);
  assert.deepEqual(n.handle([{ ...evt('crash', 'a'), title: '最後' }], c(2000)), []);
  assert.equal(n.handle([evt('crash', 'b')], c(2000)).length, 1); // 別的服務不受影響
  assert.deepEqual(n.flush(c(DEBOUNCE_MS - 1)), []);
  const out = n.flush(c(DEBOUNCE_MS));
  assert.equal(out.length, 1); assert.equal(out[0].title, '最後');
  assert.deepEqual(n.flush(c(DEBOUNCE_MS * 3)), []);
});

test('createNotifier：切回前景會清掉待合併事件', () => {
  const n = createNotifier();
  n.handle([evt('crash')], { prefs: on, hidden: true, now: 0 });
  n.handle([evt('crash')], { prefs: on, hidden: true, now: 1 });
  n.flush({ prefs: on, hidden: false, now: 1 });
  assert.deepEqual(n.flush({ prefs: on, hidden: true, now: DEBOUNCE_MS * 2 }), []);
});

test('parsePrefs：預設全開種類、通知關閉；壞資料退回預設；只認布林', () => {
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{壞'), DEFAULT_PREFS);
  const p = parsePrefs(JSON.stringify({ enabled: true, kinds: { crash: false, health: 'x', nope: true } }));
  assert.equal(p.enabled, true); assert.equal(p.kinds.crash, false); assert.equal(p.kinds.health, true); assert.equal(p.kinds.nope, undefined);
  assert.equal(Object.keys(p.kinds).length, Object.keys(KINDS).length);
  assert.equal(parsePrefs('{"enabled":"yes"}').enabled, false);
});

test('notifySupport：不支援、非安全來源、被封鎖、未詢問、已允許', () => {
  const s = (o) => notifySupport({ supported: true, secure: true, ...o });
  assert.equal(notifySupport({ supported: false, secure: true }).state, 'unsupported');
  assert.equal(s({ secure: false, permission: 'default' }).state, 'insecure');
  const d = s({ permission: 'denied' }); assert.equal(d.state, 'denied'); assert.equal(d.usable, false); assert.match(d.text, /網址列/);
  assert.deepEqual([s({ permission: 'default' }).state, s({ permission: 'default' }).usable], ['default', true]);
  assert.equal(s({ permission: 'granted' }).state, 'granted');
});

test('notifyTestMessage：失敗一律有明確訊息，不靜默', () => {
  const ok = notifySupport({ supported: true, secure: true, permission: 'granted' });
  const denied = notifySupport({ supported: true, secure: true, permission: 'denied' });
  const insecure = notifySupport({ supported: true, secure: false, permission: 'granted' });
  assert.match(notifyTestMessage({ support: denied }).text, /封鎖/);
  assert.equal(notifyTestMessage({ support: denied }).ok, false);
  assert.match(notifyTestMessage({ support: insecure }).text, /安全來源/);
  const err = notifyTestMessage({ support: ok, error: 'Illegal constructor' });
  assert.equal(err.ok, false); assert.match(err.text, /Illegal constructor/); assert.match(err.text, /專注模式/);
  const noShow = notifyTestMessage({ support: ok, shown: false });
  assert.equal(noShow.ok, false); assert.match(noShow.text, /系統設定/);
  const good = notifyTestMessage({ support: ok, shown: true });
  assert.equal(good.ok, true); assert.match(good.text, /沒看到/);
});
