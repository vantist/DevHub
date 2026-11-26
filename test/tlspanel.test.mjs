import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkHomePath, parseSettings, currentSettings, mergeSettings, reissuePlan, resolveRuntime, updateEnvVar, tokenStatus, testConnection, checkHostResolves, applyTlsChange, PanelError } from '../tlspanel.mjs';

const TOKEN = 'test-token-b';
const mkHome = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-panel-')));

/** 一組可用的起始設定與依賴（issue/commit 皆為 mock，不碰網路）。 */
function setup(over = {}) {
  const home = mkHome();
  const cf = path.join(home, '.config/devhub/cf.env');
  const raw = { proxy: { host: 'dev.example.com', cfEnvFile: '~/.config/devhub/cf.env', certDir: '~/.config/devhub/certs', rules: [{ path: '/x' }] }, tls: { dnsProvider: 'cloudflare' }, services: { a: { port: 1 } }, ...over };
  const rt = resolveRuntime(raw, {}, home);
  const calls = { issue: [], commit: [] };
  const deps = { issue: async (r, force) => { calls.issue.push({ host: r.host, force }); return { key: 'K', cert: 'C', notAfter: new Date() }; }, commit: (n) => calls.commit.push(n) };
  const settings = { ...currentSettings(raw) };
  return { home, cf, raw, rt, calls, deps, settings };
}
const apply = (c, input, deps = c.deps) => applyTlsChange({ rt: c.rt, raw: c.raw, input, env: {}, home: c.home, deps });

test('路徑驗證：只接受家目錄底下，拒絕 ..、相對路徑、家目錄本身與家目錄外', () => {
  const home = '/home/u';
  assert.equal(checkHomePath('~/.config/devhub/cf.env', home), '/home/u/.config/devhub/cf.env');
  assert.equal(checkHomePath('/home/u/a/b', home), '/home/u/a/b');
  for (const bad of ['~/../etc/passwd', '~/a/../../b', '/etc/passwd', 'rel/path', '~', '/home/u', '/home/u/', '/home/user2/x', '', '  ', '/home/u/a\0b', '/home/u/..']) {
    assert.throws(() => checkHomePath(bad, home), PanelError, bad);
  }
});

test('parseSettings：env 檔不可直接在家目錄；主機、供應商、解析器驗證', () => {
  const home = '/home/u';
  const ok = { host: 'Dev.Example.com', dnsProvider: 'cloudflare', cfEnvFile: '~/.config/devhub/cf.env', duckdnsEnvFile: '~/.config/devhub/d.env', certDir: '~/.config/devhub/certs', txtResolvers: { doh: ['https://dns.google/resolve'], udp: ['1.1.1.1'] } };
  assert.equal(parseSettings(ok, home).host, 'dev.example.com');
  const bad = (o) => assert.throws(() => parseSettings({ ...ok, ...o }, home), PanelError, JSON.stringify(o));
  bad({ cfEnvFile: '~/cf.env' }); bad({ certDir: '/tmp/certs' }); bad({ host: 'nodot' }); bad({ host: '' }); bad({ dnsProvider: 'route53' });
  bad({ dnsProvider: 'duckdns', host: 'a.b.duckdns.org' }); bad({ txtResolvers: { doh: ['http://x'] } }); bad({ txtResolvers: { udp: ['not-ip'] } });
  assert.equal(parseSettings({ ...ok, dnsProvider: 'duckdns', host: 'me.duckdns.org' }, home).dnsProvider, 'duckdns');
});

test('mergeSettings：保留 rules 與 services 等其他欄位', () => {
  const { raw, settings } = setup();
  const m = mergeSettings(raw, { ...settings, host: 'x.example.com', duckdnsSetIp: true });
  assert.deepEqual(m.proxy.rules, raw.proxy.rules); assert.deepEqual(m.services, raw.services);
  assert.equal(m.proxy.host, 'x.example.com'); assert.equal(m.tls.duckdnsSetIp, true);
});

