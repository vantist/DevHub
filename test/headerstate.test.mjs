import test from 'node:test';
import assert from 'node:assert/strict';
import { proxyPill, certPill, machinePill, popReduce, canRestartServer, serverRestarted, changeHtml, releaseUrl, changelogUrl } from '../src/ui/headerstate.mjs';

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
  // 核心相同、版本不同（執行 0.17.0、已安裝 0.19.0）：伺服器不標 restartNeeded，仍要能重啟
  assert.equal(canRestartServer({ enabled: true, local: '0.17.0', installed: '0.19.0', restartNeeded: false, restartOnly: false }), true);
  assert.equal(canRestartServer({ enabled: true, local: '0.19.0', installed: '0.19.0' }), false);
  assert.equal(canRestartServer({ enabled: false, local: '0.17.0', installed: '0.19.0' }), false);
});

test('serverRestarted：startedAt 變了才算新伺服器就緒；舊的還在、沒回應、缺欄位都不算', () => {
  const before = { devhub: true, startedAt: 100 };
  assert.equal(serverRestarted(before, { devhub: true, startedAt: 200 }), true);
  for (const cur of [{ devhub: true, startedAt: 100 }, null, {}, { devhub: true }]) assert.equal(serverRestarted(before, cur), false);
  assert.equal(serverRestarted({ devhub: true }, { devhub: true, startedAt: 200 }), false);
});

test('changeHtml：先跳脫再轉標記，列點成 ul，repo 檔案連結保留', () => {
  assert.equal(changeHtml('**升級須知**：<b>x</b>\n\n- **新增 `a`**：[文件](docs/a.md) & b\n- 二'), '<p><b>升級須知</b>：&lt;b&gt;x&lt;/b&gt;</p><ul><li><b>新增 <code>a</code></b>：<a href="https://github.com/vantist/DevHub/blob/main/docs/a.md" target="_blank" rel="noopener noreferrer">文件</a> &amp; b</li><li>二</li></ul>');
  assert.equal(changeHtml('```\n<x>\n```'), '<pre>&lt;x&gt;</pre>');
  assert.equal(changeHtml(null), '');
});
test('releaseUrl 與 changelogUrl（依語系、帶版本錨點）', () => {
  assert.equal(releaseUrl('0.12.1'), 'https://github.com/vantist/DevHub/releases/tag/v0.12.1');
  assert.equal(changelogUrl('zh'), 'https://devhub.vantist.dev/changelog/');
  assert.equal(changelogUrl('en', '0.12.1'), 'https://devhub.vantist.dev/en/changelog/#v0-12-1');
});

test('changeHtml：commit 與 (#PR) 連結可點，只允許 DevHub repo 的網址（XSS 安全）', () => {
  const li = (md) => changeHtml(`- ${md}`);
  assert.equal(li('**新增 a**：x ([`609c35d`](https://github.com/vantist/DevHub/commit/609c35d))'),
    '<ul><li><b>新增 a</b>：x (<a href="https://github.com/vantist/DevHub/commit/609c35d" target="_blank" rel="noopener noreferrer"><code>609c35d</code></a>)</li></ul>');
  assert.equal(li('x (#30)'), '<ul><li>x (<a href="https://github.com/vantist/DevHub/pull/30" target="_blank" rel="noopener noreferrer">#30</a>)</li></ul>');
  // 其他網站、javascript:、帶引號或 & 的連結一律只留文字
  assert.equal(li('[a](https://evil.example/x)'), '<ul><li>a</li></ul>');
  assert.equal(li('[a](https://github.com/other/repo/commit/609c35d)'), '<ul><li>a</li></ul>');
  assert.equal(li('[a](https://github.com/vantist/DevHub/commit/609c35d?x=1&y=2)'), '<ul><li>a</li></ul>');
  assert.ok(!li('[a](javascript:alert(1))').includes('<a '));
  assert.ok(!li('[a](https://github.com/vantist/DevHub/blob/main/x"onmouseover="y)').includes('<a '));
  assert.equal(li('[<img src=x onerror=1>](docs/a.md)'), '<ul><li><a href="https://github.com/vantist/DevHub/blob/main/docs/a.md" target="_blank" rel="noopener noreferrer">&lt;img src=x onerror=1&gt;</a></li></ul>');
});

test('worktreeIssue／worktreePill：Orca 正常不顯示、git 來源綠點、沒有來源／過期／repos 有問題橘點；原因變了簽章就變', async () => {
  const { worktreeIssue, worktreePill } = await import('../src/ui/headerstate.mjs');
  assert.equal(worktreeIssue({ worktreeSource: 'orca', repoErrors: [] }), null);
  assert.equal(worktreePill({ worktreeSource: 'orca+git' }), null);
  assert.deepEqual(worktreePill({ worktreeSource: 'git', orcaMissing: 'orca' }), { text: 'worktree：git', level: 'ok' });
  assert.deepEqual(worktreePill({ worktreeSource: 'none', orcaMissing: 'orca' }), { text: '沒有 worktree 來源', level: 'warn' });
  assert.equal(worktreePill({ worktreeSource: 'orca', orcaStale: 'session expired' }).level, 'warn');
  assert.equal(worktreePill({ worktreeSource: 'orca', repoErrors: ['x'] }).text, 'repos 設定有問題');
  // 沒有來源的優先序最高；原因（缺指令 → 別的錯誤）改變時簽章不同，已關閉的通知才會再出現
  assert.equal(worktreeIssue({ worktreeSource: 'none', orcaStale: 'x', repoErrors: ['y'] }).kind, 'none');
  const a = worktreeIssue({ worktreeSource: 'none', orcaMissing: 'orca' }).sig, b = worktreeIssue({ worktreeSource: 'none', orcaError: 'boom' }).sig;
  assert.notEqual(a, b);
  assert.equal(a, worktreeIssue({ worktreeSource: 'none', orcaMissing: 'orca' }).sig);
});
