// CLI 與介面對齊的強制檢查：解析 devhub.mjs 的 API 路由，每條都必須在 docs/cli-parity.md 有一列：
// 狀態「已對齊」（CLI 指令存在，且 CLI 原始碼真的呼叫該路由）或「排除：理由」。新增 API 沒補 CLI 與對照表，這裡就失敗。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMAND_DOCS } from '../src/cli/clihelp.mjs';
import { TOOLS } from '../src/cli/mcp.mjs';
import { describeChange } from '../src/server/changes.mjs';
import { DICTS } from '../src/ui/i18n.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const norm = (r) => r.replace(/\?.*$/, '').replace(/:\w+/g, ':');

/** 取 `if (` 後面平衡括號內的條件文字。 */
function condOf(line) {
  const i = line.indexOf('if (');
  if (i < 0) return null;
  let depth = 0;
  for (let j = i + 3; j < line.length; j++) {
    if (line[j] === '(') depth++;
    else if (line[j] === ')' && --depth === 0) return line.slice(i + 4, j);
  }
  return null;
}

/** devhub.mjs 的 apiRoutes：每個含 `a === '…'` 的 if 條件解析成 `METHOD /api/a/b/c`（參數段記為 `:`）。 */
export function serverRoutes(src = read('src/server/main.mjs')) {
  const start = src.indexOf('async function apiRoutes'), end = src.indexOf("throw new HttpError(404, '找不到 API')", start);
  assert.ok(start >= 0 && end > start, '找不到 apiRoutes');
  const routes = new Set();
  for (const line of src.slice(start, end).split('\n')) {
    const cond = condOf(line);
    if (!cond || !/\ba === '/.test(cond)) continue;
    const method = /req\.method === '(\w+)'/.exec(cond)?.[1] ?? (/\bpost\b/.test(cond) ? 'POST' : null);
    assert.ok(method, `無法判斷 HTTP 方法：${line.trim()}`);
    const a = /\ba === '([\w-]+)'/.exec(cond)[1];
    const seg = (name) => {
      const lits = [...cond.matchAll(new RegExp(`\\b${name} === '([\\w-]+)'`, 'g'))].map((m) => m[1]);
      for (const m of cond.matchAll(new RegExp(`\\[([^\\]]*)\\]\\.includes\\(${name}\\)`, 'g'))) lits.push(...[...m[1].matchAll(/'([\w-]+)'/g)].map((x) => x[1]));
      if (lits.length) return [...new Set(lits)];
      if (new RegExp(`!${name}\\b`).test(cond)) return [null];
      return new RegExp(`(?<!!)\\b${name}\\b`).test(cond) ? [':'] : [null];
    };
    for (const b of seg('b')) for (const c of seg('c')) routes.add(`${method} ${['/api', a, b, c].filter(Boolean).join('/')}`);
  }
  return [...routes].sort();
}

/** docs/cli-parity.md 的表格列：{功能, api:[route], cli:[command], mcp:[{tool, action}], mcpCell, status}。 */
export function parityRows(md = read('docs/cli-parity.md')) {
  return md.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| ---') && !l.startsWith('| 功能')).map((l) => {
    const cells = l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
    assert.equal(cells.length, 6, `對照表欄位數必須是 6：${l.slice(0, 60)}`);
    return {
      name: cells[0],
      api: [...cells[2].matchAll(/`((?:GET|POST|PUT|DELETE) \/api\/[^`]*)`/g)].map((m) => norm(m[1])),
      cli: [...cells[3].matchAll(/`devhub ([^`]+)`/g)].map((m) => m[1]),
      mcp: cells[4].startsWith('排除：') ? [] : [...cells[4].matchAll(/`(devhub_\w+) ([\w-]+)`/g)].map((m) => ({ tool: m[1], action: m[2] })),
      mcpCell: cells[4],
      status: cells[5],
    };
  });
}