test('reissuePlan：只有主機名稱或供應商變更才重新申請', () => {
  const { raw, rt, home } = setup();
  const rtOf = (patch) => resolveRuntime(mergeSettings(raw, { ...currentSettings(raw), ...patch }), {}, home);
  assert.equal(reissuePlan(rt, rtOf({ duckdnsSetIp: true, certDir: '~/.config/devhub/c2', cfEnvFile: '~/.config/devhub/x.env', txtResolvers: { udp: [] } }), {}), null);
  assert.deepEqual(reissuePlan(rt, rtOf({ host: 'n.example.com' }), {}), { force: false, reason: reissuePlan(rt, rtOf({ host: 'n.example.com' }), {}).reason });
  assert.equal(reissuePlan(rt, rtOf({ host: 'me.duckdns.org', dnsProvider: 'duckdns' }), {}).force, false); // 主機變更優先，沿用既有憑證
  assert.equal(reissuePlan(rt, rtOf({ dnsProvider: 'duckdns' }), {})?.force, true);
});

test('env 檔：權限 600、目錄 700、保留其他變數、可更新與移除', () => {
  const home = mkHome(), f = path.join(home, 'sub/dir/cf.env');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '# comment\nFOO=bar\nexport CLOUDFLARE_API_TOKEN=old\nBAZ="q q"\n', { mode: 0o644 });
  updateEnvVar(f, 'CLOUDFLARE_API_TOKEN', TOKEN);
  assert.equal(fs.readFileSync(f, 'utf8'), `# comment\nFOO=bar\nCLOUDFLARE_API_TOKEN=${TOKEN}\nBAZ="q q"\n`);
  assert.equal(fs.statSync(f).mode & 0o777, 0o600); assert.equal(fs.statSync(path.dirname(f)).mode & 0o777, 0o700);
  updateEnvVar(f, 'DUCKDNS_TOKEN', 'd1');
  assert.match(fs.readFileSync(f, 'utf8'), /FOO=bar[\s\S]*DUCKDNS_TOKEN=d1\n$/);
  updateEnvVar(f, 'CLOUDFLARE_API_TOKEN', null);
  assert.equal(fs.readFileSync(f, 'utf8'), '# comment\nFOO=bar\nBAZ="q q"\nDUCKDNS_TOKEN=d1\n');
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['cf.env']); // 無殘留暫存檔
});

test('tokenStatus：只回已設定／未設定與路徑，不含 token', () => {
  const home = mkHome(), f = path.join(home, 'a/cf.env');
  assert.deepEqual(tokenStatus('cloudflare', f, {}), { set: false, file: f, fromEnv: false });
  updateEnvVar(f, 'CLOUDFLARE_API_TOKEN', TOKEN);
  const st = tokenStatus('cloudflare', f, {});
  assert.equal(st.set, true); assert.ok(!JSON.stringify(st).includes(TOKEN));
});

test('apply：只改非 TLS 欄位時不申請憑證；寫 token 後狀態可見但回傳不含 token', async () => {
  const c = setup();
  const r = await apply(c, { settings: { ...c.settings, duckdnsSetIp: true }, tokens: { cloudflare: TOKEN } });
  assert.equal(r.reissued, false); assert.equal(c.calls.issue.length, 0); assert.equal(c.calls.commit.length, 1);
  assert.equal(parseTok(c.cf), TOKEN);
  assert.ok(!JSON.stringify(r).includes(TOKEN)); assert.ok(!JSON.stringify(c.calls.commit).includes(TOKEN)); // 設定檔也不存 token
  assert.equal(fs.statSync(c.cf).mode & 0o777, 0o600);
});
const parseTok = (f) => fs.readFileSync(f, 'utf8').match(/CLOUDFLARE_API_TOKEN=(.*)/)?.[1];

