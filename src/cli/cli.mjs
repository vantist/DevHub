// devhub CLI：管理 API 的薄 client（零依賴）。業務邏輯與驗證全在伺服器，這裡只做參數解析、worktree 對應、等待與輸出。
// 進入點是 bin/devhub.mjs；測試直接 import 這裡的函式。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { formatElapsed } from '../ui/uptime.mjs';
import { serviceUrl } from '../ui/svcinfo.mjs';
import { tokenHeader, tokenFile, readToken, ensureToken, generateToken } from '../shared/admintoken.mjs';
import { plat } from '../shared/platform.mjs';
import { hashSource } from '../shared/runtime.mjs';
import { EXIT, CliError, usage, enc, intOpt, parseDuration, WAIT_CLAIM_MAX_SEC, table, applySets, confirm } from './cliutil.mjs';
import { runStdio } from './mcp.mjs';
import { PLUGIN_ROOT, localInfo, changesBetween, describeChange, claudeSettingsPath, setAutoUpdate, autoUpdateOf, refreshCheck, noticeFrom, restartText, legacyMarketplace, migrateText, UPDATE_CMD } from './pluginupdate.mjs';
import { readRelease, coreHash, coreDiffers, needsMigration, API_VERSION } from '../shared/release.mjs';
import { renderHelp, renderCommandHelp, COMMAND_DOCS } from './clihelp.mjs';
import { parseDependsOn } from '../shared/health.mjs';
import { suggestServices } from '../server/suggest.mjs';
import { cmdProxy, cmdTls, cmdCa, cmdMachine, cmdConfig } from './cli-admin.mjs';
import { ROOT as CLI_ROOT, ServerError, serverPaths, managementPort, inspect as inspectServer, startServer, stopServer, updateInfo, compareSemver, readVersion, unknownMessage, readAutoStart, setAutoStart, readServerSetting, setServerSetting, httpGetJson } from '../shared/serverctl.mjs';

export { EXIT, CliError, applySets, COMMAND_DOCS };
const ROOT = CLI_ROOT;
const DEFAULT_URL = 'http://127.0.0.1:4999';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 純函式（有測試） ----------
const safeReal = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/**
 * 由目前目錄找出所屬的 worktree：cwd 等於或位於 worktree 之下（子目錄也算）；巢狀時取最深的。
 * 兩邊都先 realpath（macOS 的 /var → /private/var、symlink 都能對上），再以 plat.pathKey 比對（Windows 不分磁碟代號與路徑大小寫、分隔符號）。找不到回傳 null。
 * @param {Record<string,{path:string, branch:string}[]>} worktrees repo → worktree 清單（/api/state 的 worktrees）
 * @returns {{repo:string, path:string, branch:string}|null}
 */
export function findWorktree(worktrees, cwd, real = safeReal, p = plat) {
  const here = p.pathKey(real(cwd));
  let best = null, bestLen = -1;
  for (const [repo, list] of Object.entries(worktrees || {})) {
    for (const w of list) {
      const wp = p.pathKey(real(w.path));
      if ((here === wp || here.startsWith(wp.endsWith(p.path.sep) ? wp : wp + p.path.sep)) && wp.length > bestLen) { best = { repo, path: w.path, branch: w.branch }; bestLen = wp.length; }
    }
  }
  return best;
}

/** X-Devhub-Actor 的值：`agent:<名稱>`（MCP server 傳入 `mcp:<client>` 則保留 `mcp:`），名稱只留安全字元、最長 40；沒有名稱就是 `agent`。 */
export function actorHeader(name) {
  const kind = /^mcp(:|$)/.test(String(name || '')) ? 'mcp' : 'agent';
  const n = String(name || '').replace(/^(agent|mcp):?/, '').replace(/[^\w.@-]/g, '-').slice(0, 40);
  return n ? `${kind}:${n}` : kind;
}

/**
 * 沒有用 --actor／DEVHUB_ACTOR 指定名稱時，從環境變數認出是哪個 agent 在呼叫（介面據此顯示 Claude Code、Codex、Antigravity）。
 * 認不出來回傳空字串（actor 維持 `agent`）。AI_AGENT 是部分 agent 共用的慣例（例如 `claude-code_2-1-0_agent`），取第一段當名稱。
 */
export function detectAgent(env) {
  if (env.CLAUDECODE === '1' || env.CLAUDE_CODE_SESSION_ID) return 'claude-code';
  if (env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CODEX_SANDBOX || env.CODEX_MANAGED_BY_NPM || env.CODEX_MANAGED_BY_BUN) return 'codex';
  if (env.ANTIGRAVITY_CONVERSATION_ID || env.ANTIGRAVITY_AGENT) return 'antigravity';
  return String(env.AI_AGENT || '').split('_')[0];
}

/** 呼叫者所在的 worktree 根目錄（實際路徑）；不在 git 目錄內就是 cwd。也以 X-Devhub-Origin 送給伺服器，介面據此顯示是哪個 worktree 的 agent。 */
export function worktreeRoot(cwd, git = gitTop) {
  let top;
  try { top = git(cwd); } catch { /* 不在 git 目錄內 */ }
  return safeReal(top || path.resolve(cwd));
}

/**
 * 呼叫者的 session：--session ＞ DEVHUB_SESSION ＞ 由（actor, 目前 worktree 根目錄）推導。
 * 推導讓「不同 worktree 的 agent」自動是不同 session、同一個 agent 重複呼叫則穩定不變，不必另外記住 id。
 */
export function defaultSession(actor, cwd, git = gitTop) {
  return `s-${createHash('sha1').update(`${actor}|${plat.pathKey(worktreeRoot(cwd, git))}`).digest('hex').slice(0, 10)}`;
}

/** ttl 參數：`90`（秒）、`30m`、`2h`；回傳秒數。 */
export const parseTtl = (v) => parseDuration(v, 'ttl');

/** --wait-claim：同 --ttl 格式，上限 WAIT_CLAIM_MAX_SEC；回傳毫秒。 */
export function parseWaitClaim(v) {
  const sec = parseDuration(v, 'wait-claim');
  if (sec > WAIT_CLAIM_MAX_SEC) throw usage(`--wait-claim 上限 ${WAIT_CLAIM_MAX_SEC / 60} 分鐘`);
  return sec * 1000;
}

/** 衝突的可讀說明（每個衝突一行）。 */
export function conflictLines(conflicts, branchOf = (p) => p) {
  return conflicts.map((c) => `${c.key}：組合 ${c.usedBy.join('、')} 正在使用 ${branchOf(c.current)}，要換成 ${branchOf(c.wanted)}`);
}

/**
 * 把使用者給的服務參數解析成服務 key。寫法：key、port（`5411` 或 `:5411`，純數字一律視為 port）、代理路徑（`/demoapi`）、顯示名稱（label）；
 * 路徑與名稱不分大小寫（路徑與代理的比對規則一致）。找不到或對應多個時丟 CliError（exit 1）並列出候選。
 * @param {{key:string,label?:string,path?:string,port?:number}[]} services /api/state 的 services
 * @returns {string} 服務 key
 */
export function resolveService(services, token) {
  const t = String(token).trim(), low = t.toLowerCase();
  const desc = (s) => `${s.key}（${s.label || s.key}${s.port ? `，port ${s.port}` : ''}${s.path ? `，${s.path}` : ''}）`;
  const list = (xs) => xs.map((s) => `  ${desc(s)}`).join('\n');
  const m = /^:?(\d+)$/.exec(t);
  let hits;
  if (m) {
    hits = services.filter((s) => s.port === Number(m[1]));
    if (!hits.length) throw new CliError(`port ${m[1]} 不屬於任何已設定服務（不會自動停止占用的程序）。已設定的服務：\n${list(services)}`);
  } else if (t.startsWith('/')) {
    const r = low.replace(/\/+$/, '');
    hits = services.filter((s) => s.path && s.path.toLowerCase().replace(/\/+$/, '') === r);
  } else {
    hits = services.filter((s) => s.key === t);
    if (!hits.length) hits = services.filter((s) => s.key.toLowerCase() === low || (s.label || '').toLowerCase() === low);
  }
  if (hits.length === 1) return hits[0].key;
  if (hits.length > 1) throw new CliError(`「${t}」對應到多個服務，請改用 key：\n${list(hits)}`);
  throw new CliError(`找不到服務：${t}。已設定的服務：\n${list(services)}`);
}

/**
 * `--exact-key`：服務參數一律當精確 key，不去除空白、不當 port／路徑／名稱解析；key 不存在直接丟 CliError。
 * 給程式（如 Orca 側欄）用：它們已經知道 key，不能因設定改動或寫法相近而落到別的服務。
 */
export function resolveExactKey(services, key) {
  if (!services.some((s) => s.key === key)) throw new CliError(`找不到服務（精確 key）：${JSON.stringify(key)}`);
  return key;
}
const resolveNames = (ctx, services, names) => names.map((n) => (ctx.opts['exact-key'] ? resolveExactKey(services, n) : resolveService(services, n)));

// ---------- HTTP ----------
/** 只連本機的 http client；非 2xx 轉成 CliError（409 且含 conflicts → CONFLICT），連不上 → DOWN。 */
export function createClient({ url, actor, session, origin, env = process.env, waitClaimMs = 0, onClaimWait = () => {}, claimPollMs = 3000, signal }) {
  let u;
  try { u = new URL(url); } catch { throw usage(`DEVHUB_URL 格式錯誤：${url}`); }
  if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) throw usage(`DEVHUB_URL 只能是本機 http 位址（127.0.0.1 或 localhost）：${url}`);
  // 唯讀（devhub mcp --read-only 呼叫時帶入）：只送 GET，也不帶來源 repo（伺服器會據此登記 repo 清單）
  const readOnly = env.DEVHUB_READ_ONLY === '1';
  if (readOnly) origin = null;
  const down = () => new CliError(`無法連到 devhub（${url}）。請先啟動：devhub server start（從 clone 啟動則 cd ${ROOT} && nohup node devhub.mjs > .devhub/devhub.log 2>&1 &；位址不同時用 DEVHUB_URL 指定）`, EXIT.DOWN);
  const opts = (method, p, extra = {}) => ({ hostname: u.hostname, port: u.port || 80, path: p, method, headers: { 'X-Devhub': '1', 'X-Devhub-Api': String(API_VERSION), 'X-Devhub-Actor': actor, ...(session ? { 'X-Devhub-Session': session } : {}), ...(origin ? { 'X-Devhub-Origin': encodeURIComponent(origin) } : {}), ...tokenHeader(env), ...extra } });
  const netErr = (e) => (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH'].includes(e.code) ? down() : new CliError(`連線失敗：${e.message}`));

  const once = (method, p, body, { timeoutMs = 35 * 60_000 } = {}) => new Promise((resolve, reject) => {
    if (readOnly && method !== 'GET') return reject(new CliError(`唯讀模式不允許變更（${method} ${p.split('?')[0]}）`, EXIT.FAIL));
    const data = body === undefined ? null : JSON.stringify(body);
    const headers = method === 'GET' ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data ?? '') };
    const req = http.request(opts(method, p, headers), (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        let j = {};
        try { j = raw ? JSON.parse(raw) : {}; } catch { /* 非 JSON：只用狀態碼 */ }
        if (res.statusCode === 404 && j.error === '找不到 API') {
          // 伺服器是更早的版本，還沒有這支 API（CLI 與介面隨 plugin 更新，伺服器核心要重啟才會換）
          return reject(new CliError(`執行中的 devhub 伺服器版本較舊，不支援這個操作（${method} ${p.split('?')[0]}）。執行 devhub server restart 換成這份 CLI 的版本（它管理的服務不受影響）`, EXIT.FAIL, { status: 404, data: j }));
        }
        if (res.statusCode >= 400) {
          const claimed = res.statusCode === 409 && j.claimBlocked, locked = res.statusCode === 409 && j.lockBlocked;
          return reject(new CliError(claimed ? `${j.error}。不要搶：請回報使用者，或等保留到期／持有者 release` : j.error || `HTTP ${res.statusCode}`, claimed || locked ? EXIT.CLAIMED : res.statusCode === 409 && j.conflicts ? EXIT.CONFLICT : EXIT.FAIL, { status: res.statusCode, data: j, ...(claimed ? { claims: j.claims } : {}) }));
        }
        resolve(j);
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`請求逾時（${Math.round(timeoutMs / 1000)} 秒）`)));
    req.on('error', (e) => reject(netErr(e)));
    req.end(data ?? undefined);
  });

  const client = { waitedMs: 0 };
  const aborted = () => new CliError('已取消等待保留（呼叫端取消或連線中斷），未執行任何動作', EXIT.FAIL, { waitedMs: client.waitedMs });
  /**
   * 被他人保留（exit 5）時，--wait-claim 內輪詢重送同一個請求，直到取得或逾時。「取得」由伺服器單一請求原子完成（檢查與寫入之間沒有 await），
   * 所以多個等待者只會有一個成功。等待期間不持有任何保留，Ctrl+C 直接結束就不會留下東西。renew／release 與 GET 不等待。
   * ponytail: 輪詢（3 秒＋抖動，最晚在持有者到期時重試）、同時多個等待者誰先拿到不保證；要先來先得再做伺服器端 FIFO 佇列。
   */
  const request = async (method, p, body, o) => {
    const t0 = Date.now(), end = t0 + waitClaimMs, waitable = waitClaimMs > 0 && method !== 'GET' && !/\/claims\/[^/]+\/(renew|release)$/.test(p);
    // waitedMs 是實際經過的時間（從這次請求送出到取得或放棄，含每次重試的請求耗時），不是各次 sleep 的加總：高負載下請求本身就要數百毫秒，加總會比實際少
    let blocked = false;
    const settle = () => { if (blocked) { client.waitedMs += Date.now() - t0; blocked = false; } };
    for (;;) {
      if (waitable && signal?.aborted) { settle(); throw aborted(); }
      try {
        const r = await once(method, p, body, o);
        settle();
        if (waitable && signal?.aborted) { // 取消的同時剛好取得：立刻還回去，不執行原動作
          if (p === '/api/claims') for (const k of body.services ?? []) await once('POST', `/api/claims/${enc(k)}/release`, {}).catch(() => {});
          throw aborted();
        }
        return r;
      } catch (e) {
        if (!waitable || e.code !== EXIT.CLAIMED || e.extra.data?.lockBlocked) throw e;
        blocked = true;
        const left = end - Date.now(), cs = e.extra.claims ?? [];
        if (left <= 0) {
          settle();
          throw new CliError(`等了 ${Math.round((Date.now() - t0) / 1000)} 秒仍被保留：${e.extra.data.error}。不要搶：請回報使用者`, EXIT.CLAIMED, { ...e.extra, waitedMs: client.waitedMs });
        }
        if (!client.noticed) { client.noticed = true; onClaimWait(cs, waitClaimMs); }
        const expiry = cs.length ? Math.max(...cs.map((c) => c.expiresAt)) - Date.now() + 50 : Infinity; // 持有者到期後立刻再試
        const ms = Math.max(50, Math.min(left, expiry, claimPollMs + Math.random() * 1000));
        await new Promise((r) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); signal?.removeEventListener('abort', done); r(); } signal?.addEventListener('abort', done, { once: true }); });
      }
    }
  };

  /** 追蹤 SSE（Log）：每個 data 事件呼叫 onText；連線結束或 signal 中止時 resolve。 */
  const follow = (p, onText, signal) => new Promise((resolve, reject) => {
    const req = http.request(opts('GET', p), (res) => {
      if (res.statusCode >= 400) { res.resume(); return reject(new CliError(`HTTP ${res.statusCode}`)); }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, i); buf = buf.slice(i + 2);
          if (ev.startsWith('data: ')) onText(JSON.parse(ev.slice(6)));
        }
      });
      res.on('end', resolve);
    });
    req.on('error', (e) => (signal?.aborted ? resolve() : reject(netErr(e))));
    signal?.addEventListener('abort', () => req.destroy());
    req.end();
  });
  return Object.assign(client, { request, follow, get: (p) => request('GET', p) });
}

