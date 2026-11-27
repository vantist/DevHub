// devhub MCP server（stdio）：每個 tool 組出 CLI 參數後直接呼叫 cli.mjs 的 main（--json），行為、exit code 與 claim 規則因此和 CLI 完全一致。
// 協定只實作 tools（initialize、ping、tools/list、tools/call），逐行 JSON-RPC；零依賴，plugin 不必 npm install。
// 用官方 @modelcontextprotocol/sdk 的 client 驗證（test/mcp.test.mjs，devDependency）。
import readline from 'node:readline';
import { readVersion, ROOT } from './serverctl.mjs';

const LATEST = '2025-06-18';
const SUPPORTED = [LATEST, '2025-03-26', '2024-11-05'];
/** 單次 tool 呼叫的總上限（毫秒）：CLI 內部另有各自的等待逾時，這裡是最後防線。 */
export const CALL_LIMIT_MS = 40 * 60_000;

const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const SERVICES = { type: 'array', items: { type: 'string' }, description: '服務：key、port（5411 或 :5411）、代理路徑（/demoapi）或顯示名稱；省略時搭配 here' };
const TARGET = { here: bool('以呼叫端目前 worktree（cwd）所屬 repo 為範圍'), worktree: str('指定 worktree 路徑（與 here 擇一）'), cwd: str('呼叫端的工作目錄；省略時用 MCP server 的 cwd') };
const WAIT = { wait: bool('等服務就緒；false 只受理（預設 true）'), timeout: { type: 'integer', minimum: 1, description: '等待秒數（預設 120）' } };
const SWITCH = { switch: bool('組合正在用另一個 worktree 時改切換'), keepExisting: bool('沿用現有 worktree、不切換'), takeover: bool('port 被外部程序占用時接管（會停掉占用者）'), rebuild: bool('先執行 prestart 建置') };

/** 每個 tool：name、說明、輸入 schema、annotations，以及由輸入組出 CLI 參數的 argv。 */
export const TOOLS = [
  { name: 'devhub_status', description: '服務狀態、port、worktree、pid、執行時間；service 可放服務或組合名稱，省略＝全部。', props: { service: str('服務或組合名稱；省略＝全部'), cwd: TARGET.cwd }, readOnly: true,
    argv: (a) => ['status', ...(a.service ? [a.service] : [])], flags: () => [] },
  { name: 'devhub_env', description: '環境快照：服務實際的 cwd、環境變數（敏感值遮蔽）、envFile、工具版本檢查與就緒探測，用來重現「為什麼起不來」。', props: { service: str('服務'), here: TARGET.here, worktree: TARGET.worktree, cwd: TARGET.cwd }, readOnly: true, required: ['service'],
    argv: (a) => ['env', a.service], flags: (a) => targetFlags(a) },
  { name: 'devhub_restart', description: '重啟服務並等待就緒（等同 devhub restart）。here 時自動 claim 這些服務；回傳含失敗服務的 Log 尾端。', props: { services: SERVICES, ...TARGET, ...WAIT, ...SWITCH },
    argv: () => ['restart'], flags: (a) => [...targetFlags(a), ...waitFlags(a), ...switchFlags(a)], names: true },
  { name: 'devhub_start', description: '啟動服務（已在執行則略過；等同 devhub start）。', props: { services: SERVICES, ...TARGET, ...WAIT, ...SWITCH },
    argv: () => ['start'], flags: (a) => [...targetFlags(a), ...waitFlags(a), ...switchFlags(a)], names: true },
  { name: 'devhub_stop', description: '停止服務（等同 devhub stop）；不會停止 devhub 本身。', props: { services: SERVICES, here: TARGET.here, worktree: TARGET.worktree, cwd: TARGET.cwd, takeover: SWITCH.takeover, force: bool('強制結束「正在停止中」的服務') }, destructive: true,
    argv: () => ['stop'], flags: (a) => [...targetFlags(a), ...(a.takeover ? ['--takeover'] : []), ...(a.force ? ['--force'] : [])], names: true },
  { name: 'devhub_logs', description: '服務 Log 的尾端（不支援持續追蹤）。', props: { service: str('服務'), tail: { type: 'integer', minimum: 1, description: '行數（預設 50）' }, since: str('ISO 時間：只回傳此時間之後'), cwd: TARGET.cwd }, readOnly: true, required: ['service'],
    argv: (a) => ['logs', a.service], flags: (a) => [...opt('tail', a.tail), ...opt('since', a.since)] },
  { name: 'devhub_claim', description: '保留服務，避免其他 session 切走（預設 30 分鐘，上限 4 小時）；renew＝延長自己的保留。', props: { services: SERVICES, ...TARGET, ttl: str('例：90、30m、2h'), renew: bool('延長既有保留（需 services）') },
    argv: (a) => ['claim', ...(a.renew ? ['renew'] : [])], flags: (a) => [...targetFlags(a), ...opt('ttl', a.ttl)], names: true },
  { name: 'devhub_release', description: '解除自己的保留。不提供覆寫他人保留（那只能由使用者明說後在 CLI 以 --override 執行）。', props: { services: SERVICES, ...TARGET },
    argv: () => ['release'], flags: (a) => targetFlags(a), names: true },
  { name: 'devhub_claims', description: '目前所有保留與持有者。', props: { cwd: TARGET.cwd }, readOnly: true, argv: () => ['claims'], flags: () => [] },
];

