// 額外 listener：listen 驗證、依 listener 分流，以及實際啟動 devhub 的 listener 生命週期（替代 port、暫存設定）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildTable, matchRoute } from '../src/server/proxy.mjs';
import { validateService } from '../src/server/svc.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('listen validation', () => {
  const v = (extra) => validateService({}, { key: 'k', kind: 'process', cwd: '', cmd: 'x', path: '/k', port: 5000, ...extra }, { isNew: true, devhubPorts: [4999, 8443, 8080] });
  assert.equal(v({}).listen, undefined);
  assert.equal(v({ listen: 1024 }).listen, 1024);
  assert.equal(v({ listen: 65535 }).listen, 65535);
  for (const p of [1023, 65536]) assert.throws(() => v({ listen: p }), /1024.*65535/);
  for (const p of [4999, 8443, 8080]) assert.throws(() => v({ listen: p }), /devhub/);
  assert.throws(() => v({ listen: 8444, port: 8444 }), /::1/);
  assert.throws(() => v({ listen: 8444, port: 8444, upstreamHost: '127.0.0.1' }), /::1/);
  assert.deepEqual([v({ listen: 8444, port: 8444, upstreamHost: '::1' }).listen, v({ listen: 8444, port: 8444, upstreamHost: '::1' }).upstreamHost], [8444, '::1']);
  // 預設的 devhub port：管理 4999、HTTPS 443、HTTP 80
  assert.throws(() => validateService({}, { key: 'k', kind: 'process', cwd: '', cmd: 'x', path: '/k', port: 5000, listen: 4999 }, { isNew: true }), /devhub/);
});

test('listen allows path / without host', () => {
  const v = (extra) => validateService({}, { key: 'artifactShell', kind: 'process', cwd: '', cmd: 'x', port: 8444, upstreamHost: '::1', ...extra }, { isNew: true });
  const out = v({ listen: 8444, path: '/' });
  assert.deepEqual([out.path, out.listen, out.host], ['/', 8444, undefined]);
  assert.throws(() => v({ path: '/' }), /host/); // 主 listener 沒有 host 時仍不可用單獨的 /
});

test('path conflict scoped by listener', () => {
  const services = {
    main: { kind: 'process', path: '/x', port: 6001, cwd: '', cmd: 'x' },
    shell: { kind: 'process', path: '/', port: 6002, listen: 8444, upstreamHost: '::1', cwd: '', cmd: 'x' },
    h: { kind: 'process', path: '/y', host: 'api', port: 6003, listen: 8443, cwd: '', cmd: 'x' },
  };
  const v = (extra) => validateService(services, { key: 'k', kind: 'process', cwd: '', cmd: 'x', port: 7000, ...extra }, { isNew: true });
  assert.equal(v({ path: '/x', listen: 8443 }).listen, 8443); // 主 listener vs 額外 listener
  assert.equal(v({ path: '/', listen: 8443 }).listen, 8443); // 不同額外 listener
  assert.equal(v({ path: '/y', listen: 8443 }).listen, 8443); // 同 listener、不同 host
  assert.equal(v({ path: '/y', host: 'api' }).path, '/y'); // 同 host、不同 listener
  assert.throws(() => v({ path: '/x' }), /main/);
  assert.throws(() => v({ path: '/', listen: 8444 }), /shell/);
  assert.throws(() => v({ path: '/Y', host: 'api', listen: 8443 }), /h/);
});

test('routes by listener', () => {
  const t = buildTable({ proxy: { host: 'dev.example.com' }, services: {
    artifactShell: { path: '/', host: 'dev.example.com', port: 8444, listen: 8444, upstreamHost: '::1' },
    a: { path: '/a', port: 6001, listen: 8443 },
    b: { path: '/b', port: 6002, listen: 8443 },
    web: { path: '/web', port: 6003 },
  } });
  const m = matchRoute('/x', t, 'dev.example.com:8444', 8444);
  assert.equal(m.key, 'artifactShell'); assert.equal(m.upstream, '::1'); assert.equal(m.port, 8444); assert.equal(m.path, '/x');
  assert.equal(matchRoute('/x', t, 'dev.example.com', null).kind, 'none');
  assert.equal(matchRoute('/x', t, 'dev.example.com').kind, 'none');
  assert.equal(matchRoute('/a/1', t, 'dev.example.com:8443', 8443).key, 'a');
  assert.equal(matchRoute('/b/1', t, 'dev.example.com:8443', 8443).key, 'b');
  assert.equal(matchRoute('/a/1', t, 'dev.example.com', null).kind, 'none');
  assert.equal(matchRoute('/web/1', t, 'dev.example.com:8443', 8443).kind, 'none');
  assert.equal(matchRoute('/web/1', t, 'dev.example.com', null).key, 'web');
});

