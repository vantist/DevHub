import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { needsRenewal, parseEnvFile, loadCloudflareToken, cloudflareDns, ensureCert, issueWithAcme, certDir, ensurePrivateDir } from '../src/server/certs.mjs';
import { assertMode } from './platform-helpers.mjs';

const DAY = 86_400_000;
const now = new Date('2026-11-26T00:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-c-'));

test('needsRenewal：距到期 30 天以內（含剛好 30 天）或無法判讀就需要續期', () => {
  assert.equal(needsRenewal(new Date(+now + 31 * DAY), now), false);
  assert.equal(needsRenewal(new Date(+now + 30 * DAY), now), true);
  assert.equal(needsRenewal(new Date(+now + 5 * DAY), now), true);
  assert.equal(needsRenewal(new Date(+now - DAY), now), true);
  assert.equal(needsRenewal(new Date('invalid'), now), true);
  assert.equal(needsRenewal(undefined, now), true);
});

test('parseEnvFile／loadCloudflareToken：環境變數優先，其次 cf.env；找不到時錯誤訊息不含 token', () => {
  assert.equal(parseEnvFile('# c\nOTHER=1\nexport CLOUDFLARE_API_TOKEN="abc 123"\n', 'CLOUDFLARE_API_TOKEN'), 'abc 123');
  assert.equal(parseEnvFile('CLOUDFLARE_API_TOKEN=tok\n', 'CLOUDFLARE_API_TOKEN'), 'tok');
  assert.equal(parseEnvFile('X=1', 'CLOUDFLARE_API_TOKEN'), null);
  assert.equal(loadCloudflareToken({ env: { CLOUDFLARE_API_TOKEN: 'fromenv' }, file: '/nope', readFile: () => { throw new Error('不應讀檔'); } }), 'fromenv');
  assert.equal(loadCloudflareToken({ env: {}, file: 'f', readFile: () => 'CLOUDFLARE_API_TOKEN=fromfile\n' }), 'fromfile');
  assert.throws(() => loadCloudflareToken({ env: {}, file: '/x/cf.env', readFile: () => { throw Object.assign(new Error('nf'), { code: 'ENOENT' }); } }), /找不到 CLOUDFLARE_API_TOKEN/);
});

test('cloudflareDns：逐層找 zone、建立並刪除 TXT；Authorization 只在標頭，錯誤訊息不含 token', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init.method || 'GET', auth: init.headers.Authorization, body: init.body && JSON.parse(init.body) });
    const ok = (result) => ({ status: 200, json: async () => ({ success: true, result }) });
    if (url.includes('/zones?name=example.com')) return ok([{ id: 'Z1' }]);
    if (url.includes('/zones?name=')) return ok([]); // 上層網域逐層查詢，沒有的回空
    if (url.endsWith('/zones/Z1/dns_records') ) return ok({ id: 'R1' });
    if (url.endsWith('/dns_records/R1')) return ok({ id: 'R1' });
    throw new Error('unexpected ' + url);
  };
  const dns = cloudflareDns({ token: 'SECRET-TOKEN', fetch: fakeFetch });
  const h = await dns.setTxt('_acme-challenge.devhub.example.com', 'digest');
  assert.deepEqual(h, { zone: 'Z1', id: 'R1' });
  await dns.removeTxt(h);
  const post = calls.find((c) => c.method === 'POST');
  assert.deepEqual(post.body, { type: 'TXT', name: '_acme-challenge.devhub.example.com', content: 'digest', ttl: 60 });
  assert.equal(calls.at(-1).method, 'DELETE');
  assert.ok(calls.every((c) => c.auth === 'Bearer SECRET-TOKEN'));

  const bad = cloudflareDns({ token: 'SECRET-TOKEN', fetch: async () => ({ status: 403, json: async () => ({ success: false, errors: [{ message: 'Authentication error' }] }) }) });
  await assert.rejects(bad.setTxt('a.b.c', 'x'), (e) => /Authentication error/.test(e.message) && !e.message.includes('SECRET-TOKEN'));
});

test('ensureCert：既有憑證 > 30 天直接沿用，不呼叫 issue', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'h.key'), 'KEY'); fs.writeFileSync(path.join(dir, 'h.crt'), 'CERT');
  let issued = 0;
  const r = await ensureCert({ dir, host: 'h', now, issue: async () => { issued++; return { key: 'K2', cert: 'C2' }; }, parseExpiry: () => new Date(+now + 60 * DAY) });
  assert.deepEqual([r.key, r.cert, r.renewed, issued], ['KEY', 'CERT', false, 0]);
  fs.rmSync(dir, { recursive: true });
});

