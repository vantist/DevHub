// 變更事件：讓開著的管理介面知道「別人改了什麼」。清單只放記憶體，隨 GET /api/state 帶回（沿用既有輪詢，不另開推播連線）。
import fs from 'node:fs';
import { describeOp } from './audit.mjs';

/** 保留的事件筆數；分頁隱藏太久、超過這個數量時只看得到最新的幾筆（畫面資料本身仍是完整重抓）。 */
export const CHANGES_MAX = 50;

/** 不改變任何畫面資料的操作。 */
const NOT_A_CHANGE = ['ai.ask', 'ai.cancel'];

/**
 * 這個管理 API 請求改變了什麼；唯讀、探測類回傳 null。以稽核的 describeOp 為底（新增操作只要有稽核就有事件），
 * 另加稽核不記、但畫面看得到的 worktree 下拉選擇。
 * @returns {null|{action:string, target?:string}}
 */
export function describeChange(method, route, body = {}) {
  const [a, b, c] = route;
  if (method === 'POST' && a === 'services' && b && c === 'select') return { action: 'select', target: b };
  const d = describeOp(method, route, body);
  return d && !NOT_A_CHANGE.includes(d.action) ? { action: d.action, target: d.target ?? (d.services ?? d.params?.repos)?.join(', ') } : null;
}

/**
 * 事件來源。介面一定帶分頁 id（X-Devhub-Client）；沒帶 id 又沒帶 actor 的是直接打 API 的呼叫者。
 * 只用於顯示，不是授權依據。
 * @returns {'ui'|'cli'|'mcp'|'api'}
 */
export function sourceOf(actor, client) {
  if (/^mcp(:|$)/.test(actor)) return 'mcp';
  if (/^agent(:|$)/.test(actor)) return 'cli';
  return client ? 'ui' : 'api';
}

/** 沒設定與 false 同義（儲存服務時會補上 stripPrefix: false 之類的預設值），不算改過。 */
const same = (x, y) => JSON.stringify(x === false ? undefined : x) === JSON.stringify(y === false ? undefined : y);
/** 兩個物件之間值不同的欄位名稱（只回名稱：值可能是秘密）。 */
export const changedKeys = (x, y) => [...new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])].filter((k) => !same(x?.[k], y?.[k]));

/** 兩版設定檔的差異，轉成與 API 操作相同詞彙的事件。 */
export function diffConfig(prev, next) {
  const out = [];
  const section = (name, add, update, remove) => {
    for (const k of changedKeys(prev[name], next[name])) {
      const was = prev[name]?.[k], now = next[name]?.[k];
      if (was === undefined) out.push({ action: add, target: k });
      else if (now === undefined) out.push({ action: remove, target: k });
      else out.push({ action: update, target: k, fields: Array.isArray(now) ? undefined : changedKeys(was, now) });
    }
  };
  section('services', 'service.add', 'service.update', 'service.delete');
  section('stacks', 'stack.create', 'stack.update', 'stack.delete');
  for (const k of changedKeys(prev, next)) if (!['services', 'stacks', 'schemaVersion'].includes(k)) out.push({ action: 'config.update', target: k });
  return out;
}

/**
 * 事件清單與設定檔的外部變更偵測。直接改檔（手動編輯、`devhub server autostart` 這類不經 API 的指令）沒有請求可掛，
 * 改以比對檔案內容發現；不用 fs.watch（原子改名後會失聯、各平台行為不同），讀取狀態時比一次即可。
 * 伺服器自己寫檔後呼叫 rebase()，自己的寫入不會被當成外部變更（寫入前先 checkFile()，才不會蓋掉尚未發現的外部變更事件）。
 * @param {{file:string, boot:string, now?:()=>number}} o boot 區分伺服器重啟（序號會從頭算）
 */
export function createChanges({ file, boot, now = Date.now }) {
  let seq = 0;
  const list = [];
  const read = () => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  let text = read(), data = parse(text) ?? {};
  const emit = (e) => { list.push({ seq: ++seq, at: now(), ...e }); if (list.length > CHANGES_MAX) list.shift(); };
  return {
    emit,
    /** @returns {boolean} 發現外部變更。寫到一半或壞掉的檔案先略過，下次再比。 */
    checkFile() {
      const cur = read();
      if (cur === null || cur === text) return false;
      const next = parse(cur);
      if (!next) return false;
      const found = diffConfig(data, next);
      text = cur; data = next;
      for (const e of found) emit({ ...e, source: 'file' });
      return found.length > 0;
    },
    rebase() { text = read(); data = parse(text) ?? data; },
    snapshot: () => ({ boot, list: [...list] }),
  };
}
