// 發布與相容檢查：核心雜湊把關（改了核心檔案卻沒升 coreVersion 就失敗）、重啟判斷、管理 API 協定閘門、介面資產來源、更新提示文字。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFiles, coreHash, readRelease, coreDiffers, needsMigration, apiGate, API_VERSION, MIN_CLI_API } from '../src/shared/release.mjs';
import { CONFIG_SCHEMA, STATE_SCHEMA } from '../src/server/migrate.mjs';
import { createAssets, hashAssets, ASSET_FILES } from '../src/server/assets.mjs';
import { updateInfo } from '../src/shared/serverctl.mjs';
import { noticeFrom, restartText } from '../src/cli/pluginupdate.mjs';
import { createUpdateService } from '../src/server/updatecheck.mjs';
import { updatePill, updateNote, canRestartServer } from '../src/ui/headerstate.mjs';
import { createPlatform } from '../src/shared/platform.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('核心檔案雜湊與 package.json 的 devhub 宣告一致（改了核心檔案請執行 node scripts/core-hash.mjs --bump）', () => {
  const rel = readRelease(ROOT);
  assert.ok(rel.coreVersion >= 1, 'package.json 要有 devhub.coreVersion');
  assert.equal(coreHash(ROOT), rel.coreHash, `核心檔案已變更但沒有升 coreVersion：執行 node scripts/core-hash.mjs --bump（目前 coreVersion ${rel.coreVersion}）`);
  assert.deepEqual([rel.configSchema, rel.stateSchema], [CONFIG_SCHEMA, STATE_SCHEMA], 'package.json 的 configSchema／stateSchema 要與 migrate.mjs 一致（--bump 會寫入）');
});

