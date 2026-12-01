// plugin 自動更新：settings.json 開關（冪等、保留其他設定、備份）與遠端版本檢查（快取、離線、提示）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { claudeOnPath, setAutoUpdate, withAutoUpdate, refreshCheck, noticeFrom, updateNotice, fetchRemoteVersion, fetchRemoteVersionRaw, githubRepoOf, legacySourceOf, legacyMarketplace, localInfo, changelogSections, changesBetween, changeSummary, MIGRATE_CMD, REPO, readCache, FAIL_NOTICE_AT, CHECK_INTERVAL_MS } from '../src/cli/pluginupdate.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-pu-'));
const INFO = { version: '0.3.2', url: 'https://example.test/DevHub.git', isClone: false };
// CLAUDE_CONFIG_DIR 也指到暫存目錄：舊來源偵測會讀它，不能讀到執行測試者自己的設定
const envOf = (dir) => ({ ...process.env, DEVHUB_CONFIG: path.join(dir, 'services.json'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude') });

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

test('refreshCheck：成功寫入版本；失敗記錄原因、累計次數並保留上次遠端版本', async () => {
  const env = envOf(tmp());
  assert.equal((await refreshCheck({ env, info: INFO, fetchFn: () => '0.4.0' })).remote, '0.4.0');
  const bad = () => { throw new Error('逾時'); };
  assert.equal((await refreshCheck({ env, info: INFO, fetchFn: bad })).failures, 1);
  const r = await refreshCheck({ env, info: INFO, fetchFn: bad });
  assert.deepEqual([r.failures, r.error, r.remote], [2, '逾時', '0.4.0']);
  assert.equal((await refreshCheck({ env, info: INFO, fetchFn: async () => '0.4.0' })).failures, 0);
});

test('noticeFrom：有新版才提示；單次失敗靜默，連續失敗才提示；本機較新不提示', () => {
  assert.match(noticeFrom({ remote: '0.3.3' }, '0.3.2', {}, null, true), /有新版 0\.3\.3（目前 0\.3\.2）.*claude plugin update devhub@devhub/);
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

/** 建一個有 plugin.json（可選 package.json）的本機 git repo，當遠端用。 */
function gitRemote(version, pkg) {
  const work = tmp(), git = (...a) => assert.equal(spawnSync('git', ['-C', work, '-c', 'user.email=a@b', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).status, 0);
  git('init', '-q');
  fs.mkdirSync(path.join(work, '.claude-plugin'));
  fs.writeFileSync(path.join(work, '.claude-plugin', 'plugin.json'), JSON.stringify({ version }));
  if (pkg) fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify(pkg));
  git('add', '-A'); git('commit', '-qm', 'x');
  return work;
}
const NO_RELEASE = { coreVersion: null, coreHash: null, configSchema: null, stateSchema: null };

test('fetchRemoteVersion（git）：從本機 git repo 取遠端 HEAD 的 plugin 版本；不可達時丟出原因', async () => {
  const work = gitRemote('9.8.7'), env = envOf(tmp());
  assert.deepEqual(await fetchRemoteVersion({ url: work, env }), { version: '9.8.7', release: NO_RELEASE, changelog: {} }); // work 沒有 package.json：核心版本未知
  await assert.rejects(fetchRemoteVersion({ url: path.join(work, 'nope'), env }), /.+/);
  assert.equal(readCache(env), null, 'fetch 本身不寫快取');
});

/** 假的 fetch：依網址回檔案內容；沒列到的回 404。 */
const fakeFetch = (files, seen = []) => async (url, opts) => {
  seen.push([url, opts]);
  const body = files[url.replace('https://raw.githubusercontent.com/o/r/HEAD/', '')];
  return body === undefined ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => body };
};

test('fetchRemoteVersion（raw）：以 fetch 讀 GitHub raw 的 plugin.json 與 package.json，不碰 git', async () => {
  const seen = [], devhub = { coreVersion: 3, coreHash: 'abcd1234', configSchema: 1, stateSchema: 1 };
  const fetchFn = fakeFetch({ '.claude-plugin/plugin.json': { version: '1.2.3' }, 'package.json': { devhub } }, seen);
  const run = () => assert.fail('有 raw 可用時不應呼叫 git');
  assert.deepEqual(await fetchRemoteVersion({ url: 'x', repo: 'o/r', fetchFn, run }), { version: '1.2.3', release: devhub, changelog: {} });
  assert.deepEqual(seen.map(([u]) => u), ['https://raw.githubusercontent.com/o/r/HEAD/.claude-plugin/plugin.json', 'https://raw.githubusercontent.com/o/r/HEAD/package.json', 'https://raw.githubusercontent.com/o/r/HEAD/CHANGELOG.md', 'https://raw.githubusercontent.com/o/r/HEAD/CHANGELOG.en.md']);
  assert.ok(seen[0][1].signal, '要有逾時');
  // package.json 讀不到（舊版沒宣告）：核心版本當作未知，版本照樣回傳
  const r = await fetchRemoteVersionRaw({ repo: 'o/r', fetchFn: fakeFetch({ '.claude-plugin/plugin.json': { version: '1.2.3' } }) });
  assert.deepEqual(r, { version: '1.2.3', release: NO_RELEASE, changelog: {} });
  await assert.rejects(fetchRemoteVersionRaw({ repo: 'o/r', fetchFn: fakeFetch({}) }), /plugin\.json 回應 404/);
  await assert.rejects(fetchRemoteVersionRaw({ repo: 'o/r', fetchFn: fakeFetch({ '.claude-plugin/plugin.json': {} }) }), /沒有 version/);
});

test('fetchRemoteVersion：raw 失敗（斷線、404）時退回 git；兩條都失敗才丟錯', async () => {
  const work = gitRemote('4.5.6', { devhub: { coreVersion: 2 } }), env = envOf(tmp());
  const offline = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual(await fetchRemoteVersion({ url: work, repo: 'o/r', env, fetchFn: offline }), { version: '4.5.6', release: { coreVersion: 2, coreHash: null, configSchema: null, stateSchema: null }, changelog: {} });
  assert.equal((await fetchRemoteVersion({ url: work, repo: 'o/r', env, fetchFn: fakeFetch({}) })).version, '4.5.6');
  await assert.rejects(fetchRemoteVersion({ url: path.join(work, 'nope'), repo: 'o/r', env, fetchFn: offline }), /.+/);
});

test('githubRepoOf／localInfo：從 homepage 取 owner/repo；非 GitHub 為 null', () => {
  assert.equal(githubRepoOf('https://github.com/vantist/DevHub'), 'vantist/DevHub');
  assert.equal(githubRepoOf('https://github.com/vantist/DevHub.git'), 'vantist/DevHub');
  assert.equal(githubRepoOf('https://github.com/vantist/DevHub/'), 'vantist/DevHub');
  assert.equal(githubRepoOf('https://example.test/DevHub'), null);
  assert.equal(githubRepoOf('https://github.com/vantist/DevHub/tree/main'), null);
  const root = tmp();
  fs.mkdirSync(path.join(root, '.claude-plugin'));
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '1.0.0', homepage: 'https://github.com/vantist/DevHub' }));
  assert.deepEqual(localInfo(root), { version: '1.0.0', url: 'https://github.com/vantist/DevHub.git', repo: 'vantist/DevHub', isClone: false });
  assert.equal(localInfo(fakeRoot('1.0.0')).repo, null);
});

test('legacySourceOf：GitHub 的 vantist/DevHub 與本機目錄不算舊來源，其他 git／url／github 來源算且遮蔽帳密', () => {
  for (const ok of [{ source: 'github', repo: REPO }, { source: 'github', repo: 'VANTIST/devhub' }, { source: 'git', url: 'https://github.com/vantist/DevHub.git' }, { source: 'directory', path: '/x' }, null, 'x', { source: 'git' }]) assert.equal(legacySourceOf(ok), null, JSON.stringify(ok));
  assert.equal(legacySourceOf({ source: 'git', url: 'https://git.example.test/team/old-repo.git' }), 'https://git.example.test/team/old-repo.git');
  assert.equal(legacySourceOf({ source: 'git', url: 'https://u:tok@git.example.test/a.git' }), 'https://git.example.test/a.git');
  assert.equal(legacySourceOf({ source: 'github', repo: 'someone/else' }), 'someone/else');
});

test('legacyMarketplace：讀 settings.json 與 known_marketplaces.json，任一個是舊來源就回傳；讀不到或乾淨回 null', () => {
  const env = envOf(tmp()), dir = env.CLAUDE_CONFIG_DIR;
  assert.equal(legacyMarketplace(env), null, '沒有任何設定檔');
  fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plugins', 'known_marketplaces.json'), JSON.stringify({ devhub: { source: { source: 'github', repo: REPO } }, other: { source: { source: 'git', url: 'https://x.test/o.git' } } }));
  assert.equal(legacyMarketplace(env), null, '已是 GitHub；其他 marketplace 不看');
  fs.writeFileSync(path.join(dir, 'plugins', 'known_marketplaces.json'), JSON.stringify({ devhub: { source: { source: 'git', url: 'https://git.example.test/team/old-repo.git' } } }));
  assert.equal(legacyMarketplace(env), 'https://git.example.test/team/old-repo.git');
  fs.writeFileSync(path.join(dir, 'plugins', 'known_marketplaces.json'), '{ bad');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ extraKnownMarketplaces: { devhub: { source: { source: 'git', url: 'https://git.example.test/old.git' }, autoUpdate: true } } }));
  assert.equal(legacyMarketplace(env), 'https://git.example.test/old.git', '壞掉的檔案略過、另一個仍會看');
});