// ---------- 指令 ----------
const OPTIONS = {
  json: { type: 'boolean' }, actor: { type: 'string' }, here: { type: 'boolean' }, worktree: { type: 'string' },
  wait: { type: 'boolean', default: true }, timeout: { type: 'string' }, rebuild: { type: 'boolean' }, takeover: { type: 'boolean' },
  'force-switch': { type: 'boolean' }, 'force-older': { type: 'boolean' }, restart: { type: 'boolean' }, tail: { type: 'string' }, follow: { type: 'boolean' }, since: { type: 'string' },
  file: { type: 'string' }, session: { type: 'string' }, ttl: { type: 'string' }, 'wait-claim': { type: 'string' }, reason: { type: 'string' }, claim: { type: 'boolean', default: true }, repo: { type: 'string' }, service: { type: 'string' }, limit: { type: 'string' }, help: { type: 'boolean' }, copy: { type: 'boolean', default: true },
  lang: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'read-only': { type: 'boolean' }, yes: { type: 'boolean' }, force: { type: 'boolean' }, 'exact-key': { type: 'boolean' }, override: { type: 'boolean' }, set: { type: 'string', multiple: true }, unset: { type: 'string', multiple: true }, 'token-stdin': { type: 'boolean' }, reveal: { type: 'boolean' }, 'token-file': { type: 'string' }, 'clear-token': { type: 'boolean' }, reissue: { type: 'boolean' }, 'set-ip': { type: 'boolean' },
  agent: { type: 'string' }, stack: { type: 'string' }, proxy: { type: 'boolean' }, history: { type: 'string' },
  all: { type: 'boolean' }, remove: { type: 'boolean' }, overwrite: { type: 'boolean' }, members: { type: 'string' }, 'from-running': { type: 'boolean' }, 'keep-existing': { type: 'boolean' }, switch: { type: 'boolean' }, refresh: { type: 'boolean' }, details: { type: 'boolean' }, key: { type: 'string' }, name: { type: 'string' },
};

/** 取得 JSON 輸入：--file（`-` 為 stdin），否則讀 stdin（互動終端機不讀，直接報用法）。 */
async function readInput(ctx) {
  const f = ctx.opts.file;
  let raw;
  if (f && f !== '-') { try { raw = fs.readFileSync(path.resolve(ctx.cwd, f), 'utf8'); } catch (e) { throw usage(`讀不到 ${f}：${e.message}`); } }
  else {
    if (!f && ctx.stdin.isTTY) throw usage('需要 JSON 輸入：--file <路徑>，或用 stdin 傳入');
    raw = ''; for await (const c of ctx.stdin) raw += c;
  }
  try { const j = JSON.parse(raw); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('必須是 JSON 物件'); return j; }
  catch (e) { throw usage(`JSON 輸入無效：${e.message}`); }
}

const getState = (ctx, refresh = false, reveal = false, expand = false) => ctx.client.get(`/api/state${refresh || reveal || expand ? `?${[refresh && 'refresh=1', reveal && 'reveal=1', expand && 'expandEnv=1'].filter(Boolean).join('&')}` : ''}`);
const svcOf = (st, key) => st.services.find((s) => s.key === key);
const branchOf = (st, p) => (p ? Object.values(st.worktrees).flat().find((w) => w.path === p)?.branch || path.basename(p) : '');

/** --worktree / --here 解析成 {path, repo, branch}；都沒給回傳 null（伺服器用該服務目前選的 worktree）。 */
async function resolveTarget(ctx, st) {
  const o = ctx.opts;
  if (o.here && o.worktree) throw usage('--here 與 --worktree 不能同時使用');
  if (o.here) {
    const hit = findWorktree(st.worktrees, ctx.cwd);
    if (!hit) throw new CliError(`目前目錄不屬於任何已知的 worktree：${ctx.cwd}（不在 git repo 內？用 devhub repo add <repo 路徑> 加入，或改用 --worktree <路徑>）`);
    return hit;
  }
  if (o.worktree) {
    const abs = path.resolve(ctx.cwd, o.worktree);
    const hit = findWorktree(st.worktrees, abs);
    return hit && safeReal(hit.path) === safeReal(abs) ? hit : { path: abs, repo: null, branch: path.basename(abs) };
  }
  return null;
}

async function logTail(ctx, key, n = 50) {
  try { return (await ctx.client.get(`/api/logs/${enc(key)}/text?tail=${n}`)).lines; } catch { return []; }
}
const logBlock = (key, lines) => (lines?.length ? `--- ${key} Log 最後 ${lines.length} 行 ---\n${lines.join('\n')}` : '');

/**
 * 組合／專案啟動：先照原樣送；同 worktree 的衝突（只是重啟自己）自動以 switch 重試。
 * worktree 不同的衝突：--switch／--force-switch 切換、--keep-existing 沿用現有，都沒給就 exit 3。
 */
async function launchResolved(ctx, st, post, keys) {
  const o = ctx.opts, sw = !!(o.switch || o['force-switch']), keep = !!o['keep-existing'];
  if (sw && keep) throw usage('--switch 與 --keep-existing 不能同時使用');
  const all = (v) => Object.fromEntries(keys.map((k) => [k, v]));
  const conflict = (e, cs) => new CliError(`${e.message}：\n  ${conflictLines(cs, (p) => branchOf(st, p)).join('\n  ')}\n要切換加 --switch，要沿用現有加 --keep-existing`, EXIT.CONFLICT, { conflicts: cs });
  const asKeep = (cs) => Object.fromEntries(cs.map((c) => [c.key, 'keep']));
  try { return await post(sw ? all('switch') : {}); } catch (e) {
    const cs = e.extra?.data?.conflicts;
    if (e.code !== EXIT.CONFLICT || !cs) throw e;
    const same = cs.filter((c) => c.current === c.wanted).map((c) => c.key);
    const only = (ks) => Object.fromEntries(ks.map((k) => [k, 'switch']));
    if (!same.length) { if (keep) return post(asKeep(cs)); throw conflict(e, cs); }
    try { return await post(only(same)); } catch (e2) {
      const cs2 = e2.extra?.data?.conflicts;
      if (e2.code !== EXIT.CONFLICT || !cs2) throw e2;
      if (keep) return post({ ...only(same), ...asKeep(cs2) });
      throw conflict(e2, cs2);
    }
  }
}

async function waitUp(ctx, key, timeoutSec) {
  const end = Date.now() + timeoutSec * 1000;
  for (;;) {
    const s = svcOf(await getState(ctx), key);
    if (!s) return { ok: false, error: `找不到服務：${key}` };
    if (s.status === 'running') return { ok: true, s };
    if (s.status === 'stopped' || s.status === 'occupied') return { ok: false, error: '啟動後結束（或 port 被其他程序占用），請看 Log', s };
    if (Date.now() >= end) return { ok: false, error: `${timeoutSec} 秒內 port 未就緒`, s };
    await sleep(ctx.pollMs);
  }
}

async function waitJob(ctx, name, jobId, timeoutSec) {
  const end = Date.now() + timeoutSec * 1000;
  for (;;) {
    const st = await getState(ctx), job = st.jobs?.[name];
    if (job && job.id >= jobId && job.state !== 'running') return { st, job };
    if (Date.now() >= end) throw new CliError(`${timeoutSec} 秒內尚未完成（devhub 仍在背景處理，用 devhub status 查看）`);
    await sleep(ctx.pollMs);
  }
}

/** job 結果 → 輸出；失敗時附上失敗服務的 Log 尾端。 */
async function jobResult(ctx, st, job) {
  const steps = job.steps.map((s) => ({ service: s.key, action: s.action, status: s.status, ...(s.reason ? { reason: s.reason } : {}), ...(s.error ? { error: s.error } : {}) }));
  const failed = steps.filter((s) => s.status === 'failed').map((s) => s.service);
  const logs = {};
  for (const k of failed) logs[k] = await logTail(ctx, k);
  const ok = job.state === 'done';
  const text = [...steps.map((s) => `${s.status === 'failed' || s.status === 'blocked' ? '✘' : '✔'} ${s.service}：${s.action}${s.reason ? `（${s.reason}）` : ''} → ${s.status}${s.error ? `：${s.error}` : ''}`), ...(job.error && !failed.length ? [`失敗：${job.error}`] : []), ...failed.map((k) => logBlock(k, logs[k]))].join('\n');
  return { ok, json: { ok, state: job.state, steps, ...(job.error ? { error: job.error } : {}), ...(failed.length ? { logTail: logs } : {}) }, text };
}

/** 專案列層級：對 projects 內每個專案的全部已設定服務 start／restart／stop。 */
async function projectOp(ctx, op, st, projects, tgt) {
  const results = [];
  for (const project of projects) {
    const keys = st.services.filter((s) => s.project === project && s.configured).map((s) => s.key);
    if (op === 'stop') {
      const r = await ctx.client.request('POST', `/api/groups/${enc(project)}/stop`, {});
      results.push({ ok: r.ok, json: { ok: r.ok, project, failed: r.failed }, text: r.ok ? `✔ ${project}：已停止` : `✘ ${project}：停止失敗 ${r.failed.map((f) => `${f.key}（${f.error}）`).join('、')}` });
      continue;
    }
    const r = await launchResolved(ctx, st, (resolutions) => ctx.client.request('POST', `/api/groups/${enc(project)}/start`, { restart: op === 'restart', repoWorktrees: tgt?.repo ? { [tgt.repo]: tgt.path } : undefined, resolutions }), keys);
    if (!ctx.opts.wait) { results.push({ ok: true, json: { ok: true, project, accepted: true, steps: r.steps.map((s) => ({ service: s.key, action: s.action })) }, text: `已受理 ${project}（--no-wait，不等待）` }); continue; }
    const { st: st2, job } = await waitJob(ctx, `專案：${project}`, r.jobId, ctx.timeoutSec * Math.max(1, r.steps.length));
    const jr = await jobResult(ctx, st2, job);
    results.push({ ...jr, json: { project, ...jr.json } });
  }
  const ok = results.every((r) => r.ok);
  return { ok, json: results.length === 1 ? results[0].json : { ok, projects: results.map((r) => r.json) }, text: results.map((r) => r.text).join('\n'), ...(tgt ? { worktree: tgt.path } : {}) };
}

/** --here：目前 worktree 所屬 repo 的全部專案列。 */
async function groupOp(ctx, op, st, tgt) {
  if (!tgt?.repo) throw usage('不指定服務時需要 --here（以目前 worktree 所屬 repo 為範圍）');
  const mine = st.services.filter((s) => s.repo === tgt.repo && s.configured);
  if (!mine.length) throw new CliError(`repo ${tgt.repo} 沒有已設定啟動方式的服務`);
  return projectOp(ctx, op, st, [...new Set(mine.map((s) => s.project))], tgt);
}

/** 指定服務：逐一處理，第一個失敗就停止。 */
async function serviceOps(ctx, op, names, st, tgt) {
  const o = ctx.opts, results = [];
  for (const name of names) {
    const s = svcOf(await getState(ctx), name);
    const res = { service: name, ok: false };
    results.push(res);
    const fail = (msg) => { res.error = msg; return null; };
    if (s.kind === 'route') { fail('只轉送的路由沒有程序可操作'); break; }
    if (!s.configured) { fail('未設定啟動方式'); break; }
    if (s.protectedBy) { fail(`port ${s.port} 被系統程序占用（${s.protectedBy}），不可操作`); break; }
    if (s.status === 'occupied' && !o.takeover) { fail(s.unverified ? `port ${s.port} 上的程式身分無法確認（devhub 啟動時驗證沒通過：逾時、查不到身分，或 pid 已被別的程式重用），可能不是服務本身；確定要${op === 'stop' ? '停止' : '接管'}請加 --takeover` : `port ${s.port} 被 devhub 以外的程序占用；確定要${op === 'stop' ? '停止' : '接管'}請加 --takeover`); break; }
    const up = s.status === 'running' || s.status === 'starting';
    if (op === 'start' && up) {
      if (!tgt || isCtr(s) || s.runningWorktree === tgt.path) { Object.assign(res, { ok: true, action: 'skipped', reason: '已在執行', status: s.status, port: s.port, worktree: s.runningWorktree }); continue; }
      fail(`已在 ${branchOf(st, s.runningWorktree)} 執行；要切換 worktree 請用 restart`); break;
    }
    try {
      if (o.rebuild && op !== 'stop' && s.prestart) await ctx.client.request('POST', `/api/services/${enc(name)}/rebuild`, { worktree: tgt?.path, restart: false });
      if (op === 'stop') await ctx.client.request('POST', `/api/services/${enc(name)}/stop`, o.takeover ? { takeover: true } : {});
      else await ctx.client.request('POST', `/api/services/${enc(name)}/${o.takeover && s.status === 'occupied' && !isCtr(s) ? 'takeover' : op === 'start' && s.status === 'stopped' ? 'start' : 'restart'}`, { worktree: tgt?.path, guardStack: !(o.switch || o['force-switch']) });
    } catch (e) {
      if (e.code === EXIT.CLAIMED) throw e;
      if (e.code === EXIT.CONFLICT && o['keep-existing']) { Object.assign(res, { ok: true, action: 'skipped', reason: '沿用現有 worktree（--keep-existing）', status: s.status, port: s.port, worktree: s.runningWorktree }); continue; }
      if (e.code === EXIT.CONFLICT) throw new CliError(`${e.message}：\n  ${conflictLines(e.extra.data.conflicts, (p) => branchOf(st, p)).join('\n  ')}\n要切換加 --switch（或 --force-switch）`, EXIT.CONFLICT, { conflicts: e.extra.data.conflicts });
      fail(e.message);
      if (e.extra?.data?.prestartFailed) res.logTail = await logTail(ctx, name);
      break;
    }
    Object.assign(res, { action: op === 'stop' ? 'stopped' : op === 'start' ? 'started' : 'restarted', port: s.port, worktree: tgt?.path || s.selected });
    if (op === 'stop' || !o.wait) { res.ok = true; res.status = op === 'stop' ? 'stopped' : 'accepted'; continue; }
    const w = await waitUp(ctx, name, ctx.timeoutSec);
    res.status = w.s?.status; res.pid = w.s?.pid;
    if (w.ok) res.ok = true; else { res.error = w.error; res.logTail = await logTail(ctx, name); break; }
  }
  const ok = results.every((r) => r.ok);
  const text = results.map((r) => `${r.ok ? '✔' : '✘'} ${r.service}：${r.ok ? `${r.action}${r.reason ? `（${r.reason}）` : ''}${r.port ? `，port ${r.port}` : ''}` : r.error}${r.logTail?.length ? `\n${logBlock(r.service, r.logTail)}` : ''}`).join('\n');
  return { ok, json: { ok, results }, text };
}

