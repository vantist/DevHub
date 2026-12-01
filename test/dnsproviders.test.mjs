import test from 'node:test';
import assert from 'node:assert/strict';
import { providerName, duckdnsSub, validateTls, maskSecret, loadDuckdnsToken, duckdnsDns, createDnsProvider, parseDohA, resolveAPublic } from '../src/server/dnsproviders.mjs';
import { issueWithAcme } from '../src/server/certs.mjs';
import { enableEnvProxy } from '../src/server/netproxy.mjs';

const TOKEN = 'test-token-c';
const okFetch = (calls) => async (url) => { calls.push(url); return { ok: true, status: 200, text: async () => 'OK\n1.2.3.4\n\nUPDATED' }; };

test('providerName：預設 cloudflare（相容舊設定）、可選 duckdns、未知名稱報錯、環境變數覆寫', () => {
  assert.equal(providerName(undefined, {}), 'cloudflare');
  assert.equal(providerName({}, {}), 'cloudflare');
  assert.equal(providerName({ dnsProvider: 'duckdns' }, {}), 'duckdns');
  assert.equal(providerName({ dnsProvider: 'duckdns' }, { DEVHUB_DNS_PROVIDER: 'cloudflare' }), 'cloudflare');
  assert.throws(() => providerName({ dnsProvider: 'route53' }, {}), /不支援的 tls\.dnsProvider：route53/);
});

test('createDnsProvider：依設定回傳對應供應商，且都有 setTxt／removeTxt', () => {
  const files = { cloudflare: '/x/cf.env', duckdns: '/x/duck.env' };
  const cf = createDnsProvider({ tls: {}, host: 'dev.example.com', files, env: { CLOUDFLARE_API_TOKEN: 't' } });
  const dd = createDnsProvider({ tls: { dnsProvider: 'duckdns' }, host: 'me.duckdns.org', files, env: { DUCKDNS_TOKEN: TOKEN } });
  for (const p of [cf, dd]) assert.deepEqual([typeof p.setTxt, typeof p.removeTxt], ['function', 'function']);
  assert.equal(dd.propagateMs, 0);
  assert.equal(cf.propagateMs, undefined);
});

test('duckdnsSub／validateTls：只接受單層 *.duckdns.org，否則說明原因', () => {
  assert.equal(duckdnsSub('My-Dev.duckdns.org'), 'my-dev');
  for (const bad of ['dev.example.com', 'duckdns.org', 'a.b.duckdns.org', '', undefined, '-x.duckdns.org']) assert.throws(() => duckdnsSub(bad), /必須是 <name>\.duckdns\.org/);
  assert.throws(() => validateTls({ dnsProvider: 'duckdns' }, 'dev.example.com', {}), /duckdns\.org/);
  validateTls({ dnsProvider: 'duckdns' }, 'me.duckdns.org', {});
  validateTls({}, 'dev.example.com', {}); // cloudflare 不限網域
});

test('loadDuckdnsToken：環境變數優先，其次 env 檔；找不到時訊息不含 token', () => {
  assert.equal(loadDuckdnsToken({ env: { DUCKDNS_TOKEN: 'e' }, file: 'f', readFile: () => { throw new Error('不應讀檔'); } }), 'e');
  assert.equal(loadDuckdnsToken({ env: {}, file: 'f', readFile: () => 'DUCKDNS_TOKEN=abc\n' }), 'abc');
  assert.throws(() => loadDuckdnsToken({ env: {}, file: '/x/duckdns.env', readFile: () => { throw Object.assign(new Error('nf'), { code: 'ENOENT' }); } }), /找不到 DUCKDNS_TOKEN/);
});

