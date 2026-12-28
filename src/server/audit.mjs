// 操作稽核紀錄：所有改變狀態的管理操作 append 一筆 JSON Line。只記欄位名稱與必要識別，不記 token、env 值或請求內文。
import fs from 'node:fs';
import path from 'node:path';
import { cleanReason } from './claims.mjs';

export const AUDIT_MAX_ENTRIES = 5000;
export const AUDIT_MAX_AGE_MS = 30 * 86_400_000;

/** 保留原因照伺服器存的樣子記（同一套清理）；格式錯誤的請求會被拒絕，這裡不記。 */
const auditReason = (v) => { try { return cleanReason(v); } catch { return undefined; } };
const names = (o) => (o && typeof o === 'object' ? Object.keys(o).sort() : []);
/** 單一服務動作；select（下拉選擇）只是介面偏好，不記。 */
const SERVICE_ACTIONS = ['start', 'restart', 'takeover', 'stop', 'forcestop'];

/**
 * 依管理 API 路由與（已解析的）請求內容，決定這個請求要記什麼；唯讀或不需記錄者回傳 null。
 * 參數只留白名單欄位：服務設定只記「改了哪些欄位名稱」，不記值（env 可能含秘密）；TLS 只記是否提供 token。
 * @param {string} method
 * @param {[string?, string?, string?]} route `/api/<a>/<b>/<c>` 的三段
 * @param {object} body
 * @returns {null|{action:string, target?:string, worktree?:string, params?:object}}
 */
export function describeOp(method, [a, b, c], body = {}) {
  if (method === 'GET' || method === 'HEAD') return null;
  const wt = typeof body.worktree === 'string' ? body.worktree : undefined;
  if (a === 'services') {
    if (method === 'POST' && !b) return { action: 'service.add', target: body.key, params: { fields: names(body) } };
    if (method === 'PUT' && b && !c) return { action: 'service.update', target: b, params: { fields: names(body) } };
    if (method === 'DELETE' && b && !c) return { action: 'service.delete', target: b };
    if (method === 'PUT' && b && c === 'restart-at') return { action: 'service.restart-at', target: b, params: { mode: body.mode, times: Array.isArray(body.times) ? body.times.filter((t) => typeof t === 'string').slice(0, 24) : undefined } };
    if (method === 'POST' && b && c === 'rebuild') return { action: 'rebuild', target: b, worktree: wt, params: { restart: !!body.restart } };
    if (method === 'POST' && b && SERVICE_ACTIONS.includes(c)) return { action: c, target: b, worktree: wt, params: body.guardStack ? { guardStack: true } : undefined };
    return null;
  }
  if (a === 'groups' && method === 'POST' && ['start', 'stop'].includes(c)) {
    const wts = Object.values(body.repoWorktrees || {});
    return { action: c === 'stop' ? 'group.stop' : body.restart ? 'group.restart' : 'group.start', target: b, worktree: wts.length === 1 ? wts[0] : undefined, params: { resolutions: body.resolutions, repoWorktrees: wts.length > 1 ? body.repoWorktrees : undefined } };
  }
  if (a === 'stacks') {
    if (method === 'POST' && !b) return { action: 'stack.create', target: body.name, params: { members: body.members } };
    if (method === 'PUT' && b && !c) return { action: 'stack.update', target: b, params: { name: body.name, members: body.members } };
    if (method === 'DELETE' && b && !c) return { action: 'stack.delete', target: b };
    if (method === 'POST' && b && ['start', 'stop'].includes(c)) {
      const wts = Object.values(body.repoWorktrees || {});
      return { action: c === 'stop' ? 'stack.stop' : body.restart ? 'stack.restart' : 'stack.start', target: b, worktree: wts.length === 1 ? wts[0] : undefined, params: { resolutions: body.resolutions } };
    }
    return null;
  }
  if (a === 'locks' && method === 'POST') {
    const p = typeof body.path === 'string' ? body.path : undefined;
    if (!b) return { action: 'lock.add', worktree: p, params: { lockReason: auditReason(body.reason) } };
    if (b === 'release') return { action: 'lock.release', worktree: p };
  }
  if (a === 'claims' && method === 'POST') {
    if (!b) return { action: 'claim', worktree: wt, services: Array.isArray(body.services) ? body.services : undefined, params: { ttlSec: body.ttlSec, claimReason: auditReason(body.reason) } };
    if (c === 'renew') return { action: 'claim.renew', target: b, params: { ttlSec: body.ttlSec, claimReason: auditReason(body.reason) } };
    if (c === 'release') return { action: 'claim.release', target: b };
    return null;
  }
  if (a === 'worktree-init') {
    if (method === 'PUT' && !b) return { action: 'worktreeinit.set', params: { repos: Object.keys(body.repos || {}) } };
    if (method === 'POST' && b && c === 'apply') return { action: 'worktreeinit.apply', target: b, worktree: wt, params: { force: body.force === true } };
    return null;
  }
  if (a === 'repos' && method === 'POST' && !b) return { action: 'repo.add', target: typeof body.name === 'string' ? body.name : undefined, params: { path: typeof body.path === 'string' ? body.path : undefined } };
  if (a === 'repos' && method === 'DELETE' && b) return { action: 'repo.remove', target: b };
  if (a === 'proxy' && method === 'POST' && ['renew', 'rebind'].includes(b)) return { action: `proxy.${b}` };
  if (a === 'machine' && method === 'POST' && ['start', 'stop'].includes(b)) return { action: `machine.${b}` }; // 容器引擎的 podman machine 啟停
  if (a === 'plugins' && method === 'POST' && (b === 'install' || b === 'update')) return { action: `plugin.${b}`, params: { agents: Array.isArray(body.agents) ? body.agents.filter((x) => typeof x === 'string').slice(0, 8) : undefined, all: body.all === true || undefined } };
  if (a === 'plugins' && method === 'POST' && b === 'approve') return { action: 'plugin.approve', target: 'orca' };
  if (a === 'ai' && method === 'POST' && b === 'settings') return { action: 'ai.settings', params: { enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined, agent: typeof body.agent === 'string' ? body.agent.slice(0, 20) : undefined, consent: body.consent === true || undefined, revoke: body.revoke === true || undefined } };
  if (a === 'ai' && method === 'POST' && b === 'ask') return { action: 'ai.ask', target: typeof body.context?.key === 'string' ? body.context.key.slice(0, 80) : undefined, params: { agent: typeof body.agent === 'string' ? body.agent.slice(0, 20) : undefined, kind: typeof body.context?.kind === 'string' ? body.context.kind.slice(0, 20) : undefined, turns: Array.isArray(body.history) && body.history.length ? Math.min(body.history.length, 100) : undefined } }; // 問題本身不記（可能含使用者不想留存的內容）
  if (a === 'ai' && method === 'POST' && b === 'cancel') return { action: 'ai.cancel' };
  if (a === 'server' && method === 'POST' && b === 'settings') return { action: 'server.settings', params: Object.fromEntries(['adminViaProxy', 'restoreOnBoot'].filter((k) => k in body).map((k) => [k, body[k] === true])) };
  if (a === 'server' && method === 'POST' && b === 'restart') return { action: 'server.restart' };
  if (a === 'server' && method === 'POST' && b === 'autostart') return { action: 'server.autostart', params: { enabled: body.enabled === true } };
  if (a === 'tls' && method === 'POST' && b === 'apply') return { action: 'tls.apply', params: { fields: names(body.settings), tokenProvided: !!body.token } };
  return null;
}

