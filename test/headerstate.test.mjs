import test from 'node:test';
import assert from 'node:assert/strict';
import { proxyPill, certPill, machinePill, popReduce, canRestartServer, serverRestarted } from '../headerstate.mjs';

const ok = { enabled: true, phase: 'ready', https: { listening: true }, http: { listening: true }, cert: { daysLeft: 89, notAfter: '2027-02-23T00:00:00Z' } };

test('proxyPill：正常、異常、啟動中、停用各有對應文字與等級', () => {
  assert.deepEqual(proxyPill(ok), { text: 'Proxy', level: 'ok' });
  assert.deepEqual(proxyPill({ ...ok, https: { listening: false, error: 'EADDRINUSE' } }), { text: 'Proxy 異常', level: 'bad' });
  assert.deepEqual(proxyPill({ ...ok, phase: 'error' }), { text: 'Proxy 異常', level: 'bad' });
  assert.deepEqual(proxyPill({ ...ok, phase: 'starting' }), { text: 'Proxy 啟動中', level: 'warn' });
  assert.deepEqual(proxyPill({ ...ok, https: { listening: false }, http: { listening: false } }), { text: 'Proxy 未監聽', level: 'warn' });
  assert.deepEqual(proxyPill({ ...ok, enabled: false }), { text: 'Proxy 停用', level: 'off' });
});

test('certPill：依剩餘天數分級，邊界 14／3 天；staging 一律警告；沒有憑證不顯示', () => {
  const at = (d, extra = {}) => certPill({ ...ok, cert: { daysLeft: d }, ...extra });
  assert.deepEqual(at(89), { text: '憑證 89 天', level: 'ok' });
  assert.deepEqual(at(15), { text: '憑證 15 天', level: 'ok' });
  assert.deepEqual(at(14), { text: '憑證 14 天', level: 'warn' });
  assert.deepEqual(at(7), { text: '憑證 7 天', level: 'warn' });
  assert.deepEqual(at(3), { text: '憑證 3 天', level: 'bad' });
  assert.deepEqual(at(-1), { text: '憑證已過期', level: 'bad' });
  assert.equal(at(89, { acmeEnv: 'staging' }).level, 'warn');
  assert.deepEqual(certPill({ ...ok, certError: 'x' }), { text: '憑證異常', level: 'bad' });
  assert.equal(certPill({ ...ok, cert: null }), null);
  assert.equal(certPill({ ...ok, enabled: false }), null);
});

test('machinePill：沒有容器服務不顯示；忙碌、異常、執行中、未執行；docker 用 Docker 名稱', () => {
  assert.equal(machinePill(null), null);
  assert.deepEqual(machinePill({ engine: 'podman', running: true }), { text: 'Podman', level: 'ok' });
  assert.deepEqual(machinePill({ engine: 'podman', running: false }), { text: 'Podman 未執行', level: 'off' });
  assert.deepEqual(machinePill({ engine: 'podman', running: false, busy: 'starting' }), { text: 'Podman 啟動中', level: 'warn' });
  assert.deepEqual(machinePill({ engine: 'podman', running: true, busy: 'stopping' }), { text: 'Podman 停止中', level: 'warn' });
  assert.deepEqual(machinePill({ engine: 'podman', running: false, error: 'boom' }), { text: 'Podman 異常', level: 'bad' });
  assert.deepEqual(machinePill({ engine: 'docker', running: true }), { text: 'Docker', level: 'ok' });
});

test('popReduce：點觸發鈕開關、切換到另一顆、Esc 關閉並還焦點、點外面關閉不還焦點', () => {
  assert.deepEqual(popReduce(null, { type: 'toggle', id: 'Proxy' }), { open: 'Proxy', restoreFocus: false });
  assert.deepEqual(popReduce('Proxy', { type: 'toggle', id: 'Proxy' }), { open: null, restoreFocus: false });
  assert.deepEqual(popReduce('Proxy', { type: 'toggle', id: 'Cert' }), { open: 'Cert', restoreFocus: false });
  assert.deepEqual(popReduce('Cert', { type: 'escape' }), { open: null, restoreFocus: true });
  assert.deepEqual(popReduce(null, { type: 'escape' }), { open: null, restoreFocus: false });
  assert.deepEqual(popReduce('Cert', { type: 'outside' }), { open: null, restoreFocus: false });
});

test('canRestartServer：只在需要重啟（核心有變更，或來源已更新但執行中仍是舊版）時提供按鈕', () => {
  assert.equal(canRestartServer({ enabled: true, restartNeeded: true }), true);
  assert.equal(canRestartServer({ enabled: true, restartOnly: true }), true);
  for (const u of [null, {}, { enabled: false, restartNeeded: true }, { enabled: true }, { enabled: true, updateAvailable: true, restart: 'server' }]) assert.equal(canRestartServer(u), false);
});

test('serverRestarted：startedAt 變了才算新伺服器就緒；舊的還在、沒回應、缺欄位都不算', () => {
  const before = { devhub: true, startedAt: 100 };
  assert.equal(serverRestarted(before, { devhub: true, startedAt: 200 }), true);
  for (const cur of [{ devhub: true, startedAt: 100 }, null, {}, { devhub: true }]) assert.equal(serverRestarted(before, cur), false);
  assert.equal(serverRestarted({ devhub: true }, { devhub: true, startedAt: 200 }), false);
});
