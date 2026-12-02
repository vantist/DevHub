import test from 'node:test';
import assert from 'node:assert/strict';
import { agentName, placeLabel, serviceUrl, canOpen } from '../src/ui/svcinfo.mjs';

test('agentName：CLI 辨識與 MCP client 名稱換成產品名；舊版的 agent、未知名稱回傳 null', () => {
  assert.equal(agentName('agent:claude-code'), 'Claude Code');
  assert.equal(agentName('agent:codex'), 'Codex');
  assert.equal(agentName('agent:antigravity'), 'Antigravity');
  assert.equal(agentName('mcp:claude-code'), 'Claude Code (MCP)');
  assert.equal(agentName('agent'), null);
  assert.equal(agentName('agent:tester'), null);
  assert.equal(agentName('ui'), null);
  assert.equal(agentName(undefined), null);
});

test('placeLabel：已知 worktree 顯示分支（跨 repo 查），否則顯示最後一層目錄', () => {
  const wts = { a: [{ path: '/r/a', branch: 'main' }], b: [{ path: '/r/b-feat', branch: 'feature/x' }] };
  assert.equal(placeLabel('/r/b-feat', wts), 'feature/x');
  assert.equal(placeLabel('/r/b-feat/src/deep', wts), 'feature/x'); // 子目錄也認得
  assert.equal(placeLabel('/r/b-feature', wts), 'b-feature'); // 只是前綴相同不算
  assert.equal(placeLabel('/tmp/other/', wts), 'other');
  assert.equal(placeLabel('C:\\src\\wt', wts), 'wt');
  assert.equal(placeLabel(undefined, wts), '');
});

test('serviceUrl：proxy 網址優先（HTTPS ＞ HTTP），proxy 沒監聽或沒有路徑才用 localhost', () => {
  const px = { enabled: true, host: 'dev.example.test', https: { listening: true }, http: { listening: true }, httpsPort: 443, httpPort: 80 };
  assert.equal(serviceUrl({ path: '/app', port: 3000 }, px), 'https://dev.example.test/app');
  assert.equal(serviceUrl({ path: '/app', port: 3000 }, { ...px, httpsPort: 8443 }), 'https://dev.example.test:8443/app');
  assert.equal(serviceUrl({ path: '/app', port: 3000 }, { ...px, https: { listening: false }, httpPort: 8080 }), 'http://dev.example.test:8080/app');
  assert.equal(serviceUrl({ path: '/app', port: 3000 }, { ...px, https: {}, http: {} }), 'http://localhost:3000/');
  assert.equal(serviceUrl({ path: '/app', port: 3000 }, { ...px, enabled: false }), 'http://localhost:3000/');
  assert.equal(serviceUrl({ port: 3000 }, px), 'http://localhost:3000/');
  assert.equal(serviceUrl({}, px), '');
});

test('canOpen：只有有程序在監聽的狀態', () => {
  for (const st of ['running', 'starting', 'occupied', 'partial']) assert.equal(canOpen({ status: st }), true);
  for (const st of ['stopped', 'stopping', 'building']) assert.equal(canOpen({ status: st }), false);
});
