// 發布資訊（零依賴，伺服器、CLI、hook 與測試共用）：哪些檔案屬於「核心」、核心版本號（coreVersion）、更新是否需要重啟。
// 核心＝devhub 伺服器程序載入的 .mjs（從 devhub.mjs 往下追 import）；介面（index.html、ui/、前端模組）與 CLI／MCP／hook 每次都是新程序或新載入，不算核心。
// package.json 的 devhub.coreVersion（整數）宣告核心版本，devhub.coreHash 是核心檔案內容的短雜湊；核心檔案一改就必須升 coreVersion（scripts/core-hash.mjs --bump，test/release.test.mjs 把關）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const IMPORT_RE = /(?:from|import)\s*\(?\s*['"](\.{1,2}\/[\w./-]+\.mjs)['"]/g;

/** 核心檔案（相對路徑、POSIX 分隔、已排序）：從 devhub.mjs 靜態追蹤相對 import（`./x.mjs`、`./sub/x.mjs`、`../x.mjs`），以 importer 所在目錄解析；跑出 root 的、讀不到的檔案略過。 */
export function coreFiles(root) {
  const seen = new Set(), todo = ['devhub.mjs'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, ...f.split('/')), 'utf8'); } catch { continue; }
    seen.add(f);
    for (const m of text.matchAll(IMPORT_RE)) { const t = path.posix.join(path.posix.dirname(f), m[1]); if (!t.startsWith('../')) todo.push(t); }
  }
  return [...seen].sort();
}

/** 核心檔案內容的 8 位十六進位雜湊（路徑加內容，與執行期複本的雜湊同一做法，但只含核心）。 */
export function coreHash(root) {
  const h = createHash('sha256');
  for (const f of coreFiles(root)) h.update(`${f}\0${createHash('sha256').update(fs.readFileSync(path.join(root, ...f.split('/')))).digest('hex')}\n`);
  return h.digest('hex').slice(0, 8);
}

const posInt = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/**
 * 解析 package.json 的 devhub 欄位：{coreVersion, coreHash, configSchema, stateSchema}（設定檔與狀態檔的格式版本，見 migrate.mjs）；
 * 沒有（舊版）或格式不符的值為 null，代表「未知」。
 */
export function parseRelease(d) {
  return { coreVersion: Number.isInteger(d?.coreVersion) && d.coreVersion > 0 ? d.coreVersion : null, coreHash: typeof d?.coreHash === 'string' ? d.coreHash : null, configSchema: posInt(d?.configSchema), stateSchema: posInt(d?.stateSchema) };
}

/** 讀來源目錄 package.json 的發布資訊（見 parseRelease）。 */
export function readRelease(root) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).devhub; } catch { d = null; }
  return parseRelease(d);
}

/** 從 local 更新到 remote 時，設定檔或狀態檔的格式會不會升級（啟動時自動 migration）。remote 沒宣告（舊版）視為不會。 */
export const needsMigration = (local, remote) => (remote?.configSchema ?? 0) > (local?.configSchema ?? 0) || (remote?.stateSchema ?? 0) > (local?.stateSchema ?? 0);

/**
 * 兩邊的核心是否不同（要不要重啟 devhub 伺服器）。任一邊未知（舊版沒有宣告）一律視為不同，寧可多提示重啟；
 * 雙方都有 coreHash 時以雜湊為準（同版號但核心內容被改，例如開發中的 clone）。
 */
export function coreDiffers(a, b) {
  if (a?.coreVersion == null || b?.coreVersion == null) return true;
  if (a.coreVersion !== b.coreVersion) return true;
  return !!a.coreHash && !!b.coreHash && a.coreHash !== b.coreHash;
}

// ---------- 管理 API 協定版本 ----------
/** 管理 API 協定版本：只加欄位、加 API 不必升；移除或改變既有 API 的語意才升（同時要升 coreVersion）。 */
export const API_VERSION = 1;
/** 伺服器仍接受的最舊 CLI 協定版本。目前所有舊版 CLI（0.3.x、0.4.0）都相容，所以是 0。 */
export const MIN_CLI_API = 0;

/**
 * 依請求標頭判斷 CLI／MCP 的協定版本是否還被接受（純函式）。CLI 送 X-Devhub-Api；
 * 舊版 CLI 沒有這個標頭但會帶 X-Devhub-Actor，視為協定 0；瀏覽器介面與其他呼叫端（都沒有）不檢查。
 * @returns {{status:426, message:string}|null} null＝放行
 */
export function apiGate(headers, min = MIN_CLI_API) {
  const h = headers['x-devhub-api'];
  const v = h !== undefined ? Number(h) : headers['x-devhub-actor'] ? 0 : null;
  if (v === null || (Number.isInteger(v) && v >= min)) return null;
  return { status: 426, message: `這份 devhub CLI 的協定版本（${Number.isInteger(v) ? v : h}）已不被執行中的伺服器接受（最低 ${min}）。請更新 devhub plugin／CLI（claude plugin update devhub@devhub，重開 agent 後套用）` };
}
