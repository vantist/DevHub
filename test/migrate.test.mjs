// 設定檔／狀態檔的格式版本與 migration：舊版（0.3.x、0.4.0）fixture 能載入並轉成目前格式、冪等、備份、拒絕較新格式、行為不變。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrate, migrateFile, readVersioned, writeVersioned, assertNotNewer, schemaOf, SchemaTooNewError, CONFIG_SCHEMA, STATE_SCHEMA } from '../src/server/migrate.mjs';
import { buildTable, matchRoute } from '../src/server/proxy.mjs';
import { readinessOf } from '../src/shared/health.mjs';
import { validateService } from '../src/server/svc.mjs';

const FX = new URL('./fixtures/legacy/', import.meta.url);
const fx = (name) => JSON.parse(fs.readFileSync(new URL(name, FX), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-migrate-'));
const put = (name, data) => { const f = path.join(tmp, name); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2)); return f; };
const baks = (f) => fs.readdirSync(tmp).filter((n) => n.startsWith(`${path.basename(f)}.bak-`));

for (const v of ['0.3.2', '0.4.0']) {
  test(`${v} 設定檔：載入後是目前格式，舊欄位都轉換掉，其餘內容不變`, () => {
    const raw = fx(`${v}.services.json`), r = migrate('config', raw);
    assert.equal(schemaOf(raw), 0);
    assert.deepEqual([r.from, r.to, r.changed], [0, CONFIG_SCHEMA, true]);
    assert.equal(r.data.schemaVersion, CONFIG_SCHEMA);
    for (const s of Object.values(r.data.services)) assert.ok(!('rewriteHeaders' in s) && !('readyCmd' in s), '舊欄位已轉換');
    assert.ok(!r.data.proxy.rules.some((x) => 'rewriteHeaders' in (x.proxy ?? {})));
    assert.deepEqual(r.data.stacks, raw.stacks);
    assert.deepEqual(r.data.server, raw.server);
    assert.equal(JSON.stringify(raw).includes('schemaVersion'), false, '不改傳入物件');
  });

  test(`${v} 設定檔：migration 冪等`, () => {
    const once = migrate('config', fx(`${v}.services.json`)).data, twice = migrate('config', once);
    assert.equal(twice.changed, false);
    assert.deepEqual(twice.data, once);
  });

  test(`${v} 設定檔：轉換前後的路由行為與就緒探測完全相同`, () => {
    const raw = fx(`${v}.services.json`), now = migrate('config', raw).data;
    const route = (cfg, u) => matchRoute(u, buildTable(cfg));
    for (const u of ['/api/x', '/web/', '/legacy/page', '/none']) assert.deepEqual(route(now, u), route(raw, u), `代理路由 ${u}（含 responseHeaders 合併）行為不變`);
    for (const k of Object.keys(raw.services)) assert.deepEqual(readinessOf(now.services[k]), readinessOf(raw.services[k]) && { ...readinessOf(raw.services[k]), source: readinessOf(now.services[k])?.source }, `${k} 就緒探測不變`);
  });

  test(`${v} 狀態檔：補齊欄位、保留程序記錄`, () => {
    const raw = fx(`${v}.state.json`), r = migrate('state', raw);
    assert.deepEqual([r.from, r.to], [0, STATE_SCHEMA]);
    assert.deepEqual(Object.keys(r.data).sort(), ['activeStacks', 'desired', 'lastOp', 'prestart', 'procs', 'schemaVersion', 'selected', 'worktreeInit']);
    assert.deepEqual(r.data.procs, raw.procs, '受管程序記錄原樣保留（接管用）');
    assert.equal(migrate('state', r.data).changed, false);
  });
}