/** `service select <服務> --worktree …` → 驗證指令與子指令都存在於 COMMAND_DOCS。 */
function cliProblem(cmd) {
  const [name, sub] = cmd.split(/\s+/);
  const d = COMMAND_DOCS[name];
  if (!d) return `沒有這個指令：devhub ${name}`;
  if (d.subs && !(sub && !/^[<[-]/.test(sub))) return `devhub ${name} 需要子指令（${d.subs.join('、')}）：${cmd}`;
  if (d.subs && !d.subs.includes(sub)) return `devhub ${name} 沒有子指令 ${sub}`;
  return null;
}

const cliSource = () => ['src/cli/cli.mjs', 'src/cli/cli-admin.mjs', 'src/shared/serverctl.mjs'].map(read).join('\n');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PARAM = '(?:\\$\\{[^}]*\\}|[^/`\'"?]+)';
/**
 * 路由 `/api/services/:/select` 在 CLI 原始碼裡有沒有被呼叫：路徑段逐段比對（`:` 對應 `${enc(k)}` 之類的運算式）。
 * 最後一段由程式算出來（例如 start／restart／takeover 共用一行 `/${verb}`）時，改要求原始碼有那個動作的引號字串。
 */
function usedIn(src, route) {
  const segs = route.split(' ')[1].split('/');
  const re = (last) => new RegExp(`${segs.map((x, i) => (x === ':' ? PARAM : i === segs.length - 1 ? last : esc(x))).join('/')}(?![\\w/])`);
  if (re(esc(segs.at(-1))).test(src)) return true;
  const last = segs.at(-1);
  return last !== ':' && re('\\$\\{[^}]*\\}').test(src) && new RegExp(`['"\`]${esc(last)}['"\`]`).test(src);
}

test('解析器本身：抓得到已知路由（含 includes([...])、(c === a || c === b)、!b 的寫法）', () => {
  const r = serverRoutes();
  for (const want of ['GET /api/state', 'GET /api/logs/:/text', 'GET /api/logs/:', 'POST /api/services', 'PUT /api/services/:', 'POST /api/services/:/start', 'POST /api/services/:/takeover', 'POST /api/claims/:/renew', 'POST /api/claims/:/release', 'GET /api/tls', 'POST /api/machine/stop', 'POST /api/stacks/:/stop', 'POST /api/groups/:/start', 'GET /api/config', 'GET /api/proxy/logs/text']) assert.ok(r.includes(want), `沒解析到 ${want}`);
  assert.ok(r.length >= 35, `只解析到 ${r.length} 條`);
  const fake = "async function apiRoutes() {\n  if (post && a === 'x' && b && ['go', 'halt'].includes(c)) {\n  if (req.method === 'DELETE' && a === 'y' && !b) return 1;\n  throw new HttpError(404, '找不到 API')";
  assert.deepEqual(serverRoutes(fake), ['DELETE /api/y', 'POST /api/x/:/go', 'POST /api/x/:/halt']);
});

test('每條 API 路由都在 docs/cli-parity.md：已對齊（指令存在、CLI 真的呼叫）或排除並附理由', () => {
  const rows = parityRows(), src = cliSource(), problems = [];
  for (const route of serverRoutes()) {
    const hit = rows.filter((r) => r.api.includes(route));
    if (!hit.length) { problems.push(`${route}：對照表沒有這條路由。補 CLI 指令並在 docs/cli-parity.md 加一列，或列為「排除：理由」`); continue; }
    const aligned = hit.filter((r) => r.status === '已對齊');
    const excluded = hit.filter((r) => /^排除：.{6,}/.test(r.status));
    if (!aligned.length && !excluded.length) { problems.push(`${route}：狀態必須是「已對齊」或「排除：理由（至少 6 字）」：${hit.map((r) => r.status).join('；')}`); continue; }
    for (const r of aligned) {
      if (!r.cli.length) problems.push(`${route}：「${r.name}」已對齊但沒有 CLI 指令`);
      for (const c of r.cli) { const p = cliProblem(c); if (p) problems.push(`${route}：${p}`); }
    }
    if (aligned.length && !usedIn(src, route)) problems.push(`${route}：對照表說已對齊，但 CLI 原始碼（cli.mjs、cli-admin.mjs、serverctl.mjs）沒有呼叫這條路由`);
  }
  assert.deepEqual(problems, []);
});

test('每條會改東西的 API 路由都發變更事件（介面才會即時更新），事件動作有四語系文字', () => {
  const NO_CHANGE = ['POST /api/ai/ask', 'POST /api/ai/cancel', 'POST /api/pick-path', 'POST /api/tls/pick-file', 'POST /api/tls/reveal', 'POST /api/tls/test', 'POST /api/update/check']; // 提問、系統對話框、探測：不改任何畫面資料
  const problems = [];
  for (const route of serverRoutes().filter((r) => !r.startsWith('GET '))) {
    const [method, p] = route.split(' '), change = describeChange(method, p.split('/').slice(2).map((x) => (x === ':' ? 'x' : x)), {});
    if (!change !== NO_CHANGE.includes(route)) problems.push(`${route}：${change ? '列為不發事件，卻有事件' : '沒有變更事件；在 describeOp（或 describeChange）描述它，或列入 NO_CHANGE'}`);
    if (change) for (const [lang, d] of Object.entries(DICTS)) if (!d[`act.${change.action}`]) problems.push(`${lang} 缺 act.${change.action}`);
  }
  assert.deepEqual(problems, []);
});

test('對照表沒有過期的路由（列了 API 但伺服器已經沒有），且所有列的狀態詞彙合法', () => {
  const live = new Set(serverRoutes());
  const problems = [];
  for (const r of parityRows()) {
    for (const a of r.api) if (!live.has(a)) problems.push(`「${r.name}」列了不存在的路由 ${a}`);
    if (!/^(已對齊|排除：.{6,}|介面專屬：.{6,}|CLI 專屬：.{6,})$/.test(r.status)) problems.push(`「${r.name}」狀態不合法：${r.status}`);
    if (/^(介面專屬)/.test(r.status) && r.api.length) problems.push(`「${r.name}」標為介面專屬就不該有 API`);
  }
  assert.deepEqual(problems, []);
});

test('每個 CLI 指令都出現在 skill 與 docs/agents.md（依類別列出）', () => {
  const dir = 'skills/devhub/references';
  const skill = [read('skills/devhub/SKILL.md'), ...fs.readdirSync(path.join(ROOT, dir)).map((f) => read(`${dir}/${f}`))].join('\n'), agents = read('docs/agents.md');
  for (const name of Object.keys(COMMAND_DOCS)) {
    assert.match(skill, new RegExp(`devhub ${name}\\b`), `SKILL.md 沒提到 devhub ${name}`);
    assert.match(agents, new RegExp(`devhub ${name}\\b`), `docs/agents.md 沒提到 devhub ${name}`);
  }
});

/** CLI 指令字串 → `name` 或 `name sub`（指令有子指令時）。 */
const cliKey = (cmd) => { const [name, sub] = cmd.split(/\s+/); return COMMAND_DOCS[name]?.subs ? `${name} ${sub}` : name; };

test('MCP 欄：每列都是「tool action」（tool 與 action 真的存在且對應同一個 CLI 子指令）、「排除：理由」或「—」', () => {
  const problems = [];
  for (const r of parityRows()) {
    const excluded = /^排除：.{6,}/.test(r.mcpCell), none = r.mcpCell === '—';
    if (none && r.cli.length) problems.push(`「${r.name}」有 CLI 指令，MCP 欄不能是 —：補 tool action 或「排除：理由」`);
    if (!none && !excluded && !r.mcp.length) problems.push(`「${r.name}」MCP 欄必須是 \`tool action\`、「排除：理由（至少 6 字）」或 —：${r.mcpCell}`);
        const keys = r.cli.map(cliKey);
    for (const { tool, action } of r.mcp) {
      const t = TOOLS.find((x) => x.name === tool), spec = t?.actions[action];
      if (!t) { problems.push(`「${r.name}」MCP tool 不存在：${tool}`); continue; }
      if (!spec) { problems.push(`「${r.name}」${tool} 沒有 action ${action}（有：${Object.keys(t.actions).join('、')}）`); continue; }
      const want = COMMAND_DOCS[spec.cmd[0]]?.subs ? spec.cmd.slice(0, 2).join(' ') : spec.cmd[0];
      if (!keys.includes(want)) problems.push(`「${r.name}」${tool} ${action} 對應 CLI「${want}」，但這列的 CLI 指令是 ${keys.join('、') || '無'}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('MCP 的每個 tool／action 都列在對照表；每個 CLI 指令（含子指令）都在表中（mcp 指令本身除外）', () => {
  const rows = parityRows(), listed = new Set(rows.flatMap((r) => r.mcp.map((m) => `${m.tool} ${m.action}`)));
  const problems = [];
  for (const t of TOOLS) for (const a of Object.keys(t.actions)) if (!listed.has(`${t.name} ${a}`)) problems.push(`MCP ${t.name} ${a} 沒有出現在對照表的 MCP 欄`);
  const inTable = new Set(rows.flatMap((r) => r.cli.map(cliKey)));
  for (const [name, d] of Object.entries(COMMAND_DOCS)) {
    if (name === 'mcp') continue;
    for (const key of d.subs ? d.subs.map((s) => `${name} ${s}`) : [name]) if (!inTable.has(key)) problems.push(`CLI 指令 devhub ${key} 沒有出現在對照表`);
  }
  assert.deepEqual(problems, []);
});

test('MCP 設計規則：需 --yes 的操作都要求 confirm；唯讀與破壞性標註一致；沒有 token、follow、reveal', () => {
  const need = { service: ['delete'], stack: ['delete'], proxy: ['renew'], tls: ['apply'], machine: ['stop'], server: ['restart'], claim: ['release'], plugin: ['update'] };
  for (const [short, actions] of Object.entries(need)) {
    const t = TOOLS.find((x) => x.name === `devhub_${short}`);
    for (const a of actions) assert.ok(t.actions[a].params.includes('confirm') && t.actions[a].consent, `devhub_${short} ${a} 必須要求 confirm`);
  }
  for (const t of TOOLS) assert.ok(!(t.readOnly && t.destructive), `${t.name} 不能同時唯讀與破壞性`);
  const params = new Set(TOOLS.flatMap((t) => Object.values(t.actions).flatMap((a) => a.params)));
  for (const banned of ['token', 'tokenFile', 'follow', 'reveal', 'yes', 'clearToken']) assert.ok(!params.has(banned), `MCP 不該有參數 ${banned}`);
});

test('listener and domain fields：CLI 說明列出 listen、upstreamHost、domains；proxy status 純文字列出每個網域的憑證與每個 listener', async () => {
  const { proxyText } = await import('../src/cli/cli-admin.mjs');
  const notes = (n) => [...COMMAND_DOCS[n].usage, ...(COMMAND_DOCS[n].notes ?? [])].join('\n');
  for (const f of ['listen', 'upstreamHost']) assert.match(notes('service'), new RegExp(`\\b${f}\\b`), `service 說明沒有 ${f}`);
  assert.match(notes('tls'), /\bdomains\b/);
  assert.match(notes('proxy'), /certs/);
  const p = {
    enabled: true, phase: 'running', httpsPort: 443, httpPort: 80, https: { listening: true, error: null }, http: { listening: true, error: null }, cert: { daysLeft: 60 }, certError: null,
    certs: [{ host: 'dev.example.com', expiresAt: '2027-02-01T00:00:00.000Z' }, { host: 'share.example.dev', error: 'DNS token 沒有這個 zone 的權限' }],
    listeners: [{ port: '443/80', state: 'listening' }, { port: 8444, state: 'listening' }, { port: 8443, state: 'in-use', error: 'EADDRINUSE' }],
  };
  const text = proxyText(p);
  assert.match(text, /dev\.example\.com.*2027-02-01/);
  assert.match(text, /share\.example\.dev.*DNS token 沒有這個 zone 的權限/);
  assert.match(text, /443\/80.*監聽中/);
  assert.match(text, /8444.*監聽中/);
  assert.match(text, /8443.*port 被占用.*EADDRINUSE/);
  // 舊格式（沒有 certs／listeners）照舊
  assert.doesNotMatch(proxyText({ ...p, certs: undefined, listeners: undefined }), /憑證：|監聽：/);
});