/** 由 --here／服務清單決定要保留的服務與 worktree；沒有 --here／--worktree 時各服務用「執行中或已選」的 worktree。 */
async function claimTargets(ctx, names, st, tgt) {
  const keys = names.length ? names : st.services.filter((s) => s.repo === tgt?.repo && s.configured).map((s) => s.key);
  if (!keys.length) throw usage('用法：devhub claim <服務...> 或 devhub claim --here');
  const byWt = new Map();
  for (const k of keys) {
    const s = svcOf(st, k);
    if (!s) throw new CliError(`找不到服務：${k}`);
    if (tgt?.repo && s.repo !== tgt.repo) throw new CliError(`服務 ${k} 屬於 repo ${s.repo}，不是 ${tgt.repo}`);
    const wt = tgt?.path || s.runningWorktree || s.selected;
    if (!wt) throw new CliError(`${k} 沒有指定 worktree，請加 --here 或 --worktree <路徑>`);
    byWt.set(wt, [...(byWt.get(wt) || []), k]);
  }
  return byWt;
}

async function claimServices(ctx, names, st, tgt) {
  if (!ctx.opts.reason?.trim()) throw usage(`保留需要 --reason "<一句話：在做什麼、哪個 PR／分支>"，例如 --reason "測 PR #60 的登入流程"${ctx.opts.here ? '（不想保留可加 --no-claim）' : ''}`);
  const ttlSec = ctx.opts.ttl === undefined ? undefined : parseTtl(ctx.opts.ttl), claims = [];
  for (const [worktree, services] of await claimTargets(ctx, names, st, tgt)) claims.push(...(await ctx.client.request('POST', '/api/claims', { services, worktree, ttlSec, reason: ctx.opts.reason })).claims);
  return claims;
}
/** 保留原因（舊伺服器或舊版 client 沒有）。 */
const reasonText = (c) => (c.reason ? `原因：${c.reason}` : '未提供原因');
const describeHeld = (c) => `${c.service} 被 ${c.actor} 保留至 ${hhmm(c.expiresAt)}（${reasonText(c)}）`;
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const claimText = (claims) => `已保留 ${claims.map((c) => c.service).join('、')} 至 ${hhmm(Math.min(...claims.map((c) => c.expiresAt)))}（devhub release 可提前解除）`;

async function cmdClaim(ctx, rest) {
  const st = await getState(ctx), tgt = await resolveTarget(ctx, st);
  if (rest[0] === 'renew') {
    const names = rest.slice(1).map((n) => resolveService(st.services, n));
    if (!names.length) throw usage('用法：devhub claim renew <服務...> [--ttl 30m]');
    const ttlSec = ctx.opts.ttl === undefined ? undefined : parseTtl(ctx.opts.ttl), claims = [];
    for (const k of names) claims.push((await ctx.client.request('POST', `/api/claims/${enc(k)}/renew`, { ttlSec, reason: ctx.opts.reason })).claim);
    return { ok: true, json: { ok: true, session: ctx.session, claims }, text: `已延長：${claimText(claims)}` };
  }
  const claims = await claimServices(ctx, rest.map((n) => resolveService(st.services, n)), st, tgt);
  return { ok: true, json: { ok: true, session: ctx.session, claims }, text: claimText(claims) };
}

async function cmdRelease(ctx, names) {
  const st = await getState(ctx), tgt = await resolveTarget(ctx, st), override = !!ctx.opts.override;
  const keys = names.length ? names.map((n) => resolveService(st.services, n)) : tgt ? st.services.filter((s) => s.repo === tgt.repo).map((s) => s.key) : [];
  if (!keys.length) throw usage('用法：devhub release <服務...> 或 devhub release --here');
  if (override) await confirm(ctx, `--override 會解除其他 session 對 ${keys.join('、')} 的保留（寫入稽核紀錄）`);
  const released = [];
  for (const k of keys) if ((await ctx.client.request('POST', `/api/claims/${enc(k)}/release`, override ? { override: true } : {})).released) released.push(k);
  return { ok: true, json: { ok: true, released, ...(override ? { override: true } : {}) }, text: released.length ? `已解除${override ? '（覆寫）' : ''}：${released.join('、')}` : '沒有需要解除的保留' };
}

async function cmdClaims(ctx) {
  const [{ claims }, st] = await Promise.all([ctx.client.get('/api/claims'), getState(ctx)]);
  const rows = claims.map((c) => ({ ...c, branch: branchOf(st, c.worktree), mine: c.session === ctx.session }));
  return { ok: true, json: { ok: true, session: ctx.session, claims: rows }, text: rows.length ? table(rows, [['服務', (r) => r.service], ['持有者', (r) => r.actor + (r.mine ? '（我）' : '')], ['worktree', (r) => r.branch], ['到期', (r) => `${hhmm(r.expiresAt)}（剩 ${formatElapsed(r.expiresAt - Date.now())}）`], ['原因', (r) => r.reason || '（未提供）']]) : '沒有任何保留' };
}

/** lock／unlock 的目標：路徑、--here（目前目錄）或 --worktree，三選一；伺服器會取到工作區根目錄。 */
function lockPath(ctx, [arg, ...more], usageText) {
  const o = ctx.opts, given = [arg, o.here ? '.' : undefined, o.worktree].filter((x) => x !== undefined);
  if (given.length !== 1 || more.length) throw usage(usageText);
  return path.resolve(ctx.cwd, given[0]);
}
const lockWho = (l) => (l.source === 'devhub' ? `${l.by}，${l.at}` : '其他工具');

async function cmdLock(ctx, rest) {
  const target = lockPath(ctx, rest, '用法：devhub lock <路徑|--here> --reason "<為什麼不能刪>"');
  if (!ctx.opts.reason?.trim()) throw usage('鎖定需要 --reason "<一句話：為什麼這個工作區不能刪>"');
  const { lock } = await ctx.client.request('POST', '/api/locks', { path: target, reason: ctx.opts.reason });
  return { ok: true, json: { ok: true, lock }, text: `已鎖定 ${lock.path}` };
}

async function cmdUnlock(ctx, rest) {
  const target = lockPath(ctx, rest, '用法：devhub unlock <路徑|--here> [--override]');
  const r = await ctx.client.request('POST', '/api/locks/release', { path: target, ...(ctx.opts.override ? { override: true } : {}) });
  return { ok: true, json: r, text: r.released ? `已解鎖 ${r.lock.path}（原鎖定原因：${r.lock.reason || '未提供'}；${lockWho(r.lock)}）` : '這個工作區沒有鎖定' };
}

async function cmdLocks(ctx) {
  const { locks, pathRefs } = await ctx.client.get('/api/locks');
  const rows = locks.map((l) => ({ ...l, mine: !!l.session && l.session === ctx.session }));
  const text = [rows.length ? table(rows, [['repo', (r) => r.repo], ['分支', (r) => r.branch], ['路徑', (r) => r.path + (r.missing ? '（目錄已不存在）' : '')], ['建立者', (r) => lockWho(r) + (r.mine ? '（我）' : '')], ['原因', (r) => r.reason || '（未提供）']]) : '沒有鎖定的工作區',
    ...pathRefs.map((p) => `${p.status === 'missing' ? '✘ 路徑不存在' : '⚠ 建議鎖定'}：${p.service} → ${p.path}${p.via ? `（寫在 ${p.via}）` : ''}`)].join('\n');
  return { ok: true, json: { ok: true, session: ctx.session, locks: rows, pathRefs }, text };
}

/** stop --force：強制結束「正在停止中」的服務（等同介面的強制停止）。 */
async function forceStop(ctx, names) {
  if (!names.length) throw usage('用法：devhub stop <服務...> --force');
  const st = await getState(ctx), results = [];
  for (const n of resolveNames(ctx, st.services, names)) {
    try { await ctx.client.request('POST', `/api/services/${enc(n)}/forcestop`, {}); results.push({ service: n, ok: true, action: 'forcestop' }); }
    catch (e) { if (e.code === EXIT.CLAIMED) throw e; results.push({ service: n, ok: false, error: e.message }); break; }
  }
  const ok = results.every((r) => r.ok);
  return { ok, json: { ok, results, ...(ok ? {} : { error: results.find((r) => !r.ok).error }) }, text: results.map((r) => (r.ok ? `✔ ${r.service}：已強制結束` : `✘ ${r.service}：${r.error}`)).join('\n') };
}

async function cmdOp(ctx, op, names) {
  if (ctx.opts.force && op !== 'stop') throw usage('--force 只用於 stop');
  if (ctx.opts.force) return forceStop(ctx, names);
  const st = await getState(ctx), tgt = await resolveTarget(ctx, st);
  if (!names.length) {
    if (!ctx.opts.here) throw usage(`用法：devhub ${op} <服務...> [--here|--worktree <路徑>]，或 devhub ${op} --here（目前 worktree 所屬 repo 全部服務）`);
    const claimed = ctx.opts.here && op !== 'stop' && ctx.opts.claim ? await claimServices(ctx, [], st, tgt) : null;
    return withClaim(await groupOp(ctx, op, st, tgt), claimed);
  }
  names = resolveNames(ctx, st.services, names);
  for (const n of names) {
    const s = svcOf(st, n);
    if (tgt?.repo && s.repo !== tgt.repo) throw new CliError(`服務 ${n} 屬於 repo ${s.repo}，不是 ${tgt.repo}（${tgt.path}）`);
  }
  const claimed = ctx.opts.here && op !== 'stop' && ctx.opts.claim ? await claimServices(ctx, names, st, tgt) : null;
  return withClaim(await serviceOps(ctx, op, names, st, tgt), claimed);
}

/** 自動保留的結果附在輸出上：保留在操作結束後仍有效，直到 TTL 或 release。 */
function withClaim(r, claimed) {
  if (!claimed) return r;
  return { ...r, json: { ...r.json, claim: { session: claimed[0].session, expiresAt: Math.min(...claimed.map((c) => c.expiresAt)), services: claimed.map((c) => c.service), reason: claimed[0].reason } }, text: `${r.text}\n${claimText(claimed)}` };
}

// ----- 唯讀 -----
const isCtr = (s) => s.kind === 'container' || s.kind === 'compose'; // 容器服務沒有 worktree／pid
const lastOpText = (l) => (l ? `${l.actor.replace(':', '：')} ${l.op} · ${formatElapsed(Date.now() - l.at)} 前` : '');

function statusRow(st, s) {
  return {
    key: s.key, kind: s.kind || 'process', label: s.label, project: s.project, repo: s.repo, path: s.path ?? null, port: s.port ?? null, url: serviceUrl(s, st.proxy) || null, status: s.status, // url：瀏覽器測試用網址（有 proxy 路徑且 proxy 在監聽→HTTPS 代理網址，否則 http://localhost:<port>/）
    ...(isCtr(s) ? { members: s.members ?? null } : {}), // 容器／compose：成員數
    ...(isCtr(s) || s.conf?.healthcheck ? { health: s.health ?? null, ...(s.healthError ? { healthError: s.healthError } : {}) } : {}), // 健康狀態：starting／healthy／unhealthy（沒設 healthcheck 的程序服務不輸出）
    ...(s.conf?.dependsOn ? { dependsOn: parseDependsOn(s.conf.dependsOn) } : {}),
    ...(s.conf?.restartAt?.length ? { restartAt: s.conf.restartAt, nextRestartAt: s.nextRestartAt ?? null } : {}), // 定時重啟：時間清單與下一次（服務停止中為 null）
    ready: s.status === 'running' && (!s.health || s.health === 'healthy'), // 統一的「就緒」：port 已監聽（容器為執行中）且探測（healthcheck／readyCmd／引擎 health）沒有進行中或失敗
    external: s.status === 'occupied', protectedBy: s.protectedBy || null, pid: s.pid ?? null,
    startedAt: s.startedAt ?? null, uptimeSec: s.startedAt ? Math.floor((Date.now() - s.startedAt) / 1000) : null,
    ...(s.worktreeMissing ? { worktreeMissing: true, worktreeMissingReason: s.worktreeMissing } : {}), // 服務還在跑，但所在 worktree 已被刪除（dir＝目錄不存在；source＝來源清單沒有它）
    worktree: isCtr(s) ? null : s.runningWorktree || null, worktreeBranch: isCtr(s) ? null : branchOf(st, s.runningWorktree) || null, selectedWorktree: s.selected || null,
    busy: s.busy, lastOp: s.lastOp,
    claim: s.claim ? { actor: s.claim.actor, session: s.claim.session, worktree: s.claim.worktree, expiresAt: s.claim.expiresAt, reason: s.claim.reason ?? null } : null, // 誰保留、做什麼（reason 為 null＝未提供）
  };
}

async function cmdStatus(ctx, [arg]) {
  let name = arg;
  const st = await getState(ctx);
  let rows = st.services.map((s) => statusRow(st, s)), stack = null;
  if (name) {
    const stk = st.stacks[name];
    if (!svcOf(st, name) && !stk) { try { name = resolveService(st.services, name); } catch (e) { throw new CliError(e.message.replace('找不到服務：', '找不到服務或組合：')); } } // 找不到時列出候選
    if (svcOf(st, name)) rows = rows.filter((r) => r.key === name);
    else if (stk) { stack = { name, members: stk.members, active: stk.active, ...(stk.error ? { error: stk.error } : {}) }; rows = rows.filter((r) => stk.members.includes(r.key)); }
    else throw new CliError(`找不到服務或組合：${name}`);
  }
  const text = table(rows, [['服務', (r) => r.key], ['類型', (r) => r.kind], ['狀態', (r) => (r.external ? 'occupied（外部）' : r.members ? `${r.status} ${r.members.running}/${r.members.total}` : r.status)], ['port', (r) => r.port ?? '-'], ['URL', (r) => r.url || '-'], ['worktree', (r) => r.worktreeBranch || '-'], ['pid', (r) => r.pid ?? '-'], ['執行時間', (r) => (r.uptimeSec == null ? '-' : formatElapsed(r.uptimeSec * 1000))], ['最近操作', (r) => lastOpText(r.lastOp)]]);
  const gone = rows.filter((r) => r.worktreeMissing), held = rows.filter((r) => r.claim);
  const heldText = held.length ? `\n保留中：\n${held.map((r) => `  ${describeHeld({ ...r.claim, service: r.key })}${r.claim.session === ctx.session ? '（我）' : ''}`).join('\n')}` : '';
  const goneText = gone.length ? `\n⚠ ${gone.map((r) => `${r.key}（${r.worktree}）`).join('、')} 正在執行，但所在的 worktree 已被刪除。先問使用者，再用 devhub restart <服務> --worktree <主 checkout 或其他 worktree> 切換重啟，或 devhub stop <服務> 停止；不要自行決定切換。` : '';
  return { ok: true, json: { ok: true, services: rows, ...(stack ? { stack } : {}), orcaError: st.orcaError, worktreeSource: st.worktreeSource }, text: (stack ? `組合 ${name}（${stack.active ? '執行中' : '未啟動'}）\n` : '') + text + heldText + goneText };
}

