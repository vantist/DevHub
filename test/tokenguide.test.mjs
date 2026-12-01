// token 由使用者在介面輸入：訊息、MCP 說明、skill、文件與介面標示都要把位置講清楚，且不要求 agent 索取 token。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenGuide } from '../src/server/tokenguide.mjs';
import { loadCloudflareToken, cloudflareDns } from '../src/server/certs.mjs';
import { loadDuckdnsToken, duckdnsDns, createDnsProvider } from '../src/server/dnsproviders.mjs';
import { testConnection } from '../src/server/tlspanel.mjs';
import { proxyText } from '../src/cli/cli-admin.mjs';
import { TOOLS } from '../src/cli/mcp.mjs';
import { COMMAND_DOCS } from '../src/cli/clihelp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const nf = () => { throw Object.assign(new Error('nf'), { code: 'ENOENT' }); };

test('tokenGuide：有代理網域列出 /devhub/ 與 127.0.0.1，沒有則只列 127.0.0.1；port 取自 DEVHUB_PORT', () => {
  const g = tokenGuide({ provider: 'cloudflare', host: 'dev.example.com', env: {} });
  assert.match(g, /https:\/\/dev\.example\.com\/devhub\/ 或 http:\/\/127\.0\.0\.1:4999/);
  assert.match(g, /右上角「設定」.*Let's Encrypt.*Cloudflare token 欄位/);
  assert.match(g, /agent 不索取、不經手.*請勿把 token 貼進對話/);
  assert.doesNotMatch(tokenGuide({ env: {} }), /\/devhub\//);
  assert.match(tokenGuide({ provider: 'duckdns', env: { DEVHUB_PORT: '5001' } }), /127\.0\.0\.1:5001.*DuckDNS token 欄位/);
});

test('找不到 token：錯誤訊息帶介面位置（含代理網域），仍不含 token', () => {
  const e1 = (() => { try { loadCloudflareToken({ env: {}, file: '/x/cf.env', host: 'dev.example.com', readFile: nf }); } catch (e) { return e.message; } })();
  assert.match(e1, /找不到 CLOUDFLARE_API_TOKEN.*https:\/\/dev\.example\.com\/devhub\//);
  const e2 = (() => { try { loadDuckdnsToken({ env: {}, file: '/x/d.env', host: 'a.duckdns.org', readFile: nf }); } catch (e) { return e.message; } })();
  assert.match(e2, /找不到 DUCKDNS_TOKEN.*https:\/\/a\.duckdns\.org\/devhub\/.*DuckDNS token 欄位/);
  assert.throws(() => createDnsProvider({ tls: { dnsProvider: 'cloudflare' }, host: 'dev.example.com', files: { cloudflare: '/nope/cf.env', duckdns: '/nope/d.env' }, env: {} }), /右上角「設定」/);
});

test('token 被拒絕：Cloudflare 401／403 與 DuckDNS KO 帶指引；其他錯誤不帶', async () => {
  const cf = (status) => cloudflareDns({ token: 'sekret', hint: 'HINT', fetch: async () => ({ status, json: async () => ({ success: false, errors: [{ message: 'Invalid' }] }) }) });
  await assert.rejects(cf(403).setTxt('_acme.a.example.com', 'x'), (e) => /HTTP 403.*HINT/.test(e.message) && !e.message.includes('sekret'));
  await assert.rejects(cf(500).setTxt('_acme.a.example.com', 'x'), (e) => !/HINT/.test(e.message));
  const dd = duckdnsDns({ host: 'a.duckdns.org', token: 'sekret', hint: 'HINT', fetch: async () => ({ ok: true, text: async () => 'KO' }) });
  await assert.rejects(dd.removeTxt(), (e) => /被拒絕.*HINT/.test(e.message) && !e.message.includes('sekret'));
});

test('tls test 沒有 token：檢查項目的說明指向介面', async () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-guide-')));
  const settings = { host: 'dev.example.com', mode: 'letsencrypt', dnsProvider: 'cloudflare', cfEnvFile: path.join(home, '.config/devhub/cf.env'), duckdnsEnvFile: path.join(home, '.config/devhub/d.env'), certDir: path.join(home, '.config/devhub/certs') };
  const checks = await testConnection({ settings, env: {}, home, lookup: async () => [{ address: '127.0.0.1' }] });
  const bad = checks.find((c) => c.ok === false);
  assert.match(bad.detail, /找不到 CLOUDFLARE_API_TOKEN.*https:\/\/dev\.example\.com\/devhub\/.*Cloudflare token 欄位/);
  fs.rmSync(home, { recursive: true, force: true });
});

test('MCP devhub_tls 與 devhub_server 說明：使用者在介面輸入、列出位置、不請使用者貼 token、區分管理 API token', () => {
  const tls = TOOLS.find((t) => t.name === 'devhub_tls').summary, srv = TOOLS.find((t) => t.name === 'devhub_server').summary;
  for (const re of [/only by the user in the admin UI/, /http:\/\/127\.0\.0\.1:4999/, /https:\/\/<proxy domain>\/devhub\//, /top-right Settings/, /Never ask for, handle/, /request pasting a token in chat/]) assert.match(tls, re);
  assert.match(srv, /CLI-only and unrelated to DNS provider tokens/);
});

test('CLI help：tls 說明 --token-stdin／--token-file 是使用者自己用，server token 是 CLI 專屬', () => {
  const tls = JSON.stringify(COMMAND_DOCS.tls), srv = JSON.stringify(COMMAND_DOCS.server);
  assert.match(tls, /給使用者自己在終端機使用.*agent 不要代為執行/);
  assert.match(srv, /CLI 專屬，與 DNS 供應商 token 不同/);
});

test('介面：token 欄位旁標示只在這裡輸入；入門頁、skill、docs 中英都有位置與不經 agent 的說明', () => {
  assert.match(read('src/ui/i18n/zh-TW.mjs'), /只在這裡輸入；agent 不會也不應經手，請勿貼進對話/); // 介面字串在語系檔
  assert.match(read('src/ui/index.html'), /t\('tls\.tokenNote'\)/);
  const skill = read('skills/devhub/references/proxy-and-certs.md');
  assert.match(skill, /## DNS provider tokens/);
  assert.match(skill, /127\.0\.0\.1:4999.*\n?.*token field/);
  assert.match(skill, /Do not run `tls … --token-stdin` or `--token-file`/);
  assert.match(read('skills/devhub/SKILL.md'), /Ask for a DNS provider token or run `tls … --token-stdin`/);
  for (const f of ['docs/agents.md', 'docs/https-proxy.md']) { const s = read(f); assert.match(s, /127\.0\.0\.1:4999/); assert.match(s, /agent 不(索取|會)/); }
  assert.match(read('docs/agents.md'), /## DNS 供應商 token（給 agent）/);
  assert.match(read('docs/en/agents.md'), /## DNS provider tokens \(for agents\)/);
  assert.match(read('docs/en/agents.md'), /must not run them for the user or ask the user for a token/);
  for (const f of ['scripts/pages/agents.zh.html', 'scripts/pages/agents.en.html']) assert.match(read(f), /127\.0\.0\.1:4999<\/code> or|127\.0\.0\.1:4999<\/code> 或/);
});

test('proxy status 純文字顯示 certError（含 token 指引）；JSON 的 proxy 物件保有 certError', () => {
  const certError = `找不到 DUCKDNS_TOKEN。${tokenGuide({ provider: 'duckdns', host: 'a.duckdns.org', env: {} })}`;
  const p = { enabled: true, phase: 'error', httpsPort: 443, httpPort: 80, https: { listening: false, error: null }, http: { listening: false, error: null }, cert: null, certError };
  const text = proxyText(p);
  assert.match(text, /\n憑證錯誤：找不到 DUCKDNS_TOKEN.*https:\/\/a\.duckdns\.org\/devhub\/.*DuckDNS token 欄位/);
  assert.doesNotMatch(proxyText({ ...p, certError: null }), /憑證錯誤/);
  assert.equal(JSON.parse(JSON.stringify({ ok: true, proxy: p })).proxy.certError, certError);
});
