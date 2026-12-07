// 額外網域（proxy.domains）：驗證、網域隔離、不在清單裡的完整網域照舊，以及管理入口、根路徑轉址與 proxy.rules 只在主 listener 加 proxy.host 上生效。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildTable, matchRoute } from '../src/server/proxy.mjs';
import { noRoutePage, errorPage } from '../src/server/proxypages.mjs';
import { validateService } from '../src/server/svc.mjs';
import { validateDomains } from '../src/shared/config.mjs';
import { safeBack } from '../src/ui/svcinfo.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('domains validation', () => {
  const host = 'dev.example.com';
  assert.deepEqual(validateDomains(undefined, host), []);
  assert.deepEqual(validateDomains([], host), []);
  assert.deepEqual(validateDomains([' Share.Example.dev ', 'artifacts.example.dev'], host), ['share.example.dev', 'artifacts.example.dev']);
  assert.throws(() => validateDomains(['share.example.dev', 'dev.example.com'], host), /domains\[1\].*dev\.example\.com/);
  assert.throws(() => validateDomains(['DEV.example.com'], host), /domains\[0\]/);
  assert.throws(() => validateDomains(['api.dev.example.com'], host), /domains\[0\].*api\.dev\.example\.com/);
  assert.throws(() => validateDomains(['share.example.dev', 'Share.example.dev'], host), /domains\[1\].*share\.example\.dev/i);
  for (const bad of ['10.0.0.5', 'localhost', 'not a host', '', 'a..b']) assert.throws(() => validateDomains([bad], host), /domains\[0\]/, bad);
  assert.throws(() => validateDomains('share.example.dev', host), /domains/);

  // [] 或沒有 domains：matchRoute 與現行版本相同
  const services = { web: { path: '/web', port: 6001 }, api: { host: 'api', path: '/', port: 6002 } };
  const rules = [{ path: '/health', respond: { status: 200, body: 'ok' } }];
  for (const domains of [undefined, []]) {
    const t = buildTable({ proxy: { host, rules, ...(domains ? { domains } : {}) }, services });
    assert.equal(matchRoute('/web/1', t, 'dev.example.com').key, 'web');
    assert.equal(matchRoute('/web/1', t, 'other.test').key, 'web');
    assert.equal(matchRoute('/x', t, 'api.dev.example.com').key, 'api');
    assert.equal(matchRoute('/health', t, 'other.test').kind, 'respond');
  }
});

const DOMAIN_CFG = { proxy: { host: 'dev.example.com', domains: ['share.example.dev'], rules: [{ path: '/health', respond: { status: 200, body: 'ok' } }] }, services: {
  artifactShell: { host: 'share.example.dev', path: '/art', port: 8444, upstreamHost: '::1' },
  shop: { path: '/shop', port: 6001 },
  other: { host: 'other.example.com', path: '/o', port: 6002 },
  side: { path: '/side', port: 6003, listen: 8444 },
} };

test('domain isolation', () => {
  const t = buildTable(DOMAIN_CFG);
  const m = matchRoute('/art/x', t, 'share.example.dev');
  assert.equal(m.key, 'artifactShell'); assert.equal(m.upstream, '::1');
  assert.equal(matchRoute('/art/x', t, 'Share.Example.dev:443').key, 'artifactShell');
  assert.equal(matchRoute('/shop', t, 'share.example.dev').kind, 'none');
  assert.equal(matchRoute('/shop/1', t, 'share.example.dev').kind, 'none');
  assert.equal(matchRoute('/shop', t, 'dev.example.com').key, 'shop');
  // proxy.host 等於某個額外網域時不隔離主網域（手改設定的防呆）
  const self = buildTable({ proxy: { host: 'dev.example.com', domains: ['dev.example.com', 'api.dev.example.com'] }, services: DOMAIN_CFG.services });
  assert.equal(matchRoute('/shop', self, 'dev.example.com').key, 'shop');
});

test('legacy full host', () => {
  const svc = validateService({}, { key: 'other', kind: 'process', cwd: '', cmd: 'x', host: 'other.example.com', path: '/', port: 6002 }, { isNew: true });
  assert.equal(svc.host, 'other.example.com');
  const t = buildTable(DOMAIN_CFG);
  assert.equal(matchRoute('/o/x', t, 'other.example.com').key, 'other');
  assert.equal(matchRoute('/shop', t, 'other.example.com').key, 'shop'); // 不在 proxy.domains：沒寫 host 的服務照舊對它生效
  assert.equal(matchRoute('/health', t, 'other.example.com').kind, 'respond');
});