test('rewriteHeaders 併入 responseHeaders：同一標頭兩邊都有時以 responseHeaders 為準；舊欄位不留', () => {
  const d = migrate('config', fx('0.4.0.services.json')).data.services.web;
  assert.deepEqual(d.responseHeaders, { 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': [{ from: 'a', to: 'b' }] });
});

test('readyCmd → healthcheck.exec（單次逾時 15 秒不變）；已有 healthcheck 時舊欄位直接拿掉', () => {
  const cfg = migrate('config', { services: { a: { kind: 'container', readyCmd: ' redis-cli ping ' }, b: { kind: 'container', readyCmd: 'x', healthcheck: { tcp: true } }, c: { kind: 'container', readyCmd: '  ' } } }).data.services;
  assert.deepEqual(cfg.a, { kind: 'container', healthcheck: { exec: 'redis-cli ping', timeoutSec: 15 } });
  assert.deepEqual(cfg.b, { kind: 'container', healthcheck: { tcp: true } });
  assert.deepEqual(cfg.c, { kind: 'container' });
});

test('轉換後的服務通過編輯驗證（UI 開啟舊設定存檔不會因舊欄位被擋）', () => {
  const cfg = migrate('config', fx('0.3.2.services.json')).data;
  for (const k of ['api', 'db']) assert.doesNotThrow(() => validateService(cfg.services, { key: k, ...cfg.services[k] }, { isNew: false }), k);
});

test('migrateFile：舊格式先備份（內容與原檔相同）再寫回；已是目前格式不動；不存在回 null', () => {
  const f = put('a.services.json', fs.readFileSync(new URL('0.3.2.services.json', FX), 'utf8'));
  const orig = fs.readFileSync(f, 'utf8'), now = Date.parse('2026-01-02T03:04:05.678Z');
  const r = migrateFile('config', f, { now });
  assert.equal(r.migrated, true);
  assert.equal(r.backup, `${f}.bak-2026-01-02T03-04-05-678Z`);
  assert.equal(fs.readFileSync(r.backup, 'utf8'), orig);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).schemaVersion, CONFIG_SCHEMA);
  const again = migrateFile('config', f);
  assert.deepEqual([again.migrated, again.backup], [false, null]);
  assert.equal(baks(f).length, 1);
  assert.equal(migrateFile('config', path.join(tmp, 'nope.json')), null);
});

test('比自己新的格式：migrate、readVersioned、migrateFile、writeVersioned、assertNotNewer 都拒絕，檔案不動、不備份', () => {
  const newer = { schemaVersion: CONFIG_SCHEMA + 1, services: { x: { future: true } } };
  const f = put('new.services.json', newer), before = fs.readFileSync(f, 'utf8');
  for (const fn of [() => migrate('config', newer, f), () => readVersioned('config', f), () => migrateFile('config', f), () => writeVersioned('config', f, { services: {} }), () => assertNotNewer('config', newer, f)]) {
    assert.throws(fn, (e) => e instanceof SchemaTooNewError && e.status === 409 && /schemaVersion \d+ 比這版 devhub 支援的 \d+ 新.*更新 devhub/.test(e.message));
  }
  assert.equal(fs.readFileSync(f, 'utf8'), before);
  assert.equal(baks(f).length, 0);
  assert.throws(() => migrate('state', { schemaVersion: STATE_SCHEMA + 1 }), SchemaTooNewError);
});

test('writeVersioned：蓋上目前版本；磁碟上是舊格式（被舊版寫回或手動還原）先備份再寫', () => {
  const f = put('w.services.json', fx('0.4.0.services.json'));
  writeVersioned('config', f, { services: {} }, { now: 1_700_000_000_000 });
  assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { services: {}, schemaVersion: CONFIG_SCHEMA });
  assert.equal(baks(f).length, 1);
  writeVersioned('config', f, { services: { a: {} } });
  assert.equal(baks(f).length, 1, '已是目前格式不再備份');
  const fresh = path.join(tmp, 'brand-new.json');
  writeVersioned('config', fresh, { services: {} });
  assert.equal(JSON.parse(fs.readFileSync(fresh, 'utf8')).schemaVersion, CONFIG_SCHEMA);
});

