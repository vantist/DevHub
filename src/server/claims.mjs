// agent 對服務的「保留」（claim）：防止多個 agent 在不同 worktree 互相切走同一服務。
// 資料存 claims.json（原子寫入、600）；到期自動失效。這是 agent 之間的協作約定，不是授權機制（session 只是識別）。
import fs from 'node:fs';
import { writeJsonAtomic } from '../shared/lib.mjs';

export const CLAIM_DEFAULT_TTL_MS = 30 * 60_000;
export const CLAIM_MAX_TTL_MS = 4 * 3600_000;
/** 保留原因的長度上限（字元，以 code point 計）。 */
export const CLAIM_REASON_MAX = 200;

/**
 * 清理保留原因：去控制字元與雙向文字控制字元（避免終端機跳脫序列與顯示順序被竄改）、空白收成一格、截斷到上限。
 * 沒給或清理後是空字串回傳 undefined；不是字串丟 400。顯示端仍要自行跳脫 HTML。
 */
export function cleanReason(v) {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new ClaimError('reason 必須是文字', 400);
  const s = v.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  const cps = [...s];
  return cps.length > CLAIM_REASON_MAX ? `${cps.slice(0, CLAIM_REASON_MAX - 1).join('')}…` : s;
}

/** 建立保留一定要有原因；清理後為空丟 400。已存檔的舊保留沒有原因仍可載入、顯示與解除。 */
export function requireReason(v) {
  const s = cleanReason(v);
  if (!s) throw new ClaimError('保留需要 reason（原因）：一句話說明在做什麼、哪個 PR／分支（CLI：--reason "<文字>"；MCP：reason）', 400);
  return s;
}

export class ClaimError extends Error {
  constructor(message, status = 409, claims = []) { super(message); this.status = status; this.claims = claims; }
}

/** claim 的對外樣子（介面與 API 回應用）。 */
export const publicClaim = (c) => c && { service: c.service, worktree: c.worktree, actor: c.actor, session: c.session, ...(c.origin ? { origin: c.origin } : {}), ...(c.reason ? { reason: c.reason } : {}), createdAt: c.createdAt, expiresAt: c.expiresAt };

/** 把保留者、到期時間與原因寫成一句話（hh:mm 用伺服器本機時區），讓被擋下的 agent 知道對方在做什麼。 */
export const describeClaim = (c) => `${c.service} 被 ${c.actor} 保留至 ${new Date(c.expiresAt).toTimeString().slice(0, 5)}（${c.reason ? `原因：${c.reason}` : '未提供原因'}）`;

/**
 * @param {{file:string, now?:()=>number}} o
 */
export function createClaims({ file, now = Date.now }) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') console.error(`claims.json 讀取失敗，視為沒有任何保留：${e.message}`); }
  const save = () => writeJsonAtomic(file, data, { mode: 0o600 });
  const live = (c) => !!c && c.expiresAt > now();
  const ttl = (ms) => {
    if (!Number.isFinite(ms) || ms < 1000) throw new ClaimError('ttl 至少 1 秒', 400);
    if (ms > CLAIM_MAX_TTL_MS) throw new ClaimError(`ttl 上限 ${CLAIM_MAX_TTL_MS / 3600_000} 小時`, 400);
    return ms;
  };

  return {
    /** 有效的保留；已到期視為沒有（不改檔，清除交給 sweep 以便寫稽核）。 */
    get: (service) => (live(data[service]) ? data[service] : null),
    list: () => Object.values(data).filter(live),
    /** 移除已到期的保留並回傳它們（呼叫端負責寫稽核）。 */
    sweep() {
      const expired = Object.values(data).filter((c) => !live(c));
      if (expired.length) { for (const c of expired) delete data[c.service]; save(); }
      return expired;
    },
    /**
     * 建立或（同 session）改寫保留；他人持有且未到期 → 409。origin 是保留者所在的 worktree（只供顯示，舊版 CLI 不帶）。
     * reason 必填（保留原因），同 session 重新保留時改寫。
     */
    claim({ service, worktree, actor, session, origin, reason, ttlMs = CLAIM_DEFAULT_TTL_MS }) {
      if (!session) throw new ClaimError('保留需要 session', 400);
      const ms = ttl(ttlMs), why = requireReason(reason), cur = live(data[service]) ? data[service] : null;
      if (cur && cur.session !== session) throw new ClaimError(`${describeClaim(cur)}，無法保留`, 409, [cur]);
      data[service] = { service, worktree, actor, session, ...(origin ? { origin } : {}), reason: why, createdAt: cur?.createdAt ?? now(), expiresAt: now() + ms };
      save();
      return data[service];
    },
    /** 持有者延長：從現在起再算 ttl；有帶 reason 時一併更新原因。 */
    renew({ service, session, reason, ttlMs = CLAIM_DEFAULT_TTL_MS }) {
      const ms = ttl(ttlMs), why = cleanReason(reason), cur = live(data[service]) ? data[service] : null;
      if (!cur) throw new ClaimError(`${service} 沒有有效的保留`, 404);
      if (cur.session !== session) throw new ClaimError(`${describeClaim(cur)}，只有持有者能延長`, 409, [cur]);
      cur.expiresAt = now() + ms;
      if (why) cur.reason = why;
      save();
      return cur;
    },
    /** 解除；force（介面人工操作）可解除他人的，否則只有同 session。回傳被解除的保留，原本就沒有則 null。 */
    release({ service, session, force = false }) {
      const cur = live(data[service]) ? data[service] : null;
      if (!cur) return null;
      if (!force && cur.session !== session) throw new ClaimError(`${describeClaim(cur)}，只有持有者能解除`, 409, [cur]);
      delete data[service];
      save();
      return cur;
    },
  };
}
