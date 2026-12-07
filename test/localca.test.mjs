import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tlsMode, createRootCa, issueLeaf, sanList, ensureLocalCa, leafMatchesCa, caInfo, trustGuide, loadCustomCert, uncoveredHosts } from '../src/server/localca.mjs';
import { ensureCert, certDir } from '../src/server/certs.mjs';
import { assertMode } from './platform-helpers.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-ca-'));
const DAY = 86_400_000;

test('tlsMode：預設 letsencrypt（舊設定相容），未知值丟錯', () => {
  assert.equal(tlsMode({}), 'letsencrypt');
  assert.equal(tlsMode(undefined), 'letsencrypt');
  assert.equal(tlsMode({ mode: 'local-ca' }), 'local-ca');
  assert.throws(() => tlsMode({ mode: 'self' }), /不支援的 tls\.mode/);
});

test('根 CA：自簽、CA:TRUE、可驗證自己', () => {
  const ca = createRootCa();
  const x = new X509Certificate(ca.cert);
  assert.equal(x.ca, true);
  assert.ok(x.verify(x.publicKey));
  assert.ok(x.checkPrivateKey(createPrivateKey(ca.key)));
  assert.match(x.subject, /devhub Local CA/);
  assert.ok(new Date(x.validTo) - Date.now() > 3000 * DAY);
});

test('伺服器憑證：由 CA 簽發，涵蓋主機、萬用子網域、localhost 與 loopback，非 CA', () => {
  const ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.example.test' });
  const x = new X509Certificate(leaf.cert), c = new X509Certificate(ca.cert);
  assert.ok(x.verify(c.publicKey));
  assert.ok(x.checkIssued(c));
  assert.equal(x.ca, false);
  assert.ok(x.checkHost('dev.example.test'));
  assert.ok(x.checkHost('api.dev.example.test'));
  assert.ok(x.checkHost('localhost'));
  assert.ok(x.checkIP('127.0.0.1'));
  assert.ok(x.checkIP('::1'));
  assert.ok(!x.checkHost('evil.example.com'));
  assert.ok(x.checkPrivateKey(createPrivateKey(leaf.key)));
  assert.deepEqual(sanList('localhost').filter((v) => v === 'localhost').length, 1);
});

test('伺服器憑證：openssl 也認得（有安裝時）', (t) => {
  let ver;
  try { ver = execFileSync('openssl', ['version'], { encoding: 'utf8' }); } catch { return t.skip('沒有 openssl'); }
  const libre = /LibreSSL/.test(ver); // LibreSSL 的 verify 沒有 -verify_hostname；主機名稱已由上一個測試的 Node X509 checkHost 驗證
  const dir = tmp(), ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.example.test' });
  fs.writeFileSync(path.join(dir, 'ca.pem'), ca.cert); fs.writeFileSync(path.join(dir, 'leaf.pem'), leaf.cert);
  const out = execFileSync('openssl', ['verify', '-CAfile', path.join(dir, 'ca.pem'), ...(libre ? [] : ['-verify_hostname', 'a.dev.example.test']), path.join(dir, 'leaf.pem')], { encoding: 'utf8' });
  assert.match(out, /OK/);
  fs.rmSync(dir, { recursive: true });
});

test('真實 TLS 握手：信任根 CA 的客戶端連得上；不信任的連不上', async () => {
  const ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.example.test' });
  const server = https.createServer({ key: leaf.key, cert: leaf.cert }, (q, r) => r.end('ok'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const get = (opts) => new Promise((resolve, reject) => https.get({ host: '127.0.0.1', port, servername: 'dev.example.test', headers: { host: 'dev.example.test' }, timeout: 5000, ...opts }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve(b)); }).on('error', reject));
  try {
    assert.equal(await get({ ca: ca.cert }), 'ok');
    await assert.rejects(get({}), /self-signed|unable to (verify|get)/i);
    await assert.rejects(get({ ca: ca.cert, servername: 'other.example.com' }), /altnames|does not match/i);
  } finally { await new Promise((r) => server.close(r)); }
});

