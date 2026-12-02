import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAudit, describeOp } from '../src/server/audit.mjs';
import { parseActor, parseOrigin } from '../src/server/security.mjs';
import { selectLogLines } from '../src/shared/lib.mjs';
import { assertMode } from './platform-helpers.mjs';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-audit-')), 'audit.jsonl');
const NOW = () => Date.UTC(2026, 0, 2); // 固定「現在」，避免測試資料的時間因真實日期而被當成過期
const entry = (i, o = {}) => ({ ts: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), actor: 'ui', action: 'start', target: `s${i}`, result: 'ok', ms: 1, ...o });

test('parseActor：沒帶＝ui；agent:名稱 保留；格式不符＝unknown', () => {
  assert.equal(parseActor(undefined), 'ui');
  assert.equal(parseActor('agent:claude'), 'agent:claude');
  assert.equal(parseActor('agent'), 'agent');
  assert.equal(parseActor('Agent:<script>'), 'unknown');
  assert.equal(parseActor('agent:' + 'x'.repeat(41)), 'unknown');
});

test('parseOrigin：絕對路徑（POSIX、Windows）解碼後保留；相對路徑、控制字元、過長、壞編碼＝null', () => {
  assert.equal(parseOrigin(encodeURIComponent('/Users/me/專案/wt')), '/Users/me/專案/wt');
  assert.equal(parseOrigin(encodeURIComponent('C:\\src\\wt')), 'C:\\src\\wt');
  assert.equal(parseOrigin(undefined), null);
  assert.equal(parseOrigin('rel/path'), null);
  assert.equal(parseOrigin(encodeURIComponent('/a\nb')), null);
  assert.equal(parseOrigin('/' + 'x'.repeat(1100)), null);
  assert.equal(parseOrigin('%E0%A4%A'), null);
});

test('describeOp：唯讀與下拉選擇不記；操作只留白名單欄位，不含 env 值與 token', () => {
  assert.equal(describeOp('GET', ['state']), null);
  assert.deepEqual(describeOp('POST', ['server', 'restart']), { action: 'server.restart' });
  assert.equal(describeOp('POST', ['services', 'api', 'select'], { worktree: '/w' }), null);
  assert.equal(describeOp('POST', ['tls', 'test'], { token: 'x' }), null);
  const add = describeOp('POST', ['services'], { key: 'k', env: { SECRET: 's3cr3t' }, cmd: 'run' });
  assert.deepEqual(add, { action: 'service.add', target: 'k', params: { fields: ['cmd', 'env', 'key'] } });
  assert.ok(!JSON.stringify(add).includes('s3cr3t'));
  const tls = describeOp('POST', ['tls', 'apply'], { settings: { host: 'a.b', dnsProvider: 'duckdns' }, token: 'TOKEN123' });
  assert.deepEqual(tls.params, { fields: ['dnsProvider', 'host'], tokenProvided: true });
  assert.ok(!JSON.stringify(tls).includes('TOKEN123'));
  assert.equal(describeOp('POST', ['groups', 'P', 'start'], { restart: true, repoWorktrees: { r: '/w' } }).action, 'group.restart');
  assert.equal(describeOp('POST', ['stacks', 'S', 'start'], {}).action, 'stack.start');
  assert.equal(describeOp('POST', ['proxy', 'renew']).action, 'proxy.renew');
  assert.equal(describeOp('POST', ['machine', 'start']).action, 'machine.start');
  assert.deepEqual(describeOp('POST', ['machine', 'stop'], { confirm: true }), { action: 'machine.stop' });
  assert.equal(describeOp('POST', ['services', 'postgres', 'restart'], {}).action, 'restart'); // 容器服務與程序服務同一套動作
  assert.equal(describeOp('POST', ['services', 'a', 'rebuild'], { restart: true }).params.restart, true);
});

test('createAudit：append 與查詢（新到舊）；篩選 actor／target／since／limit', () => {
  const a = createAudit({ file: tmp(), now: NOW });
  a.append(entry(1, { actor: 'agent:claude' }));
  a.append(entry(2, { actor: 'ui' }));
  a.append(entry(3, { actor: 'agent:codex', target: 'group', services: ['s1', 'api'] }));
  assert.deepEqual(a.query().map((e) => e.target), ['group', 's2', 's1']);
  assert.deepEqual(a.query({ actor: 'agent' }).map((e) => e.actor), ['agent:codex', 'agent:claude']);
  assert.deepEqual(a.query({ actor: 'agent:claude' }).map((e) => e.target), ['s1']);
  assert.deepEqual(a.query({ actor: 'ui' }).map((e) => e.target), ['s2']);
  assert.deepEqual(a.query({ target: 'api' }).map((e) => e.target), ['group']); // 命中組合影響到的服務
  assert.equal(a.query({ since: entry(3).ts }).length, 1);
  assert.equal(a.query({ limit: 2 }).length, 2);
  assertMode(fs.statSync(a.file).mode & 0o777, 0o600);
});

test('createAudit：超過筆數輪替成 audit.1.jsonl，查詢仍跨兩份，且只保留一份備份', () => {
  const file = tmp();
  const a = createAudit({ file, maxEntries: 3, now: NOW });
  for (let i = 1; i <= 4; i++) a.append(entry(i)); // 第 4 筆寫入前已達 3 筆 → 不輪替（> 才輪替），寫完 4 筆
  a.append(entry(5)); // 第 5 筆前 count=4 > 3 → 輪替，新檔只有第 5 筆
  const backup = file.replace('.jsonl', '.1.jsonl');
  assert.equal(fs.readFileSync(backup, 'utf8').trim().split('\n').length, 4);
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
  assert.deepEqual(a.query().map((e) => e.target), ['s5', 's4', 's3', 's2', 's1']);
  for (let i = 6; i <= 10; i++) a.append(entry(i)); // 再輪替一次：舊備份被覆蓋
  assert.ok(!a.query().some((e) => e.target === 's1'));
});

test('createAudit：最舊一筆超過 30 天（重新載入時）輪替', () => {
  const file = tmp();
  const day = 86_400_000, t0 = Date.parse('2026-01-01T00:00:00Z');
  const a = createAudit({ file, now: () => t0 });
  a.append({ ...entry(0), ts: new Date(t0).toISOString() });
  const b = createAudit({ file, now: () => t0 + 31 * day }); // 模擬 31 天後重啟
  assert.ok(fs.existsSync(file.replace('.jsonl', '.1.jsonl')));
  assert.equal(fs.existsSync(file), false);
  b.append({ ...entry(1), ts: new Date(t0 + 31 * day).toISOString() });
  assert.equal(b.query().length, 2);
});

test('selectLogLines：tail、since（行首 ISO 時間，無時間的行沿用前一個）', () => {
  const text = '[devhub] 2026-01-01T00:00:00.000Z 啟動 a\nold1\nold2\n[devhub] 2026-01-01T01:00:00.000Z 重新建置 a\nnew1\nnew2\n';
  assert.deepEqual(selectLogLines(text, { tail: 2 }), ['new1', 'new2']);
  assert.deepEqual(selectLogLines(text, { tail: 0 }).length, 6);
  assert.deepEqual(selectLogLines(text, { tail: 0, since: Date.parse('2026-01-01T00:30:00Z') }), ['[devhub] 2026-01-01T01:00:00.000Z 重新建置 a', 'new1', 'new2']);
  assert.deepEqual(selectLogLines('x\ny\n', { tail: 0, since: 10, mtimeMs: 5 }), []);
  assert.deepEqual(selectLogLines('x\ny\n', { tail: 0, since: 10, mtimeMs: 50 }), ['x', 'y']);
});
