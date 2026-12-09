// 變更事件：介面以外的操作（CLI、MCP、直接打 API、直接改設定檔）要出現在 GET /api/state 的 changes，介面據此重抓與通知。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createChanges, describeChange, sourceOf, diffConfig, CHANGES_MAX } from '../src/server/changes.mjs';
import { takeChanges, planChanges } from '../src/ui/changes.mjs';
import { main } from '../src/cli/cli.mjs';
import { callTool } from '../src/cli/mcp.mjs';
import { waitFor } from './wait.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('sourceOf：actor 決定 CLI／MCP；沒有 actor 時有分頁 id 是介面，沒有是直接打 API', () => {
  assert.equal(sourceOf('agent:claude', undefined), 'cli');
  assert.equal(sourceOf('mcp:codex', undefined), 'mcp');
  assert.equal(sourceOf('ui', 'tab1'), 'ui');
  assert.equal(sourceOf('ui', undefined), 'api');
});

test('describeChange：唯讀、探測與提問不算變更；下拉選擇算', () => {
  assert.equal(describeChange('GET', ['state']), null);
  assert.equal(describeChange('POST', ['tls', 'test'], {}), null);
  assert.equal(describeChange('POST', ['ai', 'ask'], { question: 'q' }), null);
  assert.deepEqual(describeChange('POST', ['services', 'api', 'select'], { worktree: '/w' }), { action: 'select', target: 'api' });
  assert.deepEqual(describeChange('POST', ['claims'], { services: ['a', 'b'] }), { action: 'claim', target: 'a, b' });
});

test('diffConfig：服務、組合、其他區塊的差異；只列欄位名稱不列值', () => {
  const prev = { schemaVersion: 4, services: { a: { path: '/a', env: { K: 'v' } }, gone: {} }, stacks: { S: ['a'] }, server: { autoStart: false } };
  const next = { schemaVersion: 5, services: { a: { path: '/b', env: { K: 'secret' } }, neu: {} }, stacks: { S: ['a', 'neu'] }, server: { autoStart: true } };
  const out = diffConfig(prev, next);
  assert.deepEqual(out.map((e) => `${e.action} ${e.target}`), ['service.update a', 'service.delete gone', 'service.add neu', 'stack.update S', 'config.update server']);
  assert.deepEqual(out[0].fields, ['path', 'env']);
  assert.doesNotMatch(JSON.stringify(out), /secret/);
  assert.deepEqual(diffConfig(next, next), []);
});

test('createChanges：外部改檔發事件、自己寫的（rebase）不發、寫到一半的檔案下次再比、清單有上限', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-changes-')), 'services.json');
  const write = (o) => fs.writeFileSync(file, typeof o === 'string' ? o : JSON.stringify(o));
  write({ services: {} });
  const c = createChanges({ file, boot: 'b' });
  assert.equal(c.checkFile(), false);
  write({ services: { a: { path: '/a' } } });
  assert.equal(c.checkFile(), true);
  assert.deepEqual(c.snapshot().list.map((e) => [e.seq, e.action, e.target, e.source]), [[1, 'service.add', 'a', 'file']]);
  write({ services: {} }); c.rebase();
  assert.equal(c.checkFile(), false);
  write('{ "services": ');
  assert.equal(c.checkFile(), false);
  write({ services: { b: {} } });
  assert.equal(c.checkFile(), true);
  for (let i = 0; i < CHANGES_MAX + 5; i++) c.emit({ action: 'x' });
  assert.equal(c.snapshot().list.length, CHANGES_MAX);
});

test('takeChanges：頁面剛載入不回放；之後只回新的；伺服器重啟（boot 不同）從頭算', () => {
  const ch = (boot, ...seqs) => ({ boot, list: seqs.map((seq) => ({ seq })) });
  let r = takeChanges(null, ch('1', 1, 2));
  assert.deepEqual(r.fresh, []);
  r = takeChanges(r.seen, ch('1', 1, 2, 3));
  assert.deepEqual(r.fresh.map((e) => e.seq), [3]);
  assert.deepEqual(takeChanges(r.seen, ch('1', 1, 2, 3)).fresh, []);
  assert.deepEqual(takeChanges(r.seen, ch('2', 1)).fresh.map((e) => e.seq), [1]);
  assert.deepEqual(takeChanges(r.seen, undefined), { seen: r.seen, fresh: [] }); // 舊版伺服器
});

