/**
 * 瀏覽器通知的純邏輯（不碰 DOM／Notification，瀏覽器與測試共用）。
 * 流程：輪詢到的狀態 → diffState 得到事件 → createNotifier 依偏好、分頁可見性與去抖動決定要不要發。
 */
import { t } from './ui/i18n.mjs';
import { stackStatus } from './stackstate.mjs';

/** 可細選的通知種類（key 即偏好內的欄位名）。 */
export const KINDS = {
  get crash() { return t('notify.kind.crash'); },
  get startFail() { return t('notify.kind.startFail'); },
  get health() { return t('notify.kind.health'); },
  get stackReady() { return t('notify.kind.stackReady'); },
  get build() { return t('notify.kind.build'); },
  get update() { return t('notify.kind.update'); },
  get claim() { return t('notify.kind.claim'); },
};
export const DEFAULT_PREFS = { enabled: false, kinds: Object.fromEntries(Object.keys(KINDS).map((k) => [k, true])) };
/** 同一服務兩則通知的最短間隔；期間的新事件合併，只保留最後一則。 */
export const DEBOUNCE_MS = 10_000;
/** 使用者在本頁剛下的操作，此時間內由它引起的健康狀態變化視為預期。 */
export const OWN_OP_MS = 30_000;

/** 讀 localStorage 的原始字串；壞資料一律退回預設（不丟例外）。 */
export function parsePrefs(raw) {
  let j = null;
  try { j = raw ? JSON.parse(raw) : null; } catch { /* 壞 JSON：用預設 */ }
  const kinds = { ...DEFAULT_PREFS.kinds };
  for (const k of Object.keys(kinds)) if (typeof j?.kinds?.[k] === 'boolean') kinds[k] = j.kinds[k];
  return { enabled: j?.enabled === true, kinds };
}

/**
 * 通知能不能用、目前什麼狀態。
 * @param {{supported:boolean, secure:boolean, permission?:string}} env
 * @returns {{state:'unsupported'|'insecure'|'denied'|'default'|'granted', usable:boolean, text:string}}
 */
export function notifySupport({ supported, secure, permission }) {
  if (!supported) return { state: 'unsupported', usable: false, text: t('notify.unsupported') };
  if (!secure) return { state: 'insecure', usable: false, text: t('notify.insecure') };
  if (permission === 'denied') return { state: 'denied', usable: false, text: t('notify.denied') };
  return { state: permission === 'granted' ? 'granted' : 'default', usable: true, text: permission === 'granted' ? t('notify.granted') : t('notify.willAsk') };
}

const ev = (kind, s, title, body) => ({ kind, key: s?.key ?? kind, label: s?.label ?? s?.key ?? '', title, body });
const ownRecent = (s, now) => s?.lastOp?.actor === 'ui' && now - s.lastOp.at < OWN_OP_MS;

/**
 * 比較前後兩次狀態，產生事件。prev 為 null（頁面剛載入）不產生任何事件。
 * 只認「狀態改變」，所以重複輪詢同一狀態不會重複觸發。
 * @param {{services:object[], stacks:Record<string,{members:string[]}>, jobs?:Record<string,object>, update?:object}|null} prev
 * @param {{services:object[], stacks:Record<string,{members:string[]}>, jobs?:Record<string,object>, update?:object}} next
 * @param {number} now
 */
