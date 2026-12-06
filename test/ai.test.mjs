// AI 建議：偵測、指令組裝（唯讀）、授權閘門、遮蔽、結果解析、工作與限流、套用流程；整合測試用假的 claude，不呼叫真正的 agent。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shimScript, onlyProbeMcp, defaultAgent, readOnlyMcp, MCP_TOOLS, MCP_ISOLATED, AI_AGENTS, CONSENT_VERSION, REQUIRED_FLAGS, AiError, aiSettingsOf, aiSettingsRaw, updateAiSettings, aiGate, detectAgents, missingFlags, versionOf, buildCommand, agentEnv, redactForAgent, buildPrompt, PROMPT_MAX, parseResult, redactText, normalizeHistory, HISTORY_TURNS, HISTORY_MAX, ANSWER_MAX, normalizeSuggestion, createAiService, SUGGESTION_SCHEMA } from '../src/server/ai.mjs';
import { applyRequest, applyBlocker, mergedValue, stableJson, diffLines, compactDiff, parseChat, historyOf, answerText, clampPos, serviceFailed, validCtx, pickAgent, enterAction, CHAT_KEEP } from '../src/ui/aisuggest.mjs';
import { describeOp } from '../src/server/audit.mjs';
import { TOOLS, buildCall } from '../src/cli/mcp.mjs';
import { aiResultText, main as cliMain } from '../src/cli/cli.mjs';
import { waitFor } from './wait.mjs';
import { writeFakeBin } from './platform-helpers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'devhub-ai-test-'));
const code = (fn, c) => assert.throws(fn, (e) => e instanceof AiError && e.code === c);
const helpOf = (id) => REQUIRED_FLAGS[id].flags.map((f) => `  ${f} <x>  something`).join('\n');

// ---------- 設定與授權 ----------
test('aiSettingsOf：預設關閉；未知 agent 與舊版授權視為無效', () => {
  assert.deepEqual(aiSettingsOf({}), { enabled: false, agent: null, consents: {} });
  const s = aiSettingsOf({ server: { ai: { enabled: true, agent: 'nope', consents: { claude: { version: CONSENT_VERSION, at: 't' }, codex: { version: CONSENT_VERSION - 1, at: 't' }, evil: { version: CONSENT_VERSION, at: 't' } } } } });
  assert.deepEqual(s, { enabled: true, agent: null, consents: { claude: { version: CONSENT_VERSION, at: 't' } } });
});

test('updateAiSettings：啟用或切換到未授權的 agent 必須帶 consent；撤銷使用中的 agent 會關閉', () => {
  const off = aiSettingsOf({}), now = () => 'T';
  code(() => updateAiSettings(off, { enabled: true }, { fallback: 'claude' }), 'aiNeedConsent');
  const on = updateAiSettings(off, { enabled: true, consent: true }, { fallback: 'claude', now });
  assert.deepEqual(on, { enabled: true, agent: null, consents: { claude: { version: CONSENT_VERSION, at: 'T' } } });
  code(() => updateAiSettings(on, { agent: 'codex' }, { fallback: 'claude' }), 'aiNeedConsent');
  const sw = updateAiSettings(on, { agent: 'codex', consent: true }, { fallback: 'claude', now });
  assert.equal(sw.agent, 'codex'); assert.ok(sw.consents.codex && sw.consents.claude);
  const rv = updateAiSettings(sw, { revoke: true }, { fallback: 'claude' });
  assert.equal(rv.enabled, false); assert.equal(rv.consents.codex, undefined); assert.ok(rv.consents.claude);
  const other = updateAiSettings(sw, { revoke: true, agent: 'claude' }, { fallback: 'claude' });
  assert.equal(other.enabled, true, '撤銷沒在用的 agent 不關閉');
  code(() => updateAiSettings(on, { agent: 'gpt' }), 'aiUnknownAgent');
  code(() => updateAiSettings(on, { enabled: 'yes' }), 'aiBadRequest');
  code(() => updateAiSettings(on, null), 'aiBadRequest');
  assert.deepEqual(updateAiSettings(on, { enabled: false }).enabled, false, '關閉不需授權');
  assert.deepEqual(aiSettingsRaw(sw), { enabled: true, agent: 'codex', consents: sw.consents });
});

test('aiGate：未啟用、未授權、未知 agent 一律拒絕（API 端的第二道防線）', () => {
  const c = { claude: { version: CONSENT_VERSION, at: 't' } };
  code(() => aiGate({ enabled: false, agent: 'claude', consents: c }), 'aiDisabled');
  code(() => aiGate({ enabled: true, agent: null, consents: c }, 'codex', 'claude'), 'aiNotConsented');
  code(() => aiGate({ enabled: true, agent: null, consents: c }, 'x'), 'aiUnknownAgent');
  assert.equal(aiGate({ enabled: true, agent: null, consents: c }, undefined, 'claude'), 'claude');
  assert.equal(new AiError(403, 'm', 'aiDisabled').status, 403);
});