test('planChanges：自己分頁的略過；其他分頁只重抓不通知；agent 的啟停不重複通知；API 的啟停要通知', () => {
  const e = (action, source, target = 'a', client) => ({ action, source, target, client });
  const p = planChanges([e('service.update', 'ui', 'a', 'me'), e('service.update', 'ui', 'b', 'other'), e('restart', 'cli'), e('stack.start', 'mcp'), e('stop', 'api'), e('tls.apply', 'mcp', undefined), e('repo.add', 'cli', 'r')], 'me');
  assert.equal(p.others.length, 6);
  assert.deepEqual(p.notify.map((x) => x.action), ['stop', 'tls.apply', 'repo.add']);
  assert.deepEqual([...p.panels.service], ['b']);
  assert.deepEqual([p.panels.tls, p.panels.repos, p.panels.plugins], [true, true, false]);
  assert.deepEqual([...planChanges([e('stack.delete', 'cli', 'S')], 'me').panels.stack], ['S']);
});

test('整合：CLI、MCP、直接打 API、介面、直接改檔的變更都出現在 /api/state', async (t) => {
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => ok(p)); }); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-changes-int-'));
  const config = path.join(dir, 'services.json');
  fs.writeFileSync(config, JSON.stringify({ services: { api: { kind: 'route', path: '/api', port: 1 } }, stacks: {} }));
  const env = { ...process.env, DEVHUB_URL: `http://127.0.0.1:${port}`, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: config, DEVHUB_STATE_DIR: path.join(dir, 'state'), DEVHUB_ACTOR: 'tester', ORCA_CLI_COMMAND: path.join(dir, 'no-orca') };
  const server = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => server.kill('SIGKILL'));

  const request = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { 'X-Devhub': '1', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }), ...headers } }, (res) => {
      let raw = ''; res.on('data', (c) => { raw += c; }); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(raw) }));
    });
    req.on('error', reject); req.end(data);
  });
  const state = async () => (await request('GET', '/api/state')).json;
  await waitFor(async () => { try { return !!(await state()).changes; } catch { return false; } }, { what: 'devhub 啟動' });
  let seen = takeChanges(null, (await state()).changes).seen;
  const next = async () => { const st = await state(); const r = takeChanges(seen, st.changes); seen = r.seen; return { st, fresh: r.fresh }; };
  const brief = (list) => list.map((e) => [e.action, e.target, e.source]);

  // 直接打 API：改路徑；同一次讀取就看得到新值
  assert.equal((await request('PUT', '/api/services/api', { kind: 'route', path: '/v2', port: 1 })).status, 200);
  let r = await next();
  assert.deepEqual(brief(r.fresh), [['service.update', 'api', 'api']]);
  assert.deepEqual(r.fresh[0].fields, ['path']);
  assert.equal(r.st.services[0].path, '/v2');

  // 介面（帶分頁 id）
  await request('POST', '/api/stacks', { name: 'S', members: ['api'] }, { 'X-Devhub-Client': 'tab1' });
  r = await next();
  assert.deepEqual(brief(r.fresh), [['stack.create', 'S', 'ui']]);
  assert.equal(r.fresh[0].client, 'tab1');

  // 失敗的操作沒改任何東西：沒有事件
  assert.equal((await request('DELETE', '/api/services/nope', {})).status, 404);
  assert.deepEqual((await next()).fresh, []);

  // CLI
  const sink = { write: () => true };
  assert.equal(await main(['stack', 'delete', 'S', '--yes'], { env, cwd: dir, stdin: process.stdin, stdout: sink, stderr: sink }), 0);
  assert.deepEqual(brief((await next()).fresh), [['stack.delete', 'S', 'cli']]);

  // MCP
  const out = await callTool(main, { name: 'devhub_stack', arguments: { action: 'create', name: 'M', members: ['api'] } }, { env, cwd: dir, actor: 'mcp:codex' });
  assert.ok(!out.result.isError, JSON.stringify(out));
  r = await next();
  assert.deepEqual(brief(r.fresh), [['stack.create', 'M', 'mcp']]);
  assert.equal(r.fresh[0].actor, 'mcp:codex');

  // 直接改設定檔（手動編輯、不經 API 的 CLI 指令）
  const raw = JSON.parse(fs.readFileSync(config, 'utf8'));
  raw.services.api.path = '/hand';
  fs.writeFileSync(config, JSON.stringify(raw));
  r = await next();
  assert.deepEqual(brief(r.fresh), [['service.update', 'api', 'file']]);
  assert.equal(r.st.services[0].path, '/hand');
});