test('duckdnsDns：URL 組成正確、log 與錯誤訊息都遮蔽 token', async () => {
  const calls = [], logs = [];
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, setIp: true, fetch: okFetch(calls), resolveTxt: async () => ['digest'], log: (m) => logs.push(m), sleep: async () => {} });
  const h = await dns.setTxt('_acme-challenge.me.duckdns.org', 'digest');
  await dns.removeTxt(h);
  const parsed = calls.map((c) => new URL(c));
  assert.ok(parsed.every((u) => u.origin + u.pathname === 'https://www.duckdns.org/update' && u.searchParams.get('domains') === 'me' && u.searchParams.get('token') === TOKEN && u.searchParams.get('verbose') === 'true'));
  assert.deepEqual(parsed.map((u) => [u.searchParams.get('ip'), u.searchParams.get('txt'), u.searchParams.get('clear')]), [['127.0.0.1', null, null], [null, 'digest', null], [null, null, 'true']]);
  assert.equal(logs.length >= 3, true);
  assert.ok(logs.every((l) => !l.includes(TOKEN)), logs.join('\n'));
  assert.ok(logs.some((l) => l.includes('token=***')));

  const ko = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: async () => ({ ok: true, status: 200, text: async () => 'KO' }) });
  await assert.rejects(ko.setTxt('n', 'v'), (e) => /被拒絕/.test(e.message) && !e.message.includes(TOKEN));
  const boom = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: async (u) => { throw new Error(`connect failed ${u}`); } });
  await assert.rejects(boom.setTxt('n', 'v'), (e) => !e.message.includes(TOKEN) && /token=\*\*\*/.test(e.message));
});

test('duckdnsDns：不設 setIp 就不動 A 紀錄', async () => {
  const calls = [];
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: okFetch(calls), resolveTxt: async () => ['d'], sleep: async () => {} });
  await dns.setTxt('n', 'd');
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0]).searchParams.has('ip'), false);
});

test('duckdnsDns：輪詢到 TXT 傳播才返回；解析暫時失敗會重試', async () => {
  let n = 0; const sleeps = [];
  const resolveTxt = async () => { n++; if (n === 1) throw Object.assign(new Error('x'), { code: 'ETIMEOUT' }); return n < 4 ? ['old'] : ['old', 'digest']; };
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: okFetch([]), resolveTxt, sleep: async (ms) => { sleeps.push(ms); }, pollMs: 1000, maxAttempts: 10 });
  await dns.setTxt('n', 'digest');
  assert.equal(n, 4);
  assert.deepEqual(sleeps, [1000, 1000, 1000]);
});

test('duckdnsDns：TXT 一直查不到 → 達上限後逾時報錯', async () => {
  let n = 0;
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: okFetch([]), resolveTxt: async () => { n++; return []; }, sleep: async () => {}, pollMs: 5000, maxAttempts: 3 });
  await assert.rejects(dns.setTxt('_acme-challenge.me.duckdns.org', 'digest'), /傳播逾時：3 次查詢（約 15 秒）/);
  assert.equal(n, 3);
});

test('issueWithAcme + duckdns：mock acme 走完整流程（設定 → 傳播 → 驗證 → 清除），且不額外等待', async () => {
  const events = [], sleeps = [];
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: async (u) => { events.push(new URL(u).searchParams.has('clear') ? 'clear' : 'txt'); return { ok: true, status: 200, text: async () => 'OK' }; }, resolveTxt: async () => ['KA'], sleep: async (ms) => sleeps.push(ms) });
  const acme = {
    crypto: { createPrivateKey: async () => Buffer.from('ACCT'), createCsr: async () => [Buffer.from('KEY'), 'CSR'] },
    Client: class { constructor() {} async auto({ challengeCreateFn, challengeRemoveFn }) { const authz = { identifier: { value: 'me.duckdns.org' } }; await challengeCreateFn(authz, {}, 'KA'); events.push('validate'); await challengeRemoveFn(authz); return 'CERT'; } },
  };
  const dir = (await import('node:fs')).default.mkdtempSync((await import('node:path')).default.join((await import('node:os')).default.tmpdir(), 'devhub-d-'));
  const r = await issueWithAcme({ host: 'me.duckdns.org', dir, directoryUrl: 'x', dns, acme, sleep: async (ms) => sleeps.push(ms) });
  assert.deepEqual(events, ['txt', 'validate', 'clear']);
  assert.deepEqual([r.cert, r.key], ['CERT', 'KEY']);
  assert.deepEqual(sleeps, [0]);
});