test('ensureLocalCa：首次建立（私鑰 0600）、再次載入同一把、半套檔案丟錯、過期丟錯', () => {
  const dir = path.join(tmp(), 'ca');
  const a = ensureLocalCa(dir);
  assert.equal(a.created, true);
  if (process.platform !== 'win32') {
    assertMode(fs.statSync(path.join(dir, 'rootCA-key.pem')).mode & 0o777, 0o600);
    assertMode(fs.statSync(dir).mode & 0o777, 0o700);
  }
  const b = ensureLocalCa(dir);
  assert.deepEqual([b.created, b.cert, b.key], [false, a.cert, a.key]);
  fs.rmSync(path.join(dir, 'rootCA-key.pem'));
  assert.throws(() => ensureLocalCa(dir), /不完整/);
  fs.rmSync(dir, { recursive: true });
  ensureLocalCa(dir, new Date(Date.now() - 4000 * DAY)); // 建立時間在過去 → 現在已過期
  assert.throws(() => ensureLocalCa(dir), /已過期/);
});

test('caInfo：只回路徑、到期與指紋，不含私鑰；沒有 CA 時 exists=false', () => {
  const dir = path.join(tmp(), 'ca');
  assert.equal(caInfo(dir).exists, false);
  ensureLocalCa(dir);
  const i = caInfo(dir);
  assert.equal(i.exists, true);
  assert.match(i.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.ok(!JSON.stringify(i).includes('PRIVATE KEY'));
});

test('leafMatchesCa：換了 CA 或主機不符就需要重簽', () => {
  const ca1 = createRootCa(), ca2 = createRootCa(), leaf = issueLeaf({ ca: ca1, host: 'dev.example.test' });
  assert.equal(leafMatchesCa(leaf.cert, ca1.cert, 'dev.example.test'), true);
  assert.equal(leafMatchesCa(leaf.cert, ca2.cert, 'dev.example.test'), false);
  assert.equal(leafMatchesCa(leaf.cert, ca1.cert, 'other.example.com'), false);
  assert.equal(leafMatchesCa('garbage', ca1.cert, 'x'), false);
});

test('ensureCert + local-ca：沿用未到期憑證；CA 重建後重簽；快到期重簽', async () => {
  const dir = tmp(), caDir = path.join(tmp(), 'ca'), host = 'dev.example.test';
  const ca = ensureLocalCa(caDir);
  let n = 0;
  const run = (o = {}) => ensureCert({ dir, host, isValid: (c) => leafMatchesCa(c, ca.cert, host), issue: async () => { n++; return issueLeaf({ ca, host, ...o.leaf }); }, ...o.ensure });
  assert.equal((await run()).renewed, true);
  assert.equal((await run()).renewed, false);
  assert.equal(n, 1);
  // 快到期（剩 10 天）：模擬現在時間往後 360 天
  assert.equal((await run({ ensure: { now: new Date(Date.now() + 360 * DAY) } })).renewed, true);
  // CA 換掉
  const other = createRootCa();
  const r = await ensureCert({ dir, host, isValid: (c) => leafMatchesCa(c, other.cert, host), issue: async () => issueLeaf({ ca: other, host }) });
  assert.equal(r.renewed, true);
  assert.ok(new X509Certificate(r.cert).verify(new X509Certificate(other.cert).publicKey));
});

test('certDir：local-ca 另放子目錄，不與 Let\'s Encrypt 混用', () => {
  assert.equal(certDir('production', '/r', 'local-ca'), path.join('/r', 'local-ca'));
  assert.equal(certDir('staging', '/r', 'letsencrypt'), path.join('/r', 'staging'));
  assert.equal(certDir('production', '/r'), '/r');
});

test('trustGuide：三個平台都有指令，目前平台排最前面，路徑被引號包住', () => {
  const g = trustGuide('/x y/rootCA.pem', 'darwin');
  assert.equal(g.guides[0].id, 'darwin');
  assert.deepEqual(g.guides.map((x) => x.id).sort(), ['darwin', 'linux', 'win32']);
  assert.match(g.guides[0].steps[0].cmd, /^sudo security add-trusted-cert .*"\/x y\/rootCA\.pem"$/);
  assert.match(trustGuide('C:\\a\\rootCA.pem', 'win32').guides[0].steps[0].cmd, /^certutil -addstore -user Root/);
  assert.equal(trustGuide('/f', 'freebsd').platform, 'freebsd');
  assert.match(g.node, /^NODE_EXTRA_CA_CERTS=/);
});

test('loadCustomCert：成對且涵蓋主機才通過；缺檔、不成對、過期、主機不符、非 PEM 都明確丟錯', () => {
  const dir = tmp(), ca = createRootCa(), leaf = issueLeaf({ ca, host: 'dev.example.test' }), other = issueLeaf({ ca, host: 'other.example.test' });
  const f = (n, v) => { const p = path.join(dir, n); fs.writeFileSync(p, v); return p; };
  const certFile = f('c.pem', leaf.cert), keyFile = f('k.pem', leaf.key);
  const ok = loadCustomCert({ certFile, keyFile, host: 'dev.example.test' });
  assert.equal(ok.cert, leaf.cert);
  assert.ok(ok.notAfter instanceof Date);
  assert.throws(() => loadCustomCert({ certFile, keyFile: f('k2.pem', other.key), host: 'dev.example.test' }), /不成對/);
  assert.throws(() => loadCustomCert({ certFile, keyFile, host: 'nope.example.com' }), /不涵蓋 nope\.example\.com/);
  assert.throws(() => loadCustomCert({ certFile, keyFile, host: 'dev.example.test', now: new Date(Date.now() + 400 * DAY) }), /已過期/);
  assert.throws(() => loadCustomCert({ certFile: path.join(dir, 'none.pem'), keyFile }), /無法讀取憑證/);
  assert.throws(() => loadCustomCert({ certFile: f('bad.pem', 'xx'), keyFile }), /不是有效的 PEM/);
  assert.throws(() => loadCustomCert({ certFile, keyFile: f('bad2.pem', 'xx') }), /私鑰不是有效/);
  assert.throws(() => loadCustomCert({ keyFile }), /必須設定 tls\.certFile/);
  assert.ok(!(() => { try { loadCustomCert({ certFile, keyFile: f('bad3.pem', 'SECRETDATA') }); } catch (e) { return e.message.includes('SECRETDATA'); } })(), '錯誤訊息不得含私鑰內容');
});

test('san includes domains', () => {
  const ca = createRootCa();
  assert.deepEqual(sanList('dev.example.test', ['share.example.dev']).slice(0, 4), ['dev.example.test', '*.dev.example.test', 'share.example.dev', '*.share.example.dev']);
  const leaf = issueLeaf({ ca, host: 'dev.example.test', domains: ['share.example.dev'] });
  const x = new X509Certificate(leaf.cert);
  assert.ok(x.checkHost('share.example.dev'));
  assert.ok(x.checkHost('a.share.example.dev'));
  assert.ok(x.checkHost('dev.example.test'));
  // 加了網域後舊憑證不涵蓋 → 需要重簽
  const old = issueLeaf({ ca, host: 'dev.example.test' });
  assert.equal(leafMatchesCa(old.cert, ca.cert, 'dev.example.test', ['share.example.dev']), false);
  assert.equal(leafMatchesCa(leaf.cert, ca.cert, 'dev.example.test', ['share.example.dev']), true);
  // custom：沒涵蓋的網域列出來
  assert.deepEqual(uncoveredHosts(old.cert, ['share.example.dev', 'api.dev.example.test']), ['share.example.dev']);
  assert.deepEqual(uncoveredHosts(leaf.cert, ['share.example.dev']), []);
});