/** 環境快照：服務實際的 cwd、宣告的環境變數（敏感值遮蔽）、envFile、工具版本檢查。 */
async function cmdEnv(ctx, [arg]) {
  if (!arg) throw usage('用法：devhub env <服務> [--worktree <路徑> | --here]');
  const st = await getState(ctx), name = resolveService(st.services, arg), tgt = await resolveTarget(ctx, st);
  const r = await ctx.client.get(`/api/services/${enc(name)}/env${tgt ? `?worktree=${encodeURIComponent(tgt.path)}` : ''}`);
  const L = [`${r.key}（${r.kind}）`];
  if (r.kind === 'process') {
    L.push(`  worktree  ${r.worktree}${r.branch ? `（${r.branch}）` : ''}`, `  cwd       ${r.cwd}${r.cwdExists ? '' : '（不存在）'}`, `  cmd       ${r.cmd}`);
    if (r.envFiles.length) L.push(`  envFile   ${r.envFiles.map((f) => `${f.path}${f.exists ? '' : f.required ? '（找不到）' : '（不存在，略過）'}`).join('、')}`);
    const ev = Object.entries(r.env);
    L.push(ev.length ? '  環境變數（敏感值以 *** 遮蔽；優先序 env > envFile 後者 > envFile 前者）：' : '  環境變數：（沒有宣告）', ...ev.map(([k, v]) => `    ${k}=${v}  ← ${r.envSources[k] === 'env' ? 'env' : r.envSources[k]}`));
    if (r.requires.length) L.push('  工具版本：', ...r.requires.map((c) => `    ${c.tool} ${c.required}（${c.source}）→ ${c.found ?? '未安裝'} ${c.ok === null ? '（無法比對）' : c.ok ? '✔' : '✘'}`));
  } else {
    L.push(`  ${r.engine}${r.container ? ` 容器 ${r.container}` : ` compose 專案 ${r.project}`}${r.image ? `，image ${r.image}` : ''}`);
    if (r.ports.length) L.push(`  ports  ${r.ports.join('、')}`);
    const ev = Object.entries(r.environment);
    if (ev.length) L.push('  environment（敏感值以 *** 遮蔽）：', ...ev.map(([k, v]) => `    ${k}=${v}`));
  }
  if (r.ready) L.push(`  就緒探測  ${r.ready.error ? `設定錯誤：${r.ready.error}` : `${r.ready.probe}${r.ready.source === 'readyCmd' ? '（readyCmd）' : ''}`}`);
  for (const e of r.errors) L.push(`  ✘ ${e}`);
  for (const w of r.warnings) L.push(`  ⚠ ${w}`);
  return { ok: true, json: { ok: true, ...r }, text: L.join('\n') };
}

async function cmdLogs(ctx, [arg]) {
  if (!arg) throw usage('用法：devhub logs <服務> [--tail N] [--since <ISO>] [--follow]');
  const name = resolveService((await getState(ctx)).services, arg);
  const tail = ctx.opts.tail === undefined ? 50 : intOpt(ctx.opts.tail, 'tail', 0);
  const q = new URLSearchParams({ tail: String(tail) });
  if (ctx.opts.since) q.set('since', ctx.opts.since);
  const { lines } = await ctx.client.get(`/api/logs/${enc(name)}/text?${q}`);
  if (!ctx.opts.follow) return { ok: true, json: { ok: true, service: name, lines }, text: lines.join('\n') };
  if (lines.length) ctx.print(ctx.json ? JSON.stringify({ lines }) : lines.join('\n'));
  const ac = new AbortController();
  process.once('SIGINT', () => ac.abort());
  await ctx.client.follow(`/api/logs/${enc(name)}?initial=0`, (t) => (ctx.json ? ctx.print(JSON.stringify({ chunk: t })) : ctx.write(t)), ac.signal);
  return { ok: true, quiet: true };
}

async function cmdRebuild(ctx, [arg]) {
  if (!arg) throw usage('用法：devhub rebuild <服務> [--restart] [--worktree <路徑>|--here]');
  const st = await getState(ctx), tgt = await resolveTarget(ctx, st);
  const name = resolveService(st.services, arg);
  try {
    const r = await ctx.client.request('POST', `/api/services/${enc(name)}/rebuild`, { worktree: tgt?.path, restart: !!ctx.opts.restart });
    const d = r.outcome?.action;
    return { ok: true, json: { ok: true, service: name, outcome: r.outcome }, text: `✔ ${name} 建置完成：${d === 'restart' ? '已重啟' : d === 'takeover' ? '已接管重啟' : d === 'skip' ? `未重啟（${r.outcome.reason}）` : '未重啟'}` };
  } catch (e) {
    if (e.extra?.data?.prestartFailed) { const lines = await logTail(ctx, name); throw new CliError(`${e.message}\n${logBlock(name, lines)}`, EXIT.FAIL, { logTail: lines }); }
    throw e;
  }
}

/** `a,b, c` → ['a','b','c']。 */
const splitList = (v) => String(v).split(',').map((x) => x.trim()).filter(Boolean);

async function cmdStack(ctx, [sub, name, extra]) {
  const st = await getState(ctx);
  const need = () => { if (!name) throw usage(`用法：devhub stack ${sub} <名稱>`); };
  if (sub === 'list') { const stacks = Object.entries(st.stacks).map(([n, s]) => ({ name: n, members: s.raw, expanded: s.members, active: s.active })); return { ok: true, json: { ok: true, stacks }, text: table(stacks, [['組合', (s) => s.name], ['狀態', (s) => (s.active ? '執行中' : '-')], ['成員', (s) => s.members.join(', ')]]) }; }
  if (sub === 'show') {
    need(); const s = st.stacks[name]; if (!s) throw new CliError(`找不到組合：${name}`);
    const rows = st.services.filter((x) => s.members.includes(x.key)).map((x) => statusRow(st, x));
    return { ok: true, json: { ok: true, name, members: s.raw, expanded: s.members, active: s.active, services: rows }, text: `組合 ${name}（${s.active ? '執行中' : '未啟動'}）：${s.raw.join(', ')}\n${table(rows, [['服務', (r) => r.key], ['狀態', (r) => r.status], ['port', (r) => r.port], ['worktree', (r) => r.worktreeBranch || '-']])}` };
  }
  if (sub === 'create') {
    const o = ctx.opts, body = o['from-running'] ? {} : o.members ? {} : await readInput(ctx);
    if (name) body.name = name;
    if (o['from-running'] && o.members) throw usage('--from-running 與 --members 不能同時使用');
    if (o.members) body.members = splitList(o.members);
    if (!body.name) throw usage('用法：devhub stack create <名稱> [--members a,b | --from-running | --file <路徑>]');
    const r = await ctx.client.request('POST', '/api/stacks', body); // 只給 name＝把目前執行中的服務存成組合（伺服器端行為）
    return { ok: true, json: { ok: true, ...r }, text: `✔ 已建立組合 ${r.name}：${r.members.join(', ')}` };
  }
  if (sub === 'update') {
    need(); const body = ctx.opts.members ? { members: splitList(ctx.opts.members) } : await readInput(ctx);
    const r = await ctx.client.request('PUT', `/api/stacks/${enc(name)}`, { name, ...body });
    return { ok: true, json: { ok: true, ...r }, text: `✔ 已更新組合 ${r.name}：${r.members.join(', ')}` };
  }
  if (sub === 'rename') {
    need(); if (!extra) throw usage('用法：devhub stack rename <舊名> <新名>');
    const cur = st.stacks[name]; if (!cur) throw new CliError(`找不到組合：${name}`);
    const r = await ctx.client.request('PUT', `/api/stacks/${enc(name)}`, { name: extra, members: cur.raw });
    return { ok: true, json: { ok: true, from: name, ...r }, text: `✔ 已將組合 ${name} 改名為 ${r.name}` };
  }
  if (sub === 'delete') {
    need(); await confirm(ctx, `刪除組合 ${name}`);
    await ctx.client.request('DELETE', `/api/stacks/${enc(name)}`); return { ok: true, json: { ok: true, name }, text: `✔ 已刪除組合 ${name}` };
  }
  if (sub === 'stop') {
    need(); const r = await ctx.client.request('POST', `/api/stacks/${enc(name)}/stop`, {});
    return { ok: r.ok, json: { ok: r.ok, ...r }, text: `${r.ok ? '✔' : '✘'} 停止 ${name}：${r.stopped.join('、') || '（無）'}${r.kept.length ? `；保留（其他組合使用中）：${r.kept.map((k) => k.key).join('、')}` : ''}${r.failed.length ? `；失敗：${r.failed.map((f) => `${f.key}（${f.error}）`).join('、')}` : ''}` };
  }
  if (sub === 'start' || sub === 'restart') {
    need(); const s = st.stacks[name]; if (!s) throw new CliError(`找不到組合：${name}`);
    const tgt = await resolveTarget(ctx, st);
    const r = await launchResolved(ctx, st, (resolutions) => ctx.client.request('POST', `/api/stacks/${enc(name)}/start`, { restart: sub === 'restart', repoWorktrees: tgt?.repo ? { [tgt.repo]: tgt.path } : undefined, resolutions }), s.members);
    if (!ctx.opts.wait) return { ok: true, json: { ok: true, accepted: true }, text: `已受理 ${name}（--no-wait，不等待）` };
    const { st: st2, job } = await waitJob(ctx, name, r.jobId, ctx.timeoutSec * Math.max(1, r.steps.length));
    return jobResult(ctx, st2, job);
  }
  throw usage('用法：devhub stack list|show|create|update|rename|delete|start|stop|restart [名稱]（devhub stack --help）');
}

/** 容器名稱 → 服務 key（英數底線連字號、英文字母開頭）。 */
const keyFromName = (n) => n.replace(/[^A-Za-z0-9_-]/g, '-').replace(/^[^A-Za-z]+/, '') || 'container';

/** git 工作樹根目錄；不在 git 內回傳 null。 */
const gitTop = (dir) => { try { return execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; } catch { return null; } };

/** 一個候選的人類可讀文字：預填設定、依據、備註、確認後的 service add 指令。 */
function suggestText(c, i) {
  const g = c.config, kv = (k, v) => (v === undefined || v === null || v === '' ? [] : [`    ${k.padEnd(13)}${typeof v === 'object' ? JSON.stringify(v) : v}`]);
  return [`[${i + 1}] ${c.key}（信心：${c.confidence}）`, ...kv('名稱', g.label), ...kv('repo', g.repo), ...kv('cwd', g.cwd), ...kv('cmd', g.cmd), ...kv('port', g.port), ...kv('path', g.path), ...kv('healthcheck', g.healthcheck), ...kv('envFile', g.envFile), ...kv('prestart', g.prestart), ...kv('env', g.env), ...kv('composeFile', g.composeFile),
    '  依據：', ...c.evidence.map((e) => `    - ${e}`), ...(c.notes.length ? ['  備註：', ...c.notes.map((n) => `    - ${n}`)] : []),
    `  使用者確認後新增：echo '${JSON.stringify(g)}' | devhub service add`].join('\n');
}

/** 唯讀：掃描專案推敲候選服務（不寫入任何設定）。devhub 沒在執行時仍可用，只是少了 repo 與既有服務的衝突資訊。 */
async function cmdServiceSuggest(ctx) {
  const o = ctx.opts;
  if (o.here && o.worktree) throw usage('--here 與 --worktree 不能同時使用');
  let st = null; try { st = await getState(ctx); } catch { /* devhub 沒在執行：仍可掃描 */ }
  const abs = o.worktree ? path.resolve(ctx.cwd, o.worktree) : ctx.cwd;
  const hit = st ? findWorktree(st.worktrees, abs) : null;
  const root = hit?.path ?? gitTop(abs) ?? abs;
  const repo = hit?.repo ?? '';
  const existing = Object.fromEntries((st?.services ?? []).map((s) => [s.key, { port: s.port, path: s.path }]));
  const registered = repo ? (st?.services ?? []).filter((s) => s.repo === repo).map((s) => s.key) : [];
  const r = suggestServices(root, { repo, existing });
  const head = [`掃描 ${r.root}${repo ? `（repo：${repo}）` : '（devhub 未回報這個目錄所屬的 repo；config 沒有 repo，新增前補上 --set repo=<專案名稱>）'}`, ...(registered.length ? [`此 repo 已登錄的服務：${registered.join('、')}`] : [])];
  const body = r.candidates.length ? r.candidates.map(suggestText) : ['沒有找到可推敲的 Web 服務（掃描 package.json、launchSettings.json、manage.py、uvicorn／Flask、compose、Procfile）'];
  const tail = r.candidates.length ? ['', '只是建議，尚未寫入任何設定：把預填值與依據給使用者看、問要不要加入與要不要修改，使用者確認後才執行 service add，再 devhub restart --here 驗證。'] : [];
  return { ok: true, json: { ok: true, ...r, registered }, text: [...head, '', ...body.flatMap((b) => [b, '']).slice(0, -1), ...tail].join('\n') };
}

/**
 * 唯讀：輸出一段可貼進專案 AGENTS.md／CLAUDE.md 的短說明（英文，給 agent 讀）。不寫任何檔案；要不要貼、貼在哪由使用者決定。
 * --here 且 devhub 在執行、目前專案有服務時列出服務 key；其餘情況輸出通用版（不列 port：port 是擁有者本機的設定，貼進共用檔案很快過期）。
 */
async function cmdAgentsHint(ctx) {
  let keys = [];
  if (ctx.opts.here) {
    try {
      const st = await getState(ctx), hit = findWorktree(st.worktrees, ctx.cwd);
      keys = hit?.repo ? st.services.filter((s) => s.repo === hit.repo && !isCtr(s)).map((s) => s.key) : [];
    } catch { /* devhub 沒在執行：輸出通用版 */ }
  }
  const text = ['## Local dev servers', '',
    `Dev servers${keys.length ? ` for this project (${keys.map((k) => `\`${k}\``).join(', ')})` : ''} are managed by devhub. To run or test the app, use the devhub skill or run \`devhub restart --here --reason "<what you test>"\`; do not start your own dev server or pick another port. \`devhub status\` shows the test URL and who holds a port, \`devhub logs <service>\` shows server output.`].join('\n');
  return { ok: true, json: { ok: true, text, services: keys }, text };
}

