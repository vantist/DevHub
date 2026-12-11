// 設定檔（services.json）與狀態檔（state.json）的格式版本與 migration（零依賴）。
// 兩個檔案頂層各有整數 schemaVersion；沒有＝0（0.4.0 以前的舊格式）。新版伺服器載入較舊格式時自動轉換：寫回前先備份成 <檔名>.bak-<時間>，
// migration 冪等（同一份資料轉兩次結果相同）；遇到比自己新的格式一律拒絕讀寫（SchemaTooNewError），不會默默覆蓋較新版寫的資料。
// 規則：改了檔案格式（新增、改名、搬移欄位）就加一個 migration、把對應的 *_SCHEMA 加一，並同步升 package.json 的 devhub 欄位（scripts/core-hash.mjs --bump）。
import fs from 'node:fs';
import { mergeResponseHeaders } from './proxy.mjs';
import { writeJsonAtomic } from '../shared/lib.mjs';

/** 目前支援的格式版本。 */
export const CONFIG_SCHEMA = 5;
export const STATE_SCHEMA = 3;

const LABEL = { config: '設定檔', state: '狀態檔' };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 檔案格式比這版 devhub 支援的新：為避免覆蓋，不讀也不寫。 */
export class SchemaTooNewError extends Error {
  constructor(kind, file, found, supported) {
    super(`${LABEL[kind]} ${file} 的 schemaVersion ${found} 比這版 devhub 支援的 ${supported} 新（由較新版 devhub 寫入）。為避免覆蓋，已拒絕讀寫；請先更新 devhub（plugin 更新後執行 devhub server restart），或還原備份（${file}.bak-*）`);
    this.kind = 'schema-too-new'; this.status = 409; this.found = found; this.supported = supported;
  }
}

/** 檔案內容的格式版本；沒有或不是非負整數＝0。 */
export const schemaOf = (raw) => (Number.isInteger(raw?.schemaVersion) && raw.schemaVersion >= 0 ? raw.schemaVersion : 0);

// ---------- migration 清單（to＝轉換後的版本；up 直接修改傳入的複本） ----------
const CONFIG_STEPS = [
  {
    to: 1, name: 'rewriteHeaders 併入 responseHeaders；容器 readyCmd 改為 healthcheck.exec',
    up(raw) {
      const rules = Array.isArray(raw.proxy?.rules) ? raw.proxy.rules : []; // 規則的標頭操作寫在 rule.proxy 內
      const entries = [...Object.values(isObj(raw.services) ? raw.services : {}), ...rules.map((r) => r?.proxy)].filter(isObj);
      for (const o of entries) {
        if ('rewriteHeaders' in o) { // 同一標頭兩邊都有時以 responseHeaders 為準（mergeResponseHeaders 的既有規則）
          const merged = mergeResponseHeaders(o);
          delete o.rewriteHeaders;
          if (merged) o.responseHeaders = merged; else delete o.responseHeaders;
        }
      }
      for (const o of Object.values(isObj(raw.services) ? raw.services : {})) {
        if (!isObj(o) || typeof o.readyCmd !== 'string') continue;
        const cmd = o.readyCmd.trim();
        if (cmd && !o.healthcheck) o.healthcheck = { exec: cmd, timeoutSec: 15 }; // 舊 readyCmd 的單次逾時是 15 秒（health.mjs readinessOf）
        if (!cmd || o.healthcheck) delete o.readyCmd; // 兩者並存時 healthcheck 本來就優先，readyCmd 一律拿掉
      }
    },
  },
  {
    // 新增選填的頂層 worktreeInit（repo → { copy, deps }）；舊設定沒有它，行為不變，不需轉換資料。升版是為了讓舊版 devhub 拒絕寫入、避免默默丟掉這個欄位
    to: 2, name: '新增選填欄位 worktreeInit（不需轉換資料）',
    up() {},
  },
  {
    // 服務新增選填的 worktreeInit（{ copy, deps }，與專案層合併）；舊設定沒有它，行為不變，不需轉換資料。升版理由同上
    to: 3, name: '服務新增選填欄位 worktreeInit（不需轉換資料）',
    up() {},
  },
  {
    // 服務新增選填的 restartAt（HH:MM 清單，定時重啟）；舊設定沒有它，行為不變，不需轉換資料。升版理由同上
    to: 4, name: '服務新增選填欄位 restartAt（不需轉換資料）',
    up() {},
  },
  {
    // worktreeInit（專案層與服務層）新增選填的 run（初始化後執行的指令清單）；舊設定沒有它，行為不變，不需轉換資料。升版理由同上
    to: 5, name: 'worktreeInit 新增選填欄位 run（不需轉換資料）',
    up() {},
  },
];
const STATE_DEFAULTS = () => ({ selected: {}, procs: {}, activeStacks: {}, prestart: {}, lastOp: {} });
const STATE_STEPS = [
  {
    to: 1, name: '補齊狀態欄位（selected、procs、activeStacks、prestart、lastOp）',
    up(raw) { for (const [k, v] of Object.entries(STATE_DEFAULTS())) if (!isObj(raw[k])) raw[k] = v; },
  },
  {
    to: 2, name: '補齊狀態欄位 worktreeInit（worktree 初始化紀錄）',
    up(raw) { if (!isObj(raw.worktreeInit)) raw.worktreeInit = {}; },
  },
  {
    // 重開機後恢復用的清單；升級當下已在跑的程序服務先記進去
    to: 3, name: '新增狀態欄位 desired（重開機後要恢復的服務）',
    up(raw) { if (!isObj(raw.desired)) raw.desired = Object.fromEntries(Object.entries(isObj(raw.procs) ? raw.procs : {}).map(([k, p]) => [k, p?.worktree ? { worktree: p.worktree } : {}])); },
  },
];
const KINDS = { config: { steps: CONFIG_STEPS, schema: CONFIG_SCHEMA }, state: { steps: STATE_STEPS, schema: STATE_SCHEMA } };

