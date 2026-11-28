// plugin 自動更新：settings.json 開關（冪等、保留其他設定、備份）與遠端版本檢查（快取、離線、提示）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setAutoUpdate, withAutoUpdate, refreshCheck, noticeFrom, updateNotice, fetchRemoteVersion, readCache, FAIL_NOTICE_AT, CHECK_INTERVAL_MS } from '../pluginupdate.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-pu-'));
const INFO = { version: '0.3.2', url: 'https://example.test/DevHub.git', isClone: false };
const envOf = (dir) => ({ ...process.env, DEVHUB_CONFIG: path.join(dir, 'services.json') });

test('autoUpdate on：新增項目、保留其他設定與縮排、備份原檔', () => {
  const dir = tmp(), file = path.join(dir, 'settings.json');
  const orig = '{\n    "model": "x",\n    "extraKnownMarketplaces": { "other": { "source": { "source": "git", "url": "u" } } }\n}\n';
  fs.writeFileSync(file, orig);
  const r = setAutoUpdate({ file, info: INFO, on: true });
  assert.ok(r.changed && r.applied);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(j.model, 'x');
  assert.deepEqual(j.extraKnownMarketplaces.other, { source: { source: 'git', url: 'u' } });
  assert.deepEqual(j.extraKnownMarketplaces.devhub, { source: { source: 'git', url: INFO.url }, autoUpdate: true });
  assert.match(fs.readFileSync(file, 'utf8'), /^\{\n {4}"model"/, '沿用原縮排');
  assert.equal(fs.readFileSync(r.backup, 'utf8'), orig);
});

test('autoUpdate：冪等（第二次不寫檔、不再備份）；既有項目保留 source；off 明寫 false', () => {
  const dir = tmp(), file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ extraKnownMarketplaces: { devhub: { source: { source: 'directory', path: '/x' } } } }));
  assert.equal(setAutoUpdate({ file, info: INFO, on: true }).applied, true);
  const again = setAutoUpdate({ file, info: INFO, on: true });
  assert.equal(again.changed, false);
  assert.equal(again.backup, null);
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('bak')).length, 1);
  setAutoUpdate({ file, info: INFO, on: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).extraKnownMarketplaces.devhub, { source: { source: 'directory', path: '/x' }, autoUpdate: false });
});

test('autoUpdate：檔案不存在會建立；dry-run 不寫檔；off 且無項目不變更', () => {
  const dir = tmp(), file = path.join(dir, 'sub', 'settings.json');
  assert.equal(setAutoUpdate({ file, info: INFO, on: true, apply: false }).applied, false);
  assert.equal(fs.existsSync(file), false);
  assert.equal(setAutoUpdate({ file, info: INFO, on: false }).changed, false);
  setAutoUpdate({ file, info: INFO, on: true });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).extraKnownMarketplaces.devhub.autoUpdate, true);
});

