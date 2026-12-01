// 管理介面的新版檢查：API 狀態、每小時節流、手動檢查間隔、停用、錯誤與帳密遮蔽。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createUpdateService, maskCreds, MANUAL_MIN_GAP_MS } from '../src/server/updatecheck.mjs';
import { updatePill } from '../src/ui/headerstate.mjs';
import { CHECK_INTERVAL_MS, cacheFile } from '../src/cli/pluginupdate.mjs';

function setup({ version = '0.3.3', manifest = '0.3.3', clone = false, env: extra = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-uc-'));
  const root = path.join(dir, 'src');
  fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: manifest, homepage: 'https://example.test/DevHub' }));
  if (clone) fs.mkdirSync(path.join(root, '.git'));
  const env = { ...process.env, DEVHUB_CONFIG: path.join(dir, 'services.json'), ...extra };
  delete env.DEVHUB_NO_UPDATE_CHECK; Object.assign(env, extra);
  let t = 1_000_000_000_000, calls = 0, impl;
  const refresh = async () => { calls++; await impl(); };
  const put = (o) => { fs.mkdirSync(path.dirname(cacheFile(env)), { recursive: true }); fs.writeFileSync(cacheFile(env), JSON.stringify(o)); };
  impl = async () => put({ checkedAt: t, local: manifest, remote: '0.3.4', failures: 0 });
  const svc = createUpdateService({ env, root, version, now: () => t, refresh });
  return { svc, put, env, tick: (ms) => { t += ms; }, now: () => t, calls: () => calls, setImpl: (f) => { impl = f; } };
}

test('沒有快取：無新版、不顯示錯誤', () => {
  const { svc } = setup();
  const s = svc.status();
  assert.deepEqual([s.enabled, s.updateAvailable, s.remote, s.showError, s.kind], [true, false, null, false, 'plugin']);
});

test('遠端較新：updateAvailable；相同或較舊：否；clone 的 kind 為 clone', () => {
  const a = setup(); a.put({ checkedAt: a.now(), remote: '0.3.4', failures: 0 });
  assert.equal(a.svc.status().updateAvailable, true);
  assert.equal(a.svc.status().restartOnly, false);
  const b = setup(); b.put({ checkedAt: b.now(), remote: '0.3.3', failures: 0 });
  assert.equal(b.svc.status().updateAvailable, false);
  const c = setup({ version: '0.3.10' }); c.put({ checkedAt: c.now(), remote: '0.3.9', failures: 0 });
  assert.equal(c.svc.status().updateAvailable, false, '語意化版本比較，0.3.10 > 0.3.9');
  assert.equal(setup({ clone: true }).svc.status().kind, 'clone');
});

test('來源已更新、執行中仍舊版：restartOnly', () => {
  const { svc, put, now } = setup({ version: '0.3.3', manifest: '0.3.4' });
  put({ checkedAt: now(), remote: '0.3.4', failures: 0 });
  assert.equal(svc.status().restartOnly, true);
});

test('自動檢查：快取過期才連網，一小時內不重複；邊界剛好滿一小時會檢查', async () => {
  const { svc, tick, calls } = setup();
  await svc.maybeRefresh();
  assert.equal(calls(), 1);
  assert.equal(svc.status().remote, '0.3.4');
  tick(CHECK_INTERVAL_MS - 1);
  assert.equal(svc.maybeRefresh(), null);
  assert.equal(calls(), 1);
  tick(1);
  await svc.maybeRefresh();
  assert.equal(calls(), 2);
});

test('同時多次檢查只連網一次', async () => {
  const { svc, setImpl, put, now, calls } = setup();
  let release; setImpl(() => new Promise((r) => { release = () => { put({ checkedAt: now(), remote: '0.3.4', failures: 0 }); r(); }; }));
  const p1 = svc.check(), p2 = svc.check(), p3 = svc.maybeRefresh();
  assert.equal(p3, null);
  assert.equal(svc.status().checking, true);
  release();
  await Promise.all([p1, p2]);
  assert.equal(calls(), 1);
  assert.equal(svc.status().checking, false);
});