// ---------- 偵測 ----------
test('detectAgents：找不到 CLI、版本、缺少參數（太舊）、快取依路徑＋修改時間', async () => {
  const home = tmpDir(), bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const claude = writeFakeBin(path.join(bin, 'claude'), '#!/bin/sh\n'), codex = writeFakeBin(path.join(bin, 'codex'), '#!/bin/sh\n');
  writeFakeBin(path.join(bin, 'agy'), '#!/bin/sh\n');
  const calls = [];
  const exec = async ({ cmd, args }) => {
    calls.push([path.basename(cmd).replace(/\.cmd$/, ''), args.join(' ')]);
    if (args[1] === 'mcp') return { code: 0, stdout: 'NAME  TYPE  STATUS  COMMAND/URL\ncodebase-memory  stdio  enabled  /x\n', stderr: '' }; // 舊版：--gemini_dir 沒作用，仍列出使用者的 MCP
    if (args[0] === '--version') return { stdout: cmd.includes('claude') ? '2.1.0 (Claude Code)\n' : cmd.includes('agy') ? '1.5.24\n' : 'codex-cli 0.40.1\n', stderr: '' };
    return { stdout: cmd.includes('claude') ? helpOf('claude') : cmd.includes('agy') ? helpOf('antigravity') : '  --sandbox <m>\n  --output-schema <f>\n', stderr: '' };
  };
  const cache = new Map(), env = { PATH: bin };
  const r = await detectAgents({ env, home, system: false, exec, cache });
  assert.deepEqual(r.map((a) => [a.id, a.installed, a.version, a.supported, a.mcpIsolation]), [['claude', true, '2.1.0', true, true], ['codex', true, '0.40.1', false, true], ['antigravity', true, '1.5.24', false, false]]);
  assert.deepEqual(r[1].missing, ['--output-last-message', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--disable', '--config']);
  assert.deepEqual(r[2].missing, [], 'Antigravity 參數齊全仍不支援：探測看到使用者的 MCP，無法隔離');
  assert.ok(calls.some(([c, a]) => c === 'agy' && /^--gemini_dir=.+ mcp list$/.test(a)), 'Antigravity 實測 --gemini_dir 隔離');
  assert.ok(calls.some(([c, a]) => c === 'codex' && a === 'exec --help'), 'codex 讀 exec 的 --help');
  const n = calls.length;
  await detectAgents({ env, home, system: false, exec, cache });
  assert.equal(calls.length, n, '同一份 CLI 不重查');
  const t = new Date(Date.now() + 5000); fs.utimesSync(claude, t, t);
  await detectAgents({ env, home, system: false, exec, cache });
  assert.equal(calls.length, n + 2, 'CLI 更新（修改時間改變）後重查');
  assert.deepEqual(MCP_ISOLATED, { claude: true, codex: true, antigravity: 'probe' });
  const empty = await detectAgents({ env, home, system: false, exec: async () => ({ stdout: '', stderr: '' }), cache: new Map() });
  assert.equal(empty[0].supported, false, '讀不到 --help 視為不支援');
  void codex;
  fs.rmSync(home, { recursive: true, force: true });
});

test('detectAgents：Antigravity 的 --gemini_dir 只看得到暫存設定時可用，探測目錄用完即刪', async () => {
  const home = tmpDir(), bin = path.join(home, 'bin'), tmp = tmpDir();
  fs.mkdirSync(bin);
  writeFakeBin(path.join(bin, 'agy'), '#!/bin/sh\n');
  let seen = null;
  const exec = async ({ cmd, args }) => {
    if (!cmd.includes('agy')) return { stdout: '', stderr: '' };
    if (args[1] === 'mcp') {
      const dir = args[0].slice('--gemini_dir='.length);
      seen = { dir, cfg: JSON.parse(fs.readFileSync(path.join(dir, 'config', 'mcp_config.json'), 'utf8')) };
      return { code: 0, stdout: `NAME  TYPE  STATUS  COMMAND/URL\n${Object.keys(seen.cfg.mcpServers).map((n) => `${n}  stdio  enabled  /x`).join('\n')}\n`, stderr: '' };
    }
    return { stdout: args[0] === '--version' ? '1.5.24\n' : helpOf('antigravity'), stderr: '' };
  };
  const agy = (await detectAgents({ env: { PATH: bin }, home, system: false, exec, cache: new Map(), tmp })).find((a) => a.id === 'antigravity');
  assert.deepEqual([agy.supported, agy.mcpIsolation], [true, true]);
  assert.deepEqual(Object.keys(seen.cfg.mcpServers), ['devhub-isolation-probe']);
  assert.ok(seen.dir.startsWith(tmp) && !fs.existsSync(seen.dir), '探測目錄在 tmp 底下且已刪除');
  const failed = async (o) => (o.args[1] === 'mcp' ? { code: 2, stdout: '', stderr: 'flags provided but not defined: -gemini_dir' } : exec(o));
  const old = (await detectAgents({ env: { PATH: bin }, home, system: false, exec: failed, cache: new Map(), tmp })).find((a) => a.id === 'antigravity');
  assert.deepEqual([old.supported, old.mcpIsolation], [false, false], '不認得 --gemini_dir 的版本照舊拒絕');
  assert.equal(onlyProbeMcp('NAME TYPE\ndevhub-isolation-probe stdio enabled x\nother stdio enabled y'), false, '多一個 MCP 就不算隔離');
  assert.equal(onlyProbeMcp('No MCP servers configured.'), false);
  fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true });
});

test('defaultAgent：啟動 devhub 的 agent 優先，但偵測為無法隔離 MCP 的不當預設', () => {
  const agents = [{ id: 'claude', installed: true, supported: false }, { id: 'codex', installed: true, supported: true }, { id: 'antigravity', installed: true, supported: false, mcpIsolation: false }];
  assert.equal(defaultAgent('claude', agents), 'claude');
  assert.equal(defaultAgent('antigravity', agents), 'codex');
  assert.equal(defaultAgent(null, agents), 'codex');
  assert.equal(defaultAgent('antigravity', [{ id: 'claude', installed: false, supported: false }, { id: 'antigravity', installed: false, supported: false, mcpIsolation: false }]), 'claude');
  assert.equal(defaultAgent('antigravity', [{ id: 'claude', installed: true, supported: true }, { id: 'antigravity', installed: true, supported: true, mcpIsolation: true }]), 'antigravity', '可隔離時照常當預設');
});

test('missingFlags／versionOf：整字比對，--tools 不會被 --toolsX 誤判', () => {
  assert.deepEqual(missingFlags('claude', helpOf('claude')), []);
  assert.ok(missingFlags('claude', helpOf('claude').replace(/--tools /, '--toolsX ')).includes('--tools'));
  assert.equal(versionOf('agy version 1.5.23'), '1.5.23');
  assert.equal(versionOf('nothing'), null);
});

// ---------- 指令組裝 ----------
test('buildCommand：唯讀、不可執行工具，MCP 只有 devhub 唯讀 MCP；Antigravity 用暫存 --gemini_dir', () => {
  const mcp = readOnlyMcp({ DEVHUB_PORT: '5899', DEVHUB_CONFIG: '/c/services.json', DEVHUB_TOKEN_FILE: '/c/t', DEVHUB_OTHER: 'x' }, '/root');
  assert.deepEqual(mcp, { command: process.execPath, args: [path.join('/root', 'src', 'cli', 'bin.mjs'), 'mcp', '--read-only'], env: { DEVHUB_URL: 'http://127.0.0.1:5899', DEVHUB_CONFIG: '/c/services.json', DEVHUB_TOKEN_FILE: '/c/t' } });
  assert.equal(readOnlyMcp({}, '/root').env.DEVHUB_URL, 'http://127.0.0.1:4999');
  const o = { cli: '/x/cli', prompt: 'Q', schemaFile: '/t/s.json', outFile: '/t/o.json', mcp };
  const c = buildCommand('claude', o);
  assert.equal(c.stdin, 'Q');
  const val = (args, f) => args[args.indexOf(f) + 1];
  assert.equal(val(c.args, '--permission-mode'), 'dontAsk');
  assert.equal(val(c.args, '--tools'), 'Read,Grep,Glob');
  for (const t of ['Bash', 'Edit', 'Write', 'WebFetch']) assert.ok(val(c.args, '--disallowedTools').split(',').includes(t), t);
  assert.ok(c.args.includes('--strict-mcp-config') && c.args.includes('--print'));
  assert.deepEqual(JSON.parse(val(c.args, '--mcp-config')), { mcpServers: { devhub: { type: 'stdio', ...mcp } } }, 'claude 只掛 devhub 唯讀 MCP');
  const allowed = val(c.args, '--allowedTools').split(',');
  assert.deepEqual(allowed.filter((t) => t.startsWith('mcp__')), MCP_TOOLS.map((t) => `mcp__devhub__${t}`), 'allowedTools 只多了唯讀 MCP 的 tool');
  assert.ok(!MCP_TOOLS.includes('devhub_ops') && !MCP_TOOLS.includes('devhub_ai') && !MCP_TOOLS.includes('devhub_config'));
  assert.ok(!c.args.includes('Q'), 'claude 的提問不在命令列');
  assert.doesNotThrow(() => JSON.parse(val(c.args, '--json-schema')));
  const x = buildCommand('codex', o);
  assert.equal(val(x.args, '--sandbox'), 'read-only');
  assert.deepEqual([x.args[0], val(x.args, '--output-schema'), val(x.args, '--output-last-message'), x.args.at(-1), x.stdin], ['exec', '/t/s.json', '/t/o.json', '-', 'Q']);
  assert.ok(x.args.includes('--ignore-user-config'), 'codex 不讀 config.toml（使用者的 MCP 與 plugin 設定）');
  const disabled = x.args.flatMap((a, i) => (a === '--disable' ? [x.args[i + 1]] : []));
  assert.deepEqual(disabled, ['plugins', 'apps'], 'codex 停用 plugin（含 devhub 完整版 MCP）與 apps');
  const cfgs = x.args.flatMap((a, i) => (a === '-c' ? [x.args[i + 1]] : []));
  assert.equal(cfgs.length, 1);
  assert.equal(cfgs[0], `mcp_servers.devhub={"command" = ${JSON.stringify(process.execPath)}, "args" = [${JSON.stringify(mcp.args[0])}, "mcp", "--read-only"], "env" = {"DEVHUB_URL" = "http://127.0.0.1:5899", "DEVHUB_CONFIG" = "/c/services.json", "DEVHUB_TOKEN_FILE" = "/c/t"}, "default_tools_approval_mode" = "approve"}`);
  code(() => buildCommand('antigravity', o), 'aiNoMcpIsolation');
  const g = buildCommand('antigravity', { ...o, configDir: '/t/agy' });
  assert.deepEqual([g.args[0], val(g.args, '--mode'), val(g.args, '--json-schema'), g.args.at(-1), g.stdin, g.configDir], ['--gemini_dir=/t/agy', 'plan', '/t/s.json', 'Q', null, '/t/agy']);
  assert.ok(g.args.includes('--sandbox') && g.args.includes('--print'));
  assert.deepEqual(JSON.parse(val(g.args, '--settings')), { permissions: { allow: [...MCP_TOOLS.map((t) => `mcp(devhub/${t})`), `read_file(${path.join('/t/agy', 'antigravity-cli', 'mcp')})`] } }, '只允許唯讀 devhub 的 tool 與讀 agy 自己的 MCP 說明');
  assert.deepEqual(g.mcpServers, { devhub: mcp }, 'Antigravity 的設定目錄只放唯讀 devhub');
  code(() => buildCommand('nope', o), 'aiUnknownAgent');
});

