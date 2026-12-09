// 給 agent 的引導：skill 觸發詞與規則、MCP server instructions 與 tool 描述、SessionStart 提示的各情境。
// 這些文字是 agent 挑中 devhub 的唯一依據，文字被改掉時這裡要失敗。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMessage, instructionsOf, toolList } from '../src/cli/mcp.mjs';
import { sessionHint, projectHint } from '../scripts/session-hint.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const skill = read('skills/devhub/SKILL.md');
const description = /^description: (.+)$/m.exec(skill)[1];
const refs = (f) => read(`skills/devhub/references/${f}`);

test('skill description：涵蓋 agent 自己動手起伺服器的情境（各分支一個觸發詞）', () => {
  for (const t of ['npm run dev', 'dotnet run', 'manage.py runserver', 'run the app', 'test in the browser', 'localhost:<port>', 'restart the backend', 'server logs', 'port already in use', 'EADDRINUSE', 'instead of starting one yourself']) {
    assert.ok(description.includes(t), `description 缺少觸發詞：${t}`);
  }
  assert.ok(description.length < 700, `description 會常駐 context，保持精簡（${description.length}）`);
  assert.match(description, /^Use whenever a local server must run/, '開頭字就是觸發條件');
});

test('skill：port 衝突、Log、測試網址、多服務、未執行的規則都寫明', () => {
  assert.match(skill, /EADDRINUSE.*`devhub status` first/s); assert.match(skill, /worktreeMissing: true/);
  assert.match(skill, /Kill nothing and pick no other port/);
  assert.match(skill, /never tail a log file or run the server in another terminal/);
  assert.match(skill, /`url` is where to test.*https:\/\/.*CORS and cookies/s);
  assert.match(skill, /devhub stack restart <stack> --here/);
  assert.match(skill, /when you need a server, ask the user whether to start devhub/);
  assert.match(skill, /`--takeover` on `start`, `stop`, `restart` \| kills the outside process/);
  assert.match(skill, /agents-hint/); assert.match(skill, /AGENTS\.md or CLAUDE\.md \| edits a file/);
  assert.match(refs('troubleshooting.md'), /do not kill the holder and do not pick another port/);
  assert.doesNotMatch(refs('troubleshooting.md'), /use it only when you know the holder is stale/, '舊的「知道是殘留就可以 takeover」說法已移除');
  assert.match(refs('onboarding.md'), /only after the user said yes and named the file/);
});

test('skill：主檔精簡，每個 references 檔都有指標（漸進式揭露）', () => {
  assert.ok(skill.split('\n').length <= 110, `SKILL.md ${skill.split('\n').length} 行`);
  for (const f of fs.readdirSync(path.join(ROOT, 'skills/devhub/references'))) assert.ok(skill.includes(`references/${f}`), `SKILL.md 沒有指向 references/${f}`);
});

test('MCP initialize：回傳 instructions（何時用 devhub），唯讀版本只講觀察', async () => {
  const init = (readOnly) => handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'codex' } } }, {}, { readOnly, version: '1' });
  const full = (await init(false)).result.instructions;
  for (const k of ['instead of starting a server yourself', 'npm run dev', 'dotnet run', 'EADDRINUSE', 'devhub_ops restart', 'here:true', 'devhub_observe status', 'devhub_observe logs', 'url', 'devhub_project or devhub_stack', 'Never kill the process holding a port or pick another port']) assert.ok(full.includes(k), `instructions 缺少：${k}`);
  assert.ok(full.length < 1500, `instructions 保持精簡（${full.length}）`);
  const ro = (await init(true)).result.instructions;
  assert.equal(ro, instructionsOf(true)); assert.doesNotMatch(ro, /devhub_ops/); assert.match(ro, /devhub_observe status/);
});

test('MCP tool 描述：第一句說明用途是取代自己啟動 dev server；status 說明 url', () => {
  const by = (n) => toolList().find((t) => t.name === n).description;
  assert.match(by('devhub_ops'), /^Replaces starting a dev server yourself \(npm run dev, dotnet run…\)/);
  assert.match(by('devhub_observe'), /test url/); assert.match(by('devhub_observe'), /port already in use/);
  assert.match(by('devhub_observe'), /- status: .*url \(open this in the browser: the HTTPS proxy address/);
});

const hookDeps = (o = {}) => ({ managementPort: () => 4999, serverPaths: () => ({ file: 'f', runtime: 'r', config: 'c', log: 'server.log' }), inspect: async () => o.st, updateHint: () => null, readVersion: () => '1', readAutoStart: () => !!o.auto });

test('SessionStart：未執行（已安裝）→ 告知 devhub 存在、需要伺服器時先問使用者，不自行啟動、不換 port', async () => {
  const out = await sessionHint({ load: async () => hookDeps({ st: { running: false } }), spawnFn: () => { throw new Error('不該啟動'); } });
  assert.match(out, /^devhub is installed but not running\. It manages this machine's local dev servers: when you need to run or test a server, ask the user whether to start devhub/);
  assert.match(out, /Do not start devhub or your own dev server on your own, and do not pick another port/);
});

test('SessionStart：執行中（通用）→ 叫 agent 用 skill 取代 npm run dev／dotnet run；其他狀態不變', async () => {
  const run = await sessionHint({ load: async () => hookDeps({ st: { running: true } }), hubState: async () => null });
  assert.match(run, /^devhub is running\. Use the devhub skill \(not your own npm run dev \/ dotnet run\) to run, test and read logs of local dev servers\./);
  assert.match(await sessionHint({ load: async () => hookDeps({ st: { unknown: true } }) }), /do not start or restart it yourself/);
  assert.match(await sessionHint({ load: async () => hookDeps({ st: { occupied: true } }) }), /non-devhub process/);
});

test('SessionStart：專案已登錄 → 列服務、用 restart --here，port 衝突先 status、Log 用 devhub logs', () => {
  const state = { worktrees: { demo: [{ path: '/w/feat', branch: 'feat' }] }, services: [{ key: 'api', repo: 'demo', port: 5411, runningWorktree: '/w/feat' }] };
  const t = projectHint(state, '/w/feat', { findWorktree: (wts, cwd) => ({ repo: 'demo', path: cwd }), suggest: () => ({ candidates: [] }) });
  assert.match(t, /api :5411 running in feat \(this worktree\)/); assert.match(t, /do not start your own server or pick another port/);
  assert.match(t, /Port in use: devhub status first/); assert.match(t, /devhub logs <service>/);
});

test('hook 的兩個設定檔（Claude Code、Antigravity）都指向同一支腳本', () => {
  assert.match(read('hooks/hooks.json'), /session-hint\.mjs/); assert.match(read('hooks.json'), /session-hint\.mjs --agy/);
});
