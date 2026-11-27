// 整合測試：實際啟動 devhub（替代 port、暫存設定），local-ca 模式下以根 CA 驗證 HTTPS，並確認 API 不洩漏私鑰。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const get = (url, opts = {}) => new Promise((resolve, reject) => (url.startsWith('https') ? https : http).get(url, { timeout: 5000, ...opts }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, body: b })); }).on('error', reject));
const waitFor = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v; } catch { /* 重試 */ } if (Date.now() > end) throw new Error('等待逾時'); await new Promise((r) => setTimeout(r, 150)); } };

test('local-ca：啟動後自動建立根 CA、簽發憑證、HTTPS 可用；API 只含路徑與指紋', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-e2e-'));
  const [api, hs, hp] = [await freePort(), await freePort(), await freePort()];
  const cfg = path.join(dir, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.localhost', certDir: path.join(dir, 'certs').replace(os.homedir(), '~') }, tls: { mode: 'local-ca' }, services: {} }));
  const env = { ...process.env, DEVHUB_PORT: String(api), DEVHUB_HTTPS_PORT: String(hs), DEVHUB_HTTP_PORT: String(hp), DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_CA_DIR: path.join(dir, 'ca'), DEVHUB_CERT_ROOT: path.join(dir, 'certs') };
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

  const apiGet = (p) => get(`http://127.0.0.1:${api}${p}`, { headers: { 'X-Devhub': '1' } });
  const ca = await waitFor(async () => { const r = await apiGet('/api/ca'); const j = JSON.parse(r.body); return j.exists && j; });
  assert.equal(ca.mode, 'local-ca');
  assert.equal(ca.file, path.join(dir, 'ca', 'rootCA.pem'));
  assert.match(ca.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.ok(ca.guide.guides.length === 3);

  const rootPem = fs.readFileSync(ca.file, 'utf8');
  const res = await waitFor(() => get(`https://127.0.0.1:${hs}/devhub/`, { ca: rootPem, servername: 'dev.localhost', headers: { host: 'dev.localhost' } }));
  assert.equal(res.status, 200);
  await assert.rejects(get(`https://127.0.0.1:${hs}/devhub/`, { servername: 'dev.localhost', headers: { host: 'dev.localhost' } }), /self-signed|unable to/i);

  // 私鑰不得出現在任何 API 回應
  const keyPem = fs.readFileSync(path.join(dir, 'ca', 'rootCA-key.pem'), 'utf8').split('\n')[1];
  for (const p of ['/api/ca', '/api/tls', '/api/state']) assert.ok(!(await apiGet(p)).body.includes(keyPem), `${p} 洩漏私鑰`);
  assert.ok(!(await apiGet('/api/tls')).body.includes('PRIVATE KEY'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'ca', 'rootCA-key.pem')).mode & 0o777, 0o600);
});