// ---------- 整合：實際啟動 devhub ----------
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const req = (port, method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const r = http.request({ host: '127.0.0.1', port, method, path: p, timeout: 5000, headers: { 'X-Devhub': '1', ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}) } }, (res) => {
    let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, body: b }));
  });
  r.on('error', reject); r.end(data);
});
const waitFor = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v; } catch { /* 重試 */ } if (Date.now() > end) throw new Error('等待逾時'); await new Promise((r) => setTimeout(r, 150)); } };
const tlsOk = (port, ca) => new Promise((resolve) => {
  const s = tls.connect({ host: '127.0.0.1', port, ca, servername: 'dev.localhost' }, () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});

test('listener lifecycle', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-listeners-'));
  const [api, hs, hp, p1, p2] = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(p1, '127.0.0.1', r));
  const cfg = path.join(dir, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.localhost', certDir: path.join(dir, 'certs') }, tls: { mode: 'local-ca' }, services: {
    one: { path: '/one', port: 6101, listen: p1, cwd: '', cmd: 'x' },
    two: { path: '/two', port: 6102, listen: p2, cwd: '', cmd: 'x' },
  } }));
  const env = { ...process.env, DEVHUB_PORT: String(api), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); blocker.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  const ca = () => fs.readFileSync(path.join(dir, 'ca', 'rootCA.pem'));
  const proxyState = async () => JSON.parse((await req(api, 'GET', '/api/state')).body).proxy;
  const byPort = (ps, p) => ps.listeners?.find((l) => l.port === p);
  const ps = await waitFor(async () => { const s = await proxyState(); return s.phase !== 'starting' && s.phase !== 'idle' && byPort(s, p2) && s; });
  assert.equal(byPort(ps, p1).state, 'in-use');
  assert.equal(byPort(ps, p1).code, 'inUse');
  assert.ok(byPort(ps, p1).holders.some((h) => h.includes(`pid ${process.pid}`)), JSON.stringify(byPort(ps, p1)));
  assert.match(byPort(ps, p1).error, new RegExp(String(p1))); // CLI 仍有說明文字
  assert.equal(byPort(ps, p2).state, 'listening');
  assert.equal(ps.https.listening, true);
  assert.equal(await tlsOk(p2, ca()), true);
  assert.equal(await tlsOk(hs, ca()), true);

  await new Promise((r) => blocker.close(r));
  const rebound = JSON.parse((await req(api, 'POST', '/api/proxy/rebind', {})).body);
  assert.equal(byPort(rebound, p1).state, 'listening');
  assert.equal(await tlsOk(p1, ca()), true);

  const del = await req(api, 'DELETE', '/api/services/two');
  assert.equal(del.status, 200, del.body);
  await waitFor(async () => !byPort(await proxyState(), p2));
  assert.equal(await tlsOk(p2, ca()), false);
  assert.equal(byPort(await proxyState(), p1).state, 'listening');
});

test('service on [::1] with same listen port: probes use upstreamHost, never devhub itself', async (t) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-upstream-')));
  const repo = path.join(dir, 'app');
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  git('init', '-b', 'main'); git('commit', '--allow-empty', '-m', 'init');
  const [api, hs, hp, p, p2] = [await freePort(), await freePort(), await freePort(), await freePort(), await freePort()];
  const cmdOn = (port) => `"${process.execPath}" -e "const s=require('net').createServer(c=>c.end()).listen(${port},'::1');process.on('SIGTERM',()=>{s.close();process.exit(0)});setInterval(()=>{},1000)"`;
  const cfg = path.join(dir, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ repos: { app: repo }, proxy: { host: 'dev.localhost', certDir: path.join(dir, 'certs') }, tls: { mode: 'local-ca' }, services: {
    shell: { path: '/', port: p, listen: p, upstreamHost: '::1', repo: 'app', cwd: '.', cmd: cmdOn(p) },
    // 只綁 [::1]、沒有 listen：健康檢查若連 127.0.0.1 會被拒，永遠不會 healthy
    api: { path: '/api', port: p2, upstreamHost: '::1', healthcheck: { tcp: true, intervalSec: 1 }, repo: 'app', cwd: '.', cmd: cmdOn(p2) },
  } }));
  const env = { ...process.env, DEVHUB_PORT: String(api), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs'), ORCA_CLI_COMMAND: path.join(dir, 'no-such-orca') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(async () => { for (const k of ['shell', 'api']) await req(api, 'POST', `/api/services/${k}/stop`, {}).catch(() => {}); child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

  const ca = () => fs.readFileSync(path.join(dir, 'ca', 'rootCA.pem'));
  const st = async () => JSON.parse((await req(api, 'GET', '/api/state')).body);
  const svc = async () => (await st()).services.find((s) => s.key === 'shell');
  await waitFor(async () => (await st()).proxy.listeners?.find((l) => l.port === p)?.state === 'listening');
  assert.equal(await tlsOk(p, ca()), true); // devhub 自己的 127.0.0.1 listener 已在
  assert.equal((await svc()).status, 'stopped');

  const r = await req(api, 'POST', '/api/services/shell/start', { worktree: repo });
  assert.equal(r.status, 200, r.body);
  assert.equal((await waitFor(async () => { const s = await svc(); return s.status === 'running' && s; })).status, 'running');

  const stop = await req(api, 'POST', '/api/services/shell/stop', {});
  assert.equal(stop.status, 200, stop.body);
  assert.equal(child.exitCode, null);
  assert.equal(await tlsOk(p, ca()), true); // 停服務不會砍到 devhub 的 listener
  assert.equal((await svc()).status, 'stopped');

  const r2 = await req(api, 'POST', '/api/services/api/start', { worktree: repo });
  assert.equal(r2.status, 200, r2.body);
  const apiSvc = async () => (await st()).services.find((s) => s.key === 'api');
  assert.equal((await waitFor(async () => { const s = await apiSvc(); return s.health === 'healthy' && s; })).status, 'running');
});