test('autoUpdate：壞掉的 JSON 或型別錯誤中止且不改檔', () => {
  const dir = tmp(), file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{ bad');
  assert.throws(() => setAutoUpdate({ file, info: INFO, on: true }), /不是合法 JSON/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ bad');
  assert.throws(() => withAutoUpdate({ extraKnownMarketplaces: [] }, { name: 'devhub', url: 'u' }, true), /不是物件/);
  assert.throws(() => withAutoUpdate({ extraKnownMarketplaces: { devhub: 'x' } }, { name: 'devhub', url: 'u' }, true), /不是物件/);
});

test('refreshCheck：成功寫入版本；失敗記錄原因、累計次數並保留上次遠端版本', () => {
  const env = envOf(tmp());
  assert.equal(refreshCheck({ env, info: INFO, fetchFn: () => '0.4.0' }).remote, '0.4.0');
  const bad = () => { throw new Error('逾時'); };
  assert.equal(refreshCheck({ env, info: INFO, fetchFn: bad }).failures, 1);
  const r = refreshCheck({ env, info: INFO, fetchFn: bad });
  assert.deepEqual([r.failures, r.error, r.remote], [2, '逾時', '0.4.0']);
  assert.equal(refreshCheck({ env, info: INFO, fetchFn: () => '0.4.0' }).failures, 0);
});

test('noticeFrom：有新版才提示；單次失敗靜默，連續失敗才提示；本機較新不提示', () => {
  assert.match(noticeFrom({ remote: '0.3.3' }, '0.3.2'), /有新版 0\.3\.3（目前 0\.3\.2）.*claude plugin update devhub@devhub/);
  assert.equal(noticeFrom({ remote: '0.3.2' }, '0.3.2'), null);
  assert.equal(noticeFrom({ remote: '0.3.1' }, '0.3.2'), null);
  assert.equal(noticeFrom({ failures: FAIL_NOTICE_AT - 1, error: 'x' }, '0.3.2'), null);
  assert.match(noticeFrom({ failures: FAIL_NOTICE_AT, error: '逾時' }, '0.3.2'), /連續失敗 3 次（逾時）.*devhub plugin check/);
  assert.equal(noticeFrom(null, '0.3.2'), null);
});

function fakeRoot(version, git = false) {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.claude-plugin'));
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version, homepage: 'https://example.test/DevHub' }));
  if (git) fs.mkdirSync(path.join(root, '.git'));
  return root;
}

test('updateNotice：快取過期時背景更新一次（保護期內不重複），並回傳快取中的新版提示', () => {
  const env = envOf(tmp()), root = fakeRoot('0.3.2'), calls = [];
  const spawnFn = (...a) => { calls.push(a); return { unref() {}, on() {} }; };
  const now = 1_000_000_000_000;
  assert.equal(updateNotice({ env, now, root, spawnFn }), null);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].slice(1), ['--refresh']);
  updateNotice({ env, now: now + 60_000, root, spawnFn });
  assert.equal(calls.length, 1, '保護期內不重複啟動');
  fs.writeFileSync(path.join(path.dirname(env.DEVHUB_CONFIG), 'update-check.json'), JSON.stringify({ checkedAt: now, remote: '0.5.0' }));
  assert.match(updateNotice({ env, now: now + 1000, root, spawnFn }), /有新版 0\.5\.0/);
  assert.equal(calls.length, 1, '快取仍新就不連網');
  updateNotice({ env, now: now + CHECK_INTERVAL_MS + 1, root, spawnFn });
  assert.equal(calls.length, 2);
});

test('updateNotice：git clone 與 DEVHUB_NO_UPDATE_CHECK 不檢查；壞 manifest 不丟例外', () => {
  const spawnFn = () => assert.fail('不應啟動');
  assert.equal(updateNotice({ env: envOf(tmp()), root: fakeRoot('0.3.2', true), spawnFn }), null);
  assert.equal(updateNotice({ env: { ...envOf(tmp()), DEVHUB_NO_UPDATE_CHECK: '1' }, root: fakeRoot('0.3.2'), spawnFn }), null);
  assert.equal(updateNotice({ env: envOf(tmp()), root: tmp(), spawnFn }), null);
});

test('fetchRemoteVersion：從本機 git repo 取遠端 HEAD 的 plugin 版本；不可達時丟出原因', () => {
  const work = tmp(), git = (...a) => assert.equal(spawnSync('git', ['-C', work, '-c', 'user.email=a@b', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).status, 0);
  git('init', '-q');
  fs.mkdirSync(path.join(work, '.claude-plugin'));
  fs.writeFileSync(path.join(work, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '9.8.7' }));
  git('add', '-A'); git('commit', '-qm', 'x');
  const env = envOf(tmp());
  assert.deepEqual(fetchRemoteVersion({ url: work, env }), { version: '9.8.7', release: { coreVersion: null, coreHash: null, configSchema: null, stateSchema: null } }); // work 沒有 package.json：核心版本未知
  assert.throws(() => fetchRemoteVersion({ url: path.join(work, 'nope'), env }), /.+/);
  assert.equal(readCache(env), null, 'fetch 本身不寫快取');
});