test('admin only on main', () => {
  const t = buildTable(DOMAIN_CFG);
  // proxy.rules 只在主 listener 加非額外網域上生效
  assert.equal(matchRoute('/health', t, 'dev.example.com').kind, 'respond');
  assert.equal(matchRoute('/health', t, 'share.example.dev').kind, 'none');
  assert.equal(matchRoute('/health', t, 'dev.example.com:8444', 8444).kind, 'none');

  // 404 說明頁只列出該主機或該 listener 的服務
  const rows = (html) => [...html.matchAll(/<li><a href="([^"]*)\/"/g)].map((x) => x[1]).sort();
  const page = (host, listenPort) => noRoutePage({ path: '/nothing', host, table: t, states: {}, lang: 'en', adminUrl: 'http://127.0.0.1:4999', listenPort, adminHref: 'https://dev.example.com/devhub/' });
  assert.deepEqual(rows(page('share.example.dev', null)), ['/art']);
  assert.deepEqual(rows(page('dev.example.com:8444', 8444)), ['/side']);
  assert.deepEqual(rows(page('dev.example.com', null)), ['/shop']);
  assert.ok(page('share.example.dev', null).includes('href="https://dev.example.com/devhub/"'));

  // 後端沒啟動頁：管理入口用主網域的絕對網址，後端顯示服務的上游位址
  const err = errorPage({ key: 'artifactShell', upstream: '::1', port: 8444, status: 502, code: 'ECONNREFUSED', state: 'stopped' }, 'en', { adminUrl: 'http://127.0.0.1:4999', poll: true, adminHref: 'https://dev.example.com/devhub/' });
  assert.ok(err.includes('<code>[::1]:8444</code>'), err);
  assert.ok(err.includes('data-admin="https://dev.example.com/devhub/"'));
  assert.ok(errorPage({ key: 'web', port: 6001, status: 502, code: 'ECONNREFUSED' }, 'en', {}).includes('<code>127.0.0.1:6001</code>'));

  // 回原頁：額外網域（服務宣告的 host）與額外 listener 的網址都允許
  const services = Object.entries(DOMAIN_CFG.services).map(([key, conf]) => ({ key, conf }));
  assert.equal(safeBack('https://share.example.dev/x', DOMAIN_CFG.proxy, services), 'https://share.example.dev/x');
  assert.equal(safeBack('https://dev.example.com:8444/x', DOMAIN_CFG.proxy, services), 'https://dev.example.com:8444/x');
});

// ---------- 整合：實際啟動 devhub，確認 /devhub/ 與 / 只在主 listener 加 proxy.host ----------
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const api = (port, p, method = 'GET', data) => new Promise((resolve, reject) => {
  http.request({ method, host: '127.0.0.1', port, path: p, timeout: 5000, headers: { 'X-Devhub': '1', 'Content-Type': 'application/json' } }, (res) => {
    let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, body: b }));
  }).on('error', reject).end(data ? JSON.stringify(data) : undefined);
});
const httpsGet = (port, host, p, ca, method = 'GET', data) => new Promise((resolve, reject) => {
  https.request({ method, host: '127.0.0.1', port, path: p, servername: host.replace(/:\d+$/, ''), ca, agent: false, timeout: 5000, headers: { Host: host, Accept: 'text/html', 'X-Devhub': '1', 'Content-Type': 'application/json' } }, (res) => {
    let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body: b }));
  }).on('error', reject).end(data ? JSON.stringify(data) : undefined);
});
const waitFor = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v; } catch { /* 重試 */ } if (Date.now() > end) throw new Error('等待逾時'); await new Promise((r) => setTimeout(r, 150)); } };

test('admin only on main: proxy', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-domains-'));
  const [ap, hs, hp, lp, dead] = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
  const cfg = path.join(dir, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.localhost', domains: ['share.localhost'], certDir: path.join(dir, 'certs') }, tls: { mode: 'local-ca' }, services: {
    shell: { host: 'share.localhost', path: '/x', port: dead, upstreamHost: '::1', cwd: '', cmd: 'x' },
    shop: { path: '/shop', port: dead, cwd: '', cmd: 'x' },
    side: { path: '/side', port: dead, listen: lp, cwd: '', cmd: 'x' },
  } }));
  const env = { ...process.env, DEVHUB_PORT: String(ap), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await waitFor(async () => { const s = JSON.parse((await api(ap, '/api/state')).body).proxy; return s.https.listening && s.listeners?.find((l) => l.port === lp)?.state === 'listening'; });

  const ca = fs.readFileSync(path.join(dir, 'ca', 'rootCA.pem'));
  const get = (port, host, p) => httpsGet(port, host, p, ca);
  const main = `dev.localhost:${hs}`, share = `share.localhost:${hs}`, side = `dev.localhost:${lp}`;
  assert.equal((await get(hs, main, '/devhub/')).status, 200);
  const root = await get(hs, main, '/');
  assert.equal(root.status, 302); assert.equal(root.location, '/devhub/');

  for (const [port, host] of [[hs, share], [lp, side]]) {
    const adm = await get(port, host, '/devhub/');
    assert.equal(adm.status, 404, `${host} /devhub/`);
    assert.match(adm.body, /No service on this path|這個路徑沒有對應的服務/);
    const r = await get(port, host, '/');
    assert.equal(r.status, 404, `${host} /`);
    assert.equal(r.location, undefined);
  }
  const sharePage = (await get(hs, share, '/nothing')).body;
  assert.ok(sharePage.includes('href="/x/"') && !sharePage.includes('href="/shop/"') && !sharePage.includes('href="/side/"'), sharePage);
  // 後端沒啟動：管理入口指向主網域
  const down = await get(hs, share, '/x/1');
  assert.equal(down.status, 502);
  assert.ok(down.body.includes(`https://dev.localhost:${hs}/devhub/`), down.body);
});