test('apply：主機名稱變更需先確認，確認後才申請；供應商變更同理且 force', async () => {
  const c = setup();
  const input = { settings: { ...c.settings, host: 'new.example.com' } };
  await assert.rejects(apply(c, input), (e) => e.status === 409 && e.extra.needsConfirm === true);
  assert.equal(c.calls.issue.length, 0); assert.equal(c.calls.commit.length, 0);
  const r = await apply(c, { ...input, confirmReissue: true });
  assert.equal(r.reissued, true); assert.deepEqual(c.calls.issue, [{ host: 'new.example.com', force: false }]);
  assert.equal(r.raw.proxy.host, 'new.example.com');
  const c2 = setup();
  await apply(c2, { settings: { ...c2.settings, dnsProvider: 'duckdns', host: c2.settings.host }, confirmReissue: true }).catch(() => {});
  // 同主機（非 duckdns 網域）改 duckdns 會被驗證擋下，不會申請
  assert.equal(c2.calls.issue.length, 0);
  const c3 = setup({ proxy: { host: 'me.duckdns.org', cfEnvFile: '~/.config/devhub/cf.env', certDir: '~/.config/devhub/certs' } });
  await apply(c3, { settings: { ...currentSettings(c3.raw), dnsProvider: 'duckdns' }, confirmReissue: true });
  assert.deepEqual(c3.calls.issue, [{ host: 'me.duckdns.org', force: true }]);
});

test('apply 失敗回滾：issue 失敗 → 不寫設定檔、env 檔還原、錯誤訊息遮蔽 token', async () => {
  const c = setup();
  fs.mkdirSync(path.dirname(c.cf), { recursive: true }); fs.writeFileSync(c.cf, 'FOO=1\nCLOUDFLARE_API_TOKEN=oldtok\n', { mode: 0o600 });
  const deps = { ...c.deps, issue: async () => { throw new Error(`ACME 失敗 token=${TOKEN}`); } };
  await assert.rejects(apply(c, { settings: { ...c.settings, host: 'new.example.com' }, tokens: { cloudflare: TOKEN }, confirmReissue: true }, deps), (e) => !e.message.includes(TOKEN) && e.message.includes('ACME 失敗'));
  assert.equal(c.calls.commit.length, 0);
  assert.equal(fs.readFileSync(c.cf, 'utf8'), 'FOO=1\nCLOUDFLARE_API_TOKEN=oldtok\n');
});

test('apply 失敗回滾：commit 失敗時，原本不存在的 env 檔會被移除', async () => {
  const c = setup();
  const deps = { ...c.deps, commit: () => { throw new Error('disk full'); } };
  await assert.rejects(apply(c, { settings: c.settings, tokens: { cloudflare: TOKEN } }, deps), /disk full/);
  assert.equal(fs.existsSync(c.cf), false);
});

test('apply：清除 token、留空不變更、不可同時輸入與清除、被環境變數鎖定的欄位拒絕', async () => {
  const c = setup();
  fs.mkdirSync(path.dirname(c.cf), { recursive: true }); fs.writeFileSync(c.cf, 'FOO=1\nCLOUDFLARE_API_TOKEN=oldtok\n');
  await apply(c, { settings: c.settings, tokens: { cloudflare: '' } });
  assert.equal(parseTok(c.cf), 'oldtok'); // 留空＝不變更
  await apply(c, { settings: c.settings, clearTokens: ['cloudflare'] });
  assert.equal(fs.readFileSync(c.cf, 'utf8'), 'FOO=1\n');
  await assert.rejects(apply(c, { settings: c.settings, tokens: { cloudflare: TOKEN }, clearTokens: ['cloudflare'] }), PanelError);
  await assert.rejects(apply(c, { settings: c.settings, tokens: { cloudflare: 'bad token' } }), PanelError);
  await assert.rejects(applyTlsChange({ rt: c.rt, raw: c.raw, input: { settings: { ...c.settings, certDir: '~/.config/devhub/other' } }, env: { DEVHUB_CERT_ROOT: '/x' }, home: c.home, deps: c.deps }), /DEVHUB_CERT_ROOT/);
});