test('ensureCert：不存在／將到期／force 就申請新的並寫檔（金鑰 600、目錄 700）', async () => {
  const dir = path.join(tmp(), 'certs');
  let n = 0;
  const issue = async () => ({ key: `K${++n}`, cert: `C${n}` });
  const expiries = { C1: +now + 90 * DAY, C2: +now + 90 * DAY, C3: +now + 90 * DAY };
  const parseExpiry = (pem) => new Date(expiries[pem] ?? +now + 10 * DAY);
  const first = await ensureCert({ dir, host: 'h', now, issue, parseExpiry });
  assert.equal(first.renewed, true);
  assert.equal(fs.readFileSync(path.join(dir, 'h.crt'), 'utf8'), 'C1');
  assertMode(fs.statSync(path.join(dir, 'h.key')).mode & 0o777, 0o600);
  assertMode(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal((await ensureCert({ dir, host: 'h', now, issue, parseExpiry })).renewed, false); // 這次沿用
  assert.equal((await ensureCert({ dir, host: 'h', now, issue, parseExpiry, force: true })).cert, 'C2'); // force
  const later = new Date(+now + 70 * DAY); // 距到期剩 20 天 → 自動續期
  assert.equal((await ensureCert({ dir, host: 'h', now: later, issue, parseExpiry })).cert, 'C3');
  fs.rmSync(path.dirname(dir), { recursive: true });
});

test('ensureCert：issue 失敗時往上丟，且不覆蓋既有檔案', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'h.key'), 'OLDK'); fs.writeFileSync(path.join(dir, 'h.crt'), 'OLDC');
  await assert.rejects(ensureCert({ dir, host: 'h', now, issue: async () => { throw new Error('rate limited'); }, parseExpiry: () => new Date(+now + DAY) }), /rate limited/);
  assert.equal(fs.readFileSync(path.join(dir, 'h.crt'), 'utf8'), 'OLDC');
  fs.rmSync(dir, { recursive: true });
});

test('issueWithAcme：建立 TXT 驗證、完成後刪除；帳號金鑰存 600 並重用（acme 與 DNS 皆 mock）', async () => {
  const dir = tmp();
  const events = [];
  const acme = {
    crypto: { createPrivateKey: async () => Buffer.from('ACCOUNTKEY'), createCsr: async ({ commonName }) => [Buffer.from('CERTKEY'), Buffer.from('CSR:' + commonName)] },
    Client: class { constructor(o) { events.push(['client', o.directoryUrl, o.accountKey.toString()]); }
      async auto(o) {
        assert.deepEqual(o.challengePriority, ['dns-01']); assert.equal(o.termsOfServiceAgreed, true); assert.equal(o.email, undefined);
        const authz = { identifier: { value: 'devhub.example.com' } };
        await o.challengeCreateFn(authz, { type: 'dns-01' }, 'KEYAUTH-DIGEST');
        events.push(['validated']);
        await o.challengeRemoveFn(authz, { type: 'dns-01' }, 'KEYAUTH-DIGEST');
        return 'CERTPEM';
      } },
  };
  const dns = { setTxt: async (n, v) => { events.push(['set', n, v]); return { zone: 'Z', id: 'R' }; }, removeTxt: async (h) => events.push(['remove', h.id]) };
  const r = await issueWithAcme({ host: 'devhub.example.com', dir, directoryUrl: 'https://staging.example/dir', dns, acme, propagateMs: 0, sleep: async () => {} });
  assert.deepEqual(r, { key: 'CERTKEY', cert: 'CERTPEM' });
  assert.deepEqual(events.map((e) => e[0]), ['client', 'set', 'validated', 'remove']);
  assert.deepEqual(events[1], ['set', '_acme-challenge.devhub.example.com', 'KEYAUTH-DIGEST']);
  assertMode(fs.statSync(path.join(dir, 'account.key')).mode & 0o777, 0o600);
  await issueWithAcme({ host: 'devhub.example.com', dir, directoryUrl: 'u', dns, acme, propagateMs: 0, sleep: async () => {} });
  assert.equal(events.filter((e) => e[0] === 'client').at(-1)[2], 'ACCOUNTKEY'); // 重用既有帳號金鑰
  fs.rmSync(dir, { recursive: true });
});

test('certDir：staging 另放子目錄避免與正式憑證混用', () => {
  assert.equal(certDir('production', '/r'), '/r');
  assert.equal(certDir('staging', '/r'), path.join('/r', 'staging'));
});
