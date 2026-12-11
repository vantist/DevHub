/**
 * 提示（toast）佇列與通知中心歷史的純邏輯（不碰 DOM／計時器，瀏覽器與測試共用）。
 * - 每則提示都先進歷史，再決定要不要彈出；新的提示不會蓋掉舊的，只會把舊的往下擠。
 * - 同時顯示 MAX_VISIBLE 則，超過的收成「還有 N 則」；超出的提示倒數暫停，輪到顯示才開始算。
 * - 錯誤提示沒有期限，留到使用者關閉。
 * - 歷史最多 MAX_HISTORY 則，只存在瀏覽器（localStorage）。
 */

/** 變更來源（對應伺服器 changes 事件的 source）。 */
export const SOURCES = ['cli', 'mcp', 'api', 'file', 'ui', 'system'];
export const MAX_VISIBLE = 3;
export const MAX_HISTORY = 100;
export const STORAGE_KEY = 'devhub.notices';
/** 各種提示的停留時間（毫秒）。 */
export const DURATION = { ok: 4000, notice: 8000, detail: 15000 };
const MAX_MSG = 1000, MAX_LINES = 50;

/** 操作者（audit actor）→ 來源；CLI 是 agent，MCP server 是 mcp，其餘視為介面。 */
export function sourceOfActor(actor) {
  if (/^mcp(:|$)/.test(actor || '')) return 'mcp';
  if (/^agent(:|$)/.test(actor || '')) return 'cli';
  return 'ui';
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
function cleanLines(lines) {
  if (!Array.isArray(lines)) return undefined;
  const out = lines.slice(0, MAX_LINES).map((l) => ({ kind: str(l?.kind, 20), label: str(l?.label, 200), text: str(l?.text, MAX_MSG) }));
  return out.length ? out : undefined;
}

/** 把任意值整理成合法的歷史項目；不合法回傳 null。 */
export function cleanItem(x) {
  if (!x || typeof x.id !== 'string' || !x.id || !Number.isFinite(x.at) || typeof x.msg !== 'string') return null;
  const it = { id: x.id.slice(0, 64), at: x.at, level: x.level === 'error' ? 'error' : 'ok', msg: str(x.msg, MAX_MSG), src: SOURCES.includes(x.src) ? x.src : 'ui', read: x.read === true };
  const lines = cleanLines(x.lines); if (lines) it.lines = lines;
  const by = str(x.by, 80); if (by) it.by = by;
  return it;
}

/** 讀 localStorage 的原始字串；壞資料一律退回空歷史（不丟例外）。 */
export function parseHistory(raw, max = MAX_HISTORY) {
  let j = null;
  try { j = raw ? JSON.parse(raw) : null; } catch { /* 壞 JSON：視為沒有歷史 */ }
  if (!Array.isArray(j)) return [];
  const seen = new Set();
  return j.map(cleanItem).filter((i) => i && !seen.has(i.id) && seen.add(i.id)).sort((a, b) => b.at - a.at).slice(0, max);
}

/** localStorage 可能不存在、被停用或已滿；失敗只記一次警告，通知中心仍可用（只是不跨頁面保留）。 */
export function readStored(storage, key = STORAGE_KEY) {
  try { return parseHistory(storage?.getItem(key)); } catch (e) { console.warn('devhub: cannot read notices', e); return []; }
}
export function writeStored(storage, items, key = STORAGE_KEY) {
  try { storage?.setItem(key, JSON.stringify(items)); return true; } catch (e) { console.warn('devhub: cannot save notices', e); return false; }
}

/** 依本地日曆日分組（新到舊）：today／yesterday／其餘以 YYYY-MM-DD。 */
export function dayGroups(items, now = Date.now()) {
  const day = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const today = day(now), out = [];
  for (const it of items) {
    const diff = Math.round((today - day(it.at)) / 86400000);
    const d = new Date(it.at), key = diff <= 0 ? 'today' : diff === 1 ? 'yesterday' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (out.at(-1)?.key !== key) out.push({ key, items: [] });
    out.at(-1).items.push(it);
  }
  return out;
}

/**
 * @param {{now?:()=>number, maxVisible?:number, maxHistory?:number, history?:object[], onChange?:()=>void, onSave?:(items:object[])=>void}} [o]
 */
export function createQueue({ now = Date.now, maxVisible = MAX_VISIBLE, maxHistory = MAX_HISTORY, history = [], onChange = () => {}, onSave = () => {} } = {}) {
  let items = history.slice(0, maxHistory), active = [], open = false, seq = 0;
  const changed = (save) => { if (save) onSave(items); onChange(); };
  /** 前 maxVisible 則的倒數才在跑；被擠出去的先記下剩餘時間，輪到再繼續。 */
  const sync = () => {
    const t = now();
    active.forEach((a, i) => {
      if (i < maxVisible && !a.paused) { if (a.ms != null && a.deadline == null) a.deadline = t + a.left; }
      else if (a.deadline != null) { a.left = Math.max(0, a.deadline - t); a.deadline = null; }
    });
  };
  const find = (id) => active.find((a) => a.id === id);
  return {
    /** 新增一則提示（同時進歷史）。error 沒有期限；ms 為停留毫秒。 */
    push({ msg, level = 'ok', lines, src = 'ui', by, ms = DURATION.ok }) {
      const it = cleanItem({ id: `${now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at: now(), msg: String(msg ?? ''), level, lines, src, by, read: open });
      items = [it, ...items].slice(0, maxHistory);
      const life = it.level === 'error' ? null : ms;
      active.unshift({ id: it.id, ms: life, left: life, deadline: null, paused: false });
      sync(); changed(true); return it;
    },
    /** 目前顯示中的提示（新到舊，最多 maxVisible 則）。 */
    visible() { return active.slice(0, maxVisible).map((a) => ({ toast: a, item: items.find((i) => i.id === a.id) })).filter((x) => x.item); },
    /** 被收起來的提示數（「還有 N 則」）。 */
    overflow() { return Math.max(0, active.length - maxVisible); },
    dismiss(id) { if (!find(id)) return; active = active.filter((a) => a.id !== id); sync(); changed(false); },
    dismissAll() { if (!active.length) return; active = []; changed(false); },
    /** 滑鼠移入或取得焦點：停住倒數。 */
    pause(id) { const a = find(id); if (!a || a.paused) return; if (a.deadline != null) a.left = Math.max(0, a.deadline - now()); a.deadline = null; a.paused = true; changed(false); },
    resume(id) { const a = find(id); if (!a?.paused) return; a.paused = false; sync(); changed(false); },
    /** 移除已到期的提示，回傳被移除的 id。 */
    expire() {
      const t = now(), gone = active.filter((a) => a.deadline != null && a.deadline <= t).map((a) => a.id);
      if (gone.length) { active = active.filter((a) => !gone.includes(a.id)); sync(); changed(false); }
      return gone;
    },
    /** 最近一次到期的時間（毫秒時間戳），沒有倒數中的提示回傳 null；呼叫端據此排下次 expire。 */
    nextDeadline() { const d = active.filter((a) => a.deadline != null).map((a) => a.deadline); return d.length ? Math.min(...d) : null; },
    history: () => items,
    unread: () => items.filter((i) => !i.read).length,
    isOpen: () => open,
    /** 通知中心開著時，新進的提示直接算已讀；開啟當下把現有的都標為已讀。 */
    setOpen(v) { open = !!v; if (open) this.markAllRead(); else changed(false); },
    markAllRead() { if (!items.some((i) => !i.read)) return changed(false); items = items.map((i) => (i.read ? i : { ...i, read: true })); changed(true); },
    clear() { items = []; active = []; changed(true); },
    /** 另一個分頁寫入歷史：以它為準（提示的倒數不受影響）。 */
    adopt(next) { items = next.slice(0, maxHistory); active = active.filter((a) => items.some((i) => i.id === a.id)); changed(false); },
  };
}