/**
 * 把資料轉到目前格式（純函式，不改傳入物件）。已是目前格式原樣回傳（changed=false）。
 * @param {'config'|'state'} kind
 * @param {object} raw 檔案解析後的內容
 * @param {string} [file] 只用於錯誤訊息
 * @returns {{data:object, from:number, to:number, changed:boolean, steps:string[]}}
 * @throws {SchemaTooNewError}
 */
export function migrate(kind, raw, file = '') {
  const { steps, schema } = KINDS[kind], from = schemaOf(raw);
  if (!isObj(raw)) throw new Error(`${LABEL[kind]}最外層必須是物件${file ? `：${file}` : ''}`);
  if (from > schema) throw new SchemaTooNewError(kind, file, from, schema);
  if (from === schema) return { data: raw, from, to: schema, changed: false, steps: [] };
  const data = structuredClone(raw), done = [];
  for (const s of steps) if (s.to > from) { s.up(data); done.push(s.name); }
  data.schemaVersion = schema;
  return { data, from, to: schema, changed: true, steps: done };
}

/** 讀檔並轉成目前格式（不寫檔）；檔案不存在回傳 null，內容不是合法 JSON 丟錯。 */
export function readVersioned(kind, file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error(`${LABEL[kind]}不是有效的 JSON：${file}（${e.message}）`); }
  return migrate(kind, raw, file);
}

const stamp = (now) => new Date(now).toISOString().replace(/[:.]/g, '-');

/** 備份原檔為 <檔名>.bak-<時間>（保留原權限）；回傳備份路徑。 */
export function backupFile(file, now = Date.now()) {
  const dest = `${file}.bak-${stamp(now)}`;
  fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
  try { fs.chmodSync(dest, 0o600); } catch { /* Windows 無效：不影響備份內容 */ }
  return dest;
}

/**
 * 把磁碟上的檔案轉成目前格式並寫回（先備份）。已是目前格式或檔案不存在不動。
 * @returns {{migrated:boolean, from:number, to:number, backup:string|null, steps:string[]}|null} 檔案不存在回傳 null
 */
export function migrateFile(kind, file, { now = Date.now() } = {}) {
  const r = readVersioned(kind, file);
  if (!r) return null;
  if (!r.changed) return { migrated: false, from: r.from, to: r.to, backup: null, steps: [] };
  const backup = backupFile(file, now);
  writeJsonAtomic(file, r.data, { mode: 0o600 });
  return { migrated: true, from: r.from, to: r.to, backup, steps: r.steps };
}

/**
 * 寫入已轉成目前格式的資料：磁碟上的檔案比自己新就拒絕（SchemaTooNewError）；磁碟上是舊格式（例如被舊版寫回、或手動還原）先備份再寫。
 * data 會被蓋上目前的 schemaVersion。
 */
export function writeVersioned(kind, file, data, { now = Date.now() } = {}) {
  let disk = null;
  try { disk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 不存在或壞掉：沒有可比對的版本，照寫（壞檔的處理維持原行為） */ }
  const { schema } = KINDS[kind], onDisk = disk && isObj(disk) ? schemaOf(disk) : schema;
  if (onDisk > schema) throw new SchemaTooNewError(kind, file, onDisk, schema);
  if (onDisk < schema) backupFile(file, now);
  writeJsonAtomic(file, { ...data, schemaVersion: schema }, { mode: 0o600 });
}

/** 只檢查版本（CLI 改設定檔前用）：比這版新就丟 SchemaTooNewError，其餘不動。 */
export function assertNotNewer(kind, raw, file = '') {
  const v = schemaOf(raw), { schema } = KINDS[kind];
  if (v > schema) throw new SchemaTooNewError(kind, file, v, schema);
}