test('maskSecret：URL 編碼形式也遮蔽；沒有 token 時原樣回傳', () => {
  assert.equal(maskSecret('a=b c&t=x/y', 'x/y'), 'a=b c&t=***');
  assert.equal(maskSecret('t=x%2Fy', 'x/y'), 't=***');
  assert.equal(maskSecret('plain', ''), 'plain');
});

test('enableEnvProxy：沒設環境變數不啟用；有設就呼叫 setGlobalProxyFromEnv 並讓本機直連（支援小寫與 NO_PROXY）', () => {
  const calls = [];
  const http = { setGlobalProxyFromEnv: (e) => calls.push(e) };
  assert.deepEqual(enableEnvProxy({ env: {}, http }), { enabled: false });
  assert.equal(calls.length, 0);
  assert.deepEqual(enableEnvProxy({ env: { https_proxy: 'http://p:8080', NO_PROXY: '.corp.local' }, http }), { enabled: true });
  assert.deepEqual(calls[0], { HTTPS_PROXY: 'http://p:8080', HTTP_PROXY: '', NO_PROXY: 'localhost,127.0.0.1,::1,.corp.local' });
});

test('enableEnvProxy：Node 太舊（沒有 setGlobalProxyFromEnv）→ 不啟用並說明需要的版本', () => {
  const r = enableEnvProxy({ env: { HTTP_PROXY: 'http://p:1' }, http: {} });
  assert.equal(r.enabled, false);
  assert.match(r.reason, /Node 24\.5/);
});

import { parseDohTxt, resolveTxtPublic, resolveTxtDoh } from '../src/server/dnsproviders.mjs';

test('parseDohTxt：取 type 16、去引號、多段串接，忽略其他型別', () => {
  assert.deepEqual(parseDohTxt({ Answer: [{ type: 16, data: '"abc"' }, { type: 16, data: '"ab" "cd"' }, { type: 5, data: 'x.' }] }), ['abc', 'abcd']);
  assert.deepEqual(parseDohTxt({ Status: 3 }), []);
});

test('resolveTxtDoh：帶 accept: application/dns-json 與 name／type 參數；HTTP 錯誤丟錯', async () => {
  let seen;
  const f = async (u, init) => { seen = { u, accept: init.headers.accept }; return { ok: true, json: async () => ({ Answer: [{ type: 16, data: '"v"' }] }) }; };
  assert.deepEqual(await resolveTxtDoh('_acme-challenge.me.duckdns.org', 'https://cloudflare-dns.com/dns-query', f), ['v']);
  assert.equal(seen.accept, 'application/dns-json');
  assert.equal(new URL(seen.u).searchParams.get('type'), 'TXT');
  assert.equal(new URL(seen.u).searchParams.get('name'), '_acme-challenge.me.duckdns.org');
  await assert.rejects(resolveTxtDoh('n', 'https://x/y', async () => ({ ok: false, status: 503 })), /HTTP 503/);
});

test('resolveTxtPublic：UDP 被擋但 DoH 成功 → 仍取得值；清單可覆寫；UDP 空陣列停用', async () => {
  const udp = async () => { throw Object.assign(new Error('blocked'), { code: 'ETIMEOUT' }); };
  const doh = async (n, u) => (u === 'https://good/' ? ['digest'] : []);
  assert.deepEqual(await resolveTxtPublic('n', { doh: ['https://bad/', 'https://good/'] }, { udp, doh }), ['digest']);
  let udpCalled = 0;
  await resolveTxtPublic('n', { doh: ['https://good/'], udp: [] }, { udp: async () => { udpCalled++; return []; }, doh });
  assert.equal(udpCalled, 0);
});