test('agentEnv：拿掉呼叫端 agent 與 devhub 的 session 變數，保留登入位置', () => {
  const e = agentEnv({ PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CODEX_SANDBOX: 'x', ORCA_X: '1', DEVHUB_TOKEN_FILE: 'f', CLAUDE_CONFIG_DIR: '/c', CODEX_HOME: '/h', HOME: '/home' });
  assert.deepEqual(Object.keys(e).sort(), ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HOME', 'PATH']);
  assert.ok(e.PATH.startsWith(path.dirname(process.execPath)));
});

test('shimScript：npm 的 .cmd 包裝改用 node 直接執行腳本（避免 cmd.exe 轉義 JSON 參數）', () => {
  const dir = tmpDir(), js = path.join(dir, 'node_modules', 'x', 'cli.js');
  fs.mkdirSync(path.dirname(js), { recursive: true }); fs.writeFileSync(js, '');
  const shim = path.join(dir, 'claude.cmd');
  assert.equal(shimScript(shim, () => '@IF EXIST "%dp0%\\node.exe" (\r\n  "%_prog%"  "%dp0%\\node_modules\\x\\cli.js" %*\r\n)'), path.join(dir, 'node_modules', 'x', 'cli.js').replace(/\//g, path.sep));
  assert.equal(shimScript(shim, () => `@"node" "${js}" %*`), js);
  assert.equal(shimScript(shim, () => '@echo off\r\nclaude.exe %*'), null);
  assert.equal(shimScript(shim, () => { throw new Error('ENOENT'); }), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- 遮蔽與提問 ----------
test('redactForAgent：env／environment／build.args 的值完全不送，其餘秘密欄位與網址帳密遮蔽', () => {
  const r = redactForAgent({ cmd: 'npm start', port: 3000, env: { NODE_ENV: 'development', API_TOKEN: 's3cr3t' }, environment: { PG: 'pw' }, build: { context: '.', args: { NPM_TOKEN: 'abc' } }, healthcheck: { http: '/h' }, apiKey: 'k', url: 'https://u:p@h.example/x' });
  const s = JSON.stringify(r);
  for (const v of ['development', 's3cr3t', 'pw', 'abc', '"k"', 'u:p@']) assert.ok(!s.includes(v), `不應送出 ${v}`);
  assert.deepEqual(r.env, { NODE_ENV: '<redacted>', API_TOKEN: '<redacted>' });
  assert.deepEqual([r.cmd, r.port, r.build.context, r.healthcheck.http], ['npm start', 3000, '.', '/h']);
  assert.equal(redactForAgent(null), null);
});

test('buildPrompt：含規則、語言、問題；設定過長時截斷但保留問題', () => {
  const p = buildPrompt({ question: 'How to add?', context: { a: 1 }, lang: 'en' });
  assert.match(p, /read-only/); assert.match(p, /"en"/); assert.match(p, /How to add\?$/);
  const big = buildPrompt({ question: 'Q?', context: { x: 'y'.repeat(PROMPT_MAX * 2) } });
  assert.ok(big.length <= PROMPT_MAX); assert.match(big, /…\(truncated\)/); assert.match(big, /Q\?$/);
});

// ---------- 結果解析 ----------
test('redactText：網址帳密與名稱像秘密的 NAME=值、"name": "值" 遮蔽，其他不動', () => {
  assert.equal(redactText('DB_PASSWORD=hunter2 PORT=5000'), 'DB_PASSWORD=*** PORT=5000');
  assert.equal(redactText('{"apiKey": "abc", "port": 1}'), '{"apiKey": "***", "port": 1}');
  assert.equal(redactText('API_TOKEN: xyz'), 'API_TOKEN: ***');
  assert.equal(redactText('postgres://app:pw@db/x'), 'postgres://app:***@db/x');
  assert.equal(redactText('改用 6106 port'), '改用 6106 port');
});

test('normalizeHistory：型別驗證、只留最後幾輪、截斷、合計上限從最舊的丟、遮蔽秘密', () => {
  assert.deepEqual(normalizeHistory(undefined), []);
  code(() => normalizeHistory('x'), 'aiBadRequest');
  code(() => normalizeHistory([{ question: 1 }]), 'aiBadRequest');
  code(() => normalizeHistory([{ question: 'q', answer: {} }]), 'aiBadRequest');
  const many = Array.from({ length: 10 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
  const h = normalizeHistory(many);
  assert.equal(h.length, HISTORY_TURNS); assert.equal(h.at(-1).question, 'q9');
  assert.equal(normalizeHistory([{ question: 'q', answer: 'x'.repeat(ANSWER_MAX + 50) }])[0].answer.length, ANSWER_MAX);
  const big = normalizeHistory(Array.from({ length: 6 }, (_, i) => ({ question: `q${i}`, answer: 'y'.repeat(1900) })));
  assert.ok(big.reduce((n, x) => n + x.question.length + x.answer.length, 0) <= HISTORY_MAX);
  assert.equal(big.at(-1).question, 'q5', '丟最舊的');
  assert.deepEqual(normalizeHistory([{ question: 'set TOKEN=abc', answer: 'use postgres://u:p@h' }]), [{ question: 'set TOKEN=***', answer: 'use postgres://u:***@h' }]);
  assert.deepEqual(normalizeHistory([{ question: '  ' }]), [], '空問題略過');
});

test('buildPrompt：有前幾輪時附在問題前，舊到新；超過上限仍保留對話與問題', () => {
  const p = buildPrompt({ question: 'and then?', context: { big: 'z'.repeat(PROMPT_MAX) }, history: [{ question: 'first q', answer: 'first a' }] });
  assert.ok(p.length <= PROMPT_MAX);
  assert.match(p, /Earlier conversation[\s\S]*\[1\] User: first q\n\[1\] Assistant: first a[\s\S]*User question:\nand then\?$/);
  assert.ok(!buildPrompt({ question: 'q', context: {} }).includes('Earlier conversation'));
});

test('parseResult：三種輸出格式、未登入、失敗、無法解析', () => {
  const S = { summary: 's', steps: [], changes: [] };
  assert.deepEqual(parseResult('claude', { code: 0, stdout: JSON.stringify({ type: 'result', is_error: false, structured_output: S }), stderr: '' }), S);
  assert.deepEqual(parseResult('claude', { code: 0, stdout: JSON.stringify({ is_error: false, result: `text ${JSON.stringify(S)}` }), stderr: '' }), S);
  assert.throws(() => parseResult('claude', { code: 1, stdout: JSON.stringify({ is_error: true, result: 'Not logged in · Please run /login' }), stderr: '' }), (e) => e.code === 'aiNotLoggedIn' && e.status === 401);
  assert.deepEqual(parseResult('codex', { code: 0, stdout: 'log', stderr: '', outText: JSON.stringify(S) }), S);
  assert.throws(() => parseResult('codex', { code: 1, stdout: '', stderr: 'boom', outText: null }), (e) => e.code === 'aiFailed' && /boom/.test(e.message));
  assert.throws(() => parseResult('codex', { code: 0, stdout: '', stderr: '', outText: 'nope' }), (e) => e.code === 'aiBadOutput');
  assert.deepEqual(parseResult('antigravity', { code: 0, stdout: JSON.stringify({ status: 'SUCCESS', structured_output: S }), stderr: '' }), S);
  assert.throws(() => parseResult('antigravity', { code: 1, stdout: '', stderr: 'Error: authentication required' }), (e) => e.code === 'aiNotLoggedIn');
  assert.throws(() => parseResult('claude', { code: null, stdout: '', stderr: '', error: '找不到指令：claude' }), (e) => e.code === 'aiFailed');
});

test('normalizeSuggestion：只接受 service／stack 的 add／update，拿掉遮蔽佔位值，不合法的列入 rejected', () => {
  const cfg = { services: { api: { port: 1 } }, stacks: { all: ['api'] } };
  const r = normalizeSuggestion({
    summary: 'ok', steps: ['a', 3],
    changes: [
      { target: 'service', action: 'add', key: 'web', json: JSON.stringify({ cmd: 'npm run dev', port: 3000, env: { A: '<redacted>', B: 'x' } }), reason: 'r' },
      { target: 'service', action: 'update', key: 'api', json: '{"port":2,"env":{"T":"***"}}', reason: '' },
      { target: 'stack', action: 'update', key: 'all', json: '{"members":["api","web"]}', reason: '' },
      { target: 'service', action: 'delete', key: 'api', json: '{}', reason: '' },
      { target: 'service', action: 'update', key: 'ghost', json: '{"port":1}', reason: '' },
      { target: 'service', action: 'add', key: 'api', json: '{"port":1}', reason: '' },
      { target: 'service', action: 'add', key: '1bad', json: '{"port":1}', reason: '' },
      { target: 'service', action: 'add', key: 'x', json: 'not json', reason: '' },
      { target: 'service', action: 'add', key: 'y', json: '{"env":{"A":"<redacted>"}}', reason: '' },
      { target: 'stack', action: 'add', key: 'new', json: '{"members":[]}', reason: '' },
    ],
  }, cfg);
  assert.deepEqual(r.steps, ['a']);
  assert.deepEqual(r.changes.map((c) => [c.target, c.action, c.key]), [['service', 'add', 'web'], ['service', 'update', 'api'], ['stack', 'update', 'all']]);
  assert.deepEqual(r.changes[0].value.env, { B: 'x' });
  assert.deepEqual(r.changes[1].value, { port: 2 }, '只有佔位值的 env 整個拿掉');
  assert.deepEqual(r.rejected.map((x) => x.key), ['api', 'ghost', 'api', '1bad', 'x', 'y', 'new']);
  assert.throws(() => normalizeSuggestion(null), (e) => e.code === 'aiBadOutput');
});

test('domain add suggestion：只接受 domain 的 add、網域驗證與 R3 相同、網域排在服務前；upstreamHost 驗證與 R2 相同；提示列出新欄位', () => {
  const cfg = { services: { api: { port: 1 } }, stacks: {}, proxy: { host: 'dev.example.com', domains: ['old.example.dev'] } };
  const shell = { host: 'share.example.dev', path: '/', port: 8443, upstreamHost: '::1' };
  const r = normalizeSuggestion({
    summary: 's', steps: [],
    changes: [
      { target: 'service', action: 'add', key: 'artifactShell', json: JSON.stringify(shell), reason: '' },
      { target: 'domain', action: 'add', key: 'Share.Example.dev', json: '{}', reason: 'r' },
      { target: 'domain', action: 'add', key: 'old.example.dev', json: '{}', reason: '' },
      { target: 'domain', action: 'update', key: 'x.example.dev', json: '{}', reason: '' },
      { target: 'domain', action: 'delete', key: 'old.example.dev', json: '{}', reason: '' },
      { target: 'domain', action: 'add', key: '10.0.0.5', json: '{}', reason: '' },
      { target: 'domain', action: 'add', key: 'dev.example.com', json: '{}', reason: '' },
      { target: 'service', action: 'update', key: 'api', json: '{"upstreamHost":"example.com"}', reason: '' },
    ],
  }, cfg);
  assert.deepEqual(r.changes.map((c) => [c.target, c.action, c.key]), [['domain', 'add', 'share.example.dev'], ['service', 'add', 'artifactShell']], '網域先於服務');
  assert.deepEqual(r.changes[1].value, shell);
  const why = Object.fromEntries(r.rejected.map((x) => [`${x.action} ${x.key}`, x.reason]));
  assert.equal(why['add old.example.dev'], '網域已存在');
  assert.equal(why['update x.example.dev'], '只接受 domain 的 add');
  assert.equal(why['delete old.example.dev'], '只接受 domain 的 add');
  assert.match(why['add 10.0.0.5'], /10\.0\.0\.5.*不是有效的網域名稱/);
  assert.match(why['add dev.example.com'], /就是 proxy\.host/);
  assert.match(why['update api'], /upstreamHost 只能是 127\.0\.0\.1、::1、localhost/);
  assert.equal(r.rejected.length, 6);
  // 沒有 proxy 設定時照樣可新增網域
  assert.deepEqual(normalizeSuggestion({ changes: [{ target: 'domain', action: 'add', key: 'share.example.dev', json: '{}' }] }, {}).changes.map((c) => c.key), ['share.example.dev']);
  assert.ok(SUGGESTION_SCHEMA.properties.changes.items.properties.target.enum.includes('domain'));
  const p = buildPrompt({ question: 'q', context: {} });
  for (const s of ['listen', 'upstreamHost', 'proxy.domains', 'host', '"domain"']) assert.ok(p.includes(s), s);
});

// ---------- 工作與限流 ----------
const S_OK = { summary: 'do it', steps: ['one'], changes: [] };
const fakeDetect = (o = {}) => async () => AI_AGENTS.map((id) => ({ id, cli: `/bin/${id}`, installed: true, version: '1.0.0', supported: true, missing: [], ...(o[id] ?? {}) }));
const claudeOut = (r = S_OK) => ({ code: 0, stdout: JSON.stringify({ is_error: false, structured_output: r }), stderr: '', timedOut: false, aborted: false });
const done = async (svc) => waitFor(() => (svc.status()?.state === 'done' ? svc.status() : null), { what: 'AI 工作結束' });
const askArgs = (o = {}) => ({ agent: 'claude', question: 'how?', context: { kind: 'general' }, cfg: { services: {}, stacks: {} }, ...o });

test('createAiService：Antigravity 執行時設定目錄只有唯讀 devhub MCP，結束後刪除', async () => {
  let seen = null;
  const mcp = { command: '/n', args: ['bin.mjs', 'mcp', '--read-only'], env: { DEVHUB_URL: 'http://127.0.0.1:1' } };
  const svc = createAiService({ detect: fakeDetect(), mcp, tmp: tmpDir(), run: async (spec) => {
    const dir = spec.args[0].slice('--gemini_dir='.length);
    seen = { dir, cfg: JSON.parse(fs.readFileSync(path.join(dir, 'config', 'mcp_config.json'), 'utf8')), extra: 'configDir' in spec || 'mcpServers' in spec };
    return { code: 0, stdout: JSON.stringify({ status: 'SUCCESS', structured_output: S_OK }), stderr: '' };
  } });
  await svc.ask(askArgs({ agent: 'antigravity' }));
  assert.equal((await done(svc)).ok, true);
  assert.deepEqual(seen.cfg, { mcpServers: { devhub: mcp } });
  assert.equal(seen.extra, false, 'run 只收到指令本身');
  assert.ok(!fs.existsSync(seen.dir), '暫存設定目錄已刪除');
});

test('createAiService：成功、一次一個、未安裝／不支援、問題長度', async () => {
  const seen = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const svc = createAiService({ detect: fakeDetect({ codex: { installed: false, cli: null }, antigravity: { supported: false, missing: ['--mode'] } }), run: async (spec) => { seen.push({ ...spec, empty: fs.readdirSync(spec.cwd).length === 0 }); await gate; return claudeOut(); }, tmp: tmpDir() });
  const j = await svc.ask(askArgs());
  assert.equal(j.state, 'running');
  await assert.rejects(svc.ask(askArgs()), (e) => e.code === 'aiBusy' && e.status === 409);
  release();
  const d = await done(svc);
  assert.deepEqual([d.ok, d.result.summary, d.agent], [true, 'do it', 'claude']);
  assert.ok(seen[0].empty, '沒有相關專案時工作目錄是空的暫存目錄');
  assert.ok(!fs.existsSync(seen[0].cwd), '結束後暫存目錄已刪除');
  await assert.rejects(svc.ask(askArgs({ agent: 'codex' })), (e) => e.code === 'aiNotInstalled');
  await assert.rejects(svc.ask(askArgs({ agent: 'antigravity' })), (e) => e.code === 'aiUnsupported' && /--mode/.test(e.message));
  const iso = createAiService({ detect: fakeDetect({ antigravity: { supported: false, mcpIsolation: false } }), run: async () => assert.fail('不可執行'), tmp: tmpDir() });
  await assert.rejects(iso.ask(askArgs({ agent: 'antigravity' })), (e) => e.code === 'aiNoMcpIsolation' && e.status === 424 && /MCP/.test(e.message));
  await assert.rejects(svc.ask(askArgs({ question: '  ' })), (e) => e.code === 'aiNoQuestion');
  await assert.rejects(svc.ask(askArgs({ question: 'x'.repeat(2001) })), (e) => e.code === 'aiQuestionTooLong');
  await assert.rejects(svc.ask(askArgs({ history: 'nope' })), (e) => e.code === 'aiBadRequest', 'history 格式錯誤在啟動 agent 前拒絕');
  const j2 = await svc.ask(askArgs({ history: [{ question: 'earlier', answer: 'PASSWORD=abc' }] }));
  assert.equal(j2.turns, 1);
  await done(svc);
  assert.match(seen.at(-1).stdin, /\[1\] User: earlier\n\[1\] Assistant: PASSWORD=\*\*\*/, '前幾輪帶入且遮蔽');
});

test('createAiService：偵測 CLI 期間的第二個提問也回 aiBusy（不會同時啟動兩支）', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  let runs = 0;
  const svc = createAiService({ detect: async () => { await gate; return fakeDetect()(); }, run: async () => { runs++; return claudeOut(); }, tmp: tmpDir() });
  const first = svc.ask(askArgs());
  await assert.rejects(svc.ask(askArgs()), (e) => e.code === 'aiBusy');
  release(); await first; await done(svc);
  assert.equal(runs, 1);
});

test('createAiService：相關專案目錄當工作目錄；限流；取消；逾時；失敗結果', async () => {
  const proj = tmpDir(); let t = 1_000_000;
  let mode = 'ok';
  const run = (spec) => new Promise((resolve) => {
    if (mode === 'ok') return resolve({ ...claudeOut(), cwd: spec.cwd });
    if (mode === 'timeout') return resolve({ code: null, stdout: '', stderr: '', timedOut: true, aborted: false });
    if (mode === 'fail') return resolve({ code: 1, stdout: '', stderr: 'boom', timedOut: false, aborted: false });
    spec.signal.addEventListener('abort', () => resolve({ code: null, stdout: '', stderr: '', timedOut: false, aborted: true }));
  });
  const cwds = [];
  const svc = createAiService({ detect: fakeDetect(), run: async (s) => { cwds.push(s.cwd); return run(s); }, now: () => t, rate: { windowMs: 60_000, max: 2 }, tmp: tmpDir() });
  await svc.ask(askArgs({ cwd: proj })); await done(svc);
  assert.equal(cwds[0], proj);
  mode = 'hang';
  await svc.ask(askArgs());
  assert.equal(svc.cancel(), true);
  const c = await done(svc);
  assert.deepEqual([c.ok, c.cancelled, c.code], [false, true, 'aiCancelled']);
  assert.equal(svc.cancel(), false, '沒有進行中的不能取消');
  await assert.rejects(svc.ask(askArgs()), (e) => e.code === 'aiRateLimited' && e.status === 429 && e.params.retryAfterSec > 0);
  t += 61_000; mode = 'timeout';
  await svc.ask(askArgs()); const to = await done(svc);
  assert.equal(to.code, 'aiTimeout');
  mode = 'fail';
  await svc.ask(askArgs()); const f = await done(svc);
  assert.deepEqual([f.ok, f.code], [false, 'aiFailed']); assert.match(f.error, /boom/);
});

// ---------- 套用流程（介面的純邏輯） ----------
test('aisuggest：合併後的設定與對應的既有 API（服務 PUT 為整份；env 逐變數合併）', () => {
  const cur = { cmd: 'a', port: 1, env: { A: '1', B: '2' } };
  const upd = { target: 'service', action: 'update', key: 'api', value: { port: 2, env: { B: '3' } } };
  assert.deepEqual(mergedValue(upd, cur), { cmd: 'a', port: 2, env: { A: '1', B: '3' } });
  assert.deepEqual(applyRequest(upd, cur), { method: 'PUT', url: '/api/services/api', body: { cmd: 'a', port: 2, env: { A: '1', B: '3' } } });
  assert.deepEqual(applyRequest({ target: 'service', action: 'add', key: 'web', value: { port: 3 } }, null), { method: 'POST', url: '/api/services', body: { key: 'web', port: 3 } });
  assert.deepEqual(applyRequest({ target: 'stack', action: 'add', key: 'a b', value: { members: ['x'] } }, null), { method: 'POST', url: '/api/stacks', body: { name: 'a b', members: ['x'] } });
  assert.deepEqual(applyRequest({ target: 'stack', action: 'update', key: 'a b', value: { members: ['x'] } }, { members: [] }).url, '/api/stacks/a%20b');
});

test('apply order：網域先套用；網域那一步失敗（未套用）時服務不能寫入；網域走 tls apply 並保留其他設定', () => {
  const changes = [
    { target: 'domain', action: 'add', key: 'share.example.dev', value: {} },
    { target: 'service', action: 'add', key: 'artifactShell', value: { host: 'share.example.dev', path: '/', port: 8443, upstreamHost: '::1' } },
    { target: 'stack', action: 'add', key: 'all', value: { members: ['artifactShell'] } },
  ];
  assert.equal(applyBlocker(changes, {}, 0), null, '網域本身不受限');
  assert.equal(applyBlocker(changes, {}, 1), 'share.example.dev', '網域失敗或還沒套用：服務不能寫入');
  assert.equal(applyBlocker(changes, {}, 2), 'share.example.dev');
  assert.equal(applyBlocker(changes, { 0: 'applied' }, 1), null);
  assert.equal(applyBlocker(changes, { 0: 'skipped' }, 1), null, '使用者略過網域：服務照舊可寫（不隔離）');
  assert.equal(applyBlocker([changes[1]], {}, 0), null);
  const tls = { host: 'dev.example.com', domains: ['old.example.dev'], mode: 'letsencrypt', dnsProvider: 'cloudflare', certDir: '~/certs' };
  assert.deepEqual(applyRequest(changes[0], tls), { method: 'POST', url: '/api/tls/apply', body: { settings: { ...tls, domains: ['old.example.dev', 'share.example.dev'] } } });
  assert.deepEqual(tls.domains, ['old.example.dev'], '不改呼叫端的設定');
  assert.deepEqual(mergedValue(changes[0], null), { domain: 'share.example.dev' });
});

test('aisuggest：差異預覽（鍵排序、只留變動附近）', () => {
  assert.equal(stableJson({ b: 1, a: { d: 1, c: 2 } }), '{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}');
  assert.equal(stableJson(null), '');
  const d = diffLines('a\nb\nc', 'a\nB\nc\nd');
  assert.deepEqual(d.map((l) => l.op + l.text), [' a', '-b', '+B', ' c', '+d']);
  const many = Array.from({ length: 20 }, (_, i) => `l${i}`);
  const c = compactDiff(diffLines(many.join('\n'), [...many.slice(0, 19), 'X'].join('\n')), 1);
  assert.equal(c[0], null); assert.deepEqual(c.slice(1).map((l) => l.op + l.text), [' l18', '-l19', '+X']);
  assert.deepEqual(diffLines('', 'x').map((l) => l.op), ['+']);
});

test('aisuggest 對話：讀回 localStorage 時丟掉格式不符的輪次、只留最後 CHAT_KEEP 輪；context 驗證', () => {
  assert.deepEqual(parseChat(null), { turns: [], ctx: null });
  assert.deepEqual(parseChat('{bad'), { turns: [], ctx: null });
  assert.deepEqual(parseChat('{"turns": 1}'), { turns: [], ctx: null });
  const many = Array.from({ length: CHAT_KEEP + 5 }, (_, i) => ({ id: `t${i}`, q: `q${i}`, state: 'done', ok: true }));
  const r = parseChat(JSON.stringify({ turns: [{ q: 'no id' }, { id: 'x', q: 'bad ctx', ctx: { kind: 'service' } }, ...many], ctx: { kind: 'stack', key: 'all' } }));
  assert.equal(r.turns.length, CHAT_KEEP); assert.equal(r.turns.at(-1).q, `q${CHAT_KEEP + 4}`);
  assert.deepEqual(r.turns[0].decided, {}, '補上 decided');
  assert.deepEqual(r.ctx, { kind: 'stack', key: 'all' });
  assert.equal(parseChat(JSON.stringify({ turns: [], ctx: { kind: 'evil' } })).ctx, null);
  assert.deepEqual([validCtx({ kind: 'general' }), validCtx({ kind: 'service', key: '' }), validCtx(null)], [true, false, false]);
});

test('aisuggest 對話：下一輪帶入的前幾輪只取成功的、含建議與使用者是否套用', () => {
  const ok = (q, extra = {}) => ({ id: q, q, state: 'done', ok: true, result: { summary: `S-${q}`, steps: [], changes: [{ target: 'service', action: 'update', key: 'api', value: { port: 1 } }], rejected: [] }, decided: {}, ...extra });
  const turns = [ok('a', { decided: { 0: 'applied' } }), { id: 'f', q: 'failed', state: 'done', ok: false }, { id: 'r', q: 'running', state: 'running' }, ok('b'), ok('c')];
  const h = historyOf(turns, 2);
  assert.deepEqual(h.map((x) => x.question), ['b', 'c'], '最多 max 輪，略過失敗與進行中');
  assert.match(answerText(turns[0]), /^S-a\nProposed changes:\nupdate service api \{"port":1\} \(applied by user\)$/);
  assert.equal(answerText({ q: 'x' }), '');
});

test('aisuggest 面板：拖曳位置夾在視窗內；失敗的服務判斷', () => {
  assert.deepEqual(clampPos(-50, 9999, 400, 600, 1200, 800), { x: 8, y: 192 });
  assert.deepEqual(clampPos(100, 100, 400, 600, 300, 500), { x: 8, y: 8 }, '視窗比面板小時貼左上');
  const s = { key: 'api', configured: true, status: 'running' };
  assert.equal(serviceFailed(s), false);
  assert.equal(serviceFailed({ ...s, health: 'unhealthy' }), true);
  assert.equal(serviceFailed({ ...s, status: 'occupied' }), true);
  assert.equal(serviceFailed({ ...s, status: 'stopped' }, { all: { state: 'failed', steps: [{ key: 'api', status: 'failed' }] } }), true, '最近啟動失敗');
  assert.equal(serviceFailed({ ...s, status: 'stopped' }, { all: { state: 'running', steps: [{ key: 'api', status: 'failed' }] } }), false, '工作還在跑');
  assert.equal(serviceFailed({ ...s, configured: false, health: 'unhealthy' }), false, '未設定的不算');
});

test('aisuggest agent：記住的不可用就改選可用的（Claude Code 優先，其次 Codex）；都不可用回傳 null', () => {
  const ag = (claude, codex, antigravity = false) => [{ id: 'claude', supported: claude }, { id: 'codex', supported: codex }, { id: 'antigravity', supported: antigravity }];
  assert.equal(pickAgent(ag(true, true), 'antigravity'), 'claude', '無法隔離 MCP 的改選 Claude Code');
  assert.equal(pickAgent(ag(false, true), 'antigravity'), 'codex', 'Claude Code 不可用改選 Codex');
  assert.equal(pickAgent(ag(true, true), 'codex'), 'codex', '可用的照用');
  assert.equal(pickAgent(ag(false, true), 'claude'), 'codex', '未安裝或版本不支援也改選');
  assert.equal(pickAgent(ag(true, true), null), 'claude', '沒有記住的選擇');
  assert.equal(pickAgent(ag(false, false, true), 'claude'), 'antigravity', '不在偏好清單的可用 agent 也能選');
  assert.equal(pickAgent(ag(false, false), 'antigravity'), null, '都不可用');
  assert.equal(pickAgent(undefined, 'claude'), null);
});

// ---------- CLI／MCP／稽核 ----------
test('MCP 與 CLI 一致：devhub_ai 的 enable／ask 需 confirm，status 不需要；稽核不記問題內容', () => {
  const tool = TOOLS.find((x) => x.name === 'devhub_ai');
  assert.ok(tool);
  assert.deepEqual(Object.keys(tool.actions), ['status', 'enable', 'disable', 'revoke', 'ask']);
  assert.ok(tool.actions.enable.consent && tool.actions.ask.consent && !tool.actions.status.consent);
  assert.match(tool.summary, /^AI suggestions/);
  const op = describeOp('POST', ['ai', 'ask'], { question: 'my secret question', agent: 'claude', context: { kind: 'service', key: 'api' } });
  assert.deepEqual(JSON.parse(JSON.stringify(op)), { action: 'ai.ask', target: 'api', params: { agent: 'claude', kind: 'service' } });
  const op2 = describeOp('POST', ['ai', 'ask'], { question: 'q', history: [{ question: 'my secret earlier', answer: 'a' }] });
  assert.equal(op2.params.turns, 1, '只記輪數'); assert.ok(!JSON.stringify(op2).includes('secret'));
  assert.ok(!JSON.stringify(op).includes('secret'));
  assert.equal(describeOp('POST', ['ai', 'settings'], { enabled: true, consent: true }).action, 'ai.settings');
  const text = aiResultText({ ok: true, result: { summary: 'S', steps: ['x'], changes: [{ target: 'service', action: 'add', key: 'web', value: { port: 1 }, reason: 'r' }], rejected: [] } });
  assert.match(text, /尚未寫入/); assert.match(text, /devhub service add/);
  assert.match(aiResultText({ ok: false, error: 'E' }), /✘ E/);
  const h = [{ question: 'q1', answer: 'a1' }];
  const c = buildCall('devhub_ai', { action: 'ask', question: 'q2', history: h, confirm: true });
  assert.ok(c.argv.includes('--history=-')); assert.deepEqual(JSON.parse(c.stdin), h, 'MCP 的 history 經 stdin 給 CLI');
  assert.ok(!buildCall('devhub_ai', { action: 'ask', question: 'q2', confirm: true }).argv.some((x) => x.startsWith('--history')));
  assert.throws(() => buildCall('devhub_ai', { action: 'ask', question: 'q2', history: [{ answer: 'no question' }], confirm: true }), /history/);
});

// ---------- 整合：真實 devhub.mjs＋假的 claude ----------
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const raw = (port, method, p, body) => new Promise((resolve, reject) => {
  const data = body === undefined ? '' : JSON.stringify(body);
  const r = http.request({ hostname: '127.0.0.1', port, path: p, method, headers: { host: `127.0.0.1:${port}`, 'X-Devhub': '1', 'X-Devhub-Actor': 'agent:test', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) } }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* 非 JSON */ } resolve({ status: res.statusCode, json }); }); });
  r.on('error', reject); r.end(data);
});

test('整合：未啟用／未授權／未確認一律 403／400；同意後提問，送出的內容不含 env 值，agent 以唯讀參數執行；套用走既有 API', async (t) => {
  const home = tmpDir(), bin = path.join(home, 'bin'), log = path.join(home, 'claude.log');
  fs.mkdirSync(bin);
  const src = path.join(home, '.claude/plugins/cache/devhub/devhub/9.9.9'); fs.mkdirSync(src, { recursive: true });
  const flags = REQUIRED_FLAGS.claude.flags.join('\n');
  writeFakeBin(path.join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('fs'), a = process.argv.slice(2);
if (a[0] === '--version') { console.log('9.9.9 (Claude Code)'); process.exit(0); }
if (a[0] === '--help') { console.log(${JSON.stringify(flags)}); process.exit(0); }
let input = ''; process.stdin.on('data', (d) => { input += d; }); process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args: a, input, cwd: process.cwd(), claudecode: process.env.CLAUDECODE ?? null }));
  console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: { summary: 'Add web', steps: ['apply'], changes: [{ target: 'service', action: 'update', key: 'api', json: JSON.stringify({ port: 5002 }), reason: 'port' }] } }));
});
`);
  const port = await freePort();
  const cfg = path.join(home, 'services.json');
  fs.writeFileSync(cfg, JSON.stringify({ proxy: { host: 'dev.example.com', domains: ['zz-extra.example.org'] }, services: { api: { cwd: '.', cmd: 'node x.js', port: 5001, path: '/api', env: { DB_PASSWORD: 'hunter2-value', PLAIN: 'plain-value' } } } }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, DEVHUB_PORT: String(port), DEVHUB_PROXY: 'off', DEVHUB_CONFIG: cfg, DEVHUB_STATE_DIR: path.join(home, 'state'), DEVHUB_SOURCE_ROOT: src, DEVHUB_NO_UPDATE_CHECK: '1', ORCA_CLI_COMMAND: 'false', CLAUDECODE: '1' };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  const pk = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  env[pk] = `${bin}${path.delimiter}${env[pk] ?? ''}`;
  const child = spawn(process.execPath, [path.join(ROOT, 'devhub.mjs')], { env, stdio: 'ignore' });
  t.after(() => { child.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); });
  await waitFor(() => raw(port, 'GET', '/api/server'), { what: 'devhub 啟動' });

  const st = (await raw(port, 'GET', '/api/ai')).json;
  assert.deepEqual([st.enabled, st.source, st.agent, st.requireToken], [false, 'claude', 'claude', false]);
  assert.deepEqual(st.agents.find((a) => a.id === 'claude'), { id: 'claude', cli: st.agents[0].cli, installed: true, version: '9.9.9', supported: true, missing: [], mcpIsolation: true, consented: false, consentedAt: null });
  const q = { question: 'How do I add web?', context: { kind: 'service', key: 'api' }, confirm: true };
  assert.equal((await raw(port, 'POST', '/api/ai/ask', q)).json.code, 'aiDisabled');
  assert.equal((await raw(port, 'POST', '/api/ai/settings', { enabled: true })).json.code, 'aiNeedConsent');
  assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).server?.ai, undefined, '未同意不寫入');
  const on = (await raw(port, 'POST', '/api/ai/settings', { enabled: true, consent: true })).json;
  assert.deepEqual([on.enabled, on.agents[0].consented], [true, true]);
  assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).server.ai.consents.claude.version, CONSENT_VERSION, '授權存在設定檔');
  assert.equal((await raw(port, 'POST', '/api/ai/ask', { ...q, agent: 'codex' })).json.code, 'aiNotConsented');
  assert.equal((await raw(port, 'POST', '/api/ai/ask', { ...q, confirm: false })).json.code, 'aiNeedConfirm');
  assert.equal((await raw(port, 'POST', '/api/ai/ask', { ...q, context: { kind: 'general', path: home } })).json.code, 'aiBadPath', '工作目錄只能是已知的 worktree');
  assert.ok(!fs.existsSync(log), '被拒的請求沒有呼叫 agent');

  const started = await raw(port, 'POST', '/api/ai/ask', q);
  assert.equal(started.status, 202);
  const job = await waitFor(async () => { const j = (await raw(port, 'GET', '/api/ai')).json.job; return j?.state === 'done' ? j : null; }, { what: 'AI 建議完成' });
  assert.equal(job.ok, true, job.error);
  assert.deepEqual(job.result.changes, [{ target: 'service', action: 'update', key: 'api', value: { port: 5002 }, reason: 'port' }]);
  const call = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.ok(!call.input.includes('hunter2-value') && !call.input.includes('plain-value'), 'env 值不送');
  assert.match(call.input, /DB_PASSWORD/); assert.match(call.input, /How do I add web\?/);
  assert.match(call.input, /zz-extra\.example\.org/, 'AI 看得到既有的額外網域');
  assert.equal(call.args[call.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(call.claudecode, null, '不帶呼叫端 agent 的 session 變數');
  // 掛給 agent 的唯讀 MCP 連回同一個伺服器：只列唯讀 tool，讀得到設定、寫入被拒
  const mcp = JSON.parse(call.args[call.args.indexOf('--mcp-config') + 1]).mcpServers.devhub;
  assert.deepEqual([mcp.args.slice(1), mcp.env.DEVHUB_URL, mcp.env.DEVHUB_CONFIG], [['mcp', '--read-only'], `http://127.0.0.1:${port}`, cfg]);
  const rpc = [{ id: 1, method: 'tools/list' }, { id: 2, method: 'tools/call', params: { name: 'devhub_service', arguments: { action: 'list' } } }, { id: 3, method: 'tools/call', params: { name: 'devhub_ops', arguments: { action: 'stop', services: ['api'] } } }];
  const mp = spawn(mcp.command, mcp.args, { env: { ...process.env, ...mcp.env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let mout = '';
  mp.stdout.on('data', (d) => { mout += d; if (mout.trim().split('\n').length >= rpc.length) mp.stdin.end(); }); // stdin 關閉會中止進行中的呼叫：收齊回應才關
  mp.stdin.write(rpc.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n');
  await new Promise((r) => mp.on('close', r));
  const res = Object.fromEntries(mout.trim().split('\n').map((l) => JSON.parse(l)).map((m) => [m.id, m]));
  assert.ok(res[1].result.tools.every((x) => x.annotations.readOnlyHint) && !res[1].result.tools.some((x) => x.name === 'devhub_ops'));
  assert.equal(res[2].result.isError, false, res[2].result.content[0].text);
  assert.match(res[2].result.content[0].text, /"api"/);
  assert.match(res[3].error.message, /唯讀模式不提供 devhub_ops/);
  assert.equal(JSON.parse(fs.readFileSync(cfg, 'utf8')).services.api.port, 5001, 'AI 不直接寫設定');

  // 套用：介面以既有 API 寫入（這裡直接用介面會送出的請求）
  const cur = (await raw(port, 'GET', '/api/state?reveal=1')).json.services.find((x) => x.key === 'api').conf; // 介面同樣用未遮蔽的設定合併
  const req = applyRequest(job.result.changes[0], cur);
  const put = await raw(port, req.method, req.url, req.body);
  assert.equal(put.status, 200, JSON.stringify(put.json));
  const saved = JSON.parse(fs.readFileSync(cfg, 'utf8')).services.api;
  assert.deepEqual([saved.port, saved.env.DB_PASSWORD], [5002, 'hunter2-value'], '套用保留原本的 env');

  const audit = await waitFor(async () => (await raw(port, 'GET', '/api/audit')).json.entries.find((e) => e.action === 'ai.ask' && e.result), { what: '稽核紀錄' });
  assert.ok(!JSON.stringify(audit).includes('How do I add web'), '稽核不記問題內容');
  // 對話模式：帶前幾輪追問；格式錯誤回 400；服務焦點附上目前狀態
  assert.equal((await raw(port, 'POST', '/api/ai/ask', { ...q, history: [{ question: 1 }] })).json.code, 'aiBadRequest');
  const again = await raw(port, 'POST', '/api/ai/ask', { ...q, question: 'and the port?', history: [{ question: 'How do I add web?', answer: 'Add web; DB_PASSWORD=hunter2-value' }] });
  assert.equal(again.status, 202, JSON.stringify(again.json));
  await waitFor(async () => { const j = (await raw(port, 'GET', '/api/ai')).json.job; return j?.id === again.json.job.id && j.state === 'done' ? j : null; }, { what: '追問完成' });
  const call2 = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.match(call2.input, /Earlier conversation/); assert.match(call2.input, /and the port\?/);
  assert.ok(!call2.input.includes('hunter2-value'), '前幾輪的秘密遮蔽');
  assert.match(call2.input, /"observed"/, '服務焦點附上目前狀態');
  assert.deepEqual((await raw(port, 'GET', '/api/ai')).json.history, { turns: 6, max: 8000 });
  // CLI：--history 檔案；格式錯誤是用法錯誤
  const hf = path.join(home, 'history.json');
  fs.writeFileSync(hf, JSON.stringify([{ question: 'cli earlier question', answer: 'cli earlier answer' }]));
  const sink = () => { const o = { buf: '', write(x) { o.buf += x; return true; } }; return o; };
  const out = sink();
  const rc = await cliMain(['ai', 'ask', '--json', '--yes', `--history=${hf}`, '--service=api', '--', 'cli follow-up'], { env: { ...env, DEVHUB_URL: `http://127.0.0.1:${port}` }, cwd: home, stdout: out, stderr: sink() });
  assert.equal(rc, 0, out.buf);
  assert.match(JSON.parse(fs.readFileSync(log, 'utf8')).input, /\[1\] User: cli earlier question[\s\S]*cli follow-up/);
  fs.writeFileSync(hf, '{"question": "not an array"}');
  assert.notEqual(await cliMain(['ai', 'ask', '--json', '--yes', `--history=${hf}`, '--', 'x'], { env: { ...env, DEVHUB_URL: `http://127.0.0.1:${port}` }, cwd: home, stdout: sink(), stderr: sink() }), 0);

  const off = (await raw(port, 'POST', '/api/ai/settings', { revoke: true })).json;
  assert.deepEqual([off.enabled, off.agents[0].consented], [false, false]);
  assert.equal((await raw(port, 'POST', '/api/ai/ask', q)).json.code, 'aiDisabled', '撤銷後 API 拒絕');
});

test('enterAction：Enter 送出、Shift+Enter 換行、選字中與空白不送', () => {
  const k = (o = {}) => ({ key: 'Enter', ...o });
  assert.equal(enterAction(k(), '問題'), 'send');
  assert.equal(enterAction(k({ metaKey: true }), '問題'), 'send'); // 原本的 ⌘／Ctrl+Enter 仍可送出
  assert.equal(enterAction(k({ shiftKey: true }), '問題'), null);
  assert.equal(enterAction(k({ altKey: true }), '問題'), null);
  assert.equal(enterAction(k({ isComposing: true }), '問題'), null);
  assert.equal(enterAction(k({ keyCode: 229 }), '問題'), null);
  assert.equal(enterAction(k(), ''), 'block');
  assert.equal(enterAction(k(), '  \n '), 'block');
  assert.equal(enterAction(k(), '問題', true), 'block');
  assert.equal(enterAction(k(), null), 'block');
  assert.equal(enterAction({ key: 'a' }, '問題'), null);
});