test('壞掉的 schemaVersion 當作 0；內容不是 JSON 或不是物件時丟清楚的錯，不動檔案', () => {
  assert.equal(schemaOf({ schemaVersion: 'x' }), 0);
  assert.equal(schemaOf({ schemaVersion: -1 }), 0);
  assert.equal(migrate('config', { schemaVersion: 'x', services: {} }).data.schemaVersion, CONFIG_SCHEMA);
  const f = put('bad.json', '{ not json');
  assert.throws(() => readVersioned('config', f), /不是有效的 JSON/);
  assert.throws(() => migrate('state', []), /必須是物件/);
  assert.equal(fs.readFileSync(f, 'utf8'), '{ not json');
});

test('0.8.0（schemaVersion 1）→ 目前格式：只新增選填欄位 worktreeInit，其餘資料不變、冪等、設定檔備份後才寫回', () => {
  const rawC = fx('0.8.0.services.json'), rawS = fx('0.8.0.state.json');
  assert.equal(schemaOf(rawC), 1);
  const c = migrate('config', rawC), s = migrate('state', rawS);
  assert.deepEqual([c.from, c.to, c.changed, s.from, s.to, s.changed], [1, CONFIG_SCHEMA, true, 1, STATE_SCHEMA, true]);
  assert.deepEqual({ ...c.data, schemaVersion: 1 }, rawC, '設定檔除了版本號沒有任何改變（沒有 worktreeInit 欄位＝行為不變）');
  assert.deepEqual(s.data.worktreeInit, {});
  assert.deepEqual(Object.keys(s.data.desired), Object.keys(rawS.procs), '升級當下執行中的服務列入重開機後恢復清單');
  assert.deepEqual({ ...s.data, worktreeInit: undefined, desired: undefined, schemaVersion: 1 }, { ...rawS, worktreeInit: undefined, desired: undefined }, '狀態檔其餘欄位（受管程序記錄）原樣保留');
  assert.equal(migrate('config', c.data).changed, false); assert.equal(migrate('state', s.data).changed, false);
  const f = put('v1.services.json', rawC);
  const r = migrateFile('config', f);
  assert.equal(r.migrated, true); assert.equal(baks(f).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).schemaVersion, CONFIG_SCHEMA);
});

test('0.9.0（schemaVersion 2）→ 目前格式：服務新增選填 worktreeInit，既有的專案層設定與其餘資料原樣保留、冪等', () => {
  const raw = fx('0.9.0.services.json');
  assert.equal(schemaOf(raw), 2);
  const c = migrate('config', raw);
  assert.deepEqual([c.from, c.to, c.changed], [2, CONFIG_SCHEMA, true]);
  assert.deepEqual({ ...c.data, schemaVersion: 2 }, raw, '除了版本號沒有任何改變（專案層 worktreeInit 原樣，服務沒有服務層欄位＝行為不變）');
  assert.equal(migrate('config', c.data).changed, false);
});

test('0.9.1（schemaVersion 3）→ 4：服務新增選填 restartAt，既有的服務層 worktreeInit 與其餘資料原樣保留、冪等', () => {
  const raw = fx('0.9.1.services.json');
  assert.equal(schemaOf(raw), 3);
  const c = migrate('config', raw);
  assert.deepEqual([c.from, c.to, c.changed], [3, CONFIG_SCHEMA, true]);
  assert.deepEqual({ ...c.data, schemaVersion: 3 }, raw, '除了版本號沒有任何改變（沒有 restartAt＝不會定時重啟，行為不變）');
  assert.ok(Object.values(c.data.services).every((s) => !('restartAt' in s)));
  assert.equal(migrate('config', c.data).changed, false);
});

test('0.10.0（schemaVersion 4）→ 5：worktreeInit 新增選填 run，既有的專案層、服務層設定與 restartAt 原樣保留、冪等', () => {
  const raw = fx('0.10.0.services.json');
  assert.equal(schemaOf(raw), 4);
  assert.ok(Object.values(raw.services).some((s) => s.worktreeInit), 'fixture 含服務層 worktreeInit');
  const c = migrate('config', raw);
  assert.deepEqual([c.from, c.to, c.changed], [4, 5, true]);
  assert.deepEqual({ ...c.data, schemaVersion: 4 }, raw, '除了版本號沒有任何改變（沒有 run 欄位＝行為不變）');
  assert.equal(migrate('config', c.data).changed, false);
});