test('手動檢查略過每小時節流，但 10 秒內連按不再連網', async () => {
  const { svc, tick, calls } = setup();
  await svc.check(); assert.equal(calls(), 1);
  tick(MANUAL_MIN_GAP_MS - 1); await svc.check(); assert.equal(calls(), 1);
  tick(1); await svc.check(); assert.equal(calls(), 2);
});

test('失敗：單次不顯示，連續 3 次才 showError；成功後歸零；錯誤帳密遮蔽', async () => {
  const { svc, put, setImpl, now, tick } = setup();
  let n = 0;
  setImpl(async () => { n++; put({ checkedAt: now(), local: '0.3.3', error: 'fatal: https://user:tok@host/x 無法連線', failures: n }); });
  for (let i = 1; i <= 3; i++) {
    tick(MANUAL_MIN_GAP_MS);
    const s = await svc.check();
    assert.equal(s.failures, i);
    assert.equal(s.showError, i >= 3);
    assert.ok(!s.error.includes('tok') && !s.error.includes('user'), s.error);
  }
  setImpl(async () => put({ checkedAt: now(), remote: '0.3.3', failures: 0 }));
  tick(MANUAL_MIN_GAP_MS);
  const ok = await svc.check();
  assert.deepEqual([ok.showError, ok.error], [false, null]);
});

test('檢查行程本身失敗：記錄原因並立即顯示，下次成功後清除', async () => {
  const { svc, setImpl, tick, put, now } = setup();
  setImpl(async () => { throw new Error('檢查行程逾時或被中止（SIGTERM）'); });
  const s = await svc.check();
  assert.equal(s.showError, true);
  assert.match(s.error, /逾時/);
  setImpl(async () => put({ checkedAt: now(), remote: '0.3.3', failures: 0 }));
  tick(MANUAL_MIN_GAP_MS);
  assert.equal((await svc.check()).showError, false);
});

test('DEVHUB_NO_UPDATE_CHECK=1：回報停用，完全不檢查', async () => {
  const { svc, calls } = setup({ env: { DEVHUB_NO_UPDATE_CHECK: '1' } });
  assert.equal(svc.status().enabled, false);
  assert.equal(svc.maybeRefresh(), null);
  assert.equal((await svc.check()).enabled, false);
  assert.equal(calls(), 0);
});

test('讀不到 plugin manifest：回報不支援與原因，不連網', async () => {
  const { svc, calls } = setup();
  const bad = createUpdateService({ env: process.env, root: path.join(os.tmpdir(), 'devhub-uc-nonexistent'), version: '1.0.0', refresh: async () => {} });
  const s = bad.status();
  assert.equal(s.supported, false);
  assert.match(s.error, /plugin\.json/);
  assert.equal(calls(), 0);
  assert.ok(svc);
});

test('maskCreds 與 updatePill', () => {
  assert.equal(maskCreds('fatal: https://u:p@h/x and https://a@b/'), 'fatal: https://h/x and https://b/');
  assert.equal(maskCreds(null), null);
  assert.equal(updatePill(null), null);
  assert.equal(updatePill({ enabled: false, updateAvailable: true }), null);
  assert.deepEqual(updatePill({ enabled: true, updateAvailable: true, remote: '0.3.4' }), { text: '新版 0.3.4', level: 'warn' });
  assert.deepEqual(updatePill({ enabled: true, updateAvailable: false, showError: true }), { text: '版本檢查失敗', level: 'off' });
  assert.equal(updatePill({ enabled: true, updateAvailable: false, showError: false }), null);
});

// ---- 整合：真的起子行程、用本機 git 倉庫當假遠端 ----
import { spawnSync } from 'node:child_process';
import { refreshInChild } from '../src/server/updatecheck.mjs';