const readLines = (file) => {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};
const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };

/**
 * 稽核檔（append-only JSON Lines）。超過 maxEntries 筆或最舊一筆超過 maxAgeMs 就輪替：
 * 目前檔改名為 `<name>.1.jsonl`（覆蓋舊的備份），再從空檔開始，所以最多保留兩份。
 * @param {{file:string, maxEntries?:number, maxAgeMs?:number, now?:()=>number}} o
 */
export function createAudit({ file, maxEntries = AUDIT_MAX_ENTRIES, maxAgeMs = AUDIT_MAX_AGE_MS, now = Date.now }) {
  const backup = file.replace(/\.jsonl$/, '.1.jsonl');
  let count = 0, firstTs = null;
  const load = () => { const l = readLines(file); count = l.length; firstTs = l.length ? Date.parse(parse(l[0])?.ts) || null : null; };
  const rotate = () => {
    if (count === 0) return;
    if (count > maxEntries || (firstTs !== null && now() - firstTs > maxAgeMs)) { fs.renameSync(file, backup); count = 0; firstTs = null; }
  };
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  load(); rotate();

  /** 新增一筆；先檢查輪替再寫，確保剛寫入的這筆一定在目前檔。 */
  const append = (entry) => {
    rotate();
    fs.appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 });
    if (count === 0) firstTs = Date.parse(entry.ts) || now();
    count++;
  };

  /**
   * 查詢（含輪替備份），新到舊。actor：`ui`、`agent`（所有 agent）或完整 `agent:名稱`；
   * target：服務 key，符合 target 或組合／專案操作影響到的 services；since：ISO 時間。
   */
  const query = ({ limit = 100, actor, target, since } = {}) => {
    const sinceMs = since ? Date.parse(since) : null;
    const rows = [...readLines(backup), ...readLines(file)].map(parse).filter(Boolean).filter((e) =>
      (!actor || actor === 'all' || e.actor === actor || e.actor?.startsWith(`${actor}:`))
      && (!target || e.target === target || e.services?.includes(target))
      && (sinceMs === null || Date.parse(e.ts) >= sinceMs));
    return rows.reverse().slice(0, limit);
  };
  return { append, query, rotate: () => { load(); rotate(); }, file };
}