test('custom cert not covering an extra domain: certs entry has code uncovered', async (t) => {
  const { createRootCa, issueLeaf } = await import('../src/server/localca.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-domains-custom-'));
  const leaf = issueLeaf({ ca: createRootCa(), host: 'dev.localhost' });
  const certFile = path.join(dir, 'c.pem'), keyFile = path.join(dir, 'k.pem');
  fs.writeFileSync(certFile, leaf.cert); fs.writeFileSync(keyFile, leaf.key);
  const [ap, hs, hp] = [await freePort(), await freePort(), await freePort()];
  const cfg = path.join(dir, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.localhost', domains: ['share.localhost'] }, tls: { mode: 'custom', certFile, keyFile }, services: {} }));
  const env = { ...process.env, DEVHUB_PORT: String(ap), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const share = await waitFor(async () => JSON.parse((await api(ap, '/api/state')).body).proxy.certs?.find((c) => c.host === 'share.localhost' && c.error));
  assert.equal(share.code, 'uncovered', JSON.stringify(share));
  assert.ok(share.error); // CLI 仍有說明文字
});

test('forward-only routes share the main HTTPS port with an IPv6 upstream and preserve each Host', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-forward-'));
  const [ap, hs, hp] = [await freePort(), await freePort(), await freePort()];
  const cfg = path.join(dir, 'services.json');
  const domains = ['share.example.dev', 'content.example.dev'];
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.localhost', domains }, tls: { mode: 'local-ca' }, services: {} }));
  const env = { ...process.env, DEVHUB_PROXY: 'on', DEVHUB_PORT: String(ap), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  const backend = http.createServer((req, res) => res.end(req.headers.host));
  t.after(() => { child.kill(); backend.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const state = async () => JSON.parse((await api(ap, '/api/state?refresh=1')).body);
  await waitFor(async () => (await state()).proxy.https.listening);

  const ca = fs.readFileSync(path.join(dir, 'ca', 'rootCA.pem'));
  const route = { kind: 'route', path: '/', port: hs, upstreamHost: '::1' };
  // 從代理上的管理介面儲存第一條時會重綁主埠，必須先收到儲存回應。
  const first = await httpsGet(hs, `dev.localhost:${hs}`, '/devhub/api/services', ca, 'POST', { ...route, key: 'forward0', host: domains[0] });
  assert.equal(first.status, 201, first.body);
  const second = await api(ap, '/api/services', 'POST', { ...route, key: 'forward1', host: domains[1] });
  assert.equal(second.status, 201, second.body);
  const down = await waitFor(async () => {
    const r = await httpsGet(hs, domains[0], '/', ca);
    return r.status === 502 ? r : null;
  });
  assert.equal(down.status, 502);
  assert.doesNotMatch(down.body, /id="dhb"/);
  await new Promise((resolve, reject) => backend.once('error', reject).listen(hs, '::1', resolve));
  for (const [index, host] of domains.entries()) {
    const r = await httpsGet(hs, host, '/', ca);
    assert.equal(r.status, 200);
    assert.equal(r.body, host);
    const status = await waitFor(async () => (await state()).services.find((s) => s.key === `forward${index}` && s.status === 'running'));
    assert.equal(status.kind, 'route');
    assert.equal(status.pid, undefined);
    assert.equal(status.runningWorktree, undefined);
  }
  assert.equal((await api(ap, '/api/services/forward0/takeover', 'POST', {})).status, 400);
  assert.equal((await api(ap, '/api/stacks', 'POST', { name: 'Routes', members: ['forward0', 'forward1'] })).status, 200);
  const job = await api(ap, '/api/stacks/Routes/start', 'POST', {});
  assert.equal(job.status, 202, job.body);
  assert.deepEqual(JSON.parse(job.body).steps, []);
});