export function diffState(prev, next, now = Date.now()) {
  if (!prev || !next) return [];
  const out = [];
  const pBy = Object.fromEntries(prev.services.map((s) => [s.key, s]));
  const nBy = Object.fromEntries(next.services.map((s) => [s.key, s]));
  for (const n of next.services) {
    const p = pBy[n.key]; if (!p) continue;
    // 意外停止：執行中 → 停止，且沒有任何人下過停止／重啟（lastOp 沒變）、也不是停止中
    const opSame = (p.lastOp?.at ?? 0) === (n.lastOp?.at ?? 0);
    if (p.status === 'running' && n.status === 'stopped' && opSame) {
      out.push(ev('crash', n, t('notify.crashTitle', { name: n.label || n.key }), t('notify.crashBody')));
    }
    // 健康：只看 healthy ↔ unhealthy（starting／未設定不算）；自己剛操作造成的不通知
    if (p.health && n.health && p.health !== n.health && !ownRecent(n, now)) {
      if (n.health === 'unhealthy') out.push(ev('health', n, t('notify.unhealthyTitle', { name: n.label || n.key }), n.healthError || t('notify.healthFailed')));
      else if (n.health === 'healthy' && p.health === 'unhealthy') out.push(ev('health', n, t('notify.healthyTitle', { name: n.label || n.key }), ''));
    }
    // 建置完成：building → 無；失敗由 job／操作錯誤另報（此處只在服務仍存在且沒被停掉時報完成）
    if (p.building && !n.building) out.push(ev('build', n, t('notify.builtTitle', { name: n.label || n.key }), ''));
  }
  // 組合：非全部執行 → 全部執行
  for (const [name, st] of Object.entries(next.stacks || {})) {
    const pst = prev.stacks?.[name]; if (!pst) continue;
    const st2 = (src, by) => stackStatus(src.members.map((k) => by[k]).filter(Boolean));
    const a = st2(pst, pBy), b = st2(st, nBy);
    if (a.state !== 'all' && b.state === 'all' && b.total > 0) out.push({ kind: 'stackReady', key: `stack:${name}`, label: name, title: t('notify.stackReadyTitle', { name }), body: t('notify.stackReadyBody', { n: b.total }) });
  }
  // job 失敗（任何來源）：上次不存在或仍在跑，這次失敗
  for (const [name, j] of Object.entries(next.jobs || {})) {
    const pj = prev.jobs?.[name];
    if (j.state === 'failed' && (!pj || pj.id !== j.id || pj.state === 'running')) {
      out.push({ kind: 'startFail', key: `job:${name}`, label: name, title: t('notify.jobFailedTitle', { name: name.replace(/^專案：/, '') }), body: j.error || t('notify.seeLog') });
    }
  }
  // 新版：變成可更新，或遠端版本又更新一版
  const pu = prev.update, nu = next.update;
  if (pu && nu?.updateAvailable && (!pu.updateAvailable || pu.remote !== nu.remote)) out.push({ kind: 'update', key: 'update', label: '', title: t('notify.updateTitle', { v: nu.remote }), body: t('notify.updateBody') });
  return out;
}

/**
 * 決定哪些事件要發通知；狀態（上次發送時間、待合併事件）都在這裡，時間由呼叫端傳入。
 * - 偏好關閉、種類關閉：丟棄
 * - 分頁在前景：丟棄（前景沿用既有 toast），並清掉待合併事件
 * - 同一 key 在 debounceMs 內再發生：合併成最後一則，等 flush 到期才發（tag 相同，會取代舊通知）
 */
export function createNotifier({ debounceMs = DEBOUNCE_MS } = {}) {
  const last = new Map(), pending = new Map();
  const tag = (e) => `devhub:${e.key}`;
  const stamp = (e, now) => { last.set(e.key, now); return { ...e, tag: tag(e) }; };
  return {
    /** @returns {object[]} 現在就要顯示的通知 */
    handle(events, { prefs, hidden, now = Date.now() }) {
      if (!prefs?.enabled || !hidden) { if (!hidden) pending.clear(); return []; }
      const send = [];
      for (const e of events) {
        if (!prefs.kinds?.[e.kind]) continue;
        if (now - (last.get(e.key) ?? -Infinity) < debounceMs) pending.set(e.key, e);
        else { pending.delete(e.key); send.push(stamp(e, now)); }
      }
      return send;
    },
    /** 輪詢時呼叫：把已過去抖動時間的待合併事件送出。 */
    flush({ prefs, hidden, now = Date.now() }) {
      if (!prefs?.enabled || !hidden) { pending.clear(); return []; }
      const send = [];
      for (const [key, e] of pending) {
        if (now - (last.get(key) ?? -Infinity) < debounceMs) continue;
        pending.delete(key);
        if (prefs.kinds?.[e.kind]) send.push(stamp(e, now));
      }
      return send;
    },
  };
}

/** 測試通知送出後，瀏覽器偵測不到的環境問題：只能請使用者逐項檢查。 */
export const notifyChecklist = () => ['macos', 'focus', 'site', 'fullscreen'].map((k) => `・${t(`notify.check.${k}`)}`).join('\n');

/**
 * 把「傳送測試通知」的結果轉成要顯示給使用者的訊息，不吞任何失敗。
 * @param {{support: ReturnType<typeof notifySupport>, error?: string, shown?: boolean}} r
 *   support：按下當下重新評估的支援狀態；error：建立通知丟出的錯誤；shown：瀏覽器是否回報 show 事件
 * @returns {{ok:boolean, text:string}}
 */
export function notifyTestMessage({ support, error, shown }) {
  if (!support.usable) return { ok: false, text: support.text };
  if (error) return { ok: false, text: t('notify.testError', { err: error, list: notifyChecklist() }) };
  if (shown === false) return { ok: false, text: t('notify.testNotShown', { list: notifyChecklist() }) };
  return { ok: true, text: t('notify.testSent', { list: notifyChecklist() }) };
}