test('核心檔案清單：伺服器載入的 .mjs；CLI、MCP、前端模組、hook 不算', () => {
  const core = coreFiles(ROOT);
  for (const f of ['devhub.mjs', 'src/server/main.mjs', 'src/server/migrate.mjs', 'src/shared/release.mjs', 'src/server/assets.mjs', 'src/shared/serverctl.mjs', 'src/server/proxy.mjs', 'src/shared/lib.mjs']) assert.ok(core.includes(f), f);
  for (const f of ['src/cli/cli.mjs', 'src/cli/cli-admin.mjs', 'src/cli/cliutil.mjs', 'src/cli/clihelp.mjs', 'src/cli/mcp.mjs', 'src/ui/headerstate.mjs', 'src/ui/notify.mjs', 'src/ui/logdock.mjs', 'src/ui/stackstate.mjs', 'src/ui/uptime.mjs', 'src/ui/svcinfo.mjs']) assert.ok(!core.includes(f), `${f} 不是核心`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-core-'));
  fs.writeFileSync(path.join(tmp, 'devhub.mjs'), "import './a.mjs'; const x = await import('./b.mjs');");
  fs.writeFileSync(path.join(tmp, 'a.mjs'), "import { y } from './c.mjs';"); fs.writeFileSync(path.join(tmp, 'b.mjs'), ''); fs.writeFileSync(path.join(tmp, 'c.mjs'), ''); fs.writeFileSync(path.join(tmp, 'other.mjs'), '');
  assert.deepEqual(coreFiles(tmp), ['a.mjs', 'b.mjs', 'c.mjs', 'devhub.mjs']);
  const h = coreHash(tmp); fs.writeFileSync(path.join(tmp, 'other.mjs'), 'changed'); assert.equal(coreHash(tmp), h, '非核心檔案不影響雜湊');
  fs.writeFileSync(path.join(tmp, 'c.mjs'), 'changed'); assert.notEqual(coreHash(tmp), h);
});

test('coreDiffers：核心版本不同、任一邊未知（舊版沒宣告）都算不同；同版本但雜湊不同也算（開發中的 clone）', () => {
  assert.equal(coreDiffers({ coreVersion: 2 }, { coreVersion: 2 }), false);
  assert.equal(coreDiffers({ coreVersion: 2 }, { coreVersion: 3 }), true);
  assert.equal(coreDiffers({ coreVersion: null }, { coreVersion: 2 }), true);
  assert.equal(coreDiffers({ coreVersion: 2 }, undefined), true);
  assert.equal(coreDiffers({ coreVersion: 2, coreHash: 'a' }, { coreVersion: 2, coreHash: 'b' }), true);
  assert.equal(coreDiffers({ coreVersion: 2, coreHash: 'a' }, { coreVersion: 2 }), false);
});

test('needsMigration：遠端格式版本較高才需要；遠端沒宣告不算', () => {
  assert.equal(needsMigration({ configSchema: 1, stateSchema: 1 }, { configSchema: 2, stateSchema: 1 }), true);
  assert.equal(needsMigration({ configSchema: 1, stateSchema: 1 }, { configSchema: 1, stateSchema: 2 }), true);
  assert.equal(needsMigration({ configSchema: 1, stateSchema: 1 }, { configSchema: 1, stateSchema: 1 }), false);
  assert.equal(needsMigration({ configSchema: null }, { configSchema: 1 }), true);
  assert.equal(needsMigration({ configSchema: 1 }, null), false);
});

// ---------- CLI／MCP／hook 與伺服器的 API 協定相容矩陣 ----------
test('apiGate：舊 CLI（沒有標頭但有 actor）視為協定 0、瀏覽器不檢查；最低版本升高後舊 CLI 得到清楚的 426', () => {
  assert.equal(MIN_CLI_API, 0, '目前所有舊版 CLI 都相容');
  assert.equal(apiGate({ 'x-devhub-api': String(API_VERSION), 'x-devhub-actor': 'agent:x' }), null, '新 CLI → 新 server');
  assert.equal(apiGate({ 'x-devhub-actor': 'agent:x' }), null, '舊 CLI（0.3.x、0.4.0）→ 新 server');
  assert.equal(apiGate({}), null, '瀏覽器與 curl 不檢查');
  const g = apiGate({ 'x-devhub-actor': 'agent:x' }, 2);
  assert.equal(g.status, 426); assert.match(g.message, /協定版本（0）.*最低 2.*更新 devhub plugin/);
  assert.equal(apiGate({ 'x-devhub-api': '1' }, 2).status, 426);
  assert.equal(apiGate({ 'x-devhub-api': '2' }, 2), null);
  assert.equal(apiGate({ 'x-devhub-api': 'abc' }, 0).status, 426, '壞值不放行');
});

// ---------- 介面資產來源 ----------
function pluginDir(parent, name, { version, core = 1, name_ = 'devhub', ui = name } = {}) {
  const d = path.join(parent, name); fs.mkdirSync(path.join(d, 'src', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: name_, version, devhub: { coreVersion: core, coreHash: 'x' } }));
  fs.writeFileSync(path.join(d, 'src', 'ui', 'index.html'), `<html><head></head>${ui}</html>`);
  for (const f of ASSET_FILES) if (f !== 'src/ui/index.html') { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), `${f}:${ui}`); }
  return d;
}
const mkAssets = (root, run, o = {}) => { let t = 0; const a = createAssets({ runtimeRoot: run, sourceRoot: o.source ?? path.join(root, '1.0.0'), version: '1.0.0', coreVersion: 1, now: () => t, ...o }); return { a, tick: (ms) => { t += ms; } }; };

test('介面資產：新版本目錄（核心相同）出現後即時換上；核心不同不換、回報已安裝版本；絕不倒退；非 devhub 目錄略過', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-assets-')), run = pluginDir(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-rt-')), 'runtime', { version: '1.0.0', ui: 'run' }); // 執行期複本在設定目錄，不與版本目錄同層
  pluginDir(root, '1.0.0', { version: '1.0.0', ui: 'v100' });
  const { a, tick } = mkAssets(root, run);
  assert.equal(a.current().version, '1.0.0');
  assert.match(a.read('src/ui/index.html').toString(), /v100/);
  const h0 = a.current().hash;

  pluginDir(root, '1.1.0', { version: '1.1.0', ui: 'v110' }); pluginDir(root, 'stranger', { version: '9.9.9', name_: 'other', ui: 'x' });
  assert.equal(a.current().version, '1.0.0', 'TTL 內不重掃');
  tick(3000);
  assert.equal(a.current().version, '1.1.0');
  assert.match(a.read('src/ui/index.html').toString(), /v110/);
  assert.notEqual(a.current().hash, h0, '介面雜湊變了，頁面據此提示重新整理');
  assert.equal(a.current().installed.version, '1.1.0');

  pluginDir(root, '1.2.0', { version: '1.2.0', core: 2, ui: 'v120' });
  tick(3000);
  assert.equal(a.current().version, '1.1.0', '核心不同的版本不換介面（舊 API 配新介面會壞）');
  assert.deepEqual([a.current().installed.version, a.current().installed.coreVersion], ['1.2.0', 2]);

  pluginDir(root, '0.9.0', { version: '0.9.0', ui: 'old' }); tick(3000);
  assert.equal(a.current().version, '1.1.0', '舊版本目錄不會讓介面倒退');
});

