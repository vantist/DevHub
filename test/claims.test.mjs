import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClaims, ClaimError, CLAIM_MAX_TTL_MS, publicClaim } from '../src/server/claims.mjs';
import { assertMode } from './platform-helpers.mjs';

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-claims-')), 'claims.json');
const mk = (f = file(), t = { now: 1_000_000 }) => ({ f, t, c: createClaims({ file: f, now: () => t.now }) });
const base = { service: 'api', worktree: '/w', actor: 'agent:a', session: 's1' };

test('claim：建立、同 session 改寫、他人持有時 409 並帶持有者', () => {
  const { c } = mk();
  c.claim({ ...base, ttlMs: 60_000 });
  assert.equal(c.get('api').session, 's1');
  c.claim({ ...base, worktree: '/w2', ttlMs: 60_000 }); // 同 session 可改 worktree
  assert.equal(c.get('api').worktree, '/w2');
  assert.throws(() => c.claim({ ...base, session: 's2', actor: 'agent:b' }), (e) => e instanceof ClaimError && e.status === 409 && e.claims[0].actor === 'agent:a');
});

test('到期自動失效；sweep 回傳到期者並清除；到期後他人可 claim', () => {
  const { c, t } = mk();
  c.claim({ ...base, ttlMs: 60_000 });
  t.now += 59_000;
  assert.ok(c.get('api'));
  t.now += 2_000;
  assert.equal(c.get('api'), null);
  assert.deepEqual(c.list(), []);
  assert.deepEqual(c.sweep().map((x) => x.service), ['api']);
  assert.deepEqual(c.sweep(), []);
  c.claim({ ...base, session: 's2', actor: 'agent:b' });
  assert.equal(c.get('api').session, 's2');
});

test('renew 只有持有者；release 只有持有者（force 例外）；ttl 範圍', () => {
  const { c, t } = mk();
  c.claim({ ...base, ttlMs: 60_000 });
  t.now += 30_000;
  assert.equal(c.renew({ service: 'api', session: 's1', ttlMs: 120_000 }).expiresAt, t.now + 120_000);
  assert.throws(() => c.renew({ service: 'api', session: 's2' }), /只有持有者/);
  assert.throws(() => c.renew({ service: 'nope', session: 's1' }), (e) => e.status === 404);
  assert.throws(() => c.release({ service: 'api', session: 's2' }), /只有持有者/);
  assert.equal(c.release({ service: 'api', session: 'x', force: true }).actor, 'agent:a');
  assert.equal(c.release({ service: 'api', session: 's1' }), null);
  assert.throws(() => c.claim({ ...base, ttlMs: CLAIM_MAX_TTL_MS + 1 }), (e) => e.status === 400);
  assert.throws(() => c.claim({ ...base, ttlMs: 10 }), (e) => e.status === 400);
  assert.throws(() => c.claim({ ...base, session: '' }), (e) => e.status === 400);
});

test('持久化：重新載入仍在；檔案 600；損毀的檔案視為空而不崩潰', () => {
  const { c, f, t } = mk();
  c.claim({ ...base, ttlMs: 60_000 });
  assertMode(fs.statSync(f).mode & 0o777, 0o600);
  assert.equal(createClaims({ file: f, now: () => t.now }).get('api').actor, 'agent:a');
  fs.writeFileSync(f, '{broken');
  assert.deepEqual(createClaims({ file: f, now: () => t.now }).list(), []);
});

test('origin（保留者所在 worktree）：有帶就記錄並對外顯示；舊資料沒有 origin 照樣讀得到', () => {
  const { f, c } = mk();
  c.claim({ ...base, origin: '/repo/wt-a', ttlMs: 60_000 });
  assert.equal(publicClaim(c.get('api')).origin, '/repo/wt-a');
  fs.writeFileSync(f, JSON.stringify({ web: { service: 'web', worktree: '/w', actor: 'agent', session: 's9', createdAt: 1, expiresAt: 9_999_999 } }));
  const old = createClaims({ file: f, now: () => 1_000_000 });
  assert.equal(old.get('web').session, 's9');
  assert.equal('origin' in publicClaim(old.get('web')), false);
});