test('apply：憑證目錄變更不申請，改呼叫 copyCerts', async () => {
  const c = setup(); let copied = 0;
  await apply(c, { settings: { ...c.settings, certDir: '~/.config/devhub/certs2' } }, { ...c.deps, copyCerts: () => copied++ });
  assert.equal(copied, 1); assert.equal(c.calls.issue.length, 0);
});

test('testConnection：Cloudflare 結果不含 token，且不呼叫任何寫入端點', async () => {
  const c = setup(); const seen = [];
  const fetch = async (url, init = {}) => { seen.push(`${init.method || 'GET'} ${url.replace(/^.*v4/, '')}`); return { status: 200, json: async () => ({ success: true, result: url.includes('/zones?') ? [{ id: 'z1', name: 'example.com', permissions: ['#zone:read', '#dns_records:edit'] }] : [] }) }; };
  const checks = await testConnection({ settings: c.settings, token: TOKEN, env: {}, fetch, lookup: async () => [{ address: '127.0.0.1' }], home: c.home });
  assert.deepEqual(checks.map((x) => x.ok), [true, true]);
  assert.ok(seen.every((s) => s.startsWith('GET ')), seen.join('|'));
  assert.ok(!JSON.stringify(checks).includes(TOKEN));
});

test('testConnection：token 錯誤、缺少權限、DuckDNS KO 皆回失敗且不洩漏 token；主機解析提示 /etc/hosts', async () => {
  const c = setup();
  const noPerm = async (url) => ({ status: 200, json: async () => ({ success: true, result: url.includes('/zones?') ? [{ id: 'z', name: 'example.com', permissions: ['#zone:read'] }] : [] }) });
  let r = await testConnection({ settings: c.settings, token: TOKEN, env: {}, fetch: noPerm, lookup: async () => [{ address: '10.0.0.5' }], home: c.home });
  assert.equal(r[0].ok, false); assert.match(r[0].detail, /DNS:Edit/);
  assert.equal(r[1].ok, false); assert.match(r[1].detail, /\/etc\/hosts/);
  const denied = async () => ({ status: 403, json: async () => ({ success: false, errors: [{ message: `Invalid ${TOKEN}` }] }) });
  r = await testConnection({ settings: c.settings, token: TOKEN, env: {}, fetch: denied, lookup: async () => [], home: c.home });
  assert.equal(r[0].ok, false); assert.ok(!JSON.stringify(r).includes(TOKEN));
  const d = setup({ proxy: { host: 'me.duckdns.org', cfEnvFile: '~/.config/devhub/cf.env', certDir: '~/.config/devhub/certs' }, tls: { dnsProvider: 'duckdns' } });
  const ko = async () => ({ ok: true, status: 200, text: async () => 'KO' });
  r = await testConnection({ settings: currentSettings(d.raw), token: TOKEN, env: {}, fetch: ko, lookup: async () => [{ address: '127.0.0.1' }], home: d.home });
  assert.equal(r[0].ok, false); assert.ok(!JSON.stringify(r).includes(TOKEN));
  const ok = async () => ({ ok: true, status: 200, text: async () => 'OK\n\n\nNOCHANGE' });
  r = await testConnection({ settings: currentSettings(d.raw), token: TOKEN, env: {}, fetch: ok, lookup: async () => [{ address: '127.0.0.1' }], home: d.home });
  assert.equal(r[0].ok, true); assert.match(r[0].detail, /限制/);
});

test('checkHostResolves：解析到 127.0.0.1 為 ok', async () => {
  assert.equal((await checkHostResolves('a.b', async () => [{ address: '127.0.0.1' }])).ok, true);
  assert.equal((await checkHostResolves('a.b', async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); })).ok, false);
});