test('介面資產：選中的目錄讀不到時退回執行期複本；沒有任何候選時用執行期複本；git clone 不掃同層目錄', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-assets-')), run = pluginDir(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-rt-')), 'runtime', { version: '1.0.0', ui: 'run' }); // 執行期複本在設定目錄，不與版本目錄同層
  const src = pluginDir(root, '1.0.0', { version: '1.0.0', ui: 'v100' });
  const { a, tick } = mkAssets(root, run);
  assert.match(a.read('src/ui/index.html').toString(), /v100/);
  fs.rmSync(path.join(src, 'src', 'ui', 'index.html')); fs.rmSync(path.join(src, 'src', 'ui', 'tokens.css'));
  assert.match(a.read('src/ui/tokens.css').toString(), /run/, '讀不到退回複本');
  fs.rmSync(src, { recursive: true }); tick(3000);
  assert.equal(a.current().root, run); assert.equal(a.current().installed, null);

  const clone = pluginDir(root, 'clone', { version: '1.0.0', ui: 'clone' }); fs.mkdirSync(path.join(clone, '.git')); pluginDir(root, '2.0.0', { version: '2.0.0', ui: 'sibling' });
  const c = mkAssets(root, run, { source: clone });
  assert.equal(c.a.current().root, clone, 'clone 的介面檔案即時生效');
  assert.equal(c.a.current().installed.version, '1.0.0', 'clone 不掃同層');
});

// ---------- 更新提示 ----------
test('updateInfo：核心相同＝不需重啟、介面已即時套用；核心不同＝只重啟 devhub 伺服器（服務不受影響）；未知＝保守要重啟；有 migration 時說明', () => {
  const p = createPlatform('linux');
  const st = (o) => ({ running: true, managed: true, root: '/rt/1.0.0-aaaaaaaa', runtimeRoot: '/rt/1.0.0-aaaaaaaa', sourceRoot: '/plugin/1.0.0', version: '1.0.0', coreVersion: 1, coreHash: 'h1', configSchema: 1, stateSchema: 1, ...o });
  const cli = (o) => ({ root: '/plugin/1.1.0', version: '1.1.0', coreVersion: 1, coreHash: 'h1', configSchema: 1, stateSchema: 1, ...o });
  const same = updateInfo(st(), cli(), p);
  assert.equal(same.restart, false); assert.match(same.message, /核心相同，不需重啟.*重新整理/);
  const diff = updateInfo(st(), cli({ coreVersion: 2, coreHash: 'h2' }), p);
  assert.equal(diff.restart, true); assert.match(diff.message, /devhub server restart.*只重啟 devhub 伺服器，它管理的服務不受影響/); assert.doesNotMatch(diff.message, /轉換/);
  assert.match(updateInfo(st(), cli({ coreVersion: 2, coreHash: 'h2', configSchema: 2 }), p).message, /自動轉換設定檔與狀態檔格式（先備份為 \.bak-<時間>）/);
  assert.equal(updateInfo(st({ coreVersion: null, coreHash: null }), cli(), p).restart, true, '舊版伺服器沒有宣告核心版本：視為要重啟');
});

test('更新提示文字：不需重啟／需重啟（服務不受影響）／會自動轉換設定', () => {
  assert.match(restartText(false), /不需重啟.*重新整理/);
  assert.match(restartText(true), /devhub server restart.*受管服務不受影響/);
  assert.match(restartText(true, true), /自動轉換設定檔與狀態檔格式/);
  const cache = { remote: '1.1.0', remoteRelease: { coreVersion: 1, configSchema: 1, stateSchema: 1 } };
  const local = { coreVersion: 1, coreHash: 'h', configSchema: 1, stateSchema: 1 };
  assert.match(noticeFrom(cache, '1.0.0', local), /不需重啟 devhub 伺服器/);
  assert.match(noticeFrom({ ...cache, remoteRelease: { ...cache.remoteRelease, coreVersion: 2 } }, '1.0.0', local), /devhub server restart/);
  assert.match(noticeFrom({ remote: '1.1.0' }, '1.0.0', local), /devhub server restart/, '遠端沒宣告核心版本（舊版）：保守要重啟');
  assert.match(noticeFrom({ ...cache, remoteRelease: { coreVersion: 2, configSchema: 2, stateSchema: 1 } }, '1.0.0', local), /自動轉換設定檔/);
});