async function cmdService(ctx, [sub, key, ...more]) {
  const o = ctx.opts;
  if (sub === 'suggest') return cmdServiceSuggest(ctx);
  // 預設拿遮蔽版（env 值是 ***）；show --reveal 要原值，update 只給 --set 時以現有設定為底，也要原值才不會把 *** 存回
  if (o.unset?.length && sub !== 'update') throw usage('--unset 只能用於 service update');
  const patch = o.set?.length || o.unset?.length;
  const st = await getState(ctx, false, (sub === 'show' && !!o.reveal) || (sub === 'update' && !o.file && !!patch), sub === 'show');
  const need = () => { if (!key) throw usage(`用法：devhub service ${sub} <服務>`); };
  const row = (s) => ({ key: s.key, kind: s.kind || 'process', label: s.label, project: s.project, repo: s.repo, role: s.role, path: s.path, port: s.port, configured: s.configured, status: s.status });
  /** 服務參數可用 key／port／路徑／名稱；找不到時列出候選。 */
  const target = () => { need(); return resolveService(st.services, key); };
  /** JSON 輸入（--file／stdin）；只給 --set 時不讀 stdin。 */
  const input = async () => (o.file || !o.set?.length ? readInput(ctx) : {});
  if (sub === 'list') { const rows = st.services.map(row); return { ok: true, json: { ok: true, services: rows }, text: table(rows, [['key', (r) => r.key], ['專案', (r) => r.project], ['角色', (r) => r.role || '-'], ['path', (r) => r.path ?? '-'], ['port', (r) => r.port ?? '-'], ['狀態', (r) => r.status]]) }; }
  if (sub === 'show') {
    const k = target(), s = svcOf(st, k), sr = statusRow(st, s);
    return { ok: true, json: { ok: true, ...row(s), runtime: sr, conf: s.conf, expandedEnv: s.expandedEnv, envExpansionError: s.envExpansionError, revealed: !!o.reveal }, text: `${k}：${sr.status}${sr.port ? `，port ${sr.port}` : ''}${sr.pid ? `，pid ${sr.pid}` : ''}${sr.worktreeBranch ? `，worktree ${sr.worktreeBranch}` : ''}${sr.selectedWorktree ? `（選擇：${branchOf(st, sr.selectedWorktree)}）` : ''}\n${JSON.stringify(s.conf, null, 2)}${Object.keys(s.expandedEnv ?? {}).length ? `\n展開後的 env：\n${JSON.stringify(s.expandedEnv, null, 2)}` : ''}${s.envExpansionError ? `\n${s.envExpansionError}` : ''}` };
  }
  if (sub === 'add') { const r = await ctx.client.request('POST', '/api/services', applySets(await input(), o.set)); return { ok: true, json: { ok: true, ...r }, text: `✔ 已新增服務 ${r.key}` }; }
  if (sub === 'update') {
    const k = target(), base = o.file || !patch ? await readInput(ctx) : svcOf(st, k).conf;
    const r = await ctx.client.request('PUT', `/api/services/${enc(k)}`, applySets(base, o.set, o.unset));
    return { ok: true, json: { ok: true, ...r }, text: `✔ 已更新服務 ${r.key}（下次啟動生效）` };
  }
  if (sub === 'restart-at') { // 定時重啟時間：list（預設）、add、remove、set、clear；一次可給多個 HH:MM
    const k = target(), [mode = 'list', ...times] = more, cur = svcOf(st, k).conf.restartAt ?? [];
    const fmt = (l) => (l.length ? l.join('、') : '（無）');
    if (mode === 'list') {
      if (times.length) throw usage('list 不接受時間：devhub service restart-at <服務> [list|add|remove|set|clear] [HH:MM ...]');
      const next = svcOf(st, k).nextRestartAt;
      return { ok: true, json: { ok: true, key: k, restartAt: cur, nextRestartAt: next ?? null }, text: `${k} 定時重啟：${fmt(cur)}${cur.length ? (next ? `；下一次 ${new Date(next).toLocaleString()}` : '（服務未執行，不會重啟）') : ''}` };
    }
    if (!['add', 'remove', 'set', 'clear'].includes(mode)) throw usage(`未知操作：${mode}（list|add|remove|set|clear）`);
    if (mode === 'clear' && times.length) throw usage('clear 不接受時間：devhub service restart-at <服務> clear');
    const r = await ctx.client.request('PUT', `/api/services/${enc(k)}/restart-at`, { mode, ...(mode === 'clear' ? {} : { times }) });
    const note = [r.added.length && `新增 ${fmt(r.added)}`, r.removed.length && `移除 ${fmt(r.removed)}`, r.ignored.length && `${mode === 'add' ? '已存在' : '本來就沒有'}：${fmt(r.ignored)}`].filter(Boolean).join('；');
    return { ok: true, json: { ok: true, ...r }, text: `✔ ${k} 定時重啟：${fmt(r.restartAt)}${note ? `（${note}）` : ''}（已生效，不必重啟服務）` };
  }
  if (sub === 'delete') { const k = target(); await confirm(ctx, `刪除服務 ${k}（從設定檔移除）`); await ctx.client.request('DELETE', `/api/services/${enc(k)}`); return { ok: true, json: { ok: true, key: k }, text: `✔ 已刪除服務 ${k}` }; }
  if (sub === 'select') {
    const k = target(), tgt = await resolveTarget(ctx, st);
    if (!tgt) throw usage('用法：devhub service select <服務> (--worktree <路徑> | --here)');
    await ctx.client.request('POST', `/api/services/${enc(k)}/select`, { worktree: tgt.path });
    return { ok: true, json: { ok: true, key: k, worktree: tgt.path }, text: `✔ ${k} 已選擇 ${tgt.branch}（不啟停；下次 start／restart 使用）` };
  }
  if (sub === 'containers') {
    const { containers } = await ctx.client.get('/api/containers');
    return { ok: true, json: { ok: true, containers }, text: containers.length ? table(containers, [['名稱', (c) => c.name], ['映像', (c) => c.image], ['狀態', (c) => c.state], ['port', (c) => c.port ?? '-'], ['專案', (c) => c.project ?? '-']]) : '引擎上沒有任何容器' };
  }
  if (sub === 'import-container') {
    if (!key) throw usage('用法：devhub service import-container <容器名稱> [--key <key>] [--set key=value ...]');
    const { containers } = await ctx.client.get('/api/containers'), c = containers.find((x) => x.name === key);
    if (!c) throw new CliError(`引擎上找不到容器：${key}（devhub service containers 列出全部）`);
    const body = applySets({ key: o.key || keyFromName(c.name), kind: 'container', container: c.name, image: c.image, ...(c.port ? { port: c.port } : {}) }, o.set);
    const r = await ctx.client.request('POST', '/api/services', body);
    return { ok: true, json: { ok: true, ...r }, text: `✔ 已匯入容器 ${c.name} 為服務 ${r.key}` };
  }
  throw usage('用法：devhub service list|show|add|update|delete|select|suggest|restart-at|containers|import-container（devhub service --help）');
}

const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const DEP_ACTION = { linked: '連結到主 checkout', 'up-to-date': '已是最新', installed: '已安裝', kept: '保留現有', hint: '建議指令', skipped: '略過', failed: '失敗' };

/** worktree-init set --all 的輸入：`{repos:{名稱:設定}}`、直接 `{名稱:設定}`，或 `suggest --all --json` 的輸出（取各專案的 proposal；沒有建議的略過）。 */
function worktreeInitMap(j) {
  if (Array.isArray(j.repos)) return Object.fromEntries(j.repos.filter((r) => r.suggest?.proposal && (r.suggest.proposal.copy || r.suggest.proposal.deps)).map((r) => [r.repo, r.suggest.proposal]));
  return isPlainObj(j.repos) && Object.keys(j).length === 1 ? j.repos : j;
}

/** worktree 初始化：show（設定與各 worktree 的紀錄）、suggest（自動推敲，只列路徑）、set（寫入，可一次多個專案）、apply（對 worktree 手動重做）。 */
async function cmdWorktreeInit(ctx, [sub, repoArg]) {
  const o = ctx.opts;
  if (!['show', 'suggest', 'set', 'apply'].includes(sub)) throw usage('用法：devhub worktree-init show|suggest|set|apply（devhub worktree-init --help）');
  const tgt = (o.here || o.worktree) && !(o.service && sub === 'suggest') ? await resolveTarget(ctx, await getState(ctx)) : null;
  const repo = repoArg ?? o.repo ?? tgt?.repo ?? null;
  const q = (extra = '') => `/api/worktree-init?${[repo && `repo=${encodeURIComponent(repo)}`, extra].filter(Boolean).join('&')}`;
  const bullet = (list, f, max = 15) => [...list.slice(0, max).map(f), ...(list.length > max ? [`    …還有 ${list.length - max} 項`] : [])];
  if (o.service && sub === 'suggest') { // 單一服務：只看該服務 cwd 與 envFile 範圍；服務可用 key、port、路徑或名稱
    if (repoArg || o.repo || o.all || o.here || o.worktree) throw usage('--service 不能與 <專案>、--repo、--here、--worktree、--all 並用：devhub worktree-init suggest --service <服務>');
    const svcName = resolveService((await getState(ctx)).services, o.service);
    const r = await ctx.client.get(`/api/worktree-init/suggest?service=${encodeURIComponent(svcName)}`), sg = r.suggest;
    const L = [`${r.service}（${r.repo}，cwd：${sg.cwd || '.'}）${r.current ? '　目前已有服務層設定' : ''}`, `  設定檔候選 ${sg.copy.length} 個：`, ...sg.copy.map((c) => `    ${c.path}${c.from === 'envFile' ? '　（envFile）' : ''}`)];
    L.push(sg.dep ? `  相依性：${sg.dep.path || '.'}　${sg.dep.manager}（${sg.dep.lock}）${sg.dep.node ? (sg.dep.hasModules ? '　主 checkout 已安裝' : '　主 checkout 尚未安裝') : '　只提示'}` : '  相依性：沒有偵測到',
      '', `只列路徑，不讀檔案內容。確認後寫入服務：devhub service update ${r.service} --set 'worktreeInit=${JSON.stringify(sg.proposal)}'`);
    return { ok: true, json: { ok: true, ...r }, text: L.join('\n') };
  }
  if (sub === 'show' || sub === 'suggest') {
    if (sub === 'suggest' && !repo && !o.all) throw usage('用法：devhub worktree-init suggest (<專案> | --here | --all | --service <服務>)');
    const { repos } = await ctx.client.get(q(sub === 'suggest' ? 'suggest=1' : ''));
    const L = [];
    for (const r of sub === 'suggest' ? repos.filter((x) => x.services.length) : repos) { // suggest 只推敲有服務的專案
      L.push(`${r.repo}${r.configured ? '（已設定）' : '（未設定）'}　主 checkout：${r.main ?? '找不到'}`);
      if (sub === 'show') {
        if (r.configError) L.push(`  ✘ ${r.configError}`);
        if (r.config) L.push(`  copy：${r.config.copy?.join('、') || '（無）'}${r.include.length ? `；.worktreeinclude ${r.include.length} 個樣式` : ''}`, `  deps：${r.config.deps?.map((d) => `${d.path || '.'}(${d.mode})`).join('、') || '自動偵測'}`, `  run：${r.config.run?.length ? r.config.run.join(' ； ') : '（無）'}`);
        for (const sv of r.services.filter((x) => x.config)) L.push(`  服務 ${sv.key} 覆蓋：copy ${sv.config.copy?.length ?? 0} 個${sv.config.deps ? `；deps ${sv.config.deps}` : ''}${sv.config.run?.length ? `；run ${sv.config.run.length} 個` : ''}`);
        if (r.effective) L.push(`  生效（合併後）：copy ${r.effective.copy?.length ?? 0} 個；deps ${r.effective.deps?.map((d) => `${d.path || '.'}(${d.mode})`).join('、') || '自動偵測'}；run ${r.effective.runs?.length ?? 0} 個（專案層先、服務層後）`);
        for (const w of r.worktrees.filter((x) => !x.isMain)) L.push(`  ${w.branch}　${w.init ? `已初始化（複製 ${w.init.copied} 個；${Object.entries(w.init.deps).map(([d, k]) => `${d}:${k}`).join('、') || '無相依性'}${w.init.runAt ? '；run 已執行' : ''}）` : '尚未初始化'}`);
      } else if (r.suggestError) L.push(`  ✘ ${r.suggestError}`);
      else if (r.suggest) {
        const s = r.suggest;
        const dl = (d) => `    ${d.path || '.'}　${d.manager}（${d.lock}）${d.node ? (d.hasModules ? '　主 checkout 已安裝' : '　主 checkout 尚未安裝') : '　只提示'}`;
        L.push(`  設定檔候選 ${s.total} 個${s.truncated ? '（只列出部分）' : ''}${s.existingInclude ? '；已有 .worktreeinclude' : ''}`);
        L.push(`  專案層（跨多個服務共用，或在服務 cwd 之外）：copy ${s.copy.length} 個、deps ${s.deps.length} 個`, ...bullet(s.copy, (c) => `    ${c.path}`), ...bullet(s.deps, dl));
        for (const sv of s.services.filter((x) => x.proposal?.copy || x.proposal?.deps)) L.push(`  服務層 ${sv.key}（cwd：${sv.cwd || '.'}）：devhub service update ${sv.key} --set 'worktreeInit=${JSON.stringify(sv.proposal)}'`);
        if (r.configured) L.push('  已有設定：不會自動覆蓋；要改請 set（--all 需加 --overwrite）');
      }
    }
    if (sub === 'suggest' && !L.length) L.push('沒有設定服務的專案可以推敲（先新增服務）');
    if (sub === 'suggest') L.push('', '只列路徑，不讀檔案內容。專案層確認後：devhub worktree-init set <專案> --file <json>，或 set --all --file <suggest --all --json 的輸出>；服務層用上面的 service update');
    return { ok: true, json: { ok: true, repos }, text: L.join('\n') };
  }
  if (sub === 'set') {
    let body, skipped = [];
    if (o.all) {
      if (o.set?.length || o.remove || repo) throw usage('--all 只能搭配 --file／stdin 與 --overwrite');
      let map = worktreeInitMap(await readInput(ctx));
      if (!o.overwrite) {
        const cur = new Set((await ctx.client.get('/api/worktree-init')).repos.filter((r) => r.configured).map((r) => r.repo));
        skipped = Object.keys(map).filter((k) => cur.has(k));
        map = Object.fromEntries(Object.entries(map).filter(([k]) => !cur.has(k)));
      }
      if (!Object.keys(map).length) return { ok: true, json: { ok: true, repos: {}, skipped }, text: `沒有要寫入的專案${skipped.length ? `（已有設定、略過：${skipped.join('、')}；要覆蓋請加 --overwrite）` : ''}` };
      body = { repos: map };
    } else {
      if (!repo) throw usage('用法：devhub worktree-init set <專案> [--file <路徑>|stdin] [--set copy=[...] ...] | --remove | --all');
      if (o.remove) body = { repos: { [repo]: null } };
      else {
        const base = o.file || !o.set?.length ? await readInput(ctx) : ((await ctx.client.get(q())).repos[0]?.config ?? {}); // 只給 --set：以目前設定為底合併
        body = { repos: { [repo]: applySets(base, o.set) } };
      }
    }
    const r = await ctx.client.request('PUT', '/api/worktree-init', body);
    const names = Object.keys(r.repos);
    return { ok: true, json: { ok: true, repos: r.repos, skipped }, text: `✔ ${names.map((n) => (r.repos[n] === null ? `${n}（已移除）` : n)).join('、')}${skipped.length ? `；已有設定、略過：${skipped.join('、')}（--overwrite 覆蓋）` : ''}（下次在新 worktree 啟動服務時生效；現有 worktree 用 worktree-init apply）` };
  }
  if (!tgt) throw usage('用法：devhub worktree-init apply [<專案>] (--worktree <路徑> | --here) [--force]');
  if (!repo) throw usage('找不到這個 worktree 所屬的專案：請另外指定 <專案>');
  const r = await ctx.client.request('POST', `/api/worktree-init/${enc(repo)}/apply`, { worktree: tgt.path, force: !!o.force });
  const c = r.result.copy, L = [`✔ ${repo} 的 ${tgt.branch} 初始化完成（Log：${r.log}）`];
  if (c) L.push(`  複製 ${c.copied.length} 個${c.skipped.length ? `、略過 ${c.skipped.length} 個` : ''}${c.error ? `（失敗：${c.error}）` : ''}`);
  for (const d of r.result.deps ?? []) L.push(`  ${d.path || '.'}　${d.manager ?? '-'}　${DEP_ACTION[d.action] ?? d.action}${d.detail ? `（${d.detail}）` : ''}`);
  if (r.result.run) L.push(`  run 指令：執行 ${r.result.run.ran}/${r.result.run.total} 個`);
  return { ok: true, json: r, text: L.join('\n') };
}

