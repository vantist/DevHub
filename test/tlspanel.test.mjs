import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkHomePath, parseSettings, currentSettings, mergeSettings, reissuePlan, resolveRuntime, updateEnvVar, tokenStatus, testConnection, checkHostResolves, hostsFilePath, applyTlsChange, defaultPaths, PanelError } from '../src/server/tlspanel.mjs';
import { assertMode } from './platform-helpers.mjs';
import { createPlatform } from '../src/shared/platform.mjs';

const TOKEN = 'test-token-b';
const mkHome = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-panel-')));

/** 一組可用的起始設定與依賴（issue/commit 皆為 mock，不碰網路）。 */
function setup(over = {}) {
  const home = mkHome();
  const cf = path.join(home, '.config/devhub/cf.env');
  const raw = { proxy: { host: 'dev.example.com', cfEnvFile: '~/.config/devhub/cf.env', certDir: '~/.config/devhub/certs', rules: [{ path: '/x' }] }, tls: { dnsProvider: 'cloudflare' }, services: { a: { port: 1 } }, ...over };
  raw.tls = { duckdnsEnvFile: '~/.config/devhub/duckdns.env', ...raw.tls }; // Windows 的預設 env 檔在 %APPDATA%，不在測試用的家目錄底下；明確指定讓兩邊行為一致
  const rt = resolveRuntime(raw, {}, home);
  const calls = { issue: [], commit: [] };
  const deps = { issue: async (r, force) => { calls.issue.push({ host: r.host, force }); return { key: 'K', cert: 'C', notAfter: new Date() }; }, commit: (n) => calls.commit.push(n) };
  const settings = { ...currentSettings(raw) };
  return { home, cf, raw, rt, calls, deps, settings };
}
const apply = (c, input, deps = c.deps) => applyTlsChange({ rt: c.rt, raw: c.raw, input, env: {}, home: c.home, deps });

// 以 POSIX 路徑（/home/u）驗證；Windows 的預設目錄與路徑比對由 platform.test 的 userPath／isUnder 涵蓋
test('路徑驗證：只接受家目錄底下，拒絕 ..、相對路徑、家目錄本身與家目錄外', { skip: process.platform === 'win32' && 'POSIX 路徑語意' }, () => {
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
  assert.equal(m.proxy.host, 'x.example.com'); assert.equal('duckdnsSetIp' in m.tls, false); // 預設（true）不寫入
});