function fakeRemote(version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-ucr-'));
  const work = path.join(dir, 'w'), bare = path.join(dir, 'remote.git');
  fs.mkdirSync(path.join(work, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(work, '.claude-plugin', 'plugin.json'), JSON.stringify({ version }));
  const g = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  g(work, 'init', '-q'); g(work, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.');
  g(work, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
  g(dir, 'clone', '-q', '--bare', work, bare);
  return { dir, url: `file://${path.join(dir, 'remote')}` };
}

test('整合：子行程實際比對本機 git 遠端，API 回報新版', async () => {
  const { dir, url } = fakeRemote('9.9.9');
  const t = setup();
  fs.writeFileSync(path.join(t.env.DEVHUB_CONFIG, '..', 'src', '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '0.3.3', homepage: url }));
  const svc = createUpdateService({ env: t.env, root: path.join(path.dirname(t.env.DEVHUB_CONFIG), 'src'), version: '0.3.3', refresh: refreshInChild });
  const s = await svc.check();
  assert.deepEqual([s.updateAvailable, s.remote, s.error, s.failures], [true, '9.9.9', null, 0]);
  assert.ok(dir);
});

test('整合：遠端不存在 → 記錄失敗原因，不拋例外', async () => {
  const t = setup();
  const root = path.join(path.dirname(t.env.DEVHUB_CONFIG), 'src');
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '0.3.3', homepage: `file://${os.tmpdir()}/devhub-no-such-remote` }));
  const svc = createUpdateService({ env: t.env, root, version: '0.3.3', refresh: refreshInChild });
  const s = await svc.check();
  assert.equal(s.updateAvailable, false);
  assert.equal(s.failures, 1);
  assert.ok(s.error);
});

// ---------- 更新內容（changes） ----------
const LOG_ZH = '# 變更紀錄\n\n## 0.3.5\n\n- **新增 C**：c\n\n## 0.3.4\n\n- **新增 B**：b\n\n## 0.3.3\n\n- **舊**：a\n';
const LOG_EN = '# Changelog\n\n## 0.3.5\n\n- **Add C**: c\n\n## 0.3.4\n\n- **Add B**: b\n';

test('只偵測到遠端新版：changes 取自背景檢查快取，依語系，只含執行中之後到新版', () => {
  const { svc, put, now } = setup();
  put({ checkedAt: now(), remote: '0.3.5', failures: 0, remoteChangelog: { zh: LOG_ZH, en: LOG_EN } });
  assert.deepEqual(svc.status().changes.map((c) => c.version), ['0.3.5', '0.3.4']);
  assert.match(svc.status('en').changes[0].body, /Add C/);
  assert.deepEqual(svc.status().changes[0].titles, ['新增 C']);
  assert.equal(svc.status().changes[0].restart, false);
  assert.match(svc.status().changes[1].body, /新增 B/);
});

test('已安裝新版：優先讀已安裝版本目錄的 CHANGELOG，遠端更新的版本由快取補上；沒有檔案也不報錯', () => {
  const { svc: _s, put, now, env } = setup();
  const inst = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-inst-'));
  fs.writeFileSync(path.join(inst, 'CHANGELOG.md'), '## 0.3.4\n\n- **本機 B**：b\n');
  const root = path.join(path.dirname(env.DEVHUB_CONFIG), 'src');
  const assets = { current: () => ({ version: '0.3.3', installed: { root: inst, version: '0.3.4', coreVersion: 1 } }) };
  const svc = createUpdateService({ env, root, version: '0.3.3', coreVersion: 1, assets, now: () => now(), refresh: async () => {} });
  put({ checkedAt: now(), remote: '0.3.5', failures: 0, remoteChangelog: { zh: LOG_ZH } });
  const ch = svc.status().changes;
  assert.deepEqual(ch.map((c) => c.version), ['0.3.5', '0.3.4']);
  assert.match(ch[1].body, /本機 B/, '已安裝的版本以本機檔案為準');
  fs.rmSync(path.join(inst, 'CHANGELOG.md'));
  assert.deepEqual(svc.status('en').changes, [], '本機沒檔、遠端沒英文：空陣列而非錯誤');
});

test('沒有新版時 changes 為空；停用時仍回報執行中版本與核心版本', () => {
  const a = setup(); a.put({ checkedAt: a.now(), remote: '0.3.3', failures: 0, remoteChangelog: { zh: LOG_ZH } });
  assert.deepEqual(a.svc.status().changes, []);
  const b = setup({ env: { DEVHUB_NO_UPDATE_CHECK: '1' } });
  assert.deepEqual(b.svc.status(), { enabled: false, local: '0.3.3', core: null });
});