/** 專案列：list／start／restart／stop。專案名稱或 repo 都可（repo 涵蓋其下全部專案列）。 */
async function cmdProject(ctx, [sub, arg]) {
  const st = await getState(ctx);
  const names = [...new Set(st.services.map((s) => s.project))];
  if (sub === 'list') {
    const rows = names.map((p) => { const ss = st.services.filter((s) => s.project === p); return { project: p, repo: ss[0].repo, services: ss.map((s) => s.key), running: ss.filter((s) => s.status === 'running').length }; });
    return { ok: true, json: { ok: true, projects: rows }, text: table(rows, [['專案', (r) => r.project], ['repo', (r) => r.repo ?? '-'], ['執行中', (r) => `${r.running}/${r.services.length}`], ['服務', (r) => r.services.join(', ')]]) };
  }
  if (!['start', 'restart', 'stop'].includes(sub) || !arg) throw usage('用法：devhub project list|start|restart|stop <專案|repo>（devhub project --help）');
  const low = arg.toLowerCase();
  let hit = names.filter((p) => p.toLowerCase() === low);
  if (!hit.length) hit = [...new Set(st.services.filter((s) => (s.repo || '').toLowerCase() === low).map((s) => s.project))];
  if (!hit.length) throw new CliError(`找不到專案或 repo：${arg}。已知專案：${names.join('、')}`);
  const tgt = await resolveTarget(ctx, st);
  return projectOp(ctx, sub, st, hit, tgt);
}

async function cmdWorktrees(ctx) {
  const st = await getState(ctx, !!ctx.opts.refresh), repo = ctx.opts.repo;
  if (repo && !st.worktrees[repo]) throw new CliError(`找不到 repo：${repo}（已知：${Object.keys(st.worktrees).join('、') || '無'}）`);
  const wts = Object.fromEntries(Object.entries(st.worktrees).filter(([r]) => !repo || r === repo));
  if (ctx.opts.details) { // 每個 repo 各查一次未提交變更與最後 commit 時間（較慢，只在要求時查）
    if (!repo) throw usage('--details 需要搭配 --repo <名稱>');
    const d = new Map((await ctx.client.get(`/api/worktree-details?repo=${encodeURIComponent(repo)}`)).worktrees.map((x) => [x.path, x]));
    wts[repo] = wts[repo].map((w) => ({ ...w, dirty: d.get(w.path)?.dirty ?? null, lastCommitAt: d.get(w.path)?.lastCommitAt ?? null }));
  }
  const lockOf = new Map((st.locks ?? []).map((l) => [l.path, l]));
  for (const r of Object.keys(wts)) wts[r] = wts[r].map((w) => (lockOf.has(w.path) ? { ...w, lock: lockOf.get(w.path) } : w));
  const extra = (w) => [w.lock && `已鎖定：${w.lock.reason || '未提供原因'}`, w.dirty && '有未提交變更', w.lastCommitAt && `最後 commit ${new Date(w.lastCommitAt).toLocaleString()}`].filter(Boolean).map((x) => `  ${x}`).join('');
  return { ok: true, json: { ok: true, worktrees: wts, orcaError: st.orcaError, worktreeSource: st.worktreeSource }, text: Object.entries(wts).map(([r, l]) => `${r}\n${l.map((w) => `  ${w.branch}${w.isMain ? '（主）' : ''}  ${w.path}${extra(w)}`).join('\n')}`).join('\n') };
}

const SOURCE_LABEL = { orca: 'Orca', config: 'repos', discovered: '自動探索（未存進清單）' };
/** repo 清單：list（預設）、add [路徑] [--name]、remove <名稱>。自動探索的 repo 存進設定檔的 repos 後才是長期清單。 */
async function cmdRepo(ctx, [sub = 'list', arg]) {
  if (sub === 'list') {
    const r = await ctx.client.get('/api/repos');
    const L = r.repos.map((x) => `${x.name}${x.name === r.current?.name ? '（目前）' : ''}　${SOURCE_LABEL[x.source] ?? x.source}　${x.path}`);
    if (!r.current) L.push(`目前目錄不在任何 repo 內：${ctx.cwd}`);
    else if (!r.current.saved) L.push(`目前的 repo ${r.current.name} 還沒存進 repos：devhub repo add`);
    return { ok: true, json: { ok: true, ...r }, text: L.join('\n') || '沒有任何 repo' };
  }
  if (sub === 'add') {
    const dir = path.resolve(ctx.cwd, arg ?? '.');
    const r = await ctx.client.request('POST', '/api/repos', { path: dir, ...(ctx.opts.name ? { name: ctx.opts.name } : {}) });
    return { ok: true, json: r, text: r.existed ? `${r.name} 已在 repos（${r.path}）` : `✔ 已加入 repos：${r.name} → ${r.path}` };
  }
  if (sub === 'remove' && arg) {
    const r = await ctx.client.request('DELETE', `/api/repos/${enc(arg)}`);
    return { ok: true, json: { ok: true, name: r.name }, text: `✔ 已從 repos 移除 ${r.name}` };
  }
  throw usage('用法：devhub repo list|add [路徑] [--name <名稱>]|remove <名稱>（devhub repo --help）');
}

async function cmdAudit(ctx) {
  const o = ctx.opts, q = new URLSearchParams({ limit: String(o.limit === undefined ? 50 : intOpt(o.limit, 'limit', 1)) });
  if (o.actor) q.set('actor', o.actor);
  if (o.service) q.set('target', o.service);
  if (o.since) q.set('since', o.since);
  const { entries } = await ctx.client.get(`/api/audit?${q}`);
  return { ok: true, json: { ok: true, entries }, text: entries.map((e) => `${e.ts}  ${e.actor}  ${e.action}${e.target || e.services?.length ? ` ${e.target || e.services.join(',')}` : ''}${e.worktree ? ` @${path.basename(e.worktree)}` : ''}  ${e.result === 'ok' ? 'ok' : `FAIL ${e.error || ''}`}  ${e.ms}ms`).join('\n') };
}

// ----- devhub 伺服器本身（server 指令；不經管理 API，伺服器沒在執行時也能用） -----
const serverCtx = (ctx) => ({ port: managementPort(ctx.env), paths: serverPaths(ctx.env), p: plat });
const cliInfo = () => ({ root: ROOT, version: readVersion(ROOT), ...readRelease(ROOT), coreHash: (() => { try { return coreHash(ROOT); } catch { return null; } })(), hash: (() => { try { return hashSource(ROOT); } catch { return null; } })() });
/** 本 CLI 相對執行中伺服器的版本關係（newer／same／older／unknown）。 */
const relationOf = (st, cli) => { const c = st.version ? compareSemver(cli.version, st.version) : null; return c == null ? 'unknown' : c > 0 ? 'newer' : c < 0 ? 'older' : 'same'; };
const serverErr = (e) => (e instanceof ServerError ? new CliError(e.message, e.kind === 'busy' ? EXIT.BUSY : e.kind === 'unknown' ? EXIT.UNKNOWN : e.kind === 'down' ? EXIT.DOWN : EXIT.FAIL) : e);
const via = (managed) => (managed ? '' : '（非 server 指令啟動）');

async function serverStatus(ctx) {
  const sc = serverCtx(ctx), st = await inspectServer({ port: sc.port, file: sc.paths.file, p: sc.p, runtimeDir: sc.paths.runtime, roots: [ROOT] }), cli = cliInfo(), autoStart = readAutoStart(sc.paths.config);
  if (st.unknown) throw new CliError(unknownMessage(st), EXIT.UNKNOWN);
  if (st.occupied) throw new CliError(`port ${sc.port} 被非 devhub 的程序占用${st.pid ? `（pid ${st.pid}${st.holder ? `，${st.holder}` : ''}）` : ''}`, EXIT.BUSY);
  if (!st.running) {
    const hint = autoStart ? '' : '；啟動：devhub server start';
    return { ok: false, code: EXIT.DOWN, json: { ok: false, running: false, port: sc.port, autoStart, error: `devhub 未在執行（127.0.0.1:${sc.port}）` }, text: `devhub 未在執行（127.0.0.1:${sc.port}）${hint}` };
  }
  const info = updateInfo(st, cli, plat), hint = info?.message, uptimeSec = st.startedAt ? Math.floor((Date.now() - st.startedAt) / 1000) : null;
  const text = [`devhub 執行中${via(st.managed)}`, `pid      ${st.pid ?? '未知'}`, `sourceRoot  ${st.sourceRoot ?? st.root ?? '未知'}`, `runtimeRoot ${st.runtimeRoot ?? st.root ?? '未知'}`, `version  ${st.version ?? '未知'}`, `core     ${st.coreVersion ?? '未知（舊版伺服器）'}（api ${st.apiVersion ?? '未知'}）`, `uptime   ${uptimeSec == null ? '未知' : formatElapsed(uptimeSec * 1000)}`, `autoStart ${autoStart ? 'on' : 'off'}`, ...(hint ? [`提示：${hint}`] : [])].join('\n');
  return { ok: true, json: { ok: true, running: true, managed: st.managed, port: sc.port, pid: st.pid, root: st.root, sourceRoot: st.sourceRoot, runtimeRoot: st.runtimeRoot, version: st.version, coreVersion: st.coreVersion ?? null, startedAt: st.startedAt, uptimeSec, autoStart, cli, updateAvailable: !!info?.restart, ...(info ? { relation: info.relation, hint } : { relation: relationOf(st, cli) }) }, text };
}

const startText = (r) => [r.already ? `✔ devhub 已在執行${via(r.managed)}：pid ${r.pid ?? '未知'}，root ${r.root ?? '未知'}，version ${r.version ?? '未知'}` : `✔ 已啟動 devhub：pid ${r.pid}，http://127.0.0.1:${r.port}（log：${r.log}${r.runtimeRoot && r.sourceRoot && r.runtimeRoot !== r.sourceRoot ? `；執行複本：${r.runtimeRoot}` : ''}）`, ...r.notes.map((n) => `⚠ ${n}（管理 API 仍可使用）`)].join('\n');

async function serverStart(ctx) {
  const sc = serverCtx(ctx);
  const r = await startServer({ ...sc, env: ctx.env, copy: ctx.opts.copy !== false, timeoutMs: ctx.opts.timeout === undefined ? undefined : ctx.timeoutSec * 1000 }).catch((e) => { throw serverErr(e); });
  const info = r.already ? updateInfo({ running: true, managed: r.managed, root: r.root, sourceRoot: r.sourceRoot, runtimeRoot: r.runtimeRoot, version: r.version }, cliInfo(), plat) : null;
  return { ok: true, json: { ok: true, ...r, ...(info ? { relation: info.relation, hint: info.message } : {}) }, text: startText(r) + (info ? `\n提示：${info.message}` : '') };
}

async function serverStop(ctx) {
  const sc = serverCtx(ctx);
  const r = await stopServer(sc).catch((e) => { throw serverErr(e); });
  return { ok: true, json: { ok: true, ...r }, text: r.stopped ? `✔ 已停止 devhub（pid ${r.pid}${r.forced ? '，強制結束' : ''}）；它管理的服務維持原狀` : 'devhub 未在執行' };
}

async function serverRestart(ctx) {
  // 用比執行中舊的 CLI 重啟會把伺服器降版（例如 clone 的舊版 CLI 蓋掉 plugin 新版），預設拒絕
  if (!ctx.opts['force-older']) {
    const sc = serverCtx(ctx), st = await inspectServer({ port: sc.port, file: sc.paths.file, p: sc.p, runtimeDir: sc.paths.runtime, roots: [ROOT] }).catch(() => null);
    if (st?.running && relationOf(st, cliInfo()) === 'older') throw new CliError(`本 CLI（${readVersion(ROOT)}，${ROOT}）比執行中的 devhub（${st.version}）舊，restart 會把伺服器降版，已拒絕；確定要降版才加 --force-older`, EXIT.FAIL);
  }
  const stopped = await serverStop(ctx), started = await serverStart(ctx);
  return { ok: true, json: { ...started.json, restarted: stopped.json.stopped }, text: `${stopped.text}\n${started.text}` };
}

async function serverAutostart(ctx, [v]) {
  const { paths } = serverCtx(ctx);
  if (v === undefined) { const on = readAutoStart(paths.config); return { ok: true, json: { ok: true, autoStart: on }, text: `autoStart ${on ? 'on' : 'off'}` }; }
  if (!['on', 'off'].includes(v)) throw usage('用法：devhub server autostart [on|off]');
  try { setAutoStart(paths.config, v === 'on'); } catch (e) { throw serverErr(e); }
  return { ok: true, json: { ok: true, autoStart: v === 'on' }, text: v === 'on' ? '✔ autoStart 已開啟：plugin 的 SessionStart hook 會在 agent session 開始、devhub 未執行時自動啟動它' : '✔ autoStart 已關閉：只提示，不自動啟動' };
}

/** server token：管理 API 的選用 token（server.requireToken，預設 off）。on／off 直接寫設定檔，伺服器每個請求重讀，立即生效。 */
async function serverToken(ctx, [v]) {
  const { paths } = serverCtx(ctx), file = tokenFile(ctx.env), port = managementPort(ctx.env);
  const on = readServerSetting(paths.config, 'requireToken') === true;
  const url = () => `http://127.0.0.1:${port}/?token=${readToken(file) ?? ensureToken(file)}`;
  try {
    if (v === undefined || v === 'status') return { ok: true, json: { ok: true, requireToken: on, tokenFile: file, tokenExists: readToken(file) !== null }, text: `token ${on ? 'on' : 'off'}${on ? `（${file}）` : '：預設關閉；啟用 devhub server token on'}` };
    if (v === 'on') {
      setServerSetting(paths.config, 'requireToken', true);
      ensureToken(file);
      return { ok: true, json: { ok: true, requireToken: true, tokenFile: file }, text: `✔ 管理 API token 已啟用（token 檔 ${file}，0600）：CLI／MCP／plugin 自動讀檔；網頁請用 devhub server token url 取得登入網址；用 curl 呼叫請帶標頭 X-Devhub-Token（內容是該檔）` };
    }
    if (v === 'off') {
      setServerSetting(paths.config, 'requireToken', false);
      fs.rmSync(file, { force: true });
      return { ok: true, json: { ok: true, requireToken: false }, text: '✔ 管理 API token 已關閉，token 檔已刪除（瀏覽器裡舊的 cookie 不再被檢查）' };
    }
    if (v === 'regenerate') {
      generateToken(file);
      return { ok: true, json: { ok: true, requireToken: on, tokenFile: file, regenerated: true }, text: `✔ 已重新產生 token（舊 token 與瀏覽器 cookie 立即失效）${on ? '；網頁請重新用 devhub server token url 登入' : '；目前未啟用（devhub server token on）'}` };
    }
    if (v === 'url') return { ok: true, json: { ok: true, url: url() }, text: url() };
  } catch (e) { throw serverErr(e); }
  throw usage('用法：devhub server token [status|on|off|regenerate|url]');
}