test('/api/update 狀態與膠囊：不需重啟的新版、需重啟的新版、已安裝但核心不同（需重啟）、介面已換新（重新整理）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-upd-')), root = path.join(dir, '1.0.0');
  fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '1.0.0', homepage: 'https://example.test/x' }));
  const env = { ...process.env, DEVHUB_CONFIG: path.join(dir, 'services.json') }; delete env.DEVHUB_NO_UPDATE_CHECK;
  const cacheFile = path.join(dir, 'update-check.json');
  const put = (o) => fs.writeFileSync(cacheFile, JSON.stringify({ checkedAt: Date.now(), failures: 0, ...o }));
  let installed = null;
  const assets = { current: () => ({ version: '1.0.0', installed }) };
  const svc = createUpdateService({ env, root, version: '1.0.0', coreVersion: 1, release: { coreVersion: 1, configSchema: 1, stateSchema: 1 }, assets });

  put({ remote: '1.1.0', remoteRelease: { coreVersion: 1, configSchema: 1, stateSchema: 1 } });
  let s = svc.status();
  assert.deepEqual([s.updateAvailable, s.restart, s.restartNeeded, s.migrates], [true, 'none', false, false]);
  assert.deepEqual(updatePill(s), { text: '新版 1.1.0', level: 'warn' });
  assert.match(updateNote(s).note, /不需重啟.*重新整理/);

  put({ remote: '1.1.0', remoteRelease: { coreVersion: 2, configSchema: 2, stateSchema: 1 } });
  s = svc.status();
  assert.deepEqual([s.restart, s.migrates], ['server', true]);
  assert.match(updateNote(s).note, /需要重啟 devhub 伺服器（服務不受影響）/);

  installed = { version: '1.1.0', coreVersion: 2, root: '/x' }; // 新版已下載，核心不同：伺服器還在舊核心
  s = svc.status();
  assert.deepEqual([s.restartNeeded, s.restartOnly, s.restart], [true, true, 'server']);
  assert.deepEqual(updatePill(s), { text: '需重啟伺服器', level: 'warn' });
  assert.match(updateNote(s).title, /需要重啟 devhub 伺服器/);

  // 新版已下載、核心相同：介面已即時換上，但執行中的伺服器仍是舊版，照樣提示重啟（回歸：執行 0.17.0、已安裝 0.19.0 時頁首找不到重啟鈕）
  installed = { version: '1.1.0', coreVersion: 1, root: '/x' };
  put({ remote: '1.1.0', remoteRelease: { coreVersion: 1, configSchema: 1, stateSchema: 1 } });
  s = svc.status();
  assert.deepEqual([s.updateAvailable, s.restartNeeded, s.installed, s.local], [false, false, '1.1.0', '1.0.0']);
  assert.equal(canRestartServer(s), true);
  assert.deepEqual(updatePill(s, true), { text: '需重啟伺服器', level: 'warn' });
  assert.match(updateNote(s).note, /執行中的仍是舊版/);

  installed = { version: '1.0.0', coreVersion: 1, root: '/x' }; // 已安裝的就是執行中的：沒有東西要做，只剩介面換新的提示
  put({ remote: '1.0.0', remoteRelease: { coreVersion: 1, configSchema: 1, stateSchema: 1 } });
  s = svc.status();
  assert.equal(canRestartServer(s), false);
  assert.equal(updatePill(s), null);
  assert.deepEqual(updatePill(s, true), { text: '介面已更新', level: 'ok' });
  assert.equal(updateNote(s, true).reload, true);
  assert.deepEqual(updatePill({ enabled: false }, true), { text: '介面已更新', level: 'ok' }, '停用版本檢查也能提示介面已更新');
});