test('舊來源遷移：noticeFrom 附上遷移指令；autoUpdate 把舊 source 換成 GitHub、其餘保留', () => {
  const legacy = 'https://git.example.test/team/old-repo.git';
  assert.match(noticeFrom(null, '0.7.0', {}, legacy, true), new RegExp(`${legacy}.*${MIGRATE_CMD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.match(noticeFrom({ remote: '0.8.0' }, '0.7.0', {}, legacy, true), /有新版 0\.8\.0[\s\S]*marketplace remove devhub/);
  assert.match(noticeFrom({ failures: FAIL_NOTICE_AT, error: '逾時' }, '0.7.0', {}, legacy, true), /連續失敗[\s\S]*marketplace add vantist\/DevHub/);
  assert.equal(noticeFrom({ remote: '0.7.0' }, '0.7.0', {}, null), null);
  const next = withAutoUpdate({ model: 'x', extraKnownMarketplaces: { devhub: { source: { source: 'git', url: legacy }, other: 1 } } }, { name: 'devhub', url: 'u', repo: REPO }, true);
  assert.deepEqual(next, { model: 'x', extraKnownMarketplaces: { devhub: { source: { source: 'github', repo: REPO }, other: 1, autoUpdate: true } } });
  // 已是 GitHub 或本機目錄：source 不動
  assert.deepEqual(withAutoUpdate({ extraKnownMarketplaces: { devhub: { source: { source: 'directory', path: '/x' } } } }, { name: 'devhub', url: 'u', repo: REPO }, true).extraKnownMarketplaces.devhub.source, { source: 'directory', path: '/x' });
  // 新項目有 repo 用 github 來源
  assert.deepEqual(withAutoUpdate({}, { name: 'devhub', url: 'u', repo: REPO }, true).extraKnownMarketplaces.devhub, { source: { source: 'github', repo: REPO }, autoUpdate: true });
});

// ---------- CHANGELOG 解析與遠端更新紀錄 ----------
const MD = '# 變更紀錄\n\n## Unreleased\n\n- x\n\n## 0.4.0\n\n**升級須知**：y\n\n- **新增 A**：a\n- 無粗體的一條\n\n## 0.3.10\n\n- **B**：b\n\n## 0.3.9\n\n- **C**：c\n';

test('changelogSections 略過非版號標題；changesBetween 取 (from, to] 並新到舊（0.3.10 > 0.3.9）', () => {
  assert.deepEqual(changelogSections(MD).map((s) => s.version), ['0.4.0', '0.3.10', '0.3.9']);
  assert.deepEqual(changesBetween(MD, '0.3.9').map((s) => s.version), ['0.4.0', '0.3.10']);
  assert.deepEqual(changesBetween(MD, '0.3.9', '0.3.10').map((s) => s.version), ['0.3.10']);
  assert.deepEqual(changesBetween(undefined, '0.3.9'), []);
});

test('changeSummary：列點的粗體標題，沒有粗體取前 60 字', () => {
  assert.deepEqual(changeSummary(changesBetween(MD, '0.3.10')[0].body), ['新增 A', '無粗體的一條']);
});

test('refreshCheck 存下遠端更新紀錄；之後失敗保留上次的，取不到更新紀錄不讓檢查失敗', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-pu-')), env = { ...process.env, DEVHUB_CONFIG: path.join(dir, 'services.json') };
  const info = { version: '0.3.0', url: 'u', repo: null, isClone: false };
  let r = await refreshCheck({ env, info, fetchFn: async () => ({ version: '0.4.0', release: {}, changelog: { zh: MD } }) });
  assert.equal(readCache(env).remoteChangelog.zh, MD);
  r = await refreshCheck({ env, info, fetchFn: async () => ({ version: '0.4.0', release: {} }) });
  assert.equal(r.failures, 0); assert.equal(r.remoteChangelog.zh, MD, '這次沒取到：沿用上次');
  r = await refreshCheck({ env, info, fetchFn: async () => { throw new Error('離線'); } });
  assert.equal(r.failures, 1); assert.equal(r.remoteChangelog.zh, MD);
});

test('fetchRemoteVersionRaw 讀兩語系 CHANGELOG；其中一份失敗不影響版本檢查', async () => {
  const fetchFn = async (u) => (u.endsWith('plugin.json') ? { ok: true, json: async () => ({ version: '0.4.0' }) } : u.endsWith('package.json') ? { ok: true, json: async () => ({}) } : u.endsWith('CHANGELOG.en.md') ? { ok: false, status: 404 } : { ok: true, text: async () => MD });
  const r = await fetchRemoteVersionRaw({ repo: 'a/b', fetchFn });
  assert.equal(r.version, '0.4.0'); assert.equal(r.changelog.zh, MD); assert.equal(r.changelog.en, undefined);
});

test('describeChange：標題摘要與是否需重啟（中英的升級須知；「不需重啟」不算）', async () => {
  const { describeChange } = await import('../src/cli/pluginupdate.mjs');
  const z = describeChange({ version: '1', body: '**升級須知**：更新後**需要重啟 devhub 伺服器**。\n\n- **新增 A**：a' }), n = describeChange({ version: '2', body: '**升級須知**：**不需重啟 devhub 伺服器**。\n- x' }), e = describeChange({ version: '3', body: '**Upgrade notes**: **requires restarting the devhub server**.' });
  assert.deepEqual([z.restart, n.restart, e.restart], [true, false, true]);
  assert.deepEqual(z.titles, ['新增 A']);
});

test('changelogSections 解析版本標題的發布日期；舊的無日期標題與 Keep a Changelog 格式都能讀', async () => {
  const { describeChange } = await import('../src/cli/pluginupdate.mjs');
  const md = '## [Unreleased]\n\n- x\n\n## 0.5.0 — 2026-12-01\n\n- **新增 A**：a\n\n## [0.4.1] - 2026-11-30\n\n- b\n\n## 0.4.0\n\n- c\n';
  const s = changelogSections(md);
  assert.deepEqual(s.map((x) => [x.version, x.date]), [['0.5.0', '2026-12-01'], ['0.4.1', '2026-11-30'], ['0.4.0', null]]);
  assert.equal(s[0].body, '- **新增 A**：a', '標題的日期不會混進內文');
  assert.equal(describeChange(s[0]).date, '2026-12-01');
  assert.equal(describeChange(s[2]).date, null);
  assert.deepEqual(changesBetween(md, '0.4.0').map((x) => x.version), ['0.5.0', '0.4.1']);
});

test('沒有 claude 指令（只裝 Claude 桌面 App）：更新與遷移提示改說在 App 內用 /plugin 介面，不給 claude plugin 指令', () => {
  const n = noticeFrom({ remote: '0.3.3' }, '0.3.2', {}, null, false);
  assert.match(n, /有新版 0\.3\.3.*\/plugin 介面/);
  assert.doesNotMatch(n, /claude plugin/);
  const m = noticeFrom({ remote: '0.8.0' }, '0.7.0', {}, 'git@old/x.git', false);
  assert.match(m, /\/plugin 介面/);
  assert.doesNotMatch(m, /claude plugin/);
});

test('claudeOnPath：依 PATH 找 claude 執行檔（Windows 的 Path 鍵不分大小寫）', () => {
  const d = tmp(), exe = path.join(d, process.platform === 'win32' ? 'claude.exe' : 'claude');
  assert.equal(claudeOnPath({ PATH: d, Path: d }), false);
  fs.writeFileSync(exe, '');
  assert.equal(claudeOnPath({ [process.platform === 'win32' ? 'Path' : 'PATH']: `${os.tmpdir()}${path.delimiter}${d}` }), true);
});