/** server proxy-admin：代理網域的 /devhub/ 管理入口開關（server.adminViaProxy，預設 on；off＝回 404，只能用 127.0.0.1）。 */
async function serverProxyAdmin(ctx, [v]) {
  const { paths } = serverCtx(ctx), on = readServerSetting(paths.config, 'adminViaProxy') !== false;
  if (v === undefined) return { ok: true, json: { ok: true, adminViaProxy: on }, text: `proxy-admin ${on ? 'on' : 'off'}` };
  if (!['on', 'off'].includes(v)) throw usage('用法：devhub server proxy-admin [on|off]');
  try { setServerSetting(paths.config, 'adminViaProxy', v === 'on'); } catch (e) { throw serverErr(e); }
  return { ok: true, json: { ok: true, adminViaProxy: v === 'on' }, text: v === 'on' ? '✔ 代理網域的 /devhub/ 管理入口已開啟' : '✔ 代理網域的 /devhub/ 管理入口已關閉（回 404）；請用 http://127.0.0.1:4999 開啟管理介面' };
}

/** server restore：devhub 伺服器啟動時恢復「沒被主動停止、程序卻已不在」的服務（重開機、被 OOM 殺掉都算；設定名稱 server.restoreOnBoot 沿用舊名，預設 off）；查詢時附上這次啟動的恢復結果（舊版伺服器的報告沒有 trigger 與只含 skipped：沿用重開機語意並保留「原本就在執行」）。 */
async function serverRestore(ctx, [v]) {
  const { paths, port } = serverCtx(ctx);
  if (v === undefined) {
    const on = readServerSetting(paths.config, 'restoreOnBoot') === true;
    const last = await httpGetJson(port, '/api/state', 3000, ctx.env).then((r) => r.json?.restore ?? null, () => null); // 伺服器沒在執行就只回設定
    const lines = last ? [last.state === 'running' ? `本次啟動後恢復中：${last.keys.join('、')}` : `本次啟動後的恢復結果（${last.trigger === 'start' ? '程序已不在' : '重開機'}）：`, ...last.results.map((x) => `  ${x.ok ? '✔' : '✖'} ${x.key}${x.skipped ? '（原本就在執行）' : ''}${x.error ? `：${x.error}` : ''}`)] : [];
    return { ok: true, json: { ok: true, restoreOnBoot: on, lastRestore: last }, text: [`restore ${on ? 'on' : 'off'}`, ...lines].join('\n') };
  }
  if (!['on', 'off'].includes(v)) throw usage('用法：devhub server restore [on|off]');
  try { setServerSetting(paths.config, 'restoreOnBoot', v === 'on'); } catch (e) { throw serverErr(e); }
  return { ok: true, json: { ok: true, restoreOnBoot: v === 'on' }, text: v === 'on' ? '✔ 已開啟：devhub 啟動時，恢復沒被主動停止、程序卻已不在的服務（重開機、被系統結束都適用；devhub 本身不會開機自動啟動）' : '✔ 已關閉：devhub 啟動時不自動恢復任何服務' };
}

async function cmdServer(ctx, [sub, ...rest]) {
  const subs = { status: serverStatus, start: serverStart, stop: serverStop, restart: serverRestart, autostart: (c) => serverAutostart(c, rest), restore: (c) => serverRestore(c, rest), token: (c) => serverToken(c, rest), 'proxy-admin': (c) => serverProxyAdmin(c, rest) };
  if (!subs[sub]) throw usage('用法：devhub server start|stop|restart|status|autostart [on|off]|restore [on|off]|token [on|off|regenerate|url]|proxy-admin [on|off]');
  return subs[sub](ctx);
}

const PLUGIN_NAMES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', orca: 'Orca', clone: 'git clone' };

const manualSteps = (a) => (a.hint === 'app' ? '在 Claude App 用 /plugin 安裝（沒有 claude 指令）' : `找不到指令，請手動：${a.cmds.join(' && ')}`);

/** devhub plugin list：各 agent 已安裝的 devhub plugin（版本、是否為伺服器使用中的來源、是否落後、能不能代為更新），以及有環境但還沒安裝的。 */
async function pluginList(ctx) {
  const r = await ctx.client.get('/api/plugins');
  const rows = [...r.agents, ...(r.missing ?? []).map((a) => ({ ...a, missing: true }))]; // 舊版伺服器沒有 missing
  const text = rows.length ? table(rows, [['agent', (a) => a.id], ['版本', (a) => a.version ?? '—'], ['狀態', (a) => (a.missing ? '未安裝' : [a.current ? '伺服器使用中' : '', a.behind ? `落後（最新 ${r.latest}）` : '最新'].filter(Boolean).join('、'))], ['安裝／更新方式', (a) => (a.missing ? (a.canInstall ? `devhub plugin install ${a.id}` : manualSteps(a)) : a.canUpdate ? a.cmds.join(' && ') : a.hint === 'app' ? '在 Claude App 用 /plugin 更新（沒有 claude 指令）' : manualSteps(a))]]) : '沒有偵測到任何 devhub plugin，也沒有偵測到支援的 agent。';
  return { ok: true, json: { ok: true, ...r }, text };
}

/**
 * devhub plugin update：代為執行各 agent 的官方更新指令（需 --yes 或互動確認）。agent 名稱省略時要加 --all（所有落後且能更新的）。
 * 完成後若伺服器使用的來源已更新，提示 devhub server restart；失敗時列出原因與手動步驟（exit 1）。
 */
async function pluginUpdate(ctx, ids) {
  const all = !!ctx.opts.all;
  if (!all && !ids.length) throw usage('用法：devhub plugin update <claude|codex|antigravity|orca|clone ...> | --all [--yes]');
  const st = await ctx.client.get('/api/plugins');
  const unknown = all ? [] : ids.filter((i) => !st.agents.some((a) => a.id === i));
  if (unknown.length) throw new CliError(`沒有偵測到 ${unknown.join('、')} 的 devhub plugin（已偵測：${st.agents.map((a) => a.id).join('、') || '無'}；見 devhub plugin list）`, EXIT.FAIL);
  const targets = all ? st.agents.filter((a) => a.behind && a.canUpdate) : ids.map((i) => st.agents.find((a) => a.id === i));
  if (all && !targets.length) return { ok: true, json: { ok: true, updated: [], nothing: true }, text: '沒有需要更新的 plugin（都已是最新，或缺少更新用的指令）。' };
  const what = `將代為執行官方更新指令（不修改任何 agent 的設定檔）：\n${targets.map((a) => `  ${PLUGIN_NAMES[a.id] ?? a.id}：${a.cmds.join(' && ')}`).join('\n')}\n`;
  if (ctx.opts['dry-run']) return { ok: true, json: { ok: true, dryRun: true, targets: targets.map((a) => ({ id: a.id, cmds: a.cmds })) }, text: `（dry-run）${what}未執行。` };
  await confirm(ctx, what.trimEnd());
  const job = await runPluginJob(ctx, 'update', all ? { all: true } : { agents: ids });
  const fails = job.agents.filter((a) => a.state === 'fail'), srcOk = job.agents.some((a) => a.id === st.source && a.state === 'ok' && !a.unchanged); // 指令成功但版本沒變：沒有新版可換，不提示重啟
  const lines = job.agents.map((a) => [`${a.state === 'ok' ? '✔' : '✘'} ${PLUGIN_NAMES[a.id]}：${a.from}${a.to && a.to !== a.from ? ` → ${a.to}` : ''}${a.unchanged ? '（指令成功但版本沒變：來源還沒有新版，稍後再試）' : ''}`, ...stepLines(a), ...failLines(a, st.agents)].join('\n'));
  const tailMsg = srcOk ? '伺服器使用的來源已更新：執行 devhub server restart 換上新版（只重啟 devhub，服務不受影響）。' : fails.length ? '' : '伺服器使用的來源沒有變，不需重啟。';
  return { ok: !fails.length, ...(fails.length ? { code: EXIT.FAIL } : {}), json: { ok: !fails.length, job, restartServer: srcOk }, text: [...lines, tailMsg].filter(Boolean).join('\n') };
}

/** 啟動安裝／更新工作並等它結束。 */
async function runPluginJob(ctx, action, body) {
  await ctx.client.request('POST', `/api/plugins/${action}`, body);
  let job = null;
  for (const t0 = Date.now(); job?.state !== 'done';) {
    if (Date.now() - t0 > 20 * 60_000) throw new CliError('等待逾時（20 分鐘）；用 devhub plugin list 確認狀態', EXIT.FAIL);
    await new Promise((r) => setTimeout(r, 1000));
    job = (await ctx.client.get('/api/plugins')).job;
  }
  return job;
}

/** 逐步結果；失敗的步驟附輸出尾端，要使用者核准時整段附上（核准指令在裡面）。 */
const stepLines = (a) => a.steps.map((s) => `    ${s.state === 'ok' ? '✔' : '✘'} ${s.cmd}${s.state === 'fail' && s.output ? `\n${s.output.split('\n').slice(a.needsApproval ? 0 : -6).map((l) => `      ${l}`).join('\n')}` : ''}`);
const failLines = (a, items) => {
  if (a.state !== 'fail') return [];
  const cmds = () => (items.find((x) => x.id === a.id)?.cmds ?? []).join(' && ');
  if (a.needsApproval && a.approval === null) return [`    需要你核准，但無法完整讀取權限清單：在終端機執行 ${cmds()}，看過權限後再執行它印出的 --approve 指令`];
  if (a.needsApproval) return ['    需要你核准（CLI 不會代為核准）：看過上面列出的權限後，在終端機執行它印出的 --approve 指令，或到管理介面重做一次安裝／更新、按下核准'];
  return [`    失敗：${a.error}；請手動執行：${cmds()}`];
};

/**
 * devhub plugin install：把 devhub plugin 裝進本機有、但還沒安裝的 agent（需 --yes 或互動確認）。--all 是所有找得到指令的。
 * 需要使用者另外核准權限的（Orca）只回報下一步，不代為核准（exit 1）。
 */
async function pluginInstall(ctx, ids) {
  const all = !!ctx.opts.all;
  if (!all && !ids.length) throw usage('用法：devhub plugin install <claude|codex|antigravity|orca ...> | --all [--yes]');
  const st = await ctx.client.get('/api/plugins');
  if (!st.missing) throw new CliError('執行中的 devhub 伺服器版本太舊，不支援安裝；先執行 devhub server restart', EXIT.FAIL);
  const unknown = all ? [] : ids.filter((i) => !st.missing.some((a) => a.id === i));
  if (unknown.length) throw new CliError(`${unknown.join('、')} 不能安裝：已經裝了，或這台沒有偵測到（可安裝：${st.missing.map((a) => a.id).join('、') || '無'}；見 devhub plugin list）`, EXIT.FAIL);
  const targets = all ? st.missing.filter((a) => a.canInstall) : ids.map((i) => st.missing.find((a) => a.id === i));
  if (all && !targets.length) return { ok: true, json: { ok: true, installed: [], nothing: true }, text: '沒有可安裝的 plugin（偵測到的 agent 都已安裝，或缺少安裝用的指令）。' };
  const what = `將代為執行官方安裝指令：\n${targets.map((a) => `  ${PLUGIN_NAMES[a.id] ?? a.id}：${a.cmds.join(' && ')}`).join('\n')}\n`;
  if (ctx.opts['dry-run']) return { ok: true, json: { ok: true, dryRun: true, targets: targets.map((a) => ({ id: a.id, cmds: a.cmds })) }, text: `（dry-run）${what}未執行。` };
  await confirm(ctx, what.trimEnd());
  const job = await runPluginJob(ctx, 'install', all ? { all: true } : { agents: ids });
  const ok = job.agents.every((a) => a.state === 'ok');
  const lines = job.agents.map((a) => [`${a.state === 'ok' ? '✔' : '✘'} ${PLUGIN_NAMES[a.id]}${a.to ? `：${a.to}` : ''}`, ...stepLines(a), ...failLines(a, st.missing)].join('\n'));
  return { ok, ...(ok ? {} : { code: EXIT.FAIL }), json: { ok, job }, text: [...lines, job.agents.some((a) => a.state === 'ok') ? '新開的 agent session 才會載入 plugin。' : ''].filter(Boolean).join('\n') };
}