const opt = (name, v) => (v === undefined || v === null ? [] : [`--${name}`, String(v)]);
const targetFlags = (a) => [...(a.here ? ['--here'] : []), ...opt('worktree', a.worktree)];
const waitFlags = (a) => [...(a.wait === false ? ['--no-wait'] : []), ...opt('timeout', a.timeout)];
const switchFlags = (a) => [...(a.switch ? ['--switch'] : []), ...(a.keepExisting ? ['--keep-existing'] : []), ...(a.takeover ? ['--takeover'] : []), ...(a.rebuild ? ['--rebuild'] : [])];

/** MCP tools/list 的內容。 */
export const toolList = () => TOOLS.map((t) => ({
  name: t.name, description: t.description,
  inputSchema: { type: 'object', properties: t.props, ...(t.required ? { required: t.required } : {}), additionalProperties: false },
  annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: false },
}));

class ArgError extends Error {}

/** 檢查輸入並組出 CLI argv（--json、選項在前，`--` 之後才是服務名稱，名稱不會被當成選項）。不合法丟 ArgError。 */
export function buildArgv(tool, args = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ArgError('arguments 必須是物件');
  for (const [k, v] of Object.entries(args)) {
    const p = tool.props[k];
    if (!p) throw new ArgError(`未知參數：${k}`);
    const ok = p.type === 'string' ? typeof v === 'string' && v.length > 0 && v.length <= 1000
      : p.type === 'boolean' ? typeof v === 'boolean'
        : p.type === 'integer' ? Number.isInteger(v) && v >= (p.minimum ?? 0)
          : Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 200);
    if (!ok) throw new ArgError(`參數 ${k} 的型別或範圍不正確（需要 ${p.type}）`);
  }
  for (const r of tool.required ?? []) if (args[r] === undefined) throw new ArgError(`缺少必要參數：${r}`);
  if (args.here && args.worktree) throw new ArgError('here 與 worktree 不能同時使用');
  const [cmd, ...sub] = tool.argv(args);
  const names = tool.names ? args.services ?? [] : [];
  if (cmd === 'claim' && args.renew && !names.length) throw new ArgError('renew 需要 services');
  return [cmd, ...sub, '--json', ...tool.flags(args), ...(names.length ? ['--', ...names] : [])];
}

/** 把字串暫存器包成 CLI 的輸出串流。 */
const sink = () => { const o = { buf: '', write(s) { o.buf += s; return true; } }; return o; };

/** 清理 clientInfo.name 成 actor 名稱（只留安全字元、最長 40）。 */
export const actorOf = (clientName) => `mcp:${String(clientName || 'unknown').replace(/[^\w.@-]/g, '-').slice(0, 40) || 'unknown'}`;