test('duckdnsSetIp 預設 true：沒寫視為 true；明確 false 保留；面板送 true 不寫入、false 才寫入', () => {
  const home = mkHome();
  const base = { proxy: { host: 'me.duckdns.org' }, tls: { dnsProvider: 'duckdns' } };
  assert.equal(currentSettings(base).duckdnsSetIp, true);
  assert.equal(currentSettings({ ...base, tls: { ...base.tls, duckdnsSetIp: false } }).duckdnsSetIp, false); // 舊設定明確關閉的保留
  assert.equal(currentSettings({ ...base, tls: { ...base.tls, duckdnsSetIp: true } }).duckdnsSetIp, true);
  const s = { host: 'me.duckdns.org', dnsProvider: 'duckdns', duckdnsEnvFile: '~/.config/devhub/d.env' };
  assert.equal(parseSettings(s, home).duckdnsSetIp, true); // 欄位缺少（舊 CLI、舊腳本）視為預設
  assert.equal(parseSettings({ ...s, duckdnsSetIp: false }, home).duckdnsSetIp, false);
  const off = mergeSettings(base, parseSettings({ ...s, duckdnsSetIp: false }, home));
  assert.equal(off.tls.duckdnsSetIp, false);
  assert.equal('duckdnsSetIp' in mergeSettings(off, parseSettings({ ...s, duckdnsSetIp: true }, home)).tls, false);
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
  assertMode(fs.statSync(f).mode & 0o777, 0o600); assertMode(fs.statSync(path.dirname(f)).mode & 0o777, 0o700);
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
  assertMode(fs.statSync(c.cf).mode & 0o777, 0o600);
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
  assert.equal(r[1].ok, false); assert.match(r[1].detail, /hosts/);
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

// ---------- tls.mode：local-ca／custom ----------
const modeOk = (home, over = {}) => ({ host: 'dev.localhost', mode: 'local-ca', dnsProvider: 'cloudflare', cfEnvFile: '~/.config/devhub/cf.env', duckdnsEnvFile: '~/.config/devhub/d.env', certDir: '~/.config/devhub/certs', ...over });

test('parseSettings：mode 預設 letsencrypt；local-ca 不要求 DNS 供應商規則，允許 localhost；custom 要求 cert／key 路徑在家目錄', () => {
  const home = '/home/u';
  assert.equal(parseSettings({ ...modeOk(home), mode: undefined, host: 'dev.example.com' }, home).mode, 'letsencrypt');
  assert.equal(parseSettings(modeOk(home), home).mode, 'local-ca');
  assert.equal(parseSettings(modeOk(home, { host: 'localhost' }), home).host, 'localhost');
  assert.equal(parseSettings(modeOk(home, { dnsProvider: 'duckdns', host: 'a.b.test' }), home).host, 'a.b.test'); // duckdns 的主機規則只套用在 letsencrypt
  assert.throws(() => parseSettings({ ...modeOk(home), mode: 'letsencrypt', host: 'localhost' }, home), PanelError);
  assert.throws(() => parseSettings(modeOk(home, { mode: 'self-signed' }), home), /不支援的憑證模式/);
  assert.throws(() => parseSettings(modeOk(home, { mode: 'custom' }), home), PanelError); // 缺 certFile／keyFile
  assert.throws(() => parseSettings(modeOk(home, { mode: 'custom', certFile: '/etc/ssl/a.pem', keyFile: '~/k.pem' }), home), PanelError);
  const c = parseSettings(modeOk(home, { mode: 'custom', certFile: '~/c/a.pem', keyFile: '~/c/k.pem' }), home);
  assert.deepEqual([c.certFile, c.keyFile], ['~/c/a.pem', '~/c/k.pem']);
});

test('mergeSettings／currentSettings：預設模式不寫入 tls.mode（舊設定相容）；切換模式後寫入，切回去清掉', () => {
  const { raw, settings } = setup();
  assert.equal(currentSettings(raw).mode, 'letsencrypt');
  const lc = mergeSettings(raw, { ...settings, mode: 'local-ca', certFile: '', keyFile: '' });
  assert.equal(lc.tls.mode, 'local-ca');
  assert.equal(currentSettings(lc).mode, 'local-ca');
  const cu = mergeSettings(lc, { ...settings, mode: 'custom', certFile: '~/a', keyFile: '~/b' });
  assert.deepEqual([cu.tls.mode, cu.tls.certFile, cu.tls.keyFile], ['custom', '~/a', '~/b']);
  const back = mergeSettings(cu, { ...settings, mode: 'letsencrypt' });
  assert.ok(!('mode' in back.tls) && !('certFile' in back.tls) && !('keyFile' in back.tls));
});

test('reissuePlan：切換模式或自備檔變更要重新簽發；local-ca 內只換供應商不算', () => {
  const { raw, rt, home } = setup();
  const rtOf = (patch) => resolveRuntime(mergeSettings(raw, { ...currentSettings(raw), ...patch }), {}, home);
  assert.equal(rt.mode, 'letsencrypt');
  assert.equal(reissuePlan(rt, rtOf({ mode: 'local-ca' }), {}).force, true);
  const lc = rtOf({ mode: 'local-ca' });
  assert.equal(reissuePlan(lc, rtOf({ mode: 'local-ca', dnsProvider: 'duckdns' }), {}), null);
  assert.match(reissuePlan(lc, rtOf({ mode: 'local-ca', host: 'x.localhost' }), {}).reason, /主機名稱/);
  const cu = rtOf({ mode: 'custom', certFile: '~/a', keyFile: '~/b' });
  assert.equal(reissuePlan(cu, rtOf({ mode: 'custom', certFile: '~/a2', keyFile: '~/b' }), {}).force, true);
  assert.equal(reissuePlan(cu, rtOf({ mode: 'custom', certFile: '~/a', keyFile: '~/b' }), {}), null);
});

test('applyTlsChange：切到 local-ca 不需 Let\'s Encrypt 的二次確認，直接簽發；切回 letsencrypt 才要確認', async () => {
  const c = setup();
  const r = await apply(c, { settings: { ...c.settings, mode: 'local-ca', host: 'dev.localhost' } });
  assert.equal(r.reissued, true);
  assert.deepEqual(c.calls.issue, [{ host: 'dev.localhost', force: true }]);
  assert.equal(c.calls.commit[0].tls.mode, 'local-ca');
  const c2 = setup({ tls: { dnsProvider: 'cloudflare', mode: 'local-ca' } });
  await assert.rejects(apply(c2, { settings: { ...c2.settings, mode: 'letsencrypt' } }), (e) => e.status === 409 && e.extra.needsConfirm);
  assert.equal(c2.calls.issue.length, 0);
});

test('testConnection：local-ca 不要求 token（尚未建立 CA 時說明會自動產生）；custom 驗證檔案', async () => {
  const c = setup();
  const env = { DEVHUB_CA_DIR: path.join(c.home, 'ca-none') };
  const lookup = async () => [{ address: '127.0.0.1' }];
  const r = await testConnection({ settings: modeOk(c.home), env, home: c.home, lookup });
  assert.deepEqual(r.map((x) => x.ok), [true, true]);
  assert.match(r[0].detail, /尚未建立/);
  assert.match(r[1].detail, /\.localhost/);
  const bad = await testConnection({ settings: modeOk(c.home, { mode: 'custom', certFile: '~/none.pem', keyFile: '~/none.key' }), env, home: c.home, lookup });
  assert.equal(bad[0].ok, false);
  assert.match(bad[0].detail, /無法讀取憑證/);
});

test('checkHostResolves：*.localhost 與 localhost 直接視為本機，不查 DNS', async () => {
  const never = async () => { throw new Error('不應查詢'); };
  for (const h of ['localhost', 'dev.localhost', 'a.b.localhost']) assert.equal((await checkHostResolves(h, never)).ok, true);
  assert.equal((await checkHostResolves('x.localhost.evil.com', async () => [{ address: '1.2.3.4' }])).ok, false);
});

// ---------- DuckDNS token 套用後沒有存進去（0.14.0 回報）的回歸 ----------

/** 把 duckdns 當供應商的起始設定；env 檔用明確的絕對路徑，避免 Windows CI 寫進真正的 %APPDATA%。 */
function duckSetup() {
  const home = mkHome();
  const duck = path.join(home, 'AppData', 'Roaming', 'devhub', 'duckdns.env'); // 仿 Windows 的 %APPDATA%\\devhub，在測試用家目錄底下
  const raw = { proxy: { host: 'me.duckdns.org', cfEnvFile: path.join(home, 'devhub', 'cf.env'), certDir: path.join(home, 'devhub', 'certs') }, tls: { dnsProvider: 'duckdns', duckdnsEnvFile: duck } };
  const rt = resolveRuntime(raw, {}, home), calls = { commit: [] };
  const deps = { issue: async () => ({ key: 'K', cert: 'C', notAfter: new Date() }), commit: (n) => calls.commit.push(n) };
  return { home, duck, raw, rt, calls, deps, settings: currentSettings(raw) };
}
const duckApply = (c, input, deps = c.deps) => applyTlsChange({ rt: c.rt, raw: c.raw, input, env: {}, home: c.home, deps });

test('DuckDNS：套用 token 後檔案寫入、狀態讀回「已設定」，且 token 不出現在回傳值', async () => {
  const c = duckSetup();
  assert.equal(tokenStatus('duckdns', c.duck, {}).set, false);
  const r = await duckApply(c, { settings: c.settings, tokens: { duckdns: TOKEN } });
  assert.match(fs.readFileSync(c.duck, 'utf8'), /^DUCKDNS_TOKEN=test-token-b$/m);
  assert.equal(tokenStatus('duckdns', c.duck, {}).set, true);
  assert.equal(tokenStatus('duckdns', r.rt.duckdnsEnvFile, {}).set, true); // 套用後的執行期設定指向同一個檔案
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('路徑欄位留空（介面送空字串）＝預設路徑，不再因「路徑不可空白」整個套用失敗', () => {
  const home = mkHome(), d = defaultPaths();
  const s = parseSettings({ ...currentSettings({ proxy: { host: 'me.duckdns.org' }, tls: { dnsProvider: 'duckdns' } }), cfEnvFile: '', duckdnsEnvFile: '  ', certDir: undefined }, home);
  assert.deepEqual([s.cfEnvFile, s.duckdnsEnvFile, s.certDir], [d.cfEnvFile, d.duckdnsEnvFile, d.certDir]);
  assert.throws(() => parseSettings({ ...s, duckdnsEnvFile: '/etc/duckdns.env' }, home), PanelError); // 有填就仍須在家目錄底下
});

test('寫入失敗不靜默：錯誤指出檔案路徑與原因、不含 token，設定檔不提交', async () => {
  const c = duckSetup();
  fs.mkdirSync(path.dirname(path.dirname(c.duck)), { recursive: true });
  fs.writeFileSync(path.dirname(c.duck), 'x'); // 把目錄位置佔成檔案：mkdir 必然失敗（POSIX ENOTDIR／Windows EEXIST）
  await assert.rejects(duckApply(c, { settings: c.settings, tokens: { duckdns: TOKEN } }), (e) => e instanceof PanelError && e.status === 500 && e.message.includes(c.duck) && !e.message.includes(TOKEN));
  assert.equal(c.calls.commit.length, 0);
});

test('Windows 預設路徑：env 檔與憑證目錄都在 %APPDATA%\\devhub，且位於家目錄底下（通過路徑驗證）', () => {
  const w = createPlatform({ platform: 'win32', home: 'C:\\Users\\Admin', env: { APPDATA: 'C:\\Users\\Admin\\AppData\\Roaming' }, execFileSync: () => {} });
  const d = defaultPaths(w), base = 'C:\\Users\\Admin\\AppData\\Roaming\\devhub';
  assert.deepEqual(d, { cfEnvFile: `${base}\\cf.env`, duckdnsEnvFile: `${base}\\duckdns.env`, certDir: `${base}\\certs` });
  for (const p of Object.values(d)) assert.ok(w.isUnder(p, 'C:\\Users\\Admin'), p);
});

// ---------- 測試連線：主機名稱解析原因、hosts 路徑、DuckDNS A 紀錄自動設定（全部 mock，不打真實 DuckDNS 或 DNS） ----------

const pubA = (addrs, nxdomain = false) => async () => ({ addrs, nxdomain });
const enotfound = async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); };
const WIN_HOSTS_FILE = 'C:\\Windows\\System32\\drivers\\etc\\hosts';

test('checkHostResolves：分辨「公開 DNS 沒有 A 紀錄」「A 紀錄不對」與「公開 DNS 已是 127.0.0.1 但本機被擋」，只有後者建議改 hosts', async () => {
  const h = 'me.duckdns.org';
  const none = await checkHostResolves(h, enotfound, { resolveA: pubA([], true), platform: 'linux', provider: 'duckdns', setIp: 'off' });
  assert.equal(none.code, 'noA'); assert.equal(none.ok, false);
  assert.match(none.detail, /沒有 me\.duckdns\.org 的 A 紀錄（NXDOMAIN）/); assert.doesNotMatch(none.detail, /sudo/);
  const wrong = await checkHostResolves(h, async () => [{ address: '10.0.0.5' }], { resolveA: pubA(['1.2.3.4']), platform: 'linux', provider: 'duckdns', setIp: 'off' });
  assert.equal(wrong.code, 'wrongA'); assert.match(wrong.detail, /1\.2\.3\.4，不是 127\.0\.0\.1/); assert.doesNotMatch(wrong.detail, /sudo/);
  const blocked = await checkHostResolves(h, enotfound, { resolveA: pubA(['127.0.0.1']), platform: 'linux', provider: 'duckdns', setIp: 'on' });
  assert.equal(blocked.code, 'blocked'); assert.match(blocked.detail, /DNS rebinding/); assert.match(blocked.detail, /sudo 編輯 \/etc\/hosts.*127\.0\.0\.1 me\.duckdns\.org/);
  assert.equal(blocked.fix, undefined);
  const unknown = await checkHostResolves(h, enotfound, { resolveA: async () => { throw new Error('offline'); }, platform: 'linux' });
  assert.equal(unknown.code, 'unknown'); assert.match(unknown.detail, /無法查詢公開 DNS/); assert.match(unknown.detail, /\/etc\/hosts/);
  assert.equal((await checkHostResolves(h, async () => [{ address: '127.0.0.1' }], { resolveA: async () => { throw new Error('不應查公開 DNS'); } })).ok, true);
});

test('checkHostResolves：hosts 路徑與提權說明依平台（Windows 系統管理員、macOS／Linux sudo）', async () => {
  const win = await checkHostResolves('a.dev.test', enotfound, { resolveA: pubA(['127.0.0.1']), platform: 'win32' });
  assert.match(win.detail, /系統管理員/); assert.ok(win.detail.includes(WIN_HOSTS_FILE)); assert.equal(win.params.hostsHint, 'hostsWin'); assert.equal(win.params.file, WIN_HOSTS_FILE);
  assert.doesNotMatch(win.detail, /\/etc\/hosts|sudo/);
  for (const platform of ['darwin', 'linux']) {
    const r = await checkHostResolves('a.dev.test', enotfound, { resolveA: pubA(['127.0.0.1']), platform });
    assert.match(r.detail, /sudo/); assert.equal(r.params.file, '/etc/hosts'); assert.equal(r.params.hostsHint, 'hostsUnix'); assert.doesNotMatch(r.detail, /C:\\/);
  }
  assert.equal(hostsFilePath('win32'), WIN_HOSTS_FILE); assert.equal(hostsFilePath('darwin'), '/etc/hosts');
});

test('checkHostResolves：A 紀錄缺少時，明說 devhub 會不會更新 DNS 以及使用者要做什麼（DuckDNS 關閉／失敗、Cloudflare、本機 CA）', async () => {
  const run = (o) => checkHostResolves('me.duckdns.org', enotfound, { resolveA: pubA([], true), platform: 'linux', ...o });
  const off = await run({ provider: 'duckdns', setIp: 'off' });
  assert.match(off.detail, /devhub 不會更新你的 DNS 記錄/); assert.match(off.detail, /duckdns\.org/); assert.equal(off.fix, 'set-ip'); assert.equal(off.params.hint, 'setIpOff');
  const failed = await run({ provider: 'duckdns', setIp: 'failed' });
  assert.match(failed.detail, /devhub 沒能更新你的 DNS 記錄/); assert.equal(failed.fix, undefined);
  const wait = await run({ provider: 'duckdns', setIp: 'on' });
  assert.match(wait.detail, /公開 DNS 可能還沒生效/); assert.equal(wait.fix, undefined);
  const cf = await run({ provider: 'other' });
  assert.match(cf.detail, /devhub 不會更新你的 DNS 記錄/); assert.match(cf.detail, /Cloudflare/); assert.match(cf.detail, /DNS only/); assert.equal(cf.params.hint, 'addA');
  const local = await run({ provider: null });
  assert.match(local.detail, /sudo/); assert.equal(local.params.hint, 'hostsUnix');
});

/** DuckDNS 測試用：記錄 update API 呼叫；A 紀錄的公開查詢結果由 pubSeq 依序給（最後一筆重複）。 */
function dnsSetup({ setIpOpt, pubSeq, update = async () => ({ ok: true, status: 200, text: async () => 'OK\n\n\nUPDATED' }), lookupAddr = '127.0.0.1' }) {
  const d = setup({ proxy: { host: 'me.duckdns.org', cfEnvFile: '~/.config/devhub/cf.env', certDir: '~/.config/devhub/certs' }, tls: { dnsProvider: 'duckdns', ...(setIpOpt === undefined ? {} : { duckdnsSetIp: setIpOpt }) } });
  const urls = []; let i = 0;
  const fetch = async (u) => { urls.push(new URL(u)); return update(u); };
  const resolveA = async () => ({ addrs: pubSeq[Math.min(i++, pubSeq.length - 1)], nxdomain: false });
  const run = (extra = {}) => testConnection({ settings: currentSettings(d.raw), token: TOKEN, env: {}, fetch, lookup: async () => [{ address: lookupAddr }], home: d.home, resolveA, sleep: async () => {}, pollMs: 1, maxAttempts: 3, queryLocal: async () => null, ...extra });
  const ipCalls = () => urls.filter((u) => u.searchParams.get('ip') === '127.0.0.1');
  return { d, urls, run, ipCalls };
}

test('testConnection（DuckDNS）：A 紀錄不是 127.0.0.1 時預設自動設定、等待生效後再檢查解析', async () => {
  const t = dnsSetup({ pubSeq: [[], [], ['127.0.0.1']] }); // 選項沒寫＝預設開啟
  const r = await t.run();
  assert.equal(t.ipCalls().length, 1);
  assert.deepEqual(r.map((c) => c.code), ['duckdnsToken', 'setIp', 'ok']);
  assert.ok(r.every((c) => c.ok === true), JSON.stringify(r)); assert.equal(r[1].params.live, true);
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('testConnection（DuckDNS）：A 紀錄已是 127.0.0.1 就不呼叫更新', async () => {
  const t = dnsSetup({ pubSeq: [['127.0.0.1']] });
  const r = await t.run();
  assert.equal(t.ipCalls().length, 0);
  assert.deepEqual(r.map((c) => c.code), ['duckdnsToken', 'ok']);
});

test('testConnection（DuckDNS）：設定後逾時仍未生效 → 說明傳播可能較慢；解析檢查提示稍後再測，不叫使用者改 hosts', async () => {
  const t = dnsSetup({ pubSeq: [[]], lookupAddr: '10.0.0.9' });
  const r = await t.run();
  assert.equal(r[1].code, 'setIp'); assert.equal(r[1].params.live, false); assert.match(r[1].detail, /傳播可能較慢/);
  assert.equal(r[2].code, 'noA'); assert.equal(r[2].params.hint, 'setIpWait'); assert.doesNotMatch(r[2].detail, /sudo/);
});

test('testConnection（DuckDNS）：選項明確關閉 → 不更新 DNS，結果明說 devhub 不會更新並提供一次性按鈕；setIp 明確要求才設定', async () => {
  const t = dnsSetup({ setIpOpt: false, pubSeq: [[]], lookupAddr: '10.0.0.9' });
  const r = await t.run();
  assert.equal(t.ipCalls().length, 0);
  assert.equal(r.at(-1).code, 'noA'); assert.match(r.at(-1).detail, /devhub 不會更新你的 DNS 記錄/); assert.equal(r.at(-1).fix, 'set-ip');
  const forced = dnsSetup({ setIpOpt: false, pubSeq: [[], ['127.0.0.1']] });
  const r2 = await forced.run({ setIp: true });
  assert.equal(forced.ipCalls().length, 1);
  assert.deepEqual(r2.map((c) => c.code), ['duckdnsToken', 'setIp', 'ok']);
});

test('testConnection（DuckDNS）：更新失敗 → 明說 devhub 沒能更新與要自己做的事，且不洩漏 token', async () => {
  const update = async (u) => (new URL(u).searchParams.get('ip') ? { ok: true, status: 200, text: async () => `KO ${TOKEN}` } : { ok: true, status: 200, text: async () => 'OK' });
  const t = dnsSetup({ pubSeq: [[]], update, lookupAddr: '10.0.0.9' });
  const r = await t.run();
  const fail = r.find((c) => c.code === 'setIpFail');
  assert.equal(fail.ok, false); assert.match(fail.detail, /devhub 沒能更新你的 DuckDNS A 紀錄/); assert.match(fail.detail, /duckdns\.org 把 me\.duckdns\.org 的 IP 設為 127\.0\.0\.1/);
  assert.equal(r.at(-1).params.hint, 'setIpFailed');
  assert.ok(!JSON.stringify(r).includes(TOKEN));
});

test('testConnection：setIp 只允許 Let\'s Encrypt + DuckDNS；Cloudflare 的解析失敗明說 devhub 不會更新 DNS', async () => {
  const c = setup();
  await assert.rejects(testConnection({ settings: c.settings, token: TOKEN, setIp: true, env: {}, fetch: async () => ({}), lookup: async () => [], home: c.home }), (e) => e instanceof PanelError && e.status === 400);
  const ok = async (url) => ({ status: 200, json: async () => ({ success: true, result: url.includes('/zones?') ? [{ id: 'z', name: 'example.com', permissions: ['#zone:read', '#dns_records:edit'] }] : [] }) });
  const r = await testConnection({ settings: c.settings, token: TOKEN, env: {}, fetch: ok, lookup: enotfound, home: c.home, resolveA: pubA([], true), queryLocal: async () => null });
  assert.equal(r.at(-1).code, 'noA'); assert.match(r.at(-1).detail, /devhub 不會更新你的 DNS 記錄/); assert.equal(r.at(-1).params.hint, 'addA');
});

const negLoc = (ttl, minimum = 600, rcode = 0) => async () => ({ rcode, addrs: [], soa: { ttl, minimum } });

test('checkHostResolves：公開 DNS 已是 127.0.0.1、本機無答案且帶 SOA ＝ 負面快取，提示等待與清快取，不建議改 hosts', async () => {
  const run = (platform, queryLocal) => checkHostResolves('me.duckdns.org', enotfound, { resolveA: pubA(['127.0.0.1']), queryLocal, platform });
  const neg = await run('linux', negLoc(432));
  assert.equal(neg.code, 'negCache'); assert.equal(neg.ok, false); assert.equal(neg.params.secs, 432); assert.equal(neg.params.mins, 8);
  assert.match(neg.detail, /負面快取，剩餘 432 秒.*約 8 分鐘/); assert.match(neg.detail, /resolvectl flush-caches/); assert.match(neg.detail, /不需要修改 hosts/); assert.doesNotMatch(neg.detail, /sudo 編輯|系統管理員/);
  assert.equal((await run('win32', negLoc(30))).params.cmd, 'ipconfig /flushdns');
  assert.match((await run('darwin', negLoc(30))).params.cmd, /dscacheutil -flushcache/);
  assert.equal((await run('linux', negLoc(900, 300))).params.secs, 300); // 取剩餘 TTL 與 SOA minimum 較小者
  assert.equal((await run('linux', negLoc(5, 600, 3))).code, 'negCache'); // NXDOMAIN 也是負面快取
  assert.equal((await run('linux', negLoc(5))).params.mins, 1);
});

test('checkHostResolves：本機沒有 SOA（rebinding 防護）、本機給了別的位址、或問不到本機 DNS → 仍判定為被擋並建議改 hosts', async () => {
  const run = (queryLocal) => checkHostResolves('me.duckdns.org', enotfound, { resolveA: pubA(['127.0.0.1']), queryLocal, platform: 'linux' });
  for (const q of [async () => ({ rcode: 0, addrs: [], soa: null }), async () => ({ rcode: 3, addrs: [], soa: null }), async () => ({ rcode: 0, addrs: ['10.1.1.1'], soa: { ttl: 5, minimum: 600 } }), async () => null, async () => { throw new Error('x'); }, undefined]) {
    const r = await run(q);
    assert.equal(r.code, 'blocked'); assert.match(r.detail, /DNS rebinding/); assert.match(r.detail, /sudo 編輯 \/etc\/hosts/);
  }
});

test('testConnection（DuckDNS）：devhub 設定 A 紀錄、公開 DNS 已生效但本機仍查不到 → 照負面快取提示', async () => {
  const t = dnsSetup({ pubSeq: [[], ['127.0.0.1']], lookupAddr: '10.0.0.9' });
  const r = await t.run({ queryLocal: negLoc(580) });
  assert.deepEqual(r.map((c) => c.code), ['duckdnsToken', 'setIp', 'negCache']);
  assert.equal(r[1].params.live, true); assert.equal(r[2].params.mins, 10); assert.doesNotMatch(r[2].detail, /sudo 編輯|系統管理員/);
});

test('testConnection（DuckDNS）：選項關閉但一次性 setIp 成功、傳播逾時 → 提示稍後再測，不輸出矛盾的「devhub 不會更新」', async () => {
  const t = dnsSetup({ setIpOpt: false, pubSeq: [[]], lookupAddr: '10.0.0.9' });
  const r = await t.run({ setIp: true });
  assert.equal(t.ipCalls().length, 1);
  assert.equal(r.at(-1).params.hint, 'setIpWait'); assert.doesNotMatch(r.at(-1).detail, /devhub 不會更新/); assert.equal(r.at(-1).fix, undefined);
});