/** devhub plugin：自動更新設定與遠端版本檢查（只動 Claude Code 使用者設定與 devhub 設定目錄的快取）。 */
async function cmdPlugin(ctx, [sub, v, ...more]) {
  if (sub === 'list') return pluginList(ctx);
  if (sub === 'install') return pluginInstall(ctx, [v, ...more].filter(Boolean));
  if (sub === 'update') return pluginUpdate(ctx, [v, ...more].filter(Boolean));
  let info;
  try { info = localInfo(PLUGIN_ROOT); } catch (e) { throw new CliError(`讀不到 plugin manifest：${e.message}`, EXIT.FAIL); }
  if (sub === 'check') {
    if (info.isClone) return { ok: true, json: { ok: true, local: info.version, skipped: 'clone' }, text: `這是 git clone（版本 ${info.version}），不比對遠端；用 git pull 更新。` };
    const r = await refreshCheck({ env: ctx.env, info }), legacy = legacyMarketplace(ctx.env), migrate = legacy ? `\n${migrateText(legacy)}` : '';
    if (r.error) return { ok: false, code: EXIT.FAIL, json: { ok: false, local: r.local, error: r.error, failures: r.failures, ...(legacy ? { legacySource: legacy } : {}) }, text: `✘ 無法取得遠端版本：${r.error}（本機 ${r.local}；常見原因：連不上 GitHub（網路或 proxy））${migrate}` };
    const newer = noticeFrom({ remote: r.remote }, r.local);
    const local = readRelease(PLUGIN_ROOT), restart = newer ? coreDiffers(local, r.remoteRelease) : null, migrates = newer && needsMigration(local, r.remoteRelease);
    const lang = ctx.opts.lang === 'en' ? 'en' : 'zh', changes = newer ? changesBetween(r.remoteChangelog?.[lang], r.local, r.remote).map(describeChange) : [];
    const changeText = changes.length ? `\n更新內容：\n${changes.map((c) => `  ${c.version}${c.date ? ` (${c.date})` : ''}\n${c.titles.map((t) => `    - ${t}`).join('\n')}`).join('\n')}\n完整更新紀錄：${lang === 'en' ? 'https://devhub.vantist.dev/en/changelog/' : 'https://devhub.vantist.dev/changelog/'}` : '';
    return { ok: true, json: { ok: true, local: r.local, remote: r.remote, updateAvailable: !!newer, ...(newer ? { restart: restart ? 'server' : 'none', migrates, changes } : {}), ...(legacy ? { legacySource: legacy } : {}) }, text: (newer ? `有新版 ${r.remote}（目前 ${r.local}）：${UPDATE_CMD}\n重開 Claude Code 後套用；${restartText(restart, migrates)}。${changeText}` : `已是最新（${r.local}）。`) + migrate };
  }
  if (sub === 'autoupdate') {
    const file = claudeSettingsPath(ctx.env);
    if (v === undefined) {
      let cur = null;
      try { cur = autoUpdateOf(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { if (e.code !== 'ENOENT') throw new CliError(`讀不到 ${file}：${e.message}`, EXIT.FAIL); }
      return { ok: true, json: { ok: true, file, autoUpdate: cur }, text: `Claude Code autoUpdate：${cur === true ? 'on' : cur === false ? 'off' : '未設定（預設關閉）'}（${file}）` };
    }
    if (!['on', 'off'].includes(v)) throw usage('用法：devhub plugin autoupdate [on|off] [--dry-run]');
    let r;
    try { r = setAutoUpdate({ file, info, on: v === 'on', apply: !ctx.opts['dry-run'] }); } catch (e) { throw new CliError(e.message, EXIT.FAIL); }
    const text = !r.changed ? `${file} 已是 autoUpdate ${v}，沒有變更。`
      : ctx.opts['dry-run'] ? `（dry-run）將在 ${file} 設定 extraKnownMarketplaces.devhub.autoUpdate = ${v === 'on'}，未寫入。`
      : `✔ 已在 ${file} 設定 extraKnownMarketplaces.devhub.autoUpdate = ${v === 'on'}${r.backup ? `\n  備份：${r.backup}` : ''}\n  下次啟動 Claude Code 生效；若已用 marketplace add 加入過，只改了 autoUpdate，其餘設定保留。`;
    return { ok: true, json: { ok: true, file, changed: r.changed, applied: r.applied, backup: r.backup, autoUpdate: v === 'on' }, text };
  }
  throw usage('用法：devhub plugin check [--lang zh|en] | list | update [claude|codex|antigravity|orca|clone ...] [--all] [--yes] | autoupdate [on|off] [--dry-run]');
}

// ---------- AI 建議（預設關閉；需啟用並同意授權說明） ----------
const AI_IDS = ['claude', 'codex', 'antigravity'];
const aiAgentText = (a) => `${PLUGIN_NAMES[a.id]}（${a.installed ? `${a.cli}${a.version ? ` ${a.version}` : ''}${a.mcpIsolation === false ? '；無法隔離 MCP，不使用' : a.supported ? '' : `；版本不支援：缺 ${a.missing.join('、')}`}` : '未安裝'}${a.consented ? '；已授權' : ''}）`;
function aiAgentOpt(ctx) {
  const a = ctx.opts.agent;
  if (a !== undefined && !AI_IDS.includes(a)) throw usage(`--agent 只能是 ${AI_IDS.join('、')}`);
  return a;
}
/** devhub ai ask 的文字結果：說明、步驟、建議的設定變更（只是建議，未寫入）。 */
export function aiResultText(job) {
  if (!job.ok) return `✘ ${job.error}`;
  const r = job.result;
  const changes = r.changes.map((c, i) => `  [${i + 1}] ${c.target === 'service' ? '服務' : '組合'} ${c.key}（${c.action === 'add' ? '新增' : '修改'}）${c.reason ? `：${c.reason}` : ''}
      ${JSON.stringify(c.value)}`);
  return [r.summary, ...(r.steps.length ? ['', '步驟：', ...r.steps.map((x, i) => `  ${i + 1}. ${x}`)] : []),
    ...(changes.length ? ['', '建議的設定變更（尚未寫入）：', ...changes, '', '使用者確認後才套用：服務用 devhub service add／update，組合用 devhub stack create／update（或在管理介面的 AI 建議面板按「套用」）。'] : []),
    ...(r.rejected.length ? ['', `已略過 ${r.rejected.length} 項不合法的建議：${r.rejected.map((x) => `${x.key || '?'}（${x.reason}）`).join('、')}`] : [])].join('\n');
}
/** --history <檔案|->：前幾輪對話 [{question, answer}]（舊到新）；長度與遮蔽由伺服器處理。 */
async function aiHistoryOpt(ctx) {
  const f = ctx.opts.history;
  if (f === undefined) return undefined;
  let raw = '';
  if (f === '-') { for await (const c of ctx.stdin) raw += c; }
  else { try { raw = fs.readFileSync(path.resolve(ctx.cwd, f), 'utf8'); } catch (e) { throw usage(`讀不到 ${f}：${e.message}`); } }
  let h; try { h = JSON.parse(raw); } catch (e) { throw usage(`--history 的 JSON 無效：${e.message}`); }
  if (!Array.isArray(h) || !h.every((x) => x && typeof x.question === 'string' && (x.answer === undefined || typeof x.answer === 'string'))) throw usage('--history 必須是 [{"question": "…", "answer": "…"}] 的陣列（舊到新）');
  return h;
}
async function cmdAi(ctx, [sub, ...rest]) {
  if (sub === 'status' || sub === undefined) {
    const r = await ctx.client.get('/api/ai');
    const text = [`AI 建議：${r.enabled ? '已啟用' : '未啟用'}；使用 ${PLUGIN_NAMES[r.agent]}${r.source && AI_IDS.includes(r.source) ? `（啟動 devhub 的是 ${PLUGIN_NAMES[r.source]}）` : ''}`, ...r.agents.map((a) => `  ${a.id === r.agent ? '*' : ' '} ${aiAgentText(a)}`),
      ...(r.requireToken ? [] : ['  建議啟用 devhub server token on：管理 API 預設不需 token，同機的其他程序也能呼叫 AI 建議（會消耗 agent 額度）。'])].join('\n');
    return { ok: true, json: { ok: true, ...r }, text };
  }
  if (sub === 'enable') {
    const st = await ctx.client.get('/api/ai'), agent = aiAgentOpt(ctx) ?? st.agent;
    const a = st.agents.find((x) => x.id === agent);
    if (!a?.consented) await confirm(ctx, `啟用 AI 建議並授權使用 ${PLUGIN_NAMES[agent]}：\n${st.consentPoints.map((p) => `  - ${p}`).join('\n')}\n`);
    const r = await ctx.client.request('POST', '/api/ai/settings', { enabled: true, agent, ...(a?.consented ? {} : { consent: true }) });
    return { ok: true, json: { ok: true, ...r }, text: `✔ AI 建議已啟用，使用 ${PLUGIN_NAMES[agent]}${a?.installed ? '' : `（尚未偵測到 ${agent === 'antigravity' ? 'agy' : agent} 指令，請先安裝）`}` };
  }
  if (sub === 'disable') {
    const r = await ctx.client.request('POST', '/api/ai/settings', { enabled: false });
    return { ok: true, json: { ok: true, ...r }, text: '✔ AI 建議已關閉（授權保留；撤銷用 devhub ai revoke）' };
  }
  if (sub === 'revoke') {
    const agent = aiAgentOpt(ctx);
    const r = await ctx.client.request('POST', '/api/ai/settings', { revoke: true, ...(agent ? { agent } : {}) });
    return { ok: true, json: { ok: true, ...r }, text: `✔ 已撤銷 ${PLUGIN_NAMES[agent ?? r.agent]} 的授權${r.enabled ? '' : '；AI 建議已關閉'}` };
  }
  if (sub === 'ask') {
    const o = ctx.opts, question = rest.join(' ').trim();
    if (!question) throw usage('用法：devhub ai ask "<問題>" [--service <服務> | --stack <組合> | --proxy] [--here | --worktree <路徑>] [--history <檔案|->] [--agent <agent>] [--yes]');
    if ([o.service, o.stack, o.proxy].filter(Boolean).length > 1) throw usage('--service、--stack、--proxy 只能擇一');
    if (o.here && o.worktree) throw usage('--here 與 --worktree 不能同時使用');
    const agent = aiAgentOpt(ctx), history = await aiHistoryOpt(ctx), st = await ctx.client.get('/api/ai');
    const context = o.service ? { kind: 'service', key: resolveService((await getState(ctx)).services, o.service) } : o.stack ? { kind: 'stack', key: o.stack } : o.proxy ? { kind: 'proxy' } : { kind: 'general' };
    if (o.here || o.worktree) context.path = o.worktree ? path.resolve(ctx.cwd, o.worktree) : worktreeRoot(ctx.cwd);
    await confirm(ctx, `把問題與遮蔽後的設定（env 值不送）送給 ${PLUGIN_NAMES[agent ?? st.agent]}，會消耗它的用量`);
    const lang = o.lang === 'en' ? 'en' : 'zh-TW';
    const { job: started } = await ctx.client.request('POST', '/api/ai/ask', { question, context, lang, confirm: true, ...(agent ? { agent } : {}), ...(history?.length ? { history } : {}) });
    const cancel = () => { ctx.client.request('POST', '/api/ai/cancel', {}).catch(() => {}); };
    process.once('SIGINT', cancel);
    let job = started;
    try {
      for (const t0 = Date.now(); job?.state !== 'done';) {
        if (Date.now() - t0 > 10 * 60_000) throw new CliError('等待 AI 建議逾時（10 分鐘）；用 devhub ai status 確認', EXIT.FAIL);
        await sleep(ctx.pollMs * 3);
        job = (await ctx.client.get('/api/ai')).job;
        if (job?.id !== started.id) throw new CliError('AI 建議的工作已被取代（其他人送出了新的提問）', EXIT.FAIL);
      }
    } finally { process.removeListener('SIGINT', cancel); }
    return { ok: !!job.ok, ...(job.ok ? {} : { code: EXIT.FAIL }), json: { ok: !!job.ok, job }, text: aiResultText(job) };
  }
  throw usage('用法：devhub ai status | enable [--agent claude|codex|antigravity] [--yes] | disable | revoke [--agent …] | ask "<問題>" [--service <服務> | --stack <組合> | --proxy] [--here | --worktree <路徑>] [--history <檔案|->] [--agent …] [--yes]');
}

const COMMANDS = {
  ai: cmdAi, 'agents-hint': cmdAgentsHint,
  status: cmdStatus, env: cmdEnv, claim: cmdClaim, release: cmdRelease, claims: cmdClaims, lock: cmdLock, unlock: cmdUnlock, locks: cmdLocks, logs: cmdLogs, rebuild: cmdRebuild, stack: cmdStack, service: cmdService, worktrees: cmdWorktrees, repo: cmdRepo, proxy: cmdProxy, audit: cmdAudit, server: cmdServer, plugin: cmdPlugin, project: cmdProject, 'worktree-init': cmdWorktreeInit, tls: cmdTls, ca: cmdCa, machine: cmdMachine, config: cmdConfig,
  start: (c, a) => cmdOp(c, 'start', a), stop: (c, a) => cmdOp(c, 'stop', a), restart: (c, a) => cmdOp(c, 'restart', a),
};

/**
 * CLI 主流程；回傳 exit code。--json 時成功與失敗都輸出單一 JSON（失敗為 {ok:false, error, ...}）。
 * @param {string[]} argv 不含 node 與腳本
 */
export async function main(argv, { env = process.env, cwd = process.cwd(), stdin = process.stdin, stdout = process.stdout, stderr = process.stderr, signal } = {}) {
  const json = argv.includes('--json');
  try {
    // token 只能經 stdin／檔案（--token-stdin、--token-file）；命令列參數會進 shell 歷史與程序清單，一律拒絕（不回顯值）
    if (argv.some((a) => a === '--token' || a.startsWith('--token='))) throw usage('token 不接受命令列參數：請用 --token-stdin 或 --token-file <路徑>');
    let parsed;
    try { parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, allowNegative: true, strict: true }); }
    catch (e) { throw usage(e.message); }
    const { values: opts, positionals } = parsed;
    const [cmd, ...rest] = positionals;
    if (cmd === 'help' && rest[0] && !renderCommandHelp(rest[0])) throw usage(`未知指令：${rest[0]}（devhub --help 看用法）`);
    if (opts.help || cmd === 'help') { stdout.write((renderCommandHelp(cmd === 'help' ? rest[0] : cmd) ?? renderHelp()) + '\n'); return EXIT.OK; }
    if (!cmd) { stderr.write(renderHelp() + '\n'); return EXIT.USAGE; }
    if (cmd === 'mcp') { await runStdio({ main, env, cwd, input: stdin, output: stdout, readOnly: !!opts['read-only'] }); return EXIT.OK; } // stdio MCP server：stdout 只輸出協定訊息
    if (!COMMANDS[cmd]) throw usage(`未知指令：${cmd}（devhub --help 看用法）`);
    // audit 的 --actor 是篩選條件，呼叫者身分只能由 DEVHUB_ACTOR 指定
    const named = cmd === 'audit' ? env.DEVHUB_ACTOR : opts.actor ?? env.DEVHUB_ACTOR;
    // session 以「未自動辨識」的 actor 推導：升級前後同一個 agent 的 session 不變，不會被自己先前的保留擋住
    const origin = worktreeRoot(cwd), base = actorHeader(named), actor = named ? base : actorHeader(detectAgent(env));
    const session = opts.session || env.DEVHUB_SESSION || defaultSession(base, cwd, () => origin); // 空字串視同沒設
    const waitClaimMs = opts['wait-claim'] === undefined ? 0 : parseWaitClaim(opts['wait-claim']);
    const ctx = {
      opts, json, cwd, stdin, stderr, env, pollMs: 300,
      timeoutSec: opts.timeout === undefined ? 120 : intOpt(opts.timeout, 'timeout', 1),
      session, client: createClient({
        url: env.DEVHUB_URL || DEFAULT_URL, actor, session, origin, env, waitClaimMs, signal,
        claimPollMs: Number(env.DEVHUB_CLAIM_POLL_MS) || undefined, // 測試用：縮短輪詢間隔
        onClaimWait: (cs, ms) => { if (!json) stderr.write(`${cs.map(describeHeld).join('；') || '服務被保留'}；等待中（最多 ${formatElapsed(ms)}）…\n`); },
      }),
      print: (s) => stdout.write(s + '\n'), write: (s) => stdout.write(s),
    };
    const r = await COMMANDS[cmd](ctx, rest);
    if (r.quiet) return EXIT.OK;
    if (json) stdout.write(JSON.stringify(waitClaimMs ? { ...r.json, waitedMs: ctx.client.waitedMs } : r.json) + '\n');
    else if (r.text) (r.ok ? stdout : stderr).write(r.text + '\n');
    return r.ok ? EXIT.OK : r.code ?? EXIT.FAIL;
  } catch (e) {
    const ce = e instanceof CliError ? e : new CliError(e.message);
    if (json) stdout.write(JSON.stringify({ ok: false, error: ce.message, ...(ce.extra.conflicts ? { conflicts: ce.extra.conflicts } : {}), ...(ce.extra.claims ? { claims: ce.extra.claims } : {}), ...(ce.extra.data?.lock ? { lock: ce.extra.data.lock } : {}), ...(ce.extra.waitedMs !== undefined ? { waitedMs: ce.extra.waitedMs } : {}), ...(ce.extra.logTail ? { logTail: ce.extra.logTail } : {}) }) + '\n');
    else stderr.write(`錯誤：${ce.message}\n`);
    return ce.code;
  }
}