/**
 * 執行一次 tool：呼叫 CLI main，回傳 MCP tools/call 的結果。CLI 失敗（非 0）→ isError，內容仍是 CLI 的 JSON（含 error、conflicts、claims、logTail）。
 * @param {typeof import('./cli.mjs').main} main
 */
export async function callTool(main, { name, arguments: args }, { env = process.env, cwd = process.cwd(), actor }) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { error: { code: -32602, message: `未知的 tool：${name}` } };
  let argv;
  try { argv = buildArgv(tool, args ?? {}); } catch (e) {
    if (e instanceof ArgError) return { result: fail(e.message) };
    throw e;
  }
  const out = sink(), err = sink();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), CALL_LIMIT_MS);
  try {
    const code = await Promise.race([
      main(argv, { env: { ...env, DEVHUB_ACTOR: actor }, cwd: args?.cwd ?? cwd, stdin: { isTTY: false, [Symbol.asyncIterator]: async function* () {} }, stdout: out, stderr: err }),
      new Promise((_, rej) => ac.signal.addEventListener('abort', () => rej(new Error(`超過 ${CALL_LIMIT_MS / 60_000} 分鐘仍未完成（devhub 可能仍在背景處理，用 devhub_status 查看）`)))),
    ]);
    let j;
    try { j = JSON.parse(out.buf); } catch { return { result: fail(`CLI 輸出不是 JSON（exit ${code}）：${(out.buf || err.buf).slice(0, 500)}`) }; }
    const structured = { ...j, exitCode: code };
    const text = name === 'devhub_logs' && Array.isArray(j.lines) ? j.lines.join('\n') || '（沒有 Log）' : JSON.stringify(j, null, 2);
    return { result: { content: [{ type: 'text', text }], structuredContent: structured, isError: code !== 0 } };
  } catch (e) {
    return { result: fail(e.message) };
  } finally { clearTimeout(timer); }
}

const fail = (message) => ({ content: [{ type: 'text', text: message }], structuredContent: { ok: false, error: message }, isError: true });

/**
 * 處理一則 JSON-RPC 訊息；回傳要送回的回應，通知（沒有 id）回傳 null。
 * state.clientName 在 initialize 時記下，之後每次 tool 呼叫的 actor 都是 `mcp:<client>`。
 */
export async function handleMessage(msg, state, deps) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') return error(-32600, 'Invalid Request');
  if (msg.id === undefined) return null; // 通知（notifications/initialized、cancelled…）：不回應
  switch (msg.method) {
    case 'initialize': {
      state.clientName = msg.params?.clientInfo?.name;
      const want = msg.params?.protocolVersion;
      return reply({ protocolVersion: SUPPORTED.includes(want) ? want : LATEST, capabilities: { tools: {} }, serverInfo: { name: 'devhub', version: deps.version } });
    }
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: toolList() });
    case 'tools/call': {
      if (typeof msg.params?.name !== 'string') return error(-32602, '缺少 tool 名稱');
      const r = await callTool(deps.main, msg.params, { env: deps.env, cwd: deps.cwd, actor: actorOf(state.clientName) });
      return r.error ? error(r.error.code, r.error.message) : reply(r.result);
    }
    default: return error(-32601, `Method not found：${msg.method}`);
  }
}

/** 跑 stdio server 直到 stdin 結束；stdout 只輸出協定訊息，診斷一律走 stderr。 */
export async function runStdio({ main, env = process.env, cwd = process.cwd(), input = process.stdin, output = process.stdout, version = readVersion(ROOT) } = {}) {
  const state = {}, deps = { main, env, cwd, version }, pending = new Set();
  const send = (m) => output.write(JSON.stringify(m) + '\n');
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    // 不等前一個 tool 完成：restart 可能等數十秒，期間 ping 與其他呼叫仍要回應
    const p = handleMessage(msg, state, deps).then((r) => r && send(r), (e) => send({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32603, message: e.message } }));
    pending.add(p); p.finally(() => pending.delete(p));
  }
  await Promise.all(pending);
}