test('resolveTxtPublic：一方失敗另一方回空 → 回空陣列；全部失敗 → 丟錯；duckdns 輪詢因此逾時', async () => {
  const fail = async () => { throw new Error('boom'); };
  assert.deepEqual(await resolveTxtPublic('n', {}, { udp: async () => [], doh: fail }), []);
  await assert.rejects(resolveTxtPublic('n', {}, { udp: fail, doh: fail }), /boom/);
  const dns = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: okFetch([]), resolveTxt: (n) => resolveTxtPublic(n, {}, { udp: fail, doh: fail }), sleep: async () => {}, maxAttempts: 3 });
  await assert.rejects(dns.setTxt('n', 'v'), /傳播逾時：3 次/);
});

test('resolveAPublic：解析 DoH 的 A 紀錄與 NXDOMAIN；任一 DoH 成功即可，全部失敗才丟錯', async () => {
  assert.deepEqual(parseDohA({ Status: 0, Answer: [{ type: 5, data: 'x.' }, { type: 1, data: '127.0.0.1' }] }), { addrs: ['127.0.0.1'], nxdomain: false });
  assert.deepEqual(parseDohA({ Status: 3 }), { addrs: [], nxdomain: true });
  const doh = (map) => async (url) => { const f = map[new URL(url).hostname]; if (f instanceof Error) throw f; return { ok: true, status: 200, json: async () => f }; };
  const urls = ['https://a.test/q', 'https://b.test/q'];
  assert.deepEqual(await resolveAPublic('me.duckdns.org', { doh: urls }, { fetch: doh({ 'a.test': { Status: 3 }, 'b.test': { Status: 3 } }) }), { addrs: [], nxdomain: true });
  assert.deepEqual((await resolveAPublic('me.duckdns.org', { doh: urls }, { fetch: doh({ 'a.test': new Error('timeout'), 'b.test': { Status: 0, Answer: [{ type: 1, data: '127.0.0.1' }] } }) })).addrs, ['127.0.0.1']);
  await assert.rejects(resolveAPublic('me.duckdns.org', { doh: urls }, { fetch: doh({ 'a.test': new Error('x'), 'b.test': new Error('y') }) }), /x.*y/);
});

test('A 紀錄：關閉時 log 明說 devhub 不會更新 DNS；更新失敗訊息明說沒能更新與使用者要做的事；Cloudflare 啟動時也 log 說明', async () => {
  const logs = [];
  const off = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, fetch: okFetch([]), resolveTxt: async () => ['d'], sleep: async () => {}, log: (m) => logs.push(m) });
  await off.setTxt('n', 'd');
  assert.ok(logs.some((l) => /devhub 不會更新你的 DNS 記錄/.test(l) && l.includes('127.0.0.1')));
  const ko = duckdnsDns({ host: 'me.duckdns.org', token: TOKEN, setIp: true, fetch: async () => ({ ok: true, status: 200, text: async () => 'KO' }) });
  await assert.rejects(ko.setIp(), (e) => /devhub 沒能更新你的 DuckDNS A 紀錄/.test(e.message) && /duckdns\.org 把 me\.duckdns\.org 的 IP 設為 127\.0\.0\.1/.test(e.message) && !e.message.includes(TOKEN) && /被拒絕/.test(e.reason));
  const cf = [];
  createDnsProvider({ tls: {}, host: 'dev.example.com', files: { cloudflare: 'x', duckdns: 'y' }, env: { CLOUDFLARE_API_TOKEN: 't' }, log: (m) => cf.push(m) });
  assert.ok(cf.some((l) => /不會更新你的 DNS 記錄/.test(l) && /DNS only/.test(l)));
});
